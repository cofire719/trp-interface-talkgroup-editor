// /api/client.js is an ES module served by the recorder; this file is loaded with type="module".
import { TrunkClient } from '/api/client.js';

(function () {
  'use strict';

  const L = window.TGLogic;
  const rec = new TrunkClient();
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s) => document.querySelector(s);
  const fmt = (n) => Number(n).toLocaleString();
  // A talkgroup or radio number with its hex form beside it.
  const numCell = (v) => `<td class="num"><span class="n">${esc(v)}</span> <span class="hex">${esc(/^\d+$/.test(String(v)) ? L.hex(v) : '')}</span></td>`;
  const PAGE = 500;
  const TG_FIELDS = ['alphaTag', 'description', 'tag', 'category'];

  const S = {
    system: '',
    tab: 'talkgroups',
    sort: { key: 'number', dir: 1 },
    tgLimit: PAGE,
    unLimit: PAGE,
    tgEdits: {},   // system -> number -> { field: value }
    unEdits: {},   // system -> unit(string) -> name
    unknown: [],   // { system, number, alpha, name, picked }
    ownNames: {},  // system -> [{ unit, name }]
    sel: {},       // system -> Set of selected talkgroup numbers
    problem: 'all', // which group the "Show" menu is on
    sets: null,    // problem groups for the current system
    preview: null,
    pending: false,
    pointerDown: false,
    waited: false, // true once we've waited a few seconds for the first connection
    index: new Map(),
  };

  // ---------- helpers ----------
  const canWrite = () => rec.connected && rec.access === 'control';
  // rec.talkgroupRows holds the rows as first sent; rec.talkgroups(sys) has later single-row edits applied, so prefer it.
  const rows = (sys = S.system) => {
    if (typeof rec.talkgroups === 'function') { try { const r = rec.talkgroups(sys); if (Array.isArray(r)) return r; } catch (e) { /* fall back */ } }
    return (rec.talkgroupRows && rec.talkgroupRows[sys]) || [];
  };
  const own = (sys = S.system) => S.ownNames[sys] || [];
  const selSet = (sys = S.system) => (S.sel[sys] = S.sel[sys] || new Set());
  const LABELS = { alphaTag: 'Alpha tag', description: 'Description', tag: 'Tag', category: 'Category' };
  const PROBLEMS = [
    ['all', 'Show: all'], ['noAlpha', 'No alpha tag'], ['noTag', 'No tag'], ['noCategory', 'No category'],
    ['duplicate', 'Duplicate alpha tag'], ['encrypted', 'Encrypted'], ['ignored', 'Ignored'],
  ];
  // The selected numbers that are still in this system's file, ascending.
  const selected = () => { const set = selSet(); const keep = [...set].filter((n) => S.index.has(n)); if (keep.length !== set.size) S.sel[S.system] = new Set(keep); return keep.sort((a, b) => a - b); };

  // Copies text to the clipboard. The recorder's page is often plain http on a LAN, where navigator.clipboard is unavailable, so fall back to a hidden textarea.
  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* fall back */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function systems() {
    const set = new Set();
    const cfg = rec.config && rec.config.systems;
    if (Array.isArray(cfg)) cfg.forEach((s) => s && s.shortName && set.add(s.shortName));
    Object.keys(rec.talkgroupRows || {}).forEach((k) => set.add(k));
    Object.keys(rec.aliases || {}).forEach((k) => set.add(k));
    Object.keys(S.ownNames).forEach((k) => set.add(k));
    return [...set].sort();
  }

  // Redraws only when the markup differs, so idle recorder messages never rebuild (and break) a cell being clicked.
  function setHtml(el, html) {
    if (el._html === html) return;
    el._html = html;
    el.innerHTML = html;
  }

  let toastTimer;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 8000 : 3500);
  }

  function dirtyCount() {
    let n = 0;
    for (const sys of Object.values(S.tgEdits)) n += Object.keys(sys).length;
    for (const sys of Object.values(S.unEdits)) n += Object.keys(sys).length;
    return n;
  }

  function renderDirty() {
    const n = dirtyCount();
    $('#dirty').hidden = n === 0;
    $('#dirty-text').textContent = `${n} unsaved change${n === 1 ? '' : 's'}`;
    $('#dirty-apply').disabled = !canWrite();
  }

  // ---------- header, banner, tabs ----------
  function renderTop() {
    const list = systems();
    if (!list.includes(S.system)) S.system = list.find((s) => rows(s).length) || list[0] || '';
    const sel = $('#system');
    const want = list.map((s) => `<option value="${esc(s)}"${s === S.system ? ' selected' : ''}>${esc(s)}</option>`).join('');
    if (sel.dataset.sig !== want) { sel.innerHTML = want || '<option value="">(no systems yet)</option>'; sel.dataset.sig = want; }
    sel.value = S.system;

    const chip = $('#conn');
    if (rec.connected) { chip.textContent = `connected · ${rec.access || '?'} access`; chip.className = 'chip ok'; }
    else if (!S.waited) { chip.textContent = 'connecting…'; chip.className = 'chip'; }
    else { chip.textContent = rec.reconnecting ? 'reconnecting…' : 'disconnected'; chip.className = 'chip bad'; }

    const b = $('#banner');
    if (rec.connected && rec.access !== 'control') {
      b.hidden = false;
      b.textContent = 'This page has listen access, so it can read but not change anything. On the recorder\'s Interfaces page, give "Talkgroup and Unit Editor" control access.';
    } else if (!rec.connected && S.waited) {
      b.hidden = false;
      b.innerHTML = 'Not connected to the recorder. If it requires sign-in, <a href="/signin">sign in here</a> (an Admin role is needed to edit), then reload this page.';
    } else b.hidden = true;
  }

  function showTab(name) {
    S.tab = name;
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'tab-' + name; });
    render(true);
  }

  // ---------- talkgroups tab ----------
  function tgView() {
    const q = $('#tg-filter').value.trim().toLowerCase();
    const onlyChanged = $('#tg-changed').checked;
    const ed = S.tgEdits[S.system] || {};
    S.sets = L.problemSets(rows());
    const group = S.problem !== 'all' ? S.sets[S.problem] : null;
    let list = rows().filter((r) => {
      if (group && !group.has(Number(r.number))) return false;
      if (onlyChanged && !ed[r.number]) return false;
      if (!q) return true;
      return [r.number, r.alphaTag, r.description, r.tag, r.category].some((v) => String(v ?? '').toLowerCase().includes(q));
    });
    const { key, dir } = S.sort;
    list = list.slice().sort((a, b) => {
      if (key === 'number') return (a.number - b.number) * dir;
      if (key === 'ignore') return ((a.ignore ? 1 : 0) - (b.ignore ? 1 : 0)) * dir;
      return String(a[key] ?? '').toLowerCase().localeCompare(String(b[key] ?? '').toLowerCase()) * dir;
    });
    return list;
  }

  function renderTalkgroups() {
    const all = rows();
    $('#n-tg').textContent = all.length ? fmt(all.length) : '';
    S.index = new Map(all.map((r) => [Number(r.number), r]));
    const list = tgView();
    const shown = list.slice(0, S.tgLimit);
    const ed = S.tgEdits[S.system] || {};
    const dis = canWrite() ? '' : ' disabled';
    const picked = selSet();
    const arrow = (k) => (S.sort.key === k ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : '');
    const th = (k, label) => `<th data-k="${k}">${label}${arrow(k)}</th>`;
    const inp = (r, f, e) => `<input type="text" data-f="${f}" value="${esc(e && f in e ? e[f] : r[f])}"${dis}>`;
    const body = shown.map((r) => {
      const e = ed[r.number];
      const ig = e && 'ignore' in e ? e.ignore : !!r.ignore;
      const svc = L.serviceOf(e && 'tag' in e ? e.tag : r.tag);
      const isSel = picked.has(Number(r.number));
      const cls = [e ? 'dirty' : '', ig ? 'ign' : '', isSel ? 'sel' : ''].filter(Boolean).join(' ');
      const enc = L.isEncrypted(r.mode);
      const cell = (f) => (f === 'tag' ? `<td class="tagcell" data-label="${LABELS[f]}"><i class="dot" aria-hidden="true"></i>${inp(r, f, e)}</td>` : `<td data-label="${LABELS[f]}">${inp(r, f, e)}</td>`);
      return `<tr data-n="${r.number}" data-svc="${svc}"${cls ? ` class="${cls}"` : ''}>` +
        `<td class="selcell"><input type="checkbox" data-f="sel" aria-label="Select ${esc(r.number)}"${isSel ? ' checked' : ''}></td>` +
        numCell(r.number) + `<td class="modecell"><span class="mode${enc ? ' enc' : ''}"${enc ? ' title="Encrypted, or partly encrypted"' : ''}>${esc(r.mode)}</span></td>` +
        TG_FIELDS.map(cell).join('') +
        `<td class="igncell" data-label="Ignore"><input type="checkbox" data-f="ignore" aria-label="Ignore ${esc(r.number)}"${ig ? ' checked' : ''}${dis}></td></tr>`;
    }).join('');
    setHtml($('#tg-table'), `<thead><tr><th class="selcell"></th>${th('number', 'TG')}${th('mode', 'Mode')}${th('alphaTag', 'Alpha tag')}` +
      `${th('description', 'Description')}${th('tag', 'Tag')}${th('category', 'Category')}${th('ignore', 'Ignore')}</tr></thead>` +
      `<tbody>${body || `<tr><td colspan="8" class="muted">${all.length ? 'No talkgroups match.' : 'No talkgroups in this system\'s file yet.'}</td></tr>`}</tbody>`);
    $('#tg-count').textContent = list.length === all.length ? '' : `${fmt(list.length)} of ${fmt(all.length)}`;
    // the "Show" menu, with how many talkgroups are in each group
    const psel = $('#tg-problem');
    const popts = PROBLEMS.map(([k, label]) => `<option value="${k}"${k === S.problem ? ' selected' : ''}>${esc(k === 'all' ? `${label} (${fmt(all.length)})` : `${label} (${fmt(S.sets[k].size)})`)}</option>`).join('');
    if (psel.dataset.sig !== popts) { psel.innerHTML = popts; psel.dataset.sig = popts; }
    psel.value = S.problem;
    const sv = `${S.sort.key}:${S.sort.dir}`;
    const ssel = $('#tg-sort');
    if ([...ssel.options].some((o) => o.value === sv)) ssel.value = sv;
    renderBulk(list);
    const more = $('#tg-more');
    more.hidden = list.length <= shown.length;
    setHtml(more, `Showing ${shown.length} of ${list.length}. <a href="#" id="tg-show-more">Show ${Math.min(PAGE, list.length - shown.length)} more</a>`);
  }

  // The select-all box and the bulk bar. `list` is every talkgroup the filters match (not only the rows drawn).
  function renderBulk(list = tgView()) {
    const set = selSet();
    const n = selected().length;
    const all = list.length > 0 && list.every((r) => set.has(Number(r.number)));
    const box = $('#tg-selall');
    box.checked = all;
    box.indeterminate = !all && list.some((r) => set.has(Number(r.number)));
    $('#tg-selall-text').textContent = `Select all ${fmt(list.length)} matching`;
    $('#bulk').hidden = n === 0;
    $('#bulk-n').textContent = `${fmt(n)} selected`;
    $('#bulk-stage').disabled = !canWrite();
  }

  function stageTg(number, field, value) {
    const row = S.index.get(number);
    if (!row) return;
    const orig = field === 'ignore' ? !!row.ignore : String(row[field] ?? '');
    const sys = (S.tgEdits[S.system] = S.tgEdits[S.system] || {});
    const e = (sys[number] = sys[number] || {});
    if (value === orig) delete e[field]; else e[field] = value;
    if (!Object.keys(e).length) delete sys[number];
    if (!Object.keys(sys).length) delete S.tgEdits[S.system];
  }

  // ---------- heard, not in file ----------
  function renderUnknown() {
    S.unknown = S.unknown.filter((u) => !rows(u.system).some((r) => Number(r.number) === u.number));
    $('#n-unk').textContent = S.unknown.length ? fmt(S.unknown.length) : '';
    const dis = canWrite() ? '' : ' disabled';
    $('#unk-add').disabled = $('#unk-ignore').disabled = !canWrite();
    const body = S.unknown.map((u, i) =>
      `<tr data-i="${i}"><td><input type="checkbox" data-f="picked" aria-label="Select ${esc(u.number)}"${u.picked ? ' checked' : ''}></td>` +
      `<td>${esc(u.system)}</td>${numCell(u.number)}<td class="muted">${esc(u.alpha)}</td>` +
      `<td><input type="text" data-f="name" value="${esc(u.name)}" placeholder="Alpha tag"${dis}></td></tr>`).join('');
    setHtml($('#unk-table'), '<thead><tr><th></th><th>System</th><th>TG</th><th>Heard as</th><th>Name to save</th></tr></thead>' +
      `<tbody>${body || '<tr><td colspan="5" class="muted">Nothing yet. New talkgroups appear here as the recorder hears them.</td></tr>'}</tbody>`);
  }

  function addUnknown(asIgnored) {
    const picked = S.unknown.filter((u) => u.picked);
    if (!picked.length) return toast('Tick the talkgroups to add first.', true);
    const bySystem = {};
    picked.forEach((u) => (bySystem[u.system] = bySystem[u.system] || []).push(u));
    for (const [sys, list] of Object.entries(bySystem)) {
      const fresh = list.map((u) => ({ ...L.defaults(u.number), alphaTag: u.name || u.alpha || '', ignore: asIgnored, priority: asIgnored ? -1 : 1 }));
      rec.setTalkgroups(sys, [...rows(sys), ...fresh]);
    }
    S.unknown = S.unknown.filter((u) => !u.picked);
    toast(`Sent ${picked.length} talkgroup${picked.length === 1 ? '' : 's'}${asIgnored ? ' as ignored' : ''}.`);
    render(true);
  }

  // ---------- radios tab ----------
  function unitRows() {
    const sys = S.system;
    const aliases = (rec.aliases && rec.aliases[sys]) || {};
    const ed = S.unEdits[sys] || {};
    const map = new Map();
    own(sys).forEach((r) => map.set(String(r.unit), { unit: String(r.unit), name: r.name, alias: aliases[r.unit] || '' }));
    Object.keys(aliases).forEach((u) => { if (!map.has(String(u))) map.set(String(u), { unit: String(u), name: '', alias: aliases[u] }); });
    Object.keys(ed).forEach((u) => { if (!map.has(u)) map.set(u, { unit: u, name: '', alias: '' }); });
    const q = $('#un-filter').value.trim().toLowerCase();
    return [...map.values()]
      .filter((r) => !q || r.unit.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || String(r.alias).toLowerCase().includes(q))
      .sort((a, b) => (!!b.name - !!a.name) || (/^\d+$/.test(a.unit) && /^\d+$/.test(b.unit) ? a.unit - b.unit : a.unit.localeCompare(b.unit)));
  }

  function renderUnits() {
    const list = unitRows();
    const named = own().length;
    $('#n-un').textContent = named ? `${fmt(named)} named` : '';
    const ed = S.unEdits[S.system] || {};
    const dis = canWrite() ? '' : ' disabled';
    const shown = list.slice(0, S.unLimit);
    const body = shown.map((r) => {
      const e = r.unit in ed;
      return `<tr data-u="${esc(r.unit)}"${e ? ' class="dirty"' : ''}>${numCell(r.unit)}` +
        `<td><input type="text" data-f="name" value="${esc(e ? ed[r.unit] : r.name)}" placeholder="(no name)"${dis}></td>` +
        `<td class="muted">${esc(r.alias)}</td></tr>`;
    }).join('');
    setHtml($('#un-table'), '<thead><tr><th>Radio ID</th><th>Name</th><th>Heard on air as</th></tr></thead>' +
      `<tbody>${body || '<tr><td colspan="3" class="muted">No radios yet.</td></tr>'}</tbody>`);
    const more = $('#un-more');
    more.hidden = list.length <= shown.length;
    setHtml(more, `Showing ${shown.length} of ${list.length}. <a href="#" id="un-show-more">Show ${Math.min(PAGE, list.length - shown.length)} more</a>`);
  }

  function stageUnit(unit, name) {
    const orig = (own().find((r) => String(r.unit) === unit) || {}).name || '';
    const sys = (S.unEdits[S.system] = S.unEdits[S.system] || {});
    if (name === orig) delete sys[unit]; else sys[unit] = name;
    if (!Object.keys(sys).length) delete S.unEdits[S.system];
  }

  // ---------- import / export ----------
  function renderPreview() {
    const box = $('#csv-result');
    const p = S.preview;
    if (!p) { setHtml(box, ''); return; }
    const d = p.diff;
    const cols = [...p.present].join(', ') || 'none';
    const cap = (arr, fn) => arr.slice(0, 200).map(fn).join('') + (arr.length > 200 ? `<tr><td colspan="3" class="muted">…and ${arr.length - 200} more</td></tr>` : '');
    setHtml(box,
      `<div class="diff-sum"><span class="add">${d.added.length} new</span><span class="chg">${d.changed.length} changed</span>` +
      `<span>${d.unchanged.length} identical</span><span class="del">${d.missing.length} in the recorder but not in the file</span>` +
      (p.skipped ? `<span class="del">${p.skipped} unreadable row${p.skipped === 1 ? '' : 's'} skipped</span>` : '') + '</div>' +
      `<p class="muted">Columns read from the file: ${esc(cols)}${p.headerless ? ' (headerless form)' : ''}. Only these are compared or changed.</p>` +
      '<div class="scroll"><table><tbody>' +
      cap(d.added, (r) => `<tr><td class="add">new</td><td class="num">${esc(r.number)}</td><td>${esc(r.alphaTag)} ${esc(r.description)}</td></tr>`) +
      cap(d.changed, (c) => `<tr><td class="chg">changed</td><td class="num">${esc(c.number)}</td><td>${c.changes.map((x) => `${esc(x.field)}: ${esc(x.from)} → ${esc(x.to)}`).join('; ')}</td></tr>`) +
      '</tbody></table></div>' +
      '<div class="bar"><button id="csv-merge"' + (canWrite() ? '' : ' disabled') + '>Add new and update changed</button>' +
      '<button id="csv-replace" class="ghost"' + (canWrite() ? '' : ' disabled') + '>Replace everything with the file</button></div>');
  }

  function download(name, text, type = 'text/csv') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- render ----------
  function render(force) {
    const a = document.activeElement;
    if (!force && S.pointerDown) { S.pending = true; return; }
    if (!force && a && a.closest && a.closest('table') && /^(INPUT|TEXTAREA)$/.test(a.tagName)) { S.pending = true; return; }
    S.pending = false;
    renderTop();
    renderTalkgroups();
    renderUnknown();
    renderUnits();
    renderDirty();
    if (S.tab === 'import') renderPreview();
  }
  let t1 = 0, t2 = 0;
  const soon = () => { clearTimeout(t1); t1 = setTimeout(() => render(false), 250); };
  const slow = () => { clearTimeout(t2); t2 = setTimeout(() => render(false), 1500); };

  // ---------- events from the recorder ----------
  ['hello', 'talkgroups', 'talkgroupEdited', 'unitAlias', 'units', 'connection', 'config'].forEach((t) => rec.on(t, soon));
  rec.on('change', slow); // fires after every message (status, spectrum…): catch-all only
  rec.on('unitNames', (m) => {
    if (m && m.system) S.ownNames[m.system] = (m.unitNames || []).map((r) => ({ unit: String(r.unit), name: r.name }));
    soon();
  });
  rec.on('monitorEvent', (m) => {
    if (!m || m.kind !== 'tgFirstSeen') return;
    const number = Number(m.talkgroup);
    if (S.unknown.some((u) => u.system === m.system && u.number === number)) return;
    if (rows(m.system).some((r) => Number(r.number) === number)) return;
    S.unknown.push({ system: m.system, number, alpha: m.alphaTag || '', name: m.alphaTag || '', picked: false });
    soon();
  });
  rec.on('error', (m) => toast(`The recorder refused that: ${(m && (m.text || m.message || m.error)) || JSON.stringify(m)}`, true));

  // ---------- UI events ----------
  document.addEventListener('focusout', () => { if (S.pending) setTimeout(() => render(false), 0); });
  document.addEventListener('pointerdown', () => { S.pointerDown = true; });
  document.addEventListener('pointerup', () => { S.pointerDown = false; if (S.pending) setTimeout(() => render(false), 0); });
  document.addEventListener('pointercancel', () => { S.pointerDown = false; });

  $('#system').addEventListener('change', (e) => { S.system = e.target.value; S.preview = null; S.tgLimit = S.unLimit = PAGE; render(true); });
  document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) showTab(b.dataset.tab); });
  $('#tg-filter').addEventListener('input', () => { S.tgLimit = PAGE; renderTalkgroups(); });
  $('#tg-changed').addEventListener('change', () => renderTalkgroups());
  $('#tg-problem').addEventListener('change', (e) => { S.problem = e.target.value; S.tgLimit = PAGE; renderTalkgroups(); });
  $('#tg-sort').addEventListener('change', (e) => { const [key, dir] = e.target.value.split(':'); S.sort = { key, dir: Number(dir) }; renderTalkgroups(); });
  $('#tg-selall').addEventListener('change', (e) => {
    const set = selSet();
    for (const r of tgView()) { if (e.target.checked) set.add(Number(r.number)); else set.delete(Number(r.number)); }
    renderTalkgroups();
  });
  $('#bulk-clear').addEventListener('click', () => { S.sel[S.system] = new Set(); renderTalkgroups(); });
  $('#bulk-copy').addEventListener('click', async () => {
    const ids = selected();
    if (!ids.length) return;
    const text = L.idList(ids);
    if (await copyText(text)) toast(`Copied ${fmt(ids.length)} talkgroup ID${ids.length === 1 ? '' : 's'}.`);
    else toast(`Could not copy automatically. The IDs: ${text}`, true);
  });
  $('#bulk-stage').addEventListener('click', () => {
    if (!canWrite()) return toast('No control access.', true);
    const ids = selected();
    const tag = $('#bulk-tag').value.trim(), cat = $('#bulk-cat').value.trim(), ign = $('#bulk-ignore').value;
    if (!ids.length) return;
    if (!tag && !cat && !ign) return toast('Enter a tag or a category, or choose an ignore option, first.', true);
    for (const n of ids) {
      if (tag) stageTg(n, 'tag', tag);
      if (cat) stageTg(n, 'category', cat);
      if (ign) stageTg(n, 'ignore', ign === 'on');
    }
    $('#bulk-tag').value = ''; $('#bulk-cat').value = ''; $('#bulk-ignore').value = '';
    toast(`Staged changes for ${fmt(ids.length)} talkgroup${ids.length === 1 ? '' : 's'}. Press Apply to send them.`);
    render(true);
  });
  $('#un-filter').addEventListener('input', () => { S.unLimit = PAGE; renderUnits(); });

  $('#tg-table').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-k]');
    if (!th) return;
    S.sort = { key: th.dataset.k, dir: S.sort.key === th.dataset.k ? -S.sort.dir : 1 };
    renderTalkgroups();
  });
  const onTg = (e) => {
    const el = e.target.closest('[data-f]');
    const tr = e.target.closest('tr[data-n]');
    if (!el || !tr) return;
    if (el.dataset.f === 'sel') {
      const set = selSet(); const n = Number(tr.dataset.n);
      if (el.checked) set.add(n); else set.delete(n);
      tr.classList.toggle('sel', el.checked);
      renderBulk();
      return;
    }
    stageTg(Number(tr.dataset.n), el.dataset.f, el.type === 'checkbox' ? el.checked : el.value);
    tr.classList.toggle('dirty', !!(S.tgEdits[S.system] || {})[tr.dataset.n]);
    if (el.dataset.f === 'tag') tr.dataset.svc = L.serviceOf(el.value);
    if (el.dataset.f === 'ignore') tr.classList.toggle('ign', el.checked);
    renderDirty();
  };
  $('#tg-table').addEventListener('input', onTg);
  $('#tg-table').addEventListener('change', onTg);
  $('#tg-table').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input[type=text]')) e.target.blur(); });
  $('#tg-more').addEventListener('click', (e) => { if (e.target.id === 'tg-show-more') { e.preventDefault(); S.tgLimit += PAGE; renderTalkgroups(); } });
  $('#un-more').addEventListener('click', (e) => { if (e.target.id === 'un-show-more') { e.preventDefault(); S.unLimit += PAGE; renderUnits(); } });

  $('#unk-table').addEventListener('input', (e) => {
    const tr = e.target.closest('tr[data-i]'); const el = e.target.closest('[data-f]');
    if (!tr || !el) return;
    const u = S.unknown[Number(tr.dataset.i)];
    if (el.dataset.f === 'picked') u.picked = el.checked; else u.name = el.value;
  });
  $('#unk-add').addEventListener('click', () => addUnknown(false));
  $('#unk-ignore').addEventListener('click', () => addUnknown(true));
  $('#unk-clear').addEventListener('click', () => { S.unknown = []; render(true); });

  $('#un-table').addEventListener('input', (e) => {
    const tr = e.target.closest('tr[data-u]');
    if (!tr || !e.target.matches('[data-f=name]')) return;
    stageUnit(tr.dataset.u, e.target.value.trim());
    tr.classList.toggle('dirty', tr.dataset.u in (S.unEdits[S.system] || {}));
    renderDirty();
  });
  $('#un-table').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input[type=text]')) e.target.blur(); });
  $('#un-add').addEventListener('click', () => {
    const unit = L.normalizeUnit($('#un-new-id').value);
    const name = $('#un-new-name').value.trim();
    if (unit == null || !name) return toast('Enter a radio ID (decimal, 0x hex or /regex/) and a name.', true);
    stageUnit(unit, name);
    $('#un-new-id').value = ''; $('#un-new-name').value = '';
    render(true);
  });

  $('#dirty-discard').addEventListener('click', () => { S.tgEdits = {}; S.unEdits = {}; render(true); });
  $('#dirty-apply').addEventListener('click', () => {
    if (!canWrite()) return toast('No control access.', true);
    let n = 0;
    for (const [sys, byNum] of Object.entries(S.tgEdits)) {
      for (const [num, edit] of Object.entries(byNum)) { rec.setTalkgroup(sys, Number(num), edit); n++; }
    }
    for (const [sys, byUnit] of Object.entries(S.unEdits)) {
      for (const [unit, name] of Object.entries(byUnit)) { rec.setUnitName(sys, unit, name); n++; }
    }
    S.tgEdits = {}; S.unEdits = {};
    toast(`Sent ${n} change${n === 1 ? '' : 's'} to the recorder.`);
    render(true);
  });

  $('#csv-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) { $('#csv-text').value = await f.text(); $('#csv-preview').click(); }
  });
  $('#csv-preview').addEventListener('click', () => {
    const parsed = L.parseTalkgroupCsv($('#csv-text').value);
    if (!parsed.rows.length) { S.preview = null; renderPreview(); return toast('No talkgroup rows found. A header row needs a Decimal column.', true); }
    S.preview = { ...parsed, diff: L.diffTalkgroups(rows(), parsed.rows, parsed.present) };
    renderPreview();
  });
  $('#csv-result').addEventListener('click', (e) => {
    const p = S.preview;
    if (!p || !canWrite()) return;
    if (e.target.id === 'csv-merge') {
      rec.setTalkgroups(S.system, L.mergeTalkgroups(rows(), p.rows, p.present));
      toast(`Sent ${p.diff.added.length} new and ${p.diff.changed.length} changed talkgroups.`);
      S.preview = null; render(true);
    } else if (e.target.id === 'csv-replace') {
      if (!confirm(`Replace all ${rows().length} talkgroups in "${S.system}" with the ${p.rows.length} in the file? Talkgroups not in the file will be removed.\n\nA backup of the current list will download first.`)) return;
      download(`${S.system}.talkgroups.backup-${L.stamp(new Date())}.csv`, L.talkgroupsToCsv(rows()));
      rec.setTalkgroups(S.system, p.rows);
      toast(`Replaced with ${p.rows.length} talkgroups.`);
      S.preview = null; render(true);
    }
  });
  $('#csv-export').addEventListener('click', () => download(`${S.system || 'system'}.talkgroups.csv`, L.talkgroupsToCsv(rows())));

  $('#un-load').addEventListener('click', () => { $('#un-text').value = L.unitsToText(own()); });
  $('#un-replace').addEventListener('click', () => {
    if (!canWrite()) return toast('No control access.', true);
    const { rows: list, bad } = L.parseUnitLines($('#un-text').value);
    if (bad.length) return toast(`Fix line${bad.length === 1 ? '' : 's'} ${bad.slice(0, 8).join(', ')}: need "ID,name" with a decimal, 0x hex or /regex/ ID.`, true);
    if (!confirm(`Replace the ${own().length} radio names for "${S.system}" with these ${list.length}?${own().length ? '\n\nA backup of the current names will download first.' : ''}`)) return;
    if (own().length) download(`${S.system}.radio-names.backup-${L.stamp(new Date())}.txt`, L.unitsToText(own()), 'text/plain');
    rec.setUnitNames(S.system, list.map((r) => ({ unit: r.unit, name: r.name })));
    toast(`Sent ${list.length} radio names.`);
  });

  window.addEventListener('beforeunload', (e) => { if (dirtyCount()) { e.preventDefault(); e.returnValue = ''; } });
  setTimeout(() => { S.waited = true; render(true); }, 4000);
  render(true);
})();
