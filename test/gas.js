// Minimal in-memory stand-ins for the Apps Script services Yule Duel uses, so the real
// backend code can run under Node for simulations and local UI testing.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = this.sh.data[this.r - 1 + i] || [];
      const vals = [];
      for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; vals.push(v === undefined ? '' : v); }
      out.push(vals);
    }
    return out;
  }
  setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
  getValue() { return this.getValues()[0][0]; }
  setValue(v) { return this.setValues([[v]]); }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
}

class Sheet {
  constructor(name) { this.name = name; this.data = []; this.hidden = false; }
  set(r, c, v) {
    while (this.data.length < r) this.data.push([]);
    const row = this.data[r - 1];
    while (row.length < c) row.push('');
    row[c - 1] = typeof v === 'string' && v[0] === "'" ? v.slice(1) : v;
  }
  getLastRow() {
    for (let i = this.data.length; i > 0; i--) if (this.data[i - 1].some(v => v !== '' && v !== undefined)) return i;
    return 0;
  }
  getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); }
  getDataRange() { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  getRange(a, b, c, d) { return typeof a === 'string' ? new Range(this, 1, 1, 1, 1) : new Range(this, a, b, c || 1, d || 1); }
  appendRow(arr) { const r = this.getLastRow() + 1; arr.forEach((v, i) => this.set(r, i + 1, v)); return this; }
  clearContents() { this.data = []; return this; }
  hideSheet() { this.hidden = true; return this; }
  setFrozenRows() { return this; }
  getName() { return this.name; }
}

function load(opts = {}) {
  let now = opts.now || Date.now();
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return now; }
  }

  const sheets = new Map();
  const ss = {
    getSheetByName: n => sheets.get(n) || null,
    insertSheet: n => { const s = new Sheet(n); sheets.set(n, s); return s; },
    getSheets: () => [...sheets.values()],
    deleteSheet: s => sheets.delete(s.name),
    getSpreadsheetTimeZone: () => 'America/New_York',
    setSpreadsheetTimeZone() {},
  };
  const log = { mail: [], alerts: [] };
  const ui = {
    Button: { YES: 'YES', NO: 'NO', OK: 'OK' },
    ButtonSet: { YES_NO: 1, OK_CANCEL: 2 },
    alert: (msg) => { log.alerts.push(String(msg)); return 'YES'; },
    prompt: () => ({ getSelectedButton: () => 'OK', getResponseText: () => ui.nextPrompt || '' }),
    createMenu: () => { const m = { addItem: () => m, addSeparator: () => m, addSubMenu: () => m, addToUi: () => m }; return m; },
  };
  const cache = new Map();
  const files = new Map();
  const folder = { getId: () => 'folder1', createFile: blob => { const id = 'file' + (files.size + 1); files.set(id, blob); return { getId: () => id }; } };

  const services = {
    SpreadsheetApp: { getActive: () => ss, getUi: () => ui, openById: () => opts.directory || ss },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return this; }, getContent() { return this.s; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      base64Decode: s => [...Buffer.from(s, 'base64')].map(b => (b > 127 ? b - 256 : b)),
      base64Encode: bytes => Buffer.from(bytes.map(b => (b + 256) % 256)).toString('base64'),
      newBlob: (bytes, type, name) => ({ getBytes: () => bytes, getContentType: () => type, name }),
      formatDate: (d, tz, fmt) => {
        const part = o => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o }).format(new Date(d.getTime()));
        const two = n => String(n).padStart(2, '0');
        const map = {
          yyyy: () => part({ year: 'numeric' }), MMMM: () => part({ month: 'long' }), MM: () => two(part({ month: 'numeric' })),
          dd: () => two(part({ day: 'numeric' })), d: () => part({ day: 'numeric' }), EEEE: () => part({ weekday: 'long' }),
          HH: () => two(Number(part({ hour: 'numeric', hourCycle: 'h23' }))), mm: () => two(part({ minute: 'numeric' })),
          h: () => part({ hour: 'numeric', hour12: true }).replace(/\s?[AP]M/, ''), a: () => part({ hour: 'numeric', hour12: true }).slice(-2),
        };
        return fmt.replace(/'[^']*'|yyyy|MMMM|MM|dd|EEEE|HH|mm|h|a|d/g, t => (t[0] === "'" ? t.slice(1, -1) : map[t]()));
      },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    CacheService: {
      getScriptCache: () => ({
        get: k => cache.get(k) || null,
        put: (k, v) => cache.set(k, v),
        getAll: ks => Object.fromEntries(ks.filter(k => cache.has(k)).map(k => [k, cache.get(k)])),
        putAll: o => Object.entries(o).forEach(([k, v]) => cache.set(k, v)),
        removeAll: ks => ks.forEach(k => cache.delete(k)),
      }),
    },
    DriveApp: {
      createFolder: () => folder,
      getFolderById: () => folder,
      getFileById: id => { const b = files.get(id); if (!b) throw new Error('missing'); return { getBlob: () => b, setTrashed: () => files.delete(id) }; },
    },
    ScriptApp: {
      getProjectTriggers: () => [],
      deleteTrigger() {},
      newTrigger: () => { const t = { timeBased: () => t, everyMinutes: () => t, create: () => t }; return t; },
    },
    Session: { getActiveUser: () => ({ getEmail: () => opts.user || 'admin@royhart.org' }) },
    MailApp: { sendEmail: m => log.mail.push(m), getRemainingDailyQuota: () => 1500 },
    Logger: console,
    console, Date: FakeDate,
  };

  const ctx = vm.createContext(services);
  const dir = path.join(__dirname, '..', 'apps-script');
  // Same order Apps Script loads files in (alphabetical), so cross-file top-level references fail here too.
  const src = fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  vm.runInContext(src, ctx, { filename: 'apps-script' });

  const api = {
    ctx, ss, log, ui, cache, sheets,
    get: n => vm.runInContext(n, ctx),
    setNow: t => { now = typeof t === 'number' ? t : new Date(t).getTime(); },
    now: () => now,
    doGet: params => JSON.parse(ctx.doGet({ parameter: params }).getContent()),
    doPost: body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent()),
  };
  return api;
}

// Small seeded random generator so simulations are repeatable.
function seeded(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = { load, seeded };
