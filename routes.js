// The rules for every change to Outreach OS data, shared by the Mac server (server.js) and the
// iPhone / web app (index.html on GitHub Pages), so both follow exactly the same rules.
// makeRoutes(deps) -> { '/api/...'(body, data) -> [httpCode, info] }. Routes mutate `data`; the caller saves it on 200.
(function (root) {
const STATUSES = ['new', 'contacted', 'replied', 'loom', 'meeting', 'closed', 'passed'];

function makeRoutes({ today, uuid, parseLink, parseFollowers, backup = () => {} }) {
  const str = (v, max) => typeof v === 'string' && v.length <= max;
  const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const bad = msg => [400, { error: msg }];
  const key = p => (p.platform + '/' + p.handle).toLowerCase();

  // POST routes: (body, data) -> [httpCode, info]. They mutate `data`; on 200 it's saved and sent back whole.
  // ponytail: the full dataset rides along on every response. Fine for thousands of profiles; send diffs if it ever drags.
  const ROUTES = {
    '/api/profile'(b, data) {
      const p = data.profiles.find(x => x.id === b.id);
      if (!p) return [404, { error: 'unknown profile' }];
      if (b.status !== undefined) {
        if (!STATUSES.includes(b.status)) return bad('bad status');
        if (b.status === 'new') { p.contactedAt = ''; p.templateId = ''; }
        else if (!p.contactedAt) p.contactedAt = today();
        p.status = b.status;
      }
      if (b.contactedAt !== undefined) {
        if (!str(b.contactedAt, 10) || !/^(\d{4}-\d{2}-\d{2})?$/.test(b.contactedAt)) return bad('bad date');
        p.contactedAt = b.contactedAt;
      }
      if (b.templateId !== undefined) {
        if (b.templateId !== '' && !data.templates.some(t => t.id === b.templateId)) return bad('unknown template');
        p.templateId = b.templateId;
      }
      if (b.reason !== undefined) {
        if (!['', 'funnel', 'product'].includes(b.reason)) return bad('bad reason');
        p.reason = b.reason;
      }
      for (const [field, max] of [['notes', 5000], ['about', 5000], ['dm', 5000], ['name', 120]]) {
        if (b[field] === undefined) continue;
        if (!str(b[field], max)) return bad('bad ' + field);
        p[field] = b[field];
      }
      return [200];
    },
    '/api/profiles/add'({ list, rows }, data) {
      if (!data.lists.some(l => l.id === list)) return bad('unknown list');
      if (!Array.isArray(rows) || rows.length > 1000) return bad('bad rows');
      const seen = new Set(data.profiles.map(key));
      let added = 0, skipped = 0;
      for (const r of rows) {
        const link = parseLink(r && r.url);
        const name = String((r && r.name) || link.handle).slice(0, 120).trim();
        if (!name) { skipped++; continue; }
        const p = {
          id: uuid().slice(0, 8), list, name, ...link,
          followers: typeof r.followers === 'number' ? Math.max(0, Math.round(r.followers)) : parseFollowers(r.followers),
          selling: String(r.selling || '').slice(0, 20), email: String(r.email || '').slice(0, 200),
          about: String(r.about || '').slice(0, 5000), status: 'new', contactedAt: '', templateId: '', notes: '',
          reason: ['funnel', 'product'].includes(r.reason) ? r.reason : '',
        };
        if (p.handle && seen.has(key(p))) { skipped++; continue; } // already in a list somewhere — don't DM the same person twice
        seen.add(key(p)); data.profiles.push(p); added++;
      }
      return [200, { added, skipped }];
    },
    '/api/profile/delete'({ id }, data) {
      data.profiles = data.profiles.filter(p => p.id !== id);
      return [200];
    },
    '/api/list'({ id, name, target }, data) { // no id = create
      let l = data.lists.find(x => x.id === id);
      if (id !== undefined && !l) return [404, { error: 'unknown list' }];
      if (name !== undefined && (!str(name, 40) || !name.trim())) return bad('bad name');
      if (target !== undefined && !int(target, 1, 10000)) return bad('bad target');
      if (!l) {
        l = { id: Math.max(0, ...data.lists.map(x => x.id)) + 1, name: '', target: 100 };
        l.name = 'Week ' + l.id;
        data.lists.push(l);
      }
      if (name !== undefined) l.name = name.trim();
      if (target !== undefined) l.target = target;
      return [200, { id: l.id }];
    },
    '/api/list/delete'({ id }, data) {
      if (!data.lists.some(l => l.id === id)) return [404, { error: 'unknown list' }];
      backup(`before-delete-${Date.now()}.json`); // deleting a list takes its creators with it — keep a way back
      data.lists = data.lists.filter(l => l.id !== id);
      data.profiles = data.profiles.filter(p => p.list !== id);
      return [200];
    },
    '/api/template'({ id, name, strategy, body }, data) { // no id = create
      let t = data.templates.find(x => x.id === id);
      if (id !== undefined && !t) return [404, { error: 'unknown template' }];
      if (!t) { t = { id: uuid().slice(0, 8), name: 'New template', strategy: '', body: '' }; data.templates.push(t); }
      for (const [field, v, max] of [['name', name, 80], ['strategy', strategy, 80], ['body', body, 5000]]) {
        if (v === undefined) continue;
        if (!str(v, max)) return bad('bad ' + field);
        t[field] = field === 'body' ? v : v.trim();
      }
      if (!t.name) t.name = 'Untitled';
      return [200, { id: t.id }];
    },
    '/api/template/delete'({ id }, data) {
      data.templates = data.templates.filter(t => t.id !== id);
      data.profiles.forEach(p => { if (p.templateId === id) p.templateId = ''; });
      if (data.settings.activeTemplate === id) data.settings.activeTemplate = '';
      return [200];
    },
    // Tag every already-sent profile in a list that has no template yet — for messages sent before templates existed.
    '/api/tag-untagged'({ list, templateId }, data) {
      if (!data.templates.some(t => t.id === templateId)) return bad('unknown template');
      let tagged = 0;
      data.profiles.forEach(p => { if (p.list === list && p.status !== 'new' && !p.templateId) { p.templateId = templateId; tagged++; } });
      return [200, { tagged }];
    },
    '/api/settings'({ dailyGoal, activeTemplate }, data) {
      if (dailyGoal !== undefined) { if (!int(dailyGoal, 1, 500)) return bad('bad goal'); data.settings.dailyGoal = dailyGoal; }
      if (activeTemplate !== undefined) {
        if (activeTemplate !== '' && !data.templates.some(t => t.id === activeTemplate)) return bad('unknown template');
        data.settings.activeTemplate = activeTemplate;
      }
      return [200];
    },

    // ── Outreach approvals: Grok drafts → you approve (maybe edited) or deny → Grok sends → reports back. ──
    // profile.approval: '' (needs a draft) | pending | approved | denied | skip (never message). Every verdict lands in data.reviews for Grok to learn from.
    '/api/outreach/draft'({ id, message }, data) { // Grok
      const p = data.profiles.find(x => x.id === id);
      if (!p) return [404, { error: 'unknown profile' }];
      if (!str(message, 5000) || !message.trim()) return bad('message required');
      if (p.status !== 'new') return bad('already messaged');
      if (p.approval === 'skip') return bad('marked do-not-message');
      Object.assign(p, { draft: message.trim(), approval: 'pending', draftAt: new Date().toISOString(), sendError: '' });
      return [200];
    },
    '/api/outreach/review'({ id, verdict, message, reason, skip }, data) { // you
      const p = data.profiles.find(x => x.id === id);
      if (!p || p.approval !== 'pending') return [404, { error: 'nothing to review' }];
      if (message !== undefined && (!str(message, 5000) || !message.trim())) return bad('message is empty');
      if (reason !== undefined && !str(reason, 500)) return bad('bad reason');
      const log = e => { data.reviews.unshift({ at: new Date().toISOString(), profileId: p.id, name: p.name, handle: p.handle, draft: p.draft, ...e });
        data.reviews.length = Math.min(data.reviews.length, 1000); }; // ponytail: newest 1000 kept. Archive older ones if Grok needs a longer memory.
      if (verdict === 'approve') {
        const final = (message ?? p.draft).trim();
        log({ verdict: final === p.draft ? 'approved' : 'edited', final });
        Object.assign(p, { draft: final, approval: 'approved', denyReason: '' });
      } else if (verdict === 'deny') {
        log({ verdict: skip ? 'skipped' : 'denied', reason: (reason || '').trim() });
        Object.assign(p, { approval: skip ? 'skip' : 'denied', denyReason: (reason || '').trim() });
      } else return bad('verdict must be approve or deny');
      return [200];
    },
    '/api/outreach/undo'({ id }, data) { // the Undo button after a review
      const p = data.profiles.find(x => x.id === id), i = data.reviews.findIndex(r => r.profileId === id);
      if (!p || !['approved', 'denied', 'skip'].includes(p.approval) || i < 0) return bad('nothing to undo');
      p.draft = data.reviews[i].draft; p.approval = 'pending';
      data.reviews.splice(i, 1);
      return [200];
    },
    '/api/outreach/sent'({ id, error }, data) { // Grok, after it sends (or fails to send) an approved message
      const p = data.profiles.find(x => x.id === id);
      if (!p || p.approval !== 'approved') return [404, { error: 'not an approved message' }];
      if (error !== undefined) { if (!str(error, 500)) return bad('bad error'); p.sendError = error; return [200]; }
      Object.assign(p, { dm: p.draft, status: 'contacted', contactedAt: today(), approval: '', draft: '', sendError: '' });
      return [200];
    },
  };
  return ROUTES;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { makeRoutes, STATUSES };
else root.OOSRoutes = { makeRoutes, STATUSES };
})(typeof globalThis !== "undefined" ? globalThis : this);
