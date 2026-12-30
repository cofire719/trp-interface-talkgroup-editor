// Pure helpers: no DOM, no recorder connection. Loaded by the page and by the tests.
(function (root) {
  'use strict';

  const FIELDS = ['mode', 'alphaTag', 'description', 'tag', 'category', 'priority', 'ignore', 'preferredSite', 'preferredNac'];
  const TRUTHY = ['x', 'yes', 'y', 'true', '1', 'ignore'];

  // Header names (lower-cased, spaces and underscores removed) -> row field.
  const HEADER = {
    decimal: 'number', dec: 'number',
    mode: 'mode',
    alphatag: 'alphaTag',
    description: 'description',
    tag: 'tag',
    category: 'category', group: 'category',
    priority: 'priority',
    ignore: 'ignore',
    preferredsite: 'preferredSite',
    preferrednac: 'preferredNac',
  };
  // Trunk Recorder's older headerless form: Decimal,Hex,Mode,Alpha Tag,Description,Tag,Group[,Priority]
  const HEADERLESS = ['number', null, 'mode', 'alphaTag', 'description', 'tag', 'category', 'priority'];

  function defaults(number) {
    return {
      number, mode: 'D', alphaTag: '', description: '', tag: '', category: '',
      priority: 1, preferredNac: 0, preferredSite: 0, ignore: false, comment: '', extra: [],
    };
  }

  function detectSeparator(firstLine) {
    const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
    let quoted = false;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch in counts) counts[ch]++;
    }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return best[1] > 0 ? best[0] : ',';
  }

  // Split text into rows of cells. Handles quotes, doubled quotes and newlines inside quotes.
  function parseDelimited(text, sep) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
        } else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  const isBlank = (r) => r.every((c) => c.trim() === '');
  const isComment = (r) => (r[0] || '').trim().startsWith('#');
  const norm = (s) => String(s).toLowerCase().replace(/[\s_]+/g, '');
  const toInt = (v, d) => { const n = parseInt(String(v).trim(), 10); return Number.isFinite(n) ? n : d; };

  // Returns { rows, present, skipped, headerless }. `present` is the set of fields the file
  // actually carries, so a merge only touches those.
  function parseTalkgroupCsv(text) {
    text = String(text).replace(/^\uFEFF/, '');
    const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '' && !l.trim().startsWith('#')) || '';
    const sep = detectSeparator(firstLine);
    const all = parseDelimited(text, sep).filter((r) => !isBlank(r) && !isComment(r));
    if (!all.length) return { rows: [], present: new Set(), skipped: 0, headerless: false };

    const headerNames = all[0].map(norm);
    const hasHeader = headerNames.some((h) => h === 'decimal' || h === 'dec');
    const map = hasHeader ? headerNames.map((h) => HEADER[h] || null) : HEADERLESS;
    const body = hasHeader ? all.slice(1) : all;

    const present = new Set(map.filter((f) => f && f !== 'number'));
    const byNumber = new Map(); // later row wins, as in the recorder
    let skipped = 0;
    for (const cells of body) {
      const row = {};
      map.forEach((field, i) => { if (field && i < cells.length) row[field] = cells[i].trim(); });
      const number = toInt(row.number, NaN);
      if (!Number.isFinite(number)) { skipped++; continue; }
      const out = defaults(number);
      if ('mode' in row && row.mode !== '') out.mode = row.mode;
      for (const f of ['alphaTag', 'description', 'tag', 'category']) if (f in row) out[f] = row[f];
      if ('priority' in row) out.priority = toInt(row.priority, 1);
      if ('preferredSite' in row) out.preferredSite = toInt(row.preferredSite, 0);
      if ('preferredNac' in row) out.preferredNac = toInt(row.preferredNac, 0);
      if ('ignore' in row) out.ignore = TRUTHY.includes(row.ignore.toLowerCase());
      if (out.priority < 0) out.ignore = true; // a negative priority means ignore
      byNumber.set(number, out);
    }
    // The headerless form's priority column is optional: only count it if some row has it.
    if (!hasHeader && !body.some((c) => c.length >= HEADERLESS.length)) present.delete('priority');
    return { rows: [...byNumber.values()], present, skipped, headerless: !hasHeader };
  }

  const same = (a, b) => (a === b) || (a == null && b === '') || (a === '' && b == null);

  // Compare incoming rows against the current rows, only on the fields the file carries.
  function diffTalkgroups(current, incoming, present) {
    const cur = new Map(current.map((r) => [Number(r.number), r]));
    const seen = new Set();
    const added = [], changed = [], unchanged = [];
    for (const inc of incoming) {
      seen.add(inc.number);
      const old = cur.get(inc.number);
      if (!old) { added.push(inc); continue; }
      const changes = [];
      for (const f of FIELDS) {
        if (!present.has(f)) continue;
        if (!same(old[f], inc[f])) changes.push({ field: f, from: old[f], to: inc[f] });
      }
      if (changes.length) changed.push({ number: inc.number, row: inc, old, changes });
      else unchanged.push(inc);
    }
    const missing = current.filter((r) => !seen.has(Number(r.number)));
    return { added, changed, unchanged, missing };
  }

  // Result of "add and update": every current row, updated on the fields the file carries, plus new rows.
  function mergeTalkgroups(current, incoming, present) {
    const out = new Map(current.map((r) => [Number(r.number), { ...r }]));
    for (const inc of incoming) {
      const old = out.get(inc.number);
      if (!old) { out.set(inc.number, { ...inc }); continue; }
      for (const f of present) if (FIELDS.includes(f)) old[f] = inc[f];
    }
    return [...out.values()].sort((a, b) => a.number - b.number);
  }

  function csvCell(v) {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function talkgroupsToCsv(rows) {
    const head = ['Decimal', 'Mode', 'Alpha Tag', 'Description', 'Tag', 'Category', 'Priority', 'Ignore', 'Preferred Site', 'Preferred NAC'];
    const lines = [head.join(',')];
    for (const r of [...rows].sort((a, b) => a.number - b.number)) {
      lines.push([r.number, r.mode, r.alphaTag, r.description, r.tag, r.category, r.priority,
        r.ignore ? 'x' : '', r.preferredSite || '', r.preferredNac || ''].map(csvCell).join(','));
    }
    return lines.join('\n') + '\n';
  }

  // "0x1C13" -> "7187"; "/regex/" and plain decimals pass through unchanged. Returns null if unusable.
  function normalizeUnit(raw) {
    const s = String(raw).trim();
    if (!s) return null;
    if (/^\/.*\/$/.test(s) && s.length > 2) {
      try { new RegExp(s.slice(1, -1)); return s; } catch (e) { return null; }
    }
    if (/^0x[0-9a-f]+$/i.test(s)) return String(parseInt(s, 16));
    if (/^\d+$/.test(s)) return String(parseInt(s, 10));
    return null;
  }

  // Lines of "ID,name" -> { rows, bad } where bad lists unreadable line numbers.
  function parseUnitLines(text) {
    const rows = [], bad = [];
    String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, i) => {
      if (!line.trim() || line.trim().startsWith('#')) return;
      // A regex ID may itself contain commas, so split after its closing "/".
      const cut = line.startsWith('/') ? (line.indexOf('/,', 1) < 0 ? -1 : line.indexOf('/,', 1) + 1) : line.indexOf(',');
      if (cut < 0) { bad.push(i + 1); return; }
      const unit = normalizeUnit(line.slice(0, cut));
      const name = line.slice(cut + 1).trim();
      if (unit == null || !name) { bad.push(i + 1); return; }
      rows.push({ unit, name });
    });
    return { rows, bad };
  }

  function unitsToText(rows) {
    return rows.map((r) => `${r.unit},${r.name}`).join('\n') + (rows.length ? '\n' : '');
  }

  // Which service a Tag belongs to, for the row's colour rail. Anything not recognised is "other".
  function serviceOf(tag) {
    const t = String(tag == null ? '' : tag).trim().toLowerCase();
    if (/^law\b/.test(t)) return 'law';
    if (/^fire\b/.test(t)) return 'fire';
    if (/^(ems|hospital|medic)/.test(t)) return 'ems';
    if (/^corrections?\b/.test(t)) return 'corrections';
    if (/^public works\b/.test(t)) return 'works';
    if (/^(interop|multi)/.test(t)) return 'multi';
    if (/^emergency ops\b/.test(t)) return 'ops';
    return 'other';
  }

  // A talkgroup number in hex, the way radio programmers usually write it.
  function hex(n) {
    const v = Number(n);
    return Number.isInteger(v) && v >= 0 ? '0x' + v.toString(16).toUpperCase() : '';
  }

  // Encrypted, or partly encrypted: the mode letters include E.
  const isEncrypted = (mode) => /e/i.test(String(mode == null ? '' : mode));

  // Talkgroup numbers as one list to paste into another setting: sorted, no repeats, "4364, 4294" style.
  function idList(numbers) {
    const set = new Set();
    for (const n of numbers) { if (n == null || n === '' || typeof n === 'boolean') continue; const v = Number(n); if (Number.isInteger(v) && v >= 0) set.add(v); }
    return [...set].sort((a, b) => a - b).join(', ');
  }

  // The groups the "Show" menu offers: each is a Set of talkgroup numbers.
  function problemSets(rows) {
    const out = { noAlpha: new Set(), noTag: new Set(), noCategory: new Set(), duplicate: new Set(), ignored: new Set(), encrypted: new Set() };
    const byName = new Map();
    for (const r of rows) {
      const n = Number(r.number);
      if (!String(r.alphaTag == null ? '' : r.alphaTag).trim()) out.noAlpha.add(n);
      if (!String(r.tag == null ? '' : r.tag).trim()) out.noTag.add(n);
      if (!String(r.category == null ? '' : r.category).trim()) out.noCategory.add(n);
      if (r.ignore) out.ignored.add(n);
      if (isEncrypted(r.mode)) out.encrypted.add(n);
      const key = String(r.alphaTag == null ? '' : r.alphaTag).trim().toLowerCase();
      if (key) { if (!byName.has(key)) byName.set(key, []); byName.get(key).push(n); }
    }
    for (const list of byName.values()) if (list.length > 1) list.forEach((n) => out.duplicate.add(n));
    return out;
  }

  // 20261230-104501, for backup file names (local time).
  function stamp(d) {
    const p = (v, w = 2) => String(v).padStart(w, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }

  const api = { FIELDS, defaults, detectSeparator, parseDelimited, parseTalkgroupCsv, diffTalkgroups,
    mergeTalkgroups, talkgroupsToCsv, normalizeUnit, parseUnitLines, unitsToText, serviceOf, hex,
    isEncrypted, idList, problemSets, stamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TGLogic = api;
})(typeof self !== 'undefined' ? self : this);
