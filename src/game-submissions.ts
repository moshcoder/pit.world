/**
 * Game submissions for pit.world/games. A signed-in pit.world account submits a browser game with an
 * email address; the account is who owns it (bound by its `sub`, never by the email), the email is
 * how we reach them.
 *
 * Two ways in:
 *  - free: the game's page links back to its pit.world page with our badge. We check the link
 *    (bulk-submit findBacklink) before review and again every day after it is listed; a listing
 *    whose badge is gone three checks running is unlisted, and its maker told.
 *  - featured: $9, once, for life (game-featured.ts). No badge needed; a Featured ribbon and shelf.
 *
 * Either way the email is confirmed first (48 hours, like the newsletter), then the game waits for
 * its badge or payment, then a person reviews it. Approved games are listed beside ours
 * (game-sites.ts) at pit.world/games/<slug>. The email is never shown on a page or in the API.
 */
import { Database } from 'bun:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { extractMetadata, findBacklink, visibleText } from '@profullstack/bulk-submit'
import { RESERVED_SLUGS, slugify, type GameSite } from './game-sites.js'
import { dnsMx, normalizeEmail, type Mailer, type MxLookup } from './newsletter.js'

const CONFIRM_TTL_MS = 48 * 3600 * 1000
/** Unreviewed submissions one account may have open at once. */
const OPEN_PER_ACCOUNT = 3
/** Daily badge checks a free listing may miss in a row before it is unlisted. */
export const BADGE_MISSES = 3
export const FEATURED_USD = 9

/** The kinds a submitter picks from (the shelf follows from it: see game-sites.ts gameShelf). */
export const SUBMIT_KINDS = ['Arcade', 'Puzzle', 'Word game', 'Trivia', 'Strategy', 'Shooter', 'Racing', 'Idle', 'Multiplayer', 'Other'] as const

export type Tier = 'free' | 'featured'
export type SubmissionStatus = 'unconfirmed' | 'waiting' | 'pending' | 'approved' | 'rejected' | 'unlisted'
export type Submission = {
  id: string
  slug: string
  sub: string
  name: string
  url: string
  host: string
  about: string
  kind: string
  email: string
  tier: Tier
  featured: number
  status: SubmissionStatus
  badge_at: number | null
  badge_misses: number
  created_at: number
  confirmed_at: number | null
  decided_at: number | null
}
export type SubmitInput = { name?: unknown; url?: unknown; about?: unknown; kind?: unknown; email?: unknown; tier?: unknown }
export type SubmitResult =
  | { ok: true; id: string; slug: string }
  | { ok: false; reason: 'invalid'; errors: Record<string, string> }
  | { ok: false; reason: 'duplicate' | 'too-many' | 'undeliverable' | 'failed' }
type PageFetcherLike = { page(url: string): Promise<{ url: string; status: number; text: string }> }
type Owner = { sub: string; name?: string | null }

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max + 1) : '')
const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** A public https URL to play the game at, normalised; null for anything else. */
export function gameUrl(input: unknown): URL | null {
  if (typeof input !== 'string') return null
  let raw = input.trim()
  if (!raw || raw.length > 500) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  if (!host.includes('.') || host.endsWith('.local') || host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':')) return null
  url.hash = ''
  return url
}

/** Check a submission; field errors are written for the person filling in the form. */
export function validateSubmission(input: SubmitInput): { errors: Record<string, string>; value?: { name: string; url: URL; about: string; kind: string; email: string; tier: Tier } } {
  const errors: Record<string, string> = {}
  const name = text(input.name, 80)
  const about = text(input.about, 280)
  const kind = text(input.kind, 40)
  const url = gameUrl(input.url)
  const email = normalizeEmail(input.email)
  const tier = input.tier === 'featured' ? 'featured' : input.tier === 'free' || input.tier === undefined || input.tier === '' ? 'free' : null
  if (name.length < 2 || name.length > 80) errors.name = 'Give the game a name, up to 80 characters.'
  if (!url) errors.url = 'Give the https address where the game plays in a browser.'
  if (about.length < 10 || about.length > 280) errors.about = 'Describe the game in one line, 10 to 280 characters.'
  if (!(SUBMIT_KINDS as readonly string[]).includes(kind)) errors.kind = 'Pick what kind of game it is.'
  if (!email) errors.email = 'An email address is required: we send a confirmation link to it.'
  if (!tier) errors.tier = 'Pick free (with our badge) or featured ($9 once).'
  return Object.keys(errors).length ? { errors } : { errors, value: { name, url: url!, about, kind, email: email!, tier: tier! } }
}

/** The badge a free listing puts on its game page: an image link to the game's pit.world page. */
export function badgeSnippet(slug: string, name: string, site = 'https://pit.world'): string {
  const page = `${site}/games/${slug}`
  return `<a href="${page}" title="${escHtml(name)} on pit.world games"><img src="${site}/games/badge/${slug}.svg" alt="Play ${escHtml(name)} on pit.world games" width="180" height="40"></a>`
}

export class GameSubmissions {
  readonly db: Database

  constructor(
    path: string,
    private mailer: Mailer | null,
    private options: {
      site?: string
      notifyTo?: string
      mx?: MxLookup
      now?: () => number
      /** Reads a game's page for its badge (bulk-submit createPageFetcher, SSRF-guarded). */
      fetcher?: PageFetcherLike
      /** A game was approved: the maker's karma (game-community.ts). */
      onApproved?: (s: Submission) => void | Promise<void>
    } = {},
  ) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new Database(path, { create: true })
    this.db.run('PRAGMA journal_mode = WAL')
    this.db.run(`CREATE TABLE IF NOT EXISTS game_submissions (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, host TEXT NOT NULL, about TEXT NOT NULL, kind TEXT NOT NULL,
      email TEXT NOT NULL, status TEXT NOT NULL, token_hash TEXT, created_at INTEGER NOT NULL, confirmed_at INTEGER, decided_at INTEGER)`)
    const cols = new Set((this.db.query('PRAGMA table_info(game_submissions)').all() as Array<{ name: string }>).map((c) => c.name))
    const add = (name: string, def: string) => !cols.has(name) && this.db.run(`ALTER TABLE game_submissions ADD COLUMN ${name} ${def}`)
    add('slug', "TEXT NOT NULL DEFAULT ''")
    add('sub', "TEXT NOT NULL DEFAULT ''")
    add('tier', "TEXT NOT NULL DEFAULT 'free'")
    add('featured', 'INTEGER NOT NULL DEFAULT 0')
    add('badge_at', 'INTEGER')
    add('badge_misses', 'INTEGER NOT NULL DEFAULT 0')
    for (const r of this.db.query("SELECT id, name FROM game_submissions WHERE slug = ''").all() as Array<{ id: string; name: string }>)
      this.db.run('UPDATE game_submissions SET slug = ? WHERE id = ?', [this.freeSlug(slugify(r.name), () => false), r.id])
    this.db.run('CREATE INDEX IF NOT EXISTS game_submissions_status ON game_submissions (status)')
    this.db.run('CREATE INDEX IF NOT EXISTS game_submissions_sub ON game_submissions (sub)')
  }

  get site() {
    return this.options.site ?? 'https://pit.world'
  }
  private now() {
    return this.options.now?.() ?? Date.now()
  }
  get enabled(): boolean {
    return this.mailer !== null
  }

  private sweep() {
    this.db.run("DELETE FROM game_submissions WHERE status = 'unconfirmed' AND created_at < ?", [this.now() - CONFIRM_TTL_MS])
  }

  /** A slug nobody has: the name's, or the name's with -2, -3… */
  private freeSlug(base: string, taken: (slug: string) => boolean): string {
    const root = RESERVED_SLUGS.has(base) ? `${base}-game` : base
    for (let n = 1; n < 500; n++) {
      const slug = n === 1 ? root : `${root}-${n}`
      if (!taken(slug) && !this.db.query("SELECT 1 FROM game_submissions WHERE slug = ? AND status != 'rejected'").get(slug)) return slug
    }
    return `${root}-${randomBytes(3).toString('hex')}`
  }

  get(id: string): Submission | null {
    return this.db.query('SELECT * FROM game_submissions WHERE id = ?').get(id) as Submission | null
  }

  /** Take a submission from a signed-in account and email its confirmation link. */
  async submit(input: SubmitInput, owner: Owner, taken: { host?: (host: string) => boolean; slug?: (slug: string) => boolean } = {}): Promise<SubmitResult> {
    const { errors, value } = validateSubmission(input)
    if (!value) return { ok: false, reason: 'invalid', errors }
    if (!this.mailer) return { ok: false, reason: 'failed' }
    this.sweep()
    const url = value.url.toString()
    const host = value.url.hostname.toLowerCase()
    const listed = this.db.query("SELECT 1 FROM game_submissions WHERE url = ? AND status IN ('waiting', 'pending', 'approved')").get(url)
    if (listed || taken.host?.(host)) return { ok: false, reason: 'duplicate' }
    const open = this.db.query("SELECT COUNT(*) AS n FROM game_submissions WHERE sub = ? AND status IN ('unconfirmed', 'waiting', 'pending')").get(owner.sub) as { n: number }
    if (open.n >= OPEN_PER_ACCOUNT) return { ok: false, reason: 'too-many' }
    if (!(await (this.options.mx ?? dnsMx)(value.email.split('@')[1]!))) return { ok: false, reason: 'undeliverable' }
    const id = randomBytes(8).toString('hex')
    const token = randomBytes(24).toString('base64url')
    this.db.run("DELETE FROM game_submissions WHERE sub = ? AND url = ? AND status = 'unconfirmed'", [owner.sub, url])
    const slug = this.freeSlug(slugify(value.name), taken.slug ?? (() => false))
    this.db.run(
      'INSERT INTO game_submissions (id, slug, sub, name, url, host, about, kind, email, tier, status, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, slug, owner.sub, value.name, url, host, value.about, value.kind, value.email, value.tier, 'unconfirmed', hash(token), this.now()],
    )
    const link = `${this.site}/games/submit/confirm?t=${token}`
    const next =
      value.tier === 'featured'
        ? `Then pay the $${FEATURED_USD} featured listing (once, for life) from ${this.site}/games/mine.`
        : `Then put this badge on ${url} so it links back to the game's page, and press "Check my badge" at ${this.site}/games/mine:\n\n${badgeSnippet(slug, value.name, this.site)}`
    const lead = `You submitted ${value.name} (${url}) to pit.world/games.`
    try {
      await this.mailer({
        to: value.email,
        subject: `Confirm your game submission: ${value.name}`,
        text: `${lead}\n\nConfirm this email address: ${link}\n\n${next}\n\nA person reviews every game after that, and we email you when it is listed. If it wasn't you, ignore this email: the link expires in 48 hours.`,
        html: `<p>${escHtml(lead)}</p><p><a href="${link}">Confirm my submission</a></p><p>${escHtml(next).replace(/\n/g, '<br>')}</p><p>A person reviews every game after that, and we email you when it is listed. If it wasn't you, ignore this email: the link expires in 48 hours.</p>`,
      })
      return { ok: true, id, slug }
    } catch {
      this.db.run('DELETE FROM game_submissions WHERE id = ?', [id])
      return { ok: false, reason: 'failed' }
    }
  }

  /** Ready for review: a free game with its badge seen, or a featured one paid for. */
  private ready(s: Pick<Submission, 'tier' | 'featured' | 'badge_at'>): boolean {
    return Boolean(s.featured) || (s.tier === 'free' && s.badge_at !== null)
  }

  /** Move a confirmed submission on to review when it is ready, and tell the reviewer once. */
  private async advance(id: string): Promise<Submission | null> {
    const s = this.get(id)
    if (!s || s.status !== 'waiting' || !this.ready(s)) return s
    this.db.run("UPDATE game_submissions SET status = 'pending' WHERE id = ? AND status = 'waiting'", [id])
    const to = this.options.notifyTo
    if (this.mailer && to) {
      const body = `New game for review on pit.world/games (${s.featured ? `featured, $${FEATURED_USD} paid` : 'free, badge verified'}):\n\n${s.name}\n${s.url}\n${s.kind}: ${s.about}\nFrom: ${s.email} (account ${s.sub})\n\nApprove: curl -X POST ${this.site}/api/admin/game-submissions/${s.id} -H "authorization: Bearer $PIT_ADMIN_TOKEN" -H 'content-type: application/json' -d '{"decision":"approved"}'\nReject: same with "rejected". Queue: GET ${this.site}/api/admin/game-submissions?status=pending`
      await this.mailer({ to, subject: `Game submission: ${s.name}`, text: body, html: `<pre>${escHtml(body)}</pre>`, replyTo: s.email }).catch(() => console.error('Game submission notify failed'))
    }
    return this.get(id)
  }

  /** The emailed link: confirms the address. The game then waits for its badge or payment. */
  async confirm(token: unknown): Promise<Submission | null> {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
    this.sweep()
    const row = this.db.query("SELECT * FROM game_submissions WHERE token_hash = ? AND status = 'unconfirmed'").get(hash(token)) as Submission | null
    if (!row) return null
    this.db.run("UPDATE game_submissions SET status = 'waiting', token_hash = NULL, confirmed_at = ? WHERE id = ?", [this.now(), row.id])
    return this.advance(row.id)
  }

  /** Look for the badge on the game's page: a link to its pit.world page (or /games). */
  async checkBadge(s: Pick<Submission, 'url' | 'slug'>): Promise<{ found: boolean; reason: string }> {
    if (!this.options.fetcher) return { found: false, reason: 'Badge checks are off right now.' }
    try {
      const page = await this.options.fetcher.page(s.url)
      if (page.status >= 400) return { found: false, reason: `${s.url} answered ${page.status}.` }
      const site = new URL(this.site)
      const hit = findBacklink(page.text, site.hostname, page.url)
      if (!hit.found || !hit.href) return { found: false, reason: `No link to ${site.hostname} on ${s.url} yet. Paste the badge into the page's HTML (not added by script) and check again.` }
      const path = new URL(hit.href, page.url).pathname.replace(/\/+$/, '')
      if (path !== `/games/${s.slug}` && path !== '/games') return { found: false, reason: `There is a link to ${site.hostname}, but not to the game's page ${this.site}/games/${s.slug}. Use the badge as given.` }
      return { found: true, reason: 'Badge found.' }
    } catch (e) {
      return { found: false, reason: `Could not read ${s.url}: ${(e as Error).message}` }
    }
  }

  /** The owner's "Check my badge": records it and moves a waiting free game on to review. */
  async verifyBadge(id: string, sub: string): Promise<{ ok: boolean; reason: string; submission?: Submission }> {
    const s = this.get(id)
    if (!s || s.sub !== sub) return { ok: false, reason: 'No such game on your account.' }
    if (s.status === 'unconfirmed') return { ok: false, reason: 'Confirm your email first: click the link we sent.' }
    const r = await this.checkBadge(s)
    if (!r.found) return { ok: false, reason: r.reason, submission: s }
    this.db.run('UPDATE game_submissions SET badge_at = ?, badge_misses = 0 WHERE id = ?', [this.now(), id])
    if (s.status === 'unlisted') this.db.run("UPDATE game_submissions SET status = 'approved' WHERE id = ?", [id])
    return { ok: true, reason: 'Badge found.', submission: (await this.advance(id)) ?? undefined }
  }

  /** A paid featured listing (game-featured.ts): featured for life, and on to review if it was waiting. */
  async markFeatured(id: string): Promise<Submission | null> {
    this.db.run("UPDATE game_submissions SET featured = 1, tier = 'featured', badge_misses = 0, status = CASE WHEN status = 'unlisted' THEN 'approved' ELSE status END WHERE id = ?", [id])
    return this.advance(id)
  }

  /** Daily: every free listing's badge is still there; one gone three checks running is unlisted. */
  async recheckBadges(): Promise<{ checked: number; missing: number; unlisted: number }> {
    let missing = 0
    let unlisted = 0
    const rows = this.db.query("SELECT * FROM game_submissions WHERE status = 'approved' AND featured = 0").all() as Submission[]
    for (const s of rows) {
      const r = await this.checkBadge(s)
      if (r.found) {
        this.db.run('UPDATE game_submissions SET badge_at = ?, badge_misses = 0 WHERE id = ?', [this.now(), s.id])
        continue
      }
      missing++
      const misses = s.badge_misses + 1
      this.db.run('UPDATE game_submissions SET badge_misses = ? WHERE id = ?', [misses, s.id])
      if (misses >= BADGE_MISSES) {
        unlisted++
        this.db.run("UPDATE game_submissions SET status = 'unlisted' WHERE id = ?", [s.id])
        const msg = `${s.name} is no longer listed on pit.world/games: its badge linking back to ${this.site}/games/${s.slug} has been missing from ${s.url} for ${BADGE_MISSES} days.\n\nPut the badge back and press "Check my badge" at ${this.site}/games/mine to relist it straight away, or make it a featured listing ($${FEATURED_USD} once, no badge needed).\n\n${badgeSnippet(s.slug, s.name, this.site)}`
        await this.mailer?.({ to: s.email, subject: `${s.name} was unlisted from pit.world/games`, text: msg, html: `<p>${escHtml(msg).replace(/\n/g, '<br>')}</p>` }).catch(() => {})
      }
    }
    return { checked: rows.length, missing, unlisted }
  }

  /** An account's own submissions, newest first. */
  mine(sub: string): Submission[] {
    this.sweep()
    return this.db.query('SELECT * FROM game_submissions WHERE sub = ? ORDER BY created_at DESC').all(sub) as Submission[]
  }

  list(status?: SubmissionStatus): Submission[] {
    this.sweep()
    return (status
      ? this.db.query('SELECT * FROM game_submissions WHERE status = ? ORDER BY created_at').all(status)
      : this.db.query('SELECT * FROM game_submissions ORDER BY created_at').all()) as Submission[]
  }

  /** Approve or reject a game waiting for review (or change an earlier decision). Emails the maker on approval. */
  async decide(id: string, decision: unknown): Promise<Submission | null> {
    if (decision !== 'approved' && decision !== 'rejected') return null
    const row = this.db.query("SELECT * FROM game_submissions WHERE id = ? AND status IN ('pending', 'approved', 'rejected', 'unlisted')").get(id) as Submission | null
    if (!row) return null
    const at = this.now()
    this.db.run('UPDATE game_submissions SET status = ?, decided_at = ? WHERE id = ?', [decision, at, id])
    const out = { ...row, status: decision, decided_at: at } as Submission
    if (decision === 'approved' && row.status !== 'approved') {
      await this.options.onApproved?.(out)
      if (this.mailer) {
        const msg = `${row.name} is now listed on pit.world/games: ${this.site}/games/${row.slug}\n\nPlayers can rate, upvote and review it there, and you earned karma for it. Share the page to climb the board.${row.featured ? '' : `\n\nKeep the badge on ${row.url}: free listings are checked daily.`}`
        await this.mailer({ to: row.email, subject: `${row.name} is listed on pit.world/games`, text: msg, html: `<p>${escHtml(msg).replace(/\n/g, '<br>')}</p>` }).catch(() => console.error('Game approval email failed'))
      }
    }
    return out
  }

  /** Approved games, as pit.world/games lists them (no email, ever). */
  approved(): GameSite[] {
    return (this.db.query("SELECT slug, name, url, host, about, kind, featured FROM game_submissions WHERE status = 'approved' ORDER BY featured DESC, decided_at").all() as Array<Pick<Submission, 'slug' | 'name' | 'url' | 'host' | 'about' | 'kind' | 'featured'>>).map(
      (r) => ({ url: r.url, host: r.host, name: r.name, about: r.about, kind: r.kind, id: r.slug, ...(r.featured ? { featured: true } : {}) }),
    )
  }
}

/** What the submit form is prefilled with; the submitter edits it before sending. */
export type GamePrefill = { url: string; name: string; about: string; kind: string; via: 'ai' | 'page'; provider?: string; model?: string }
type AiLike = { generateObject(req: Record<string, unknown>): Promise<{ object: unknown; provider?: string; model?: string }> }

const PREFILL_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: "The game's name only, no taglines or site suffixes, at most 80 characters." },
    about: { type: 'string', description: 'One factual sentence saying what the player does, 10 to 200 characters. No hype, no em dashes.' },
    kind: { type: 'string', enum: [...SUBMIT_KINDS], description: 'Exactly one of the allowed kinds.' },
  },
  required: ['name', 'about', 'kind'],
}

const clean = (v: unknown, max: number) => text(String(v ?? '').replace(/\s*[—―]\s*/g, ', ').replace(/[*_`#>]+/g, ''), max).slice(0, max)

/** The kind a model's answer or a page's words name; Other when nothing fits. */
export function pickKind(value: unknown): string {
  const v = String(value ?? '').toLowerCase()
  return SUBMIT_KINDS.find((k) => k.toLowerCase() === v) ?? SUBMIT_KINDS.find((k) => k !== 'Other' && v.includes(k.toLowerCase())) ?? 'Other'
}

/**
 * Read the game's page and suggest a name, a one-line description and a kind for the submit form.
 * The page's own title and description are the answer when the AI is off, slow or wrong; the AI
 * (c0mpute first, then the paid fallback: house rule) only improves on them. Throws only when the
 * address is not a public https page we can read.
 */
export async function prefillGame(input: unknown, deps: { fetcher: PageFetcherLike; ai?: AiLike | null; aiTimeoutMs?: number }): Promise<GamePrefill> {
  const url = gameUrl(input)
  if (!url) throw new Error('Give the https address where the game plays in a browser.')
  const page = await deps.fetcher.page(url.toString())
  if (page.status >= 400) throw new Error(`That page answered ${page.status}.`)
  const meta = extractMetadata(page.text, page.url) as { title?: string | null; siteName?: string | null; description?: string | null; keywords?: string[] }
  const fallbackName = clean(meta.siteName || (meta.title ?? '').split(/\s+[|·\-–]\s+/)[0] || url.hostname, 80)
  const base: GamePrefill = {
    url: page.url || url.toString(),
    name: fallbackName,
    about: clean(meta.description ?? '', 280),
    kind: pickKind([meta.title, meta.description, ...(meta.keywords ?? [])].join(' ')),
    via: 'page',
  }
  if (!deps.ai) return base
  const ask = deps.ai.generateObject({
    name: 'GameListing',
    jsonSchema: PREFILL_SCHEMA,
    schema: (v: unknown) => v,
    system: 'You describe browser games for a games directory. Answer only from the page given. Plain, factual words.',
    user: `Allowed kinds: ${SUBMIT_KINDS.join(', ')}.\nURL: ${base.url}\nTitle: ${meta.title ?? ''}\nDescription: ${meta.description ?? ''}\nKeywords: ${(meta.keywords ?? []).join(', ')}\nPage text:\n${visibleText(page.text, 3000)}`,
    maxTokens: 300,
    temperature: 0.2,
    feature: 'pit-games-submit',
  })
  ask.catch(() => {})
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deps.aiTimeoutMs ?? 25_000)
  })
  try {
    const r = await Promise.race([ask, timeout])
    if (!r) return base
    const o = (r.object ?? {}) as Record<string, unknown>
    const name = clean(o.name, 80)
    const about = clean(o.about, 280)
    const kind = pickKind(o.kind)
    return {
      url: base.url,
      name: name.length >= 2 ? name : base.name,
      about: about.length >= 10 ? about : base.about,
      kind: kind === 'Other' ? base.kind : kind,
      via: 'ai',
      ...(r.provider ? { provider: r.provider } : {}),
      ...(r.model ? { model: r.model } : {}),
    }
  } catch {
    return base
  } finally {
    clearTimeout(timer)
  }
}
