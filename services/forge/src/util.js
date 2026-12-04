// Small helpers shared by every module. No dependencies.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const hmac = (key, s) => createHmac('sha256', key).update(s).digest('base64url');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

export function same(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) {
      try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { out[k] = ''; }
    }
  }
  return out;
}

export function cookie(name, value, { maxAge, path = '/' } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; Secure; SameSite=Lax${maxAge != null ? `; Max-Age=${maxAge}` : ''}`;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A Moshpit name as it appears in a pit.world host: two or more DNS labels. */
export function isName(name) {
  const n = String(name ?? '');
  return n.length <= 200 && n.includes('.') && n.split('.').every((l) => LABEL.test(l));
}

/** git.<name>.pit.world / db.<name>.pit.world -> {service, name, host}. */
export function forgeHost(host) {
  const h = String(host ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  const m = h.match(/^(git|db)\.(.+)\.pit\.world$/);
  if (!m || !isName(m[2])) return null;
  return { service: m[1], name: m[2], host: h };
}

/** Repo names c0mpute git accepts: 1-59 of a-z, 0-9 and '-'. */
export const REPO = /^[a-z0-9-]{1,59}$/;
export const OWNER_KEY = /^[0-9a-f]{64}$/;
/** What the public may read from a site's database: a view or table, optionally schema-qualified. */
export const IDENT = /^[a-z_][a-z0-9_]{0,62}(?:\.[a-z_][a-z0-9_]{0,62})?$/;

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

export const redirect = (location, headers = {}) => {
  const h = new Headers({ location, 'cache-control': 'no-store' });
  for (const [k, v] of Object.entries(headers)) for (const one of [].concat(v)) h.append(k, one);
  return new Response(null, { status: 303, headers: h });
};

export class ForgeError extends Error {
  constructor(message, status = 400, code = 'bad_request') {
    super(message);
    this.status = status;
    this.code = code;
  }
}
