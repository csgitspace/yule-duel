// Roy-Hart Yule Duel: backend bound to the game Google Sheet.
// Staff data lives only in the Sheet and Drive, never in the GitHub repo.

const SUITS = ['elf', 'reindeer', 'snowman'];
const MAX_IMAGE_CHARS = 2500000; // base64 data URL length, about 1.8 MB
const TZ = 'America/New_York';

const TABS = {
  Players: ['email', 'name', 'nickname', 'suit', 'token', 'card file ID', 'submitted at', 'invited at', 'seen day', 'status'],
  Cards: ['copy ID', 'featured player', 'current owner', 'acquired day'],
  Matches: ['day', 'round', 'match ID', 'player A', 'player B', 'lineup A', 'lineup B', 'results'],
  Config: ['key', 'value'],
};
const COL = { email: 0, name: 1, nickname: 2, suit: 3, token: 4, file: 5, submitted: 6, invited: 7, seen: 8, status: 9 };

const CONFIG_DEFAULTS = [
  ['deadline', '2026-12-10T23:59:00-05:00'],
  ['lock time', '10:00'],
  ['floor', '9'],
  ['current day', '0'],
  ['builder url', ''],
  ['course link', ''],
  ['card folder id', ''],
  ['staff sheet id', ''],
  ['import exclude', ''], // comma-separated emails of shared/service accounts
  ['start date', '2026-12-14'], // day 1; each later day locks 24 hours after the one before
  ['days', '5'],
  ['hand per suit', '5'],
  ['late submit', ''], // comma-separated emails allowed to submit after the deadline (card fixes)
];

// ---------- Sheet menu ----------

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Yule Duel')
    .addItem('1. Set up sheet', 'setup')
    .addItem('2. Import staff from directory', 'importStaff')
    .addItem('   Create tokens for manual rows', 'createTokens')
    .addItem('3. Send test invite to me', 'sendTestInvite')
    .addItem('4. Send invites (not yet invited)', 'sendInvites')
    .addSeparator()
    .addItem('5. Deal cards and open Day 1', 'dealGame')
    .addSubMenu(SpreadsheetApp.getUi().createMenu('Game admin')
      .addItem('Play current day now', 'adminResolveNow')
      .addItem('Re-run last played day', 'adminRerun')
      .addItem('Remove a player', 'adminRemovePlayer')
      .addItem('Refresh card art cache', 'adminRefreshArt')
      .addItem('Reinstall 10 AM lock check', 'adminInstallTicker'))
    .addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  Object.keys(TABS).forEach(name => {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(TABS[name]);
      sh.getRange(1, 1, 1, TABS[name].length).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  const cfg = ss.getSheetByName('Config');
  cfg.getRange('B:B').setNumberFormat('@'); // keep dates as plain text
  const have = cfg.getDataRange().getValues().map(r => r[0]);
  CONFIG_DEFAULTS.filter(([k]) => have.indexOf(k) < 0).forEach(r => cfg.appendRow(r));
  ss.getSheetByName('Players').getRange('E:E').setNumberFormat('@');

  if (!config()['card folder id']) {
    const folder = DriveApp.createFolder('Yule Duel Cards');
    setConfig('card folder id', folder.getId());
  }
  SpreadsheetApp.getUi().alert('Setup done. Add staff to Players (email and name), fill in "builder url" and "course link" in Config, then run Create tokens.');
}

// Adds staff from the nightly-synced directory who aren't in Players yet, each with a token.
// Safe to re-run: existing rows are never changed.
function importStaff() {
  const ui = SpreadsheetApp.getUi();
  const cfg = config();
  if (!cfg['staff sheet id']) { ui.alert('Fill in "staff sheet id" on the Config tab first.'); return; }

  const src = SpreadsheetApp.openById(cfg['staff sheet id']).getSheetByName('Staff');
  if (!src) { ui.alert('The directory has no "Staff" tab.'); return; }
  const rows = src.getDataRange().getValues();
  const head = rows[0].map(h => String(h).trim().toLowerCase());
  const iEmail = head.indexOf('email'), iFull = head.indexOf('full name');
  const iFirst = head.indexOf('first name'), iLast = head.indexOf('last name');
  if (iEmail < 0) { ui.alert('The directory Staff tab has no "Email" column.'); return; }

  const exclude = new Set(String(cfg['import exclude'] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
  const sh = playersSheet();
  const have = new Set(sh.getDataRange().getValues().slice(1).map(r => String(r[COL.email]).trim().toLowerCase()));

  const add = [];
  let skipped = 0;
  rows.slice(1).forEach(r => {
    const email = String(r[iEmail] || '').trim().toLowerCase();
    if (exclude.has(email)) { skipped++; return; }
    if (!/^[^@\s]+@royhart\.org$/.test(email) || have.has(email)) return;
    const name = String(iFull >= 0 ? r[iFull] : '').trim() ||
      [iFirst >= 0 ? r[iFirst] : '', iLast >= 0 ? r[iLast] : ''].join(' ').trim() || email;
    add.push([email, name, '', '', Utilities.getUuid().replace(/-/g, ''), '', '', '']);
    have.add(email);
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
  ui.alert(add.length + ' staff added with tokens. ' + skipped + ' excluded account(s) skipped.');
}

function createTokens() {
  const sh = playersSheet();
  const rows = sh.getDataRange().getValues();
  let made = 0;
  for (let i = 1; i < rows.length; i++) {
    const email = String(rows[i][COL.email]).trim().toLowerCase();
    if (!email) continue;
    sh.getRange(i + 1, COL.email + 1).setValue(email);
    if (!rows[i][COL.token]) {
      sh.getRange(i + 1, COL.token + 1).setValue(Utilities.getUuid().replace(/-/g, ''));
      made++;
    }
  }
  SpreadsheetApp.getUi().alert(made + ' token(s) created.');
}

// ---------- Web endpoint ----------

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'state') return apiState(p);
  if (p.action === 'art') return apiArt(p);
  if (p.action !== 'me') return json({ ok: false, error: 'Unknown request.' });
  const hit = findPlayer(p.t);
  if (!hit) return json({ ok: false, error: 'This link is not recognized. Use the personal link from your invite email.' });
  const r = hit.values, deadline = deadlineDate();
  let card = null;
  if (r[COL.file]) {
    try {
      const blob = DriveApp.getFileById(r[COL.file]).getBlob();
      card = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
    } catch (err) { /* file missing; builder just won't show it */ }
  }
  return json({
    card: card,
    ok: true,
    name: String(r[COL.name] || r[COL.email]),
    email: String(r[COL.email]),
    nickname: String(r[COL.nickname] || ''),
    suit: String(r[COL.suit] || ''),
    submittedAt: r[COL.submitted] ? new Date(r[COL.submitted]).toISOString() : null,
    open: new Date() <= deadline,
    deadlineText: Utilities.formatDate(deadline, TZ, "EEEE, MMMM d 'at' h:mm a"),
  });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json({ ok: false, error: 'Bad request.' }); }
  if (req.action === 'lineup') return apiLineup(req);
  if (req.action === 'seen') return apiSeen(req);
  if (req.action !== 'submit') return json({ ok: false, error: 'Unknown request.' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json({ ok: false, error: 'The server is busy. Try again in a moment.' });
  try {
    const hit = findPlayer(req.t);
    if (!hit) return json({ ok: false, error: 'This link is not recognized. Use the personal link from your invite email.' });
    const late = String(config()['late submit'] || '').toLowerCase().split(',').map(s => s.trim());
    if (new Date() > deadlineDate() && late.indexOf(String(hit.values[COL.email]).toLowerCase()) < 0) {
      return json({ ok: false, error: 'Card submissions are closed.' });
    }
    if (SUITS.indexOf(req.suit) < 0) return json({ ok: false, error: 'Pick Elf, Reindeer, or Snowman.' });

    const nickname = String(req.nickname || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!nickname || nickname.length > 22) return json({ ok: false, error: 'Nickname must be 1 to 22 characters.' });

    const image = String(req.image || '');
    const m = image.match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return json({ ok: false, error: 'Card image is missing.' });
    if (image.length > MAX_IMAGE_CHARS) return json({ ok: false, error: 'Card image is too large.' });
    const bytes = Utilities.base64Decode(m[2]);
    const isJpeg = bytes[0] === -1 && bytes[1] === -40;            // FF D8
    const isPng = bytes[0] === -119 && bytes[1] === 80;           // 89 50
    if (!(m[1] === 'jpeg' ? isJpeg : isPng)) return json({ ok: false, error: 'Card image is not valid.' });

    // Smaller copy of the card for game screens, stored in the Art tab.
    const art = String(req.art || '');
    if (art && (art.length > ART_MAX_CHARS || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(art))) {
      return json({ ok: false, error: 'Card image is not valid.' });
    }

    const r = hit.values, email = String(r[COL.email]);
    const ext = m[1] === 'jpeg' ? 'jpg' : 'png';
    const blob = Utilities.newBlob(bytes, 'image/' + m[1], 'card-' + email.split('@')[0] + '.' + ext);
    const file = DriveApp.getFolderById(config()['card folder id']).createFile(blob);

    if (r[COL.file]) {
      try { DriveApp.getFileById(r[COL.file]).setTrashed(true); } catch (err) { /* already gone */ }
    }

    const now = new Date();
    const sh = playersSheet();
    sh.getRange(hit.row, COL.nickname + 1, 1, 2).setValues([["'" + nickname, req.suit]]);
    sh.getRange(hit.row, COL.file + 1, 1, 2).setValues([[file.getId(), now]]);
    if (art) saveArt(email.toLowerCase(), art);
    return json({ ok: true, submittedAt: now.toISOString() });
  } finally {
    lock.releaseLock();
  }
}

// ---------- Invites ----------

function sendTestInvite() {
  const me = Session.getActiveUser().getEmail().toLowerCase();
  const rows = playersSheet().getDataRange().getValues();
  const r = rows.find((row, i) => i > 0 && String(row[COL.email]).toLowerCase() === me);
  if (!r || !r[COL.token]) {
    SpreadsheetApp.getUi().alert('Add yourself (' + me + ') to Players and run Create tokens first.');
    return;
  }
  sendInvite(r);
  SpreadsheetApp.getUi().alert('Test invite sent to ' + me + '.');
}

function sendInvites() {
  const ui = SpreadsheetApp.getUi();
  const cfg = config();
  if (!cfg['builder url'] || !cfg['course link']) {
    ui.alert('Fill in "builder url" and "course link" on the Config tab first.');
    return;
  }
  const sh = playersSheet();
  const rows = sh.getDataRange().getValues();
  const todo = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][COL.email] && rows[i][COL.token] && !rows[i][COL.invited]) todo.push(i);
  }
  if (!todo.length) { ui.alert('Everyone with a token has already been invited.'); return; }
  const quota = MailApp.getRemainingDailyQuota();
  if (ui.alert('Send ' + todo.length + ' invite(s)? Daily email quota left: ' + quota + '.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

  let sent = 0;
  for (const i of todo.slice(0, quota)) {
    sendInvite(rows[i]);
    sh.getRange(i + 1, COL.invited + 1).setValue(new Date());
    sent++;
  }
  ui.alert(sent + ' invite(s) sent.' + (sent < todo.length ? ' Quota reached; run again tomorrow for the rest.' : ''));
}

function sendInvite(row) {
  const cfg = config();
  const link = cfg['builder url'] + '?t=' + row[COL.token];
  const first = String(row[COL.name] || '').trim().split(/\s+/)[0] || 'there';
  const deadline = Utilities.formatDate(deadlineDate(), TZ, 'EEEE, MMMM d');
  MailApp.sendEmail({
    to: String(row[COL.email]),
    subject: '🎄 Christmas Staff Game: Build Your Player Card',
    name: 'Roy-Hart Yule Duel',
    htmlBody: inviteHtml(first, link, deadline, cfg['course link']),
    body: inviteText(first, link, deadline, cfg['course link']),
  });
}

function inviteHtml(first, link, deadline, course) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const p = 'margin:0 0 14px;font-size:16px;line-height:1.55;color:#2b2b2b;';
  const RED = '#b3122a', GREEN = '#1f6b45', GOLD = '#f6d36b', PINE = '#0f3b2a';

  // Candy-cane stripe: alternating red and white cells.
  let stripe = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>';
  for (let i = 0; i < 24; i++) stripe += '<td height="10" style="height:10px;line-height:10px;font-size:0;background:' + (i % 2 ? '#ffffff' : RED) + ';">&nbsp;</td>';
  stripe += '</tr></table>';

  const suit = (emoji, name, beats, color) =>
    '<td width="33%" align="center" valign="top" style="padding:0 4px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + color + ';border-radius:12px;">' +
    '<tr><td align="center" style="padding:12px 6px;">' +
    '<div style="font-size:34px;line-height:40px;">' + emoji + '</div>' +
    '<div style="font-size:15px;font-weight:bold;color:#ffffff;letter-spacing:1px;">' + name + '</div>' +
    '<div style="font-size:12px;color:' + GOLD + ';">beats ' + beats + '</div>' +
    '</td></tr></table></td>';

  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + PINE + ';padding:20px 10px;font-family:Arial,Helvetica,sans-serif;">' +
    '<tr><td align="center">' +
    '<div style="font-size:18px;line-height:28px;color:#cfe3d8;letter-spacing:10px;padding-bottom:10px;">❄ ✦ ❄ ✦ ❄</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;">' +
    '<tr><td>' + stripe + '</td></tr>' +
    '<tr><td style="background:' + RED + ';padding:24px 24px 22px;text-align:center;">' +
    '<img src="https://files.smartsites.parentsquare.com/4898/img_pd_102121_mxvilf.png" alt="Roy-Hart" height="48" style="display:block;margin:0 auto 12px;border:0;">' +
    '<div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:' + GOLD + ';">★ Staff Christmas Game ★</div>' +
    '<div style="font-size:30px;line-height:38px;font-weight:bold;color:#ffffff;margin-top:4px;">Roy-Hart Yule Duel</div>' +
    '<div style="font-size:16px;color:#ffe9ec;margin-top:6px;">🎄 Build your player card 🎄</div></td></tr>' +
    '<tr><td style="padding:26px 24px 8px;">' +
    '<p style="' + p + '">Hi ' + esc(first) + ',</p>' +
    '<p style="' + p + '">We\'re playing a Christmas staff game: <b style="color:' + RED + ';">Roy-Hart Yule Duel!</b></p>' +
    '<p style="' + p + '">Want to play? Build your player card now. Pick Elf, Reindeer, or Snowman, snap your face into the costume, and add a nickname.</p>' +
    '</td></tr>' +
    '<tr><td style="padding:4px 20px 18px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    suit('🧝', 'ELF', 'Reindeer', GREEN) + suit('🦌', 'REINDEER', 'Snowman', '#8a2f2f') + suit('⛄', 'SNOWMAN', 'Elf', '#2b5f8f') +
    '</tr></table></td></tr>' +
    '<tr><td align="center" style="padding:4px 24px 22px;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:' + GREEN + ';border:3px solid ' + GOLD + ';border-radius:99px;">' +
    '<a href="' + esc(link) + '" style="display:inline-block;padding:13px 30px;font-size:17px;font-weight:bold;color:#ffffff;text-decoration:none;">🎁 Build my card</a></td></tr></table></td></tr>' +
    '<tr><td style="padding:0 24px 20px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fdf6e3;border:2px dashed ' + RED + ';border-radius:12px;">' +
    '<tr><td style="padding:14px 18px;font-size:16px;line-height:1.7;color:#2b2b2b;">' +
    '🔔 <b style="color:' + RED + ';">Deadline:</b> ' + esc(deadline) + '<br>' +
    '⭐ <b style="color:' + RED + ';">Game week:</b> December 14–18<br>' +
    '⏱️ <b style="color:' + RED + ';">Time:</b> under 5 minutes a day</td></tr></table></td></tr>' +
    '<tr><td style="padding:0 24px 8px;">' +
    '<p style="' + p + '">You\'ll collect cards featuring your coworkers and battle to build the biggest collection. Playing takes under 5 minutes a day: set your lineup before 10:00 AM, then watch your duels whenever you like. By submitting a card, you\'re OK with other staff players seeing and collecting it. Your card shows your nickname and your email address.</p>' +
    '<p style="' + p + '">Rules coming soon.</p>' +
    '<p style="' + p + '">Merry Christmas,<br>Chris</p></td></tr>' +
    '<tr><td style="padding:6px 24px 24px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef6f1;border:2px solid ' + GREEN + ';border-radius:12px;">' +
    '<tr><td align="center" style="padding:18px 20px;">' +
    '<div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:' + GREEN + ';font-weight:bold;">💡 For your classroom</div>' +
    '<div style="font-size:15px;line-height:1.5;color:#2b2b2b;margin:8px 0 4px;">Want to learn how to build apps like these for your classroom? Sign up for the</div>' +
    '<div style="font-size:19px;line-height:1.35;font-weight:bold;color:' + RED + ';margin:0 0 6px;">“Creating Your Own Digital Classroom Tools”</div>' +
    '<div style="font-size:15px;line-height:1.5;color:#2b2b2b;margin:0 0 14px;">course: 15-minute lessons giving you the tools to build your own custom classroom apps.</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:' + RED + ';border-radius:99px;">' +
    '<a href="' + esc(course) + '" style="display:inline-block;padding:10px 24px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;">Sign up for the course</a></td></tr></table>' +
    '</td></tr></table></td></tr>' +
    '<tr><td>' + stripe + '</td></tr>' +
    '</table>' +
    '<div style="font-size:18px;line-height:28px;color:#cfe3d8;letter-spacing:10px;padding-top:10px;">❄ ✦ ❄ ✦ ❄</div>' +
    '</td></tr></table>';
}

function inviteText(first, link, deadline, course) {
  return 'Hi ' + first + ',\n\n' +
    "We're playing a Christmas staff game: Roy-Hart Yule Duel!\n\n" +
    'Want to play? Build your player card now. Pick Elf, Reindeer, or Snowman, snap your face into the costume, and add a nickname.\n\n' +
    'Build your card: ' + link + '\nDeadline: ' + deadline + '\nGame week: December 14-18\nTime: under 5 minutes a day\n\n' +
    "You'll collect cards featuring your coworkers and battle to build the biggest collection. Playing takes under 5 minutes a day: set your lineup before 10:00 AM, then watch your duels whenever you like. By submitting a card, you're OK with other staff players seeing and collecting it. Your card shows your nickname and your email address.\n\n" +
    'Rules coming soon.\n\nMerry Christmas,\nChris\n\n' +
    'Want to learn how to build apps like these for your classroom? Sign up for the "Creating Your Own Digital Classroom Tools" course: 15-minute lessons giving you the tools to build your own custom classroom apps.\n' + course;
}

// ---------- Helpers ----------

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function playersSheet() {
  return SpreadsheetApp.getActive().getSheetByName('Players');
}

function findPlayer(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) return null;
  const rows = playersSheet().getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][COL.token] === token && rows[i][COL.email]) return { row: i + 1, values: rows[i] };
  }
  return null;
}

function config() {
  const rows = SpreadsheetApp.getActive().getSheetByName('Config').getDataRange().getValues();
  const o = {};
  rows.slice(1).forEach(([k, v]) => { if (k) o[String(k).trim()] = typeof v === 'string' ? v.trim() : v; });
  return o;
}

function setConfig(key, value) {
  const sh = SpreadsheetApp.getActive().getSheetByName('Config');
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] === key) { sh.getRange(i + 1, 2).setNumberFormat('@').setValue(String(value)); return; }
  }
  sh.appendRow([key, String(value)]);
  sh.getRange(sh.getLastRow(), 2).setNumberFormat('@').setValue(String(value));
}

function deadlineDate() {
  const v = config()['deadline'];
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d)) throw new Error('Config "deadline" is not a valid date.');
  return d;
}
