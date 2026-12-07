// Game week: deal, lineups, the 10:00 AM lock, results, leaderboard, and admin tools.
// Rules live in Engine.gs; this file only moves data between the Sheet and the engine.

const CARD_HEAD = ['copy ID', 'featured player', 'current owner', 'acquired day'];
const MATCH_HEAD = ['day', 'round', 'match ID', 'player A', 'player B', 'lineup A', 'lineup B', 'results'];
const MC = { day: 0, round: 1, id: 2, a: 3, b: 4, la: 5, lb: 6, res: 7 };
const ART_MAX_CHARS = 45000; // fits in one Sheet cell (50,000 limit)
const TOP_N = 25;

// ---------- Sheet I/O ----------

function tab(name) {
  const ss = SpreadsheetApp.getActive();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function readRows(name) {
  return tab(name).getDataRange().getValues().slice(1);
}

function writeRows(name, head, rows) {
  const sh = tab(name);
  sh.clearContents();
  sh.getRange(1, 1, 1, head.length).setValues([head]);
  if (rows.length) sh.getRange(2, 1, rows.length, head.length).setValues(rows);
}

function gameConfig() {
  const c = config();
  // Sheets may turn typed values into dates. Those come back as instants in the Sheet's own
  // time zone, so read them back in that zone to recover what was typed.
  const sheetTz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  let lock = c['lock time'] instanceof Date ? Utilities.formatDate(c['lock time'], sheetTz, 'HH:mm') : String(c['lock time'] || '10:00');
  if (lock.length === 4) lock = '0' + lock;
  const start = c['start date'] instanceof Date ? Utilities.formatDate(c['start date'], sheetTz, 'yyyy-MM-dd') : String(c['start date'] || '2026-12-14');
  return {
    day: Number(c['current day']) || 0,
    days: Number(c['days']) || 5,
    floor: Number(c['floor']) || 9,
    perSuit: Number(c['hand per suit']) || 5,
    start: start,
    lock: lock,
  };
}

// Day 1 locks on the start date; each later day locks 24 hours after the one before.
function lockAt(g, day) {
  const first = new Date(g.start + 'T' + g.lock + ':00-05:00');
  return new Date(first.getTime() + (day - 1) * 86400000);
}

function phaseOf(g) {
  return g.day < 1 ? 'before' : g.day > g.days ? 'final' : 'lineup';
}

function loadPlayers() {
  return readRows('Players').map((r, i) => ({
    row: i + 2,
    email: String(r[COL.email]).trim().toLowerCase(),
    name: String(r[COL.name] || ''),
    nickname: String(r[COL.nickname] || ''),
    suit: String(r[COL.suit] || ''),
    token: String(r[COL.token] || ''),
    submitted: !!r[COL.submitted],
    seen: Number(r[COL.seen]) || 0,
    removed: String(r[COL.status] || '').toLowerCase() === 'removed',
  })).filter(p => p.email);
}

function activePlayers(players) {
  return players.filter(p => p.submitted && !p.removed && SUITS.indexOf(p.suit) >= 0);
}

function loadCards() {
  return readRows('Cards').filter(r => r[0]).map(r => ({
    id: String(r[0]), f: String(r[1]), o: String(r[2]), day: Number(r[3]) || 0,
  }));
}

function saveCards(cards) {
  writeRows('Cards', CARD_HEAD, cards.map(c => [c.id, c.f, c.o, c.day || 0]));
}

function loadMatches() {
  const parse = v => { try { return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  return readRows('Matches').filter(r => r[MC.id]).map((r, i) => ({
    row: i + 2,
    day: Number(r[MC.day]),
    round: Number(r[MC.round]),
    id: String(r[MC.id]),
    a: String(r[MC.a]),
    b: String(r[MC.b]),
    la: parse(r[MC.la]) || [],
    lb: parse(r[MC.lb]) || [],
    res: parse(r[MC.res]),
  }));
}

function saveMatches(matches) {
  writeRows('Matches', MATCH_HEAD, matches.map(m => [
    m.day, m.round, m.id, m.a, m.b,
    m.la.length ? JSON.stringify(m.la) : '', m.lb.length ? JSON.stringify(m.lb) : '',
    m.res ? JSON.stringify(m.res) : '',
  ]));
}

function newMatches(day, pairs) {
  return pairs.map((p, i) => ({ day: day, round: p.round, id: 'D' + day + '-' + (i + 1), a: p.a, b: p.b, la: [], lb: [], res: null }));
}

function ensureGameColumns() {
  SpreadsheetApp.getActive().setSpreadsheetTimeZone(TZ);
  const sh = tab('Players');
  sh.getRange(1, COL.seen + 1, 1, 2).setValues([['seen day', 'status']]);
  const cfg = tab('Config');
  const have = cfg.getDataRange().getValues().map(r => r[0]);
  CONFIG_DEFAULTS.filter(([k]) => have.indexOf(k) < 0).forEach(r => cfg.appendRow(r));
}

// ---------- Deal and daily lock ----------

function dealGame() {
  const ui = SpreadsheetApp.getUi();
  ensureGameColumns();
  const g = gameConfig();
  const players = activePlayers(loadPlayers());
  if (players.length < 2) { ui.alert('At least 2 players need submitted cards before dealing.'); return; }
  const msg = g.day > 0
    ? 'The game is already on day ' + g.day + '. Deal again from scratch? This erases every card and match.'
    : 'Deal ' + (g.perSuit * SUITS.length) + ' cards to each of ' + players.length + ' players and open Day 1 lineups?';
  if (ui.alert(msg, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  startGame(Math.random);
  installTicker();
  ui.alert('Dealt! Day 1 lineups are open and lock ' + Utilities.formatDate(lockAt(g, 1), TZ, "EEEE, MMMM d 'at' h:mm a") + '.');
}

function startGame(rnd) {
  const g = gameConfig();
  const players = activePlayers(loadPlayers());
  const cards = dealHands(players.map(p => ({ email: p.email, suit: p.suit })), g.perSuit, rnd);
  saveCards(cards.map(c => ({ id: c.id, f: c.f, o: c.o, day: 0 })));
  saveMatches(newMatches(1, pairDay(players.map(p => p.email), {}, {}, rnd)));
  const sh = tab('Players');
  loadPlayers().forEach(p => sh.getRange(p.row, COL.seen + 1).setValue(0));
  SpreadsheetApp.getActive().getSheets().filter(s => /^Snapshot D\d+$/.test(s.getName()))
    .forEach(s => SpreadsheetApp.getActive().deleteSheet(s));
  setConfig('current day', '1');
}

function installTicker() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'tick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
}

// Runs every 5 minutes. Resolves the current day once its lock time has passed.
function tick() {
  const g = gameConfig();
  if (phaseOf(g) !== 'lineup' || new Date() < lockAt(g, g.day)) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try {
    if (gameConfig().day === g.day) playDay(g.day, false, Math.random);
  } finally {
    lock.releaseLock();
  }
}

// Plays every duel for `day`, moves cards, records results, and opens the next day.
// A rerun restores the cards from before that day and plays it again with the same lineups.
function playDay(day, rerun, rnd) {
  const g = gameConfig();
  const players = activePlayers(loadPlayers());
  const active = new Set(players.map(p => p.email));
  // Cards keep their suit after the featured player is removed; Santa only deals active faces.
  const suitOf = {};
  loadPlayers().filter(p => p.submitted && SUITS.indexOf(p.suit) >= 0).forEach(p => { suitOf[p.email] = p.suit; });

  const cards = rerun ? loadSnapshot(day) : loadCards();
  if (!rerun) saveSnapshot(day, cards);
  const before = {};
  cards.forEach(c => { before[c.id] = c.o; });
  let n = cards.reduce((m, c) => Math.max(m, Number(c.id.slice(1)) || 0), 0);

  const matches = loadMatches();
  const today = matches.filter(m => m.day === day);
  const live = today.filter(m => active.has(m.a) && (m.b === SANTA || active.has(m.b)));
  const out = resolveDay(cards, live, suitOf, g.floor, rnd, () => 'C' + (++n), [...active]);

  cards.forEach(c => { if (before[c.id] !== c.o) c.day = day; });
  saveCards(cards);
  today.forEach(m => { m.res = out.results[m.id] || { void: true }; });

  if (!rerun && day < g.days) {
    const history = {}, santaCount = {};
    matches.forEach(m => {
      if (m.b === SANTA) { santaCount[m.a] = (santaCount[m.a] || 0) + 1; return; }
      (history[m.a] = history[m.a] || new Set()).add(m.b);
      (history[m.b] = history[m.b] || new Set()).add(m.a);
    });
    newMatches(day + 1, pairDay(players.map(p => p.email), history, santaCount, rnd)).forEach(m => matches.push(m));
  }
  saveMatches(matches);

  if (rerun) {
    const sh = tab('Players');
    loadPlayers().filter(p => p.seen >= day).forEach(p => sh.getRange(p.row, COL.seen + 1).setValue(day - 1));
  } else {
    setConfig('current day', String(day + 1));
  }
}

function saveSnapshot(day, cards) {
  writeRows('Snapshot D' + day, CARD_HEAD, cards.map(c => [c.id, c.f, c.o, c.day || 0]));
  tab('Snapshot D' + day).hideSheet();
}

function loadSnapshot(day) {
  const sh = SpreadsheetApp.getActive().getSheetByName('Snapshot D' + day);
  if (!sh) throw new Error('No snapshot saved for day ' + day + '.');
  return sh.getDataRange().getValues().slice(1).filter(r => r[0])
    .map(r => ({ id: String(r[0]), f: String(r[1]), o: String(r[2]), day: Number(r[3]) || 0 }));
}

// ---------- Admin menu ----------

function adminResolveNow() {
  const ui = SpreadsheetApp.getUi();
  const g = gameConfig();
  if (phaseOf(g) !== 'lineup') { ui.alert('No day is waiting to be played.'); return; }
  if (ui.alert('Play day ' + g.day + ' now, before its 10:00 AM lock? Lineups close immediately.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  playDay(g.day, false, Math.random);
  ui.alert('Day ' + g.day + ' played.');
}

function adminRerun() {
  const ui = SpreadsheetApp.getUi();
  const day = gameConfig().day - 1;
  if (day < 1) { ui.alert('No day has been played yet.'); return; }
  if (ui.alert('Re-run day ' + day + '? Cards go back to how they were before day ' + day + ' and every duel is played again with the same lineups. Players will see the new results as a replay.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  playDay(day, true, Math.random);
  ui.alert('Day ' + day + ' re-run.');
}

// Removed players stop playing and drop off the leaderboard. Anyone they were due to face today
// faces Santa instead, keeping the lineup they already set. Cards featuring them stay in play.
function adminRemovePlayer() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Remove a player', 'Email address of the player to remove:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const email = r.getResponseText().trim().toLowerCase();
  const p = loadPlayers().find(x => x.email === email);
  if (!p) { ui.alert('No player with that email.'); return; }
  removePlayer(email);
  ui.alert(email + ' removed.');
}

function removePlayer(email) {
  const p = loadPlayers().find(x => x.email === email);
  tab('Players').getRange(p.row, COL.status + 1).setValue('removed');
  const g = gameConfig();
  if (phaseOf(g) !== 'lineup') return;
  const matches = loadMatches();
  matches.forEach(m => {
    if (m.day !== g.day || m.res) return;
    if (m.b === email) { m.b = SANTA; m.lb = []; }
    else if (m.a === email && m.b !== SANTA) { m.a = m.b; m.la = m.lb; m.b = SANTA; m.lb = []; }
  });
  saveMatches(matches.filter(m => !(m.day === g.day && m.a === email && m.b === SANTA)));
}

function adminRefreshArt() {
  const emails = loadPlayers().map(p => 'art:' + p.email);
  CacheService.getScriptCache().removeAll(emails);
  SpreadsheetApp.getUi().alert('Card art cache cleared.');
}

function adminInstallTicker() {
  installTicker();
  SpreadsheetApp.getUi().alert('Lock check runs every 5 minutes.');
}

// ---------- Card art for game screens ----------

function saveArt(email, art) {
  const sh = tab('Art');
  if (sh.getLastRow() === 0) sh.appendRow(['email', 'art']);
  const emails = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => r[0]) : [];
  const i = emails.indexOf(email);
  if (i >= 0) sh.getRange(i + 2, 2).setValue(art);
  else sh.appendRow([email, art]);
  CacheService.getScriptCache().put('art:' + email, art, 21600);
}

function apiArt(p) {
  if (!findPlayer(p.t)) return json({ ok: false, error: 'This link is not recognized.' });
  const want = String(p.e || '').toLowerCase().split(',').filter(Boolean).slice(0, 40);
  const cache = CacheService.getScriptCache();
  const hit = cache.getAll(want.map(e => 'art:' + e));
  const art = {};
  const missing = [];
  want.forEach(e => { if (hit['art:' + e]) art[e] = hit['art:' + e]; else missing.push(e); });

  if (missing.length) {
    const sh = tab('Art');
    const emails = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    const players = loadPlayers();
    const put = {};
    missing.forEach(e => {
      const i = emails.indexOf(e);
      if (i >= 0) {
        art[e] = String(sh.getRange(i + 2, 2).getValue());
        put['art:' + e] = art[e];
        return;
      }
      // Cards submitted before game art existed: fall back to the full card from Drive.
      const pl = players.find(x => x.email === e);
      const file = pl && readRows('Players')[pl.row - 2][COL.file];
      if (file) {
        try {
          const blob = DriveApp.getFileById(file).getBlob();
          art[e] = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
        } catch (err) { /* no art; the game draws a placeholder */ }
      }
    });
    if (Object.keys(put).length) cache.putAll(put, 21600);
  }
  return json({ ok: true, art: art });
}

// ---------- Game API ----------

function apiState(p) {
  const hit = findPlayer(p.t);
  if (!hit) return json({ ok: false, error: 'This link is not recognized. Use the personal link from your invite email.' });
  const email = String(hit.values[COL.email]).toLowerCase();
  const g = gameConfig();
  const phase = phaseOf(g);
  const players = loadPlayers();
  const byEmail = {};
  players.forEach(x => { byEmail[x.email] = x; });
  const active = activePlayers(players);
  const me = byEmail[email];
  const playing = active.some(x => x.email === email);

  const faces = {};
  const face = e => {
    if (e && e !== SANTA && !faces[e] && byEmail[e]) faces[e] = { n: byEmail[e].nickname || byEmail[e].name, s: byEmail[e].suit };
    return e;
  };

  const cards = phase === 'before' ? [] : loadCards();
  const matches = phase === 'before' ? [] : loadMatches();
  const wins = {};
  matches.forEach(m => {
    if (!m.res || m.res.void) return;
    wins[m.a] = (wins[m.a] || 0) + m.res.wa;
    if (m.b !== SANTA) wins[m.b] = (wins[m.b] || 0) + m.res.wb;
  });
  const ranks = rankPlayers(active.map(x => x.email), cards, wins);
  const row = r => ({ email: face(r.email), count: r.count, faces: r.faces, wins: r.wins, rank: r.rank });
  const mine = ranks.find(r => r.email === email);

  const out = {
    ok: true,
    phase: phase,
    day: g.day,
    days: g.days,
    lockAt: phase === 'lineup' ? lockAt(g, g.day).toISOString() : null,
    firstLock: lockAt(g, 1).toISOString(),
    me: { email: face(email), nickname: me.nickname || me.name, suit: me.suit, playing: playing, seen: me.seen, rank: mine ? mine.rank : null, count: mine ? mine.count : 0 },
    leaderboard: { top: ranks.slice(0, TOP_N).map(row), me: mine ? row(mine) : null, total: ranks.length },
    collection: [],
    matches: [],
    results: [],
    faces: faces,
  };
  if (!playing || phase === 'before') return json(out);

  out.collection = cards.filter(c => c.o === email).map(c => ({ id: c.id, f: face(c.f), day: c.day }));

  const suitCounts = who => {
    const n = { elf: 0, reindeer: 0, snowman: 0 };
    cards.forEach(c => { if (c.o === who && byEmail[c.f]) n[byEmail[c.f].suit]++; });
    return n;
  };
  if (phase === 'lineup') {
    out.matches = matches.filter(m => m.day === g.day && (m.a === email || m.b === email)).map(m => {
      const opp = m.a === email ? m.b : m.a;
      return { id: m.id, round: m.round, opp: face(opp), counts: opp === SANTA ? null : suitCounts(opp), lineup: m.a === email ? m.la : m.lb };
    }).sort((x, y) => x.round - y.round);
  }

  out.results = [];
  for (let d = 1; d < Math.min(g.day, g.days + 1); d++) {
    const duels = matches.filter(m => m.day === d && m.res && !m.res.void && (m.a === email || m.b === email))
      .sort((x, y) => x.round - y.round).map(m => {
        const isA = m.a === email, r = m.res;
        return {
          id: m.id, round: m.round, opp: face(isA ? m.b : m.a),
          won: isA ? r.wa : r.wb, lost: isA ? r.wb : r.wa,
          slots: r.slots.map(s => ({
            mine: isA ? face(s.fa) : face(s.fb), theirs: isA ? face(s.fb) : face(s.fa),
            w: s.w === 'tie' ? 'tie' : (s.w === 'a') === isA ? 'me' : 'them',
            moved: !!s.moved,
          })),
        };
      });
    if (duels.length) out.results.push({ day: d, duels: duels });
  }
  return json(out);
}

function apiLineup(req) {
  const hit = findPlayer(req.t);
  if (!hit) return json({ ok: false, error: 'This link is not recognized.' });
  const email = String(hit.values[COL.email]).toLowerCase();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json({ ok: false, error: 'The server is busy. Try again in a moment.' });
  try {
    const g = gameConfig();
    if (phaseOf(g) !== 'lineup' || Number(req.day) !== g.day) return json({ ok: false, error: 'Lineups for that day are closed. Reload to see the latest.' });
    if (new Date() >= lockAt(g, g.day)) return json({ ok: false, error: 'Lineups locked at 10:00 AM. Results are on the way.' });

    const owned = new Set(loadCards().filter(c => c.o === email).map(c => c.id));
    const matches = loadMatches().filter(m => m.day === g.day && (m.a === email || m.b === email));
    const lineups = req.lineups || {};
    const used = new Set();
    const sh = tab('Matches');
    for (const m of matches) {
      const ids = Array.isArray(lineups[m.id]) ? lineups[m.id].slice(0, SLOTS).map(String) : [];
      for (const id of ids) {
        if (!owned.has(id) || used.has(id)) return json({ ok: false, error: 'Each card can be used once a day, and only cards you hold. Reload and try again.' });
        used.add(id);
      }
      m.mine = ids;
    }
    matches.forEach(m => sh.getRange(m.row, (m.a === email ? MC.la : MC.lb) + 1).setValue(m.mine.length ? JSON.stringify(m.mine) : ''));
    return json({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function apiSeen(req) {
  const hit = findPlayer(req.t);
  if (!hit) return json({ ok: false, error: 'This link is not recognized.' });
  const day = Math.min(Number(req.day) || 0, gameConfig().day - 1);
  if (day > (Number(hit.values[COL.seen]) || 0)) tab('Players').getRange(hit.row, COL.seen + 1).setValue(day);
  return json({ ok: true });
}
