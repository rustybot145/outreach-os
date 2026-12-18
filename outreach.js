// Outreach side of Outreach OS. Grok drafts a DM → you approve / edit / deny it here → Grok sends it from its computer.
// Loaded before index.html's main script; everything runs at call time, so it can use data, esc, api, render, toast….

const n0 = x => (+x || 0);
const ago = iso => {
  if (!iso) return 'never';
  const m = (Date.now() - new Date(iso)) / 6e4;
  return m < 1 ? 'just now' : m < 60 ? Math.round(m) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago';
};
// <b data-count="1234" data-fmt="c">: rendered final, then counted up from 0 when a view opens.
const num = (x, fmt = 'c') => `<b data-count="${n0(x)}" data-fmt="${fmt}">${FMT[fmt](n0(x))}</b>`;
const FMT = { c: x => compact.format(Math.round(x)), p: x => (x * 100).toFixed(1) + '%', i: x => Math.round(x).toLocaleString('en'), s: x => x.toFixed(1) + 's' };
function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const els = [...root.querySelectorAll('[data-count]')], t0 = performance.now();
  const tick = now => {
    const k = Math.min((now - t0) / 900, 1), e = 1 - (1 - k) ** 3;
    els.forEach(el => { el.textContent = FMT[el.dataset.fmt](+el.dataset.count * e); });
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const shortDate = d => new Date(d + 'T12:00').toLocaleDateString('en', { month: 'short', day: 'numeric' });
const listName = id => data.lists.find(l => l.id === id)?.name || '';

// Where a creator is, in one line: [label, tone]. Drives the pills on list rows and the drawer.
function stageOf(p) {
  if (p.status === 'contacted') return ['Sent' + (p.contactedAt ? ' ' + shortDate(p.contactedAt) : ''), 'done'];
  if (p.status !== 'new') return [STATUS[p.status].replace(/ \(.*/, ''), p.status === 'passed' ? 'dim' : 'win'];
  return ['Not sent', 'dim'];
}
const pill = p => { const [label, tone] = stageOf(p); return `<span class="st ${tone}">${esc(label)}</span>`; };

// ── Approvals ──
let apTab = 'pending';
const edits = {}; // what you've typed into a draft but not approved yet. Survives re-renders and the 20s refresh.

function approvalsView() {
  const P = data.profiles, by = (...a) => P.filter(p => a.includes(p.approval));
  const groups = {
    pending: by('pending').sort((a, b) => (a.draftAt || '').localeCompare(b.draftAt || '')),
    approved: by('approved'), denied: by('denied', 'skip'),
  };
  const r = data.reviews, now = iso(new Date()), goal = data.settings.dailyGoal;
  const yes = r.filter(x => x.verdict === 'approved' || x.verdict === 'edited').length;
  const stats = `<section class="ap-stats rise">
    <div class="panel"><span class="label">To review</span>${num(groups.pending.length, 'i')}</div>
    <div class="panel"><span class="label">Approved today</span>${num(r.filter(x => (x.verdict === 'approved' || x.verdict === 'edited') && iso(new Date(x.at)) === now).length, 'i')}</div>
    <div class="panel"><span class="label">Sent today</span><b><span data-count="${sentOn(now)}" data-fmt="i">${sentOn(now)}</span><small> / ${goal}</small></b></div>
    <div class="panel"><span class="label">You approve</span><b>${r.length ? pct(yes / r.length) : '—'}</b><small class="muted">${r.length ? `of ${r.length} drafts` : 'no reviews yet'}</small></div></section>`;
  const tabs = [['pending', 'To review'], ['approved', 'Sending'], ['denied', 'Denied']];
  const shown = groups[apTab];
  const empty = { pending: 'All caught up. When Grok drafts new messages they land here.', approved: 'Nothing waiting to send.', denied: 'No denied drafts.' }[apTab];
  return stats + `<div class="list-head"><div class="tabs">${tabs.map(([k, l]) => `<button class="tab" data-act="ap-tab" data-tab="${k}" aria-pressed="${apTab === k}">${l}<small>${groups[k].length}</small></button>`).join('')}</div></div>
    ${shown.length ? `<div class="ap-list">${shown.map(apCard).join('')}</div>` : `<div class="empty">${empty}</div>`}`;
}

function apCard(p, i) {
  const url = safeUrl(p.url), id = esc(p.id), text = edits[p.id] ?? p.draft ?? '', edited = edits[p.id] !== undefined && edits[p.id] !== p.draft;
  const head = `<div class="ap-who">${avatar(p)}${ident(p)}
    <span class="ap-meta">${esc(listName(p.list))}${url ? ` · <a class="linkish" href="${esc(url)}" target="_blank" rel="noopener">Profile ↗</a>` : ''}</span></div>
    ${p.about ? `<p class="ap-about">${esc(p.about)}</p>` : ''}`;
  if (p.approval === 'pending') return `<article class="panel ap rise" data-card="${id}" style="--i:${Math.min(i, 8)}">${head}
    <label class="mono" for="m-${id}">Message${p.draftAt ? ` · drafted ${ago(p.draftAt)}` : ''}</label>
    <textarea class="field ap-msg" id="m-${id}" data-edit="${id}" rows="4">${esc(text)}</textarea>
    <div class="ap-deny" id="deny-${id}" hidden>
      <button class="deny-opt" data-act="ap-deny" data-id="${id}" data-why="draft"><b>I don't like the draft</b><small>Grok rewrites the message for this creator</small></button>
      <button class="deny-opt" data-act="ap-deny" data-id="${id}" data-why="lead"><b>I don't like the lead</b><small>This creator is skipped and never messaged</small></button>
      <button class="linkish deny-cancel" data-act="ap-deny-cancel" data-id="${id}">Cancel</button></div>
    <div class="ap-acts" id="acts-${id}"><span class="muted ap-count" id="count-${id}">${text.length} chars</span>
      <button class="btn" data-act="ap-deny-open" data-id="${id}">Deny</button>
      <button class="btn primary" data-act="ap-approve" data-id="${id}" id="ok-${id}">${edited ? 'Approve edit' : 'Approve'}</button></div></article>`;
  if (p.approval === 'approved') return `<article class="panel ap rise" style="--i:${Math.min(i, 8)}">${head}
    <div class="ap-sent">${esc(p.draft)}</div>
    <div class="ap-acts">${p.sendError ? `<span class="st err">Grok couldn't send: ${esc(p.sendError)}</span>` : '<span class="st ok"><i class="dot"></i>Waiting for Grok to send</span>'}
      <button class="btn" data-act="ap-undo" data-id="${id}">Pull back</button></div></article>`;
  return `<article class="panel ap denied rise" style="--i:${Math.min(i, 8)}">${head}
    <div class="ap-sent">${esc(p.draft)}</div>
    <div class="ap-acts"><span class="st dim">${p.approval === 'skip' ? "Skipped. Won't be messaged" : 'Grok will redraft'}${p.denyReason ? ` · “${esc(p.denyReason)}”` : ''}</span>
      <button class="btn" data-act="ap-undo" data-id="${id}">Restore draft</button></div></article>`;
}

// Fade the card out, then save. Every verdict can be undone from the toast.
async function review(id, body, msg) {
  const card = document.querySelector(`[data-card="${CSS.escape(id)}"]`);
  card?.classList.add('out');
  await new Promise(r => setTimeout(r, 220));
  if (await api('/api/outreach/review', { id, ...body })) { delete edits[id]; toast(msg, { undo: () => api('/api/outreach/undo', { id }) }); }
  else card?.classList.remove('out');
}
function onDraftEdit(el) {
  const id = el.dataset.edit, p = profile(id);
  edits[id] = el.value;
  $('ok-' + id).textContent = el.value !== p.draft ? 'Approve edit' : 'Approve';
  $('count-' + id).textContent = el.value.length + ' chars';
}

// ── Overview ──
function overview() {
  const goal = data.settings.dailyGoal, s = computeStats(data.profiles), now = iso(new Date());
  const days = weekDays().map(d => ({ d, date: iso(d), n: sentOn(iso(d)) }));
  const weekSent = days.reduce((a, x) => a + x.n, 0), todayN = sentOn(now);

  const week = `<section class="panel week rise">
    <div class="week-today"><div class="bigring">${ring(150, todayN / goal)}<div><b>${todayN}<span> / ${goal}</span></b><small>sent today</small></div></div>
      <p class="goal">Grok's daily limit <input class="num" type="number" min="1" max="500" value="${goal}" data-num="goal" aria-label="Daily limit"> · Sundays off</p></div>
    <div class="week-main"><div class="week-head"><h2>This week</h2><span>${weekSent} / ${goal * 6} sent</span></div>
      <div class="bars">${days.map((x, i) => `<div class="day ${x.n >= goal ? 'hit' : ''} ${x.date === now ? 'now' : ''} ${x.date > now ? 'future' : ''}" title="${x.d.toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' })}: ${x.n} of ${goal} sent">
        <span class="n">${x.n}<span> / ${goal}</span></span><div class="col"><b class="grow" style="--i:${i};height:${Math.min(x.n / goal, 1) * 100}%"></b></div>
        <span class="lbl">${x.d.toLocaleDateString('en', { weekday: 'short' })}</span></div>`).join('')}</div></div></section>`;

  const hero = `<div class="panel tile hero rise"><span class="label">Messages sent</span><span class="value">${num(s.reached, 'i')}</span>
    <span class="sub">all time · ${s.total - s.reached} creators not messaged yet</span></div>`;

  // Every week's list: how many were reached out to, out of its target.
  const weeks = `<section class="panel board rise"><div class="board-head"><h2>Weeks</h2><button class="btn" data-act="add-list">+ Add week</button></div>
    ${data.lists.length ? data.lists.map((l, i) => {
      const r = computeStats(data.profiles.filter(p => p.list === l.id));
      return `<button class="wk" data-act="view" data-view="${l.id}" style="--i:${i}"><span class="wk-name">${esc(l.name)}</span>
        <span class="wk-bar"><b class="grow-x" style="width:${Math.min(r.reached / l.target, 1) * 100}%"></b></span>
        <span class="wk-n">${r.reached}<small> / ${l.target}</small></span><span class="wk-r">${r.reached ? pct(r.replyRate) + ' replied' : ''}</span></button>`;
    }).join('') : '<div class="empty small">No weeks yet. Drop your sheet’s .csv anywhere to build one.</div>'}</section>`;

  const steps = [['Reached out', s.reached], ['Replied', s.replied], ['Loom sent', s.loom], ['Meeting booked', s.meeting], ['Closed', s.closed]];
  const funnel = `<section class="panel funnel rise"><h2>Funnel</h2><div class="f-rows">${steps.map(([name, v], i) => `<div class="f-row"><span class="name">${name}</span>
    <div class="bar"><b class="grow-x" style="width:${s.reached ? v / s.reached * 100 : 0}%;min-width:${v ? 4 : 0}px"></b></div>
    <span class="num-cell">${v}${i && steps[i - 1][1] ? `<small>${pct(v / steps[i - 1][1])} of prev</small>` : ''}</span></div>`).join('')}</div></section>`;

  return week + tiles(hero, s) + `<div class="boards">${weeks}</div>` + funnel;
}

// ── One week's list ──
function listView(l) {
  const scope = data.profiles.filter(p => p.list === l.id), s = computeStats(scope);
  const left = s.total - s.reached, short = l.target - s.total;
  const hero = `<div class="panel tile hero rise"><span class="label">Reached out to this week</span>
    <span class="value">${s.reached} <span>/ <input class="num" type="number" min="1" max="10000" value="${l.target}" data-num="target" aria-label="Target for this week"></span></span>
    <div class="track"><b class="grow-x" style="width:${Math.min(s.reached / l.target, 1) * 100}%"></b></div>
    <span class="sub">${left} not messaged yet${short > 0 ? ` · add ${short} more to hit the target` : ''}</span></div>`;

  const tabs = { todo: ['Not sent', p => p.status === 'new'], sent: ['Sent', p => p.status !== 'new'],
    replied: ['Replied', p => p.status === 'passed' || ORDER.indexOf(p.status) >= 2], all: ['All', () => true] };
  const needle = q.toLowerCase();
  const shown = scope.filter(p => tabs[tab][1](p) && (!needle || [p.name, p.handle, p.about, p.notes, p.email, p.dm, p.draft].join(' ').toLowerCase().includes(needle)));
  const emptyMsg = !scope.length ? 'This week is empty.<br><button class="btn primary" data-act="add">+ Add creators</button>'
    : tab === 'todo' && !needle ? 'Everyone this week has been messaged.' : 'Nobody here.';
  return tiles(hero, s) + `<div class="list-head"><div class="tabs">${Object.entries(tabs).map(([k, [label, f]]) =>
      `<button class="tab" data-act="tab" data-tab="${k}" aria-pressed="${tab === k}">${label}<small>${scope.filter(f).length}</small></button>`).join('')}</div>
    <button class="btn" data-act="add">+ Add creators</button></div>
    ${shown.length ? `<div class="panel rows">${shown.map(row).join('')}</div>` : `<div class="empty">${emptyMsg}</div>`}`;
}

function row(p, i) {
  return `<article class="row" style="--i:${Math.min(i, 24)}">
    <button class="open" data-act="open" data-id="${esc(p.id)}" aria-label="Open ${esc(p.name)}"></button>
    ${avatar(p)}${ident(p)}<span class="blurb">${esc(p.dm || p.draft || p.about)}</span><div class="acts">${pill(p)}${igBtn(p)}</div></article>`;
}

// Instagram button on the right of every row: opens their profile in your browser.
// Uses the saved link, or builds one from the @handle if the link is missing.
function igBtn(p) {
  const url = safeUrl(p.url) || (p.handle ? 'https://www.instagram.com/' + encodeURIComponent(p.handle) : '');
  if (!url) return '';
  return `<a class="ig" href="${esc(url)}" target="_blank" rel="noopener" title="Open ${p.handle ? '@' + esc(p.handle) : esc(p.name)} on Instagram" aria-label="Open ${esc(p.name)} on Instagram">
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".6" fill="currentColor"/></svg></a>`;
}

// ── Creator drawer: read what was sent, fix the stage if Grok missed a reply, keep notes ──
function openProfile(id) {
  const p = profile(id); if (!p) return;
  openId = id;
  const url = safeUrl(p.url), save = f => `data-save="profile:${esc(p.id)}:${f}"`;
  const msg = p.dm ? ['Message sent', p.dm] : p.draft ? [p.approval === 'pending' ? 'Draft waiting for your review' : 'Latest draft', p.draft] : null;
  showDrawer(`<div class="d-top"><div class="d-who">${avatar(p)}${ident(p)}</div><button class="close" data-act="close" aria-label="Close">✕</button></div>
    <div class="d-actions">${pill(p)}${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open ${esc(p.platform)} ↗</a>` : ''}
      </div>
    <div class="kv"><div><span class="mono">Followers</span><b>${p.followers ? compact.format(p.followers) : '—'}</b></div>
      <div><span class="mono">Week</span><b>${esc(listName(p.list)) || '—'}</b></div>
      <div><span class="mono">Email</span><b title="${esc(p.email)}">${esc(p.email) || '—'}</b></div></div>
    ${msg ? `<div><span class="mono" style="display:block;margin-bottom:8px">${msg[0]}</span><div class="ap-sent">${esc(msg[1])}</div></div>` : ''}
    <div><label class="mono" for="about">About their business</label><textarea class="field about" id="about" ${save('about')} placeholder="What do they do? Grok uses this when it drafts.">${esc(p.about)}</textarea></div>
    <div><span class="mono" style="display:block;margin-bottom:8px">Why they're here</span>
      <div class="segs why">${Object.entries(REASON).map(([k, label]) => `<button class="seg why-${k}" data-act="why" data-reason="${k}">${label}</button>`).join('')}</div></div>
    <div><span class="mono" style="display:block;margin-bottom:8px">Stage <small>(Grok updates this. Fix it here if it missed something.)</small></span>
      <div class="segs">${Object.entries(STATUS).map(([k, label]) => `<button class="seg" data-act="set" data-status="${k}">${label}</button>`).join('')}</div></div>
    <div><label class="mono" for="notes">Notes</label><textarea class="field" id="notes" ${save('notes')} placeholder="What did they say? Next step?">${esc(p.notes)}</textarea></div>
    <div class="d-foot"><button class="btn danger" data-act="del-profile">Delete creator</button></div>`);
  syncProfile();
}
// Updates the open profile in place, never rebuilds it, so a click that lands mid-save isn't lost.
function syncProfile() {
  const p = profile(openId); if (!p) return;
  $('drawer').querySelectorAll('.seg[data-status]').forEach(b => b.setAttribute('aria-pressed', b.dataset.status === p.status));
  const r = leadReason(p);
  $('drawer').querySelectorAll('.seg[data-reason]').forEach(b => b.setAttribute('aria-pressed', b.dataset.reason === r));
  const av = $('drawer').querySelector('.d-who .avatar'); if (av) av.outerHTML = avatar(p);
}

// ── Connections: Grok's setup ──
// This Mac's address on the Wi-Fi (what Grok's computer uses), from the server.
let LAN_URL = location.origin;
if (!/\.github\.io$/.test(location.hostname)) fetch('/api/lan').then(r => r.json()).then(j => { LAN_URL = j.url; }).catch(() => {});
function connectView() {
  const base = LAN_URL;
  const code = (id, text) => `<div class="code"><pre id="${id}">${esc(text)}</pre><button class="btn" data-act="copy-code" data-code="${id}">Copy</button></div>`;
  return `<section class="panel conn rise"><div class="board-head"><h2>${BOT_GLYPH} Grok's access</h2></div>
      <p class="help">Give Grok this link. It's a plain-text page with everything it needs, readable from any computer on your Wi-Fi:</p>
      ${code('grok-link', base + '/grok')}
      <p class="help">Grok reaches this Mac at <code>${base}</code>. Signal OS only answers computers on your home network, and only with the bot key (this Mac doesn't need it). Keep this Mac awake with the server running. If your router gives the Mac a new IP, this page shows the new link. Every request must include:</p>
      ${code('auth', 'Authorization: Bearer <your bot key>')}
      <ol class="steps"><li>Copy the key to your clipboard without it ever showing on screen. Run in Terminal on this Mac:</li></ol>
      ${code('kc-bot', 'security find-generic-password -s signal-os-bot -a grok -w | pbcopy')}
      <ol class="steps" start="2"><li>Paste it into Grok's settings as a secret or environment variable (e.g. <code>SIGNAL_OS_KEY</code>), not into a chat with it.</li>
        <li>To change the key: <code>security add-generic-password -U -s signal-os-bot -a grok -w</code>, paste a new one, then restart the server.</li>
        <li>Every request from Grok's computer is logged in <code>server.log</code> in this folder, with what it got back. That's the first place to look if Grok says something saved but it isn't here.</li></ol></section>

    <section class="panel conn rise"><div class="board-head"><h2>${BOT_GLYPH} Grok outreach</h2></div>
      <p class="help">Grok drafts every DM, you approve or deny it on the Approvals page, and Grok sends the approved ones from its computer. Every request below needs the <code>Authorization: Bearer</code> bot key. A reply containing <code>"data"</code> means it saved; one with <code>"error"</code> means it didn't, and says why. Its loop:</p>
      <ol class="steps"><li><b>Read the work list.</b> Who needs a draft (including denied ones with your reason, so it can redraft), what's approved to send, today's limit, and your last 200 verdicts to learn from:</li></ol>
      ${code('o1', `GET ${base}/api/outreach
→ { "dailyGoal": 20, "sentToday": 4,
    "needsDraft": [ { "id": "…", "name": "…", "handle": "…", "url": "…", "about": "…", "deniedDraft": "…", "denyReason": "Too generic" } ],
    "toSend":     [ { "id": "…", "name": "…", "url": "…", "message": "the exact approved text" } ],
    "reviews":    [ { "name": "…", "verdict": "approved | edited | denied | skipped", "draft": "…", "final": "…", "reason": "…" } ] }`)}
      <ol class="steps" start="2"><li><b>Submit a draft</b> for your review:</li></ol>
      ${code('o2', `POST ${base}/api/outreach/draft
{ "id": "<creator id>", "message": "Hey Sam, loved your last reel on…" }`)}
      <ol class="steps" start="3"><li><b>Send each message in <code>toSend</code></b> exactly as written (you may have edited it), up to <code>dailyGoal</code> a day, then report back:</li></ol>
      ${code('o3', `POST ${base}/api/outreach/sent
{ "id": "<creator id>" }                              // sent: counts toward today and this week
{ "id": "<creator id>", "error": "DMs are closed" }    // couldn't send: shows on the card`)}
      <ol class="steps" start="4"><li><b>When someone replies</b>, move them along so the funnel stays true:</li></ol>
      ${code('o4', `POST ${base}/api/profile
{ "id": "<creator id>", "status": "replied" }   // replied | loom | meeting | closed | passed`)}
      <p class="help">Edits teach the most: <code>reviews</code> holds Grok's draft and your final text side by side. New creators still come in by dropping your sheet's .csv on any page, or with <code>POST /api/profiles/add</code>.</p></section>`;
}

const BOT_GLYPH = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/></svg>';

const OUTREACH_ACTS = {
  'ap-tab': d => { apTab = d.tab; render(true); },
  'ap-approve': d => {
    const p = profile(d.id), text = (edits[d.id] ?? p.draft).trim();
    if (!text) return toast('The message is empty.', { err: true });
    review(d.id, text !== p.draft ? { verdict: 'approve', message: text } : { verdict: 'approve' }, `Approved ${p.name.split(/\s+/)[0]}. Grok will send it.`);
  },
  'ap-deny-open': d => { $('deny-' + d.id).hidden = false; $('acts-' + d.id).hidden = true; $('deny-' + d.id).querySelector('.deny-opt').focus(); },
  'ap-deny-cancel': d => { $('deny-' + d.id).hidden = true; $('acts-' + d.id).hidden = false; },
  'ap-deny': d => { // only two reasons: the text is wrong (redraft), or the creator is wrong (skip for good)
    const lead = d.why === 'lead', name = profile(d.id).name.split(/\s+/)[0];
    review(d.id, { verdict: 'deny', reason: lead ? "Didn't like the lead" : "Didn't like the draft", skip: lead }, lead ? `Skipped ${name}. Grok won't message them.` : `Denied. Grok will redraft for ${name}.`);
  },
  'ap-undo': d => api('/api/outreach/undo', { id: d.id }),
  'copy-code': d => copy($(d.code).textContent, 'Copied'),
};
