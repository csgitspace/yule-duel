// Local test server: runs the real backend against an in-memory game with fake players,
// already through Day 1, and serves play.html pointed at it.
// Run: node test/server.js  then open http://localhost:8787/play.html?t=<token printed below>
const http = require('http');
const fs = require('fs');
const path = require('path');
const { load, seeded } = require('./gas');

const PORT = Number(process.env.PORT) || 8787;
const N = Number(process.env.PLAYERS) || 23;
const DAYS_PLAYED = Number(process.env.DAYS) || 1;
const SUITS = ['elf', 'reindeer', 'snowman'];
const COLORS = { elf: '#1f6b45', reindeer: '#8a2f2f', snowman: '#2b5f8f' };
const FIRST = ['Holly', 'Jolly', 'Frosty', 'Tinsel', 'Cocoa', 'Sparkle', 'Merry', 'Ginger', 'Sugar', 'Twinkle', 'Mistle', 'Snowy'];
const LAST = ['Toes', 'McFrost', 'Bells', 'Sprinkles', 'Cheer', 'Plum', 'Noel', 'Snaps', 'Wreath', 'Peppermint'];

// Fake card art: an SVG in the suit color with initials, standing in for real photos.
function fakeArt(name, suit) {
  const ini = name.split(' ').map(w => w[0]).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 270 378"><rect width="270" height="378" fill="${COLORS[suit]}"/>` +
    `<rect x="9" y="9" width="252" height="360" fill="none" stroke="#fff" stroke-width="7"/><ellipse cx="135" cy="160" rx="68" ry="84" fill="#f0c9a8"/>` +
    `<text x="135" y="178" font-size="52" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="#4A2F78">${ini}</text>` +
    `<rect x="9" y="315" width="252" height="54" fill="#fff"/><text x="135" y="341" font-size="20" text-anchor="middle" font-family="sans-serif" font-weight="800" fill="#4A2F78">${name}</text>` +
    `<text x="135" y="361" font-size="13" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="${COLORS[suit]}">${suit.toUpperCase()}</text></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

const g = load({ now: new Date('2026-12-11T12:00:00-05:00').getTime() });
g.ctx.setup();
const sh = g.ss.getSheetByName('Players');
const rnd = seeded(7);
const tokens = [];
for (let i = 0; i < N; i++) {
  const email = (i ? 'staff' + i : 'me') + '@royhart.org';
  const nick = FIRST[i % FIRST.length] + ' ' + LAST[(i * 7) % LAST.length];
  const suit = SUITS[(i * 7 + (i % 4)) % 3];
  const token = (i + 1).toString(16).padStart(32, '0');
  tokens.push(token);
  sh.appendRow([email, 'Staff ' + i, nick, suit, token, 'file', new Date(), '', 0, '']);
  g.ctx.saveArt(email, fakeArt(nick, suit));
}
sh.appendRow(['viewer@royhart.org', 'Viewer', '', '', 'f'.repeat(32), '', '', '', 0, '']);
g.ctx.ensureGameColumns();
g.ctx.startGame(rnd);
for (let d = 1; d <= DAYS_PLAYED; d++) {
  g.setNow(g.ctx.lockAt(g.ctx.gameConfig(), d).getTime() + 60000);
  g.ctx.tick();
}
// Back to before the next lock so lineups are open (the browser uses its own clock for display).
const cfg = g.ctx.gameConfig();
if (cfg.day <= cfg.days) g.setNow(g.ctx.lockAt(cfg, cfg.day).getTime() - 3 * 3600 * 1000);

const page = fs.readFileSync(path.join(__dirname, '..', 'play.html'), 'utf8')
  .replace(/const API_URL='[^']*';/, `const API_URL='http://localhost:${PORT}/api';`);

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (url.pathname === '/play.html') {
    const hook = process.env.HOOK ? `<script>${fs.readFileSync(process.env.HOOK, 'utf8')}</script>` : '';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(page.replace('</body>', hook + '</body>'));
  }
  // Phone-width preview: headless Chrome won't lay out narrower than ~500px on its own.
  if (url.pathname === '/phone.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const src = '/play.html?' + url.searchParams.toString();
    return res.end(`<body style="margin:0"><iframe src="${src}" width="390" height="${url.searchParams.get('h') || 760}" style="border:0"></iframe></body>`);
  }
  if (url.pathname !== '/api') { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'GET') return res.end(JSON.stringify(g.doGet(Object.fromEntries(url.searchParams))));
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => res.end(JSON.stringify(g.doPost(JSON.parse(body)))));
}).listen(PORT, () => {
  console.log(`Yule Duel test server on http://localhost:${PORT}/play.html?t=${tokens[0]}  (day ${g.ctx.gameConfig().day})`);
});
