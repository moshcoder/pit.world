import { describe, expect, it } from 'bun:test'
import { Accounts } from '../src/accounts.js'
import { FeaturedGames } from '../src/game-featured.js'
import { badgeSnippet, GameSubmissions, gameUrl, pickKind, prefillGame, validateSubmission } from '../src/game-submissions.js'
import { GameCommunity } from '../src/game-community.js'
import { createApp } from '../src/server.ts'

type Sent = { to: string; subject: string; text: string; html: string; replyTo?: string }
const owner = { sub: 'acct-maker', name: 'Maker' }
const page = (html: string, status = 200) => ({ page: async (url: string) => ({ url, status, text: html }) })
const withBadge = (slug: string) => page(`<html><body><h1>Cool Game</h1>${badgeSnippet(slug, 'Cool Game')}</body></html>`)
const setup = (fetcher = page('<html></html>'), now = { t: 1_800_000_000_000 }) => {
  const sent: Sent[] = []
  const approved: string[] = []
  const subs = new GameSubmissions(':memory:', async (m) => void sent.push(m), { notifyTo: 'review@example.com', mx: async () => true, now: () => now.t, fetcher, onApproved: (s) => void approved.push(s.slug) })
  return { subs, sent, now, approved }
}
const token = (mail: Sent) => mail.text.match(/confirm\?t=([A-Za-z0-9_-]+)/)![1]!
const game = { url: 'https://coolgame.example/play', name: 'Cool Game', about: 'Dodge the falling blocks for as long as you can.', kind: 'Arcade', email: 'maker@example.com' }

describe('game submissions', () => {
  it('requires an email, a public https address and a tier', () => {
    expect(validateSubmission({ ...game, email: '' }).errors.email).toContain('required')
    expect(validateSubmission({ ...game, email: 'nope' }).errors.email).toBeDefined()
    expect(validateSubmission({ ...game, tier: 'gold' }).errors.tier).toBeDefined()
    expect(validateSubmission(game).value).toMatchObject({ email: 'maker@example.com', tier: 'free' })
    expect(validateSubmission({ ...game, tier: 'featured' }).value?.tier).toBe('featured')
    for (const bad of ['http://x.example', 'https://localhost/', 'https://10.0.0.1/', 'https://x.example:8443/', 'ftp://x.example', '']) expect(gameUrl(bad)).toBeNull()
    expect(gameUrl('coolgame.example')?.toString()).toBe('https://coolgame.example/')
  })

  it('binds a game to its account, gives it a free slug, and waits for its badge before review', async () => {
    const { subs, sent, approved } = setup()
    const r = await subs.submit(game, owner, { slug: (s) => s === 'cool-game' })
    expect(r).toMatchObject({ ok: true, slug: 'cool-game-2' })
    const id = (r as { id: string }).id
    expect(sent[0]!.to).toBe('maker@example.com')
    expect(sent[0]!.text).toContain('/games/badge/cool-game-2.svg')
    expect(subs.mine('acct-maker')).toHaveLength(1)
    expect(subs.mine('someone-else')).toHaveLength(0)
    expect((await subs.confirm(token(sent[0]!)))?.status).toBe('waiting')
    expect(sent).toHaveLength(1)
    expect(await subs.verifyBadge(id, 'someone-else')).toMatchObject({ ok: false })
    expect((await subs.verifyBadge(id, 'acct-maker')).reason).toContain('No link to pit.world')
    expect(subs.get(id)?.status).toBe('waiting')
    expect(await subs.decide(id, 'approved')).toBeNull()
    expect(subs.approved()).toEqual([])
    approved.length = 0
    return { subs, id }
  })

  it('moves a free game to review once the badge links to its page, and lists it on approval', async () => {
    const { subs, sent, approved } = setup(withBadge('cool-game'))
    const r = (await subs.submit(game, owner)) as { id: string; slug: string }
    await subs.confirm(token(sent[0]!))
    expect((await subs.verifyBadge(r.id, 'acct-maker')).submission?.status).toBe('pending')
    expect(sent[1]!.to).toBe('review@example.com')
    expect(sent[1]!.text).toContain('badge verified')
    const row = await subs.decide(r.id, 'approved')
    expect(row?.status).toBe('approved')
    expect(approved).toEqual(['cool-game'])
    expect(sent[2]!.text).toContain('https://pit.world/games/cool-game')
    const listed = subs.approved()
    expect(listed).toEqual([{ url: 'https://coolgame.example/play', host: 'coolgame.example', name: 'Cool Game', about: game.about, kind: 'Arcade', id: 'cool-game' }])
    expect(JSON.stringify(listed)).not.toContain('maker@')
  })

  it('refuses a badge that links somewhere else on pit.world', async () => {
    const { subs, sent } = setup(page('<a href="https://pit.world/search?q=x">pit.world</a>'))
    const r = (await subs.submit(game, owner)) as { id: string }
    await subs.confirm(token(sent[0]!))
    expect((await subs.verifyBadge(r.id, 'acct-maker')).reason).toContain("not to the game's page")
  })

  it('unlists a free game whose badge is gone three days running, and relists it when it is back', async () => {
    let html = `<a href="https://pit.world/games/cool-game">x</a>`
    const { subs, sent } = setup({ page: async (url) => ({ url, status: 200, text: html }) })
    const r = (await subs.submit(game, owner)) as { id: string }
    await subs.confirm(token(sent[0]!))
    await subs.verifyBadge(r.id, 'acct-maker')
    await subs.decide(r.id, 'approved')
    html = '<p>no badge</p>'
    expect(await subs.recheckBadges()).toEqual({ checked: 1, missing: 1, unlisted: 0 })
    await subs.recheckBadges()
    expect(await subs.recheckBadges()).toEqual({ checked: 1, missing: 1, unlisted: 1 })
    expect(subs.get(r.id)?.status).toBe('unlisted')
    expect(subs.approved()).toEqual([])
    expect(sent.at(-1)!.subject).toContain('unlisted')
    html = `<a href="https://pit.world/games/cool-game">x</a>`
    expect((await subs.verifyBadge(r.id, 'acct-maker')).ok).toBe(true)
    expect(subs.get(r.id)?.status).toBe('approved')
  })

  it('refuses duplicates and floods, and forgets unconfirmed submissions after 48 hours', async () => {
    const { subs, sent, now } = setup()
    await subs.submit(game, owner)
    await subs.confirm(token(sent[0]!))
    expect(await subs.submit(game, { sub: 'other' })).toEqual({ ok: false, reason: 'duplicate' })
    expect(await subs.submit({ ...game, url: 'https://ours.example/' }, owner, { host: (h) => h === 'ours.example' })).toEqual({ ok: false, reason: 'duplicate' })
    await subs.submit({ ...game, url: 'https://a.example/' }, owner)
    await subs.submit({ ...game, url: 'https://b.example/' }, owner)
    expect(await subs.submit({ ...game, url: 'https://c.example/' }, owner)).toEqual({ ok: false, reason: 'too-many' })
    now.t += 49 * 3600 * 1000
    expect(subs.list('unconfirmed')).toHaveLength(0)
    expect(subs.list('waiting')).toHaveLength(1)
  })

  it('refuses an email domain that cannot receive mail', async () => {
    const subs = new GameSubmissions(':memory:', async () => {}, { mx: async () => false })
    expect(await subs.submit(game, owner)).toEqual({ ok: false, reason: 'undeliverable' })
  })
})

describe('featured games ($9 lifetime)', () => {
  const payAgent = () => {
    const invoices = new Map<string, any>()
    let n = 0
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        const inv = { id: `inv_${++n}`, url: `https://pay.agent.pit.world/i/inv_${n}`, amount_usd: body.amount_usd, description: body.description, status: 'open', to_email: body.to_email }
        invoices.set(inv.id, inv)
        return Response.json(inv)
      }
      const id = path.split('/').pop()!
      return invoices.has(id) ? Response.json(invoices.get(id)) : Response.json({ invoices: [...invoices.values()] })
    }) as unknown as typeof fetch
    return { invoices, cfg: { payAgentUrl: 'https://pay.agent.pit.world', key: 'k', fetch: fetchImpl } }
  }

  it('opens a $9 invoice for the owner only, and features the game for life when pay.agent reports it paid', async () => {
    const { subs, sent } = setup()
    const r = (await subs.submit({ ...game, tier: 'featured' }, owner)) as { id: string }
    const featuredFor: string[] = []
    const pa = payAgent()
    const featured = new FeaturedGames(subs, pa.cfg, { onFeatured: (s) => void featuredFor.push(s.slug) })
    await expect(featured.buy(r.id, 'acct-maker')).rejects.toThrow('Confirm your email')
    await subs.confirm(token(sent[0]!))
    await expect(featured.buy(r.id, 'someone-else')).rejects.toThrow('No such game')
    const url = await featured.buy(r.id, 'acct-maker')
    expect(url).toBe('https://pay.agent.pit.world/i/inv_1')
    expect(await featured.buy(r.id, 'acct-maker')).toBe(url)
    expect([...pa.invoices.values()][0]).toMatchObject({ amount_usd: 9, to_email: 'maker@example.com' })
    await featured.tick()
    expect(subs.get(r.id)?.featured).toBe(0)
    pa.invoices.get('inv_1').status = 'paid'
    await featured.tick()
    await featured.tick()
    expect(subs.get(r.id)).toMatchObject({ featured: 1, status: 'pending' })
    expect(featuredFor).toEqual(['cool-game'])
    expect(sent.at(-1)!.text).toContain('featured, $9 paid')
    await subs.decide(r.id, 'approved')
    expect(subs.approved()[0]).toMatchObject({ featured: true })
    await expect(featured.buy(r.id, 'acct-maker')).rejects.toThrow('already featured')
  })

  it('never features on an invoice whose amount or description does not match', async () => {
    const { subs, sent } = setup()
    const r = (await subs.submit(game, owner)) as { id: string }
    await subs.confirm(token(sent[0]!))
    const pa = payAgent()
    const featured = new FeaturedGames(subs, pa.cfg)
    await featured.buy(r.id, 'acct-maker')
    Object.assign(pa.invoices.get('inv_1'), { status: 'paid', amount_usd: 1 })
    await featured.tick()
    expect(subs.get(r.id)?.featured).toBe(0)
  })
})

describe('prefill from the page', () => {
  const html = `<html><head><title>Star Dodge | Free browser game</title><meta name="description" content="A fast puzzle and arcade game."><meta property="og:site_name" content="Star Dodge"></head><body><h1>Star Dodge</h1><p>Dodge stars.</p></body></html>`
  const fetcher = { page: async (url: string) => ({ url, status: 200, text: html }) }

  it('uses the AI answer, and the page itself when the AI is off, fails or is slow', async () => {
    const ai = { generateObject: async () => ({ object: { name: 'Star Dodge', about: 'Steer a ship through a field of falling stars.', kind: 'arcade' }, provider: 'c0mpute', model: 'qwen3:4b' }) }
    expect(await prefillGame('stardodge.example', { fetcher, ai })).toEqual({ url: 'https://stardodge.example/', name: 'Star Dodge', about: 'Steer a ship through a field of falling stars.', kind: 'Arcade', via: 'ai', provider: 'c0mpute', model: 'qwen3:4b' })
    const fromPage = { url: 'https://stardodge.example/', name: 'Star Dodge', about: 'A fast puzzle and arcade game.', kind: 'Arcade', via: 'page' as const }
    expect(await prefillGame('stardodge.example', { fetcher })).toEqual(fromPage)
    expect(await prefillGame('stardodge.example', { fetcher, ai: { generateObject: async () => { throw new Error('down') } } })).toEqual(fromPage)
    expect(await prefillGame('stardodge.example', { fetcher, ai: { generateObject: () => new Promise(() => {}) }, aiTimeoutMs: 20 })).toEqual(fromPage)
  })

  it('refuses an address it cannot use, and a page that errors', async () => {
    await expect(prefillGame('http://x.example', { fetcher })).rejects.toThrow('https')
    await expect(prefillGame('x.example', { fetcher: { page: async (url) => ({ url, status: 404, text: '' }) } })).rejects.toThrow('404')
    expect(pickKind('word game')).toBe('Word game')
    expect(pickKind('something else')).toBe('Other')
  })
})

describe('submit routes', () => {
  const signedIn = () => {
    const accounts = new Accounts(':memory:')
    const me = accounts.signIn({ sub: 'did:key:maker', name: 'Maker' })
    const session = accounts.createSession(me.id).token
    const token = accounts.createToken(me.id, 'pit CLI')
    return { accounts, me, cookie: { cookie: `pw_session=${session}`, 'sec-fetch-site': 'same-origin' }, bearer: { authorization: `Bearer ${token}` } }
  }
  const form = (fields: Record<string, string>, headers: Record<string, string> = {}) => {
    const body = new FormData()
    for (const [k, v] of Object.entries(fields)) body.set(k, v)
    return { method: 'POST', body, headers }
  }

  it('asks for sign-in, then takes a game through the form, its confirmation, its badge and approval onto /games', async () => {
    const { subs, sent } = setup(withBadge('cool-game'))
    const { accounts, me, cookie } = signedIn()
    const community = new GameCommunity(':memory:')
    const app = createApp({ keys: {}, network: { has: () => false }, gameSubmissions: subs, gameCommunity: community, adminToken: 'admin-token', accounts: { accounts, site: 'https://pit.world', coinpay: null, bridgeKey: null }, gamePrefill: async (url) => ({ url, name: 'Prefilled', about: 'Filled in from the page.', kind: 'Puzzle', via: 'ai' }) })
    const anon = await (await app.request('/games/submit')).text()
    expect(anon).toContain('/signin?next=%2Fgames%2Fsubmit')
    expect(anon).not.toContain('id="gs-email"')
    expect((await app.request('/games/submit', form({ ...game, intent: 'submit' }, { 'sec-fetch-site': 'same-origin' }))).headers.get('location')).toContain('/signin')
    expect((await app.request('/games/submit', form({ ...game, intent: 'submit' }, { cookie: cookie.cookie, 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
    const page = await (await app.request('/games/submit', { headers: cookie })).text()
    expect(page).toContain('name="email"')
    expect(page).toContain('value="featured"')
    const prefilled = await (await app.request('/games/submit', form({ intent: 'prefill', url: 'https://coolgame.example/play' }, cookie))).text()
    expect(prefilled).toContain('value="Prefilled"')
    const noEmail = await app.request('/games/submit', form({ ...game, email: '', intent: 'submit' }, cookie))
    expect(noEmail.status).toBe(400)
    expect(await noEmail.text()).toContain('An email address is required')
    expect(await (await app.request('/games/submit', form({ ...game, intent: 'submit' }, cookie))).text()).toContain('Check your email')
    expect((await app.request(`/games/submit/confirm?t=${token(sent[0]!)}`)).status).toBe(200)
    const mine = await (await app.request('/games/mine', { headers: cookie })).text()
    expect(mine).toContain('Cool Game')
    expect(mine).toContain('/games/badge/cool-game.svg')
    const badge = await app.request('/games/badge/cool-game.svg')
    expect(badge.headers.get('content-type')).toContain('image/svg+xml')
    expect(await badge.text()).not.toContain('<script')
    const id = subs.mine(me.id)[0]!.id
    expect((await app.request(`/games/mine/${id}/badge`, { method: 'POST', headers: cookie })).headers.get('location')).toBe('/games/mine?n=badge-ok')
    const decided = await app.request(`/api/admin/game-submissions/${id}`, { method: 'POST', headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'approved' }) })
    expect(decided.status).toBe(200)
    expect(community.karmaOf(me.id)).toBe(0) // the app wires onApproved in production; here the module test covers it
    const games = await (await app.request('/games')).text()
    expect(games).toContain('href="/games/cool-game"')
    expect(games).not.toContain('maker@example.com')
    expect((await app.request('/games/cool-game')).status).toBe(200)
  })

  it('accepts a submission over the API with a pit login token, email required', async () => {
    const { subs } = setup()
    const { accounts, bearer } = signedIn()
    const app = createApp({ keys: {}, network: { has: () => false }, gameSubmissions: subs, accounts: { accounts, site: 'https://pit.world', coinpay: null, bridgeKey: null } })
    const post = (body: object, headers: Record<string, string> = bearer) => app.request('/api/games/submit', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
    expect((await post(game, {})).status).toBe(401)
    const missing = await post({ ...game, email: undefined })
    expect(missing.status).toBe(400)
    expect((await missing.json()).errors.email).toBeDefined()
    const ok = await post({ ...game, tier: 'featured' })
    expect(ok.status).toBe(202)
    expect(await ok.json()).toMatchObject({ slug: 'cool-game', page: 'https://pit.world/games/cool-game' })
  })
})
