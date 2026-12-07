// Pure game rules: no Sheets, Drive, or mail calls, so they run in Node tests too.
// Cards are {id, f, o}: copy ID, featured player email, owner email ('' once Santa takes it).

const BEATS = { elf: 'reindeer', reindeer: 'snowman', snowman: 'elf' };
const SANTA = 'SANTA';
const ROUNDS = 3;
const SLOTS = 3;

function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(a, rnd) {
  return a[Math.floor(rnd() * a.length)];
}

// players: [{email, suit}]. Each player gets perSuit cards of each suit, never their own card.
// Copies are spread evenly: the least-dealt staff member is always picked first, and a hand only
// repeats a face when that suit's pool is too small. A suit with no other players is replaced
// by the suits that have some.
function dealHands(players, perSuit, rnd) {
  const bySuit = {};
  SUITS.forEach(s => { bySuit[s] = players.filter(p => p.suit === s).map(p => p.email); });
  const dealt = {};
  players.forEach(p => { dealt[p.email] = 0; });
  const cards = [];
  let n = 0;

  shuffle(players.slice(), rnd).forEach(p => {
    const pool = {};
    SUITS.forEach(s => { pool[s] = bySuit[s].filter(e => e !== p.email); });
    const live = SUITS.filter(s => pool[s].length);
    if (!live.length) return;
    const want = {};
    SUITS.forEach(s => { want[s] = pool[s].length ? perSuit : 0; });
    const missing = SUITS.length * perSuit - live.length * perSuit;
    for (let k = 0; k < missing; k++) want[live[k % live.length]]++;

    live.forEach(s => {
      const hand = [];
      for (let k = 0; k < want[s]; k++) {
        let cand = pool[s].filter(e => hand.indexOf(e) < 0);
        if (!cand.length) cand = pool[s];
        const least = Math.min.apply(null, cand.map(e => dealt[e]));
        const e = pick(cand.filter(x => dealt[x] === least), rnd);
        hand.push(e);
        dealt[e]++;
        cards.push({ id: 'C' + (++n), f: e, o: p.email });
      }
    });
  });
  return cards;
}

// One day of duels: ROUNDS rounds, each a set of one-on-one pairings, so everyone gets
// three opponents. history maps email -> Set of opponents from earlier days; those repeats are
// avoided when possible, and same-day repeats are avoided harder. With an odd count, one player
// per round faces Santa, spread across whoever has faced Santa least.
function pairDay(emails, history, santaCount, rnd) {
  const out = [];
  const today = {};
  emails.forEach(e => { today[e] = new Set(); });

  for (let round = 1; round <= ROUNDS; round++) {
    let pool = shuffle(emails.slice(), rnd);
    if (pool.length % 2) {
      let cand = pool.filter(e => !today[e].has(SANTA));
      if (!cand.length) cand = pool;
      const least = Math.min.apply(null, cand.map(e => santaCount[e] || 0));
      const s = pick(cand.filter(e => (santaCount[e] || 0) === least), rnd);
      pool = pool.filter(e => e !== s);
      out.push({ round: round, a: s, b: SANTA });
      today[s].add(SANTA);
      santaCount[s] = (santaCount[s] || 0) + 1;
    }
    matchRound(pool, history, today, rnd).forEach(([a, b]) => {
      out.push({ round: round, a: a, b: b });
      today[a].add(b);
      today[b].add(a);
    });
  }
  return out;
}

// Random pairing with retries, relaxing rules only when it has to:
// 2 = no repeats this week, 1 = no repeats today, 0 = anything goes.
function matchRound(pool, history, today, rnd) {
  for (const strict of [2, 1, 0]) {
    const tries = strict ? 300 : 1;
    for (let t = 0; t < tries; t++) {
      const left = shuffle(pool.slice(), rnd);
      const pairs = [];
      let ok = true;
      while (left.length) {
        const a = left.pop();
        const opts = left.filter(b => strict < 1 ||
          (!today[a].has(b) && (strict < 2 || !(history[a] && history[a].has(b)))));
        if (!opts.length) { ok = false; break; }
        const b = pick(opts, rnd);
        left.splice(left.indexOf(b), 1);
        pairs.push([a, b]);
      }
      if (ok) return pairs;
    }
  }
  return [];
}

// Plays one day. matches: [{id, round, a, b, la, lb}] where la/lb are the submitted lineups
// (arrays of copy IDs, possibly empty). Invalid or missing picks are filled at random from cards
// the player hasn't used yet today. Matches resolve in round order, slot by slot. santaFaces lists
// the active players: Santa's hands and the draw pile use their faces, and they are the ones
// topped back up to the floor after the duels.
// Mutates cards; returns {results: {matchId: {la, lb, slots, wa, wb}}, draws: {email: [copy IDs]}}.
function resolveDay(cards, matches, suitOf, floor, rnd, nextId, santaFaces) {
  const owned = {};
  cards.forEach(c => { if (c.o) (owned[c.o] = owned[c.o] || []).push(c); });
  const byId = {};
  cards.forEach(c => { byId[c.id] = c; });
  const count = email => (owned[email] || []).length;
  const used = {};

  const ordered = matches.slice().sort((x, y) => x.round - y.round);

  // Lock in every lineup before anything moves.
  const lineup = {};
  ordered.forEach(m => {
    lineup[m.id] = { a: fill(m.a, m.la), b: m.b === SANTA ? santaHand(m.a) : fill(m.b, m.lb) };
  });

  function fill(email, wanted) {
    const u = used[email] = used[email] || new Set();
    const mine = owned[email] || [];
    const out = [];
    (wanted || []).forEach(id => {
      const c = byId[id];
      if (out.length < SLOTS && c && c.o === email && !u.has(id)) { out.push(id); u.add(id); }
    });
    const spare = shuffle(mine.filter(c => !u.has(c.id)).map(c => c.id), rnd);
    while (out.length < SLOTS && spare.length) { const id = spare.pop(); out.push(id); u.add(id); }
    return out;
  }

  function santaHand(vs) {
    const faces = (santaFaces || Object.keys(suitOf)).filter(e => e !== vs && suitOf[e]);
    const out = [];
    for (let k = 0; k < SLOTS && faces.length; k++) out.push('santa:' + pick(faces, rnd));
    return out;
  }

  const face = id => id.indexOf('santa:') === 0 ? id.slice(6) : byId[id].f;

  function give(card, from, to) {
    owned[from] = owned[from].filter(c => c !== card);
    card.o = to;
    if (to) (owned[to] = owned[to] || []).push(card);
  }

  const results = {};
  ordered.forEach(m => {
    const L = lineup[m.id];
    const r = { la: L.a, lb: L.b, slots: [], wa: 0, wb: 0 };
    for (let i = 0; i < SLOTS; i++) {
      const ia = L.a[i], ib = L.b[i];
      if (!ia || !ib) {
        // Only possible with a hand under 3 cards; the side with a card wins the slot but takes nothing.
        const w = ia ? 'a' : ib ? 'b' : 'tie';
        if (w === 'a') r.wa++;
        if (w === 'b') r.wb++;
        r.slots.push({ a: ia || null, b: ib || null, fa: ia ? face(ia) : null, fb: ib ? face(ib) : null, w: w, moved: false });
        continue;
      }
      const fa = face(ia), fb = face(ib);
      const sa = suitOf[fa], sb = suitOf[fb];
      const w = BEATS[sa] === sb ? 'a' : BEATS[sb] === sa ? 'b' : 'tie';
      let moved = false;
      if (w === 'a') {
        r.wa++;
        if (m.b === SANTA) {
          const c = { id: nextId(), f: fb, o: m.a };
          cards.push(c); byId[c.id] = c; owned[m.a].push(c);
          moved = c.id;
        } else {
          give(byId[ib], m.b, m.a);
          moved = ib;
        }
      } else if (w === 'b') {
        r.wb++;
        give(byId[ia], m.a, m.b === SANTA ? '' : m.b);
        moved = ia;
      }
      r.slots.push({ a: ia, b: ib, fa: fa, fb: fb, w: w, moved: moved });
    }
    results[m.id] = r;
  });

  // The winner always takes the card. Anyone left under the floor draws fresh copies from the
  // pile back up to it: random coworkers, never their own face, ones they don't hold yet first.
  const draws = {};
  const pool = (santaFaces || Object.keys(suitOf)).filter(e => suitOf[e]);
  pool.forEach(e => {
    const faces = pool.filter(f => f !== e);
    while (faces.length && count(e) < floor) {
      const held = new Set((owned[e] || []).map(c => c.f));
      let cand = faces.filter(f => !held.has(f));
      if (!cand.length) cand = faces;
      const c = { id: nextId(), f: pick(cand, rnd), o: e };
      cards.push(c); byId[c.id] = c; (owned[e] = owned[e] || []).push(c);
      (draws[e] = draws[e] || []).push(c.id);
    }
  });
  return { results: results, draws: draws };
}

// Rank by cards held, then different staff members collected, then slot wins.
function rankPlayers(emails, cards, slotWins) {
  const held = {}, faces = {};
  emails.forEach(e => { held[e] = 0; faces[e] = new Set(); });
  cards.forEach(c => { if (held[c.o] !== undefined) { held[c.o]++; faces[c.o].add(c.f); } });
  const rows = emails.map(e => ({ email: e, count: held[e], faces: faces[e].size, wins: slotWins[e] || 0 }));
  rows.sort((x, y) => y.count - x.count || y.faces - x.faces || y.wins - x.wins || (x.email < y.email ? -1 : 1));
  let rank = 0;
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    rank = p && p.count === r.count && p.faces === r.faces && p.wins === r.wins ? rank : i + 1;
    r.rank = rank;
  });
  return rows;
}
