import { describe, expect, it } from 'bun:test'
import { Accounts } from '../src/accounts.ts'
import { Listings } from '../src/listings.ts'
import { listingPage } from '../src/listings-html.ts'
import { createApp } from '../src/server.ts'

const frames = (html: string) => html.match(/crawlproof\.com\/api\/ads\/frame[^"]*/g) ?? []

function world() {
  const listings = new Listings(':memory:', { txt: async () => [], page: async () => null, moshpitPage: async () => null } as any)
  listings.seed({ domain: 'acme-builders.com', name: 'Acme Builders', description: 'Custom homes in Los Gatos.', category: 'construction' } as any)
  const accounts = new Accounts(':memory:')
  const session = accounts.createSession(accounts.signIn({ sub: 'did:key:owner', name: 'Owner' }).id).token
  const app = createApp({ keys: {}, listings, accounts: { accounts, site: 'https://pit.world', coinpay: null, bridgeKey: null } } as any)
  const get = async (path: string, headers: Record<string, string> = {}) => (await app.request(path, { headers })).text()
  return { listings, session, get }
}

describe('the ad on business pages', () => {
  it('is one text line inside the content of an indexed listing', async () => {
    const html = await world().get('/b/acme-builders.com')
    expect(frames(html)).toHaveLength(1)
    expect(frames(html)[0]).toContain('format=text_link')
    const at = html.indexOf('class="ad-unit"')
    expect(at).toBeGreaterThan(html.indexOf('<h2>About Acme Builders</h2>'))
    expect(at).toBeLessThan(html.indexOf('id="faq-h"'))
  })

  it('is not shown to a signed-in visitor, on the home page or on the directory front page', async () => {
    const w = world()
    expect(frames(await w.get('/b/acme-builders.com', { cookie: `pw_session=${w.session}` }))).toHaveLength(0)
    for (const path of ['/', '/b']) expect(frames(await w.get(path))).toHaveLength(0)
  })

  it('is left off thin listings and paid placements', async () => {
    const l = (await world().listings.get('acme-builders.com', { fetchMeta: false }))!
    expect(frames(listingPage(l, { ad: true }))).toHaveLength(1)
    expect(frames(listingPage({ ...l, sponsoredUntil: Date.now() + 1e6 }, { ad: true }))).toHaveLength(0)
    expect(frames(listingPage({ ...l, seeded: false }, { ad: true }))).toHaveLength(0)
    expect(frames(listingPage(l))).toHaveLength(0)
  })
})
