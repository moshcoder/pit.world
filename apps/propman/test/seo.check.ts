import {test} from 'node:test'
import assert from 'node:assert/strict'
import {SeoIndex, faq, homePath, cityPath, sitemapIndex, urlset, indexNowKey} from '../src/seo.ts'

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
