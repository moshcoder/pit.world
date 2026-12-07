import {test} from 'node:test'
import assert from 'node:assert/strict'
import {SeoIndex, faq, homePath, cityPath, sitemapIndex, urlset, indexNowKey} from '../src/seo.ts'
import {search, fromNiche} from '../src/homes.ts'
import {spend} from '../src/market.ts'

const idx = new SeoIndex()
const e = (id: number, price: number, beds: number, sqft: number, zip: string, city = 'San Jose') => ({id: 'n' + id, path: `/homes/n${id}/x`, offer: 'for-rent' as const, city, state: 'CA', zip, price, beds, sqft, updated: '2026-12-0' + (id % 9 + 1)})
idx.entries = [e(1, 2000, 1, 650, '95126'), e(2, 2400, 1, 700, '95126'), e(3, 3000, 2, 900, '95112'), e(4, 3400, 2, 950, '95126'), e(5, 5000, 4, 2000, '95120'), e(6, 2500, 1, 600, '94040', 'Mountain View')]
idx.builtAt = Date.now()

test('city stats come only from the listings in that city', () => {
  const s = idx.stats('for-rent', 'ca', 'san-jose')!
  assert.deepEqual([s.city, s.state, s.count, s.median], ['San Jose', 'CA', 5, 3000])
  assert.deepEqual(s.byBeds['1'], {count: 2, median: 2200})
  assert.deepEqual(s.zips[0], ['95126', 3])
  assert.equal(idx.stats('for-rent', 'CA', 'nowhere'), null)
  assert.equal(idx.stats('for-sale', 'CA', 'san-jose'), null)
  assert.deepEqual(idx.cities('for-rent', 'CA').map(c => [c.city, c.count]), [['San Jose', 5], ['Mountain View', 1]])
  assert.deepEqual(idx.states('for-rent'), [['CA', 6]])
})

test('the FAQ answers with the page figures, nothing invented', () => {
  const qa = faq(idx.stats('for-rent', 'CA', 'san-jose')!, {fairRent: {year: 2026, area: 'San Jose-Sunnyvale-Santa Clara, CA HUD Metro FMR Area', rents: {oneBedroom: 2982, twoBedroom: 3483, threeBedroom: 4602}}})
  assert.match(qa[0].q, /How many rentals are there in San Jose, CA\?/); assert.match(qa[0].a, /^5 rentals are listed/)
  assert.match(qa[1].a, /\$3,000 a month/)
  assert.ok(qa.some(f => /HUD Fair Market Rent/.test(f.q) && /\$2,982 for one bedroom/.test(f.a)))
  assert.ok(qa.some(f => /ZIP codes/.test(f.q) && f.a.startsWith('95126 (3)')))
  const sale = faq({offer: 'for-sale', city: 'Felton', state: 'CA', count: 3, median: 1000000, byBeds: {}, zips: [], types: []}, {mortgage: 6})
  assert.ok(sale.some(f => /monthly payment/.test(f.q) && /\$4,796 a month/.test(f.a)), 'P&I on $800k at 6% over 30 years')
})

test('URLs: a readable address for each home, one city path, sitemaps, IndexNow key', () => {
  assert.equal(homePath({id: 'n945106382', address: '6668 Danridge Dr', city: 'San Jose', region: 'CA', zip: '95129', precise: true}), '/homes/n945106382/6668-danridge-dr-san-jose-ca-95129')
  assert.equal(homePath({id: 'p1', address: undefined, city: 'Felton', region: 'CA', zip: '95018', type: 'house', precise: false}), '/homes/p1/house-felton-ca-95018')
  assert.equal(cityPath('for-rent', 'CA', 'San Jose'), '/rentals/ca/san-jose')
  assert.equal(cityPath('for-sale', 'ny', "Coeur d'Alene"), '/homes-for-sale/ny/coeur-d-alene')
  assert.match(sitemapIndex('https://x.test', idx), /<loc>https:\/\/x.test\/sitemaps\/homes-1.xml<\/loc>/)
  assert.equal(urlset('https://x.test', [{path: '/a?b=1&c=2', lastmod: '2026-12-07T01:00:00Z'}]).includes('<loc>https://x.test/a?b=1&amp;c=2</loc><lastmod>2026-12-07</lastmod>'), true)
  assert.match(indexNowKey('https://x.test'), /^[0-9a-f]{32}$/)
})

test('searches are served from the index: no nichedb call per page view', async () => {
  const sf = (id: number, price: number, beds: number) => fromNiche({id, kind: 'property-listing', source: 's', updated_at: new Date().toISOString(), data: {isRental: true, price, bedrooms: beds, city: 'San Francisco', state: 'CA', postalCode: '94110', latitude: 37.75, longitude: -122.41, address: `${id} Valencia St`}})!
  const ix = new SeoIndex()
  ix.byOffer = {'for-rent': [sf(1, 3200, 1), sf(2, 4100, 2), sf(3, 5200, 3)], 'for-sale': []}
  ix.complete = true
  ix.builtAt = Date.now()
  const real = globalThis.fetch
  globalThis.fetch = (() => { throw Error('no network expected') }) as any
  try {
    const r = await search({status: 'for-rent', q: 'San Francisco, CA', beds: 2}, async () => [], s => ix.list(s))
    assert.deepEqual(r.homes.map(h => h.id).sort(), ['n2', 'n3'])
    const m = await search({status: 'for-rent', metro: 'san-francisco'}, async () => [], s => ix.list(s))
    assert.equal(m.count, 3)
    const street = await search({status: 'for-rent', q: '2 Valencia St, San Francisco, CA'}, async () => [], s => ix.list(s))
    assert.deepEqual(street.homes.map(h => h.id), ['n2'])
  } finally { globalThis.fetch = real }
})

test('an interrupted index build keeps the previous index', async () => {
  const ix = new SeoIndex(async () => [], () => {}, 'https://nichedb.test/api/v1')
  ix.entries = [{id: 'n1', path: '/homes/n1', offer: 'for-rent', city: 'San Francisco', state: 'CA'}]
  ix.builtAt = 1
  const real = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({error: 'Free allowance used'}), {status: 429})) as any
  try { await ix.build(2) } finally { globalThis.fetch = real }
  assert.equal(ix.entries.length, 1); assert.equal(ix.incomplete, true)
})

test('a build cut short resumes from its cursor, and is not served until complete', async () => {
  const ix = new SeoIndex(async () => [], () => {}, 'https://nichedb.test/api/v1')
  const row = (id: number) => ({id, kind: 'property-listing', updated_at: new Date().toISOString(), data: {isRental: true, price: 1000 + id, city: 'San Francisco', state: 'CA', latitude: 37.7, longitude: -122.4, address: id + ' Main St'}})
  const seen: string[] = []
  let refuse = true
  const real = globalThis.fetch
  globalThis.fetch = (async (u: string) => {
    const url = new URL(u), before = url.searchParams.get('before') ?? '', rent = url.searchParams.get('tags')!.startsWith('rental')
    seen.push((rent ? 'r' : 's') + before)
    if (!rent) return new Response(JSON.stringify({items: []}))
    if (before === '') return new Response(JSON.stringify({items: Array.from({length: 100}, (_, i) => row(1000 - i))}))
    if (refuse) return new Response(JSON.stringify({error: 'Free allowance used'}), {status: 429})
    return new Response(JSON.stringify({items: [row(5), row(4)]}))
  }) as any
  try {
    await ix.build()
    assert.equal(ix.list('for-rent'), null, 'a partial index is not served'); assert.equal(ix.incomplete, true)
    refuse = false
    await ix.build()
    assert.equal(ix.list('for-rent')!.length, 102); assert.equal(ix.complete, true)
    assert.deepEqual(seen.filter(x => x.startsWith('r')), ['r', 'r901', 'r901'], 'the second run resumed at the cursor')
  } finally { globalThis.fetch = real }
})

test('page views have a nichedb budget per hour', () => {
  let ok = 0
  for (let i = 0; i < 1000; i++) if (spend('https://nichedb.dev/api/v1/items?x=' + i)) ok++
  assert.ok(ok > 0 && ok <= 380, String(ok))
  assert.equal(spend('https://example.test/'), true, 'other hosts are not counted')
})
