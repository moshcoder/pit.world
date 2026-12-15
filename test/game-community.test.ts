import { describe, expect, it } from 'bun:test'
import { Accounts } from '../src/accounts.js'
import { DOWNVOTE_KARMA, GameCommunity, KARMA, levelFor } from '../src/game-community.js'
import { createApp } from '../src/server.ts'

const ann = { sub: 'acct-ann', name: 'Ann' }
const bob = { sub: 'acct-bob', name: 'Bob' }
const cat = { sub: 'acct-cat', name: 'Cat' }
const review = 'Great little puzzle, the daily seed keeps me coming back every morning.'

describe('karma', () => {
  it('pays once per game for rating and upvoting, however often it is undone and redone', async () => {
    const g = new GameCommunity(':memory:')
    expect((await g.rate('bit-flip', ann, 5)).ok).toBe(true)
    await g.rate('bit-flip', ann, 3)
    await g.upvote('bit-flip', ann, true)
    await g.upvote('bit-flip', ann, false)
    await g.upvote('bit-flip', ann, true)
    expect(g.karmaOf(ann.sub)).toBe(KARMA.rate + KARMA.upvote)
    expect(g.stats('bit-flip')).toMatchObject({ rating: 3, ratings: 1, upvotes: 1 })
    expect(g.mine('bit-flip', ann.sub)).toEqual({ stars: 3, upvoted: true })
    expect(await g.rate('bit-flip', ann, 6)).toMatchObject({ ok: false })
    expect(await g.rate('bit-flip', ann, 'x')).toMatchObject({ ok: false })
  })

  it('counts a first review, then comments, and caps karma from your own posts at 30 a day', async () => {
    let t = 1_800_000_000_000
    const g = new GameCommunity(':memory:', { now: () => t })
    const first = await g.comment('bit-flip', ann, { body: review })
    expect(first).toMatchObject({ ok: true, awarded: KARMA.review })
    const second = await g.comment('bit-flip', ann, { body: review })
    expect(second).toMatchObject({ ok: true, awarded: KARMA.reply })
    for (let i = 0; i < 18; i++) await g.comment(`game-${i}`, ann, { body: review })
    expect(g.karmaOf(ann.sub)).toBe(30)
    const capped = await g.comment('hex-hunch', ann, { body: 'one more' })
    expect(capped).toMatchObject({ ok: false, status: 429 })
    t += 86_400_000
    expect(await g.comment('hex-hunch', ann, { body: review })).toMatchObject({ ok: true, awarded: KARMA.review })
    expect(await g.comment('hex-hunch', ann, { body: ' ' })).toMatchObject({ ok: false })
  })

  it("moves a comment author's karma with votes, both ways, and keeps votes to others' comments", async () => {
    const g = new GameCommunity(':memory:')
    const c = (await g.comment('bit-flip', ann, { body: review })) as { comment: { id: string } }
    const id = c.comment.id
    const start = g.karmaOf(ann.sub)
    expect(await g.voteComment(id, ann, 1)).toMatchObject({ ok: false, status: 403 })
    expect(await g.voteComment(id, bob, 1)).toMatchObject({ ok: true, score: 1 })
    expect(g.karmaOf(ann.sub)).toBe(start + KARMA.commentUpvoted)
    await g.voteComment(id, bob, 0)
    expect(g.karmaOf(ann.sub)).toBe(start)
    expect(await g.voteComment(id, cat, -1)).toMatchObject({ ok: false, status: 403 })
    await g.award(cat, DOWNVOTE_KARMA, 'test', 'grant', { once: true })
    expect(await g.voteComment(id, cat, -1)).toMatchObject({ ok: true, score: -1 })
    expect(g.karmaOf(ann.sub)).toBe(start + KARMA.commentDownvoted)
    expect(await g.voteComment(id, bob, 7)).toMatchObject({ ok: false })
  })

  it('threads replies, sorts the best first, folds the worst and keeps replies under a removed comment', async () => {
    const g = new GameCommunity(':memory:')
    const a = ((await g.comment('bit-flip', ann, { body: review })) as { comment: { id: string } }).comment.id
    const b = ((await g.comment('bit-flip', bob, { body: 'Second thoughts on the scoring system here.' })) as { comment: { id: string } }).comment.id
    const reply = ((await g.comment('bit-flip', cat, { body: 'Agreed!', parentId: a })) as { comment: { id: string } }).comment.id
    await g.voteComment(b, cat, 1)
    const thread = g.thread('bit-flip', cat.sub)
    expect(thread.map((c) => c.id)).toEqual([b, a])
    expect(thread[0]!.mine).toBe(1)
    expect(thread[1]!.replies.map((r) => r.id)).toEqual([reply])
    expect(thread[1]!.replies[0]!.depth).toBe(1)
    for (const voter of ['v1', 'v2', 'v3', 'v4']) {
      await g.award({ sub: voter }, DOWNVOTE_KARMA, 'test', 'grant', { once: true })
      await g.voteComment(b, { sub: voter }, -1)
    }
    expect(g.thread('bit-flip').find((c) => c.id === b)!.folded).toBe(true)
    expect(g.removeComment(a, bob)).toMatchObject({ ok: false, status: 403 })
    expect(g.removeComment(a, ann)).toEqual({ ok: true })
    const after = g.thread('bit-flip').find((c) => c.id === a)!
    expect(after).toMatchObject({ removed: true, body: '' })
    expect(after.replies).toHaveLength(1)
    expect(await g.comment('bit-flip', ann, { body: 'reply', parentId: 'nope' })).toMatchObject({ ok: false })
    expect(g.stats('bit-flip').comments).toBe(2)
  })

  it('ranks karma on the leaderboard and hands out badges and levels', async () => {
    const g = new GameCommunity(':memory:')
    const r = await g.rate('bit-flip', ann, 5)
    expect(r.ok && r.badges.map((b) => b.id)).toContain('first-rating')
    await g.comment('bit-flip', ann, { body: review })
    await g.rate('hex-hunch', bob, 4)
    const top = await g.lb.top({ board: 'karma', period: 'week' })
    expect(top.rows.map((x) => x.name)).toEqual(['Ann', 'Bob'])
    const p = await g.player(ann.sub)
    expect(p?.karma).toBe(KARMA.rate + KARMA.review)
    expect(p?.profile?.badges.map((b) => b.id)).toEqual(expect.arrayContaining(['first-rating', 'first-review']))
    expect(g.karmaHistory(ann.sub).map((h) => h.reason)).toEqual(['review', 'rate'])
    expect(levelFor(0).name).toBe('Newcomer')
    expect(levelFor(55)).toMatchObject({ name: 'Regular', next: { name: 'Veteran', min: 150 } })
    expect(levelFor(5000).next).toBeNull()
    expect(await g.player('nobody')).toBeNull()
    expect([...g.trending(0)].sort()).toEqual([['bit-flip', 3], ['hex-hunch', 2]])
  })
})

describe('community routes', () => {
  const setup = () => {
    const accounts = new Accounts(':memory:')
    const me = accounts.signIn({ sub: 'did:key:ann', name: 'Ann' })
    const session = accounts.createSession(me.id).token
    const token = accounts.createToken(me.id, 'pit CLI')
    const community = new GameCommunity(':memory:')
    const app = createApp({ keys: {}, network: { has: () => false }, gameCommunity: community, accounts: { accounts, site: 'https://pit.world', coinpay: null, bridgeKey: null } })
    const cookie = { cookie: `pw_session=${session}`, 'sec-fetch-site': 'same-origin' }
    const bearer = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
    const form = (path: string, fields: Record<string, string>, headers: Record<string, string> = cookie) => {
      const body = new FormData()
      for (const [k, v] of Object.entries(fields)) body.set(k, v)
      return app.request(path, { method: 'POST', body, headers })
    }
    return { app, me, community, cookie, bearer, form }
  }

  it('shows every game a page with ratings and reviews, and asks a visitor to sign in to take part', async () => {
    const { app } = setup()
    for (const path of ['/games/bit-flip', '/games/daily', '/games/aiornot', '/games/nightcell7']) {
      const res = await app.request(path)
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('id="community"')
      expect(html).toContain('/signin?next=')
      expect(html).not.toContain('style="')
    }
    expect(await (await app.request('/games/aiornot')).text()).toContain('href="https://aiornot.pwa.pit.world/"')
    expect((await app.request('/games/no-such-game')).status).toBe(301)
  })

  it('rates, upvotes and reviews from the page, with karma and badges shown after the redirect', async () => {
    const { app, me, community, cookie, form } = setup()
    const rated = await form('/games/bit-flip/rate', { stars: '5' })
    expect(rated.status).toBe(303)
    const back = rated.headers.get('location')!
    expect(back).toStartWith('/games/bit-flip?n=rated&k=1&b=first-rating')
    const page = await (await app.request(back, { headers: cookie })).text()
    expect(page).toContain('Rating saved. +1 karma.')
    expect(page).toContain('First rating')
    expect(page).toContain('Change rating')
    await form('/games/bit-flip/upvote', { on: '1' })
    const posted = await form('/games/bit-flip/comments', { body: review })
    expect(posted.headers.get('location')).toMatch(/^\/games\/bit-flip\?n=commented&k=3.*#c-/)
    expect(community.karmaOf(me.id)).toBe(KARMA.rate + KARMA.upvote + KARMA.review)
    const html = await (await app.request('/games/bit-flip', { headers: cookie })).text()
    expect(html).toContain(review.slice(0, 30))
    expect(html).toContain('▲ Upvoted')
    expect((await form('/games/bit-flip/rate', { stars: '5' }, { cookie: cookie.cookie, 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await form('/games/bit-flip/rate', { stars: '5' }, {})).headers.get('location')).toContain('/signin?next=')
    const bad = await form('/games/bit-flip/rate', { stars: '9' })
    expect(bad.status).toBe(400)
    expect(await bad.text()).toContain('Pick 1 to 5 stars.')
    const hub = await (await app.request('/games')).text()
    expect(hub).toContain('Top players this week')
    expect(hub).toContain('Trending this week')
    expect(hub).toContain('★ 5.0')
  })

  it('does it all from the CLI with a pit login token, and serves the leaderboard, players and karma pages', async () => {
    const { app, me, bearer } = setup()
    const post = (path: string, body: object, headers: Record<string, string> = bearer) => app.request(path, { method: 'POST', headers, body: JSON.stringify(body) })
    expect((await post('/api/games/bit-flip/rate', { stars: 4 }, { 'content-type': 'application/json' })).status).toBe(401)
    expect(await (await post('/api/games/bit-flip/rate', { stars: 4 })).json()).toMatchObject({ ok: true, awarded: 1 })
    const c = await (await post('/api/games/bit-flip/comments', { body: review })).json()
    expect(c.url).toStartWith('https://pit.world/games/bit-flip#c-')
    const detail = await (await app.request('/api/games/bit-flip', { headers: bearer })).json()
    expect(detail.game).toMatchObject({ slug: 'bit-flip', rating: 4, ratings: 1, page: 'https://pit.world/games/bit-flip' })
    expect(detail.comments[0].author).toMatchObject({ id: me.id, name: 'Ann' })
    expect(JSON.stringify(detail)).not.toContain('did:key:ann')
    const list = await (await app.request('/api/games')).json()
    expect(list.games.find((g: any) => g.slug === 'bit-flip')).toMatchObject({ rating: 4, comments: 1 })
    const mine = await (await app.request('/api/games/me', { headers: bearer })).json()
    expect(mine).toMatchObject({ id: me.id, karma: KARMA.rate + KARMA.review, level: { name: 'Newcomer' } })
    const board = await (await app.request('/api/games/karma/leaderboard')).json()
    expect(board.rows[0]).toMatchObject({ rank: 1, name: 'Ann', value: 4 })
    expect((await app.request('/games/leaderboard?board=reviews&period=all')).status).toBe(200)
    expect(await (await app.request(`/games/players/${me.id}`)).text()).toContain('First review')
    expect((await app.request('/games/players/nobody')).status).toBe(404)
    expect(await (await app.request('/games/karma')).text()).toContain('Hall of Fame')
  })
})
