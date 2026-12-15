import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { artKey, GameArt, shotTarget, tronbrowserShooter } from '../src/game-art.js'
import { GAME_SITES, type GameSite } from '../src/game-sites.js'
import { createApp } from '../src/server.ts'
import type { Screenshotter } from '../src/web-fetch.js'

const PNG = { bytes: new Uint8Array([137, 80, 78, 71, 1, 2, 3]), mime: 'image/png' }
const ours: GameSite = GAME_SITES.find((g) => g.slug === 'bit-flip')!
const daily: GameSite = GAME_SITES.find((g) => g.url.endsWith('/games/daily'))!
const theirs: GameSite = { url: 'https://coolgame.example/play', host: 'coolgame.example', name: 'Cool Game', about: 'Dodge blocks.', kind: 'Arcade' }
const page = (icons: string) => ({ page: async (url: string) => ({ url, status: 200, text: `<html><head><meta property="og:image" content="https://site.example/og.png">${icons}</head><body></body></html>` }) })
const works: Screenshotter = async () => ({ ok: true, mime: 'image/jpeg', image: new Uint8Array([255, 216, 255]) })
const down: Screenshotter = async () => ({ ok: false, error: 'no worker' })

let dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'game-art-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

describe('game art', () => {
  it('shoots our arcade games on the bare /games/shot/ page, theirs directly, and never the Daily Round', () => {
    expect(shotTarget(ours)).toBe('https://pit.world/games/shot/bit-flip')
    expect(shotTarget(daily)).toBeNull()
    expect(shotTarget(theirs)).toBe('https://coolgame.example/play')
    expect(artKey(theirs)).toBe('coolgame.example-play')
  })

  it('stores a screenshot for our games, and a screenshot and logo for theirs, never SVG', async () => {
    const shots: string[] = []
    const images: string[] = []
    const art = new GameArt(tmp(), {
      screenshot: [async (url, o) => (shots.push(url), works(url, o))],
      fetcher: page('<link rel="icon" href="/logo.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple.png">'),
      image: async (url) => (images.push(url), PNG),
    })
    expect(await art.capture(ours)).toMatchObject({ shot: 'pit.world-games-bit-flip-shot.jpg', from: 'screenshot' })
    expect(art.get(ours.url)?.logo).toBeUndefined()
    expect(await art.capture(theirs)).toMatchObject({ shot: 'coolgame.example-play-shot.jpg', logo: 'coolgame.example-play-logo.png' })
    expect(images).toEqual(['https://coolgame.example/apple.png'])
    expect(shots).toEqual(['https://pit.world/games/shot/bit-flip', 'https://coolgame.example/play'])
    const [decorated] = art.decorate([theirs])
    expect(decorated).toMatchObject({ shot: '/games/art/coolgame.example-play-shot.jpg', logo: '/games/art/coolgame.example-play-logo.png' })
    expect(art.path('coolgame.example-play-logo.png')).not.toBeNull()
    expect(art.path('../art.json')).toBeNull()
    expect(art.path('x.svg')).toBeNull()
  })

  it('tries each screenshot provider in turn', async () => {
    const tried: string[] = []
    const art = new GameArt(tmp(), {
      screenshot: [async (u, o) => (tried.push('c0mpute'), down(u, o)), async (u, o) => (tried.push('tronbrowser'), works(u, o))],
      fetcher: page(''),
      image: async () => PNG,
    })
    expect((await art.capture(ours)).from).toBe('screenshot')
    expect(tried).toEqual(['c0mpute', 'tronbrowser'])
    const tron = tronbrowserShooter({ shoot: async () => ({ bytes: PNG.bytes, mime: 'image/png' }) })
    expect(await tron('https://x.example', { fullPage: false })).toMatchObject({ ok: true, mime: 'image/png' })
    expect(await tronbrowserShooter({ shoot: async () => { throw new Error('busy') } })('https://x.example', { fullPage: false })).toEqual({ ok: false, error: 'tronbrowser: busy' })
  })

  it("uses their og:image when no screenshot comes, but never pit.world's banner for our games", async () => {
    const dir = tmp()
    const art = new GameArt(dir, { screenshot: [down], fetcher: page(''), image: async () => PNG })
    expect(await art.capture(theirs)).toMatchObject({ shot: 'coolgame.example-play-shot.png', from: 'og' })
    const mine = await art.capture(ours)
    expect(mine.shot).toBeUndefined()
    expect(art.decorate([ours])[0]!.shot).toBeUndefined()
    expect(new GameArt(dir, { screenshot: null, fetcher: page(''), image: async () => null }).get(theirs.url)?.shot).toBe('coolgame.example-play-shot.png')
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('forgets art stored before `from` was recorded, so a site banner is taken again', () => {
    const dir = tmp()
    writeFileSync(join(dir, 'art.json'), JSON.stringify({ [ours.url]: { shot: 'pit.world-games-bit-flip-shot.png', at: 1, error: 'screenshot: x' }, [theirs.url]: { shot: 'a.jpg', from: 'og', at: 1 } }))
    const art = new GameArt(dir, { screenshot: null, fetcher: page(''), image: async () => null })
    expect(art.get(ours.url)).toBeUndefined()
    expect(art.get(theirs.url)?.shot).toBe('a.jpg')
  })

  it('backfills only what is missing or stale, retries failures after a day, and everything on force', async () => {
    let t = 1_800_000_000_000
    let calls = 0
    const art = new GameArt(tmp(), { screenshot: [async (u, o) => (calls++, works(u, o))], fetcher: page('<link rel="icon" href="/i.png">'), image: async () => PNG, now: () => t })
    expect(await art.backfill([ours, theirs, daily])).toEqual({ captured: 2, failed: 1, skipped: 0 })
    expect(await art.backfill([ours, theirs, daily])).toEqual({ captured: 0, failed: 0, skipped: 3 })
    t += 8 * 86_400_000
    expect((await art.backfill([ours])).captured).toBe(1)
    expect((await art.backfill([ours, theirs], { force: true })).captured).toBe(2)
    expect(calls).toBe(5)
    const failing = new GameArt(tmp(), { screenshot: [down], fetcher: { page: async () => { throw new Error('offline') } }, image: async () => null, now: () => t })
    expect(await failing.backfill([theirs])).toEqual({ captured: 0, failed: 1, skipped: 0 })
    expect(await failing.backfill([theirs])).toEqual({ captured: 0, failed: 0, skipped: 1 })
    t += 86_400_001
    expect((await failing.backfill([theirs])).failed).toBe(1)
  })
})

describe('game art routes', () => {
  it('shows screenshots on /games, serves them from pit.world, and opens the bare autostart page noindex', async () => {
    const art = new GameArt(tmp(), { screenshot: [async () => ({ ok: true, mime: 'image/png', image: PNG.bytes })], fetcher: page(''), image: async () => PNG })
    await art.capture(ours)
    const app = createApp({ keys: {}, network: { has: () => false }, gameArt: art, adminToken: 'admin-token' })
    const html = await (await app.request('/games')).text()
    expect(html).toContain('src="/games/art/pit.world-games-bit-flip-shot.png"')
    expect(html).not.toContain('style="')
    const img = await app.request('/games/art/pit.world-games-bit-flip-shot.png')
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect((await app.request('/games/art/art.json')).status).toBe(404)
    const shot = await app.request('/games/shot/bit-flip')
    expect(shot.status).toBe(200)
    expect(shot.headers.get('x-robots-tag')).toBe('noindex')
    const bare = await shot.text()
    expect(bare).toContain('data-autostart')
    expect(bare).toContain('data-game="bit-flip"')
    expect(bare).not.toContain('class="bar"')
    expect(bare).not.toContain('data-games-subscribe')
    expect((await app.request('/games/shot/daily')).status).toBe(404)
    expect((await app.request('/api/admin/games/art', { method: 'POST' })).status).toBe(401)
    const run = await app.request('/api/admin/games/art', { method: 'POST', headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' }, body: JSON.stringify({ url: ours.url, force: true }) })
    expect((await run.json()).captured).toBe(1)
  })
})
