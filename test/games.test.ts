import { afterEach, describe, expect, it } from 'bun:test'
import { Games, pacificGameDate, shuffleOptions, validateTriviaRound } from '../src/games.js'
import { createApp } from '../src/server.ts'

const questions = Array.from({ length: 10 }, (_, index) => ({
  id: `q${index + 1}`,
  prompt: `Question ${index + 1}?`,
  options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
  answer: index % 4,
}))
const round = (date = '2026-12-04') => ({ date, topic: 'The open web', questions, provider: 'c0mpute', model: 'test' })

describe('daily games', () => {
  let games: Games | null = null
  afterEach(() => { games?.db.close(); games = null })

  it('validates ten distinct multiple-choice questions and exact calendar dates', () => {
    expect(validateTriviaRound(round()).questions).toHaveLength(10)
    expect(() => validateTriviaRound({ ...round(), date: '2026-02-31' })).toThrow('date')
    expect(() => validateTriviaRound({ ...round(), questions: questions.slice(0, 9) })).toThrow('exactly 10')
    expect(() => validateTriviaRound({ ...round(), questions: [{ ...questions[0], options: ['same', 'same', 'third', 'fourth'] }, ...questions.slice(1)] })).toThrow('four distinct')
  })

  it('shuffles options at publish and keeps the right answer attached', () => {
    const q = { id: 'q1', prompt: 'p', options: ['right', 'w1', 'w2', 'w3'], answer: 0 }
    const seq = [0.1, 0.9, 0.5]; let i = 0
    const out = shuffleOptions(q, () => seq[i++ % seq.length]!)
    expect(out.options[out.answer]).toBe('right')
    const firsts = new Set(Array.from({ length: 200 }, () => shuffleOptions(q).answer))
    expect(firsts.size).toBeGreaterThan(1)
  })

  it('keeps the answer key private, allows one play per browser per site/day, and scores on the server', () => {
    let now = Date.UTC(2026, 11, 4, 17)
    games = new Games(':memory:', () => now)
    const stored = games.publish(round()).round
    const started = games.start('games.pit.world', 'player_123456789abc', '2026-12-04')!
    expect(started.round?.questions[0]).toMatchObject({ id: 'q1', prompt: 'Question 1?' })
    expect([...started.round!.questions[0]!.options].sort()).toEqual(['Alpha', 'Beta', 'Delta', 'Gamma'])
    expect(JSON.stringify(started)).not.toContain('"answer"')
    expect(games.start('games.pit.world', 'player_123456789abc', '2026-12-04')).toMatchObject({ alreadyPlayed: true })
    now += 70_000
    const answers = stored.questions.map((question) => ({ id: question.id, answer: question.answer }))
    const score = games.finish({ playId: started.playId, playerId: 'player_123456789abc', name: 'Riot Player', answers })!
    expect(score).toMatchObject({ score: 10, bestScore: 10, improved: true })
    expect(games.leaderboard('games.pit.world', '2026-12-04')).toEqual([{ name: 'Riot Player', score: 10, durationMs: 70_000 }])
    expect(games.start('other.pit.world', 'player_123456789abc', '2026-12-04')?.alreadyPlayed).toBeUndefined()
  })

  it('sends every games page to pwamart.com/games and protects round publication with the admin bearer token', async () => {
    games = new Games(':memory:')
    const app = createApp({ keys: {}, games, adminToken: 'test-admin-token', network: { has: () => false } })
    for (const path of ['/games', '/games/', '/games/assets/games.js', '/games/anything?x=1']) {
      const moved = await app.request(path)
      expect(moved.status).toBe(301)
      expect(moved.headers.get('location')).toBe('https://pwamart.com/games')
    }
    const home = await (await app.request('/')).text()
    expect(home).not.toContain('href="/games/"')

    const body = round(pacificGameDate())
    const denied = await app.request('/api/admin/games/round', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect(denied.status).toBe(401)
    const published = await app.request('/api/admin/games/round', { method: 'POST', headers: { authorization: 'Bearer test-admin-token', 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect(published.status).toBe(201)
    const publicRound = await app.request('/api/games/round')
    expect(JSON.stringify(await publicRound.json())).not.toContain('"answer"')
    const privateRound = await app.request('/api/admin/games/round', { headers: { authorization: 'Bearer test-admin-token' } })
    expect(JSON.stringify(await privateRound.json())).toContain('"answer"')
    const id = 'player_123456789abc'
    const started = await app.request('/api/games/play', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: 'games.pit.world', playerId: id }) })
    expect(started.headers.get('access-control-allow-origin')).toBe('*')
    expect((await started.json()).round.questions).toHaveLength(10)
    const repeat = await app.request('/api/games/play', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: 'games.pit.world', playerId: id }) })
    expect(await repeat.json()).toMatchObject({ alreadyPlayed: true })
  })
})
