/**
 * The featured game listing: $9, once, for life. No badge needed; a Featured ribbon, the Featured
 * shelf on pit.world/games and a turn as Today's pick.
 *
 * Paid by CoinPay invoice through pay.agent, exactly like the summary pass (summary-pass.ts): the
 * invoice is reserved locally before the network call, and the listing is featured only when the
 * server itself sees pay.agent report that exact invoice paid. Nothing the browser sends is proof
 * of payment. Bound to the buyer's account and the game, never to an email.
 */
import { randomUUID } from 'node:crypto'
import type { Database } from 'bun:sqlite'
import type { BuildInvoicing } from './build-invoice.js'
import { FEATURED_USD, type GameSubmissions, type Submission } from './game-submissions.js'

type Invoice = { id: string; submission_id: string; account_sub: string; provider_id: string | null; url: string | null; status: string; description: string; created_at: number }
export class FeatureError extends Error {}

export class FeaturedGames {
  private running = false
  private db: Database

  constructor(
    private submissions: GameSubmissions,
    private cfg: BuildInvoicing | null,
    private options: { now?: () => number; onFeatured?: (s: Submission) => void | Promise<void> } = {},
  ) {
    this.db = submissions.db
    this.db.run(`CREATE TABLE IF NOT EXISTS featured_game_invoices (
      id TEXT PRIMARY KEY, submission_id TEXT NOT NULL, account_sub TEXT NOT NULL, provider_id TEXT UNIQUE, url TEXT, status TEXT NOT NULL,
      description TEXT NOT NULL, created_at INTEGER NOT NULL, paid_at INTEGER, checked_at INTEGER NOT NULL DEFAULT 0)`)
    this.db.run('CREATE INDEX IF NOT EXISTS featured_game_invoices_sub ON featured_game_invoices (submission_id, status)')
  }

  private now() {
    return this.options.now?.() ?? Date.now()
  }
  get enabled() {
    return this.cfg !== null
  }

  /** An invoice not yet settled for this game, if any. */
  open(submissionId: string): Invoice | null {
    return this.db.query("SELECT * FROM featured_game_invoices WHERE submission_id = ? AND status IN ('creating', 'unknown', 'open') ORDER BY created_at DESC").get(submissionId) as Invoice | null
  }

  /** Opens (or returns the open) $9 invoice to feature one of the account's games. Returns the pay.agent URL. */
  async buy(submissionId: string, sub: string): Promise<string> {
    if (!this.cfg) throw new FeatureError('Checkout is unavailable right now. Try again later.')
    const s = this.submissions.get(submissionId)
    if (!s || s.sub !== sub) throw new FeatureError('No such game on your account.')
    if (s.featured) throw new FeatureError('This game is already featured, for life.')
    if (s.status === 'unconfirmed') throw new FeatureError('Confirm your email first: click the link we sent.')
    if (s.status === 'rejected') throw new FeatureError('This game was not accepted, so it cannot be featured.')
    const pending = this.open(submissionId)
    if (pending?.url) return pending.url
    if (pending) throw new FeatureError('An invoice is still being confirmed. Wait a minute, then reload this page.')
    const id = randomUUID()
    const description = `pit.world games: featured listing for ${s.name} (${s.slug}), lifetime, $${FEATURED_USD} — ${id}`
    const reserved = this.db.transaction(() => {
      if (this.open(submissionId)) return false
      this.db.run("INSERT INTO featured_game_invoices (id, submission_id, account_sub, status, description, created_at) VALUES (?, ?, ?, 'creating', ?, ?)", [id, submissionId, sub, description, this.now()])
      return true
    })()
    if (!reserved) throw new FeatureError('An invoice is already open for this game.')
    try {
      const data = await this.call('/api/v1/invoices', {
        method: 'POST',
        body: JSON.stringify({ to_email: s.email, amount_usd: FEATURED_USD, description, due_date: new Date(this.now()).toISOString().slice(0, 10) }),
      })
      const url = new URL(data.url)
      if (url.protocol !== 'https:' || url.origin !== new URL(this.cfg.payAgentUrl).origin || typeof data.id !== 'string' || !data.id || data.amount_usd !== FEATURED_USD)
        throw new Error('Invalid invoice response')
      this.db.run("UPDATE featured_game_invoices SET provider_id = ?, url = ?, status = 'open' WHERE id = ?", [data.id, url.href, id])
      return url.href
    } catch {
      this.db.run("UPDATE featured_game_invoices SET status = 'unknown' WHERE id = ?", [id])
      throw new FeatureError('The invoice could not be confirmed. Reload this page in a minute; contact hello@pit.world if it does not appear. Nothing was charged.')
    }
  }

  private async call(path: string, init: RequestInit = {}): Promise<any> {
    const cfg = this.cfg!
    const response = await (cfg.fetch ?? fetch)(`${cfg.payAgentUrl.replace(/\/+$/, '')}${path}`, {
      ...init,
      redirect: 'error',
      headers: { authorization: `Bearer ${cfg.key}`, accept: 'application/json', 'content-type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new Error('Invoice provider unavailable')
    return response.json()
  }

  /** Every minute: recover lost create responses, and feature each game whose invoice pay.agent reports paid. */
  async tick(): Promise<void> {
    if (this.running || !this.cfg) return
    this.running = true
    try {
      const uncertain = this.db
        .query("SELECT * FROM featured_game_invoices WHERE status = 'unknown' OR (status = 'creating' AND created_at < ?) ORDER BY checked_at, created_at LIMIT 25")
        .all(this.now() - 60_000) as Invoice[]
      if (uncertain.length) {
        try {
          const found = await this.call('/api/v1/invoices')
          for (const local of uncertain) {
            this.db.run('UPDATE featured_game_invoices SET checked_at = ? WHERE id = ?', [this.now(), local.id])
            const match = (Array.isArray(found.invoices) ? found.invoices : []).find((i: any) => i.description === local.description && i.amount_usd === FEATURED_USD)
            if (!match || typeof match.id !== 'string' || typeof match.url !== 'string') {
              if (local.created_at < this.now() - 3_600_000) this.db.run("UPDATE featured_game_invoices SET status = 'failed' WHERE id = ? AND status IN ('unknown','creating')", [local.id])
              continue
            }
            const url = new URL(match.url)
            if (url.protocol !== 'https:' || url.origin !== new URL(this.cfg.payAgentUrl).origin) continue
            this.db.run("UPDATE featured_game_invoices SET provider_id = ?, url = ?, status = 'open' WHERE id = ? AND status IN ('unknown','creating')", [match.id, url.href, local.id])
          }
        } catch {
          /* Try again next tick; never assume payment. */
        }
      }
      const open = this.db.query("SELECT * FROM featured_game_invoices WHERE status = 'open' ORDER BY checked_at, created_at LIMIT 25").all() as Invoice[]
      for (const invoice of open) {
        this.db.run('UPDATE featured_game_invoices SET checked_at = ? WHERE id = ?', [this.now(), invoice.id])
        try {
          const verified = await this.call(`/api/v1/invoices/${encodeURIComponent(invoice.provider_id!)}`)
          if (verified.id !== invoice.provider_id || verified.amount_usd !== FEATURED_USD || verified.description !== invoice.description) continue
          if (verified.status === 'paid') await this.grant(invoice)
          else if (verified.status === 'cancelled') this.db.run("UPDATE featured_game_invoices SET status = 'cancelled' WHERE id = ?", [invoice.id])
        } catch {
          /* Leave it open; an outage cannot feature a game. */
        }
      }
    } finally {
      this.running = false
    }
  }

  /** One paid invoice: the game is featured for life. Exactly once per invoice. */
  private async grant(invoice: Invoice): Promise<void> {
    const granted = this.db.transaction(() => {
      const row = this.db.query('SELECT status FROM featured_game_invoices WHERE id = ?').get(invoice.id) as { status: string } | null
      if (row?.status !== 'open') return false
      this.db.run("UPDATE featured_game_invoices SET status = 'paid', paid_at = ? WHERE id = ?", [this.now(), invoice.id])
      return true
    })()
    if (!granted) return
    const s = await this.submissions.markFeatured(invoice.submission_id)
    if (s) await this.options.onFeatured?.(s)
  }
}
