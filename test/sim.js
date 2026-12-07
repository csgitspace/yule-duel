// Simulates a full game week with fake players against the real backend code and checks
// the rules hold at every step. Run: node test/sim.js
const { load, seeded } = require('./gas');

const SUITS = ['elf', 'reindeer', 'snowman'];
let failures = 0;
function check(ok, msg) {
  if (!ok) { failures++; console.log('  FAIL: ' + msg); }
}

// Builds a game Sheet with fake players. suits: function(i) -> suit.
function newGame(n, suitFor, seed) {
  const g = load({ now: new Date('2026-12-11T12:00:00-05:00').getTime() });
  g.ctx.setup();
  const sh = g.ss.getSheetByName('Players');
  const players = [];
  for (let i = 0; i < n; i++) {
    const email = 'p' + String(i + 1).padStart(2, '0') + '@royhart.org';
    const token = (i + 1).toString(16).padStart(32, '0');
    players.push({ email, token, suit: suitFor(i) });
    sh.appendRow([email, 'Player ' + (i + 1), 'Nick ' + (i + 1), suitFor(i), token, 'file', new Date(), '', 0, '']);
  }
  // One staff member who never submitted: can view, can't play.
  sh.appendRow(['viewer@royhart.org', 'Viewer', '', '', 'f'.repeat(32), '', '', '', 0, '']);
  g.ctx.ensureGameColumns();
  g.rnd = seeded(seed);
  g.ctx.startGame(g.rnd);
  g.players = players;
  return g;
}

function cardsOf(g) { return g.ctx.loadCards(); }

// Rendered email previews land in the OS temp folder for a visual check.
function savePreview(name, html) {
  require('fs').writeFileSync(require('path').join(require('os').tmpdir(), name), '<meta charset=utf-8><body style=margin:0>' + html);
}

function runWeek(label, n, suitFor, seed, opts = {}) {
  console.log(`\n${label}: ${n} players`);
  const g = newGame(n, suitFor, seed);
  const rnd = g.rnd;
  const gc = () => g.ctx.gameConfig();
  const SANTA = g.get('SANTA');

  // Deal checks
  const dealt = cardsOf(g);
  const suitOf = Object.fromEntries(g.players.map(p => [p.email, p.suit]));
  g.players.forEach(p => {
    const mine = dealt.filter(c => c.o === p.email);
    check(mine.length === 15 || n < 2, `${p.email} dealt ${mine.length} cards`);
    check(!mine.some(c => c.f === p.email), `${p.email} was dealt their own card`);
    const per = {};
    mine.forEach(c => { per[suitOf[c.f]] = (per[suitOf[c.f]] || 0) + 1; });
    const others = s => g.players.filter(x => x.suit === s && x.email !== p.email).length;
    if (SUITS.every(s => others(s) >= 5)) SUITS.forEach(s => check(per[s] === 5, `${p.email} has ${per[s] || 0} ${s}`));
    SUITS.forEach(s => {
      const faces = mine.filter(c => suitOf[c.f] === s).map(c => c.f);
      if (others(s) >= faces.length) check(new Set(faces).size === faces.length, `${p.email} has duplicate ${s} faces with a big enough pool`);
    });
  });
  // Rules email: once to each player, never to the non-player, never twice. Winner email waits for the end.
  const mail0 = g.log.mail.length;
  const rules = g.ctx.sendAnnouncements('rules');
  check(rules.sent === n && rules.left === 0, `rules email sent ${rules.sent} of ${n}`);
  check(g.ctx.sendAnnouncements('rules').sent === 0, 'rules email sent twice');
  check(g.ctx.sendAnnouncements('winner').sent === 0, 'winner email sent before the game ended');
  const ruleMail = g.log.mail.slice(mail0);
  check(!ruleMail.some(m => m.to === 'viewer@royhart.org'), 'rules email to a non-player');
  check(ruleMail.every(m => /hand is ready: 15 cards/.test(m.body) && m.body.indexOf('?t=') > 0), 'rules email missing hand or link');
  if (label.startsWith('Odd')) {
    check(ruleMail.every(m => /Santa plays too/.test(m.body)), 'rules email should explain Santa with an odd count');
    savePreview('yd-rules.html', ruleMail[0].htmlBody);
  }

  const viewer = g.doGet({ action: 'state', t: 'f'.repeat(32) });
  check(viewer.ok && !viewer.me.playing && viewer.collection.length === 0, 'non-player sees state without a hand');

  const opponents = {};
  let totalDraws = 0;
  const removeOn = opts.removeOn;
  let removed = null;

  for (let day = 1; day <= 5; day++) {
    check(gc().day === day, `current day is ${gc().day}, expected ${day}`);
    const lock = g.ctx.lockAt(gc(), day).getTime();
    g.setNow(lock - 3600 * 1000);

    if (removeOn === day) {
      removed = g.players[0].email;
      g.ctx.removePlayer(removed);
      const after = g.ctx.loadMatches().filter(m => m.day === day);
      check(!after.some(m => m.a === removed || m.b === removed), 'removed player still has matches today');
    }
    const live = g.players.filter(p => p.email !== removed);

    // Reminder emails: none before reminder time, one per active player after, never twice.
    const mailBefore = g.log.mail.length;
    const remind = g.ctx.remindAt(gc(), day).getTime();
    check(new Date(remind).toISOString() === new Date(lock - 3 * 3600 * 1000).toISOString(), `reminder at ${new Date(remind).toISOString()}, lock ${new Date(lock).toISOString()}`);
    g.setNow(remind - 60000); g.ctx.tick();
    check(g.log.mail.length === mailBefore, 'reminder sent before reminder time');
    g.setNow(remind + 60000); g.ctx.tick(); g.ctx.tick();
    const sent = g.log.mail.slice(mailBefore);
    check(sent.length === live.length, `day ${day}: ${sent.length} reminders for ${live.length} players`);
    check(new Set(sent.map(m => m.to)).size === sent.length, 'duplicate reminder');
    check(!sent.some(m => m.to === 'viewer@royhart.org' || m.to === removed), 'reminder sent to a non-player');
    check(sent.every(m => m.body.indexOf('?t=') > 0 && m.subject.indexOf('Day ' + day) > 0), 'reminder missing link or day');
    if (day > 1) check(sent.every(m => /Yesterday: won \d+ of \d+ duels/.test(m.body)), 'reminder missing yesterday results');
    if (day === 1 && label.startsWith('Odd')) require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'yd-reminder.html'), '<meta charset=utf-8><body style=margin:0>' + sent[0].htmlBody);
    if (day === 2 && label.startsWith('Odd')) require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'yd-reminder2.html'), '<meta charset=utf-8><body style=margin:0>' + sent[0].htmlBody);
    g.setNow(lock - 3600 * 1000);

    // Most players set lineups through the API; the rest are left for the random fill.
    live.forEach((p, i) => {
      const st = g.doGet({ action: 'state', t: p.token });
      check(st.ok && st.phase === 'lineup', `${p.email} state day ${day}`);
      check(st.matches.length === 3, `${p.email} has ${st.matches.length} duels on day ${day}`);
      st.matches.forEach(m => check(m.opp === SANTA || m.counts, 'scouting counts missing'));
      if (rnd() < 0.25) return;
      const ids = st.collection.map(c => c.id).sort(() => rnd() - 0.5);
      const lineups = {};
      st.matches.forEach((m, k) => { lineups[m.id] = ids.slice(k * 3, k * 3 + 3); });
      const r = g.doPost({ action: 'lineup', t: p.token, day, lineups });
      check(r.ok, `${p.email} lineup rejected: ${r.error}`);
      if (i === 0) {
        const dup = {};
        st.matches.forEach(m => { dup[m.id] = ids.slice(0, 3); });
        check(!g.doPost({ action: 'lineup', t: p.token, day, lineups: dup }).ok, 'reusing a card across duels was accepted');
        const other = live.find(x => x !== p);
        const theirs = cardsOf(g).find(c => c.o === other.email);
        check(!g.doPost({ action: 'lineup', t: p.token, day, lineups: { [st.matches[0].id]: [theirs.id] } }).ok, "using someone else's card was accepted");
        g.doPost({ action: 'lineup', t: p.token, day, lineups });
      }
    });

    const before = cardsOf(g);
    g.setNow(lock + 60 * 1000);
    check(!g.doPost({ action: 'lineup', t: live[0].token, day, lineups: {} }).ok, 'lineup accepted after lock');
    g.ctx.tick();
    g.ctx.tick(); // a second tick must not replay the day

    const after = cardsOf(g);
    const today = g.ctx.loadMatches().filter(m => m.day === day);
    let santaWin = 0, santaLoss = 0;
    const usedBy = {};
    today.forEach(m => {
      if (!m.res || m.res.void) return;
      check(m.a !== m.b, 'player paired with themselves');
      [m.a, m.b].forEach(x => { if (x !== SANTA) (opponents[x] = opponents[x] || []).push(m.a === x ? m.b : m.a); });
      m.res.la.forEach(id => { const k = m.a + id; check(!usedBy[k], `${m.a} used ${id} twice on day ${day}`); usedBy[k] = 1; });
      if (m.b !== SANTA) m.res.lb.forEach(id => { const k = m.b + id; check(!usedBy[k], `${m.b} used ${id} twice on day ${day}`); usedBy[k] = 1; });
      m.res.slots.forEach(s => {
        const sa = suitOf[s.fa], sb = suitOf[s.fb];
        const expect = sa === sb ? 'tie' : ({ elf: 'reindeer', reindeer: 'snowman', snowman: 'elf' })[sa] === sb ? 'a' : 'b';
        check(s.w === expect, `slot ${s.fa} vs ${s.fb} gave ${s.w}`);
        if (m.b === SANTA && s.moved) { if (s.w === 'a') santaWin++; else santaLoss++; }
        if (s.w === 'tie') check(!s.moved, 'a tie moved a card');
        else if (s.a && s.b) check(s.moved, 'the winner did not take the card');
      });
      const submittedA = m.la;
      if (submittedA.length === 3) check(JSON.stringify(submittedA) === JSON.stringify(m.res.la), `${m.a} lineup not honored`);
    });
    // Draws from the pile: only players who ended under 9, back up to exactly 9, never their own face.
    const draws = g.ctx.loadDraws().filter(d => d.day === day);
    const drawn = draws.reduce((s, d) => s + d.ids.length, 0);
    totalDraws += drawn;
    const ownedBefore = before.filter(c => c.o).length;
    const ownedAfter = after.filter(c => c.o).length;
    check(ownedAfter === ownedBefore + santaWin - santaLoss + drawn, `card total ${ownedBefore} -> ${ownedAfter} with santa +${santaWin} -${santaLoss}, drawn ${drawn}`);
    draws.forEach(d => {
      const mine = after.filter(c => c.o === d.email);
      check(mine.length === 9, `${d.email} drew ${d.ids.length} but holds ${mine.length}`);
      d.ids.forEach(id => {
        const c = after.find(x => x.id === id);
        check(c && c.o === d.email && c.f !== d.email && c.day === day, `bad drawn card ${id} for ${d.email}`);
      });
    });
    live.forEach(p => {
      const n2 = after.filter(c => c.o === p.email).length;
      check(n2 >= 9, `${p.email} ended the day with ${n2}`);
    });
    check(g.ss.getSheetByName('Snapshot D' + day), 'no snapshot saved');

    // Replay data and seen tracking
    const st = g.doGet({ action: 'state', t: live[0].token });
    const res = st.results.find(r => r.day === day);
    check(res && res.duels.length === 3, `${live[0].email} should have 3 duels to replay for day ${day}`);
    g.doPost({ action: 'seen', t: live[0].token, day });
    check(g.doGet({ action: 'state', t: live[0].token }).me.seen === day, 'seen day not saved');
  }

  check(gc().day === 6, 'game did not reach the final phase');
  const fin = g.doGet({ action: 'state', t: g.players[1].token });
  check(fin.phase === 'final' && fin.leaderboard.top.length > 0, 'final leaderboard missing');
  if (removed) check(!fin.leaderboard.top.some(r => r.email === removed), 'removed player is on the leaderboard');

  const mail1 = g.log.mail.length;
  const win = g.ctx.sendAnnouncements('winner');
  const expected = g.players.length - (removed ? 1 : 0);
  check(win.sent === expected, `winner email sent ${win.sent} of ${expected}`);
  check(g.ctx.sendAnnouncements('winner').sent === 0, 'winner email sent twice');
  const winMail = g.log.mail.slice(mail1);
  const champNick = 'Nick ' + Number(fin.leaderboard.top[0].email.slice(1, 3));
  check(winMail.every(m => m.subject.indexOf(champNick) > 0), `winner subject should name ${champNick}: ${winMail[0] && winMail[0].subject}`);
  check(!winMail.some(m => m.to === removed || m.to === 'viewer@royhart.org'), 'winner email to a non-player');
  if (label.startsWith('Odd')) savePreview('yd-winner.html', winMail.find(m => m.to !== fin.leaderboard.top[0].email).htmlBody);

  // Re-run the last day: cards go back to the snapshot and replay; totals still balance.
  const preRerun = cardsOf(g).filter(c => c.o).length;
  g.ctx.playDay(5, true, rnd);
  const snap = g.ctx.loadSnapshot(5).filter(c => c.o).length;
  check(Math.abs(cardsOf(g).filter(c => c.o).length - snap) <= 15, 'rerun card total off');
  check(g.doGet({ action: 'state', t: g.players[1].token }).me.seen <= 4, 'rerun did not reset seen day');
  check(gc().day === 6, 'rerun changed current day');

  // Repeat opponents across the week
  const repeats = Object.values(opponents).reduce((s, list) => s + (list.filter(x => x !== SANTA).length - new Set(list.filter(x => x !== SANTA)).size), 0);
  const top = fin.leaderboard.top.slice(0, 3).map(r => `${r.email.slice(0, 3)} ${r.count}`).join(', ');
  console.log(`  week done. repeat pairings: ${repeats}. pile draws: ${totalDraws}. top 3: ${top}. card total before rerun ${preRerun}`);
  return g;
}

const mixed = i => SUITS[(i * 7 + (i % 4)) % 3];
runWeek('Odd count with Santa', 23, mixed, 1);
runWeek('Even count, player removed on day 3', 30, mixed, 2, { removeOn: 3 });
runWeek('Lopsided: no snowmen', 12, i => (i % 3 ? 'elf' : 'reindeer'), 3);
runWeek('Tiny game', 3, i => SUITS[i], 4);
runWeek('Two players', 2, i => SUITS[i], 5);
runWeek('Large', 120, mixed, 6);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
