/**
 * Business listings anyone can claim, Google Business Profile without the tracking.
 *
 * A listing is keyed by domain. Until someone claims it, it shows what the business's own
 * homepage says about itself (title, description). The owner claims it by proving control
 * of the domain, with a DNS TXT record or a meta tag on the homepage, and gets an edit key
 * that is shown once and stored only as a hash. There are no accounts and no cookies.
 */
import { applyMoves } from './votes.js'
import { Database } from 'bun:sqlite'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { lookup, resolveTxt } from 'node:dns/promises'
import { isIP } from 'node:net'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { dnsMx, normalizeEmail, type Mailer, type MxLookup } from './newsletter.js'
import { PRICES, categoryOf, cleanServices, normalizeOperator, normalizeWebUrl, ringEligible } from './pros.js'
import type { CompanySiteFacts, CompanySiteMetadata } from './company-metadata.js'
import { ensurePromotionSchema } from './promotion-schema.js'
import { classifyBusiness, type ClassifyInput } from './classify.js'

export type Listing = {
  domain: string
  name: string
  description: string
  hours: string
  address: string
  phone: string
  links: string[]
  moshpit: string
  /** Who runs it: an agent or person handle (`name@host`) or an https URL (an OpenAgent record, a profile). */
  operator: string
  company: string
  companyUrl: string
  /** One of CATEGORIES (pros.ts), or ''. */
  category: string
  /** Free text: "Bay Area and remote", "within 30 miles of Austin". */
  area: string
  city: string
  region: string
  country: string
  services: string[]
  /** One of PRICES (pros.ts), or ''. */
  price: string
  /** The owner has a confirmed address for quote requests. The address itself is never shown. */
  quotes: boolean
  /** In the pit.world web ring (every claimed listing is, unless the owner opts out). */
  ring: boolean
  /** In the /pros directory (an owner can take a claimed listing out; the page itself stays). */
  listed: boolean
  /** The site's RSS/Atom feed, discovered from its homepage. */
  feed: string
  /** The name only opens on Moshpit DNS (no ICANN address). */
  moshpitOnly: boolean
  claimed: boolean
  /**
   * Listed by pit.world from public information before the owner claimed it (see seed()). Shown in the
   * directory, marked as unclaimed, never routed quote requests. Claiming hands it to the owner.
   */
  seeded: boolean
  /**
   * Imported from NicheDB's public company directory (the public half of OutreachGraph: no emails or
   * phones) and never claimed. In /pros after the claimed and seeded ones; indexable only once it has
   * a real description and a category.
   */
  imported: boolean
  /** Where the listing came from: 'pit' (claimed or written by pit.world) or 'nichedb' (imported). */
  source: 'pit' | 'nichedb'
  /** Editorial order in the directory: higher first. Never sold. */
  featured: number
  /** Paid feature window; expired placements are never marked sponsored. */
  sponsoredUntil?: number | null
  /** A public license the listing was checked against, e.g. "CSLB #349328 (B - General Building)". */
  license: string
  /** When pit.world last saw that license active at the issuer. */
  licenseCheckedAt: number | null
  /** Public company directory topics attached only after an exact website-domain match. */
  researchTopics: string[]
  /** Public contact and team pointers only from this company's own site; not owner-entered. */
  publicMetadata: CompanySiteMetadata | null
  /** The NicheDB item page that attributes this public OutreachGraph directory record. */
  researchUrl: string
  /** When pit.world last refreshed the public directory record. */
  researchedAt: number | null
  /** Page views of /b/<domain> by people (crawlers and scripts are not counted). */
  views: number
  updatedAt: number | null
}

/** What pit.world writes when it lists a business itself. Public business facts only: never an email address. */
export type SeedInput = {
  domain: string
  name: string
  description?: string
  phone?: string
  address?: string
  category?: string
  area?: string
  city?: string
  region?: string
  country?: string
  services?: string[]
  links?: string[]
  license?: string
  licenseCheckedAt?: number
  featured?: number
}

export const EDIT_FIELDS = [
  'name', 'description', 'hours', 'address', 'phone', 'links', 'moshpit',
  'operator', 'company', 'companyUrl', 'category', 'area', 'city', 'region', 'country', 'services', 'price', 'ring', 'listed',
] as const

export type ListingEdit = Partial<Pick<Listing, (typeof EDIT_FIELDS)[number]>>

export type RingMember = { domain: string; name: string; description: string; moshpitOnly: boolean; feed: string; joinedAt: number }

export type Verifier = {
  txt(host: string): Promise<string[]>
  homepage(domain: string): Promise<string | null>
  /** Does the name have an ICANN address? False means it only opens on Moshpit DNS. Optional: assumed true. */
  resolves?(domain: string): Promise<boolean>
}

const LIMITS = { name: 80, description: 600, hours: 200, address: 200, phone: 40, link: 300, links: 5, moshpit: 253, company: 100, area: 160, place: 80, license: 120 }
/** Quote requests one listing will pass on: per hour, and per day. */
const QUOTE_LIMITS = { hour: 5, day: 20, siteDay: 400 }
const CONTACT_TTL_MS = 48 * 3600 * 1000
const CLAIM_TTL_MS = 7 * 24 * 3600 * 1000
const META_TTL_MS = 24 * 3600 * 1000
const IMPORT_META_TTL_MS = 30 * 24 * 3600 * 1000
const hash = (value: string) => createHash('sha256').update(value).digest('hex')

/** `https://www.Acme-Bakery.com/menu` -> `acme-bakery.com`. Hostnames only: no IPs, no single labels, no ports. */
export function normalizeDomain(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let host = input.trim().toLowerCase()
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0]!.replace(/:\d+$/, '').replace(/\.$/, '')
  host = host.replace(/^www\./, '')
  if (host.length > 253 || isIP(host)) return null
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null
  return host
}

export function clean(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : ''
}

export function cleanLinks(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\s+/) : []
  const out: string[] = []
  for (const raw of list) {
    const text = clean(raw, LIMITS.link)
    try {
      const url = new URL(text)
      if ((url.protocol === 'https:' || url.protocol === 'http:') && !out.includes(url.href)) out.push(url.href)
    } catch {}
    if (out.length >= LIMITS.links) break
  }
  return out
}

/** Title and description from a homepage's HTML. Regexes, not a parser: it only needs a few tags. */
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', szlig: 'ß', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', eacute: 'é', egrave: 'è', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', aring: 'å', oslash: 'ø', aelig: 'æ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', copy: '©', reg: '®', trade: '™' }

/** HTML character references in text read from a page: `&#229;`, `&#xE5;`, `&aring;`. Unknown names stay as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole
    }
    return NAMED[ref] ?? whole
  })
}

/** Worth a search engine's time: claimed or written by pit.world, or imported with a real description and a category. */
export function isIndexable(l: Pick<Listing, 'claimed' | 'seeded' | 'imported' | 'description' | 'category'>): boolean {
  return l.claimed || l.seeded || (l.imported && Boolean(l.description) && Boolean(l.category))
}

/** A row's facts, for the classifier. */
function classifyRow(row: { name?: string; description?: string; domain?: string; research_topics?: string }): ClassifyInput {
  let topics: string[] = []
  try {
    topics = (JSON.parse(row.research_topics ?? '[]') as unknown[]).filter((t): t is string => typeof t === 'string')
  } catch {}
  return { name: row.name ?? '', description: row.description ?? '', domain: row.domain ?? '', topics }
}

export function readMeta(html: string): { name: string; description: string } {
  const attr = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? ''
  const metas = html.match(/<meta\b[^>]*>/gi) ?? []
  const meta = (key: string) => {
    for (const tag of metas) if ([attr(tag, 'name'), attr(tag, 'property')].some((v) => v.toLowerCase() === key)) return attr(tag, 'content')
    return ''
  }
  const decode = (s: string) => decodeEntities(s).replace(/\s+/g, ' ').trim()
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''
  return {
    name: clean(decode(meta('og:site_name') || title), LIMITS.name),
    description: clean(decode(meta('description') || meta('og:description')), LIMITS.description),
  }
}

/**
 * The feed a homepage advertises with <link rel="alternate" type="application/rss+xml|atom+xml" href>,
 * resolved against the page. The first one wins; '' when there is none.
 */
export function discoverFeed(html: string, pageUrl: string): string {
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? ''
    if (!attr('rel').toLowerCase().split(/\s+/).includes('alternate')) continue
    if (!/^application\/(rss|atom)\+xml$/i.test(attr('type').trim())) continue
    try {
      const url = new URL(attr('href').replace(/&amp;/g, '&').trim(), pageUrl)
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.href.slice(0, LIMITS.link)
    } catch {}
  }
  return ''
}

/** True for addresses on the public internet; the homepage fetch never goes anywhere else. */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number) as [number, number]
    return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224)
  }
  const v6 = address.toLowerCase()
  if (v6.startsWith('::ffff:')) return isPublicAddress(v6.slice(7))
  return !(v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff'))
}

/** How a Moshpit name is reached: the registry's target, and the root its certificates chain to. */
export type MoshpitAccess = { resolve(name: string): Promise<{ nameRegistered: boolean; target?: string | null } | null>; rootPem: string }

/** A Moshpit name's homepage: connect to the registry's target, present the name as SNI and Host, trust only the Moshpit root. */
async function moshpitHomepage(name: string, access: MoshpitAccess): Promise<string | null> {
  const r = await access.resolve(name).catch(() => null)
  const target = r?.nameRegistered ? normalizeDomain(r.target ?? '') : null
  if (!target) return null
  const addresses = await lookup(target, { all: true })
  const address = addresses.find((a) => isPublicAddress(a.address))
  if (!address || !addresses.every((a) => isPublicAddress(a.address))) return null
  const { request } = await import('node:https')
  return new Promise((resolve) => {
    // threatcrush-disable-next-line js-ssrf-outbound-request  the address is the registry target's, checked public above; TLS must chain to the Moshpit root
    const req = request(
      { host: address.address, port: 443, path: '/', servername: name, ca: access.rootPem, headers: { host: name, accept: 'text/html', 'user-agent': 'pit.world listings (+https://pit.world/b)' }, timeout: 5000 },
      (res) => {
        if ((res.statusCode ?? 0) !== 200 || !String(res.headers['content-type'] ?? '').includes('html')) {
          res.resume()
          return resolve(null)
        }
        let html = ''
        res.on('error', () => resolve(html || null))
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          html += chunk
          if (html.length > 256_000) res.destroy()
        })
        res.on('end', () => resolve(html))
        res.on('close', () => resolve(html || null))
      },
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
    req.end()
  })
}

/** The real verifier: DNS TXT, and the homepage over HTTPS (public addresses only, 5 s, 256 KB, no redirects off the domain). */
export function liveVerifier(fetchImpl: typeof fetch = fetch, moshpit?: MoshpitAccess): Verifier {
  return {
    async txt(host) {
      try {
        return (await resolveTxt(host)).map((parts) => parts.join(''))
      } catch {
        return []
      }
    },
    async resolves(domain) {
      return lookup(domain).then(() => true, () => false)
    },
    async homepage(domain) {
      try {
        // Not on the old internet? Then maybe on Moshpit.
        if (moshpit && !(await lookup(domain).then(() => true, () => false))) return await moshpitHomepage(domain, moshpit)
        let url = new URL(`https://${domain}/`)
        let response: Response | null = null
        // Up to three redirects, and only to https pages on this domain or its subdomains (acme.com -> www.acme.com).
        for (let hop = 0; hop < 4; hop++) {
          const addresses = await lookup(url.hostname, { all: true })
          if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) return null
          // threatcrush-disable-next-line js-ssrf-outbound-request  host is a validated public domain (or its subdomain) whose every address was checked above
          response = await fetchImpl(url.href, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { accept: 'text/html', 'user-agent': 'pit.world listings (+https://pit.world/b)' } })
          const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
          if (!location) break
          const next = new URL(location, url)
          if (next.protocol !== 'https:' || (next.hostname !== domain && !next.hostname.endsWith(`.${domain}`))) return null
          url = next
          response = null
        }
        if (!response || !response.ok || !(response.headers.get('content-type') ?? '').includes('html')) return null
        const reader = response.body?.getReader()
        if (!reader) return null
        let html = ''
        const decoder = new TextDecoder()
        while (html.length < 256_000) {
          const { done, value } = await reader.read()
          if (done) break
          html += decoder.decode(value, { stream: true })
        }
        reader.cancel().catch(() => {})
        return html
      } catch {
        return null
      }
    },
  }
}


export type ClaimStart = { claimId: string; token: string; txtHost: string; meta: string }
export type VerifyResult = { ok: true; method: 'dns' | 'meta'; editKey: string } | { ok: false; reason: 'unknown-claim' | 'not-found' }
export type ContactResult = 'pending' | 'cleared' | 'unchanged' | 'invalid' | 'undeliverable' | 'unauthorized' | 'unavailable' | 'failed'
export type ContactStatus = 'none' | 'pending' | 'confirmed'
export type QuoteInput = { name?: unknown; email?: unknown; phone?: unknown; message?: unknown }
export type QuoteResult = 'sent' | 'invalid' | 'undeliverable' | 'unavailable' | 'limited' | 'failed'
export type DirectoryQuery = { category?: unknown; near?: unknown; q?: unknown; limit?: number; offset?: number; claimedOnly?: boolean; source?: 'pit' | 'nichedb' | '' }

/** One company read from NicheDB's directory, ready to list. */
export type ImportInput = { domain: string; name: string; category?: string; country?: string; topics?: string[]; sourceUrl: string }

/** Imported listings worth a search engine's time: a real description and a category. */
export const INDEXABLE_IMPORT = "imported_at IS NOT NULL AND claimed_at IS NULL AND seeded_at IS NULL AND directory_opt_out = 0 AND description <> '' AND category <> ''"
/** Imported, never claimed, never written by pit.world itself. */
const IMPORTED = 'imported_at IS NOT NULL AND claimed_at IS NULL AND seeded_at IS NULL AND directory_opt_out = 0'
/** Curated: claimed by the owner or written by pit.world. */
const CURATED = '(claimed_at IS NOT NULL OR seeded_at IS NOT NULL) AND directory_opt_out = 0'
/** Indexable listings in one category other than one domain: "similar businesses" (category, domain bound). */
const SIMILAR = `category = ? AND domain <> ? AND ((${CURATED}) OR (${INDEXABLE_IMPORT}))`

/**
 * Columns added after the first release. Each statement is written out whole, never assembled, so the
 * schema can only ever be what is in this file.
 */
const MIGRATIONS: Array<[string, string]> = [
  ['operator', "ALTER TABLE listings ADD COLUMN operator TEXT NOT NULL DEFAULT ''"],
  ['company', "ALTER TABLE listings ADD COLUMN company TEXT NOT NULL DEFAULT ''"],
  ['company_url', "ALTER TABLE listings ADD COLUMN company_url TEXT NOT NULL DEFAULT ''"],
  ['category', "ALTER TABLE listings ADD COLUMN category TEXT NOT NULL DEFAULT ''"],
  ['area', "ALTER TABLE listings ADD COLUMN area TEXT NOT NULL DEFAULT ''"],
  ['city', "ALTER TABLE listings ADD COLUMN city TEXT NOT NULL DEFAULT ''"],
  ['region', "ALTER TABLE listings ADD COLUMN region TEXT NOT NULL DEFAULT ''"],
  ['country', "ALTER TABLE listings ADD COLUMN country TEXT NOT NULL DEFAULT ''"],
  ['services', "ALTER TABLE listings ADD COLUMN services TEXT NOT NULL DEFAULT '[]'"],
  ['price', "ALTER TABLE listings ADD COLUMN price TEXT NOT NULL DEFAULT ''"],
  ['contact_email', "ALTER TABLE listings ADD COLUMN contact_email TEXT NOT NULL DEFAULT ''"],
  ['contact_pending', "ALTER TABLE listings ADD COLUMN contact_pending TEXT NOT NULL DEFAULT ''"],
  ['contact_token_hash', 'ALTER TABLE listings ADD COLUMN contact_token_hash TEXT'],
  ['contact_requested_at', 'ALTER TABLE listings ADD COLUMN contact_requested_at INTEGER'],
  ['ring_opt_out', 'ALTER TABLE listings ADD COLUMN ring_opt_out INTEGER NOT NULL DEFAULT 0'],
  ['ring_joined_at', 'ALTER TABLE listings ADD COLUMN ring_joined_at INTEGER'],
  ['feed_url', "ALTER TABLE listings ADD COLUMN feed_url TEXT NOT NULL DEFAULT ''"],
  ['site_checked_at', 'ALTER TABLE listings ADD COLUMN site_checked_at INTEGER'],
  ['moshpit_only', 'ALTER TABLE listings ADD COLUMN moshpit_only INTEGER NOT NULL DEFAULT 0'],
  ['seeded_at', 'ALTER TABLE listings ADD COLUMN seeded_at INTEGER'],
  ['featured', 'ALTER TABLE listings ADD COLUMN featured INTEGER NOT NULL DEFAULT 0'],
  ['featured_paid_until', 'ALTER TABLE listings ADD COLUMN featured_paid_until INTEGER'],
  ['license', "ALTER TABLE listings ADD COLUMN license TEXT NOT NULL DEFAULT ''"],
  ['license_checked_at', 'ALTER TABLE listings ADD COLUMN license_checked_at INTEGER'],
  ['research_topics', "ALTER TABLE listings ADD COLUMN research_topics TEXT NOT NULL DEFAULT '[]'"],
  ['public_metadata', "ALTER TABLE listings ADD COLUMN public_metadata TEXT NOT NULL DEFAULT ''"],
  ['research_url', "ALTER TABLE listings ADD COLUMN research_url TEXT NOT NULL DEFAULT ''"],
  ['researched_at', 'ALTER TABLE listings ADD COLUMN researched_at INTEGER'],
  ['views', 'ALTER TABLE listings ADD COLUMN views INTEGER NOT NULL DEFAULT 0'],
  ['directory_opt_out', 'ALTER TABLE listings ADD COLUMN directory_opt_out INTEGER NOT NULL DEFAULT 0'],
  ['source', "ALTER TABLE listings ADD COLUMN source TEXT NOT NULL DEFAULT ''"],
  ['imported_at', 'ALTER TABLE listings ADD COLUMN imported_at INTEGER'],
  ['quality', "ALTER TABLE listings ADD COLUMN quality INTEGER GENERATED ALWAYS AS ((description <> '') + (category <> '')) VIRTUAL"],
]

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]!)
/** A word for LIKE: % and _ are literal. */
const likeEscape = (w: string) => w.replace(/[\\%_]/g, (c) => `\\${c}`)
/** Full-text backfill: a small table is indexed at once; a big one in rowid ranges between requests. */
const FTS_SYNC_ROWS = 20_000
const FTS_CHUNK_ROWS = 1_000
const FTS_CHUNK_MS = 250
const words = (value: unknown) => clean(value, 120).toLowerCase().split(/\s+/).filter(Boolean)

export class Listings {
  /** Shared with the promotion store (src/promotion.ts), whose membership the directory orders by. */
  readonly db: Database
  /** listings_fts (trigram) is in place: search() narrows by it before its LIKE checks. */
  private fts = false
  private ftsSyncRows: number
  private mailer: Mailer | null
  private mx: MxLookup
  private site: string

  constructor(
    path: string,
    private verifier: Verifier = liveVerifier(),
    private now = () => Date.now(),
    options: { mailer?: Mailer | null; mx?: MxLookup; site?: string; ftsSyncRows?: number } = {},
  ) {
    this.ftsSyncRows = options.ftsSyncRows ?? FTS_SYNC_ROWS
    this.mailer = options.mailer ?? null
    this.mx = options.mx ?? dnsMx
    this.site = options.site ?? 'https://pit.world'
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new Database(path, { create: true })
    this.db.run('PRAGMA journal_mode = WAL')
    this.db.run(`CREATE TABLE IF NOT EXISTS listings (
      domain TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      hours TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
      links TEXT NOT NULL DEFAULT '[]', moshpit TEXT NOT NULL DEFAULT '',
      edit_key_hash TEXT, claimed_at INTEGER, updated_at INTEGER, meta_at INTEGER)`)
    this.db.run('CREATE TABLE IF NOT EXISTS claims (id TEXT PRIMARY KEY, domain TEXT NOT NULL, token TEXT NOT NULL, created_at INTEGER NOT NULL)')
    // table_xinfo, not table_info: table_info hides generated columns (quality), so a
    // reboot re-ran the ADD COLUMN and crash-looped on "duplicate column name" (2026-11-02).
    const have = new Set((this.db.query('PRAGMA table_xinfo(listings)').all() as Array<{ name: string }>).map((c) => c.name))
    for (const [column, statement] of MIGRATIONS) if (!have.has(column)) this.db.run(statement)
    this.fts = this.ensureFts()
    // Listings claimed before the ring existed join it in the order they were claimed.
    this.db.run('UPDATE listings SET ring_joined_at = claimed_at WHERE claimed_at IS NOT NULL AND ring_joined_at IS NULL')
    // Quote requests are counted, never kept: a domain and a time, so the per-listing limit survives a restart.
    this.db.run('CREATE TABLE IF NOT EXISTS quote_log (domain TEXT NOT NULL, at INTEGER NOT NULL)')
    this.db.run('CREATE INDEX IF NOT EXISTS quote_log_domain_at ON quote_log (domain, at)')
    // Imported listings are read a page at a time in SQL (there can be hundreds of thousands): best first, then by domain.
    this.db.run(`CREATE INDEX IF NOT EXISTS listings_imported ON listings (quality DESC, domain) WHERE ${IMPORTED}`)
    this.db.run(`CREATE INDEX IF NOT EXISTS listings_imported_category ON listings (category, quality DESC, domain) WHERE ${IMPORTED}`)
    // "Similar businesses" on a listing page walks its category by domain.
    this.db.run('CREATE INDEX IF NOT EXISTS listings_category_domain ON listings (category, domain)')
    this.db.run('CREATE TABLE IF NOT EXISTS import_state (source TEXT PRIMARY KEY, cursor TEXT, updated_at INTEGER NOT NULL)')
    ensurePromotionSchema(this.db)
  }

  /** Told when a listing is claimed, edited, written by pit.world or becomes worth indexing (IndexNow, src/indexnow.ts). */
  private changed: ((domain: string) => void) | null = null
  onChange(fn: ((domain: string) => void) | null): void {
    this.changed = fn
  }
  private notify(domain: string): void {
    try {
      this.changed?.(domain)
    } catch {}
  }

  /** Domains that never get a business listing: sites filed under Adult (18+) in the directory (src/directory-sites.ts). */
  private blocked: ((domain: string) => boolean) | null = null
  setBlocked(fn: ((domain: string) => boolean) | null): void {
    this.blocked = fn
  }

  /** Bounded places each listing moves on its anonymous votes (src/votes.ts); unset means editorial order only. */
  private voteMoves: ((domains: string[]) => Map<string, number>) | null = null
  setVoteMoves(fn: ((domains: string[]) => Map<string, number>) | null): void {
    this.voteMoves = fn
  }

  /** Quote requests need somewhere to send from. */
  get mailEnabled(): boolean {
    return this.mailer !== null
  }

  private row(domain: string): any {
    return this.db.query('SELECT * FROM listings WHERE domain = ?').get(domain)
  }

  private toListing(row: any, domain: string): Listing {
    return {
      domain,
      name: row?.name ?? '',
      description: row?.description ?? '',
      hours: row?.hours ?? '',
      address: row?.address ?? '',
      phone: row?.phone ?? '',
      links: row ? JSON.parse(row.links) : [],
      moshpit: row?.moshpit ?? '',
      operator: row?.operator ?? '',
      company: row?.company ?? '',
      companyUrl: row?.company_url ?? '',
      category: row?.category ?? '',
      area: row?.area ?? '',
      city: row?.city ?? '',
      region: row?.region ?? '',
      country: row?.country ?? '',
      services: row?.services ? JSON.parse(row.services) : [],
      price: row?.price ?? '',
      quotes: Boolean(row?.claimed_at && row?.contact_email),
      ring: Boolean(row?.claimed_at && !row?.ring_opt_out && ringEligible(domain, Boolean(row?.moshpit_only))),
      listed: Boolean((row?.claimed_at || row?.seeded_at || row?.imported_at) && !row?.directory_opt_out),
      feed: row?.feed_url ?? '',
      moshpitOnly: Boolean(row?.moshpit_only),
      claimed: Boolean(row?.claimed_at),
      seeded: Boolean(row?.seeded_at && !row?.claimed_at),
      imported: Boolean(row?.imported_at && !row?.claimed_at && !row?.seeded_at),
      source: row?.imported_at && !row?.claimed_at && !row?.seeded_at ? 'nichedb' : 'pit',
      featured: row?.featured ?? 0,
      sponsoredUntil: (row?.featured_paid_until ?? 0) > this.now() ? row.featured_paid_until : null,
      license: row?.license ?? '',
      licenseCheckedAt: row?.license_checked_at ?? null,
      researchTopics: row?.research_topics ? JSON.parse(row.research_topics) : [],
      publicMetadata: row?.seeded_at && !row?.claimed_at && row?.public_metadata ? JSON.parse(row.public_metadata) as CompanySiteMetadata : null,
      researchUrl: row?.research_url ?? '',
      researchedAt: row?.researched_at ?? null,
      views: row?.views ?? 0,
      updatedAt: row?.updated_at ?? null,
    }
  }

  /** A claimed listing as its owner wrote it; otherwise what the homepage says, refreshed once a day. */
  async get(input: unknown, options: { fetchMeta?: boolean } = {}): Promise<Listing | null> {
    const domain = normalizeDomain(input)
    if (!domain || this.blocked?.(domain)) return null
    let row = this.row(domain)
    // A listing pit.world wrote itself keeps what it wrote; only bare unclaimed ones follow the homepage.
    // An imported one reads its homepage once (then monthly) for a description: hundreds of thousands
    // of them must not each cost a fetch a day.
    const ttl = row?.imported_at ? IMPORT_META_TTL_MS : META_TTL_MS
    const stale = !row || (!row.claimed_at && !row.seeded_at && (row.meta_at ?? 0) < this.now() - ttl)
    if (stale && options.fetchMeta !== false) {
      const html = await this.verifier.homepage(domain)
      if (html && row?.imported_at) {
        this.describeImported(row, readMeta(html))
        row = this.row(domain)
      } else if (html) {
        const meta = readMeta(html)
        if (row) this.db.run('UPDATE listings SET name = ?, description = ?, meta_at = ? WHERE domain = ? AND claimed_at IS NULL AND seeded_at IS NULL', [meta.name, meta.description, this.now(), domain])
        else this.db.run('INSERT INTO listings (domain, name, description, meta_at) VALUES (?, ?, ?, ?)', [domain, meta.name, meta.description, this.now()])
        row = this.row(domain)
      }
    }
    return this.toListing(row, domain)
  }

  /**
   * Write what an imported listing's homepage says about itself, then file it again from those words.
   * The name stays as imported unless it is empty or is a podcast's title rather than the business's
   * (NicheDB found many companies through their shows). Tells the change hook when the listing has
   * just become worth indexing.
   */
  private describeImported(row: any, meta: { name: string; description: string }): void {
    const before = Boolean(row.description) && Boolean(row.category)
    const topics = classifyRow(row).topics ?? []
    const podcastName = /podcast/i.test(topics[0] ?? '') || /\bpodcast\b/i.test(row.name ?? '')
    const name = meta.name && (!row.name || podcastName) ? meta.name : row.name || meta.name
    const description = meta.description
    const category = classifyBusiness({ name, description, domain: row.domain, topics }) || row.category || ''
    this.db.run('UPDATE listings SET name = ?, description = ?, category = ?, meta_at = ? WHERE domain = ? AND claimed_at IS NULL AND seeded_at IS NULL',
      [name, description, category, this.now(), row.domain])
    this.counts = null
    if (!before && description && category) this.notify(row.domain)
  }

  /**
   * Read the homepages of imported listings that have never been read (most have only a name until
   * someone opens the page), a batch at a time, so they get a description and a category from their
   * own words. A site that does not answer is marked read too, and tried again on its next page view
   * after the monthly refresh. Returns how many were read and how many answered.
   */
  async describeBacklog(limit = 100, concurrency = 4): Promise<{ checked: number; described: number }> {
    const rows = this.db.query(`SELECT * FROM listings WHERE ${IMPORTED} AND meta_at IS NULL ORDER BY (category <> '') DESC, domain LIMIT ?`).all(limit) as any[]
    let described = 0
    let next = 0
    await Promise.all(Array.from({ length: Math.max(1, Math.min(16, concurrency)) }, async () => {
      while (next < rows.length) {
        const row = rows[next++]!
        const html = await this.verifier.homepage(row.domain).catch(() => null)
        if (html) {
          this.describeImported(row, readMeta(html))
          described++
        } else this.db.run('UPDATE listings SET meta_at = ? WHERE domain = ? AND meta_at IS NULL', [this.now(), row.domain])
      }
    }))
    return { checked: rows.length, described }
  }

  /** How many imported listings have never had their homepage read. */
  describeRemaining(): number {
    return (this.db.query(`SELECT COUNT(*) AS n FROM listings WHERE ${IMPORTED} AND meta_at IS NULL`).get() as { n: number }).n
  }

  /**
   * Once per version: imported listings named after a podcast are read again (their homepage gives the
   * business's own name), and stored descriptions still holding character references are decoded.
   */
  repairImported(version: string): { requeued: number; decoded: number } {
    const key = 'repair'
    if (this.importCursor(key) === version) return { requeued: 0, decoded: 0 }
    const requeued = this.db.run(`UPDATE listings SET meta_at = NULL WHERE ${IMPORTED} AND meta_at IS NOT NULL AND (json_extract(research_topics, '$[0]') LIKE '%podcast%' OR lower(name) LIKE '%podcast%')`).changes
    const rows = this.db.query(`SELECT domain, name, description FROM listings WHERE ${IMPORTED} AND (description LIKE '%&%;%' OR name LIKE '%&%;%')`).all() as Array<{ domain: string; name: string; description: string }>
    const update = this.db.prepare(`UPDATE listings SET name = ?, description = ? WHERE domain = ? AND ${IMPORTED}`)
    let decoded = 0
    this.db.transaction(() => {
      for (const r of rows) {
        const name = clean(decodeEntities(r.name), LIMITS.name)
        const description = clean(decodeEntities(r.description), LIMITS.description)
        if (name !== r.name || description !== r.description) decoded += update.run(name, description, r.domain).changes
      }
    })()
    this.setImportCursor(key, version)
    return { requeued, decoded }
  }

  /**
   * Other listings in the same category for a listing page's "similar businesses": the next ones by
   * domain, wrapping around, so every indexable listing is linked from its neighbours. Same city first
   * when the listing has one. Indexable listings only.
   */
  similar(input: unknown, n = 6): Listing[] {
    const domain = normalizeDomain(input)
    const row = domain ? this.row(domain) : null
    if (!domain || !row?.category) return []
    const out: any[] = []
    const seen = new Set<string>()
    const take = (rows: any[]) => {
      for (const r of rows) {
        if (out.length >= n || seen.has(r.domain)) continue
        seen.add(r.domain)
        out.push(r)
      }
    }
    // SIMILAR is a fixed module constant; every value is a bound parameter.
    // threatcrush-disable-next-line sql-template-interpolation  fixed constant, values bound
    const byCity = this.db.query(`SELECT * FROM listings WHERE ${SIMILAR} AND city = ? ORDER BY domain > ? DESC, domain LIMIT ?`)
    // threatcrush-disable-next-line sql-template-interpolation  fixed constant, values bound
    const after = this.db.query(`SELECT * FROM listings WHERE ${SIMILAR} AND domain > ? ORDER BY domain LIMIT ?`)
    // threatcrush-disable-next-line sql-template-interpolation  fixed constant, values bound
    const before = this.db.query(`SELECT * FROM listings WHERE ${SIMILAR} AND domain < ? ORDER BY domain LIMIT ?`)
    if (row.city) take(byCity.all(row.category, domain, row.city, domain, n) as any[])
    if (out.length < n) take(after.all(row.category, domain, domain, n) as any[])
    if (out.length < n) take(before.all(row.category, domain, domain, n) as any[])
    return out.map((r) => this.toListing(r, r.domain))
  }

  /** A listing that is in the directory, without touching the network; null otherwise. */
  toPublic(input: unknown): Listing | null {
    const domain = normalizeDomain(input)
    const row = domain ? this.row(domain) : null
    return row && (row.claimed_at || row.seeded_at || row.imported_at) && !row.directory_opt_out ? this.toListing(row, domain!) : null
  }

  /** Claimed listings only, without touching the network: the search results card. */
  claimedOnly(input: unknown): Listing | null {
    const domain = normalizeDomain(input)
    if (!domain) return null
    const row = this.row(domain)
    return row?.claimed_at ? this.toListing(row, domain) : null
  }

  /** Start a claim: the token goes in a TXT record at _pit-verify.<domain>, or in a meta tag on the homepage. */
  startClaim(input: unknown): ClaimStart | null {
    const domain = normalizeDomain(input)
    if (!domain || this.blocked?.(domain)) return null
    this.db.run('DELETE FROM claims WHERE created_at < ?', [this.now() - CLAIM_TTL_MS])
    const claimId = randomBytes(12).toString('base64url')
    const token = `pit-verify=${randomBytes(16).toString('hex')}`
    this.db.run('INSERT INTO claims (id, domain, token, created_at) VALUES (?, ?, ?, ?)', [claimId, domain, token, this.now()])
    return { claimId, token, txtHost: `_pit-verify.${domain}`, meta: `<meta name="pit-verify" content="${token.slice('pit-verify='.length)}">` }
  }

  claimFor(claimId: unknown): { domain: string; token: string } | null {
    if (typeof claimId !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(claimId)) return null
    const row = this.db.query('SELECT domain, token, created_at FROM claims WHERE id = ?').get(claimId) as { domain: string; token: string; created_at: number } | null
    return row && row.created_at >= this.now() - CLAIM_TTL_MS ? { domain: row.domain, token: row.token } : null
  }

  /** Check the TXT record, then the meta tag. Success hands out a new edit key; any earlier key stops working. */
  async verify(claimId: unknown): Promise<VerifyResult> {
    this.counts = null
    const claim = this.claimFor(claimId)
    if (!claim) return { ok: false, reason: 'unknown-claim' }
    const value = claim.token.slice('pit-verify='.length)
    let method: 'dns' | 'meta' | null = null
    let html: string | null = null
    if ((await this.verifier.txt(`_pit-verify.${claim.domain}`)).some((t) => t.trim() === claim.token || t.trim() === value)) method = 'dns'
    else {
      html = await this.verifier.homepage(claim.domain)
      const tags = html?.match(/<meta\b[^>]*>/gi) ?? []
      if (tags.some((tag) => /name\s*=\s*["']pit-verify["']/i.test(tag) && new RegExp(`content\\s*=\\s*["']${value}["']`, 'i').test(tag))) method = 'meta'
    }
    if (!method) return { ok: false, reason: 'not-found' }
    const editKey = `pitk_${randomBytes(24).toString('base64url')}`
    if (!this.row(claim.domain)) this.db.run('INSERT INTO listings (domain) VALUES (?)', [claim.domain])
    // Claiming joins the ring; a re-claim keeps the place it already had.
    this.db.run('UPDATE listings SET edit_key_hash = ?, claimed_at = ?, updated_at = ?, ring_joined_at = COALESCE(ring_joined_at, ?) WHERE domain = ?', [
      hash(editKey), this.now(), this.now(), this.now(), claim.domain,
    ])
    this.db.run('DELETE FROM claims WHERE domain = ?', [claim.domain])
    await this.checkSite(claim.domain, html).catch(() => {})
    this.notify(claim.domain)
    return { ok: true, method, editKey }
  }

  authorized(input: unknown, editKey: unknown): boolean {
    const domain = normalizeDomain(input)
    if (!domain || typeof editKey !== 'string' || !editKey) return false
    const stored = this.row(domain)?.edit_key_hash as string | undefined
    if (!stored) return false
    const a = Buffer.from(stored)
    const b = Buffer.from(hash(editKey))
    return a.length === b.length && timingSafeEqual(a, b)
  }

  /** Owner edits. Every field is trimmed, length-capped and stripped of control characters; links must be http(s). */
  edit(input: unknown, editKey: unknown, changes: ListingEdit, isMoshpitName: (name: string) => boolean): Listing | null {
    this.counts = null
    const domain = normalizeDomain(input)
    if (!domain || !this.authorized(domain, editKey)) return null
    const current = this.toListing(this.row(domain), domain)
    const pick = <K extends keyof ListingEdit>(key: K, fix: (v: unknown) => Listing[K]): Listing[K] => (changes[key] !== undefined ? fix(changes[key]) : current[key])
    const next = {
      name: pick('name', (v) => clean(v, LIMITS.name)),
      description: pick('description', (v) => clean(v, LIMITS.description)),
      hours: pick('hours', (v) => clean(v, LIMITS.hours)),
      address: pick('address', (v) => clean(v, LIMITS.address)),
      phone: pick('phone', (v) => clean(v, LIMITS.phone)),
      links: pick('links', (v) => cleanLinks(v)),
      moshpit: pick('moshpit', (v) => clean(v, LIMITS.moshpit).toLowerCase()),
      operator: pick('operator', (v) => normalizeOperator(v) ?? ''),
      company: pick('company', (v) => clean(v, LIMITS.company)),
      companyUrl: pick('companyUrl', (v) => normalizeWebUrl(v) ?? ''),
      category: pick('category', (v) => categoryOf(v)?.slug ?? ''),
      area: pick('area', (v) => clean(v, LIMITS.area)),
      city: pick('city', (v) => clean(v, LIMITS.place)),
      region: pick('region', (v) => clean(v, LIMITS.place)),
      country: pick('country', (v) => clean(v, LIMITS.place)),
      services: pick('services', (v) => cleanServices(v)),
      price: pick('price', (v) => (PRICES.some((p) => p.slug === v) ? String(v) : '')),
      ring: pick('ring', (v) => v !== false && v !== 'out' && v !== 'false' && v !== '0'),
      listed: pick('listed', (v) => v !== false && v !== 'out' && v !== 'false' && v !== '0'),
    }
    if (next.moshpit && !isMoshpitName(next.moshpit)) next.moshpit = ''
    this.db.run(
      'UPDATE listings SET name = ?, description = ?, hours = ?, address = ?, phone = ?, links = ?, moshpit = ?, operator = ?, company = ?, company_url = ?, category = ?, area = ?, city = ?, region = ?, country = ?, services = ?, price = ?, ring_opt_out = ?, directory_opt_out = ?, updated_at = ? WHERE domain = ?',
      [
        next.name, next.description, next.hours, next.address, next.phone, JSON.stringify(next.links), next.moshpit,
        next.operator, next.company, next.companyUrl, next.category, next.area, next.city, next.region, next.country, JSON.stringify(next.services), next.price,
        next.ring ? 0 : 1, next.listed ? 0 : 1, this.now(), domain,
      ],
    )
    this.notify(domain)
    return this.toListing(this.row(domain), domain)
  }

  /** Whether quote requests have somewhere to go, without saying where. Owners only. */
  contactStatus(input: unknown, editKey: unknown): ContactStatus | null {
    const domain = normalizeDomain(input)
    if (!domain || !this.authorized(domain, editKey)) return null
    const row = this.row(domain)
    if (row.contact_pending && (row.contact_requested_at ?? 0) >= this.now() - CONTACT_TTL_MS) return 'pending'
    return row.contact_email ? 'confirmed' : 'none'
  }

  /**
   * Set (or clear, with '') the private address quote requests are sent to. A new address only takes
   * effect when someone clicks the link mailed to it, so a listing can never point pit.world's mail at
   * an inbox that did not ask for it.
   */
  async setContact(input: unknown, editKey: unknown, email: unknown): Promise<ContactResult> {
    const domain = normalizeDomain(input)
    if (!domain || !this.authorized(domain, editKey)) return 'unauthorized'
    if (email === '' || email === null) {
      this.db.run("UPDATE listings SET contact_email = '', contact_pending = '', contact_token_hash = NULL WHERE domain = ?", [domain])
      return 'cleared'
    }
    const address = normalizeEmail(email)
    if (!address) return 'invalid'
    const row = this.row(domain)
    if (address === row.contact_email) return 'unchanged'
    if (!this.mailer) return 'unavailable'
    if (!(await this.mx(address.split('@')[1]!))) return 'undeliverable'
    const token = randomBytes(24).toString('base64url')
    this.db.run('UPDATE listings SET contact_pending = ?, contact_token_hash = ?, contact_requested_at = ? WHERE domain = ?', [address, hash(token), this.now(), domain])
    const link = `${this.site}/b/${encodeURIComponent(domain)}/contact?t=${token}`
    try {
      await this.mailer({
        to: address,
        subject: `Confirm quote requests for ${domain} on pit.world`,
        text: `The owner of the ${domain} listing on pit.world asked for quote requests to be sent to this address.\n\nConfirm: ${link}\n\nThe address is never shown on the listing. If this wasn't you, ignore this email and nothing will be sent here.`,
        html: `<p>The owner of the <b>${escHtml(domain)}</b> listing on pit.world asked for quote requests to be sent to this address.</p><p><a href="${escHtml(link)}">Confirm this address</a></p><p>The address is never shown on the listing. If this wasn't you, ignore this email and nothing will be sent here.</p>`,
      })
      return 'pending'
    } catch {
      this.db.run("UPDATE listings SET contact_pending = '', contact_token_hash = NULL WHERE domain = ?", [domain])
      return 'failed'
    }
  }

  /** The link in the confirmation email. */
  confirmContact(input: unknown, token: unknown): boolean {
    const domain = normalizeDomain(input)
    if (!domain || typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return false
    const row = this.row(domain)
    if (!row?.contact_pending || !row.contact_token_hash || (row.contact_requested_at ?? 0) < this.now() - CONTACT_TTL_MS) return false
    const a = Buffer.from(String(row.contact_token_hash))
    const b = Buffer.from(hash(token))
    if (a.length !== b.length || !timingSafeEqual(a, b)) return false
    this.db.run("UPDATE listings SET contact_email = contact_pending, contact_pending = '', contact_token_hash = NULL, updated_at = ? WHERE domain = ?", [this.now(), domain])
    return true
  }

  /**
   * One quote request, to one listing, from one person. The listing's address is never revealed: the mail
   * goes from pit.world with the sender's address as Reply-To. Limits per listing (hourly, daily) and for
   * the whole site; per-visitor limits are the caller's (see listings-routes). Nothing about the request
   * is stored beyond the time it was sent.
   */
  async requestQuote(input: unknown, form: QuoteInput): Promise<QuoteResult> {
    const domain = normalizeDomain(input)
    const row = domain ? this.row(domain) : null
    if (!domain || !row?.claimed_at || !row.contact_email || !this.mailer) return 'unavailable'
    const name = clean(form.name, 80)
    const email = normalizeEmail(form.email)
    const phone = clean(form.phone, 40)
    const message = clean(typeof form.message === 'string' ? form.message.replace(/\r\n?/g, '\n') : form.message, 3000)
    if (!name || !email || message.length < 10) return 'invalid'
    // A message that is mostly links is an advert, not a request for a quote.
    if ((message.match(/https?:\/\//gi) ?? []).length > 3) return 'invalid'
    const now = this.now()
    this.db.run('DELETE FROM quote_log WHERE at < ?', [now - 24 * 3600 * 1000])
    const hourCount = (this.db.query('SELECT COUNT(*) AS n FROM quote_log WHERE domain = ? AND at >= ?').get(domain, now - 3600 * 1000) as { n: number }).n
    const dayCount = (this.db.query('SELECT COUNT(*) AS n FROM quote_log WHERE domain = ?').get(domain) as { n: number }).n
    const siteCount = (this.db.query('SELECT COUNT(*) AS n FROM quote_log').get() as { n: number }).n
    if (hourCount >= QUOTE_LIMITS.hour || dayCount >= QUOTE_LIMITS.day || siteCount >= QUOTE_LIMITS.siteDay) return 'limited'
    if (!(await this.mx(email.split('@')[1]!))) return 'undeliverable'
    this.db.run('INSERT INTO quote_log (domain, at) VALUES (?, ?)', [domain, now])
    const title = row.name || domain
    const page = `${this.site}/b/${encodeURIComponent(domain)}`
    try {
      await this.mailer({
        to: row.contact_email,
        replyTo: email,
        subject: `Quote request for ${title} from ${name}`,
        text: `${name} <${email}>${phone ? `, ${phone}` : ''} sent this through your pit.world listing (${page}):\n\n${message}\n\n--\nReply to this email to answer ${name} directly. pit.world did not share your address with them, and keeps no copy of this message.`,
        html: `<p><b>${escHtml(name)}</b> &lt;${escHtml(email)}&gt;${phone ? `, ${escHtml(phone)}` : ''} sent this through your <a href="${escHtml(page)}">pit.world listing</a>:</p><blockquote style="white-space:pre-wrap">${escHtml(message)}</blockquote><p style="color:#666">Reply to this email to answer ${escHtml(name)} directly. pit.world did not share your address with them, and keeps no copy of this message.</p>`,
      })
      return 'sent'
    } catch {
      return 'failed'
    }
  }

  /** Claimed listings for the directory, newest edits first. Text matching is every word, anywhere. */
  directory(query: DirectoryQuery = {}): { total: number; listings: Listing[] } {
    const category = categoryOf(query.category)?.slug ?? ''
    const near = words(query.near)
    const terms = words(query.q)
    // Businesses a running promotion campaign features come first (in the campaign's order, then featured,
    // then by name); then featured (an editorial pick, never paid), owner-verified listings by latest edit,
    // and the ones pit.world listed itself. Filters below keep this order and pagination slices after them,
    // so every page, the API and the mobile view agree. claimedOnly leaves seeded ones out (the feed of claims).
    const wantCurated = query.source !== 'nichedb'
    const wantImported = !query.claimedOnly && query.source !== 'pit'
    const rows = !wantCurated ? [] : this.db
      .query(
        query.claimedOnly
          ? 'SELECT * FROM listings WHERE claimed_at IS NOT NULL ORDER BY updated_at DESC'
          : `SELECT *, (SELECT MIN(COALESCE(m.display_order, 1000000)) FROM promo_members m JOIN promo_campaigns pc ON pc.id = m.campaign_id
                       WHERE m.domain = listings.domain AND m.priority = 1 AND m.state = 'verified' AND pc.state IN ('active', 'paused')) AS promo_rank
             FROM listings WHERE ${CURATED}
             ORDER BY CASE WHEN featured_paid_until > ? THEN 0 ELSE 1 END, promo_rank IS NULL, promo_rank, featured DESC, CASE WHEN promo_rank IS NULL THEN '' ELSE lower(name) END, claimed_at IS NULL, updated_at DESC, domain`,
      )
      .all(...(query.claimedOnly ? [] : [this.now()])) as any[]
    // Votes nudge only the editorial tail: paid placements and campaign members keep their places.
    if (!query.claimedOnly && this.voteMoves) {
      const now = this.now()
      const firstFree = rows.findIndex((r) => !(Number(r.featured_paid_until ?? 0) > now) && r.promo_rank == null)
      if (firstFree >= 0) {
        const tail = rows.slice(firstFree)
        const moves = this.voteMoves(tail.map((r) => r.domain))
        if (moves.size) rows.splice(firstFree, tail.length, ...applyMoves(tail, (r) => moves.get(r.domain) ?? 0))
      }
    }
    const matched = rows
      .map((row) => this.toListing(row, row.domain))
      .filter((l) => !category || l.category === category)
      .filter((l) => {
        if (!near.length) return true
        const place = [l.area, l.city, l.region, l.country, l.address].join(' ').toLowerCase()
        return near.every((w) => place.includes(w))
      })
      .filter((l) => {
        if (!terms.length) return true
        const text = [l.domain, l.name, l.description, l.company, l.services.join(' '), l.researchTopics.join(' '), categoryOf(l.category)?.label ?? ''].join(' ').toLowerCase()
        return terms.every((w) => text.includes(w))
      })
    const offset = Math.max(0, Math.trunc(query.offset ?? 0))
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 20)))
    const page = matched.slice(offset, offset + limit)
    if (!wantImported) return { total: matched.length, listings: page }
    // Imported listings follow every curated one. There can be hundreds of thousands, so they are
    // filtered, counted and paged in SQL, never loaded whole.
    const where = [IMPORTED]
    const args: Array<string | number> = []
    if (category) {
      where.push('category = ?')
      args.push(category)
    }
    for (const w of near) {
      where.push("lower(area || ' ' || city || ' ' || region || ' ' || country || ' ' || address) LIKE ? ESCAPE '\\'")
      args.push(`%${likeEscape(w)}%`)
    }
    // Trigram index first (words of 3+ characters; shorter ones cannot use it): it picks the few
    // candidate rows, and the LIKE checks below keep the exact meaning on just those.
    const indexed = this.fts ? terms.filter((w) => [...w].length >= 3) : []
    if (indexed.length) {
      where.push('rowid IN (SELECT rowid FROM listings_fts WHERE listings_fts MATCH ?)')
      args.push(indexed.map((w) => `"${w.replace(/"/g, '""')}"`).join(' AND '))
    }
    for (const w of terms) {
      where.push("lower(domain || ' ' || name || ' ' || description || ' ' || research_topics) LIKE ? ESCAPE '\\'")
      args.push(`%${likeEscape(w)}%`)
    }
    const sql = where.join(' AND ')
    const importedTotal = (this.db.query(`SELECT COUNT(*) AS n FROM listings WHERE ${sql}`).get(...args) as { n: number }).n
    const room = limit - page.length
    if (room > 0 && importedTotal) {
      const skip = Math.max(0, offset - matched.length)
      let tail = this.db
        .query(`SELECT * FROM listings WHERE ${sql} ORDER BY quality DESC, domain LIMIT ? OFFSET ?`)
        .all(...args, room, skip) as any[]
      // Votes nudge imported listings too, within the page they are read on (never past a curated one).
      if (this.voteMoves && tail.length) {
        const moves = this.voteMoves(tail.map((r) => r.domain))
        if (moves.size) tail = applyMoves(tail, (r) => moves.get(r.domain) ?? 0)
      }
      page.push(...tail.map((row) => this.toListing(row, row.domain)))
    }
    return { total: matched.length + importedTotal, listings: page }
  }

  /**
   * A trigram full-text index over the text directory() matches words in. Without it every search
   * with words ran LIKE '%word%' over every imported listing (440k rows): a full table scan on
   * the server's only thread, 13 s when the file was out of the page cache, and every relayed
   * Moshpit name stalled behind it (2026-12-12). External content: the index holds no copy of
   * the text; triggers keep it in step with every insert, update and delete of the table.
   *
   * Built in the background: on the live table one 'rebuild' blocked for minutes under I/O
   * pressure, long enough for the liveness watchdog to restart the server mid-build, forever.
   * Rows up to `bound` (the highest rowid when the index was made) are copied in small rowid
   * ranges; `cursor` is how far that got. Triggers maintain only rows already in the index's
   * range (rowid <= cursor, or > bound: inserted after the index was made), so a row is never
   * indexed twice or deleted from the index before it was added. Search uses the index once
   * cursor reaches bound.
   */
  private ensureFts(): boolean {
    try {
      const exists = this.db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'listings_fts'").get()
      if (!exists) {
        this.db.transaction(() => {
          this.db.run(
            "CREATE VIRTUAL TABLE listings_fts USING fts5(domain, name, description, research_topics, content='listings', content_rowid='rowid', tokenize='trigram')",
          )
          this.db.run('CREATE TABLE IF NOT EXISTS listings_fts_state (k TEXT PRIMARY KEY, v INTEGER NOT NULL)')
          this.db.run("INSERT OR REPLACE INTO listings_fts_state (k, v) VALUES ('bound', (SELECT COALESCE(MAX(rowid), 0) FROM listings)), ('cursor', 0)")
        })()
      }
      // A row is in the index's range once the backfill passed it (<= cursor) or if it came after (> bound).
      this.db.run(`CREATE TRIGGER IF NOT EXISTS listings_fts_ai AFTER INSERT ON listings
        WHEN new.rowid > (SELECT v FROM listings_fts_state WHERE k = 'bound') OR new.rowid <= (SELECT v FROM listings_fts_state WHERE k = 'cursor')
        BEGIN
          INSERT INTO listings_fts(rowid, domain, name, description, research_topics) VALUES (new.rowid, new.domain, new.name, new.description, new.research_topics);
        END`)
      this.db.run(`CREATE TRIGGER IF NOT EXISTS listings_fts_ad AFTER DELETE ON listings
        WHEN old.rowid > (SELECT v FROM listings_fts_state WHERE k = 'bound') OR old.rowid <= (SELECT v FROM listings_fts_state WHERE k = 'cursor')
        BEGIN
          INSERT INTO listings_fts(listings_fts, rowid, domain, name, description, research_topics) VALUES ('delete', old.rowid, old.domain, old.name, old.description, old.research_topics);
        END`)
      this.db.run(`CREATE TRIGGER IF NOT EXISTS listings_fts_au AFTER UPDATE OF domain, name, description, research_topics ON listings
        WHEN old.rowid > (SELECT v FROM listings_fts_state WHERE k = 'bound') OR old.rowid <= (SELECT v FROM listings_fts_state WHERE k = 'cursor')
        BEGIN
          INSERT INTO listings_fts(listings_fts, rowid, domain, name, description, research_topics) VALUES ('delete', old.rowid, old.domain, old.name, old.description, old.research_topics);
          INSERT INTO listings_fts(rowid, domain, name, description, research_topics) VALUES (new.rowid, new.domain, new.name, new.description, new.research_topics);
        END`)
      const bound = (this.db.query("SELECT v FROM listings_fts_state WHERE k = 'bound'").get() as { v: number } | null)?.v ?? 0
      if (bound <= this.ftsSyncRows) return this.backfillFts(bound)
      this.scheduleFtsBackfill()
      return false
    } catch (err) {
      // An SQLite without FTS5 trigram (older than 3.34) still searches, by the slow LIKE scan.
      console.error(`listings: no full-text index, searching by scan: ${(err as Error).message}`)
      return false
    }
  }

  /** Index up to `rows` more rowids of the backlog in one transaction; true once nothing is left. */
  private backfillFts(rows: number): boolean {
    const state = this.db.query('SELECT k, v FROM listings_fts_state').all() as Array<{ k: string; v: number }>
    const get = (k: string) => state.find((r) => r.k === k)?.v ?? 0
    const bound = get('bound')
    const cursor = get('cursor')
    if (cursor >= bound) return true
    const next = Math.min(bound, cursor + rows)
    this.db.transaction(() => {
      this.db.run(
        'INSERT INTO listings_fts(rowid, domain, name, description, research_topics) SELECT rowid, domain, name, description, research_topics FROM listings WHERE rowid > ? AND rowid <= ?',
        [cursor, next],
      )
      this.db.run("UPDATE listings_fts_state SET v = ? WHERE k = 'cursor'", [next])
    })()
    return next >= bound
  }

  private scheduleFtsBackfill(): void {
    const started = this.now()
    const timer = setInterval(() => {
      try {
        if (!this.backfillFts(FTS_CHUNK_ROWS)) return
        clearInterval(timer)
        this.fts = true
        console.log(`listings: full-text index ready in ${Math.round((this.now() - started) / 1000)} s`)
      } catch (err) {
        clearInterval(timer)
        console.error(`listings: full-text index backfill stopped, searching by scan: ${(err as Error).message}`)
      }
    }, FTS_CHUNK_MS)
    ;(timer as { unref?: () => void }).unref?.()
  }

  /** How many directory listings (claimed or listed by pit.world) each category has. */
  private counts: { at: number; value: Record<string, number> } | null = null
  categoryCounts(): Record<string, number> {
    // A scan over every imported listing: kept for a minute, every /pros page shows it.
    if (this.counts && this.counts.at > this.now() - 60_000) return this.counts.value
    const rows = this.db.query(`SELECT category, COUNT(*) AS n FROM listings WHERE ((${CURATED}) OR (${IMPORTED})) AND category <> '' GROUP BY category`).all() as Array<{ category: string; n: number }>
    const value = Object.fromEntries(rows.map((r) => [r.category, r.n]))
    this.counts = { at: this.now(), value }
    return value
  }

  /** The pit.world web ring: every claimed *.pit.world or Moshpit listing that has not opted out, in the order they joined. */
  ringMembers(): RingMember[] {
    const rows = this.db
      .query(`SELECT domain, name, description, moshpit_only, feed_url, ring_joined_at FROM listings WHERE claimed_at IS NOT NULL AND ring_opt_out = 0 AND (moshpit_only = 1 OR domain LIKE '%.pit.world') ORDER BY ring_joined_at, domain`)
      .all() as any[]
    return rows.map((r) => ({ domain: r.domain, name: r.name || r.domain, description: r.description, moshpitOnly: Boolean(r.moshpit_only), feed: r.feed_url, joinedAt: r.ring_joined_at ?? 0 }))
  }

  /**
   * List a business pit.world found in public information (a contractor's license, its own website or a public directory), before
   * its owner has claimed it. Refuses a claimed listing: once the owner has it, pit.world never writes to
   * it again. Re-seeding the same domain updates what pit.world wrote and keeps its view count.
   */
  seed(input: SeedInput): Listing | null {
    this.counts = null
    const domain = normalizeDomain(input.domain)
    const name = clean(input.name, LIMITS.name)
    if (!domain || !name || this.blocked?.(domain)) return null
    const row = this.row(domain)
    if (row?.claimed_at) return null
    const values = [
      name,
      clean(input.description, LIMITS.description),
      clean(input.phone, LIMITS.phone),
      clean(input.address, LIMITS.address),
      JSON.stringify(cleanLinks(input.links ?? [])),
      categoryOf(input.category)?.slug ?? '',
      clean(input.area, LIMITS.area),
      clean(input.city, LIMITS.place),
      clean(input.region, LIMITS.place),
      clean(input.country, LIMITS.place),
      JSON.stringify(cleanServices(input.services ?? [])),
      clean(input.license, LIMITS.license),
      input.licenseCheckedAt ?? null,
      Math.trunc(Number(input.featured ?? 0)) || 0,
    ]
    if (!row) this.db.run('INSERT INTO listings (domain) VALUES (?)', [domain])
    this.db.run(
      'UPDATE listings SET name = ?, description = ?, phone = ?, address = ?, links = ?, category = ?, area = ?, city = ?, region = ?, country = ?, services = ?, license = ?, license_checked_at = ?, featured = ?, seeded_at = COALESCE(seeded_at, ?), updated_at = ? WHERE domain = ? AND claimed_at IS NULL',
      [...values, this.now(), this.now(), domain],
    )
    this.notify(domain)
    return this.toListing(this.row(domain), domain)
  }

  /** Take a listing pit.world wrote back out of the directory (an owner asked, or a license lapsed). */
  unseed(input: unknown): boolean {
    this.counts = null
    const domain = normalizeDomain(input)
    if (!domain) return false
    return this.db.run('DELETE FROM listings WHERE domain = ? AND claimed_at IS NULL AND seeded_at IS NOT NULL', [domain]).changes > 0
  }

  /** A website check uses the verifier's public DNS/HTTPS and redirect restrictions. */
  async companyHomepage(input: unknown): Promise<string | null> {
    const domain = normalizeDomain(input)
    if (!domain || !this.toPublic(domain)?.seeded) return null
    return this.verifier.homepage(domain)
  }

  needsCompanyMetadataRefresh(input: unknown, maxAgeMs = 24 * 60 * 60 * 1000): boolean {
    const domain = normalizeDomain(input)
    const row = domain ? this.row(domain) : null
    if (!row || !row.seeded_at || row.claimed_at) return false
    const date = row.public_metadata ? (JSON.parse(row.public_metadata) as CompanySiteMetadata).checkedAt : 0
    return !date || date < this.now() - maxAgeMs
  }

  /** Official-site facts are always subordinate to the owner's claimed listing.
   * A later site change only updates these attributed facts, never owner fields.
   */
  setCompanyMetadata(input: unknown, facts: CompanySiteFacts): boolean {
    const domain = normalizeDomain(input)
    if (!domain || facts.sourceUrl !== `https://${domain}/`) return false
    const row = this.row(domain)
    if (!row?.seeded_at || row.claimed_at) return false
    const publicMetadata: CompanySiteMetadata = { ...facts, checkedAt: this.now() }
    return this.db.run('UPDATE listings SET public_metadata = ? WHERE domain = ? AND seeded_at IS NOT NULL AND claimed_at IS NULL',
      [JSON.stringify(publicMetadata), domain]).changes > 0
  }

  /** Attach a public directory record only to its exact, already listed website domain. */
  enrichWebResearch(input: unknown, data: { topics?: unknown; sourceUrl?: unknown }): boolean {
    const domain = normalizeDomain(input)
    const row = domain ? this.row(domain) : null
    if (!domain || !row || (!row.claimed_at && !row.seeded_at)) return false
    const topics = Array.isArray(data.topics)
      ? [...new Set(data.topics.map((topic) => clean(topic, 80)).filter(Boolean))].slice(0, 20)
      : []
    let sourceUrl = ''
    try {
      const url = new URL(String(data.sourceUrl ?? ''))
      if (url.protocol === 'https:' && url.hostname === 'nichedb.dev' && /^\/i\/\d+$/.test(url.pathname)) sourceUrl = url.href
    } catch {}
    if (!sourceUrl) return false
    this.db.run('UPDATE listings SET research_topics = ?, research_url = ?, researched_at = ? WHERE domain = ?', [JSON.stringify(topics), sourceUrl, this.now(), domain])
    return true
  }

  /** Refresh public directory data once a day; missing matches are retried on the same cadence. */
  needsWebResearchRefresh(input: unknown, maxAgeMs = 24 * 60 * 60 * 1000): boolean {
    const domain = normalizeDomain(input)
    if (!domain) return false
    const row = this.row(domain)
    return Boolean(row && (row.claimed_at || row.seeded_at) && (!row.researched_at || row.researched_at < this.now() - maxAgeMs))
  }

  /** Count one view of a listing that is in the directory. Bare unclaimed pages are not counted. */
  view(input: unknown): void {
    const domain = normalizeDomain(input)
    if (domain) this.db.run('UPDATE listings SET views = views + 1 WHERE domain = ? AND (claimed_at IS NOT NULL OR seeded_at IS NOT NULL OR imported_at IS NOT NULL)', [domain])
  }

  /**
   * What the sitemap lists: every curated listing, then imported ones with a real description and a
   * category, best first, up to `max` URLs in all.
   */
  sitemapDomains(max = 45_000): string[] {
    const curated = this.directoryDomains()
    const room = Math.max(0, max - curated.length)
    const imported = room
      ? (this.db.query(`SELECT domain FROM listings WHERE ${INDEXABLE_IMPORT} ORDER BY quality DESC, domain LIMIT ?`).all(room) as Array<{ domain: string }>).map((r) => r.domain)
      : []
    return [...curated, ...imported].slice(0, max)
  }

  /** How many listings the sitemap carries: every curated one and every indexable import. */
  sitemapCount(): number {
    return (this.db.query(`SELECT COUNT(*) AS n FROM listings WHERE (${CURATED}) OR (${INDEXABLE_IMPORT})`).get() as { n: number }).n
  }

  /**
   * One page of sitemap entries with the time each last changed: curated listings first, then indexable
   * imports, each by domain so a page holds the same listings from one day to the next.
   */
  sitemapPage(offset: number, limit: number): Array<{ domain: string; lastmod: number }> {
    return this.db
      .query(`SELECT domain, MAX(COALESCE(updated_at, 0), COALESCE(meta_at, 0), COALESCE(claimed_at, 0), COALESCE(imported_at, 0)) AS lastmod FROM listings
        WHERE (${CURATED}) OR (${INDEXABLE_IMPORT})
        ORDER BY (claimed_at IS NOT NULL OR seeded_at IS NOT NULL) DESC, domain LIMIT ? OFFSET ?`)
      .all(limit, offset) as Array<{ domain: string; lastmod: number }>
  }

  /** Indexable listings per category (the /pros hub pages the sitemap lists). */
  indexableCategoryCounts(): Record<string, number> {
    const rows = this.db.query(`SELECT category, COUNT(*) AS n FROM listings WHERE ((${CURATED}) OR (${INDEXABLE_IMPORT})) AND category <> '' GROUP BY category`).all() as Array<{ category: string; n: number }>
    return Object.fromEntries(rows.map((r) => [r.category, r.n]))
  }

  /**
   * Add or refresh companies read from NicheDB's directory, in one transaction. Never touches a listing
   * that is claimed or that pit.world wrote itself; a bare page someone opened before becomes imported.
   * Returns how many rows changed.
   */
  importListings(rows: ImportInput[]): number {
    this.counts = null
    const now = this.now()
    const upsert = this.db.prepare(`INSERT INTO listings (domain, name, category, country, research_topics, research_url, researched_at, source, imported_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'nichedb', ?, ?)
      ON CONFLICT(domain) DO UPDATE SET
        name = CASE WHEN listings.name = '' THEN excluded.name ELSE listings.name END,
        category = CASE WHEN listings.category = '' THEN excluded.category ELSE listings.category END,
        country = CASE WHEN listings.country = '' THEN excluded.country ELSE listings.country END,
        research_topics = excluded.research_topics, research_url = excluded.research_url, researched_at = excluded.researched_at,
        source = 'nichedb', imported_at = COALESCE(listings.imported_at, excluded.imported_at)
      WHERE listings.claimed_at IS NULL AND listings.seeded_at IS NULL`)
    let changed = 0
    this.db.transaction(() => {
      for (const r of rows) {
        const domain = normalizeDomain(r.domain)
        const name = clean(r.name, LIMITS.name) || domain
        if (!domain || !name || this.blocked?.(domain) || !/^https:\/\/nichedb\.dev\/i\/\d+$/.test(r.sourceUrl)) continue
        const topics = [...new Set((r.topics ?? []).map((t) => clean(t, 80)).filter(Boolean))].slice(0, 20)
        changed += upsert.run(domain, name, categoryOf(r.category)?.slug ?? '', clean(r.country, LIMITS.place), JSON.stringify(topics), r.sourceUrl, now, now, now).changes
      }
    })()
    return changed
  }

  /**
   * Recompute every imported listing's category from its stored topics when the rules change (only
   * import sets an imported listing's category: nobody can edit one until they claim it). Once per version.
   */
  recategorizeImported(classify: (input: ClassifyInput) => string, version: string): number {
    const key = 'categories'
    if (this.importCursor(key) === version) return 0
    const rows = this.db.query(`SELECT domain, name, description, research_topics, category FROM listings WHERE ${IMPORTED}`).all() as Array<{ domain: string; name: string; description: string; research_topics: string; category: string }>
    const update = this.db.prepare(`UPDATE listings SET category = ? WHERE domain = ? AND ${IMPORTED}`)
    let changed = 0
    this.db.transaction(() => {
      for (const r of rows) {
        const next = categoryOf(classify(classifyRow(r)))?.slug ?? ''
        if (next !== r.category) changed += update.run(next, r.domain).changes
      }
    })()
    this.setImportCursor(key, version)
    this.counts = null
    return changed
  }

  /**
   * recategorizeImported in batches by domain, yielding to the event loop between them, so a pass over
   * hundreds of thousands of rows at boot never stalls requests. Once per version.
   */
  async recategorizeImportedInBatches(classify: (input: ClassifyInput) => string, version: string, batch = 5000): Promise<number> {
    const key = 'categories'
    if (this.importCursor(key) === version) return 0
    const select = this.db.query(`SELECT domain, name, description, research_topics, category FROM listings WHERE ${IMPORTED} AND domain > ? ORDER BY domain LIMIT ?`)
    const update = this.db.prepare(`UPDATE listings SET category = ? WHERE domain = ? AND ${IMPORTED}`)
    let after = ''
    let changed = 0
    for (;;) {
      const rows = select.all(after, batch) as Array<{ domain: string; name: string; description: string; research_topics: string; category: string }>
      if (!rows.length) break
      this.db.transaction(() => {
        for (const r of rows) {
          const next = categoryOf(classify(classifyRow(r)))?.slug ?? ''
          if (next !== r.category) changed += update.run(next, r.domain).changes
        }
      })()
      after = rows[rows.length - 1]!.domain
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    this.setImportCursor(key, version)
    this.counts = null
    return changed
  }

  /** The saved position of an importer (see src/nichedb-import.ts). */
  importCursor(source: string): string | null {
    return (this.db.query('SELECT cursor FROM import_state WHERE source = ?').get(source) as { cursor: string | null } | null)?.cursor ?? null
  }

  setImportCursor(source: string, cursor: string | null): void {
    this.db.run('INSERT INTO import_state (source, cursor, updated_at) VALUES (?, ?, ?) ON CONFLICT(source) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at', [source, cursor, this.now()])
  }

  /** Listings per source: claimed, written by pit.world, imported (and how many of those are indexable). */
  sourceCounts(): { claimed: number; seeded: number; imported: number; importedIndexable: number } {
    const row = this.db.query(`SELECT
        SUM(claimed_at IS NOT NULL) AS claimed,
        SUM(seeded_at IS NOT NULL AND claimed_at IS NULL) AS seeded,
        SUM(${IMPORTED}) AS imported,
        SUM(${INDEXABLE_IMPORT}) AS importedIndexable
      FROM listings`).get() as Record<string, number | null>
    return { claimed: row.claimed ?? 0, seeded: row.seeded ?? 0, imported: row.imported ?? 0, importedIndexable: row.importedIndexable ?? 0 }
  }

  /** Every curated listing in the directory (claimed or written by pit.world); imported ones are not here. */
  directoryDomains(): string[] {
    return (this.db.query('SELECT domain FROM listings WHERE (claimed_at IS NOT NULL OR seeded_at IS NOT NULL) AND directory_opt_out = 0 ORDER BY featured DESC, domain').all() as Array<{ domain: string }>).map((r) => r.domain)
  }

  /** Read a claimed site's homepage again: its feed, and whether it has an ICANN address at all. */
  async checkSite(domain: string, html: string | null = null): Promise<void> {
    const resolves = this.verifier.resolves ? await this.verifier.resolves(domain) : true
    const page = html ?? (await this.verifier.homepage(domain))
    if (page === null) this.db.run('UPDATE listings SET moshpit_only = ?, site_checked_at = ? WHERE domain = ?', [resolves ? 0 : 1, this.now(), domain])
    else this.db.run('UPDATE listings SET moshpit_only = ?, feed_url = ?, site_checked_at = ? WHERE domain = ?', [resolves ? 0 : 1, discoverFeed(page, `https://${domain}/`), this.now(), domain])
  }

  /** The daily pass: every claimed listing not checked in the last day, one at a time. */
  async checkSites(maxAgeMs = 24 * 3600 * 1000): Promise<number> {
    const due = this.db.query('SELECT domain FROM listings WHERE claimed_at IS NOT NULL AND (site_checked_at IS NULL OR site_checked_at < ?)').all(this.now() - maxAgeMs) as Array<{ domain: string }>
    for (const { domain } of due) await this.checkSite(domain).catch(() => {})
    return due.length
  }
}
