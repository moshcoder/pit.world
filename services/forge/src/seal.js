// Secrets at rest: AES-256-GCM with FORGE_KEY, bound to what they belong to (AAD),
// so a sealed token copied to another row does not open. Nothing sealed is ever logged.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function keyFrom(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  for (const enc of ['hex', 'base64url', 'base64']) {
    const b = Buffer.from(s, enc);
    if (b.length === 32) return b;
  }
  return null;
}

export function seal(key, plain, aad) {
  if (!key) throw new Error('FORGE_KEY is not set: refusing to store a secret unsealed');
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(String(aad)));
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function unseal(key, sealed, aad) {
  if (!key || !sealed) return null;
  const [v, iv, tag, ct] = String(sealed).split('.');
  if (v !== 'v1' || !iv || !tag || ct == null) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    d.setAAD(Buffer.from(String(aad)));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
