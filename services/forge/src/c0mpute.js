// c0mpute.com for the forge: Sign in with c0mpute (OAuth 2.1 public client + PKCE,
// scope `db`), then the person's databases API and a database's SQL door.
// The same calls dbml.db makes (profullstack/dbml.db src/c0mpute.js), so a database
// made here is the one dbml.db manages.
import { createHash, randomBytes } from 'node:crypto';

export const C0_KEY = /^c0k_[A-Za-z0-9_-]{16,}$/;

export class C0mputeError extends Error {
  constructor(message, status = 502, code = 'c0mpute') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const pkce = () => {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

const said = (data, fallback) =>
  (typeof data?.error === 'object' && data.error?.message) || data?.error_description || (typeof data?.error === 'string' ? data.error : '') || fallback;

export function createC0mpute({ origin = 'https://c0mpute.com', fetch: f = fetch } = {}) {
  async function call(path, init = {}, { timeoutMs = 20_000, base = origin } = {}) {
    let res;
    try {
      res = await f(`${base}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw new C0mputeError(`c0mpute did not answer: ${e?.message || e}`, 503, 'unavailable');
    }
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text.slice(0, 300) }; }
    return { status: res.status, data };
  }

  /** Register a public client for one redirect URI (open dynamic registration). */
  async function register({ redirectUri, clientName }) {
    const r = await call('/api/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: clientName, redirect_uris: [redirectUri], token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'], scope: 'db' }),
    });
    if (r.status >= 300 || !r.data?.client_id) throw new C0mputeError(said(r.data, `c0mpute refused to register this site (${r.status})`), 502);
    return r.data.client_id;
  }

  function authorizeUrl({ clientId, redirectUri, state, challenge }) {
    const u = new URL(`${origin}/oauth/authorize`);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: 'db', state, code_challenge: challenge, code_challenge_method: 'S256' })) u.searchParams.set(k, v);
    return u.toString();
  }

  /** code -> {key, id, did, name}. The key is the person's, scoped to their databases. */
  async function finish({ clientId, code, verifier, redirectUri }) {
    const t = await call('/api/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: redirectUri, code_verifier: verifier }).toString(),
    });
    const key = t.data?.access_token;
    if (t.status !== 200 || typeof key !== 'string' || !C0_KEY.test(key)) throw new C0mputeError(said(t.data, `c0mpute refused the sign-in (${t.status})`), 400);
    const me = await call('/api/v1/me', { headers: { authorization: `Bearer ${key}` } });
    if (me.status !== 200 || !me.data?.id) throw new C0mputeError(said(me.data, 'c0mpute did not say who you are'), 502);
    return { key, id: String(me.data.id), did: me.data.did ? String(me.data.did) : null, name: String(me.data.name || me.data.did || 'c0mpute user').replace(/[\u0000-\u001f]/g, '').slice(0, 60) };
  }

  const revoke = (key) =>
    call('/api/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: key }).toString() }, { timeoutMs: 8000 }).catch(() => null);

  function databases(key) {
    if (!key) throw new C0mputeError('connect your c0mpute account first (Sign in with c0mpute)', 401, 'no_c0mpute');
    const h = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
    const ok = (r, what) => {
      if (r.status >= 200 && r.status < 300) return r.data;
      if (r.status === 401) throw new C0mputeError('c0mpute no longer accepts this connection; sign in with c0mpute again', 401, 'no_c0mpute');
      throw new C0mputeError(said(r.data, `${what}: c0mpute answered ${r.status}`), r.status >= 500 ? 502 : r.status, r.data?.error?.code || 'c0mpute');
    };
    const enc = encodeURIComponent;
    return {
      list: async () => ok(await call('/api/v1/databases', { headers: h }), 'list').databases || [],
      create: async (body) => ok(await call('/api/v1/databases', { method: 'POST', headers: h, body: JSON.stringify(body) }), 'create').database,
      get: async (name) => ok(await call(`/api/v1/databases/${enc(name)}`, { headers: h }), 'status').database,
      credentials: async (name) => ok(await call(`/api/v1/databases/${enc(name)}/credentials`, { headers: h }), 'credentials').credentials,
    };
  }

  /** One read-only query through a database's SQL door with its reader token. */
  async function readSql(cred, query, { maxRows = 200 } = {}) {
    const base = String(cred.url || '').replace(/\/+$/, '');
    const r = await call('/v1/sql', { method: 'POST', headers: { authorization: `Bearer ${cred.ro_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ query, readOnly: true, maxRows }) }, { base, timeoutMs: 16_000 });
    if (r.status === 200) return r.data;
    throw new C0mputeError(typeof r.data?.error === 'string' ? r.data.error : said(r.data, `the database answered ${r.status}`), r.status >= 500 ? 502 : 400, 'sql');
  }

  return { origin, register, authorizeUrl, finish, revoke, databases, readSql };
}
