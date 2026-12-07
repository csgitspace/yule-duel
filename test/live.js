// Plays a full week against the "Yule Duel TEST" deployment: real Apps Script, real Sheets,
// real web API, fake players. Checks the same rules as sim.js, end to end.
// Usage: TEST_API=<TEST /exec url> TEST_KEY=<Config "test key"> node test/live.js [players]
const API = process.env.TEST_API, KEY = process.env.TEST_KEY;
const N = Number(process.argv[2]) || 23;
if (!API || !KEY) { console.error('Set TEST_API and TEST_KEY.'); process.exit(2); }

const SUITS = ['elf', 'reindeer', 'snowman'];
const BEATS = { elf: 'reindeer', reindeer: 'snowman', snowman: 'elf' };
let failures = 0;
const check = (ok, msg) => { if (!ok) { failures++; console.log('  FAIL: ' + msg); } };
const t0 = Date.now();
const log = msg => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${msg}`);

async function call(url, opts, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, opts);
      const text = await r.text();
      try { return JSON.parse(text); } catch (e) { throw new Error('Not JSON: ' + text.slice(0, 200)); }
    } catch (e) {
      if (i + 1 >= tries) throw e;
      await new Promise(r => setTimeout(r, 1500));
    }
  }
}
const get = p => call(API + '?' + new URLSearchParams(p));
const post = b => call(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(b) });
async function test(action, extra) {
  const r = await post({ action: 'test', key: KEY, do: action, ...extra });
  if (!r.ok) throw new Error(`test ${action}: ${r.error}`);
  return r;
}
async function inBatches(list, size, fn) {
  for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(fn));
}

(async () => {
  log(`Seeding ${N} fake players`);
  await test('seed', { n: N });
  const tr = await test('trigger');
  check(tr.triggers === 1, `lock check trigger installed ${tr.triggers} time(s)`);
  await test('clock', { minutes: 60 });

  const before = await get({ action: 'state', t: (1).toString(16).padStart(32, '0') });
  check(before.ok && before.phase === 'before', 'state before deal: ' + JSON.stringify(before).slice(0, 120));

  log('Dealing');
  await test('deal');
  let dump = await test('dump');
  const players = dump.players.filter(p => p.submitted);
  const suitOf = Object.fromEntries(players.map(p => [p.email, p.suit]));
  players.forEach(p => {
    const mine = dump.cards.filter(c => c.o === p.email);
    check(mine.length === 15, `${p.email} dealt ${mine.length}`);
    check(!mine.some(c => c.f === p.email), `${p.email} got their own card`);
    const per = {};
    mine.forEach(c => { per[suitOf[c.f]] = (per[suitOf[c.f]] || 0) + 1; });
    SUITS.forEach(s => check(per[s] === 5, `${p.email} has ${per[s] || 0} ${s}`));
  });
  check(dump.matches.filter(m => m.day === 1).length > 0, 'no day 1 matches');

  const viewer = await get({ action: 'state', t: 'f'.repeat(32) });
  check(viewer.ok && !viewer.me.playing, 'viewer should not be playing');
  check((await get({ action: 'state', t: '0'.repeat(32) })).ok === false, 'unknown token accepted');

  const art = await get({ action: 'art', t: players[0].token, e: players.slice(0, 5).map(p => p.email).join(',') });
  check(art.ok && Object.keys(art.art).length === 5, 'art batch returned ' + Object.keys(art.art || {}).length);

  let removed = null, watcher = null, totalDrawn = 0;
  for (let day = 1; day <= 5; day++) {
    log(`Day ${day}: lineups open`);
    await test('clock', { minutes: 60 });
    if (day === 3) {
      removed = players[0].email;
      await test('remove', { email: removed });
      dump = await test('dump');
      check(!dump.matches.some(m => m.day === 3 && (m.a === removed || m.b === removed)), 'removed player still has day 3 matches');
    }
    const live = players.filter(p => p.email !== removed);
    const submitted = {};
    await inBatches(live, 8, async (p, i) => {
      const st = await get({ action: 'state', t: p.token });
      check(st.ok && st.phase === 'lineup' && st.day === day, `${p.email} state day ${day}: ${st.error || st.phase}`);
      check(st.matches.length === 3, `${p.email} has ${st.matches.length} duels on day ${day}`);
      st.matches.forEach(m => check(m.opp === 'SANTA' || (m.counts && m.counts.elf + m.counts.reindeer + m.counts.snowman >= 9), 'scouting counts missing'));
      if (Math.random() < 0.25) return;
      const ids = st.collection.map(c => c.id).sort(() => Math.random() - 0.5);
      const lineups = {};
      st.matches.forEach((m, k) => { lineups[m.id] = ids.slice(k * 3, k * 3 + 3); });
      const r = await post({ action: 'lineup', t: p.token, day, lineups });
      check(r.ok, `${p.email} lineup rejected: ${r.error}`);
      if (r.ok) Object.assign(submitted, Object.fromEntries(Object.entries(lineups).map(([id, l]) => [id + '|' + p.email, l])));
    });
    // Rule checks on one player: no card twice, no one else's card.
    const p0 = live[1];
    const st0 = await get({ action: 'state', t: p0.token });
    const dup = {};
    st0.matches.forEach(m => { dup[m.id] = st0.collection.slice(0, 3).map(c => c.id); });
    check(!(await post({ action: 'lineup', t: p0.token, day, lineups: dup })).ok, 'same card in two duels accepted');
    dump = await test('dump');
    const foreign = dump.cards.find(c => c.o && c.o !== p0.email);
    check(!(await post({ action: 'lineup', t: p0.token, day, lineups: { [st0.matches[0].id]: [foreign.id] } })).ok, "someone else's card accepted");
    if (submitted[st0.matches[0].id + '|' + p0.email]) {
      const back = {};
      st0.matches.forEach(m => { back[m.id] = submitted[m.id + '|' + p0.email] || []; });
      await post({ action: 'lineup', t: p0.token, day, lineups: back });
    }

    log(`Day ${day}: lock passes`);
    await test('clock', { minutes: -2 });
    check(!(await post({ action: 'lineup', t: p0.token, day, lineups: {} })).ok, 'lineup accepted after lock');
    const cardsBefore = dump.cards;
    const tk = await test('tick');
    check(tk.day === day + 1, `tick moved to day ${tk.day}`);
    const tk2 = await test('tick');
    check(tk2.day === day + 1, 'second tick replayed the day');

    dump = await test('dump');
    check(dump.snapshots.indexOf('Snapshot D' + day) >= 0, 'no snapshot for day ' + day);
    const today = dump.matches.filter(m => m.day === day);
    let santaWin = 0, santaLoss = 0;
    const used = new Set();
    today.forEach(m => {
      if (!m.res || m.res.void) return;
      check(m.a !== m.b, 'self pairing');
      [[m.a, m.res.la], [m.b, m.res.lb]].forEach(([who, l]) => {
        if (who === 'SANTA') return;
        l.forEach(id => { check(!used.has(who + id), `${who} played ${id} twice`); used.add(who + id); });
      });
      [['a', m.a, m.la, m.res.la], ['b', m.b, m.lb, m.res.lb]].forEach(([, who, sent, played]) => {
        if (who !== 'SANTA' && sent.length === 3) check(JSON.stringify(sent) === JSON.stringify(played), `${who} lineup not honored in ${m.id}`);
      });
      m.res.slots.forEach(s => {
        const sa = suitOf[s.fa], sb = suitOf[s.fb];
        const want = sa === sb ? 'tie' : BEATS[sa] === sb ? 'a' : 'b';
        check(s.w === want, `${m.id} ${sa} vs ${sb} gave ${s.w}`);
        if (s.w === 'tie') check(!s.moved, 'tie moved a card');
        if (m.b === 'SANTA' && s.moved) { if (s.w === 'a') santaWin++; else santaLoss++; }
      });
    });
    const owned = list => list.filter(c => c.o).length;
    const draws = dump.draws.filter(d => d.day === day);
    const drawn = draws.reduce((s, d) => s + d.ids.length, 0);
    check(owned(dump.cards) === owned(cardsBefore) + santaWin - santaLoss + drawn, `card total ${owned(cardsBefore)} -> ${owned(dump.cards)} (santa +${santaWin} -${santaLoss}, drawn ${drawn})`);
    draws.forEach(d => check(dump.cards.filter(c => c.o === d.email).length === 9, `${d.email} drew but doesn't hold exactly 9`));
    live.forEach(p => {
      const n = dump.cards.filter(c => c.o === p.email).length;
      check(n >= 9, `${p.email} ended the day with ${n}`);
    });
    today.forEach(m => m.res && !m.res.void && m.res.slots.forEach(s => {
      if (s.w !== 'tie' && s.a && s.b) check(s.moved, `${m.id}: winner did not take the card`);
    }));
    totalDrawn += drawn;

    watcher = live[1];
    const st = await get({ action: 'state', t: live[1].token });
    const res = st.results.find(r => r.day === day);
    check(res && res.duels.length === 3, `replay for day ${day} has ${res ? res.duels.length : 0} duels`);
    await post({ action: 'seen', t: live[1].token, day });
    check((await get({ action: 'state', t: live[1].token })).me.seen === day, 'seen not saved');
  }

  const fin = await get({ action: 'state', t: players[1].token });
  check(fin.phase === 'final', 'not final after day 5: ' + fin.phase);
  check(fin.leaderboard.top.length > 0 && !fin.leaderboard.top.some(r => r.email === removed), 'final leaderboard wrong');
  log('Re-running day 5');
  await test('rerun');
  // Whoever had watched day 5 goes back to day 4 so they see the new results.
  const after = await get({ action: 'state', t: watcher.token });
  check(after.phase === 'final' && after.me.seen === 4, `after rerun: phase ${after.phase}, seen ${after.me.seen}`);

  const top = fin.leaderboard.top.slice(0, 3).map(r => `${r.email} ${r.count}`).join(', ');
  log(`Done. Pile draws: ${totalDrawn}. Top 3: ${top}`);
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll live checks passed.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
