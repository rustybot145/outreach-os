// Shared by the browser (index.html), the server, and `node lib.js` (self-check).

// Funnel: new -> contacted -> replied -> loom -> meeting -> closed. "passed" = they replied and said no,
// so it counts as reached out + replied, never as loom/meeting/closed.
// ponytail: one status per profile, so a lead who got a Loom and THEN passed loses that Loom
// in the stats. Add a separate loomSent flag if that ever skews the numbers.
const STAGE = { new: 0, contacted: 1, replied: 2, loom: 3, meeting: 4, closed: 5 };

function computeStats(profiles) {
  const n = f => profiles.filter(f).length;
  const reached = n(p => p.status !== 'new');
  const replied = n(p => p.status === 'passed' || STAGE[p.status] >= 2);
  const loom = n(p => STAGE[p.status] >= 3);
  const meeting = n(p => STAGE[p.status] >= 4);
  const closed = n(p => p.status === 'closed');
  const rate = x => (reached ? x / reached : 0); // every rate is "of people reached out to"
  return {
    total: profiles.length, reached, replied, loom, meeting, closed,
    replyRate: rate(replied), loomRate: rate(loom), meetingRate: rate(meeting), closeRate: rate(closed),
  };
}

// "11000" / "11,000" / "11.5K" / "1.2M" -> number
function parseFollowers(v) {
  const m = String(v ?? '').replace(/,/g, '').match(/([\d.]+)\s*([km])?/i);
  return m ? Math.round(m[1] * ({ k: 1e3, m: 1e6 }[(m[2] || '').toLowerCase()] || 1)) : 0;
}

// Delimited text -> rows of cells. Handles "quoted cells" containing the delimiter, line breaks and ""
// — which is how Google Sheets wraps messy cells in both its CSV download and its clipboard copy.
function parseTable(text, delim) {
  text = String(text).replace(/^﻿/, '');
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delim) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      rows.at(-1).push(cell); cell = ''; rows.push([]);
    } else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.map(r => r.map(x => x.trim()));
}

// Sheet rows -> creators. Works on a .csv download (delim ',') or rows copied out of the sheet (tabs).
// If there's a header row the columns are matched by name, so reordering or adding columns is fine;
// without one it assumes the sheet's order: Name | Link | Selling? | Followers | Email | Notes.
// A plain list of links / @handles (one per line) works too. "DAY 2"-style divider rows are ignored.
const COLS = { name: /^name/i, url: /link|url|instagram|youtube|profile/i, selling: /sell/i, followers: /follow|subscrib/i, email: /mail/i, about: /note|angle|about/i };
function parseRows(text, delim) {
  text = String(text);
  delim = delim || (text.includes('\t') ? '\t' : /^﻿?"?name"?\s*,/i.test(text) ? ',' : '\t');
  const table = parseTable(text, delim);
  const header = table.find(r => r.some(c => /^name$/i.test(c)));
  const at = {};
  Object.keys(COLS).forEach((k, i) => { at[k] = header ? header.findIndex(c => COLS[k].test(c)) : i; });
  const get = (r, k) => (at[k] >= 0 && r[at[k]]) || '';

  return table.filter(r => r !== header).map(r => {
    const filled = r.filter(Boolean);
    if (filled.length === 1) return /^(https?:\/\/|@)/i.test(filled[0]) ? { name: '', url: filled[0] } : null; // lone link, or a divider/title row
    if (!filled.length) return null;
    const about = header ? get(r, 'about') : r.slice(5).filter(Boolean).join(' ');
    return { name: get(r, 'name').replace(/\s+/g, ' '), url: get(r, 'url'), selling: get(r, 'selling'), followers: parseFollowers(get(r, 'followers')), email: get(r, 'email'), about };
  }).filter(r => r && (r.name || r.url));
}

// Link or @handle -> { url, handle, platform }. Only Instagram + YouTube are in play.
function parseLink(v) {
  let s = String(v ?? '').trim();
  if (/^@?[\w.]+$/.test(s)) s = 'https://www.instagram.com/' + s.replace(/^@/, '');
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) throw 0;
    const parts = u.pathname.split('/').filter(Boolean);
    const youtube = /youtu/i.test(u.hostname);
    const handle = ((youtube ? parts.find(x => x.startsWith('@')) || parts.at(-1) : parts[0]) || '').replace(/^@/, '');
    return { url: u.href, handle, platform: youtube ? 'YouTube' : 'Instagram' };
  } catch { return { url: '', handle: '', platform: 'Instagram' }; }
}

// Why a creator is on the list: 'funnel' (they sell something, but the funnel is broken) or
// 'product' (an audience but nothing to sell them). Ben's pick in the drawer wins; otherwise it's read
// from the Selling? column, then from the about/notes text. '' = can't tell yet.
const NO_PRODUCT = /\b(not (currently )?selling|no products?\b|doesn'?t sell|not selling anything|selling anything|no monetization|no (website|courses|offers?))/i;
const HAS_PRODUCT = /\b(funnel|sells|(currently|already|is) selling|offers? coaching|course|coaching|stan store|lessons?|programs?|plans?|e-?book|community|membership)\b/i;
function leadReason(p) {
  if (p.reason === 'funnel' || p.reason === 'product') return p.reason;
  const s = String(p.selling || '').trim().toLowerCase();
  if (s === 'yes') return 'funnel';
  if (s === 'no') return 'product';
  const text = (p.about || '') + ' ' + (p.notes || '');
  if (NO_PRODUCT.test(text)) return 'product';
  if (HAS_PRODUCT.test(text)) return 'funnel';
  return '';
}

if (typeof module !== 'undefined') {
  module.exports = { computeStats, parseRows, parseTable, parseLink, parseFollowers, leadReason };
  if (require.main === module) {
    const assert = require('assert');
    const s = computeStats(
      ['new', 'contacted', 'contacted', 'replied', 'loom', 'meeting', 'closed', 'passed'].map(status => ({ status }))
    );
    assert.deepStrictEqual([s.total, s.reached, s.replied, s.loom, s.meeting, s.closed], [8, 7, 5, 3, 2, 1]);
    assert.strictEqual(s.closeRate, 1 / 7);
    assert.strictEqual(computeStats([{ status: 'new' }]).replyRate, 0); // no divide-by-zero

    // rows copied out of the sheet (tabs)
    const rows = parseRows([
      'Name\tInstagram Link\tSelling?\tFollowers\tEmail\tNotes / Outreach Angle',
      'Sample Speaker\thttps://www.instagram.com/sample_speaker\tNo\t11,000\t\tTeaches speaking.',
      '', 'DAY 2',
      'Sample Golfer\thttps://www.instagram.com/sample_golfer\tNo\t30K\ta@b.co\tD1 golfer.',
      '@somehandle',
    ].join('\n'));
    assert.strictEqual(rows.length, 3); // header, blank and DAY rows dropped
    assert.deepStrictEqual(rows[0], { name: 'Sample Speaker', url: 'https://www.instagram.com/sample_speaker', selling: 'No', followers: 11000, email: '', about: 'Teaches speaking.' });
    assert.strictEqual(rows[1].followers, 30000);
    assert.deepStrictEqual(rows[2], { name: '', url: '@somehandle' });
    // no header -> sheet order, spill-over cells join the notes
    assert.strictEqual(parseRows('A B\thttps://www.instagram.com/ab\tNo\t5\t\tone\ttwo')[0].about, 'one two');

    // the .csv download: commas, quotes and a line break inside a cell, plus reordered columns
    const csv = parseRows([
      '﻿Followers,Name,Notes / Outreach Angle,Instagram Link,Extra',
      '"37,400",Sample Seller,"Former server, now does ""sales"".\nGood opportunity.",https://www.instagram.com/sample_seller,ignored',
      'DAY 2,,,,',
      ',Sample Athlete 2.3,Athlete,https://www.instagram.com/sample.athlete2.3,',
    ].join('\r\n'), ',');
    assert.strictEqual(csv.length, 2);
    assert.deepStrictEqual(csv[0], { name: 'Sample Seller', url: 'https://www.instagram.com/sample_seller', selling: '', followers: 37400, email: '', about: 'Former server, now does "sales".\nGood opportunity.' });
    assert.strictEqual(csv[1].name, 'Sample Athlete 2.3');
    assert.strictEqual(parseRows('Name,Instagram Link\nA,https://www.instagram.com/a').length, 1); // comma file sniffed from its header

    assert.deepStrictEqual(parseLink('@somehandle'), { url: 'https://www.instagram.com/somehandle', handle: 'somehandle', platform: 'Instagram' });
    assert.strictEqual(parseLink('https://www.youtube.com/@mkbhd/videos').handle, 'mkbhd');
    assert.strictEqual(parseLink('https://www.youtube.com/@mkbhd').platform, 'YouTube');
    assert.strictEqual(parseLink('https://www.instagram.com/_sample_cook_/?hl=en').handle, '_sample_cook_');
    assert.strictEqual(parseLink('javascript:alert(1)').url, ''); // never store a non-http link
    assert.strictEqual(parseFollowers('1.2M'), 1200000);

    console.log('lib ok');
  }
}
