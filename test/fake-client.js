// Stand-in for the recorder's /api/client.js (an ES module, like the real one), only for the smoke test. Records every write in window.__calls.
window.__calls = [];
export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export class TrunkClient {
  constructor() {
    const access = new URLSearchParams(location.search).get('access') || 'control';
    this.handlers = {};
    const down = new URLSearchParams(location.search).get('connected') === '0';
    this.connected = !down; this.reconnecting = false; this.access = down ? undefined : access;
    if (down) { this.config = null; this.talkgroupRows = {}; this.aliases = {}; window.__rec = this; return; }
    this.config = { systems: [{ shortName: 'pueblo' }, { shortName: 'other' }] };
    this.talkgroupRows = {
      pueblo: [
        { number: 101, mode: 'D', alphaTag: 'PD Disp', description: 'Police dispatch', tag: 'Law Dispatch', category: 'Law', priority: 1, preferredNac: 0, preferredSite: 0, ignore: false, comment: '', extra: [] },
        { number: 102, mode: 'DE', alphaTag: 'PD Tac', description: 'Police tactical', tag: 'Law Tac', category: 'Law', priority: 1, preferredNac: 0, preferredSite: 0, ignore: false, comment: '', extra: [] },
        { number: 201, mode: 'D', alphaTag: 'Fire Disp', description: 'Fire dispatch', tag: 'Fire Dispatch', category: 'Fire', priority: 1, preferredNac: 0, preferredSite: 0, ignore: true, comment: '', extra: [] },
      ],
      other: [],
    };
    this.aliases = { pueblo: { 7187: 'Chief 1', 5000: 'Medic 5' } };
    window.__rec = this;
    window.__calls = [];
    setTimeout(() => { this.emit('unitNames', { system: 'pueblo', unitNames: [{ unit: 7187, name: 'Chief', origin: {} }] }); this.emit('change', {}); }, 0);
    if (typeof window !== 'undefined') window.__tick = () => this.emit('change', {});
  }
  on(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); }
  emit(t, m) { (this.handlers[t] || []).forEach((f) => f(m)); }
  // like the real client: talkgroupRows stays as first sent; talkgroups(sys) applies later edits
  talkgroups(sys) { const ed = (this.edits && this.edits[sys]) || {}; return (this.talkgroupRows[sys] || []).map((r) => (ed[r.number] ? { ...r, ...ed[r.number] } : r)); }
  setTalkgroup(sys, number, edit) {
    window.__calls.push(['setTalkgroup', sys, number, edit]);
    this.edits = this.edits || {}; this.edits[sys] = this.edits[sys] || {}; this.edits[sys][number] = { ...(this.edits[sys][number] || {}), ...edit };
    setTimeout(() => this.emit('talkgroupEdited', { system: sys, talkgroup: number, edit }), 20);
  }
  setTalkgroups(...a) { window.__calls.push(['setTalkgroups', ...a]); }
  setUnitName(...a) { window.__calls.push(['setUnitName', ...a]); }
  setUnitNames(...a) { window.__calls.push(['setUnitNames', ...a]); }
}
