import { afterEach, describe, expect, it } from 'bun:test'
import { Games, pacificGameDate, shuffleOptions, validateTriviaRound } from '../src/games.js'
import { createApp } from '../src/server.ts'
import { GAME_SHELVES, GAME_SITES, featuredGame, gamePath, gameShelf, gameSites, searchGames } from "../src/game-sites.js"
import { gamesPage } from '../src/html.js'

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

  it('serves pit.world/games with every game and the daily-game opt-in, and protects round publication', async () => {
    games = new Games(':memory:')
    const app = createApp({ keys: {}, games, adminToken: 'test-admin-token', network: { has: () => false } })
    const page = await app.request('/games')
    expect(page.status).toBe(200)
    const html = await page.text()
    for (const g of GAME_SITES) expect(html).toContain(`href="${gamePath(g)}"`)
    expect(html).toContain('name="site" value="games.pit.world"')
    expect(html).toContain('action="/subscribe"')
    const daily = await (await app.request('/games/daily')).text()
    expect(daily).toContain('data-pf-games')
    expect(daily).toContain('data-games-subscribe')
    for (const path of ['/games/', '/games/assets/games.js', '/games/anything?x=1']) {
      const moved = await app.request(path)
      expect(moved.status).toBe(301)
      expect(moved.headers.get('location')).toBe('/games')
    }
    expect((await app.request('/games.js')).status).toBe(200)
    // Every arcade game has its page, its script and the opt-in; there are at least a dozen games.
    expect(GAME_SITES.length).toBeGreaterThanOrEqual(12)
    for (const g of GAME_SITES.filter((x) => x.slug)) {
      const res = await app.request(`/games/${g.slug}`)
      expect(res.status).toBe(200)
      const body = await res.text()
      expect(body).toContain(`data-game="${g.slug}"`)
      expect(body).toContain('value="games.pit.world"')
      expect((await app.request(`/game-${g.slug}.js`)).status).toBe(200)
    }
    expect((await app.request('/game-kit.js')).status).toBe(200)
    const home = await (await app.request('/')).text()
    expect(home).toContain('href="/games"')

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

describe('game sites', () => {
  it('adds *.pit.world sites the directory files under Games, once, and skips other hosts', () => {
    const filed = [
      { host: 'chess.pit.world', url: 'https://chess.pit.world/', name: 'Chess', about: 'Play chess', paths: ['entertainment/games'] },
      { host: 'aiornot.pwa.pit.world', url: 'https://aiornot.pwa.pit.world/', name: 'dup', about: '', paths: ['entertainment/games'] },
      { host: 'example.com', url: 'https://example.com/', name: 'Elsewhere', about: '', paths: ['entertainment/games'], source: 'staff' },
      { host: 'radio.pit.world', url: 'https://radio.pit.world/', name: 'Radio', about: '', paths: ['entertainment/radio'] },
    ]
    const hosts = gameSites(filed).map((g) => g.host)
    expect(hosts).toEqual([...GAME_SITES.map((g) => g.host), 'chess.pit.world'])
  })

  it('lists every game on the Games tab, matches first', () => {
    const hits = searchGames(GAME_SITES, 'ai or not')
    expect(hits).toHaveLength(GAME_SITES.length)
    expect(hits[0]!.host).toBe('aiornot.pwa.pit.world')
    expect(searchGames(GAME_SITES, 'zzzz')).toHaveLength(GAME_SITES.length)
  })
})

describe('pit.world/games portal layout', () => {
  it('features one game a day, the next one tomorrow, and shelves every game once', () => {
    const today = featuredGame(GAME_SITES, '2026-12-15')!
    expect(featuredGame(GAME_SITES, '2026-12-15')).toBe(today)
    expect(featuredGame(GAME_SITES, '2026-12-16')).not.toBe(today)
    expect(featuredGame([], '2026-12-15')).toBeUndefined()
    expect(gameShelf(GAME_SITES.find((g) => g.slug === 'packet-dodge')!)).toBe('quick')
    expect(gameShelf(GAME_SITES.find((g) => g.slug === 'bit-flip')!)).toBe('puzzles')
    expect(gameShelf(GAME_SITES.find((g) => g.host === 'nightcell7.com')!)).toBe('network')
    const html = gamesPage(GAME_SITES, '2026-12-15')
    expect(html).toContain('class="games-hero"')
    expect(html).toContain(`href="${today.url}"`)
    for (const s of GAME_SHELVES) expect(html).toContain(`id="games-${s.id}"`)
    expect(html.match(/class="game-card"/g)).toHaveLength(GAME_SITES.length)
    expect(html).toContain('name="t" value="games"')
    expect(html).toContain('href="/games/random"')
    expect(html).not.toContain('style="')
  })

  it('sends /games/random to one of our games, uncached', async () => {
    const app = createApp({ keys: {}, network: { has: () => false } })
    const res = await app.request('/games/random')
    expect(res.status).toBe(302)
    expect(GAME_SITES.map(gamePath)).toContain(res.headers.get("location")!)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})
