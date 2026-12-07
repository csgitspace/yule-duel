// Resets the "Yule Duel TEST" copy to mid-week for hands-on testing: fake players dealt,
// Day 1 played (so there's a replay to watch), Day 2 lineups open for 24 hours.
// Usage: TEST_API=<TEST /exec url> TEST_KEY=<Config "test key"> node test/demo.js [players]
const API = process.env.TEST_API, KEY = process.env.TEST_KEY;
const N = Number(process.argv[2]) || 23;
if (!API || !KEY) { console.error('Set TEST_API and TEST_KEY.'); process.exit(2); }

async function test(action, extra) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'test', key: KEY, do: action, ...extra }) });
      const d = JSON.parse(await r.text());
      if (!d.ok) throw new Error(d.error);
      return d;
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise(r => setTimeout(r, 1500));
    }
  }
}

(async () => {
  console.log(`Seeding ${N} fake players and dealing…`);
  await test('seed', { n: N });
  await test('deal');
  console.log('Playing Day 1…');
  await test('clock', { minutes: -2 });
  await test('tick');
  const c = await test('clock', { minutes: 24 * 60 });
  console.log('Day 2 lineups lock ' + c.lockAt);
  const page = 'https://csgitspace.github.io/yule-duel/play.html?test=1&t=';
  for (let i = 1; i <= 3; i++) console.log(`Fakey ${i}: ${page}${i.toString(16).padStart(32, '0')}`);
  console.log(`Non-player view: ${page}${'f'.repeat(32)}`);
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
