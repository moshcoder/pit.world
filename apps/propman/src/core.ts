import {randomUUID, randomBytes, createHash} from 'node:crypto'

export const VERSION = '0.1.0'

/** An error the caller caused or can act on. Its message is safe to show. */
export class Fault extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export const uid = () => randomUUID()
export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const newKey = () => 'pm_' + randomBytes(32).toString('base64url')
export const isKey = (s: unknown): s is string => typeof s === 'string' && /^pm_[\w-]{43}$/.test(s)

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
export function uuid(v: unknown, what = 'id') {
  if (!isUuid(v)) throw new Fault(400, `${what} must be a record id (a UUID).`)
  return v.toLowerCase()
}

export const today = () => new Date().toISOString().slice(0, 10)
export function isoDate(v: unknown, what = 'date') {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))) throw new Fault(400, `${what} must be a date like 2026-01-31.`)
  return v
}
export function period(v: unknown) {
  if (v === undefined || v === null || v === '') return today().slice(0, 7)
  if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new Fault(400, 'period must be a month like 2026-01.')
  return v
}

export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!))
