// Rules email (after the deal) and winner announcement (after the last day).
// Both go to active players only, each player at most once, marked in the Players tab.

const ANNOUNCE = {
  rules: { col: () => COL.rules, ready: g => g.day >= 1, notReady: 'Deal the cards first (menu item 5).' },
  winner: { col: () => COL.winner, ready: g => phaseOf(g) === 'final', notReady: 'The winner email unlocks after the last day is played.' },
};

function sendRulesEmails() { confirmAndSend('rules', 'rules email'); }
function sendWinnerEmails() { confirmAndSend('winner', 'winner announcement'); }
function sendTestRules() { sendTestAnnouncement('rules'); }
function sendTestWinner() { sendTestAnnouncement('winner'); }

function confirmAndSend(kind, label) {
  const ui = SpreadsheetApp.getUi();
  const g = gameConfig();
  if (!ANNOUNCE[kind].ready(g)) { ui.alert(ANNOUNCE[kind].notReady); return; }
  const todo = activePlayers(loadPlayers()).filter(p => !p[kind]);
  if (!todo.length) { ui.alert('Every player already has the ' + label + '.'); return; }
  if (ui.alert('Send the ' + label + ' to ' + todo.length + ' player(s)? Daily email quota left: ' + MailApp.getRemainingDailyQuota() + '.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const r = sendAnnouncements(kind);
  ui.alert(r.sent + ' sent.' + (r.left ? ' ' + r.left + ' left (time or quota limit); run this again to finish.' : ''));
}

// Sends to every active player not yet marked for `kind`. Returns {sent, left}.
function sendAnnouncements(kind) {
  const g = gameConfig();
  if (!ANNOUNCE[kind].ready(g)) return { sent: 0, left: 0 };
  const players = loadPlayers();
  const active = activePlayers(players);
  const todo = active.filter(p => !p[kind]);
  const data = announceData(g, players);
  const sh = tab('Players');
  const started = Date.now();
  let sent = 0;
  for (const p of todo) {
    if (Date.now() - started > 240000 || MailApp.getRemainingDailyQuota() < 1) break;
    const m = kind === 'rules' ? rulesEmail(p, g, data) : winnerEmail(p, g, data);
    MailApp.sendEmail({ to: p.email, subject: m.subject, name: 'Roy-Hart Yule Duel', htmlBody: m.html, body: m.text });
    sh.getRange(p.row, ANNOUNCE[kind].col() + 1).setValue(new Date());
    sent++;
  }
  return { sent: sent, left: todo.length - sent };
}

function sendTestAnnouncement(kind) {
  const ui = SpreadsheetApp.getUi();
  const g = gameConfig();
  const meEmail = Session.getActiveUser().getEmail().toLowerCase();
  const players = loadPlayers();
  const me = players.find(p => p.email === meEmail);
  if (!me) { ui.alert('Add yourself (' + meEmail + ') to Players first.'); return; }
  const data = announceData(g, players);
  const m = kind === 'rules' ? rulesEmail(me, g, data) : winnerEmail(me, g, data);
  MailApp.sendEmail({ to: meEmail, subject: '[TEST] ' + m.subject, name: 'Roy-Hart Yule Duel', htmlBody: m.html, body: m.text });
  ui.alert('Test sent to ' + meEmail + '.' + (ANNOUNCE[kind].ready(g) ? '' : ' (Preview only: ' + ANNOUNCE[kind].notReady + ')'));
}

function announceData(g, players) {
  const active = activePlayers(players);
  const cards = g.day >= 1 ? loadCards() : [];
  const matches = g.day >= 1 ? loadMatches() : [];
  const byEmail = {};
  players.forEach(p => { byEmail[p.email] = p; });
  return {
    cards: cards, byEmail: byEmail, total: active.length,
    ranks: standings(active, cards, matches),
    santa: matches.some(m => m.b === SANTA),
    url: gameUrl(), course: config()['course link'],
  };
}

const firstName = p => (p.name || '').trim().split(/\s+/)[0] || 'there';
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
// Literal colors: Apps Script loads files alphabetically, so EM (Email.gs) isn't defined yet here.
const SUIT_INFO = { elf: ['🧝', 'Elves', '#1f6b45'], reindeer: ['🦌', 'Reindeer', '#8a2f2f'], snowman: ['⛄', 'Snowmen', '#2b5f8f'] };

function suitTiles(cells) {
  return '<tr><td style="padding:4px 20px 18px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    cells.map(([emoji, top, bottom, color]) =>
      '<td width="33%" align="center" valign="top" style="padding:0 4px;">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + color + ';border-radius:12px;">' +
      '<tr><td align="center" style="padding:12px 6px;">' +
      '<div style="font-size:30px;line-height:36px;">' + emoji + '</div>' +
      '<div style="font-size:15px;font-weight:bold;color:#ffffff;">' + top + '</div>' +
      '<div style="font-size:12px;color:' + EM.GOLD + ';">' + bottom + '</div></td></tr></table></td>').join('') +
    '</tr></table></td></tr>';
}

function heading(text) {
  return '<tr><td style="padding:6px 24px 8px;"><div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:' + EM.RED + ';font-weight:bold;">' + text + '</div></td></tr>';
}

// ---------- Rules ----------

function rulesEmail(p, g, data) {
  const link = data.url + '?t=' + p.token;
  const mine = data.cards.filter(c => c.o === p.email);
  const count = { elf: 0, reindeer: 0, snowman: 0 };
  mine.forEach(c => { const s = (data.byEmail[c.f] || {}).suit; if (count[s] !== undefined) count[s]++; });
  const lock1 = Utilities.formatDate(lockAt(g, 1), TZ, "EEEE, MMMM d 'at' h:mm a");
  const lastDay = Utilities.formatDate(lockAt(g, g.days), TZ, 'EEEE, MMMM d');
  const lockTime = Utilities.formatDate(lockAt(g, 1), TZ, 'h:mm a');
  const remindTime = Utilities.formatDate(remindAt(g, 1), TZ, 'h:mm a');
  const P = EM_P, R = 'color:' + EM.RED + ';';
  const li = (icon, html) => '<tr><td valign="top" style="padding:0 10px 10px 0;font-size:18px;line-height:24px;">' + icon + '</td>' +
    '<td style="padding:0 0 10px;font-size:15px;line-height:1.55;color:' + EM.TEXT + ';">' + html + '</td></tr>';
  const rules = [
    ['📋', '<b>Every day you face 3 coworkers.</b> Pick 3 cards for each duel, 9 cards in all. Each card plays once a day.'],
    ['🔍', '<b>Scout first.</b> You can see how many Elves, Reindeer, and Snowmen each opponent holds.'],
    ['⚔️', '<b>Cards face off slot by slot.</b> The winner of each face-off takes the losing card. Same suit is a tie and nothing moves. Cards you win are yours to play the next day.'],
    ['🛟', '<b>You can\'t be knocked out.</b> If you end a day with fewer than ' + g.floor + ' cards, you draw new coworker cards from the pile until you\'re back to ' + g.floor + '.'],
    ['⏰', '<b>Lineups lock at ' + lockTime + '.</b> Any empty slots are filled at random, so you\'re never out of the game. Results come out right after; watch them whenever you like.'],
  ];
  if (data.santa || data.total % 2) rules.push(['🎅', '<b>Santa plays too.</b> With an odd number of players, someone faces Santa\'s random house hand each round. Beat a Santa card to win a copy; lose and Santa keeps yours.']);
  rules.push(['🏆', '<b>Biggest collection wins</b> after ' + esc(lastDay) + '. Ties go to whoever holds cards of the most different staff members, then to the most face-off wins.']);

  const subject = '🎄 Yule Duel: your cards are dealt! Here\'s how to play';
  const html = emailShell('🎁 Your cards are dealt 🎁',
    emailText('<p style="' + P + 'margin-top:22px;">Hi ' + esc(firstName(p)) + ',</p>' +
      '<p style="' + P + '">Your hand is ready: <b>' + plural(mine.length, 'card') + '</b> featuring your coworkers. Here\'s everything you need to know.</p>') +
    heading('Your hand') +
    suitTiles(['elf', 'reindeer', 'snowman'].map(s => [SUIT_INFO[s][0], count[s] + ' ' + SUIT_INFO[s][1], '', SUIT_INFO[s][2]])) +
    heading('Who beats who') +
    suitTiles([['🧝', 'ELF', 'beats Reindeer', EM.GREEN], ['🦌', 'REINDEER', 'beats Snowman', '#8a2f2f'], ['⛄', 'SNOWMAN', 'beats Elf', '#2b5f8f']]) +
    heading('How it works') +
    '<tr><td style="padding:4px 24px 12px;"><table role="presentation" cellpadding="0" cellspacing="0">' + rules.map(r => li(r[0], r[1])).join('') + '</table></td></tr>' +
    emailBox('📅 <b style="' + R + '">Day 1 lineups lock:</b> ' + esc(lock1) + '<br>' +
      '⭐ <b style="' + R + '">Game days:</b> ' + plural(g.days, 'day') + ', ending ' + esc(lastDay) + '<br>' +
      '📬 <b style="' + R + '">Reminders:</b> a short email at ' + remindTime + ' each game day') +
    emailButton('🎁 See my hand &amp; set my lineup', link) +
    emailText('<p style="' + P + '">Good luck, and merry Christmas!<br>Chris</p>'),
    data.course);
  const text = 'Hi ' + firstName(p) + ',\n\nYour Yule Duel hand is ready: ' + plural(mine.length, 'card') +
    ' (' + count.elf + ' Elves, ' + count.reindeer + ' Reindeer, ' + count.snowman + ' Snowmen).\n\n' +
    'Elf beats Reindeer. Reindeer beats Snowman. Snowman beats Elf.\n\n' +
    rules.map(r => '- ' + r[1].replace(/<[^>]+>/g, '')).join('\n') + '\n\n' +
    'Day 1 lineups lock ' + lock1 + '. Reminders arrive at ' + remindTime + ' each game day.\n\n' +
    'See your hand and set your lineup: ' + link + '\n\nGood luck, and merry Christmas!\nChris\n\n' + COURSE_TEXT + '\n' + data.course;
  return { subject: subject, html: html, text: text };
}

// ---------- Winner ----------

function winnerEmail(p, g, data) {
  const link = data.url + '?t=' + p.token;
  const name = e => { const x = data.byEmail[e] || {}; return x.nickname || x.name || e; };
  const icon = e => (SUIT_INFO[(data.byEmail[e] || {}).suit] || ['🎄'])[0];
  const top = data.ranks.slice(0, 10);
  const champ = top[0];
  const me = data.ranks.find(r => r.email === p.email);
  const medal = r => (r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : '#' + r.rank);

  const rows = top.map(r =>
    '<tr style="background:' + (r.email === p.email ? '#fdf6e3' : '#ffffff') + ';">' +
    '<td style="padding:8px 6px;font-size:15px;font-weight:bold;color:' + EM.RED + ';width:44px;text-align:center;">' + medal(r) + '</td>' +
    '<td style="padding:8px 6px;font-size:15px;color:' + EM.TEXT + ';">' + icon(r.email) + ' <b>' + esc(name(r.email)) + '</b><br><span style="font-size:12px;color:#636263;">' + esc(r.email) + '</span></td>' +
    '<td style="padding:8px 6px;font-size:16px;font-weight:bold;color:' + EM.TEXT + ';text-align:right;white-space:nowrap;">' + r.count + '<br><span style="font-size:11px;font-weight:normal;color:#636263;">' + r.faces + ' staff</span></td></tr>').join('');

  const champBlock = champ ? '<tr><td align="center" style="padding:24px 24px 8px;">' +
    '<div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:' + EM.RED + ';font-weight:bold;">★ Yule Duel Champion ★</div>' +
    '<div style="font-size:56px;line-height:66px;">🏆</div>' +
    '<div style="font-size:26px;line-height:32px;font-weight:bold;color:' + EM.TEXT + ';">' + esc(name(champ.email)) + '</div>' +
    '<div style="font-size:14px;color:#636263;margin-top:4px;">' + esc(champ.email) + '</div>' +
    '<div style="font-size:16px;color:' + EM.TEXT + ';margin-top:8px;">' + plural(champ.count, 'card') + ' featuring ' + plural(champ.faces, 'different staff member') + '</div>' +
    '</td></tr>' : '';
  const mine = me
    ? (me.rank === 1 ? '🎉 <b>That\'s you! Congratulations, champion!</b>' : '🃏 <b style="color:' + EM.RED + ';">Your finish:</b> #' + me.rank + ' of ' + data.total + ' with ' + plural(me.count, 'card') + ' featuring ' + plural(me.faces, 'different staff member') + '.')
    : '';

  const subject = champ ? '🏆 Yule Duel champion: ' + name(champ.email) + '!' : '🏆 Yule Duel final results';
  const html = emailShell('🏆 Final results 🏆',
    emailText('<p style="' + EM_P + 'margin-top:22px;">Hi ' + esc(firstName(p)) + ',</p>' +
      '<p style="' + EM_P + '">' + plural(g.days, 'day') + ', ' + plural(data.total, 'player') + ', and a lot of stolen Snowmen later, Yule Duel is over. Thank you for playing!</p>') +
    champBlock +
    (mine ? emailBox(mine) : '') +
    heading('Top ' + top.length) +
    '<tr><td style="padding:0 20px 18px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' + rows + '</table></td></tr>' +
    emailButton('🎁 See the final standings', link) +
    emailText('<p style="' + EM_P + '">Merry Christmas, and happy holidays!<br>Chris</p>'),
    data.course);
  const text = 'Hi ' + firstName(p) + ',\n\nYule Duel is over. Thank you for playing!\n\n' +
    (champ ? 'Champion: ' + name(champ.email) + ' (' + champ.email + ') with ' + plural(champ.count, 'card') + '.\n\n' : '') +
    (mine ? mine.replace(/<[^>]+>/g, '') + '\n\n' : '') +
    'Top ' + top.length + ':\n' + top.map(r => '#' + r.rank + ' ' + name(r.email) + ' - ' + r.count).join('\n') + '\n\n' +
    'Final standings: ' + link + '\n\nMerry Christmas, and happy holidays!\nChris\n\n' + COURSE_TEXT + '\n' + data.course;
  return { subject: subject, html: html, text: text };
}
