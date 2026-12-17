import {Fault, uid, uuid, sha, newKey, slug, token, text, httpsUrl, CATEGORIES, VISIBILITY, RESERVED} from './core.ts'
import {amazonTag, cleanPrice, cleanImage, type Parsed} from './stores.ts'
import {Social} from './social.ts'

export type Run = (query: string, params?: unknown[]) => Promise<any[]>

/**
 * A list parameter as a Postgres array literal ('{"a","b"}'). The c0mpute database gateway runs on Bun's SQL client, which
 * sends a JS array as the text a,b and Postgres answers "malformed array literal" (it took the leaderboard down on 2026-12-17).
 * Every query that casts a parameter to an array type goes through this, in the gateway and in the tests alike.
 */
export const encodeParams = (params: unknown[]) => params.map(p => Array.isArray(p)
  ? '{' + p.map(v => v === null || v === undefined ? 'NULL' : '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') + '}' : p)

/** The c0mpute database gateway: one SQL statement per HTTPS request. */
export function gateway(endpoint: string, token: string): Run {
  const url = new URL(endpoint.replace(/\/$/, '') + '/v1/sql')
  if (url.protocol !== 'https:') throw Error('Use the HTTPS c0mpute database gateway.')
  // A database failover shows up as a few seconds of 502/503 or refused connections. Retry through it.
  return async (query, params = []) => {
    let r: Response | undefined
    for (let attempt = 0; ; attempt++) {
      try {
        r = await fetch(url, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(9000), headers: {Authorization: 'Bearer ' + token, 'content-type': 'application/json'}, body: JSON.stringify({query, params: encodeParams(params)})})
        if ((r.status !== 502 && r.status !== 503 && r.status !== 504) || attempt >= 3) break
      } catch { if (attempt >= 3) throw new Fault(503, 'The database did not answer. Try again in a moment.') }
      await new Promise(ok => setTimeout(ok, 400 * 2 ** attempt))
    }
    r = r!
    const body: any = await r.json().catch(() => null)
    if (!r.ok || !Array.isArray(body?.rows)) {
      console.error('sql failed', r.status, String(body?.error ?? '').slice(0, 300), query.slice(0, 120))
      throw new Fault(503, 'The database is unavailable. Try again in a moment.')
    }
    return body.rows
  }
}

const CLOSET = 'id, handle, name, bio, link, amazon_tag, created_at, coinpay_sub'
const ITEM = 'id, store, url, title, brand, price::float8 AS price, currency, image, category, size, color, note, position, clicks, created_at, kind, swatch'
const MAX_WARDROBES = 100, MAX_ITEMS = 200

function handleOf(v: unknown) {
  const h = typeof v === 'string' ? v.trim().replace(/^@/, '').toLowerCase() : ''
  if (!/^[a-z0-9][a-z0-9_]{2,23}$/.test(h)) throw new Fault(400, 'Pick a handle of 3 to 24 letters, numbers or underscores, e.g. maya_styles.')
  if (RESERVED.has(h)) throw new Fault(409, 'That handle is taken. Try another.')
  return h
}
const oneOf = <T extends string>(v: unknown, values: readonly T[], what: string): T | undefined => {
  if (v === undefined || v === null || v === '') return undefined
  if (!values.includes(v as T)) throw new Fault(400, `${what} must be one of: ${values.join(', ')}.`)
  return v as T
}

export class Db {
  run: Run
  constructor(run: Run) { this.run = run }

  async init() {
    await this.run(`CREATE TABLE IF NOT EXISTS wd_closets (id uuid PRIMARY KEY, handle text NOT NULL UNIQUE, name text NOT NULL, bio text, link text,
      amazon_tag text, key_hash text NOT NULL UNIQUE, hidden boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now())`)
    await this.run(`CREATE TABLE IF NOT EXISTS wd_wardrobes (id uuid PRIMARY KEY, closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE,
      slug text NOT NULL UNIQUE, title text NOT NULL, description text, visibility text NOT NULL DEFAULT 'public', views int NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`)
    await this.run('CREATE INDEX IF NOT EXISTS wd_wardrobes_closet ON wd_wardrobes(closet)')
    // Accounts: a closet signed in with CoinPay is bound to that account's `sub`, and to nothing else (never an email).
    await this.run('ALTER TABLE wd_closets ADD COLUMN IF NOT EXISTS coinpay_sub text')
    await this.run('CREATE UNIQUE INDEX IF NOT EXISTS wd_closets_sub ON wd_closets(coinpay_sub) WHERE coinpay_sub IS NOT NULL')
    await this.run(`CREATE TABLE IF NOT EXISTS wd_sessions (hash text PRIMARY KEY, closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE,
      at timestamptz NOT NULL DEFAULT now(), expires timestamptz NOT NULL)`)
    await this.run(`CREATE TABLE IF NOT EXISTS wd_items (id uuid PRIMARY KEY, wardrobe uuid NOT NULL REFERENCES wd_wardrobes(id) ON DELETE CASCADE,
      closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE, store text NOT NULL, url text NOT NULL, title text NOT NULL, brand text,
      price numeric(10,2), currency text NOT NULL DEFAULT 'USD', image text, category text NOT NULL DEFAULT 'other', size text, color text, note text,
      position int NOT NULL DEFAULT 0, clicks int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now())`)
    await this.run('CREATE INDEX IF NOT EXISTS wd_items_wardrobe ON wd_items(wardrobe, position)')
    // An idea is a piece without an exact product yet: it opens a store search and shows a color swatch instead of a photo.
    await this.run("ALTER TABLE wd_items ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'product'")
    await this.run('ALTER TABLE wd_items ADD COLUMN IF NOT EXISTS swatch text')
    // The same piece at another store, with the price the curator saw there: what the compare page is built from.
    await this.run(`CREATE TABLE IF NOT EXISTS wd_offers (id uuid PRIMARY KEY, item uuid NOT NULL REFERENCES wd_items(id) ON DELETE CASCADE,
      closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE, store text NOT NULL, url text NOT NULL, price numeric(10,2),
      clicks int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (item, url))`)
    // Answers from the paid product-data APIs, kept so the same question is not paid for twice.
    await this.run('CREATE TABLE IF NOT EXISTS wd_cache (key text PRIMARY KEY, body text NOT NULL, at timestamptz NOT NULL DEFAULT now())')
    await new Social(this.run).init() // the view below counts votes, comments and photos
    // The view's name carries a version. The database gateway keeps prepared queries, and a `SELECT *` over a view whose
    // columns changed fails there with "cached plan must not change result type" (it took wardrobe pages down on 2026-12-17).
    // So: when the columns of this view change, bump the number everywhere it is used, and drop the old name below.
    // A wardrobe as every page and tool reads it: its own columns, its counts, its first four pictures, and who made it.
    await this.run(`CREATE OR REPLACE VIEW wd_wardrobe_v3 AS SELECT w.id, w.closet, w.slug, w.title, w.description, w.visibility, w.views, w.created_at, w.updated_at,
      (SELECT count(*) FROM wd_items i WHERE i.wardrobe = w.id)::int AS items,
      (SELECT coalesce(sum(i.price), 0) FROM wd_items i WHERE i.wardrobe = w.id)::float8 AS total,
      (SELECT coalesce(sum(i.clicks), 0) FROM wd_items i WHERE i.wardrobe = w.id)::int AS clicks,
      (SELECT string_agg(x.shot, ' ') FROM (SELECT u.shot FROM (
          SELECT '/photo/' || p.id AS shot, 0 AS grp, 0 AS pos, p.at AS made FROM wd_photos p WHERE p.wardrobe = w.id
          UNION ALL SELECT coalesce(i.image, i.swatch), 1, i.position, i.created_at FROM wd_items i WHERE i.wardrobe = w.id AND coalesce(i.image, i.swatch) IS NOT NULL
        ) u ORDER BY u.grp, u.pos, u.made LIMIT 4) x) AS covers,
      c.handle, c.name AS curator, c.bio AS curator_bio, c.amazon_tag, c.hidden,
      (SELECT count(*) FROM wd_votes v WHERE v.wardrobe = w.id)::int AS votes, (SELECT count(*) FROM wd_comments m WHERE m.wardrobe = w.id)::int AS comment_count
      FROM wd_wardrobes w JOIN wd_closets c ON c.id = w.closet`)
    await this.run('DROP VIEW IF EXISTS wd_wardrobe_list')
  }

  async cacheGet(key: string, maxAgeHours: number): Promise<string | null> {
    const [row] = await this.run("SELECT body FROM wd_cache WHERE key = $1 AND at > now() - ($2::int * interval '1 hour')", [key, Math.round(maxAgeHours)])
    return row?.body ?? null
  }
  async cacheSet(key: string, body: string) {
    await this.run('INSERT INTO wd_cache(key, body) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET body = excluded.body, at = now()', [key, body])
  }

  // Closets. The key is shown once; only its hash is kept.
  /** With `sub` the closet belongs to a CoinPay account and has no key: its owner signs in instead. */
  async createCloset(a: {handle?: unknown; name?: unknown}, sub?: string) {
    const handle = handleOf(a.handle), name = text(a.name, 'name', 60) ?? handle
    const key = newKey(), id = uid()
    const rows = await this.run('INSERT INTO wd_closets(id, handle, name, key_hash, coinpay_sub) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (handle) DO NOTHING RETURNING id', [id, handle, name, sha(key), sub ?? null])
    if (!rows.length) throw new Fault(409, 'That handle is taken. Try another.')
    return {id, handle, name, key: sub ? undefined : key}
  }
  async closetBySession(token: string) {
    const [row] = await this.run(`SELECT ${CLOSET} FROM wd_closets WHERE id = (SELECT closet FROM wd_sessions WHERE hash = $1 AND expires > now())`, [sha(token)])
    return row ?? null
  }
  async closetByKey(key: string) {
    const [row] = await this.run(`SELECT ${CLOSET} FROM wd_closets WHERE key_hash = $1`, [sha(key)])
    return row ?? null
  }
  async updateCloset(id: string, a: Record<string, unknown>) {
    const name = text(a.name, 'name', 60), bio = text(a.bio, 'bio', 300), link = httpsUrl(a.link, 'link')
    let tag: string | null | undefined
    if (a.amazon_tag !== undefined) {
      tag = a.amazon_tag === '' || a.amazon_tag === null ? null : amazonTag(a.amazon_tag)
      if (a.amazon_tag && !tag) throw new Fault(400, 'An Amazon Associates tracking ID looks like yourname-20. Leave it empty if you do not have one.')
    }
    if (name === null) throw new Fault(400, 'name cannot be empty.')
    // $n::boolean says whether the field was sent, so an empty value can clear it.
    const [row] = await this.run(`UPDATE wd_closets SET name = coalesce($2, name), bio = CASE WHEN $3::boolean THEN $4 ELSE bio END,
      link = CASE WHEN $5::boolean THEN $6 ELSE link END, amazon_tag = CASE WHEN $7::boolean THEN $8 ELSE amazon_tag END WHERE id = $1 RETURNING ${CLOSET}`,
      [id, name ?? null, bio !== undefined, bio ?? null, link !== undefined, link ?? null, tag !== undefined, tag ?? null])
    return row
  }
  async deleteCloset(id: string) { await this.run('DELETE FROM wd_closets WHERE id = $1', [id]); return {deleted: true} }

  // Wardrobes.
  async wardrobes(closet: string) {
    return this.run('SELECT * FROM wd_wardrobe_v3 WHERE closet = $1 ORDER BY updated_at DESC', [closet])
  }
  /** A wardrobe the closet owns, by slug or id. */
  async mine(closet: string, ref: unknown) {
    if (typeof ref !== 'string' || !ref) throw new Fault(400, 'Say which wardrobe: its slug (the last part of its link) or its id.')
    const [row] = await this.run('SELECT * FROM wd_wardrobe_v3 WHERE closet = $1 AND (slug = $2 OR id::text = $2)', [closet, ref.trim().toLowerCase()])
    if (!row) throw new Fault(404, 'No wardrobe with that slug in your closet. list_wardrobes shows the ones you have.')
    return row
  }
  async createWardrobe(closet: string, a: Record<string, unknown>) {
    const title = text(a.title, 'title', 80, true)!, description = text(a.description, 'description', 600)
    const visibility = oneOf(a.visibility, VISIBILITY, 'visibility') ?? 'public'
    const [{n}] = await this.run('SELECT count(*)::int AS n FROM wd_wardrobes WHERE closet = $1', [closet])
    if (n >= MAX_WARDROBES) throw new Fault(409, `A closet holds up to ${MAX_WARDROBES} wardrobes. Delete one you no longer need.`)
    const id = uid(), s = `${slug(title).slice(0, 48) || 'wardrobe'}-${token(5)}`
    await this.run('INSERT INTO wd_wardrobes(id, closet, slug, title, description, visibility) VALUES ($1, $2, $3, $4, $5, $6)', [id, closet, s, title, description ?? null, visibility])
    return this.mine(closet, id)
  }
  async updateWardrobe(closet: string, ref: unknown, a: Record<string, unknown>) {
    const w = await this.mine(closet, ref)
    const title = text(a.title, 'title', 80), description = text(a.description, 'description', 600), visibility = oneOf(a.visibility, VISIBILITY, 'visibility')
    if (title === null) throw new Fault(400, 'title cannot be empty.')
    await this.run(`UPDATE wd_wardrobes SET title = coalesce($2, title), description = CASE WHEN $3::boolean THEN $4 ELSE description END,
      visibility = coalesce($5, visibility), updated_at = now() WHERE id = $1`, [w.id, title ?? null, description !== undefined, description ?? null, visibility ?? null])
    return this.mine(closet, w.id)
  }
  async deleteWardrobe(closet: string, ref: unknown) {
    const w = await this.mine(closet, ref)
    await this.run('DELETE FROM wd_wardrobes WHERE id = $1', [w.id])
    return {deleted: w.slug}
  }

  // Items.
  async items(wardrobe: string) {
    const list = await this.run(`SELECT ${ITEM} FROM wd_items WHERE wardrobe = $1 ORDER BY position, created_at`, [wardrobe])
    if (!list.length) return list
    const offers = await this.run('SELECT o.id, o.item, o.store, o.url, o.price::float8 AS price, o.clicks FROM wd_offers o JOIN wd_items i ON i.id = o.item WHERE i.wardrobe = $1 ORDER BY o.price NULLS LAST, o.created_at', [wardrobe])
    return list.map(i => ({...i, offers: offers.filter(o => o.item === i.id).map(({item, ...o}) => o)}))
  }
  async addOffer(closet: string, itemId: unknown, p: Parsed, price: unknown) {
    const [item] = await this.run('SELECT id, url, kind FROM wd_items WHERE id = $1 AND closet = $2', [uuid(itemId, 'item_id'), closet])
    if (!item) throw new Fault(404, 'No item with that id in your closet.')
    if (item.url === p.url) throw new Fault(409, 'That is the link the piece already has. Add the same piece at a different store.')
    const amount = price === undefined || price === null || price === '' ? null : cleanPrice(price)
    if (amount === undefined) throw new Fault(400, 'price must be a number above zero, e.g. 39.99.')
    const [{n}] = await this.run('SELECT count(*)::int AS n FROM wd_offers WHERE item = $1', [item.id])
    if (n >= 8) throw new Fault(409, 'A piece can list up to 8 other stores.')
    const id = uid()
    const rows = await this.run('INSERT INTO wd_offers(id, item, closet, store, url, price) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (item, url) DO NOTHING RETURNING id', [id, item.id, closet, p.store, p.url, amount])
    if (!rows.length) throw new Fault(409, 'That store link is already listed for this piece.')
    return {id, item_id: item.id, store: p.store, url: p.url, price: amount}
  }
  async removeOffer(closet: string, id: unknown) {
    const rows = await this.run('DELETE FROM wd_offers WHERE id = $1 AND closet = $2 RETURNING id', [uuid(id, 'offer_id'), closet])
    if (!rows.length) throw new Fault(404, 'No store link with that id in your closet.')
    return {deleted: rows[0].id}
  }
  /** One piece anyone may see, with where else it is sold. */
  async publicItem(id: string) {
    const [i] = await this.run(`SELECT i.id, i.store, i.url, i.title, i.brand, i.price::float8 AS price, i.currency, i.image, i.category, i.color, i.kind, i.swatch,
      w.slug, w.title AS wardrobe_title, w.handle, w.amazon_tag FROM wd_items i JOIN wd_wardrobe_v3 w ON w.id = i.wardrobe
      WHERE i.id = $1 AND w.visibility <> 'private' AND NOT w.hidden`, [uuid(id)])
    if (!i) return null
    return {...i, offers: await this.run('SELECT id, store, url, price::float8 AS price FROM wd_offers WHERE item = $1 ORDER BY price NULLS LAST, created_at', [i.id])}
  }
  async clickOffer(itemId: string, offerId: string, count = true) {
    const [row] = await this.run(`UPDATE wd_offers o SET clicks = o.clicks + $3::int FROM wd_items i, wd_wardrobe_v3 w
      WHERE o.id = $1 AND o.item = $2 AND i.id = o.item AND w.id = i.wardrobe AND w.visibility <> 'private' AND NOT w.hidden RETURNING o.store, o.url, o.closet, w.amazon_tag`, [uuid(offerId), uuid(itemId), count ? 1 : 0])
    return row ?? null
  }
  private fields(a: Record<string, unknown>) {
    const price = a.price === undefined ? undefined : a.price === null || a.price === '' ? null : cleanPrice(a.price)
    if (a.price !== undefined && a.price !== null && a.price !== '' && price === undefined) throw new Fault(400, 'price must be a number above zero, e.g. 39.99.')
    const image = a.image === undefined ? undefined : a.image === null || a.image === '' ? null : cleanImage(a.image)
    if (a.image && !image) throw new Fault(400, 'image must be the https:// address of a picture.')
    return {title: text(a.title, 'title', 200), brand: text(a.brand, 'brand', 80), price, image, category: oneOf(a.category, CATEGORIES, 'category'),
      size: text(a.size, 'size', 40), color: text(a.color, 'color', 40), note: text(a.note, 'note', 300)}
  }
  async addItem(closet: string, ref: unknown, p: Parsed, a: Record<string, unknown>) {
    const w = await this.mine(closet, ref), f = this.fields(a)
    if (!f.title) throw new Fault(400, 'Give the item a title, e.g. "Cropped denim jacket". The store did not let us read it from the link.')
    if (w.items >= MAX_ITEMS) throw new Fault(409, `A wardrobe holds up to ${MAX_ITEMS} items. Start another wardrobe for the rest.`)
    const [dup] = await this.run('SELECT id FROM wd_items WHERE wardrobe = $1 AND url = $2', [w.id, p.url])
    if (dup) throw new Fault(409, 'That item is already in this wardrobe.')
    const id = uid()
    await this.run(`INSERT INTO wd_items(id, wardrobe, closet, store, url, title, brand, price, currency, image, category, size, color, note, position)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, (SELECT coalesce(max(position), 0) + 1 FROM wd_items WHERE wardrobe = $2))`,
      [id, w.id, closet, p.store, p.url, f.title, f.brand ?? null, f.price ?? null, typeof a.currency === 'string' && /^[A-Z]{3}$/.test(a.currency) ? a.currency : 'USD',
        f.image ?? null, f.category ?? 'other', f.size ?? null, f.color ?? null, f.note ?? null])
    await this.run('UPDATE wd_wardrobes SET updated_at = now() WHERE id = $1', [w.id])
    return (await this.run(`SELECT ${ITEM} FROM wd_items WHERE id = $1`, [id]))[0]
  }
  /** A piece that is an idea, not yet an exact product: its link is a store search. */
  async addIdea(closet: string, ref: unknown, a: {store: string; url: string; swatch?: string | null} & Record<string, unknown>) {
    const w = await this.mine(closet, ref), f = this.fields(a)
    if (!f.title) throw new Fault(400, 'Say what the piece is, e.g. "Camel wool coat".')
    if (w.items >= MAX_ITEMS) throw new Fault(409, `A wardrobe holds up to ${MAX_ITEMS} items. Start another wardrobe for the rest.`)
    const [dup] = await this.run('SELECT id FROM wd_items WHERE wardrobe = $1 AND url = $2', [w.id, a.url])
    if (dup) throw new Fault(409, 'That idea is already in this wardrobe.')
    const id = uid()
    await this.run(`INSERT INTO wd_items(id, wardrobe, closet, store, url, title, category, color, note, kind, swatch, position)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'idea', $10, (SELECT coalesce(max(position), 0) + 1 FROM wd_items WHERE wardrobe = $2))`,
      [id, w.id, closet, a.store, a.url, f.title, f.category ?? 'other', f.color ?? null, f.note ?? null, a.swatch ?? null])
    await this.run('UPDATE wd_wardrobes SET updated_at = now() WHERE id = $1', [w.id])
    return (await this.run(`SELECT ${ITEM} FROM wd_items WHERE id = $1`, [id]))[0]
  }
  /** Turn an idea into the real product found for it: its link, name, photo and price replace the placeholder. */
  async upgradeIdea(closet: string, id: string, p: Parsed, d: {title: string; image?: string; price?: number; currency?: string; brand?: string}) {
    const rows = await this.run(`UPDATE wd_items i SET kind = 'product', store = $3, url = $4, title = $5, image = $6, price = $7, currency = $8, brand = coalesce($9, i.brand), swatch = NULL
      WHERE i.id = $1 AND i.closet = $2 AND i.kind = 'idea' AND NOT EXISTS (SELECT 1 FROM wd_items x WHERE x.wardrobe = i.wardrobe AND x.url = $4) RETURNING i.id`,
      [id, closet, p.store, p.url, d.title.slice(0, 200), d.image ?? null, d.price ?? null, d.currency ?? 'USD', d.brand ?? null])
    return rows.length > 0
  }
  async updateItem(closet: string, id: unknown, a: Record<string, unknown>) {
    const f = this.fields(a), sets: string[] = [], params: unknown[] = [uuid(id, 'item_id'), closet]
    if (f.title === null) throw new Fault(400, 'title cannot be empty.')
    for (const [k, v] of Object.entries(f)) if (v !== undefined) { params.push(v); sets.push(`${k} = $${params.length}`) }
    if (a.position !== undefined) {
      const n = Number(a.position)
      if (!Number.isInteger(n) || n < 0 || n > 100000) throw new Fault(400, 'position must be a whole number: 1 is first.')
      params.push(n); sets.push(`position = $${params.length}`)
    }
    if (!sets.length) throw new Fault(400, 'Nothing to change. Fields: title, brand, price, image, category, size, color, note, position.')
    // threatcrush-disable-next-line sql-template-interpolation  column names come from the fixed field list above; every value is bound
    const rows = await this.run(`UPDATE wd_items SET ${sets.join(', ')} WHERE id = $1 AND closet = $2 RETURNING ${ITEM}`, params)
    if (!rows.length) throw new Fault(404, 'No item with that id in your closet.')
    return rows[0]
  }
  /** Put the items of a wardrobe in the given order. Ids not named keep their place after the named ones. */
  async reorder(closet: string, ref: unknown, ids: unknown) {
    const w = await this.mine(closet, ref)
    if (!Array.isArray(ids) || ids.length > MAX_ITEMS) throw new Fault(400, 'item_ids must be a list of item ids in the order you want.')
    const list = ids.map(i => uuid(i, 'item id'))
    await this.run(`UPDATE wd_items i SET position = o.ord FROM (SELECT x.id::uuid AS id, x.ord::int AS ord FROM unnest($2::text[]) WITH ORDINALITY AS x(id, ord)) o
      WHERE i.id = o.id AND i.wardrobe = $1`, [w.id, list])
    return this.items(w.id)
  }
  async removeItem(closet: string, id: unknown) {
    const rows = await this.run('DELETE FROM wd_items WHERE id = $1 AND closet = $2 RETURNING id', [uuid(id, 'item_id'), closet])
    if (!rows.length) throw new Fault(404, 'No item with that id in your closet.')
    return {deleted: rows[0].id}
  }

  // What anyone may read.
  async publicWardrobe(s: string) {
    const [w] = await this.run("SELECT * FROM wd_wardrobe_v3 WHERE slug = $1 AND visibility <> 'private' AND NOT hidden", [s])
    if (!w) return null
    return {...w, list: await this.items(w.id)}
  }
  async publicCloset(handle: string) {
    const [c] = await this.run(`SELECT ${CLOSET} FROM wd_closets WHERE handle = $1 AND NOT hidden`, [handle.toLowerCase()])
    if (!c) return null
    const wardrobes = await this.run("SELECT * FROM wd_wardrobe_v3 WHERE closet = $1 AND visibility = 'public' ORDER BY updated_at DESC", [c.id])
    const {amazon_tag, coinpay_sub, ...rest} = c
    return {...rest, wardrobes: wardrobes.filter(w => w.items > 0)}
  }
  async explore(a: {q?: unknown; sort?: unknown; limit?: unknown} = {}) {
    const q = typeof a.q === 'string' ? a.q.trim().slice(0, 80) : ''
    const limit = Math.min(Math.max(Number(a.limit) || 48, 1), 200)
    const like = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%'
    return this.run(`SELECT * FROM wd_wardrobe_v3 w WHERE w.visibility = 'public' AND NOT w.hidden AND w.items > 0
      AND ($1 = '' OR w.title ILIKE $2 OR w.description ILIKE $2 OR w.handle ILIKE $2 OR EXISTS (SELECT 1 FROM wd_items i WHERE i.wardrobe = w.id AND (i.title ILIKE $2 OR i.brand ILIKE $2)))
      ORDER BY CASE $3 WHEN 'popular' THEN w.views::float8 WHEN 'top' THEN w.votes::float8
        WHEN 'hot' THEN (w.votes * 4 + w.comment_count * 2 + w.clicks + 1) / power(extract(epoch FROM now() - w.created_at) / 3600 + 12, 1.2) END DESC NULLS LAST, w.updated_at DESC LIMIT $4`,
      [q, like, ['popular', 'top', 'hot'].includes(a.sort as string) ? a.sort : 'newest', limit])
  }
  async viewed(id: string) { await this.run('UPDATE wd_wardrobes SET views = views + 1 WHERE id = $1', [id]).catch(() => {}) }
  /** The item a shopper clicked, if its wardrobe can be seen. Counts the click. */
  async click(id: string, count = true) {
    const [row] = await this.run(`UPDATE wd_items i SET clicks = i.clicks + $2::int FROM wd_wardrobes w, wd_closets c
      WHERE i.id = $1 AND w.id = i.wardrobe AND c.id = i.closet AND w.visibility <> 'private' AND NOT c.hidden RETURNING i.store, i.url, i.title, i.closet, c.amazon_tag`, [uuid(id), count ? 1 : 0])
    return row ?? null
  }
  async stats(closet: string) {
    const [t] = await this.run(`SELECT (SELECT count(*) FROM wd_wardrobes WHERE closet = $1)::int AS wardrobes, (SELECT count(*) FROM wd_items WHERE closet = $1)::int AS items,
      (SELECT coalesce(sum(views), 0) FROM wd_wardrobes WHERE closet = $1)::int AS views, (SELECT coalesce(sum(clicks), 0) FROM wd_items WHERE closet = $1)::int AS clicks`, [closet])
    const top = await this.run(`SELECT i.title, i.store, i.clicks, w.slug AS wardrobe FROM wd_items i JOIN wd_wardrobes w ON w.id = i.wardrobe WHERE i.closet = $1 AND i.clicks > 0 ORDER BY i.clicks DESC LIMIT 10`, [closet])
    return {...t, most_clicked: top}
  }
  async sitemap() {
    return this.run(`SELECT w.slug, w.updated_at, c.handle FROM wd_wardrobes w JOIN wd_closets c ON c.id = w.closet
      WHERE w.visibility = 'public' AND NOT c.hidden AND EXISTS (SELECT 1 FROM wd_items i WHERE i.wardrobe = w.id) ORDER BY w.updated_at DESC LIMIT 20000`)
  }
  /** Moderation: take a closet and everything in it off the public pages (or put it back). */
  async hide(handle: unknown, hidden = true) {
    const rows = await this.run('UPDATE wd_closets SET hidden = $2 WHERE handle = $1 RETURNING handle, hidden', [String(handle ?? '').toLowerCase(), hidden])
    if (!rows.length) throw new Fault(404, 'No closet with that handle.')
    return rows[0]
  }
}
