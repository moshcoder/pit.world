/**
 * The community on pit.world/games: ratings, upvotes, threaded comments, comment votes and karma,
 * with leaderboards and badges from @profullstack/leaderboard.
 *
 * Everything here is per signed-in account (a pit.world account: CoinPay OAuth 2.1 sign-in in the
 * browser, or a `pit login` token from the CLI), keyed by the account's `sub`, never by email.
 *
 * Karma is one ledger (karma_log). A first-time award (rating a game, upvoting it, a game approved)
 * carries a unique (sub, reason, ref), so undoing and redoing an action never earns twice. Votes on
 * comments move their author's karma up or down as the vote changes. Every award is also recorded
 * on the leaderboard, which ranks karma by day, week, month and all time and hands out badges.
 */
import { Database } from 'bun:sqlite'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createLeaderboard, sqlStore, type Badge, type EarnedBadge, type Leaderboard, type Profile } from '@profullstack/leaderboard'

export type Member = { sub: string; name?: string | null }

/** Karma for each action. Exported so the page can explain how to earn it. */
export const KARMA = {
  rate: 1,
  upvote: 1,
  review: 3,
  reply: 1,
  commentUpvoted: 2,
  commentDownvoted: -1,
  gameApproved: 25,
  featured: 50,
} as const
/** Karma it takes to downvote a comment (upvotes are open to everyone signed in). */
export const DOWNVOTE_KARMA = 10
/** A comment at or below this score is folded away. */
export const FOLD_SCORE = -3
/** Karma a member can earn from their own posts in a day (votes from others are not capped). */
const DAILY_POST_KARMA = 30
/** A top-level comment this long counts as a review. */
const REVIEW_CHARS = 40
const MAX_BODY = 2000
const MAX_DEPTH = 6

export const LEVELS = [
  { min: 0, name: 'Newcomer' },
  { min: 10, name: 'Player' },
  { min: 50, name: 'Regular' },
  { min: 150, name: 'Veteran' },
  { min: 400, name: 'Legend' },
  { min: 1000, name: 'Hall of Fame' },
] as const

/** A member's level for a karma total, and the next one up. */
export function levelFor(karma: number): { name: string; min: number; next: { name: string; min: number } | null } {
  let i = 0
  while (i + 1 < LEVELS.length && karma >= LEVELS[i + 1]!.min) i++
  const next = LEVELS[i + 1]
  return { name: LEVELS[i]!.name, min: LEVELS[i]!.min, next: next ? { name: next.name, min: next.min } : null }
}

/** The badges members earn on pit.world/games. */
export const GAME_BADGES: Badge[] = [
  { id: 'first-rating', emoji: '⭐', label: 'First rating', describe: 'Rated a game', when: (p) => (p.totals.ratings ?? 0) >= 1 },
  { id: 'critic', emoji: '🎯', label: 'Critic', describe: 'Rated 10 games', when: (p) => (p.totals.ratings ?? 0) >= 10 },
  { id: 'first-review', emoji: '✍️', label: 'First review', describe: 'Wrote a review', when: (p) => (p.totals.reviews ?? 0) >= 1 },
  { id: 'reviewer', emoji: '📝', label: 'Reviewer', describe: 'Wrote 10 reviews', when: (p) => (p.totals.reviews ?? 0) >= 10 },
  { id: 'talker', emoji: '💬', label: 'Talker', describe: 'Posted 25 comments', when: (p) => (p.totals.comments ?? 0) >= 25 },
  { id: 'liked', emoji: '👍', label: 'Liked', describe: 'Comments upvoted 10 times', when: (p) => (p.totals.upvotesReceived ?? 0) >= 10 },
  { id: 'crowd-favourite', emoji: '🏅', label: 'Crowd favourite', describe: 'Comments upvoted 100 times', when: (p) => (p.totals.upvotesReceived ?? 0) >= 100 },
  { id: 'maker', emoji: '🛠️', label: 'Maker', describe: 'Had a game listed', when: (p) => (p.totals.games ?? 0) >= 1 },
  { id: 'patron', emoji: '💎', label: 'Patron', describe: 'Featured a game', when: (p) => (p.totals.featured ?? 0) >= 1 },
  { id: 'streak-7', emoji: '🔥', label: 'Week streak', describe: 'Active 7 days in a row', when: (p) => p.bestStreak >= 7 },
  { id: 'streak-30', emoji: '☄️', label: 'Month streak', describe: 'Active 30 days in a row', when: (p) => p.bestStreak >= 30 },
  ...LEVELS.slice(1).map((l) => ({ id: `level-${l.name.toLowerCase().replace(/\s+/g, '-')}`, emoji: '🎖️', label: l.name, describe: `Reached ${l.min} karma`, when: (p: Profile) => (p.totals.karma ?? 0) >= l.min })),
  { id: 'top-ten-week', emoji: '🏆', label: 'Top ten', describe: 'Top ten in karma for a week', when: (p) => (p.ranks.karma?.week ?? 99) <= 10 },
  { id: 'number-one', emoji: '👑', label: 'Number one', describe: 'Most karma for a week', when: (p) => p.ranks.karma?.week === 1 },
]

export type Comment = {
  id: string
  slug: string
  parentId: string | null
  sub: string
  name: string
  body: string
  createdAt: number
  removed: boolean
  score: number
  up: number
  down: number
  /** The viewer's vote on it: 1, -1 or 0. */
  mine: number
  authorKarma: number
  authorLevel: string
  depth: number
  folded: boolean
  replies: Comment[]
}

export type GameStats = { slug: string; rating: number | null; ratings: number; upvotes: number; comments: number }
export type ActResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; status?: number }

const now = () => Date.now()
const dayStart = (t: number) => t - (t % 86_400_000)
const clean = (s: unknown, max: number) =>
  String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max + 1)
export const displayName = (m: Member) => String(m.name ?? '').trim().slice(0, 60) || `player-${m.sub.slice(-6)}`

export class GameCommunity {
  readonly db: Database
  readonly lb: Leaderboard
  private clock: () => number

  constructor(path: string, options: { siteUrl?: string; now?: () => number; onBadge?: (x: { player: string; name: string; badge: EarnedBadge }) => void } = {}) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new Database(path, { create: true })
    this.db.run('PRAGMA journal_mode = WAL')
    this.clock = options.now ?? now
    this.db.run('CREATE TABLE IF NOT EXISTS game_ratings (slug TEXT NOT NULL, sub TEXT NOT NULL, stars INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (slug, sub))')
    this.db.run('CREATE TABLE IF NOT EXISTS game_upvotes (slug TEXT NOT NULL, sub TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (slug, sub))')
    this.db.run(`CREATE TABLE IF NOT EXISTS game_comments (id TEXT PRIMARY KEY, slug TEXT NOT NULL, parent_id TEXT, sub TEXT NOT NULL, name TEXT NOT NULL,
      body TEXT NOT NULL, created_at INTEGER NOT NULL, removed INTEGER NOT NULL DEFAULT 0)`)
    this.db.run('CREATE INDEX IF NOT EXISTS game_comments_slug ON game_comments (slug, created_at)')
    this.db.run('CREATE INDEX IF NOT EXISTS game_comments_sub ON game_comments (sub, created_at)')
    this.db.run('CREATE TABLE IF NOT EXISTS comment_votes (comment_id TEXT NOT NULL, sub TEXT NOT NULL, value INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (comment_id, sub))')
    this.db.run('CREATE TABLE IF NOT EXISTS karma (sub TEXT PRIMARY KEY, name TEXT NOT NULL, karma INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)')
    this.db.run(`CREATE TABLE IF NOT EXISTS karma_log (id INTEGER PRIMARY KEY AUTOINCREMENT, sub TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL,
      ref TEXT NOT NULL, own INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, UNIQUE (sub, reason, ref))`)
    this.db.run('CREATE INDEX IF NOT EXISTS karma_log_sub ON karma_log (sub, at)')
    const execute = ({ sql, args }: { sql: string; args: unknown[] }) => ({ rows: this.db.query(sql).all(...(args as never[])) as Record<string, unknown>[] })
    const store = sqlStore({ execute, prefix: 'games_lb_' })
    for (const stmt of store.schema) this.db.run(stmt)
    this.lb = createLeaderboard({
      store,
      basePath: '/games/leaderboard',
      siteName: 'pit.world games',
      siteUrl: options.siteUrl ?? 'https://pit.world',
      boards: {
        karma: { label: 'Karma', metric: 'karma', format: 'integer', unit: 'karma', side: 'use', actor: 'Player', min: 1 },
        reviews: { label: 'Most reviews', metric: 'reviews', format: 'integer', unit: 'reviews', side: 'use', actor: 'Player', tiebreak: 'karma', min: 1 },
        ratings: { label: 'Most games rated', metric: 'ratings', format: 'integer', unit: 'ratings', side: 'use', actor: 'Player', tiebreak: 'karma', min: 1 },
        liked: { label: 'Most upvoted', metric: 'upvotesReceived', format: 'integer', unit: 'upvotes', side: 'use', actor: 'Player', min: 1 },
        streaks: { label: 'Longest streaks', metric: 'streak', side: 'use', actor: 'Player', min: 2 },
      },
      periods: ['week', 'month', 'all'],
      defaultPeriod: 'week',
      badges: GAME_BADGES,
      profileUrl: (id) => `/games/players/${encodeURIComponent(id)}`,
      now: this.clock,
      cacheMs: 5_000,
      ...(options.onBadge ? { onBadge: options.onBadge } : {}),
    })
  }

  private remember(m: Member) {
    this.db.run('INSERT INTO karma (sub, name, karma, updated_at) VALUES (?, ?, 0, ?) ON CONFLICT(sub) DO UPDATE SET name = excluded.name', [m.sub, displayName(m), this.clock()])
  }

  /**
   * Add karma (and any leaderboard metrics) to a member. With `once`, the (reason, ref) pair is
   * awarded at most once ever. `own` marks karma from the member's own posts, capped per day.
   */
  async award(m: Member, delta: number, reason: string, ref: string, options: { once?: boolean; own?: boolean; metrics?: Record<string, number> } = {}): Promise<{ awarded: number; badges: EarnedBadge[] }> {
    this.remember(m)
    let give = delta
    if (options.own && give > 0) {
      const today = (this.db.query('SELECT COALESCE(SUM(delta), 0) AS n FROM karma_log WHERE sub = ? AND own = 1 AND at >= ?').get(m.sub, dayStart(this.clock())) as { n: number }).n
      give = Math.max(0, Math.min(give, DAILY_POST_KARMA - today))
    }
    const at = this.clock()
    const res = this.db.run(`INSERT ${options.once ? 'OR IGNORE' : ''} INTO karma_log (sub, delta, reason, ref, own, at) VALUES (?, ?, ?, ?, ?, ?)`, [
      m.sub, give, reason, options.once ? ref : `${ref}#${at}#${randomBytes(3).toString('hex')}`, options.own ? 1 : 0, at,
    ])
    if (!res.changes) return { awarded: 0, badges: [] }
    this.db.run('UPDATE karma SET karma = karma + ?, updated_at = ? WHERE sub = ?', [give, at, m.sub])
    const metrics = { ...(options.metrics ?? {}), ...(give ? { karma: give } : {}) }
    const badges = Object.keys(metrics).length ? await this.lb.record({ player: m.sub, name: displayName(m), metrics, at }) : []
    return { awarded: give, badges }
  }

  karmaOf(sub: string): number {
    return (this.db.query('SELECT karma FROM karma WHERE sub = ?').get(sub) as { karma: number } | null)?.karma ?? 0
  }

  // ---- ratings and upvotes ----

  async rate(slug: string, m: Member, starsInput: unknown): Promise<ActResult<{ stats: GameStats; awarded: number; badges: EarnedBadge[] }>> {
    const stars = Number(starsInput)
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) return { ok: false, error: 'Pick 1 to 5 stars.' }
    this.db.run('INSERT INTO game_ratings (slug, sub, stars, at) VALUES (?, ?, ?, ?) ON CONFLICT(slug, sub) DO UPDATE SET stars = excluded.stars, at = excluded.at', [slug, m.sub, stars, this.clock()])
    const { awarded, badges } = await this.award(m, KARMA.rate, 'rate', slug, { once: true, metrics: { ratings: 1 } })
    return { ok: true, stats: this.stats(slug), awarded, badges }
  }

  async upvote(slug: string, m: Member, on: boolean): Promise<ActResult<{ stats: GameStats; awarded: number; badges: EarnedBadge[] }>> {
    if (on) this.db.run('INSERT OR IGNORE INTO game_upvotes (slug, sub, at) VALUES (?, ?, ?)', [slug, m.sub, this.clock()])
    else this.db.run('DELETE FROM game_upvotes WHERE slug = ? AND sub = ?', [slug, m.sub])
    const { awarded, badges } = on ? await this.award(m, KARMA.upvote, 'upvote', slug, { once: true, metrics: { upvotes: 1 } }) : { awarded: 0, badges: [] }
    return { ok: true, stats: this.stats(slug), awarded, badges }
  }

  /** The viewer's own rating and upvote on a game. */
  mine(slug: string, sub: string | null | undefined): { stars: number | null; upvoted: boolean } {
    if (!sub) return { stars: null, upvoted: false }
    const r = this.db.query('SELECT stars FROM game_ratings WHERE slug = ? AND sub = ?').get(slug, sub) as { stars: number } | null
    const u = this.db.query('SELECT 1 FROM game_upvotes WHERE slug = ? AND sub = ?').get(slug, sub)
    return { stars: r?.stars ?? null, upvoted: Boolean(u) }
  }

  stats(slug: string): GameStats {
    return this.allStats([slug]).get(slug)!
  }

  /** Rating, upvotes and comment counts for many games at once (for the cards). */
  allStats(slugs: string[]): Map<string, GameStats> {
    const out = new Map<string, GameStats>(slugs.map((s) => [s, { slug: s, rating: null, ratings: 0, upvotes: 0, comments: 0 }]))
    for (const r of this.db.query('SELECT slug, AVG(stars) AS avg, COUNT(*) AS n FROM game_ratings GROUP BY slug').all() as Array<{ slug: string; avg: number; n: number }>)
      if (out.has(r.slug)) Object.assign(out.get(r.slug)!, { rating: Math.round(r.avg * 10) / 10, ratings: r.n })
    for (const r of this.db.query('SELECT slug, COUNT(*) AS n FROM game_upvotes GROUP BY slug').all() as Array<{ slug: string; n: number }>) if (out.has(r.slug)) out.get(r.slug)!.upvotes = r.n
    for (const r of this.db.query('SELECT slug, COUNT(*) AS n FROM game_comments WHERE removed = 0 GROUP BY slug').all() as Array<{ slug: string; n: number }>) if (out.has(r.slug)) out.get(r.slug)!.comments = r.n
    return out
  }

  /** Upvotes per game since a time: the "trending" order on /games. */
  trending(since: number): Map<string, number> {
    const out = new Map<string, number>()
    const add = (rows: Array<{ slug: string; n: number }>, w: number) => rows.forEach((r) => out.set(r.slug, (out.get(r.slug) ?? 0) + r.n * w))
    add(this.db.query('SELECT slug, COUNT(*) AS n FROM game_upvotes WHERE at >= ? GROUP BY slug').all(since) as never, 3)
    add(this.db.query('SELECT slug, COUNT(*) AS n FROM game_ratings WHERE at >= ? GROUP BY slug').all(since) as never, 2)
    add(this.db.query('SELECT slug, COUNT(*) AS n FROM game_comments WHERE created_at >= ? AND removed = 0 GROUP BY slug').all(since) as never, 1)
    return out
  }

  // ---- comments ----

  async comment(slug: string, m: Member, input: { body?: unknown; parentId?: unknown }): Promise<ActResult<{ comment: { id: string }; awarded: number; badges: EarnedBadge[] }>> {
    const body = clean(input.body, MAX_BODY)
    if (body.length < 2) return { ok: false, error: 'Write something first.' }
    if (body.length > MAX_BODY) return { ok: false, error: `Keep it under ${MAX_BODY} characters.` }
    const hour = (this.db.query('SELECT COUNT(*) AS n FROM game_comments WHERE sub = ? AND created_at >= ?').get(m.sub, this.clock() - 3_600_000) as { n: number }).n
    if (hour >= 20) return { ok: false, error: 'That is a lot of comments for one hour. Take a break and come back.', status: 429 }
    let parentId: string | null = null
    if (input.parentId) {
      const parent = this.db.query('SELECT id, slug FROM game_comments WHERE id = ?').get(String(input.parentId)) as { id: string; slug: string } | null
      if (!parent || parent.slug !== slug) return { ok: false, error: 'That comment is gone.' }
      if (this.depth(parent.id) >= MAX_DEPTH) return { ok: false, error: 'This thread is nested deep enough; reply higher up.' }
      parentId = parent.id
    }
    const id = randomBytes(8).toString('hex')
    this.remember(m)
    this.db.run('INSERT INTO game_comments (id, slug, parent_id, sub, name, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, slug, parentId, m.sub, displayName(m), body, this.clock()])
    const review = !parentId && body.length >= REVIEW_CHARS
    // One review per game counts as a review; more top-level comments count as comments.
    const firstReview = review && !(this.db.query("SELECT 1 FROM karma_log WHERE sub = ? AND reason = 'review' AND ref = ?").get(m.sub, slug))
    const r = firstReview
      ? await this.award(m, KARMA.review, 'review', slug, { once: true, own: true, metrics: { reviews: 1, comments: 1 } })
      : await this.award(m, KARMA.reply, 'comment', id, { once: true, own: true, metrics: { comments: 1 } })
    return { ok: true, comment: { id }, awarded: r.awarded, badges: r.badges }
  }

  private depth(id: string): number {
    let d = 0
    let cur: string | null = id
    while (cur && d < 50) {
      const row = this.db.query('SELECT parent_id FROM game_comments WHERE id = ?').get(cur) as { parent_id: string | null } | null
      cur = row?.parent_id ?? null
      if (cur) d++
    }
    return d
  }

  /** Vote on a comment: 1 up, -1 down, 0 to take it back. Its author's karma follows. */
  async voteComment(commentId: string, m: Member, valueInput: unknown): Promise<ActResult<{ score: number; mine: number }>> {
    const value = Number(valueInput)
    if (![1, 0, -1].includes(value)) return { ok: false, error: 'A vote is up, down or none.' }
    const c = this.db.query('SELECT id, sub, name, removed FROM game_comments WHERE id = ?').get(commentId) as { id: string; sub: string; name: string; removed: number } | null
    if (!c || c.removed) return { ok: false, error: 'That comment is gone.', status: 404 }
    if (c.sub === m.sub) return { ok: false, error: 'You cannot vote on your own comment.', status: 403 }
    if (value === -1 && this.karmaOf(m.sub) < DOWNVOTE_KARMA) return { ok: false, error: `Downvoting opens at ${DOWNVOTE_KARMA} karma. Rate, review and get upvoted to earn it.`, status: 403 }
    const before = (this.db.query('SELECT value FROM comment_votes WHERE comment_id = ? AND sub = ?').get(commentId, m.sub) as { value: number } | null)?.value ?? 0
    if (value === 0) this.db.run('DELETE FROM comment_votes WHERE comment_id = ? AND sub = ?', [commentId, m.sub])
    else this.db.run('INSERT INTO comment_votes (comment_id, sub, value, at) VALUES (?, ?, ?, ?) ON CONFLICT(comment_id, sub) DO UPDATE SET value = excluded.value, at = excluded.at', [commentId, m.sub, value, this.clock()])
    this.remember(m)
    const worth = (v: number) => (v > 0 ? KARMA.commentUpvoted : v < 0 ? KARMA.commentDownvoted : 0)
    const delta = worth(value) - worth(before)
    const ups = (value > 0 ? 1 : 0) - (before > 0 ? 1 : 0)
    if (delta || ups) await this.award({ sub: c.sub, name: c.name }, delta, 'comment-vote', `${commentId}:${m.sub}`, { metrics: ups ? { upvotesReceived: ups } : {} })
    return { ok: true, score: this.score(commentId), mine: value }
  }

  private score(commentId: string): number {
    return (this.db.query('SELECT COALESCE(SUM(value), 0) AS n FROM comment_votes WHERE comment_id = ?').get(commentId) as { n: number }).n
  }

  /** The author takes a comment down: its text goes, its replies stay. */
  removeComment(commentId: string, m: Member): ActResult {
    const c = this.db.query('SELECT sub FROM game_comments WHERE id = ?').get(commentId) as { sub: string } | null
    if (!c) return { ok: false, error: 'That comment is gone.', status: 404 }
    if (c.sub !== m.sub) return { ok: false, error: 'Only its author can remove a comment.', status: 403 }
    this.db.run("UPDATE game_comments SET removed = 1, body = '' WHERE id = ?", [commentId])
    return { ok: true }
  }

  /** A game's comments as a tree, best first, with the viewer's votes and each author's karma. */
  thread(slug: string, viewer?: string | null): Comment[] {
    const rows = this.db
      .query(`SELECT c.id, c.slug, c.parent_id, c.sub, c.name, c.body, c.created_at, c.removed,
        COALESCE(SUM(CASE WHEN v.value > 0 THEN 1 ELSE 0 END), 0) AS up, COALESCE(SUM(CASE WHEN v.value < 0 THEN 1 ELSE 0 END), 0) AS down,
        COALESCE(MAX(CASE WHEN v.sub = ? THEN v.value END), 0) AS mine, COALESCE(k.karma, 0) AS karma
        FROM game_comments c LEFT JOIN comment_votes v ON v.comment_id = c.id LEFT JOIN karma k ON k.sub = c.sub
        WHERE c.slug = ? GROUP BY c.id`)
      .all(viewer ?? '', slug) as Array<{ id: string; slug: string; parent_id: string | null; sub: string; name: string; body: string; created_at: number; removed: number; up: number; down: number; mine: number; karma: number }>
    const byId = new Map<string, Comment>(
      rows.map((r) => [
        r.id,
        { id: r.id, slug: r.slug, parentId: r.parent_id, sub: r.sub, name: r.name, body: r.removed ? '' : r.body, createdAt: r.created_at, removed: Boolean(r.removed), up: r.up, down: r.down, score: r.up - r.down, mine: r.mine, authorKarma: r.karma, authorLevel: levelFor(r.karma).name, depth: 0, folded: false, replies: [] },
      ]),
    )
    const roots: Comment[] = []
    for (const c of byId.values()) (c.parentId && byId.get(c.parentId) ? byId.get(c.parentId)!.replies : roots).push(c)
    const order = (a: Comment, b: Comment) => b.score - a.score || a.createdAt - b.createdAt
    const walk = (list: Comment[], depth: number): Comment[] =>
      list
        .sort(order)
        .map((c) => ({ ...c, depth, folded: c.score <= FOLD_SCORE, replies: walk(c.replies, depth + 1) }))
        // A removed comment with no replies left under it has nothing to show.
        .filter((c) => !c.removed || c.replies.length)
    return walk(roots, 0)
  }

  /** The members who wrote the best-scored reviews of a game. */
  topReviewers(slug: string, limit = 5): Array<{ sub: string; name: string; karma: number; level: string; score: number }> {
    return (this.db
      .query(`SELECT c.sub, c.name, COALESCE(k.karma, 0) AS karma, COALESCE(SUM(v.value), 0) AS score FROM game_comments c
        LEFT JOIN comment_votes v ON v.comment_id = c.id LEFT JOIN karma k ON k.sub = c.sub
        WHERE c.slug = ? AND c.parent_id IS NULL AND c.removed = 0 GROUP BY c.sub ORDER BY score DESC, karma DESC LIMIT ?`)
      .all(slug, limit) as Array<{ sub: string; name: string; karma: number; score: number }>).map((r) => ({ ...r, level: levelFor(r.karma).name }))
  }

  /** A member's public profile: karma, level, badges, ranks and recent comments. */
  async player(sub: string): Promise<{ sub: string; name: string; karma: number; level: ReturnType<typeof levelFor>; profile: Profile | null; recent: Array<{ slug: string; id: string; body: string; createdAt: number }> } | null> {
    const k = this.db.query('SELECT sub, name, karma FROM karma WHERE sub = ?').get(sub) as { sub: string; name: string; karma: number } | null
    if (!k) return null
    const recent = this.db.query('SELECT slug, id, body, created_at AS createdAt FROM game_comments WHERE sub = ? AND removed = 0 ORDER BY created_at DESC LIMIT 10').all(sub) as Array<{ slug: string; id: string; body: string; createdAt: number }>
    return { sub: k.sub, name: k.name, karma: k.karma, level: levelFor(k.karma), profile: await this.lb.profile(sub), recent }
  }

  /** The karma history behind a member's total, newest first. */
  karmaHistory(sub: string, limit = 50): Array<{ delta: number; reason: string; ref: string; at: number }> {
    return (this.db.query('SELECT delta, reason, ref, at FROM karma_log WHERE sub = ? AND delta != 0 ORDER BY at DESC, id DESC LIMIT ?').all(sub, limit) as Array<{ delta: number; reason: string; ref: string; at: number }>).map((r) => ({ ...r, ref: r.ref.split('#')[0]! }))
  }
}
