// Who owns a Moshpit name, asked of the registry (pit.moshcode.sh) every time it matters.
//
// A signed-in identity owns a name when either:
//   - the registry account that holds the name is linked to that identity in
//     FORGE_OWNERS (operator config: registry user id -> CoinPay DID / c0mpute id), or
//   - the name itself publishes a TXT record `pit-admin=<identity>`. Only the name's
//     holder can publish records on it, so the record is the holder speaking.
// Never by email: an email address on either side proves nothing here.

export const PROOF_PREFIX = 'pit-admin=';

/** "userA=did:key:z..,c0mpute:abc;userB=..." -> Map(userId -> Set(identity)) */
export function parseOwners(raw) {
  const out = new Map();
  for (const part of String(raw ?? '').split(/[;\n]/)) {
    const [user, ids] = part.split('=');
    if (!user?.trim() || !ids) continue;
    out.set(user.trim(), new Set(ids.split(',').map((s) => s.trim()).filter(Boolean)));
  }
  return out;
}

/** label.ending: the first label is the label, the rest the ending. */
export function splitName(name) {
  const i = name.indexOf('.');
  return { label: name.slice(0, i), tld: name.slice(i + 1) };
}

export function createRegistry({ base = 'https://pit.moshcode.sh', owners = new Map(), fetch: f = fetch, ttlMs = 60_000 } = {}) {
  const cache = new Map();
  async function cached(key, load) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = await load();
    cache.set(key, { at: Date.now(), value });
    return value;
  }
  async function get(path) {
    const res = await f(`${base}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`registry answered ${res.status}`);
    return res.json();
  }

  /** {registered, userId, site} for a name, or null when it is not registered. */
  const lookup = (name) =>
    cached(`n:${name}`, async () => {
      const { label, tld } = splitName(name);
      const list = await get(`/api/moshpit/tlds/${encodeURIComponent(tld)}/names`);
      const row = list?.names?.find((n) => n.label === label);
      return row ? { registered: true, userId: row.user_id, site: row.c0mpute_site ?? null, target: row.target ?? null } : null;
    });

  /** The identities the name names in its own `pit-admin=` TXT records. */
  const proofs = (name) =>
    cached(`r:${name}`, async () => {
      const r = await get(`/api/moshpit/records?name=${encodeURIComponent(name)}`);
      return (r?.records ?? [])
        .filter((x) => String(x.type).toUpperCase() === 'TXT' && String(x.value).startsWith(PROOF_PREFIX))
        .map((x) => String(x.value).slice(PROOF_PREFIX.length).trim())
        .filter(Boolean);
    });

  /** Does this identity own the name? {owner, how} */
  async function owns(name, identity) {
    if (!identity) return { owner: false, how: null };
    const n = await lookup(name);
    if (!n) return { owner: false, how: null, unregistered: true };
    if (owners.get(n.userId)?.has(identity)) return { owner: true, how: 'linked registry account' };
    if ((await proofs(name)).includes(identity)) return { owner: true, how: `${PROOF_PREFIX} record` };
    return { owner: false, how: null };
  }

  return { lookup, proofs, owns, forget: (name) => { cache.delete(`n:${name}`); cache.delete(`r:${name}`); } };
}
