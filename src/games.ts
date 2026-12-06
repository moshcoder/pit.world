import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { normalizeSource } from './newsletter.js'

export type TriviaQuestion = { id: string; prompt: string; options: string[]; answer: number; explanation?: string }
export type TriviaRound = { date: string; topic: string; questions: TriviaQuestion[]; provider?: string; model?: string }
export type PublicQuestion = Pick<TriviaQuestion, 'id' | 'prompt' | 'options'>

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const PLAYER_RE = /^[A-Za-z0-9_-]{16,64}$/
const ANSWER_RE = /^[a-z0-9][a-z0-9-]{0,19}$/

export function pacificGameDate(now = new Date()): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).map((part) => [part.type, part.value])) as Record<string, string>
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** Validate a generated round before it enters the public daily game. */
/** Fisher-Yates over the four options with crypto randomness; the answer index follows its option. */
export function shuffleOptions<Q extends { options: string[]; answer: number }>(q: Q, rand: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32): Q {
  const order = q.options.map((_, i) => i)
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!] }
  return { ...q, options: order.map((i) => q.options[i]!), answer: order.indexOf(q.answer) }
}

export function validateTriviaRound(input: unknown): TriviaRound {
  if (!input || typeof input !== 'object') throw new Error('round must be an object')
  const raw = input as Record<string, unknown>
  const date = typeof raw.date === 'string' ? raw.date : ''
  if (!DATE_RE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error('round date must be YYYY-MM-DD')
  const topic = typeof raw.topic === 'string' ? raw.topic.trim().slice(0, 100) : ''
  if (!topic) throw new Error('round topic is required')
  if (!Array.isArray(raw.questions) || raw.questions.length !== 10) throw new Error('a round needs exactly 10 questions')
  const questions = raw.questions.map((value, index): TriviaQuestion => {
    if (!value || typeof value !== 'object') throw new Error(`question ${index + 1} must be an object`)
    const q = value as Record<string, unknown>
    const id = typeof q.id === 'string' ? q.id : `q${index + 1}`
    const prompt = typeof q.prompt === 'string' ? q.prompt.trim() : ''
    const options = Array.isArray(q.options) ? q.options.map((v) => typeof v === 'string' ? v.trim() : '') : []
    const answer = Number(q.answer)
    const explanation = typeof q.explanation === 'string' ? q.explanation.trim().slice(0, 500) : undefined
    if (!ANSWER_RE.test(id)) throw new Error(`question ${index + 1} has an invalid id`)
    if (!prompt || prompt.length > 400) throw new Error(`question ${index + 1} has an invalid prompt`)
    if (options.length !== 4 || options.some((v) => !v || v.length > 180) || new Set(options).size !== 4)
      throw new Error(`question ${index + 1} needs four distinct answer choices`)
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) throw new Error(`question ${index + 1} has an invalid answer`)
    return { id, prompt, options, answer, ...(explanation ? { explanation } : {}) }
  })
  if (new Set(questions.map((q) => q.id)).size !== questions.length) throw new Error('question ids must be unique')
  return {
    date, topic, questions,
    ...(typeof raw.provider === 'string' ? { provider: raw.provider.slice(0, 80) } : {}),
    ...(typeof raw.model === 'string' ? { model: raw.model.slice(0, 120) } : {}),
  }
}

export type GameScore = { name: string; score: number; durationMs: number }
export type FinishInput = { playId: string; playerId: string; name: string; answers: Array<{ id: string; answer: number }> }

/** SQLite store for the one daily trivia round, anonymous plays, and public high scores. */
export class Games {
  readonly db: Database
  constructor(path: string, private readonly now: () => number = Date.now) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new Database(path, { create: true })
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS game_rounds (
        day TEXT PRIMARY KEY, topic TEXT NOT NULL, questions_json TEXT NOT NULL,
        provider TEXT, model TEXT, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS game_plays (
        id TEXT PRIMARY KEY, day TEXT NOT NULL, site TEXT NOT NULL, player_id TEXT NOT NULL,
        started_at INTEGER NOT NULL, completed_at INTEGER, score INTEGER, duration_ms INTEGER
      );
      CREATE INDEX IF NOT EXISTS game_plays_day_site_idx ON game_plays(day, site);
      CREATE UNIQUE INDEX IF NOT EXISTS game_plays_daily_player_idx ON game_plays(day, site, player_id);
      CREATE TABLE IF NOT EXISTS game_scores (
        day TEXT NOT NULL, site TEXT NOT NULL, player_id TEXT NOT NULL, name TEXT NOT NULL,
        score INTEGER NOT NULL, duration_ms INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY(day, site, player_id)
      );
      CREATE INDEX IF NOT EXISTS game_scores_leaderboard_idx ON game_scores(day, site, score DESC, duration_ms ASC, updated_at ASC);
    `)
  }

  publish(input: unknown): { created: boolean; round: TriviaRound } {
    const round = validateTriviaRound(input)
    // Generators tend to put the right answer first (the 2026-12-06 round was all A). Shuffle each
    // question's options once, at publish, and remap the answer so the stored key stays correct.
    round.questions = round.questions.map((q) => shuffleOptions(q))
    const result = this.db.query(`
      INSERT OR IGNORE INTO game_rounds (day, topic, questions_json, provider, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(round.date, round.topic, JSON.stringify(round.questions), round.provider ?? null, round.model ?? null, this.now())
    return { created: Number(result.changes) === 1, round: this.round(round.date)! }
  }

  round(day: string): TriviaRound | null {
    const row = this.db.query<{ day: string; topic: string; questions_json: string; provider: string | null; model: string | null }, [string]>(
      'SELECT day, topic, questions_json, provider, model FROM game_rounds WHERE day = ?',
    ).get(day)
    if (!row) return null
    return {
      date: row.day,
      topic: row.topic,
      questions: JSON.parse(row.questions_json),
      ...(row.provider ? { provider: row.provider } : {}),
      ...(row.model ? { model: row.model } : {}),
    }
  }

  start(siteInput: unknown, playerId: unknown, day = pacificGameDate()): { playId: string; alreadyPlayed?: true; round?: { date: string; topic: string; questions: PublicQuestion[] } } | null {
    const site = normalizeSource(siteInput)
    if (!site || typeof playerId !== 'string' || !PLAYER_RE.test(playerId)) return null
    const round = this.round(day)
    if (!round) return null
    const prior = this.db.query<{ id: string }, [string, string, string]>(
      'SELECT id FROM game_plays WHERE day = ? AND site = ? AND player_id = ?',
    ).get(day, site, playerId)
    if (prior) return { playId: prior.id, alreadyPlayed: true }
    const playId = randomUUID()
    this.db.query('INSERT INTO game_plays (id, day, site, player_id, started_at) VALUES (?, ?, ?, ?, ?)')
      .run(playId, day, site, playerId, this.now())
    return {
      playId,
      round: { date: round.date, topic: round.topic, questions: round.questions.map(({ id, prompt, options }) => ({ id, prompt, options })) },
    }
  }

  finish(input: FinishInput): { score: number; durationMs: number; bestScore: number; improved: boolean } | null {
    if (typeof input.playId !== 'string' || typeof input.playerId !== 'string' || !PLAYER_RE.test(input.playerId)) return null
    const play = this.db.query<{ id: string; day: string; site: string; player_id: string; started_at: number; completed_at: number | null; score: number | null; duration_ms: number | null }, [string]>(
      'SELECT id, day, site, player_id, started_at, completed_at, score, duration_ms FROM game_plays WHERE id = ?',
    ).get(input.playId)
    if (!play || play.player_id !== input.playerId) return null
    if (play.completed_at !== null) {
      const best = this.db.query<{ score: number }, [string, string, string]>(
        'SELECT score FROM game_scores WHERE day = ? AND site = ? AND player_id = ?',
      ).get(play.day, play.site, play.player_id)
      return { score: play.score ?? 0, durationMs: play.duration_ms ?? 0, bestScore: best?.score ?? play.score ?? 0, improved: false }
    }
    const round = this.round(play.day)
    if (!round || !Array.isArray(input.answers) || input.answers.length !== round.questions.length) return null
    let score = 0
    for (let i = 0; i < round.questions.length; i++) {
      const answer = input.answers[i]
      const question = round.questions[i]
      if (!answer || answer.id !== question!.id || !Number.isInteger(answer.answer) || answer.answer < 0 || answer.answer > 3) return null
      if (answer.answer === question!.answer) score++
    }
    const durationMs = Math.min(2 * 60 * 60_000, Math.max(0, this.now() - play.started_at))
    const name = Array.from(String(input.name ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').trim()).slice(0, 24).join('')
    if (!name) return null
    const prior = this.db.query<{ score: number; duration_ms: number }, [string, string, string]>(
      'SELECT score, duration_ms FROM game_scores WHERE day = ? AND site = ? AND player_id = ?',
    ).get(play.day, play.site, play.player_id)
    const improved = !prior || score > prior.score || (score === prior.score && durationMs < prior.duration_ms)
    const tx = this.db.transaction(() => {
      this.db.query('UPDATE game_plays SET completed_at = ?, score = ?, duration_ms = ? WHERE id = ?')
        .run(this.now(), score, durationMs, play.id)
      this.db.query(`
        INSERT INTO game_scores (day, site, player_id, name, score, duration_ms, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(day, site, player_id) DO UPDATE SET
          name = excluded.name, score = excluded.score, duration_ms = excluded.duration_ms, updated_at = excluded.updated_at
        WHERE excluded.score > game_scores.score OR
          (excluded.score = game_scores.score AND excluded.duration_ms < game_scores.duration_ms)
      `).run(play.day, play.site, play.player_id, name, score, durationMs, this.now())
    })
    tx()
    const best = this.db.query<{ score: number }, [string, string, string]>(
      'SELECT score FROM game_scores WHERE day = ? AND site = ? AND player_id = ?',
    ).get(play.day, play.site, play.player_id)
    return { score, durationMs, bestScore: best?.score ?? score, improved }
  }

  leaderboard(siteInput: unknown, day = pacificGameDate(), limit = 10): GameScore[] {
    const site = normalizeSource(siteInput)
    if (!site) return []
    const n = Math.min(50, Math.max(1, Math.floor(Number(limit) || 10)))
    return this.db.query<GameScore, [string, string, number]>(
      'SELECT name, score, duration_ms AS durationMs FROM game_scores WHERE day = ? AND site = ? ORDER BY score DESC, duration_ms ASC, updated_at ASC LIMIT ?',
    ).all(day, site, n)
  }
}
