import {Fault, uid, uuid, sha, newKey, isoDate, today} from './core.ts'
import {entities, clean, type Entity} from './model.ts'

export type Run = (query: string, params?: unknown[]) => Promise<any[]>

/** The c0mpute database gateway: one SQL statement per HTTPS request. */
export function gateway(endpoint: string, token: string): Run {
  const url = new URL(endpoint.replace(/\/$/, '') + '/v1/sql')
  if (url.protocol !== 'https:') throw Error('Use the HTTPS c0mpute database gateway.')
  // A database failover (a new primary taking over) shows up as a few seconds of 502/503 or refused
  // connections. Retry through it rather than show an error page.
  return async (query, params = []) => {
    let r: Response | undefined
    for (let attempt = 0; ; attempt++) {
      try {
        r = await fetch(url, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(9000), headers: {Authorization: 'Bearer ' + token, 'content-type': 'application/json'}, body: JSON.stringify({query, params})})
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

const SQLTYPE = {text: 'text', enum: 'text', int: 'int', num: 'numeric(14,2)', date: 'date', uuid: 'uuid'} as const
const DEFAULTS: Record<string, Record<string, unknown>> = {
  properties: {use: 'residential', kind: 'house', country: 'US'},
  units: {status: 'vacant'},
  leases: {due_day: 1, lease_type: 'residential', status: 'active'},
  tickets: {priority: 'normal', status: 'open'},
}
// Columns that are not user fields. Listing columns live on the unit because a unit is what is on offer.
const EXTRA: Record<string, string> = {
  units: `listing_status text, offer_type text, price numeric(14,2), listing_title text, listing_description text,
    available_from date, listed_at timestamptz, listing_updated_at timestamptz, closed_at timestamptz,`,
  tickets: 'closed_at timestamptz,',
}
// lat/lon need more than two decimals.
const colType = (k: string, t: keyof typeof SQLTYPE) => k === 'lat' || k === 'lon' || k === 'bathrooms' ? 'double precision' : SQLTYPE[t]

/** Columns as the API returns them: numbers as numbers, dates as YYYY-MM-DD. */
function columns(e: Entity, alias = '') {
  const a = alias ? alias + '.' : ''
  return ['id', ...Object.keys(e.fields)].map(k => {
    const t = e.fields[k]?.type
    return t === 'num' ? `${a}${k}::float8 AS ${k}` : t === 'date' ? `${a}${k}::text AS ${k}` : a + k
  }).join(', ') + `, ${a}created_at`
}
const UNIT_LISTING = `listing_status, offer_type, price::float8 AS price, listing_title, listing_description, available_from::text AS available_from, listed_at, closed_at`
const BALANCE = `coalesce((SELECT sum(CASE g.kind WHEN 'charge' THEN g.amount WHEN 'payment' THEN -g.amount ELSE 0 END) FROM pm_ledger g WHERE g.lease_id = l.id), 0)::float8`
const num = (o: any) => { for (const k of Object.keys(o)) if (typeof o[k] === 'string' && /^-?\d+(\.\d+)?$/.test(o[k]) && k !== 'period') o[k] = Number(o[k]); return o }

export class Db {
  run: Run
  constructor(run: Run) { this.run = run }

  async init() {
    await this.run(`CREATE TABLE IF NOT EXISTS pm_workspaces (id uuid PRIMARY KEY, name text NOT NULL, key_hash text NOT NULL UNIQUE,
      contact text, created_at timestamptz NOT NULL DEFAULT now())`)
    for (const [name, e] of Object.entries(entities)) {
      const cols = Object.entries(e.fields).map(([k, f]) => {
        const ref = f.ref ? ` REFERENCES ${entities[f.ref].table}(id) ON DELETE ${f.required ? 'CASCADE' : 'SET NULL'}` : ''
        return `${k} ${colType(k, f.type)}${f.required ? ' NOT NULL' : ''}${ref},`
      }).join('\n')
      await this.run(`CREATE TABLE IF NOT EXISTS ${e.table} (id uuid PRIMARY KEY, ws uuid NOT NULL REFERENCES pm_workspaces(id) ON DELETE CASCADE,
        ${cols} ${EXTRA[name] ?? ''} created_at timestamptz NOT NULL DEFAULT now())`)
      await this.run(`CREATE INDEX IF NOT EXISTS ${e.table}_ws ON ${e.table}(ws)`)
    }
    await this.run(`CREATE TABLE IF NOT EXISTS pm_ledger (id uuid PRIMARY KEY, ws uuid NOT NULL REFERENCES pm_workspaces(id) ON DELETE CASCADE,
      lease_id uuid REFERENCES pm_leases(id) ON DELETE CASCADE, property_id uuid REFERENCES pm_properties(id) ON DELETE CASCADE,
      kind text NOT NULL, category text NOT NULL, amount numeric(14,2) NOT NULL, date date NOT NULL, memo text, period text,
      created_at timestamptz NOT NULL DEFAULT now())`)
    await this.run('CREATE INDEX IF NOT EXISTS pm_ledger_ws ON pm_ledger(ws, date)')
    // One rent charge per lease per month, however many times rent is posted.
    await this.run('CREATE UNIQUE INDEX IF NOT EXISTS pm_ledger_period ON pm_ledger(lease_id, period, category) WHERE period IS NOT NULL')
    await this.run(`CREATE INDEX IF NOT EXISTS pm_units_listed ON pm_units(listing_status) WHERE listing_status IS NOT NULL`)
  }

  // Workspaces. The key is shown once; only its hash is kept.
  async createWorkspace(name: unknown) {
    if (typeof name !== 'string' || !name.trim() || name.length > 80) throw new Fault(400, 'Give the workspace a name of up to 80 characters, e.g. your name or company.')
    const key = newKey(), id = uid()
    await this.run('INSERT INTO pm_workspaces(id, name, key_hash) VALUES ($1, $2, $3)', [id, name.trim(), sha(key)])
    return {id, name: name.trim(), key}
  }
  async workspace(key: string) {
    const [row] = await this.run('SELECT id, name, contact, created_at FROM pm_workspaces WHERE key_hash = $1', [sha(key)])
    return row ?? null
  }
  async updateWorkspace(ws: string, a: {name?: unknown; contact?: unknown}) {
    for (const k of ['name', 'contact'] as const) if (a[k] !== undefined && (typeof a[k] !== 'string' || (a[k] as string).length > 200)) throw new Fault(400, `${k} must be text of up to 200 characters.`)
    if (a.contact && !/^(https:\/\/|mailto:)\S+$/.test(a.contact as string)) throw new Fault(400, 'contact must be an https:// or mailto: link people can reach you at.')
    const [row] = await this.run('UPDATE pm_workspaces SET name = coalesce($2, name), contact = coalesce($3, contact) WHERE id = $1 RETURNING id, name, contact', [ws, a.name || null, a.contact || null])
    return row
  }

  // Generic records.
  private async refs(ws: string, e: Entity, rec: Record<string, unknown>) {
    for (const [k, f] of Object.entries(e.fields)) {
      if (!f.ref || !rec[k]) continue
      // threatcrush-disable-next-line sql-template-interpolation  table and column names come from the static entities map (clean() rejects any other key); every value is bound
      const [hit] = await this.run(`SELECT 1 AS ok FROM ${entities[f.ref].table} WHERE id = $1 AND ws = $2`, [rec[k], ws])
      if (!hit) throw new Fault(404, `${k}: no ${entities[f.ref].one} with that id in this workspace.`)
    }
  }
  async list(ws: string, name: string, filter: Record<string, unknown> = {}) {
    const e = entities[name], where = ['ws = $1'], params: unknown[] = [ws]
    for (const [k, v] of Object.entries(filter)) {
      if (v === undefined || v === null || v === '') continue
      const f = e.fields[k]
      if (!f || (f.type !== 'uuid' && f.type !== 'enum')) throw new Fault(400, `Cannot filter ${name} by ${k}.`)
      params.push(f.type === 'uuid' ? uuid(v, k) : String(v)); where.push(`${k} = $${params.length}`)
    }
    return this.run(`SELECT ${columns(e)}${name === 'units' ? ', ' + UNIT_LISTING : ''} FROM ${e.table} WHERE ${where.join(' AND ')} ORDER BY ${e.order} LIMIT 1000`, params)
  }
  async get(ws: string, name: string, id: unknown) {
    const e = entities[name]
    const [row] = await this.run(`SELECT ${columns(e)}${name === 'units' ? ', ' + UNIT_LISTING : ''} FROM ${e.table} WHERE id = $1 AND ws = $2`, [uuid(id), ws])
    if (!row) throw new Fault(404, `No ${e.one} with that id in this workspace.`)
    return row
  }
  async create(ws: string, name: string, input: Record<string, unknown>) {
    const e = entities[name], rec = {...DEFAULTS[name], ...clean(name, input)}
    await this.refs(ws, e, rec)
    if (name === 'leases') {
      const [busy] = await this.run("SELECT 1 AS ok FROM pm_leases WHERE unit_id = $1 AND status = 'active'", [rec.unit_id])
      if (busy && rec.status === 'active') throw new Fault(409, 'That unit already has an active lease. End it first with end_lease.')
    }
    const keys = Object.keys(rec), id = uid()
    // threatcrush-disable-next-line sql-template-interpolation  table and column names come from the static entities map (clean() rejects any other key); every value is bound
    await this.run(`INSERT INTO ${e.table}(id, ws${keys.map(k => ', ' + k).join('')}) VALUES ($1, $2${keys.map((_, i) => `, $${i + 3}`).join('')})`, [id, ws, ...keys.map(k => rec[k])])
    if (name === 'leases' && rec.status === 'active') await this.run("UPDATE pm_units SET status = 'occupied' WHERE id = $1", [rec.unit_id])
    return this.get(ws, name, id)
  }
  async update(ws: string, name: string, id: unknown, input: Record<string, unknown>) {
    const e = entities[name], rec = clean(name, input, true), keys = Object.keys(rec)
    if (!keys.length) throw new Fault(400, `Nothing to change. Fields: ${Object.keys(e.fields).filter(k => !e.fields[k].fixed).join(', ')}.`)
    if (name === 'leases' && 'status' in rec) throw new Fault(400, 'Use end_lease to end a lease.')
    await this.refs(ws, e, rec)
    const closed = name === 'tickets' && rec.status ? `, closed_at = ${rec.status === 'done' ? 'coalesce(closed_at, now())' : 'NULL'}` : ''
    // threatcrush-disable-next-line sql-template-interpolation  table and column names come from the static entities map (clean() rejects any other key); every value is bound
    const rows = await this.run(`UPDATE ${e.table} SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}${closed} WHERE id = $1 AND ws = $2 RETURNING id`, [uuid(id), ws, ...keys.map(k => rec[k])])
    if (!rows.length) throw new Fault(404, `No ${e.one} with that id in this workspace.`)
    return this.get(ws, name, id)
  }
  async remove(ws: string, name: string, id: unknown) {
    const e = entities[name]
    const lease = name === 'leases' ? await this.get(ws, name, id) : null
    // threatcrush-disable-next-line sql-template-interpolation  table and column names come from the static entities map (clean() rejects any other key); every value is bound
    const rows = await this.run(`DELETE FROM ${e.table} WHERE id = $1 AND ws = $2 RETURNING id`, [uuid(id), ws])
    if (!rows.length) throw new Fault(404, `No ${e.one} with that id in this workspace.`)
    if (lease?.status === 'active') await this.run("UPDATE pm_units SET status = 'vacant' WHERE id = $1", [lease.unit_id])
    return {deleted: rows[0].id}
  }
  async endLease(ws: string, id: unknown, end?: unknown) {
    const date = end ? isoDate(end, 'end_date') : today()
    const rows = await this.run("UPDATE pm_leases SET status = 'ended', end_date = $3 WHERE id = $1 AND ws = $2 AND status = 'active' RETURNING unit_id", [uuid(id, 'lease_id'), ws, date])
    if (!rows.length) throw new Fault(404, 'No active lease with that id in this workspace.')
    await this.run("UPDATE pm_units SET status = 'vacant' WHERE id = $1", [rows[0].unit_id])
    return this.get(ws, 'leases', id)
  }

  // Money.
  async summary(ws: string) {
    const [r] = await this.run(`SELECT
      (SELECT count(*) FROM pm_properties WHERE ws = $1)::int AS properties,
      (SELECT count(*) FROM pm_units WHERE ws = $1)::int AS units,
      (SELECT count(*) FROM pm_units WHERE ws = $1 AND status = 'occupied')::int AS occupied,
      (SELECT count(*) FROM pm_units WHERE ws = $1 AND status = 'vacant')::int AS vacant,
      (SELECT count(*) FROM pm_units WHERE ws = $1 AND listing_status = 'available')::int AS listed,
      (SELECT count(*) FROM pm_tenants WHERE ws = $1)::int AS tenants,
      (SELECT count(*) FROM pm_leases WHERE ws = $1 AND status = 'active')::int AS active_leases,
      (SELECT count(*) FROM pm_leases WHERE ws = $1 AND status = 'active' AND end_date IS NOT NULL AND end_date < now() + interval '60 days')::int AS leases_ending_60_days,
      (SELECT coalesce(sum(rent), 0) FROM pm_leases WHERE ws = $1 AND status = 'active')::float8 AS monthly_rent,
      (SELECT coalesce(sum(CASE kind WHEN 'charge' THEN amount WHEN 'payment' THEN -amount ELSE 0 END), 0) FROM pm_ledger WHERE ws = $1)::float8 AS owed_to_you,
      (SELECT coalesce(sum(amount), 0) FROM pm_ledger WHERE ws = $1 AND kind = 'payment' AND date >= date_trunc('month', now()))::float8 AS collected_this_month,
      (SELECT coalesce(sum(amount), 0) FROM pm_ledger WHERE ws = $1 AND kind = 'expense' AND date >= date_trunc('year', now()))::float8 AS expenses_this_year,
      (SELECT coalesce(sum(amount), 0) FROM pm_ledger WHERE ws = $1 AND kind = 'payment' AND date >= date_trunc('year', now()))::float8 AS collected_this_year,
      (SELECT count(*) FROM pm_tickets WHERE ws = $1 AND status <> 'done')::int AS open_tickets,
      (SELECT count(*) FROM pm_tickets WHERE ws = $1 AND status <> 'done' AND priority = 'urgent')::int AS urgent_tickets`, [ws])
    num(r)
    return {...r, occupancy: r.units ? Math.round(r.occupied / r.units * 100) : null, net_this_year: Math.round((r.collected_this_year - r.expenses_this_year) * 100) / 100}
  }
  async rentRoll(ws: string, status: unknown = 'active') {
    if (status !== 'active' && status !== 'ended' && status !== 'all') throw new Fault(400, 'status must be active, ended or all.')
    return this.run(`SELECT l.id AS lease_id, p.id AS property_id, p.name AS property, p.use AS use, u.id AS unit_id, u.label AS unit, t.id AS tenant_id, t.name AS tenant, t.company,
      l.rent::float8 AS rent, l.deposit::float8 AS deposit, l.due_day, l.lease_type, l.status, l.start_date::text AS start_date, l.end_date::text AS end_date, ${BALANCE} AS balance
      FROM pm_leases l JOIN pm_units u ON u.id = l.unit_id JOIN pm_properties p ON p.id = u.property_id JOIN pm_tenants t ON t.id = l.tenant_id
      WHERE l.ws = $1 AND ($2 = 'all' OR l.status = $2) ORDER BY p.name, u.label`, [ws, status])
  }
  /** Charge every active lease its rent for one month. Safe to run twice: a lease is charged once per month. */
  async postRent(ws: string, month: string) {
    const start = month + '-01'
    const rows = await this.run(`INSERT INTO pm_ledger(id, ws, lease_id, property_id, kind, category, amount, date, memo, period)
      SELECT gen_random_uuid(), l.ws, l.id, u.property_id, 'charge', 'rent', l.rent, ($2::date + (l.due_day - 1)), 'Rent ' || $3, $3
      FROM pm_leases l JOIN pm_units u ON u.id = l.unit_id
      WHERE l.ws = $1 AND l.status = 'active' AND l.start_date < ($2::date + interval '1 month') AND (l.end_date IS NULL OR l.end_date >= $2::date)
      ON CONFLICT (lease_id, period, category) WHERE period IS NOT NULL DO NOTHING RETURNING amount::float8 AS amount`, [ws, start, month])
    return {period: month, charged: rows.length, total: Math.round(rows.reduce((s, r) => s + Number(r.amount), 0) * 100) / 100, note: rows.length ? undefined : 'No new charges: every active lease already has its rent charge for this month, or there are no active leases.'}
  }
  async addEntry(ws: string, a: {kind: 'charge' | 'payment' | 'expense'; lease_id?: unknown; property_id?: unknown; amount: unknown; category?: unknown; date?: unknown; memo?: unknown}) {
    const amount = typeof a.amount === 'string' ? Number(a.amount) : a.amount
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1e10) throw new Fault(400, 'amount must be a number above zero.')
    const date = a.date ? isoDate(a.date) : today()
    const category = a.category === undefined || a.category === '' ? (a.kind === 'payment' ? 'rent' : a.kind === 'charge' ? 'other' : 'repairs') : a.category
    if (typeof category !== 'string' || category.length > 40) throw new Fault(400, 'category must be a short word, e.g. rent, late-fee, repairs, tax, insurance, utilities.')
    if (a.memo !== undefined && (typeof a.memo !== 'string' || a.memo.length > 400)) throw new Fault(400, 'memo must be text of up to 400 characters.')
    const id = uid()
    let rows
    if (a.lease_id) {
      rows = await this.run(`INSERT INTO pm_ledger(id, ws, lease_id, property_id, kind, category, amount, date, memo)
        SELECT $1, l.ws, l.id, u.property_id, $4, $5, $6, $7, $8 FROM pm_leases l JOIN pm_units u ON u.id = l.unit_id WHERE l.id = $2 AND l.ws = $3 RETURNING id`,
        [id, uuid(a.lease_id, 'lease_id'), ws, a.kind, category, amount, date, a.memo ?? null])
      if (!rows.length) throw new Fault(404, 'No lease with that id in this workspace.')
    } else {
      if (a.kind !== 'expense') throw new Fault(400, `A ${a.kind} needs lease_id.`)
      rows = await this.run(`INSERT INTO pm_ledger(id, ws, property_id, kind, category, amount, date, memo)
        SELECT $1, p.ws, p.id, $4, $5, $6, $7, $8 FROM pm_properties p WHERE p.id = $2 AND p.ws = $3 RETURNING id`,
        [id, uuid(a.property_id, 'property_id'), ws, a.kind, category, amount, date, a.memo ?? null])
      if (!rows.length) throw new Fault(404, 'No property with that id in this workspace.')
    }
    return {id, kind: a.kind, category, amount, date, memo: a.memo ?? null}
  }
  async ledger(ws: string, a: {lease_id?: unknown; property_id?: unknown; limit?: unknown} = {}) {
    const where = ['g.ws = $1'], params: unknown[] = [ws]
    if (a.lease_id) { params.push(uuid(a.lease_id, 'lease_id')); where.push(`g.lease_id = $${params.length}`) }
    if (a.property_id) { params.push(uuid(a.property_id, 'property_id')); where.push(`g.property_id = $${params.length}`) }
    const limit = Math.min(Math.max(Number(a.limit) || 100, 1), 1000)
    return this.run(`SELECT g.id, g.kind, g.category, g.amount::float8 AS amount, g.date::text AS date, g.memo, g.period, g.lease_id, g.property_id, p.name AS property
      FROM pm_ledger g LEFT JOIN pm_properties p ON p.id = g.property_id WHERE ${where.join(' AND ')} ORDER BY g.date DESC, g.created_at DESC LIMIT ${limit}`, params)
  }
  async removeEntry(ws: string, id: unknown) {
    const rows = await this.run('DELETE FROM pm_ledger WHERE id = $1 AND ws = $2 RETURNING id', [uuid(id), ws])
    if (!rows.length) throw new Fault(404, 'No ledger entry with that id in this workspace.')
    return {deleted: rows[0].id}
  }

  // Public listings. A unit is published on purpose, one at a time, and never with its street address.
  async publish(ws: string, a: {unit_id: unknown; offer_type?: unknown; price?: unknown; title?: unknown; description?: unknown; available_from?: unknown}) {
    const unit = await this.get(ws, 'units', a.unit_id)
    const offer = a.offer_type ?? unit.offer_type ?? 'rent'
    if (!['rent', 'lease', 'sale'].includes(offer as string)) throw new Fault(400, 'offer_type must be rent, lease or sale.')
    const price = a.price === undefined || a.price === '' ? unit.price ?? unit.market_rent : Number(a.price)
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) throw new Fault(400, 'Give a price: the monthly rent, or the sale price.')
    for (const [k, max] of [['title', 140], ['description', 4000]] as const) if (a[k] !== undefined && (typeof a[k] !== 'string' || (a[k] as string).length > max)) throw new Fault(400, `${k} must be text of up to ${max} characters.`)
    const from = a.available_from ? isoDate(a.available_from, 'available_from') : null
    await this.run(`UPDATE pm_units SET listing_status = 'available', offer_type = $3, price = $4, listing_title = coalesce($5, listing_title), listing_description = coalesce($6, listing_description),
      available_from = coalesce($7, available_from), listed_at = coalesce(listed_at, now()), listing_updated_at = now(), closed_at = NULL WHERE id = $1 AND ws = $2`,
      [unit.id, ws, offer, price, a.title || null, a.description || null, from])
    return this.listing(unit.id)
  }
  async closeListing(ws: string, unit_id: unknown, status: unknown = 'closed') {
    if (!['closed', 'withdrawn', 'pending'].includes(status as string)) throw new Fault(400, 'status must be closed (let or sold), pending or withdrawn.')
    const rows = await this.run(`UPDATE pm_units SET listing_status = $3, listing_updated_at = now(), closed_at = CASE WHEN $3 = 'pending' THEN NULL ELSE now() END
      WHERE id = $1 AND ws = $2 AND listing_status IS NOT NULL RETURNING id`, [uuid(unit_id, 'unit_id'), ws, status])
    if (!rows.length) throw new Fault(404, 'That unit has no published listing.')
    return this.listing(rows[0].id)
  }
  /** Listings anyone may read. Closed ones stay for 90 days so a directory learns the outcome. */
  async listings(id?: string) {
    return this.run(`SELECT u.id, u.label, u.bedrooms, u.bathrooms::float8 AS bathrooms, u.floor_area::float8 AS floor_area, u.listing_status AS status, u.offer_type, u.price::text AS price,
      u.listing_title AS title, u.listing_description AS description, u.available_from::text AS available_from, u.listing_updated_at AS updated_at, u.closed_at,
      p.kind, p.use, p.city, p.region, p.postal_code, p.country, p.year_built, w.name AS seller, w.contact
      FROM pm_units u JOIN pm_properties p ON p.id = u.property_id JOIN pm_workspaces w ON w.id = u.ws
      WHERE u.listing_status IS NOT NULL AND ($1::uuid IS NULL OR u.id = $1::uuid) AND (u.listing_status IN ('available', 'pending') OR u.closed_at > now() - interval '90 days' OR $1::uuid IS NOT NULL)
      ORDER BY u.listing_updated_at DESC LIMIT 500`, [id ?? null])
  }
  async listing(id: string) {
    const [row] = await this.listings(uuid(id))
    if (!row) throw new Fault(404, 'No such listing.')
    return row
  }
}
