import {randomUUID, randomBytes, createHash} from 'node:crypto'

export const VERSION = '0.4.0'
export const NAME = 'Wardrobe'

/** An error the caller caused or can act on. Its message is safe to show. */
export class Fault extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export const uid = () => randomUUID()
export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const newKey = () => 'wd_' + randomBytes(32).toString('base64url')
export const isKey = (s: unknown): s is string => typeof s === 'string' && /^wd_[\w-]{43}$/.test(s)
export const token = (n = 6) => randomBytes(n).toString('hex').slice(0, n)

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
export function uuid(v: unknown, what = 'id') {
  if (!isUuid(v)) throw new Fault(400, `${what} must be a record id (a UUID).`)
  return v.toLowerCase()
}

export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!))
export const money = (v: unknown, currency = 'USD') => {
  const n = Number(v)
  if (v == null || v === '' || !Number.isFinite(n)) return ''
  try { return new Intl.NumberFormat('en-US', {style: 'currency', currency, minimumFractionDigits: n % 1 ? 2 : 0}).format(n) } catch { return '$' + n }
}

/** Optional text of a bounded length; '' clears it. Returns undefined when the caller did not send the field. */
export function text(v: unknown, what: string, max: number, required = false): string | null | undefined {
  if (v === undefined || v === null) { if (required) throw new Fault(400, `${what} is required.`); return undefined }
  if (typeof v !== 'string') throw new Fault(400, `${what} must be text.`)
  const s = v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()
  if (s.length > max) throw new Fault(400, `${what} must be ${max} characters or fewer.`)
  if (!s) { if (required) throw new Fault(400, `${what} is required.`); return null }
  return s
}

/** An https link, or null to clear. */
export function httpsUrl(v: unknown, what: string): string | null | undefined {
  const s = text(v, what, 2000)
  if (!s) return s
  let u: URL
  try { u = new URL(s) } catch { throw new Fault(400, `${what} must be a full link starting with https://.`) }
  if (u.protocol !== 'https:' || u.username || u.password) throw new Fault(400, `${what} must be a link starting with https://.`)
  return u.href
}

export const CATEGORIES = ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'bags', 'accessories', 'jewelry', 'activewear', 'swim', 'sleepwear', 'underwear', 'beauty', 'other'] as const
export const VISIBILITY = ['public', 'unlisted', 'private'] as const
export const RESERVED = new Set(['admin', 'api', 'pit', 'pitworld', 'wardrobe', 'closet', 'explore', 'help', 'support', 'about', 'www', 'root', 'staff', 'official', 'amazon', 'walmart', 'target', 'null', 'undefined', 'me', 'you', 'anonymous'])
