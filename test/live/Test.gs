// TEST COPY ONLY. Pushed to the "Yule Duel TEST" project, never to the real game.
// Lets test/live.js seed fake players and move the clock through the web API.
// Every call needs the "test key" from the Config tab.

// Run once from the Apps Script editor: approves permissions and creates the tabs and key.
function testSetup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(TABS).forEach(n => { if (!ss.getSheetByName(n)) ss.insertSheet(n); });
  const cfg = ss.getSheetByName('Config');
  cfg.getRange('B:B').setNumberFormat('@');
  if (cfg.getLastRow() === 0) cfg.appendRow(['key', 'value']);
  const have = cfg.getDataRange().getValues().map(r => r[0]);
  CONFIG_DEFAULTS.filter(([k]) => have.indexOf(k) < 0).forEach(r => cfg.appendRow(r));
  if (!config()['test key']) setConfig('test key', Utilities.getUuid().replace(/-/g, ''));
  if (!config()['card folder id']) setConfig('card folder id', DriveApp.createFolder('Yule Duel TEST Cards').getId());
  // Touch the trigger service so its permission is approved now too.
  installTicker();
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log('Test setup done.');
}

function testApi(req) {
  const key = String(config()['test key'] || '');
  if (!key || req.key !== key) return json({ ok: false, error: 'Bad test key.' });
  const fn = TEST_ACTIONS[req.do];
  if (!fn) return json({ ok: false, error: 'Unknown test action.' });
  return json(Object.assign({ ok: true }, fn(req) || {}));
}

const TEST_COLORS = { elf: '#1f6b45', reindeer: '#8a2f2f', snowman: '#2b5f8f' };

const TEST_ACTIONS = {
  // Fresh game with n fake players (plus one staff member who never submitted).
  seed(req) {
    const n = Number(req.n) || 23;
    const ss = SpreadsheetApp.getActive();
    ss.getSheets().filter(s => /^Snapshot D\d+$/.test(s.getName())).forEach(s => ss.deleteSheet(s));
    const rows = [];
    for (let i = 0; i < n; i++) {
      const suit = SUITS[(i * 7 + (i % 4)) % 3];
      rows.push(['fake' + (i + 1) + '@royhart.org', 'Fake Player ' + (i + 1), 'Fakey ' + (i + 1), suit,
        (i + 1).toString(16).padStart(32, '0'), '', new Date(), '', 0, '']);
    }
    rows.push(['viewer@royhart.org', 'Viewer Only', '', '', 'f'.repeat(32), '', '', '', 0, '']);
    rows.forEach(r => { while (r.length < TABS.Players.length) r.push(''); }); // match the header width
    tab('Players').getRange('E:E').setNumberFormat('@'); // before writing, or Sheets turns tokens into numbers
    writeRows('Players', TABS.Players, rows);
    writeRows('Cards', CARD_HEAD, []);
    writeRows('Matches', MATCH_HEAD, []);
    writeRows('Art', ['email', 'art'], rows.slice(0, n).map(r => [r[0], fakeArt(r[2], r[3])]));
    CacheService.getScriptCache().removeAll(rows.map(r => 'art:' + r[0]));
    setConfig('current day', '0');
    setConfig('reminders', 'off'); // fake addresses: never email them
    setConfig('start date', '2026-12-14');
    setConfig('lock time', '10:00');
    return { players: n };
  },
  deal() { startGame(Math.random); return { day: gameConfig().day }; },
  // Moves the current day's lock to `minutes` from now (negative = already passed).
  clock(req) {
    const g = gameConfig();
    const first = new Date(Date.now() + Number(req.minutes) * 60000 - (Math.max(g.day, 1) - 1) * 86400000);
    setConfig('start date', Utilities.formatDate(first, TZ, 'yyyy-MM-dd'));
    setConfig('lock time', Utilities.formatDate(first, TZ, 'HH:mm'));
    return { lockAt: lockAt(gameConfig(), Math.max(g.day, 1)).toISOString() };
  },
  tick() { tick(); return { day: gameConfig().day }; },
  rerun() { playDay(gameConfig().day - 1, true, Math.random); return { day: gameConfig().day }; },
  remove(req) { removePlayer(String(req.email)); return {}; },
  dump() {
    return {
      config: gameConfig(),
      cards: loadCards(),
      matches: loadMatches().map(m => ({ day: m.day, round: m.round, id: m.id, a: m.a, b: m.b, la: m.la, lb: m.lb, res: m.res })),
      players: loadPlayers().map(p => ({ email: p.email, suit: p.suit, token: p.token, seen: p.seen, removed: p.removed, submitted: p.submitted })),
      draws: loadDraws(),
      snapshots: SpreadsheetApp.getActive().getSheets().map(s => s.getName()).filter(n => /^Snapshot/.test(n)),
    };
  },
  trigger() {
    installTicker();
    const n = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'tick').length;
    ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
    return { triggers: n };
  },
};

function fakeArt(name, suit) {
  const ini = name.split(' ').map(w => w[0]).join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 270 378"><rect width="270" height="378" fill="' + TEST_COLORS[suit] + '"/>' +
    '<ellipse cx="135" cy="160" rx="68" ry="84" fill="#f0c9a8"/><text x="135" y="178" font-size="48" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="#4A2F78">' + ini + '</text>' +
    '<rect x="9" y="315" width="252" height="54" fill="#fff"/><text x="135" y="348" font-size="22" text-anchor="middle" font-family="sans-serif" font-weight="800" fill="#4A2F78">' + name + '</text></svg>';
  return 'data:image/svg+xml;base64,' + Utilities.base64Encode(svg);
}
