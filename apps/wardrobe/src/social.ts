import {Fault, uid, uuid, text} from './core.ts'
import type {Run} from './db.ts'

/**
 * The game around wardrobes: votes, comments, photos, and points that add up to levels, badges and a
 * leaderboard. Points live in a ledger with one row per thing that earned them, so nothing is paid twice
 * and a rule can be changed without losing history.
 */
export const POINTS = {join: 10, day: 5, piece: 2, wardrobe: 25, photo: 5, vote_given: 1, vote_received: 10, comment_written: 2, comment_received: 3, share: 3, click: 5, store: 3} as const
export type Kind = keyof typeof POINTS
export const EARN: [Kind, string][] = [['vote_received', 'Someone votes for your wardrobe'], ['wardrobe', 'A public wardrobe reaches 5 pieces'], ['click', 'A shopper presses Buy on your piece'], ['day', 'Each day you open your closet (streaks earn badges)'],
  ['photo', 'Add a photo'], ['comment_received', 'Someone comments on your wardrobe'], ['share', 'Share a wardrobe on a network'], ['store', 'List a piece at another store for price compare'], ['piece', 'Add a piece'], ['comment_written', 'Write a comment'], ['vote_given', 'Vote for a wardrobe']]
export const LEVELS: [number, string][] = [[0, 'Window Shopper'], [50, 'Thrifter'], [150, 'Stylist'], [400, 'Curator'], [1000, 'Trendsetter'], [2500, 'Icon']]
export function level(points: number) {
  let n = 0
  while (n + 1 < LEVELS.length && points >= LEVELS[n + 1][0]) n++
  const next = LEVELS[n + 1]
  return {level: n + 1, title: LEVELS[n][1], points, next: next ? {title: next[1], at: next[0], to_go: next[0] - points, progress: Math.round((points - LEVELS[n][0]) / (next[0] - LEVELS[n][0]) * 100)} : null}
}
type Stats = {wardrobes: number; biggest: number; photos: number; votes: number; comments: number; stores: number; streak: number; clicks: number; shares: number; given: number}
export const BADGES: {id: string; name: string; how: string; has: (s: Stats) => boolean}[] = [
  {id: 'first-look', name: 'First Look', how: 'Publish a wardrobe with 5 pieces', has: s => s.wardrobes >= 1},
  {id: 'capsule', name: 'Capsule Builder', how: 'Build a wardrobe of 10 pieces', has: s => s.biggest >= 10},
  {id: 'shutterbug', name: 'Shutterbug', how: 'Add 3 photos', has: s => s.photos >= 3},
  {id: 'price-hunter', name: 'Price Hunter', how: 'List 3 pieces at another store', has: s => s.stores >= 3},
  {id: 'supporter', name: 'Supporter', how: 'Vote for 10 wardrobes', has: s => s.given >= 10},
  {id: 'sharer', name: 'Megaphone', how: 'Share on 3 networks', has: s => s.shares >= 3},
  {id: 'streak-3', name: 'On a Roll', how: 'Open your closet 3 days in a row', has: s => s.streak >= 3},
  {id: 'streak-7', name: 'Week Streak', how: 'Open your closet 7 days in a row', has: s => s.streak >= 7},
  {id: 'talk', name: 'Conversation Starter', how: 'Get 5 comments', has: s => s.comments >= 5},
  {id: 'favorite', name: 'Crowd Favorite', how: 'Get 10 votes', has: s => s.votes >= 10},
  {id: 'closer', name: 'Closer', how: 'Get 10 Buy clicks', has: s => s.clicks >= 10},
  {id: 'icon', name: 'Style Icon', how: 'Get 100 votes', has: s => s.votes >= 100},
]
const MAX_PHOTO = 450_000, MAX_PHOTOS = 400, PER_WARDROBE = 8
const kindOf = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null

export class Social {
  run: Run; house: string[]
  constructor(run: Run, house: string[] = []) { this.run = run; this.house = house }

  async init() {
    await this.run(`CREATE TABLE IF NOT EXISTS wd_votes (wardrobe uuid NOT NULL REFERENCES wd_wardrobes(id) ON DELETE CASCADE, closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE,
      at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (wardrobe, closet))`)
    await this.run(`CREATE TABLE IF NOT EXISTS wd_comments (id uuid PRIMARY KEY, wardrobe uuid NOT NULL REFERENCES wd_wardrobes(id) ON DELETE CASCADE, closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE,
      body text NOT NULL, at timestamptz NOT NULL DEFAULT now())`)
    await this.run('CREATE INDEX IF NOT EXISTS wd_comments_wardrobe ON wd_comments(wardrobe, at)')
    await this.run(`CREATE TABLE IF NOT EXISTS wd_photos (id uuid PRIMARY KEY, closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE, wardrobe uuid REFERENCES wd_wardrobes(id) ON DELETE CASCADE,
      body text NOT NULL, bytes int NOT NULL, at timestamptz NOT NULL DEFAULT now())`)
    await this.run('CREATE INDEX IF NOT EXISTS wd_photos_wardrobe ON wd_photos(wardrobe, at)')
    await this.run(`CREATE TABLE IF NOT EXISTS wd_points (closet uuid NOT NULL REFERENCES wd_closets(id) ON DELETE CASCADE, kind text NOT NULL, ref text NOT NULL, points int NOT NULL,
      at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (closet, kind, ref))`)
    await this.run('CREATE INDEX IF NOT EXISTS wd_points_at ON wd_points(at)')
  }

  /** Give points for one thing, once. Returns what was given (0 when it had already been counted). */
  async award(closet: string, kind: Kind, ref: string): Promise<number> {
    const rows = await this.run('INSERT INTO wd_points(closet, kind, ref, points) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING points', [closet, kind, ref, POINTS[kind]]).catch(() => [])
    return rows.length ? POINTS[kind] : 0
  }

  // Votes: one per closet per wardrobe, never for your own.
  async vote(closet: string, slug: unknown) {
    const [w] = await this.run("SELECT id, closet, slug FROM wd_wardrobe_v3 WHERE slug = $1 AND visibility <> 'private' AND NOT hidden", [String(slug ?? '').trim().toLowerCase()])
    if (!w) throw new Fault(404, 'No public wardrobe with that slug.')
    if (w.closet === closet) throw new Fault(409, 'You cannot vote for your own wardrobe. Share it and let others vote.')
    const gone = await this.run('DELETE FROM wd_votes WHERE wardrobe = $1 AND closet = $2 RETURNING wardrobe', [w.id, closet])
    let earned = 0
    if (!gone.length) {
      await this.run('INSERT INTO wd_votes(wardrobe, closet) VALUES ($1, $2) ON CONFLICT DO NOTHING', [w.id, closet])
      earned = await this.award(closet, 'vote_given', w.id)
      await this.award(w.closet, 'vote_received', `${w.id}:${closet}`)
    }
    const [{n}] = await this.run('SELECT count(*)::int AS n FROM wd_votes WHERE wardrobe = $1', [w.id])
    return {wardrobe: w.slug, voted: !gone.length, votes: n, earned}
  }
  async voted(closet: string, wardrobe: string) { return (await this.run('SELECT 1 AS ok FROM wd_votes WHERE wardrobe = $1 AND closet = $2', [wardrobe, closet])).length > 0 }

  // Comments.
  async comment(closet: string, slug: unknown, body: unknown) {
    const words = text(body, 'text', 500, true)!
    const [w] = await this.run("SELECT id, closet, slug FROM wd_wardrobe_v3 WHERE slug = $1 AND visibility <> 'private' AND NOT hidden", [String(slug ?? '').trim().toLowerCase()])
    if (!w) throw new Fault(404, 'No public wardrobe with that slug.')
    const [{n}] = await this.run("SELECT count(*)::int AS n FROM wd_comments WHERE closet = $1 AND at > now() - interval '1 hour'", [closet])
    if (n >= 30) throw new Fault(429, 'That is a lot of comments in one hour. Give it a little while.')
    const id = uid()
    await this.run('INSERT INTO wd_comments(id, wardrobe, closet, body) VALUES ($1, $2, $3, $4)', [id, w.id, closet, words])
    let earned = 0
    if (w.closet !== closet) { earned = await this.award(closet, 'comment_written', `${w.id}:${new Date().toISOString().slice(0, 10)}`); await this.award(w.closet, 'comment_received', id) }
    return {id, wardrobe: w.slug, text: words, earned}
  }
  async comments(wardrobe: string) {
    return this.run(`SELECT m.id, m.body AS text, m.at, c.handle, c.name FROM wd_comments m JOIN wd_closets c ON c.id = m.closet WHERE m.wardrobe = $1 AND NOT c.hidden ORDER BY m.at DESC LIMIT 100`, [wardrobe])
  }
  /** The author can delete a comment, and so can the owner of the wardrobe it is on. */
  async deleteComment(closet: string, id: unknown) {
    const rows = await this.run('DELETE FROM wd_comments m USING wd_wardrobes w WHERE m.id = $1 AND w.id = m.wardrobe AND (m.closet = $2 OR w.closet = $2) RETURNING m.id', [uuid(id, 'comment_id'), closet])
    if (!rows.length) throw new Fault(404, 'No comment with that id that you can delete.')
    return {deleted: rows[0].id}
  }

  // Photos. Kept in the database as base64: small (the app shrinks them first), few, and nothing else to run.
  async addPhoto(closet: string, wardrobe: string | null, data: unknown) {
    const m = typeof data === 'string' ? /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data.trim()) : null
    if (!m) throw new Fault(400, 'Send the photo as a data: link of a JPEG, PNG or WebP picture.')
    const bytes = Buffer.from(m[1], 'base64')
    if (!kindOf(bytes)) throw new Fault(400, 'That file is not a JPEG, PNG or WebP picture.')
    if (bytes.length > MAX_PHOTO) throw new Fault(413, 'That photo is too large. The app shrinks photos before sending; over the API keep it under 450 KB.')
    const [{n, here}] = await this.run('SELECT count(*)::int AS n, count(*) FILTER (WHERE wardrobe = $2)::int AS here FROM wd_photos WHERE closet = $1', [closet, wardrobe])
    if (n >= MAX_PHOTOS) throw new Fault(409, `A closet holds up to ${MAX_PHOTOS} photos. Remove one you no longer need.`)
    if (wardrobe && here >= PER_WARDROBE) throw new Fault(409, `A wardrobe shows up to ${PER_WARDROBE} photos.`)
    const id = uid()
    await this.run('INSERT INTO wd_photos(id, closet, wardrobe, body, bytes) VALUES ($1, $2, $3, $4, $5)', [id, closet, wardrobe, bytes.toString('base64'), bytes.length])
    return {id, path: `/photo/${id}`, earned: await this.award(closet, 'photo', id)}
  }
  async photos(wardrobe: string) { return (await this.run('SELECT id FROM wd_photos WHERE wardrobe = $1 ORDER BY at', [wardrobe])).map(p => ({id: p.id, path: `/photo/${p.id}`})) }
  async removePhoto(closet: string, id: unknown) {
    const rows = await this.run('DELETE FROM wd_photos WHERE id = $1 AND closet = $2 RETURNING id', [uuid(id, 'photo_id'), closet])
    if (!rows.length) throw new Fault(404, 'No photo with that id in your closet.')
    return {deleted: rows[0].id}
  }
  /** The picture itself. A hidden closet's photos are not served; a private wardrobe's are, to whoever has the address (the owner's editor). */
  async photo(id: string) {
    const [row] = await this.run('SELECT p.body FROM wd_photos p JOIN wd_closets c ON c.id = p.closet WHERE p.id = $1 AND NOT c.hidden', [uuid(id)])
    if (!row) return null
    // threatcrush-disable-next-line js-encoded-payload-execution  a stored photo is turned back into bytes and served as an image; nothing is run
    const bytes = Buffer.from(row.body, 'base64')
    return {bytes, type: kindOf(bytes) ?? 'application/octet-stream'}
  }

  // Points, levels, badges.
  /** Count today's visit and return the run of days in a row. */
  async checkIn(closet: string) {
    const today = new Date().toISOString().slice(0, 10)
    const earned = await this.award(closet, 'day', today)
    const days = (await this.run("SELECT ref FROM wd_points WHERE closet = $1 AND kind = 'day' ORDER BY ref DESC LIMIT 60", [closet])).map(r => r.ref as string)
    let streak = 0
    for (let d = new Date(today + 'T00:00:00Z'); days.includes(d.toISOString().slice(0, 10)); d = new Date(d.getTime() - 864e5)) streak++
    return {streak, earned}
  }
  async progress(closet: string, streak = 0) {
    const [s] = await this.run(`SELECT
      (SELECT coalesce(sum(points), 0) FROM wd_points WHERE closet = $1)::int AS points,
      (SELECT coalesce(sum(points), 0) FROM wd_points WHERE closet = $1 AND at > now() - interval '7 days')::int AS week,
      (SELECT count(*) FROM wd_wardrobe_v3 WHERE closet = $1 AND visibility = 'public' AND items >= 5)::int AS wardrobes,
      (SELECT coalesce(max(items), 0) FROM wd_wardrobe_v3 WHERE closet = $1)::int AS biggest,
      (SELECT count(*) FROM wd_photos WHERE closet = $1)::int AS photos,
      (SELECT count(*) FROM wd_votes v JOIN wd_wardrobes w ON w.id = v.wardrobe WHERE w.closet = $1)::int AS votes,
      (SELECT count(*) FROM wd_votes WHERE closet = $1)::int AS given,
      (SELECT count(*) FROM wd_comments m JOIN wd_wardrobes w ON w.id = m.wardrobe WHERE w.closet = $1 AND m.closet <> $1)::int AS comments,
      (SELECT count(DISTINCT item) FROM wd_offers WHERE closet = $1)::int AS stores,
      (SELECT coalesce(sum(clicks), 0) FROM wd_items WHERE closet = $1)::int AS clicks,
      (SELECT count(*) FROM wd_points WHERE closet = $1 AND kind = 'share')::int AS shares`, [closet])
    const [{rank}] = await this.run('SELECT count(*)::int + 1 AS rank FROM (SELECT p.closet FROM wd_points p JOIN wd_closets c ON c.id = p.closet WHERE NOT (c.handle = ANY($2::text[])) GROUP BY p.closet HAVING sum(p.points) > $1) x', [s.points, this.house])
    const stats: Stats = {...s, streak}
    return {...level(s.points), points_this_week: s.week, rank, streak, votes_received: s.votes, badges: BADGES.map(b => ({id: b.id, name: b.name, how: b.how, earned: b.has(stats)}))}
  }
  /** What a profile page shows about someone else: level and earned badges, not their to-do list. */
  async standing(closet: string) {
    const p = await this.progress(closet)
    return {level: p.level, title: p.title, points: p.points, rank: p.rank, votes_received: p.votes_received, badges: p.badges.filter(b => b.earned).map(({id, name}) => ({id, name}))}
  }
  /** `skip` are house closets (the AI starter looks): they hold wardrobes but do not compete. */
  async leaderboard(period: unknown = 'week', skip: string[] = this.house) {
    const week = period !== 'all'
    const curators = await this.run(`SELECT c.handle, c.name, sum(p.points)::int AS points FROM wd_points p JOIN wd_closets c ON c.id = p.closet
      WHERE NOT c.hidden AND NOT (c.handle = ANY($2::text[])) AND ($1::boolean IS FALSE OR p.at > now() - interval '7 days') GROUP BY c.id, c.handle, c.name ORDER BY points DESC, min(p.at) LIMIT 25`, [week, skip])
    const wardrobes = await this.run(`SELECT w.slug, w.title, w.handle, w.covers, w.items, count(v.closet)::int AS votes FROM wd_wardrobe_v3 w JOIN wd_votes v ON v.wardrobe = w.id
      WHERE w.visibility = 'public' AND NOT w.hidden AND ($1::boolean IS FALSE OR v.at > now() - interval '7 days') GROUP BY w.id, w.slug, w.title, w.handle, w.covers, w.items ORDER BY votes DESC, w.slug LIMIT 25`, [week])
    return {period: week ? 'week' : 'all', curators: curators.map((c, i) => ({rank: i + 1, ...c, ...(week ? {} : {title: level(c.points).title})})), wardrobes: wardrobes.map((w, i) => ({rank: i + 1, ...w}))}
  }
}
