import { describe, expect, it } from 'bun:test'
import { GameSubmissions, gameUrl, pickKind, prefillGame, validateSubmission } from '../src/game-submissions.js'
import { createApp } from '../src/server.ts'

type Sent = { to: string; subject: string; text: string; html: string; replyTo?: string }
const setup = (now = { t: 1_800_000_000_000 }) => {
  const sent: Sent[] = []
  const subs = new GameSubmissions(':memory:', async (m) => void sent.push(m), { notifyTo: 'review@example.com', mx: async () => true, now: () => now.t })
  return { subs, sent, now }
}
const token = (mail: Sent) => mail.text.match(/confirm\?t=([A-Za-z0-9_-]+)/)![1]!
const game = { url: 'https://coolgame.example/play', name: 'Cool Game', about: 'Dodge the falling blocks for as long as you can.', kind: 'Arcade', email: 'maker@example.com' }

describe('game submissions', () => {
  it('requires an email and a public https address', () => {
    expect(validateSubmission({ ...game, email: '' }).errors.email).toContain('required')
    expect(validateSubmission({ ...game, email: 'nope' }).errors.email).toBeDefined()
    expect(validateSubmission(game).value?.email).toBe('maker@example.com')
    for (const bad of ['http://x.example', 'https://localhost/', 'https://10.0.0.1/', 'https://x.example:8443/', 'ftp://x.example', '']) expect(gameUrl(bad)).toBeNull()
    expect(gameUrl('coolgame.example')?.toString()).toBe('https://coolgame.example/')
  })

  it('lists a game only after the email is confirmed and a person approves it', async () => {
    const { subs, sent } = setup()
    const r = await subs.submit(game)
    expect(r.ok).toBe(true)
    expect(sent[0]!.to).toBe('maker@example.com')
    expect(subs.list('unconfirmed')).toHaveLength(1)
    expect(subs.approved()).toEqual([])
    const row = await subs.confirm(token(sent[0]!))
    expect(row?.status).toBe('pending')
    expect(sent[1]!.to).toBe('review@example.com')
    expect(sent[1]!.replyTo).toBe('maker@example.com')
    expect(await subs.confirm(token(sent[0]!))).toBeNull()
    expect(subs.approved()).toEqual([])
    await subs.decide(row!.id, 'approved')
    expect(sent[2]!.to).toBe('maker@example.com')
    const listed = subs.approved()
    expect(listed).toEqual([{ url: 'https://coolgame.example/play', host: 'coolgame.example', name: 'Cool Game', about: game.about, kind: 'Arcade' }])
    expect(JSON.stringify(listed)).not.toContain('maker@')
    expect(await subs.decide(row!.id, 'maybe')).toBeNull()
  })

  it('refuses duplicates and floods, and forgets unconfirmed submissions after 48 hours', async () => {
    const { subs, sent, now } = setup()
    await subs.submit(game)
    await subs.confirm(token(sent[0]!))
    expect(await subs.submit({ ...game, email: 'other@example.com' })).toEqual({ ok: false, reason: 'duplicate' })
    expect(await subs.submit({ ...game, url: 'https://ours.example/' }, (h) => h === 'ours.example')).toEqual({ ok: false, reason: 'duplicate' })
    await subs.submit({ ...game, url: 'https://a.example/' })
    await subs.submit({ ...game, url: 'https://b.example/' })
    expect(await subs.submit({ ...game, url: 'https://c.example/' })).toEqual({ ok: false, reason: 'too-many' })
    now.t += 49 * 3600 * 1000
    expect(subs.list('unconfirmed')).toHaveLength(0)
    expect(subs.list('pending')).toHaveLength(1)
  })

  it('refuses an email domain that cannot receive mail', async () => {
    const subs = new GameSubmissions(':memory:', async () => {}, { mx: async () => false })
    expect(await subs.submit(game)).toEqual({ ok: false, reason: 'undeliverable' })
  })
})

describe('prefill from the page', () => {
  const html = `<html><head><title>Star Dodge | Free browser game</title><meta name="description" content="A fast puzzle and arcade game."><meta property="og:site_name" content="Star Dodge"></head><body><h1>Star Dodge</h1><p>Dodge stars.</p></body></html>`
  const fetcher = { page: async (url: string) => ({ url, status: 200, text: html }) }

  it('uses the AI answer, and the page itself when the AI is off, fails or is slow', async () => {
    const ai = { generateObject: async () => ({ object: { name: 'Star Dodge', about: 'Steer a ship through a field of falling stars.', kind: 'arcade' }, provider: 'c0mpute', model: 'qwen3:4b' }) }
    expect(await prefillGame('stardodge.example', { fetcher, ai })).toEqual({ url: 'https://stardodge.example/', name: 'Star Dodge', about: 'Steer a ship through a field of falling stars.', kind: 'Arcade', via: 'ai', provider: 'c0mpute', model: 'qwen3:4b' })
    const page = { url: 'https://stardodge.example/', name: 'Star Dodge', about: 'A fast puzzle and arcade game.', kind: 'Arcade', via: 'page' as const }
    expect(await prefillGame('stardodge.example', { fetcher })).toEqual(page)
    expect(await prefillGame('stardodge.example', { fetcher, ai: { generateObject: async () => { throw new Error('down') } } })).toEqual(page)
    expect(await prefillGame('stardodge.example', { fetcher, ai: { generateObject: () => new Promise(() => {}) }, aiTimeoutMs: 20 })).toEqual(page)
  })

  it('refuses an address it cannot use, and a page that errors', async () => {
    await expect(prefillGame('http://x.example', { fetcher })).rejects.toThrow('https')
    await expect(prefillGame('x.example', { fetcher: { page: async (url) => ({ url, status: 404, text: '' }) } })).rejects.toThrow('404')
    expect(pickKind('word game')).toBe('Word game')
    expect(pickKind('something else')).toBe('Other')
  })
})

describe('submit routes', () => {
  const form = (fields: Record<string, string>) => {
    const body = new FormData()
    for (const [k, v] of Object.entries(fields)) body.set(k, v)
    return { method: 'POST', body }
  }

  it('takes a game through the form, its confirmation link and approval onto /games', async () => {
    const { subs, sent } = setup()
    const app = createApp({ keys: {}, network: { has: () => false }, gameSubmissions: subs, adminToken: 'admin-token', gamePrefill: async (url) => ({ url, name: 'Prefilled', about: 'Filled in from the page.', kind: 'Puzzle', via: 'ai' }) })
    const page = await (await app.request('/games/submit')).text()
    expect(page).toContain('name="email"')
    expect(page).toContain('value="prefill"')
    const prefilled = await (await app.request('/games/submit', form({ intent: 'prefill', url: 'https://coolgame.example/play' }))).text()
    expect(prefilled).toContain('value="Prefilled"')
    expect(prefilled).toContain('<option selected>Puzzle</option>')
    const api = await app.request('/api/games/prefill?url=https://coolgame.example/play')
    expect((await api.json()).name).toBe('Prefilled')
    const noEmail = await app.request('/games/submit', form({ ...game, email: '', intent: 'submit' }))
    expect(noEmail.status).toBe(400)
    expect(await noEmail.text()).toContain('An email address is required')
    const ok = await app.request('/games/submit', form({ ...game, intent: 'submit' }))
    expect(await ok.text()).toContain('Check your email')
    const confirmed = await app.request(`/games/submit/confirm?t=${token(sent[0]!)}`)
    expect(confirmed.status).toBe(200)
    expect((await app.request('/games/submit/confirm?t=nope-nope-nope-nope-nope')).status).toBe(404)
    expect((await app.request('/api/admin/game-submissions')).status).toBe(401)
    const queue = await (await app.request('/api/admin/game-submissions?status=pending', { headers: { authorization: 'Bearer admin-token' } })).json()
    expect(queue.submissions).toHaveLength(1)
    const decided = await app.request(`/api/admin/game-submissions/${queue.submissions[0].id}`, { method: 'POST', headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'approved' }) })
    expect(decided.status).toBe(200)
    const games = await (await app.request('/games')).text()
    expect(games).toContain('href="https://coolgame.example/play"')
    expect(games).toContain('href="/games/submit"')
    expect(games).not.toContain('maker@example.com')
  })

  it('accepts a submission over the API, and requires the email there too', async () => {
    const { subs } = setup()
    const app = createApp({ keys: {}, network: { has: () => false }, gameSubmissions: subs })
    const post = (body: object) => app.request('/api/games/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const missing = await post({ ...game, email: undefined })
    expect(missing.status).toBe(400)
    expect((await missing.json()).errors.email).toBeDefined()
    expect((await post(game)).status).toBe(202)
  })
})
