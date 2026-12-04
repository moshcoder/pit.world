// c0mpute git, read through a public gateway. A repo is a hosting site signed by its
// owner key; the gateway serves its files (git's dumb HTTP) and a no-script web view.
// docs: https://github.com/profullstack/c0mpute/blob/master/docs/git-hosting.md
import { LICENSE_FILES } from './licenses.js';
import { esc } from './util.js';

export function createGateway({ base = 'https://gateway.c0mpute.com', fetch: f = fetch } = {}) {
  const get = (path, timeoutMs = 15_000) => f(`${base}${path}`, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
  const p = (owner, repo) => `/git/${owner}/${repo}`;

  /** {public, head, refs, size, seq, copies} or null when the gateway does not know the repo. */
  async function info(owner, repo) {
    const res = await get(`/git/v1/repos/${owner}/${repo}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`the gateway answered ${res.status}`);
    const body = await res.json();
    let manifest = {};
    try { manifest = typeof body.manifest === 'string' ? JSON.parse(body.manifest) : body.manifest ?? {}; } catch {}
    const files = manifest.files ?? {};
    const isPublic = Boolean(files['info/refs']) && !files['c0mpute-git.sealed'];
    let refs = {};
    let head = null;
    if (isPublic) {
      const m = await get(`${p(owner, repo)}.git/c0mpute-git.json`);
      if (m.ok) {
        const doc = await m.json().catch(() => ({}));
        refs = doc.refs ?? {};
        head = doc.head ?? null;
      }
    }
    return { public: isPublic, head, refs, size: body.record?.size ?? null, seq: body.record?.seq ?? null, copies: Array.isArray(body.holders) ? body.holders.length : null };
  }

  /** A file at a ref as text, or null. */
  async function raw(owner, repo, ref, path) {
    const res = await get(`${p(owner, repo)}/raw/${encodeURIComponent(ref)}/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (!res.ok) return null;
    return (await res.text()).slice(0, 200_000);
  }

  /** The first license file at the ref: {file, text} or null. */
  async function license(owner, repo, ref) {
    for (const file of LICENSE_FILES) {
      const text = await raw(owner, repo, ref, file);
      if (text) return { file, text };
    }
    return null;
  }

  /** One page of the gateway's web view, as the gateway sent it. */
  const page = (owner, repo, rest = '') => get(`${p(owner, repo)}${rest}`, 20_000);

  return { base, info, raw, license, page, cloneUrl: (owner, repo) => `${base}${p(owner, repo)}.git`, c0url: (owner, repo) => `c0mpute://${owner}/${repo}` };
}

/**
 * The gateway's web view, re-homed under git.<name>: its links to
 * /git/<owner>/<repo>/... become /<repo>/..., and our bar goes on top.
 * The gateway's pages run no script; neither does this.
 */
export function rehome(html, { owner, repo, bar }) {
  const from = `/git/${owner}/${repo}`;
  let out = String(html).split(`href="${from}`).join(`href="/${repo}`);
  out = out.replace(/<body([^>]*)>/i, (m) => `${m}${bar}`);
  return out;
}

export const forgeBar = ({ name, repo, license }) =>
  `<div style="margin:0 0 12px;padding:8px 12px;border:1px solid var(--line,#30363d);border-radius:6px;display:flex;gap:12px;flex-wrap:wrap;align-items:center">` +
  `<a href="/"><b>git.${esc(name)}</b></a><span>·</span><a href="https://${esc(name)}.pit.world/">${esc(name)}</a>` +
  (license ? `<span>·</span><span title="This repo is listed under an open-source or public-domain license">${esc(license)}</span>` : '') +
  `<span style="margin-left:auto;color:var(--dim,#9198a1)">free for open source on <a href="https://c0mpute.com">c0mpute</a> git</span></div>`;
