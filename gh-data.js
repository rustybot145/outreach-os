// Reads and saves Outreach OS data (data.json) in Ben's private GitHub repo, rustybot145/outreach-os-data.
// Shared by the iPhone / web app (browser) and the Mac server (Node 18+, which has fetch built in).
// Every save is one commit, so the repo's history is a backup of every change.
// Two devices saving at once: GitHub refuses the second save (the file changed under it), so we re-read
// and run the change again on the fresh data. Nothing gets overwritten.
(function (root) {
function makeGitHubStore({ owner, repo, path = 'data.json', branch = 'main', token, fetch = root.fetch.bind(root) }) {
  const API = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
  const headers = extra => ({ Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...extra });
  let sha = null, etag = null, data = null;

  // base64 <-> text, safe for emoji and accents (plain btoa/atob only handle Latin-1)
  const enc = s => { const b = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(out); };
  const dec = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));
  const fail = (r, what) => Object.assign(new Error(`GitHub ${what} failed (${r.status})`), { status: r.status });

  // Latest data. Uses the ETag, so "nothing changed" is a cheap 304 that doesn't count against GitHub's rate limit.
  async function pull() {
    const r = await fetch(`${API}?ref=${branch}`, { headers: headers(etag && data ? { 'If-None-Match': etag } : {}), cache: 'no-store' });
    if (r.status === 304) return { data, changed: false };
    if (!r.ok) throw fail(r, 'read');
    const j = await r.json();
    const text = j.content ? dec(j.content)   // files over 1 MB come without content: fetch the raw blob instead
      : await (await fetch(j.git_url, { headers: headers({ Accept: 'application/vnd.github.raw+json' }), cache: 'no-store' })).text();
    const changed = j.sha !== sha;
    sha = j.sha; etag = r.headers.get('etag'); data = JSON.parse(text);
    return { data, changed };
  }

  // apply(draft) -> [code, info]. On 200 the draft is saved as one commit; returns [200, info, savedData].
  async function change(apply, message) {
    for (let attempt = 0; attempt < 5; attempt++) {
      await pull();
      const draft = JSON.parse(JSON.stringify(data));
      const [code, info] = apply(draft);
      if (code !== 200) return [code, info];
      const r = await fetch(API, { method: 'PUT', headers: headers({ 'content-type': 'application/json' }),
        body: JSON.stringify({ message, branch, sha, content: enc(JSON.stringify(draft, null, 2)) }) });
      if (r.status === 409 || r.status === 422) { etag = null; continue; }   // someone saved first: re-read, redo
      if (!r.ok) throw fail(r, 'save');
      const j = await r.json();
      sha = j.content.sha; etag = null; data = draft;
      return [200, info, draft];
    }
    throw new Error('GitHub save failed: too many saves at once, try again');
  }

  return { pull, change, get data() { return data; }, get sha() { return sha; } };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { makeGitHubStore };
else root.OOSGitHub = { makeGitHubStore };
})(typeof globalThis !== "undefined" ? globalThis : this);
