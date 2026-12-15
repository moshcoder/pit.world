import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { artKey, GameArt, shotTarget } from '../src/game-art.js'
import { GAME_SITES, type GameSite } from '../src/game-sites.js'
import { createApp } from '../src/server.ts'

const PNG = { bytes: new Uint8Array([137, 80, 78, 71, 1, 2, 3]), mime: 'image/png' }
const ours: GameSite = GAME_SITES.find((g) => g.slug === 'bit-flip')!
const theirs: GameSite = { url: 'https://coolgame.example/play', host: 'coolgame.example', name: 'Cool Game', about: 'Dodge blocks.', kind: 'Arcade' }
const page = (icons: string) => ({ page: async (url: string) => ({ url, status: 200, text: `<html><head><meta property="og:image" content="https://coolgame.example/og.png">${icons}</head><body></body></html>` }) })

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
  it('shoots our games through the open /games/shot/ copy and their games directly', () => {
    expect(shotTarget(ours)).toBe('https://pit.world/games/shot/bit-flip')
    expect(shotTarget(GAME_SITES.find((g) => g.url.endsWith('/games/daily'))!)).toBe('https://pit.world/games/shot/daily')
    expect(shotTarget(theirs)).toBe('https://coolgame.example/play')
    expect(artKey(theirs)).toBe('coolgame.example-play')
  })

  it('stores a screenshot for our games, and a screenshot and logo for theirs, never SVG', async () => {
    const shots: string[] = []
    const images: string[] = []
    const art = new GameArt(tmp(), {
      screenshot: async (url) => (shots.push(url), { ok: true, mime: 'image/jpeg', image: new Uint8Array([255, 216, 255]) }),
      fetcher: page('<link rel="icon" href="/logo.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple.png">'),
      image: async (url) => (images.push(url), PNG),
    })
    expect(await art.capture(ours)).toMatchObject({ shot: 'pit.world-games-bit-flip-shot.jpg' })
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

  it('falls back to the page og:image when the worker cannot take a screenshot, and remembers across restarts', async () => {
    const dir = tmp()
    const art = new GameArt(dir, { screenshot: async () => ({ ok: false, error: 'no worker' }), fetcher: page(''), image: async () => PNG })
    expect(await art.capture(theirs)).toMatchObject({ shot: 'coolgame.example-play-shot.png' })
    expect(new GameArt(dir, { screenshot: null, fetcher: page(''), image: async () => null }).get(theirs.url)?.shot).toBe('coolgame.example-play-shot.png')
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('backfills only what is missing or stale, retries failures after a day, and everything on force', async () => {
    let t = 1_800_000_000_000
    let calls = 0
    const art = new GameArt(tmp(), { screenshot: async () => (calls++, { ok: true, mime: 'image/png', image: PNG.bytes }), fetcher: page('<link rel="icon" href="/i.png">'), image: async () => PNG, now: () => t })
    expect(await art.backfill([ours, theirs])).toEqual({ captured: 2, failed: 0, skipped: 0 })
    expect(await art.backfill([ours, theirs])).toEqual({ captured: 0, failed: 0, skipped: 2 })
    t += 8 * 86_400_000
    expect((await art.backfill([ours])).captured).toBe(1)
    expect((await art.backfill([ours, theirs], { force: true })).captured).toBe(2)
    expect(calls).toBe(5)
    const failing = new GameArt(tmp(), { screenshot: async () => ({ ok: false, error: 'down' }), fetcher: { page: async () => { throw new Error('offline') } }, image: async () => null, now: () => t })
    expect(await failing.backfill([theirs])).toEqual({ captured: 0, failed: 1, skipped: 0 })
    expect(await failing.backfill([theirs])).toEqual({ captured: 0, failed: 0, skipped: 1 })
    t += 86_400_001
    expect((await failing.backfill([theirs])).failed).toBe(1)
  })
})

describe('game art routes', () => {
  it('shows screenshots on /games, serves them from pit.world, and opens the shot copy noindex', async () => {
    const art = new GameArt(tmp(), { screenshot: async () => ({ ok: true, mime: 'image/png', image: PNG.bytes }), fetcher: page(''), image: async () => PNG })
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
    expect((await app.request('/games/shot/daily')).status).toBe(200)
    expect((await app.request('/games/shot/nope')).status).toBe(404)
    expect((await app.request('/api/admin/games/art', { method: 'POST' })).status).toBe(401)
    const run = await app.request('/api/admin/games/art', { method: 'POST', headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' }, body: JSON.stringify({ url: ours.url, force: true }) })
    expect((await run.json()).captured).toBe(1)
  })
})
