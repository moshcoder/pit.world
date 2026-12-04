// The forge: git.<name>.pit.world and db.<name>.pit.world for every Moshpit name,
// plus a small public JSON API (/api/forge/*) the static sites read.
//
// pit.world (src/services.ts) forwards those hosts here over loopback with
// X-Pit-Name and the host's bridge secret (X-Pit-Bridge-Secret), so this service
// never holds pit.world's bridge key. Listen on loopback only.
import { createBridgeClient } from '@profullstack/bridges';
import { C0mputeError, pkce } from './c0mpute.js';
import { detect, isAllowed, LICENSES, matches } from './licenses.js';
import { dbHome, dbSlug, gitHome, layout, notFound } from './pages.js';
import { seal, unseal } from './seal.js';
import { cookie, esc, forgeHost, ForgeError, hmac, IDENT, isName, json, OWNER_KEY, parseCookies, randomToken, redirect, REPO, same } from './util.js';
import { forgeBar, rehome } from './gitgw.js';

const SESSION = 'forge_s';
const BRIDGE_STATE = 'forge_bridge';
const PIT = 'https://pit.world';
const FEATURE_AGENT = 'https://feature.agent.pit.world';
const DBML = 'https://dbml.db.pit.world/databases';

/** A sign-in's identity: the CoinPay DID when there is one, so CoinPay and c0mpute agree. */
export function identityOf(via, { sub, id, did }) {
  if (via === 'coinpay') return String(sub).startsWith('did:') ? String(sub) : `coinpay:${sub}`;
  return did && String(did).startsWith('did:') ? String(did) : `c0mpute:${id}`;
}

const html = (body, status = 200, headers = {}) => {
  const h = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self' https://pit.world https://c0mpute.com; base-uri 'none'; frame-ancestors 'none'" });
  for (const [k, v] of Object.entries(headers)) for (const one of [].concat(v)) h.append(k, one);
  return new Response(body, { status, headers: h });
};

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'content-type' };

async function form(request) {
  const text = await request.text();
  if (text.length > 20_000) throw new ForgeError('that form is too big', 413);
  return new URLSearchParams(text);
}

export function createApp({ store, registry, gateway, c0mpute, key, fetch: f = fetch, log = console }) {
  const csrfFor = (token) => hmac(key ?? 'forge', `csrf:${token}`);
  const back = (msg, kind = 'notice', to = '/') => redirect(`${to}?${kind}=${encodeURIComponent(msg)}`);

  async function viewerOf(request, svc) {
    const token = parseCookies(request.headers.get('cookie'))[SESSION];
    const s = store.session(svc.host, token);
    if (!s) return { signedIn: false };
    const o = await registry.owns(svc.name, s.identity).catch(() => ({ owner: false }));
    return { signedIn: true, token, identity: s.identity, display: s.display, via: s.via, admin: o.owner, how: o.how, csrf: csrfFor(token), c0: Boolean(s.c0_sealed), session: s };
  }

  function checkPost(request, svc, v, body) {
    const origin = request.headers.get('origin');
    if (origin && origin !== `https://${svc.host}`) throw new ForgeError('cross-site request refused', 403);
    if (!v.signedIn || !same(body.get('csrf'), v.csrf)) throw new ForgeError('your session expired; sign in again', 403);
  }

  const needAdmin = (v, name) => {
    if (!v.admin) throw new ForgeError(`only the holder of ${name} can do that`, 403);
  };

  const c0keyOf = (v) => (v.session?.c0_sealed ? unseal(key, v.session.c0_sealed, `c0:${v.session.id}`) : null);

  // ---------------------------------------------------------------- sign-in

  function bridgeFor(request, svc) {
    const secret = request.headers.get('x-pit-bridge-secret');
    if (!secret) throw new ForgeError('CoinPay sign-in is not available here (no bridge secret from pit.world)', 503);
    return createBridgeClient({ authorizeUrl: `${PIT}/bridge/authorize`, tokenUrl: `${PIT}/bridge/token`, clientId: svc.host, clientSecret: secret, redirectUri: `https://${svc.host}/auth/bridge/callback` });
  }

  async function signInCoinpay(request, svc) {
    const b = bridgeFor(request, svc);
    const { url, cookie: c, maxAge } = await b.begin({ returnTo: '/', prompt: 'login' });
    return redirect(url, { 'set-cookie': cookie(BRIDGE_STATE, c, { maxAge }) });
  }

  async function bridgeCallback(request, svc, url) {
    const b = bridgeFor(request, svc);
    const r = await b.complete(`https://${svc.host}${url.pathname}${url.search}`, parseCookies(request.headers.get('cookie'))[BRIDGE_STATE]);
    const clear = cookie(BRIDGE_STATE, '', { maxAge: 0 });
    if (!r.ok) return redirect(`/?error=${encodeURIComponent(`CoinPay sign-in did not finish (${r.error})`)}`, { 'set-cookie': clear });
    const identity = identityOf('coinpay', r.user);
    const { token, maxAge } = store.createSession({ host: svc.host, identity, display: r.user.name || identity, via: 'coinpay' });
    return redirect('/', { 'set-cookie': [clear, cookie(SESSION, token, { maxAge })] });
  }

  async function clientId(svc) {
    let id = store.oauthClient(svc.host);
    if (!id) {
      id = await c0mpute.register({ redirectUri: `https://${svc.host}/auth/c0mpute/callback`, clientName: `${svc.host} (pit-forge)` });
      store.setOauthClient(svc.host, id);
    }
    return id;
  }

  async function signInC0mpute(svc) {
    const id = await clientId(svc);
    const { verifier, challenge } = pkce();
    const state = randomToken(24);
    store.putPending({ state, host: svc.host, kind: 'c0mpute', verifierSealed: seal(key, verifier, `pkce:${state}`) });
    return redirect(c0mpute.authorizeUrl({ clientId: id, redirectUri: `https://${svc.host}/auth/c0mpute/callback`, state, challenge }));
  }

  async function c0mputeCallback(request, svc, url) {
    const p = store.takePending(url.searchParams.get('state'), svc.host);
    if (!p) return back('That c0mpute sign-in expired. Try again.', 'error');
    if (url.searchParams.get('error')) return back(`c0mpute sign-in was cancelled (${url.searchParams.get('error')})`, 'error');
    const who = await c0mpute.finish({ clientId: await clientId(svc), code: url.searchParams.get('code') ?? '', verifier: unseal(key, p.verifierSealed ?? p.verifier_sealed, `pkce:${p.state}`), redirectUri: `https://${svc.host}/auth/c0mpute/callback` });
    const identity = identityOf('c0mpute', who);
    const v = await viewerOf(request, svc);
    if (v.signedIn) {
      // Already signed in (say with CoinPay): attach the c0mpute account to this session.
      // If only the c0mpute identity holds the name, it becomes the session's identity.
      const o = v.admin ? null : await registry.owns(svc.name, identity).catch(() => null);
      const sealed = seal(key, who.key, `c0:${v.session.id}`);
      store.setSessionC0(svc.host, v.token, sealed);
      if (o?.owner) store.q('UPDATE sessions SET identity = ?, display = ? WHERE id = ?').run(identity, who.name, v.session.id);
      return back('c0mpute connected.');
    }
    const { token, maxAge } = store.createSession({ host: svc.host, identity, display: who.name, via: 'c0mpute' });
    const s = store.session(svc.host, token);
    store.setSessionC0(svc.host, token, seal(key, who.key, `c0:${s.id}`));
    return redirect('/', { 'set-cookie': cookie(SESSION, token, { maxAge }) });
  }

  async function signOut(request, svc, v) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    const k = c0keyOf(v);
    if (k) await c0mpute.revoke(k);
    store.endSession(svc.host, v.token);
    return redirect('/', { 'set-cookie': cookie(SESSION, '', { maxAge: 0 }) });
  }

  async function claim(request, svc, v) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    registry.forget(svc.name);
    const o = await registry.owns(svc.name, v.identity);
    if (!o.owner) return back(`The registry does not show ${v.identity} as the holder of ${svc.name} yet. Publish the TXT record, wait a minute, and claim again.`, 'error');
    const c = store.recordClaim(svc.name, v.identity);
    log.info?.(`claim ${svc.name} by ${v.identity} (${o.how})`);
    return back(c.identity === v.identity ? `You are the admin of ${svc.name}.` : `You hold ${svc.name}, so you can manage it (first claimed by another of its holder's identities).`);
  }

  // ---------------------------------------------------------------- git

  async function addRepo(request, svc, v) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    needAdmin(v, svc.name);
    const owner = String(body.get('owner') ?? '').trim().toLowerCase();
    const repo = String(body.get('repo') ?? '').trim().toLowerCase();
    const license = String(body.get('license') ?? '').trim();
    if (!OWNER_KEY.test(owner)) throw new ForgeError('the owner key is the 64-hex output of `c0mpute git key`');
    if (!REPO.test(repo)) throw new ForgeError('repo names are 1-59 of a-z, 0-9 and -');
    if (!isAllowed(license)) throw new ForgeError('pick an OSI open-source license or a public-domain dedication');
    const info = await gateway.info(owner, repo);
    if (!info) throw new ForgeError(`the network does not know c0mpute://${owner}/${repo} yet; push it first`);
    if (!info.public) throw new ForgeError('that repo is private (end-to-end encrypted); the free tier lists public repos only');
    const ref = info.head?.replace(/^refs\/heads\//, '') || Object.keys(info.refs)[0]?.replace(/^refs\/heads\//, '') || 'main';
    const lic = await gateway.license(owner, repo, ref);
    if (!lic) throw new ForgeError(`no LICENSE file at ${ref}: add one (${license}) and push`);
    if (!matches(license, lic.text)) {
      const seen = detect(lic.text);
      throw new ForgeError(`${lic.file} does not read as ${license}${seen ? ` (it reads as ${seen})` : ''}; declare the license the file has`);
    }
    store.addRepo({ name: svc.name, repo, owner_key: owner, license, description: String(body.get('description') ?? '').slice(0, 200), head: ref, added_by: v.identity });
    return back(`Added ${repo} (${license}).`);
  }

  async function removeRepo(request, svc, v, repo) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    needAdmin(v, svc.name);
    store.removeRepo(svc.name, repo);
    return back(`Removed ${repo} from this list (the repo itself stays on the network).`);
  }

  async function publishFeature(request, svc, v) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    needAdmin(v, svc.name);
    const slug = String(body.get('slug') ?? '').trim().replace(/^.*\/f\//, '').replace(/[?#].*$/, '');
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(slug)) throw new ForgeError('paste a feature.agent share link (…/f/<slug>)');
    const res = await f(`${FEATURE_AGENT}/api/v1/shared/${slug}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new ForgeError('feature.agent does not know that shared feature (is it still shared?)');
    const feat = await res.json();
    const site = `https://${svc.name}.pit.world`;
    if (feat.origin && feat.origin !== site) throw new ForgeError(`that feature was built for ${feat.origin}, not ${site}`);
    store.addFeature({ name: svc.name, slug, title: String(feat.name || '').slice(0, 120), summary: String(feat.summary || '').slice(0, 400), added_by: v.identity });
    return back(`Published ${feat.name || slug}.`);
  }

  async function unpublishFeature(request, svc, v, slug) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    needAdmin(v, svc.name);
    store.removeFeature(svc.name, slug);
    return back('Unpublished.');
  }

  async function repoPage(svc, repo, rest, v) {
    const r = store.repo(svc.name, repo);
    if (!r) return html(layout({ title: 'Not found', name: svc.name, service: 'git', viewer: v, body: notFound(`${svc.name} lists no repo called ${repo}.`) }), 404);
    const res = await gateway.page(r.owner_key, r.repo, rest);
    if (res.status >= 300 && res.status < 400) return redirect(String(res.headers.get('location') ?? '/').replace(`/git/${r.owner_key}/${r.repo}`, `/${r.repo}`));
    const type = res.headers.get('content-type') ?? 'text/plain';
    const headers = { 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
    if (!type.startsWith('text/html')) {
      // Raw files: never as HTML, always sandboxed (the gateway's rule, kept).
      return new Response(res.body, { status: res.status, headers: { ...headers, 'content-type': type.startsWith('image/') ? type : 'text/plain; charset=utf-8', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" } });
    }
    const page = rehome(await res.text(), { owner: r.owner_key, repo: r.repo, bar: forgeBar({ name: svc.name, repo: r.repo, license: r.license }) });
    return new Response(page, { status: res.status, headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
  }

  // ---------------------------------------------------------------- db

  async function useDb(request, svc, v, create) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    needAdmin(v, svc.name);
    const k = c0keyOf(v);
    if (!k) throw new ForgeError('connect your c0mpute account first (Sign in with c0mpute)', 401);
    const dbName = String(body.get('db') ?? '').trim().toLowerCase();
    if (!/^[a-z0-9-]{1,40}$/.test(dbName)) throw new ForgeError('database names are 1-40 of a-z, 0-9 and -');
    const api = c0mpute.databases(k);
    let d;
    if (create) {
      d = await api.create({ name: dbName });
      store.setDb({ name: svc.name, db_name: dbName, c0_account: v.identity, status: d?.status || 'queued' });
      return back(`Asked c0mpute for ${dbName}; it is ${d?.status || 'queued'}. This page shows it when it is up.`);
    }
    d = await api.get(dbName);
    let url = null;
    let ro = null;
    if (d?.status === 'running' || d?.url) {
      const cred = await api.credentials(dbName).catch(() => null);
      url = cred?.url ?? null;
      ro = cred?.ro_token ?? null;
    }
    store.setDb({ name: svc.name, db_name: dbName, c0_account: v.identity, status: d?.status || null, url, ro_sealed: ro ? seal(key, ro, `ro:${svc.name}:${dbName}`) : null });
    return back(ro ? `${svc.name} now uses ${dbName}.` : `${svc.name} will use ${dbName} (${d?.status || 'not running yet'}); come back when it runs to publish data.`);
  }

  async function refreshDb(svc, v) {
    // When the admin looks, finish a database that was still being made.
    const d = store.dbFor(svc.name);
    const k = c0keyOf(v);
    if (!d || d.ro_sealed || !k) return d;
    try {
      const api = c0mpute.databases(k);
      const cur = await api.get(d.db_name);
      if (cur?.status === 'running') {
        const cred = await api.credentials(d.db_name);
        return store.setDb({ ...d, status: 'running', url: cred.url, ro_sealed: cred.ro_token ? seal(key, cred.ro_token, `ro:${svc.name}:${d.db_name}`) : null });
      }
      return store.setDb({ ...d, status: cur?.status || d.status });
    } catch {
      return d;
    }
  }

  const credOf = (name) => {
    const d = store.dbFor(name);
    const ro = d?.ro_sealed ? unseal(key, d.ro_sealed, `ro:${name}:${d.db_name}`) : null;
    return d && ro && d.url ? { url: d.url, ro_token: ro } : null;
  };

  const rowsCache = new Map();
  async function readView(name, view) {
    const k = `${name}:${view}`;
    const hit = rowsCache.get(k);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    const cred = credOf(name);
    let value;
    if (!cred) value = { error: 'the database is not running yet' };
    else {
      const q = view.split('.').map((p) => `"${p}"`).join('.');
      // threatcrush-disable-next-line sql-template-interpolation  identifier only: IDENT-validated ([a-z_][a-z0-9_]*, optional schema) and double-quoted; runs as the read-only role
      value = await c0mpute.readSql(cred, `SELECT * FROM ${q} LIMIT 200`, { maxRows: 200 }).catch((e) => ({ error: e.message }));
    }
    rowsCache.set(k, { at: Date.now(), value });
    return value;
  }

  async function addView(request, svc, v) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    needAdmin(v, svc.name);
    const view = String(body.get('view') ?? '').trim().toLowerCase();
    if (!IDENT.test(view)) throw new ForgeError('a view or table name, like public.my_view');
    if (!credOf(svc.name)) throw new ForgeError('set up the database first');
    rowsCache.delete(`${svc.name}:${view}`);
    const t = await readView(svc.name, view);
    if (t.error) throw new ForgeError(`the read-only role cannot read ${view}: ${t.error}`);
    store.addView(svc.name, view, String(body.get('title') ?? '').slice(0, 120));
    return back(`Published ${view}.`);
  }

  async function removeView(request, svc, v, view) {
    const body = await form(request);
    checkPost(request, svc, v, body);
    needAdmin(v, svc.name);
    store.removeView(svc.name, view);
    return back('Unpublished.');
  }

  async function viewData(svc, view, fmt) {
    if (!store.views(svc.name).some((x) => x.view === view)) return json({ error: 'not published' }, 404, cors);
    const t = await readView(svc.name, view);
    if (t.error) return json({ error: t.error }, 503, cors);
    if (fmt === 'json') return json({ name: svc.name, view, rows: t.rows ?? [], truncated: Boolean(t.truncated) }, 200, { ...cors, 'cache-control': 'public, max-age=60' });
    const rows = t.rows ?? [];
    const cols = rows.length ? Object.keys(rows[0]) : [];
    const cell = (x) => {
      const s = x === null || x === undefined ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return new Response([cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n', { headers: { ...cors, 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'public, max-age=60' } });
  }

  // ---------------------------------------------------------------- API

  async function siteApi(name) {
    if (!isName(name)) return json({ error: 'not a Moshpit name' }, 400, cors);
    const n = await registry.lookup(name).catch(() => null);
    if (!n) return json({ error: `${name} is not on Moshpit` }, 404, cors);
    const d = store.dbFor(name);
    return json(
      {
        name,
        git: { url: `https://git.${name}.pit.world/`, repos: store.repos(name).map((r) => ({ repo: r.repo, license: r.license, description: r.description, url: `https://git.${name}.pit.world/${r.repo}`, clone: `https://git.${name}.pit.world/${r.repo}.git`, c0mpute: gateway.c0url(r.owner_key, r.repo) })) },
        db: { url: `https://db.${name}.pit.world/`, database: d ? { name: d.db_name, status: d.status } : null, views: store.views(name).map((x) => ({ view: x.view, title: x.title, json: `https://db.${name}.pit.world/views/${x.view}.json` })) },
        features: store.features(name).map((x) => ({ slug: x.slug, title: x.title, summary: x.summary, url: `${FEATURE_AGENT}/f/${x.slug}` })),
        admin: { claimed: Boolean(store.claim(name)) },
      },
      200,
      { ...cors, 'cache-control': 'public, max-age=30' },
    );
  }

  // ---------------------------------------------------------------- router

  async function route(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (path === '/.forge/health') return json({ ok: true });
    const api = path.match(/^\/api\/forge\/sites\/([a-z0-9.-]+)$/);
    if (api && request.method === 'GET') return siteApi(api[1]);
    if (path === '/api/forge' || path === '/api/forge/') return json({ name: 'pit-forge', sites: '/api/forge/sites/<name>', docs: 'https://github.com/moshcoder/pit.world/tree/main/services/forge' }, 200, cors);

    const svc = forgeHost(request.headers.get('host'));
    if (!svc) return json({ error: 'pit-forge serves git.<name>.pit.world and db.<name>.pit.world' }, 404);
    const xname = request.headers.get('x-pit-name');
    if (xname && xname !== svc.name) return json({ error: 'name mismatch' }, 400);

    const post = request.method === 'POST';
    // Sign-in routes need no viewer.
    if (path === '/auth/coinpay') return signInCoinpay(request, svc);
    if (path === '/auth/bridge/callback') return bridgeCallback(request, svc, url);
    if (path === '/auth/c0mpute') return signInC0mpute(svc);
    if (path === '/auth/c0mpute/callback') return c0mputeCallback(request, svc, url);

    const v = await viewerOf(request, svc);
    if (post && path === '/auth/signout') return signOut(request, svc, v);
    if (post && path === '/admin/claim') return claim(request, svc, v);
    const flash = url.searchParams.get('notice') ?? '';
    const error = url.searchParams.get('error') ?? '';
    const page = (title, body, status = 200) => html(layout({ title, name: svc.name, service: svc.service, viewer: v, body, flash, error }), status);

    if (!(await registry.lookup(svc.name).catch(() => null))) return page(`${svc.name} is not on Moshpit`, notFound(`There is no Moshpit name ${svc.name}.`), 404);

    if (svc.service === 'git') {
      if (post && path === '/admin/repos') return addRepo(request, svc, v);
      if (post && path === '/admin/features') return publishFeature(request, svc, v);
      let m = path.match(/^\/admin\/repos\/([a-z0-9-]{1,59})\/delete$/);
      if (post && m) return removeRepo(request, svc, v, m[1]);
      m = path.match(/^\/admin\/features\/([A-Za-z0-9_-]{4,40})\/delete$/);
      if (post && m) return unpublishFeature(request, svc, v, m[1]);
      if (path === '/') return page(`git.${svc.name}`, gitHome({ name: svc.name, viewer: v, repos: store.repos(svc.name), gateway, features: store.features(svc.name), claim: store.claim(svc.name) }));
      m = path.match(/^\/([a-z0-9-]{1,59})\.git(\/.*)?$/);
      if (m) {
        // Plain git over dumb HTTP: hand the client to the gateway (git follows the first redirect).
        const r = store.repo(svc.name, m[1]);
        if (!r) return new Response('not found\n', { status: 404 });
        return new Response(null, { status: 302, headers: { location: `${gateway.cloneUrl(r.owner_key, r.repo)}${m[2] ?? ''}${url.search}` } });
      }
      m = path.match(/^\/([a-z0-9-]{1,59})(\/(?:tree|blob|raw|commits|commit)\/.*)?$/);
      if (m && request.method === 'GET') return repoPage(svc, m[1], m[2] ?? '', v);
      return page('Not found', notFound('No such page.'), 404);
    }

    // db
    if (post && path === '/admin/db/create') return useDb(request, svc, v, true);
    if (post && path === '/admin/db/use') return useDb(request, svc, v, false);
    if (post && path === '/admin/views') return addView(request, svc, v);
    let m = path.match(/^\/admin\/views\/([a-z0-9_.]{1,127})\/delete$/);
    if (post && m) return removeView(request, svc, v, m[1]);
    m = path.match(/^\/views\/([a-z0-9_.]{1,127})\.(json|csv)$/);
    if (m) return viewData(svc, m[1], m[2]);
    if (path === '/') {
      const d = v.admin ? await refreshDb(svc, v) : store.dbFor(svc.name);
      const views = store.views(svc.name);
      const tables = new Map();
      for (const x of views) tables.set(x.view, await readView(svc.name, x.view));
      let mine = null;
      const k = v.admin ? c0keyOf(v) : null;
      if (k) mine = await c0mpute.databases(k).list().then((list) => ({ list }), (e) => ({ error: e.message }));
      return page(`db.${svc.name}`, dbHome({ name: svc.name, viewer: v, db: d, views, tables, mine, dbmlUrl: DBML }));
    }
    return page('Not found', notFound('No such page.'), 404);
  }

  return async function handle(request) {
    try {
      return await route(request);
    } catch (e) {
      const status = e instanceof ForgeError || e instanceof C0mputeError ? e.status : 500;
      if (status >= 500) log.error?.('pit-forge error', String(e?.stack || e).slice(0, 500));
      const msg = status >= 500 && !(e instanceof C0mputeError) ? 'Something broke on our side; try again.' : e.message;
      if (request.method === 'POST' && forgeHost(request.headers.get('host'))) return back(msg, 'error');
      return json({ error: msg }, status);
    }
  };
}

export { dbSlug, esc, LICENSES };
