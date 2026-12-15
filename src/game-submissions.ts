/**
 * Game submissions for pit.world/games: anyone can submit a browser game, with an email address.
 *
 * The email is required and confirmed: a submission waits, unreviewed, until the link we email is
 * clicked (48 hours, like the newsletter). Only then does it join the review queue and notify the
 * reviewer. Approved games are listed on pit.world/games beside ours (game-sites.ts); the submitter
 * gets an email when that happens. The address is kept only to reach the submitter about this game
 * and is never shown on the page or in the public API.
 */
import { Database } from 'bun:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { extractMetadata, visibleText } from '@profullstack/bulk-submit'
import type { GameSite } from './game-sites.js'
import { dnsMx, normalizeEmail, type Mailer, type MxLookup } from './newsletter.js'

const CONFIRM_TTL_MS = 48 * 3600 * 1000
/** Unreviewed submissions one address may have open at once. */
const OPEN_PER_EMAIL = 3

/** The kinds a submitter picks from (the shelf follows from it: see game-sites.ts gameShelf). */
export const SUBMIT_KINDS = ['Arcade', 'Puzzle', 'Word game', 'Trivia', 'Strategy', 'Shooter', 'Racing', 'Idle', 'Multiplayer', 'Other'] as const

export type SubmissionStatus = 'unconfirmed' | 'pending' | 'approved' | 'rejected'
export type Submission = { id: string; name: string; url: string; host: string; about: string; kind: string; email: string; status: SubmissionStatus; created_at: number; confirmed_at: number | null; decided_at: number | null }
export type SubmitInput = { name?: unknown; url?: unknown; about?: unknown; kind?: unknown; email?: unknown }
export type SubmitResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'invalid'; errors: Record<string, string> }
  | { ok: false; reason: 'duplicate' | 'too-many' | 'undeliverable' | 'failed' }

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
export function validateSubmission(input: SubmitInput): { errors: Record<string, string>; value?: { name: string; url: URL; about: string; kind: string; email: string } } {
  const errors: Record<string, string> = {}
  const name = text(input.name, 80)
  const about = text(input.about, 280)
  const kind = text(input.kind, 40)
  const url = gameUrl(input.url)
  const email = normalizeEmail(input.email)
  if (name.length < 2 || name.length > 80) errors.name = 'Give the game a name, up to 80 characters.'
  if (!url) errors.url = 'Give the https address where the game plays in a browser.'
  if (about.length < 10 || about.length > 280) errors.about = 'Describe the game in one line, 10 to 280 characters.'
  if (!(SUBMIT_KINDS as readonly string[]).includes(kind)) errors.kind = 'Pick what kind of game it is.'
  if (!email) errors.email = 'An email address is required: we send a confirmation link to it.'
  return Object.keys(errors).length ? { errors } : { errors, value: { name, url: url!, about, kind, email: email! } }
}

export class GameSubmissions {
  readonly db: Database

  constructor(
    path: string,
    private mailer: Mailer | null,
    private options: { site?: string; notifyTo?: string; mx?: MxLookup; now?: () => number } = {},
  ) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new Database(path, { create: true })
    this.db.run('PRAGMA journal_mode = WAL')
    this.db.run(`CREATE TABLE IF NOT EXISTS game_submissions (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, host TEXT NOT NULL, about TEXT NOT NULL, kind TEXT NOT NULL,
      email TEXT NOT NULL, status TEXT NOT NULL, token_hash TEXT, created_at INTEGER NOT NULL, confirmed_at INTEGER, decided_at INTEGER)`)
    this.db.run('CREATE INDEX IF NOT EXISTS game_submissions_status ON game_submissions (status)')
  }

  private get site() {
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

  /** Take a submission and email its confirmation link. Nothing is reviewed or listed before the click. */
  async submit(input: SubmitInput, taken: (host: string) => boolean = () => false): Promise<SubmitResult> {
    const { errors, value } = validateSubmission(input)
    if (!value) return { ok: false, reason: 'invalid', errors }
    if (!this.mailer) return { ok: false, reason: 'failed' }
    this.sweep()
    const url = value.url.toString()
    const host = value.url.hostname.toLowerCase()
    const listed = this.db.query("SELECT 1 FROM game_submissions WHERE url = ? AND status IN ('pending', 'approved')").get(url)
    if (listed || taken(host)) return { ok: false, reason: 'duplicate' }
    const open = this.db.query("SELECT COUNT(*) AS n FROM game_submissions WHERE email = ? AND status IN ('unconfirmed', 'pending')").get(value.email) as { n: number }
    if (open.n >= OPEN_PER_EMAIL) return { ok: false, reason: 'too-many' }
    if (!(await (this.options.mx ?? dnsMx)(value.email.split('@')[1]!))) return { ok: false, reason: 'undeliverable' }
    const id = randomBytes(8).toString('hex')
    const token = randomBytes(24).toString('base64url')
    this.db.run('DELETE FROM game_submissions WHERE email = ? AND url = ? AND status = ?', [value.email, url, 'unconfirmed'])
    this.db.run('INSERT INTO game_submissions (id, name, url, host, about, kind, email, status, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      id, value.name, url, host, value.about, value.kind, value.email, 'unconfirmed', hash(token), this.now(),
    ])
    const link = `${this.site}/games/submit/confirm?t=${token}`
    const lead = `Someone (hopefully you) submitted ${value.name} (${url}) to pit.world/games with this address.`
    try {
      await this.mailer({
        to: value.email,
        subject: `Confirm your game submission: ${value.name}`,
        text: `${lead}\n\nConfirm it: ${link}\n\nAfter you confirm, a person reviews it and we email you when it is listed. If it wasn't you, ignore this email: without a click nothing happens and the link expires in 48 hours.`,
        html: `<p>${escHtml(lead)}</p><p><a href="${link}">Confirm my submission</a></p><p>After you confirm, a person reviews it and we email you when it is listed. If it wasn't you, ignore this email: without a click nothing happens and the link expires in 48 hours.</p>`,
      })
      return { ok: true, id }
    } catch {
      this.db.run('DELETE FROM game_submissions WHERE id = ?', [id])
      return { ok: false, reason: 'failed' }
    }
  }

  /** The emailed link: moves the submission into review and tells the reviewer. Null for an unknown or expired token. */
  async confirm(token: unknown): Promise<Submission | null> {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
    this.sweep()
    const row = this.db.query("SELECT * FROM game_submissions WHERE token_hash = ? AND status = 'unconfirmed'").get(hash(token)) as Submission | null
    if (!row) return null
    const at = this.now()
    this.db.run("UPDATE game_submissions SET status = 'pending', token_hash = NULL, confirmed_at = ? WHERE id = ?", [at, row.id])
    const to = this.options.notifyTo
    if (this.mailer && to) {
      const body = `New game submission for pit.world/games (email confirmed):\n\n${row.name}\n${row.url}\n${row.kind}: ${row.about}\nFrom: ${row.email}\n\nApprove: curl -X POST ${this.site}/api/admin/game-submissions/${row.id} -H "authorization: Bearer $PIT_ADMIN_TOKEN" -H 'content-type: application/json' -d '{"decision":"approved"}'\nReject: same with "rejected". Queue: GET ${this.site}/api/admin/game-submissions`
      await this.mailer({ to, subject: `Game submission: ${row.name}`, text: body, html: `<pre>${escHtml(body)}</pre>`, replyTo: row.email }).catch(() => console.error('Game submission notify failed'))
    }
    return { ...row, status: 'pending', confirmed_at: at }
  }

  list(status?: SubmissionStatus): Submission[] {
    this.sweep()
    const cols = 'id, name, url, host, about, kind, email, status, created_at, confirmed_at, decided_at'
    return (status
      ? this.db.query(`SELECT ${cols} FROM game_submissions WHERE status = ? ORDER BY created_at`).all(status)
      : this.db.query(`SELECT ${cols} FROM game_submissions ORDER BY created_at`).all()) as Submission[]
  }

  /** Approve or reject a confirmed submission. The submitter is emailed when it is listed. */
  async decide(id: string, decision: unknown): Promise<Submission | null> {
    if (decision !== 'approved' && decision !== 'rejected') return null
    const row = this.db.query("SELECT * FROM game_submissions WHERE id = ? AND status IN ('pending', 'approved', 'rejected')").get(id) as Submission | null
    if (!row) return null
    const at = this.now()
    this.db.run('UPDATE game_submissions SET status = ?, decided_at = ? WHERE id = ?', [decision, at, id])
    if (decision === 'approved' && row.status !== 'approved' && this.mailer) {
      const msg = `${row.name} is now listed on pit.world/games: ${this.site}/games\n\nThanks for submitting it. Reply to this email if anything about the listing should change.`
      await this.mailer({ to: row.email, subject: `${row.name} is listed on pit.world/games`, text: msg, html: `<p>${escHtml(msg).replace(/\n/g, '<br>')}</p>` }).catch(() => console.error('Game approval email failed'))
    }
    return { ...row, status: decision, decided_at: at }
  }

  /** Approved games, as pit.world/games lists them (no email, ever). */
  approved(): GameSite[] {
    return (this.db.query("SELECT name, url, host, about, kind FROM game_submissions WHERE status = 'approved' ORDER BY decided_at").all() as Array<Pick<Submission, 'name' | 'url' | 'host' | 'about' | 'kind'>>).map(
      (r) => ({ url: r.url, host: r.host, name: r.name, about: r.about, kind: r.kind }),
    )
  }
}

/** What the submit form is prefilled with; the submitter edits it before sending. */
export type GamePrefill = { url: string; name: string; about: string; kind: string; via: 'ai' | 'page'; provider?: string; model?: string }
type PageFetcherLike = { page(url: string): Promise<{ url: string; status: number; text: string }> }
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
