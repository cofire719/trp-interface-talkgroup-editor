// Run with: node test/logic.test.js
const assert = require('node:assert/strict');
const L = require('../interface/logic.js');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('header CSV with aliases, quotes and BOM', () => {
  const csv = '\uFEFFDEC,Mode,AlphaTag,Description,Tag,Group\n# comment\n101,D,"Dispatch","Main, north",Law Dispatch,Law\n\n102,DE,Tac 1,Tac,Law Tac,Law\n';
  const p = L.parseTalkgroupCsv(csv);
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[0].description, 'Main, north');
  assert.equal(p.rows[0].alphaTag, 'Dispatch');
  assert.equal(p.rows[0].category, 'Law');
  assert.equal(p.rows[1].mode, 'DE');
  assert.deepEqual([...p.present].sort(), ['alphaTag', 'category', 'description', 'mode', 'tag']);
});

t('semicolon and tab separators', () => {
  assert.equal(L.parseTalkgroupCsv('Decimal;Alpha Tag\n5;Five\n').rows[0].alphaTag, 'Five');
  assert.equal(L.parseTalkgroupCsv('Decimal\tAlpha Tag\n5\tFive\n').rows[0].alphaTag, 'Five');
});

t('headerless form, with and without priority', () => {
  const a = L.parseTalkgroupCsv('101,65,D,Disp,Dispatch,Law Dispatch,Law\n');
  assert.equal(a.headerless, true);
  assert.equal(a.rows[0].alphaTag, 'Disp');
  assert.equal(a.present.has('priority'), false);
  const b = L.parseTalkgroupCsv('101,65,D,Disp,Dispatch,Law Dispatch,Law,-1\n');
  assert.equal(b.present.has('priority'), true);
  assert.equal(b.rows[0].ignore, true); // negative priority means ignore
});

t('ignore column truthy values; later duplicate wins; bad numbers skipped', () => {
  const p = L.parseTalkgroupCsv('Decimal,Alpha Tag,Ignore\n1,A,x\n1,B,\nabc,C,\n2,D,yes\n');
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows.find((r) => r.number === 1).alphaTag, 'B');
  assert.equal(p.rows.find((r) => r.number === 1).ignore, false);
  assert.equal(p.rows.find((r) => r.number === 2).ignore, true);
  assert.equal(p.skipped, 1);
});

t('diff only compares columns the file carries', () => {
  const current = [
    { ...L.defaults(1), alphaTag: 'A', mode: 'DE', priority: 5 },
    { ...L.defaults(2), alphaTag: 'B' },
    { ...L.defaults(3), alphaTag: 'C' },
  ];
  const p = L.parseTalkgroupCsv('Decimal,Alpha Tag\n1,A\n2,B2\n4,D\n');
  const d = L.diffTalkgroups(current, p.rows, p.present);
  assert.equal(d.unchanged.length, 1); // TG 1: mode/priority not in file, so not a difference
  assert.equal(d.changed.length, 1);
  assert.deepEqual(d.changed[0].changes, [{ field: 'alphaTag', from: 'B', to: 'B2' }]);
  assert.equal(d.added.length, 1);
  assert.deepEqual(d.missing.map((r) => r.number), [3]);
});

t('merge keeps untouched fields and rows', () => {
  const current = [{ ...L.defaults(1), alphaTag: 'A', mode: 'DE', priority: 5, comment: 'keep' }, { ...L.defaults(3), alphaTag: 'C' }];
  const p = L.parseTalkgroupCsv('Decimal,Alpha Tag\n1,A1\n2,New\n');
  const m = L.mergeTalkgroups(current, p.rows, p.present);
  assert.deepEqual(m.map((r) => r.number), [1, 2, 3]);
  assert.equal(m[0].alphaTag, 'A1');
  assert.equal(m[0].mode, 'DE');
  assert.equal(m[0].priority, 5);
  assert.equal(m[0].comment, 'keep');
  assert.equal(m[1].alphaTag, 'New');
});

t('CSV export round-trips', () => {
  const rows = [{ ...L.defaults(7), alphaTag: 'Fire, East', description: 'He said "go"', ignore: true, priority: -1 }];
  const back = L.parseTalkgroupCsv(L.talkgroupsToCsv(rows)).rows[0];
  assert.equal(back.alphaTag, 'Fire, East');
  assert.equal(back.description, 'He said "go"');
  assert.equal(back.ignore, true);
});

t('unit ids: decimal, hex, regex, junk', () => {
  assert.equal(L.normalizeUnit('0x1C13'), '7187');
  assert.equal(L.normalizeUnit(' 042 '), '42');
  assert.equal(L.normalizeUnit('/^1(\\d{3})$/'), '/^1(\\d{3})$/');
  assert.equal(L.normalizeUnit('/(/'), null);
  assert.equal(L.normalizeUnit('abc'), null);
  assert.equal(L.normalizeUnit(''), null);
});

t('unit lines, including a regex containing a comma', () => {
  const { rows, bad } = L.parseUnitLines('# hi\n1234,Engine 1\n0x1C13,Chief\n/^1(\\d{2,3})$/,Station $1\nnonsense\n55,\n');
  assert.deepEqual(rows.map((r) => r.unit), ['1234', '7187', '/^1(\\d{2,3})$/']);
  assert.equal(rows[2].name, 'Station $1');
  assert.deepEqual(bad, [5, 6]);
});

t('service of a tag, for the colour rail', () => {
  const s = L.serviceOf;
  assert.deepEqual(['Law Dispatch', 'Law Tac', 'Law Talk'].map(s), ['law', 'law', 'law']);
  assert.deepEqual(['Fire-Tac', 'Fire Dispatch', 'Fire-Talk'].map(s), ['fire', 'fire', 'fire']);
  assert.deepEqual(['EMS-Tac', 'EMS Dispatch', 'Hospital'].map(s), ['ems', 'ems', 'ems']);
  assert.deepEqual(['Interop', 'Multi-Tac', 'Multi-Dispatch'].map(s), ['multi', 'multi', 'multi']);
  assert.equal(s('Corrections'), 'corrections'); assert.equal(s('Public Works'), 'works'); assert.equal(s('Emergency Ops'), 'ops');
  assert.deepEqual(['Schools', 'Utilities', '', null, undefined, 'Lawn Care'].map(s), ['other', 'other', 'other', 'other', 'other', 'other']);
  assert.equal(s('  law tac '), 'law');
});

t('hex form of a talkgroup number', () => {
  assert.equal(L.hex(4271), '0x10AF'); assert.equal(L.hex(0), '0x0'); assert.equal(L.hex('255'), '0xFF');
  assert.equal(L.hex(-1), ''); assert.equal(L.hex('abc'), ''); assert.equal(L.hex(1.5), '');
});

console.log(`${n} tests passed`);
