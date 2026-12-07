// Shared Christmas email design: table layout and inline styles so it renders in Gmail.
// Every staff email ends with the course callout.

const EM = { RED: '#b3122a', GREEN: '#1f6b45', GOLD: '#f6d36b', PINE: '#0f3b2a', TEXT: '#2b2b2b' };
const EM_P = 'margin:0 0 14px;font-size:16px;line-height:1.55;color:' + EM.TEXT + ';';
const COURSE_TEXT = 'Want to learn how to build apps like these for your classroom? Sign up for the "Creating Your Own Digital Classroom Tools" course: 15-minute lessons giving you the tools to build your own custom classroom apps.';

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Candy-cane stripe: alternating red and white cells.
function emailStripe() {
  let s = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>';
  for (let i = 0; i < 24; i++) s += '<td height="10" style="height:10px;line-height:10px;font-size:0;background:' + (i % 2 ? '#ffffff' : EM.RED) + ';">&nbsp;</td>';
  return s + '</tr></table>';
}

function emailButton(text, link) {
  return '<tr><td align="center" style="padding:4px 24px 22px;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:' + EM.GREEN + ';border:3px solid ' + EM.GOLD + ';border-radius:99px;">' +
    '<a href="' + esc(link) + '" style="display:inline-block;padding:13px 30px;font-size:17px;font-weight:bold;color:#ffffff;text-decoration:none;">' + text + '</a></td></tr></table></td></tr>';
}

// Cream box with a dashed red border; `html` is trusted markup.
function emailBox(html) {
  return '<tr><td style="padding:0 24px 20px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fdf6e3;border:2px dashed ' + EM.RED + ';border-radius:12px;">' +
    '<tr><td style="padding:14px 18px;font-size:16px;line-height:1.7;color:' + EM.TEXT + ';">' + html + '</td></tr></table></td></tr>';
}

function emailText(html) {
  return '<tr><td style="padding:0 24px 8px;">' + html + '</td></tr>';
}

function courseCallout(course) {
  return '<tr><td style="padding:6px 24px 24px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef6f1;border:2px solid ' + EM.GREEN + ';border-radius:12px;">' +
    '<tr><td align="center" style="padding:18px 20px;">' +
    '<div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:' + EM.GREEN + ';font-weight:bold;">💡 For your classroom</div>' +
    '<div style="font-size:15px;line-height:1.5;color:' + EM.TEXT + ';margin:8px 0 4px;">Want to learn how to build apps like these for your classroom? Sign up for the</div>' +
    '<div style="font-size:19px;line-height:1.35;font-weight:bold;color:' + EM.RED + ';margin:0 0 6px;">“Creating Your Own Digital Classroom Tools”</div>' +
    '<div style="font-size:15px;line-height:1.5;color:' + EM.TEXT + ';margin:0 0 14px;">course: 15-minute lessons giving you the tools to build your own custom classroom apps.</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:' + EM.RED + ';border-radius:99px;">' +
    '<a href="' + esc(course) + '" style="display:inline-block;padding:10px 24px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;">Sign up for the course</a></td></tr></table>' +
    '</td></tr></table></td></tr>';
}

// Full email: snowflakes, stripe, red header with `subtitle`, the given rows, course callout, stripe.
function emailShell(subtitle, rows, course) {
  const flakes = '<div style="font-size:18px;line-height:28px;color:#cfe3d8;letter-spacing:10px;padding:{pad};">❄ ✦ ❄ ✦ ❄</div>';
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + EM.PINE + ';padding:20px 10px;font-family:Arial,Helvetica,sans-serif;">' +
    '<tr><td align="center">' + flakes.replace('{pad}', '0 0 10px') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;">' +
    '<tr><td>' + emailStripe() + '</td></tr>' +
    '<tr><td style="background:' + EM.RED + ';padding:24px 24px 22px;text-align:center;">' +
    '<img src="https://files.smartsites.parentsquare.com/4898/img_pd_102121_mxvilf.png" alt="Roy-Hart" height="48" style="display:block;margin:0 auto 12px;border:0;">' +
    '<div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:' + EM.GOLD + ';">★ Staff Christmas Game ★</div>' +
    '<div style="font-size:30px;line-height:38px;font-weight:bold;color:#ffffff;margin-top:4px;">Roy-Hart Yule Duel</div>' +
    '<div style="font-size:16px;color:#ffe9ec;margin-top:6px;">' + subtitle + '</div></td></tr>' +
    rows + courseCallout(course) +
    '<tr><td>' + emailStripe() + '</td></tr>' +
    '</table>' + flakes.replace('{pad}', '10px 0 0') + '</td></tr></table>';
}
