import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import {searchPage, homePage, hubPage, metrosPage, AD_SLOT} from '../src/homes-pages.ts'
import {fromNiche} from '../src/homes.ts'
import {build} from '../src/app.ts'

const origin = 'https://property.test', footer = '<footer>ring</footer>'
const h = fromNiche({id: 7, kind: 'property-listing', source: 's', updated_at: new Date().toISOString(), data: {isRental: true, price: 3200, bedrooms: 1, city: 'San Francisco', state: 'CA', postalCode: '94110', address: '7 Valencia St'}})!
const results = (homes = [h]) => ({query: {status: 'for-rent', sort: 'newest', q: 'San Francisco, CA'}, where: {}, count: homes.length, homes, center: null})
const units = (html: string) => html.match(/class="ad-line"/g)?.length ?? 0
const extras = {rate: null, rent: null, sold: [], similar: []}

test('city, state and home pages carry one text_link line, inside the content', () => {
  const state = hubPage({offer: 'for-rent', state: 'CA', states: [['CA', 1]], cities: [{city: 'San Francisco', state: 'CA', count: 1}], total: 1}, footer, origin)
  for (const html of [searchPage(results(), footer, origin, {ad: true}), homePage(h, extras, footer, origin), state]) {
    assert.equal(units(html), 1)
    assert.ok(html.includes(`data-ad="https://crawlproof.com/api/ads/frame?slot=${AD_SLOT}&amp;format=text_link"`))
    assert.ok(html.indexOf('class="ad-line"') < html.indexOf('</main>') && html.includes('src="/homes.js"'))
  }
})

test('searches, hubs, empty cities, withdrawn homes and the app page carry none', async () => {
  const hub = hubPage({offer: 'for-rent', states: [['CA', 1]], cities: [], total: 1}, footer, origin)
  for (const html of [searchPage(results(), footer, origin), searchPage(results([]), footer, origin, {ad: true}), homePage({...h, status: 'off-market'}, extras, footer, origin), hub, metrosPage(footer, origin)]) assert.equal(units(html), 0)
  const r = await build({} as any, {origin}).fetch(new Request(origin + '/'))
  assert.equal(r.status, 200); assert.equal(units(await r.text()), 0)
  assert.match(r.headers.get('content-security-policy')!, /frame-src https:\/\/crawlproof\.com;/)
})

test('homes.js fills the line for visitors only, never for a workspace key or the desktop app', async () => {
  const js = await readFile(new URL('../web/homes.js', import.meta.url), 'utf8')
  const frames = (key: string | null, desktop?: object) => {
    const added: any[] = [], ad = {dataset: {ad: 'https://crawlproof.com/x'}, append: (f: any) => added.push(f)}
    runInNewContext(js, {window: {propmanDesktop: desktop}, localStorage: {getItem: (k: string) => k === 'propman-key' ? key : null}, HTMLImageElement: class {},
      document: {addEventListener() {}, querySelectorAll: () => [], querySelector: (s: string) => s.startsWith('.ad-line') ? ad : null, createElement: () => ({setAttribute() {}})}})
    return added.map(f => f.src)
  }
  assert.deepEqual(frames(null), ['https://crawlproof.com/x'])
  assert.deepEqual(frames('pm_x'), []); assert.deepEqual(frames(null, {}), [])
})
