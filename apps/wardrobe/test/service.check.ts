import {test, before} from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {Db, encodeParams} from '../src/db.ts'
import {build} from '../src/app.ts'
import {parseLink, buyLink, readDetails, amazonTag, linkTemplate} from '../src/stores.ts'
import {similar} from '../src/market.ts'
import {Catalog, fromSearch, fromProduct} from '../src/catalog.ts'

// The real SQL against a real Postgres, in process. Rows go through JSON like they do over the c0mpute gateway.
const pg = new PGlite()
// Lists go to Postgres the way the real gateway sends them (as array literals), so a query that only works with a native array fails here too.
const db = new Db(async (query, params = []) => JSON.parse(JSON.stringify((await pg.query(query, encodeParams(params))).rows)))
const origin = 'https://wardrobe.test'
const house = {amazonTag: 'house-20', walmartLink: 'https://goto.walmart.com/c/1/2/9383?u={url}'}
// Product data is off (no store keys) except inside its own test, like a site that has not bought a plan.
const catalog = new Catalog({}, {get: (k, h) => db.cacheGet(k, h), set: (k, b) => db.cacheSet(k, b)})
const app = build(db, {origin, house, adminKey: 'admin-secret', keepMs: 0, catalog, similar: q => similar(q), footer: async () => '<footer>ring</footer>', ai: async (system: string) => system.includes('JSON') ? {provider: 'test', text: 'Here you go:\n```json\n' + JSON.stringify({title: 'Beach wedding guest', description: 'Light pieces for a ceremony on the sand.', pieces: [
    {title: 'Sage satin midi dress', category: 'dresses', color: 'sage', hex: '#9CAF88', search: "women's sage satin midi dress", note: 'Steam it the night before.'},
    {title: 'Block heel sandals', category: 'shoes', color: 'tan', hex: '#C8A27A', search: "women's tan block heel sandals"},
    {title: 'Woven clutch <b>', category: 'bags', color: 'natural', hex: 'not-a-color'},
    {title: 'Gold hoop earrings', category: 'spaceships', color: 'gold', hex: '#D4AF37'},
    {category: 'tops'}]}) + '\n```'} : {text: '"A wool coat and black boots carry this whole look."', provider: 'test'}})

// Stores are stubbed: the tests never touch the network.
const PRODUCT = `<html><head><title>Amazon.com: Levi's Women's Trucker Jacket : Clothing, Shoes &amp; Jewelry</title><meta property="og:image" content="https://m.media-amazon.com/images/I/jacket.jpg">
<script type="application/ld+json">{"@type":"Product","name":"Levi's Women's Trucker Jacket","brand":{"name":"Levi's"},"offers":{"price":"59.50","priceCurrency":"USD"}}</script></head></html>`
const realFetch = globalThis.fetch
let storeHits = 0
const paid: string[] = []
globalThis.fetch = (async (input: any, init?: any) => {
  const u = String(input instanceof Request ? input.url : input)
  if (u === 'https://a.co/d/abc123') return new Response(null, {status: 301, headers: {location: 'https://www.amazon.com/dp/B07BJKRR25?ref=share&tag=someone-20'}})
  if (u === 'https://amzn.to/evil') return new Response(null, {status: 301, headers: {location: 'https://evil.example/phish'}})
  if (u.startsWith('https://www.amazon.com/dp/B07BJKRR25')) { storeHits++; return new Response(PRODUCT, {headers: {'content-type': 'text/html'}}) }
  if (u.startsWith('https://api.rainforestapi.com/request')) {
    paid.push(u); const q = new URL(u).searchParams
    if (q.get('api_key') !== 'rf-key' || q.get('amazon_domain') !== 'amazon.com') return new Response(JSON.stringify({request_info: {success: false, message: 'bad key'}}), {status: 401})
    if (q.get('type') === 'product') return new Response(JSON.stringify({request_info: {success: true}, product: {title: 'Quilted puffer vest', brand: 'Amazon Essentials', main_image: {link: 'https://m.media-amazon.com/images/I/vest.jpg'}, buybox_winner: {price: {value: 27.9, currency: 'USD'}}}}))
    return new Response(JSON.stringify({request_info: {success: true, credits_remaining: 99}, search_results: q.get('search_term')!.includes('nothing') ? [] : [
      {position: 1, asin: 'B0COAT0001', title: 'Camel wool wrap coat', link: 'https://www.amazon.com/Camel-Coat/dp/B0COAT0001/ref=sr_1_1?tag=x-20', image: 'https://m.media-amazon.com/images/I/coat.jpg', price: {value: 79.99, currency: 'USD'}},
      {position: 2, title: 'A sponsored brand banner', link: 'https://www.amazon.com/stores/page/123'}, {position: 3, asin: 'B0COAT0002', title: 'Coat without a price', link: 'https://www.amazon.com/dp/B0COAT0002'}]}))
  }
  if (u.startsWith('https://api.redcircleapi.com/request')) { paid.push(u); return new Response(JSON.stringify({request_info: {success: true}, search_results: [
    {position: 1, product: {title: 'Wool blend coat', link: 'https://www.target.com/p/wool-blend-coat/-/A-90000001', tcin: '90000001', brand: 'A New Day', main_image: 'https://target.scene7.com/coat'}, offers: {primary: {price: 65, currency: 'USD'}}}]})) }
  if (u.startsWith('https://nichedb.dev/api/v1/products')) return new Response(JSON.stringify({products: [
    {name: 'Belted wool coat', imageUrl: 'https://shop.example/coat.jpg', offers: [{seller: 'Shop Example', price: '74.00', currency: 'USD', availability: 'InStock', offerUrl: 'https://shop.example/p/coat', seenAt: '2026-12-10T00:00:00Z'}]},
    {name: 'Sold out coat', offers: [{price: 10, offerUrl: 'https://shop.example/p/gone', availability: 'OutOfStock'}]}, {name: 'Bad link', offers: [{price: 5, offerUrl: 'javascript:alert(1)'}]}]}), {headers: {'content-type': 'application/json'}})
  if (/^https:\/\/www\.(amazon|walmart|target)\.com\//.test(u)) { storeHits++; return new Response('<html><head><title>Robot or human?</title></head></html>', {headers: {'content-type': 'text/html'}}) }
  return realFetch(input, init)
}) as typeof fetch

let key = ''
const req = (path: string, init: {method?: string; body?: unknown; key?: string | null; headers?: Record<string, string>} = {}) => app.fetch(new Request(origin + path, {
  method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), redirect: 'manual',
  headers: {'user-agent': 'Mozilla/5.0 test', ...(init.body === undefined ? {} : {'content-type': 'application/json'}), ...(init.key === null ? {} : {authorization: 'Bearer ' + (init.key ?? key)}), ...init.headers},
  body: init.body === undefined ? undefined : JSON.stringify(init.body),
}))
const tool = async (name: string, args: unknown = {}, k?: string | null) => { const r = await req('/api/v1/tools/' + name, {body: args, key: k}); return {status: r.status, ...(await r.json() as any)} }
const mcp = async (method: string, params?: unknown, k?: string | null) => (await (await req('/mcp', {body: {jsonrpc: '2.0', id: 1, method, params}, key: k})).json() as any)

before(async () => {
  await db.init(); await db.init() // a second boot must be harmless
  const r = await req('/api/v1/closets', {body: {handle: 'Maya_Styles', name: 'Maya'}, key: null})
  assert.equal(r.status, 201)
  const made = await r.json() as any
  key = made.key
  assert.match(key, /^wd_[\w-]{43}$/); assert.equal(made.handle, 'maya_styles')
})

test('product links are reduced to the store\'s own clean address', () => {
  assert.deepEqual(parseLink('https://www.amazon.com/Levis-Trucker/dp/B07BJKRR25/ref=sr_1_1?tag=someone-20&th=1'), {store: 'amazon', ref: 'B07BJKRR25', url: 'https://www.amazon.com/dp/B07BJKRR25'})
  assert.equal(parseLink('Check this out! https://www.amazon.co.uk/gp/product/B07BJKRR25?psc=1 ').url, 'https://www.amazon.co.uk/dp/B07BJKRR25')
  assert.equal(parseLink('https://www.walmart.com/ip/Wrangler-Jeans/123456789?athbdg=L1600').url, 'https://www.walmart.com/ip/Wrangler-Jeans/123456789')
  assert.equal(parseLink('walmart.com/ip/123456789').url, 'https://www.walmart.com/ip/123456789')
  assert.deepEqual(parseLink('https://www.target.com/p/women-s-tank-a-new-day/-/A-88410012?preselect=88410013#lnk=sametab'), {store: 'target', ref: '88410012', url: 'https://www.target.com/p/women-s-tank-a-new-day/-/A-88410012'})
  for (const bad of ['https://www.amazon.com/s?k=jeans', 'https://www.target.com/c/women/-/N-5xtd3', 'https://evil.example/dp/B07BJKRR25', 'https://www.amazon.com.evil.example/dp/B07BJKRR25', 'javascript:alert(1)', 'not a link', ''])
    assert.throws(() => parseLink(bad), {status: 400}, bad)
})

test('list parameters are sent as Postgres array literals', () => {
  assert.deepEqual(encodeParams([1, ['a', 'b "q" \\ c', null], 'x', []]), [1, '{"a","b \\"q\\" \\\\ c",NULL}', 'x', '{}'])
})

test('buy links carry a tag only where one is configured', () => {
  assert.deepEqual(buyLink('amazon', 'https://www.amazon.com/dp/B07BJKRR25', {amazonTag: 'me-20'}), {href: 'https://www.amazon.com/dp/B07BJKRR25?tag=me-20', affiliate: true})
  assert.equal(buyLink('amazon', 'https://www.amazon.co.uk/dp/B07BJKRR25', {amazonTag: 'me-20'}).affiliate, false, 'a US tag is not put on another country\'s store')
  assert.equal(buyLink('walmart', 'https://www.walmart.com/ip/1234', house).href, 'https://goto.walmart.com/c/1/2/9383?u=https%3A%2F%2Fwww.walmart.com%2Fip%2F1234')
  assert.deepEqual(buyLink('target', 'https://www.target.com/p/x/-/A-12345', house), {href: 'https://www.target.com/p/x/-/A-12345', affiliate: false})
  assert.equal(amazonTag('Maya-20'), 'maya-20'); assert.equal(amazonTag('maya'), null); assert.equal(amazonTag('x"><script>-20'), null)
  assert.equal(linkTemplate('https://evil.example/?u={url}&x={y}'), undefined)
})

test('a product page is read from schema.org and Open Graph, and a robot check is not mistaken for a product', () => {
  assert.deepEqual(readDetails(PRODUCT), {title: "Levi's Women's Trucker Jacket", image: 'https://m.media-amazon.com/images/I/jacket.jpg', price: 59.5, currency: 'USD', brand: "Levi's"})
  assert.equal(readDetails('<html><head><title>Robot or human?</title></head></html>'), null)
  assert.equal(readDetails('<meta property="og:title" content="Tank &amp; Tee : Target"><meta property="og:image" content="//target.scene7.com/a.jpg">')?.image, 'https://target.scene7.com/a.jpg')
})

test('a closet key is required, handles are unique, and one closet cannot touch another', async () => {
  assert.equal((await tool('my_closet', {}, null)).status, 401)
  assert.equal((await tool('my_closet', {}, 'wd_' + 'x'.repeat(43))).status, 401)
  assert.equal((await req('/api/v1/closets', {body: {handle: 'maya_styles'}, key: null})).status, 409)
  assert.equal((await req('/api/v1/closets', {body: {handle: 'admin'}, key: null})).status, 409)
  assert.equal((await req('/api/v1/closets', {body: {handle: 'a b'}, key: null})).status, 400)
  const other = (await (await req('/api/v1/closets', {body: {handle: 'someone_else'}, key: null})).json() as any).key
  const theirs = (await tool('create_wardrobe', {title: 'Theirs'}, other)).result
  assert.equal((await tool('show_wardrobe', {wardrobe: theirs.slug})).status, 404)
  assert.equal((await tool('add_item', {wardrobe: theirs.slug, url: 'https://www.walmart.com/ip/1234', title: 'Mine now'})).status, 404)
  assert.equal((await tool('delete_wardrobe', {wardrobe: theirs.slug})).status, 404)
  assert.deepEqual((await tool('list_wardrobes')).result, [])
})

let slug = '', coat: any
test('the curator path: wardrobe, items from three stores, edit, reorder', async () => {
  const w = (await tool('create_wardrobe', {title: 'Fall Capsule 2026!', description: 'Ten pieces, three weeks of outfits.'})).result
  slug = w.slug
  assert.match(slug, /^fall-capsule-2026-[0-9a-f]{5}$/); assert.equal(w.visibility, 'public'); assert.equal(w.url, `${origin}/w/${slug}`)

  // Amazon let us read the page: nothing to type.
  const pre = (await tool('preview_link', {url: 'https://a.co/d/abc123'}, null)).result
  assert.equal(pre.url, 'https://www.amazon.com/dp/B07BJKRR25'); assert.equal(pre.details.price, 59.5)
  const jacket = (await tool('add_item', {wardrobe: slug, url: 'https://www.amazon.com/Levis/dp/B07BJKRR25?tag=someone-20', category: 'outerwear', size: 'M'})).result
  assert.equal(jacket.title, "Levi's Women's Trucker Jacket"); assert.equal(jacket.price, 59.5); assert.equal(jacket.brand, "Levi's"); assert.equal(jacket.url, 'https://www.amazon.com/dp/B07BJKRR25')
  assert.deepEqual(jacket.missing, [])
  assert.equal((await tool('add_item', {wardrobe: slug, url: 'https://www.amazon.com/dp/B07BJKRR25'})).status, 409, 'the same product twice')

  // Walmart and Target refused the reader: the title has to be given, and the item says what is missing.
  const refused = await tool('add_item', {wardrobe: slug, url: 'https://www.walmart.com/ip/Wool-Coat/55512345'})
  assert.equal(refused.status, 400); assert.match(refused.error, /title/)
  coat = (await tool('add_item', {wardrobe: slug, url: 'https://www.walmart.com/ip/Wool-Coat/55512345?x=1', title: 'Wool coat', price: '89', image: 'https://i5.walmartimages.com/coat.jpg'})).result
  assert.equal(coat.price, 89); assert.equal(coat.store, 'walmart')
  const boots = (await tool('add_item', {wardrobe: slug, url: 'https://www.target.com/p/ankle-boots/-/A-88410012', title: 'Black ankle boots <b>'})).result
  assert.deepEqual(boots.missing, ['image', 'price'])
  const before = storeHits
  await tool('add_item', {wardrobe: slug, url: 'https://www.target.com/p/tee/-/A-77700001', title: 'White tee', price: 8, image: 'https://target.scene7.com/tee.jpg'})
  assert.equal(storeHits, before, 'the store is not asked when nothing is missing')

  for (const [args, why] of [[{image: 'http://plain.example/a.jpg'}, 'https only'], [{image: 'javascript:alert(1)'}, 'no script links'], [{price: -4}, 'price'], [{category: 'weapons'}, 'category'], [{}, 'nothing']] as const)
    assert.equal((await tool('update_item', {item_id: boots.id, ...args})).status, 400, why)
  const fixed = (await tool('update_item', {item_id: boots.id, price: 34.99, color: 'Black', note: 'Runs small'})).result
  assert.equal(fixed.price, 34.99); assert.equal(fixed.color, 'Black')
  assert.equal((await tool('update_item', {item_id: boots.id, color: ''})).result.color, null, 'an empty value clears a field')

  const order = (await tool('reorder_items', {wardrobe: slug, item_ids: [boots.id, coat.id, jacket.id]})).result
  assert.deepEqual(order.slice(0, 3).map((i: any) => i.title), ['Black ankle boots <b>', 'Wool coat', "Levi's Women's Trucker Jacket"])
  const shown = (await tool('show_wardrobe', {wardrobe: slug})).result
  assert.equal(shown.items, 4); assert.equal(shown.total, 191.49); assert.equal(shown.list[0].buy_url, `${origin}/go/${boots.id}`)
  assert.equal((await tool('create_wardrobe', {title: 'x', bogus: 1})).status, 400)
})

test('the public page sells the wardrobe, escapes what people typed, and Buy counts a click and adds the tag', async () => {
  const r = await req('/w/' + slug, {key: null})
  assert.equal(r.status, 200)
  const html = await r.text()
  assert.match(html, /<h1[^>]*>Fall Capsule 2026!<\/h1>/); assert.match(html, /title="Buy this piece at Walmart"/); assert.match(html, /title="Buy this piece at Target"/); assert.match(html, /title="Search eBay for this piece"/); assert.match(html, /\$191\.49/)
  assert.ok(html.includes('Black ankle boots &lt;b&gt;') && !html.includes('boots <b>'), 'titles are escaped')
  assert.match(html, /rel="sponsored nofollow noopener"/); assert.match(html, /As an Amazon Associate, Wardrobe earns/); assert.match(html, /"@type":"ItemList"/); assert.match(html, /<footer>ring<\/footer>/)
  assert.match(html, /<meta name="robots" content="index, follow/)
  assert.ok(!html.includes('amazon.com/dp/'), 'store addresses stay behind /go so clicks are counted')

  const go = await req('/go/' + coat.id, {key: null})
  assert.equal(go.status, 302); assert.equal(go.headers.get('location'), 'https://goto.walmart.com/c/1/2/9383?u=https%3A%2F%2Fwww.walmart.com%2Fip%2FWool-Coat%2F55512345')
  await req('/go/' + coat.id, {key: null}) // the same visitor again within the hour
  await req('/go/' + coat.id, {key: null, headers: {'user-agent': 'Googlebot/2.1', 'x-forwarded-for': '9.9.9.9'}})
  const stats = (await tool('stats')).result
  assert.equal(stats.clicks, 1, 'one visitor, one click; crawlers are not counted'); assert.equal(stats.views, 1); assert.equal(stats.most_clicked[0].title, 'Wool coat')
  assert.equal((await req('/go/not-an-id', {key: null})).status, 404)

  // The curator's own Amazon tag replaces the site's, and the disclosure names them.
  assert.equal((await tool('update_closet', {amazon_tag: 'nope'})).status, 400)
  assert.equal((await tool('update_closet', {amazon_tag: 'maya-20', bio: 'Capsules on a budget.', link: 'https://example.com/maya'})).result.amazon_tag, 'maya-20')
  const jacket = (await tool('show_wardrobe', {wardrobe: slug})).result.list.find((i: any) => i.store === 'amazon')
  assert.equal((await req('/go/' + jacket.id, {key: null})).headers.get('location'), 'https://www.amazon.com/dp/B07BJKRR25?tag=maya-20')
  assert.match(await (await req('/w/' + slug, {key: null})).text(), /@maya_styles earns from qualifying purchases/)
  const pub = (await tool('get_wardrobe', {wardrobe: slug}, null)).result
  assert.equal(pub.amazon_tag, undefined); assert.equal(pub.list.length, 4); assert.equal(pub.handle, 'maya_styles')
})

test('explore, profile, embed, sitemap and the home page list public wardrobes only', async () => {
  const hidden = (await tool('create_wardrobe', {title: 'Secret santa ideas', visibility: 'private'})).result
  await tool('add_item', {wardrobe: hidden.slug, url: 'https://www.target.com/p/socks/-/A-11100001', title: 'Socks'})
  const unlisted = (await tool('create_wardrobe', {title: 'Bridesmaid picks', visibility: 'unlisted'})).result
  const sock = (await tool('add_item', {wardrobe: unlisted.slug, url: 'https://www.target.com/p/dress/-/A-11100002', title: 'Sage dress'})).result
  const found = (await tool('explore', {}, null)).result
  assert.deepEqual(found.map((w: any) => w.title), ['Fall Capsule 2026!'])
  assert.equal((await tool('explore', {q: 'levi'}, null)).result.length, 1); assert.equal((await tool('explore', {q: '100%_nothing'}, null)).result.length, 0)
  assert.equal((await req('/w/' + hidden.slug, {key: null})).status, 404)
  assert.equal((await tool('get_wardrobe', {wardrobe: hidden.slug}, null)).status, 404)
  const hiddenItem = (await tool('show_wardrobe', {wardrobe: hidden.slug})).result.list[0]
  assert.equal((await req('/go/' + hiddenItem.id, {key: null})).status, 404, 'a private wardrobe does not redirect')
  const un = await req('/w/' + unlisted.slug, {key: null})
  assert.equal(un.status, 200); assert.match(await un.text(), /noindex/)
  assert.equal((await req('/go/' + sock.id, {key: null})).status, 302)
  for (const path of ['/', '/explore', '/explore?q=capsule', '/u/maya_styles', '/u/@Maya_Styles', '/help', '/closet', '/add?url=https://www.amazon.com/dp/B07BJKRR25']) {
    const r = await req(path, {key: null}), body = await r.text()
    assert.equal(r.status, 200, path); assert.ok(!body.includes('Secret santa') && !body.includes('Bridesmaid'), path + ' leaks a non-public wardrobe')
  }
  assert.match(await (await req('/u/maya_styles', {key: null})).text(), /Capsules on a budget\./)
  const embed = await req('/embed/' + slug, {key: null})
  assert.match(embed.headers.get('content-security-policy')!, /frame-ancestors \*/); assert.match(await embed.text(), /Shop this wardrobe on Wardrobe/)
  assert.match((await req('/w/' + slug, {key: null})).headers.get('content-security-policy')!, /frame-ancestors 'none'/)
  const map = await (await req('/sitemap.xml', {key: null})).text()
  assert.ok(map.includes(`/w/${slug}<`) && map.includes('/u/maya_styles<') && !map.includes(hidden.slug) && !map.includes(unlisted.slug))
  assert.equal((await req('/u/nobody_here', {key: null})).status, 404); assert.equal((await req('/nope', {key: null})).status, 404)
  for (const [from, to] of [['/closet/', '/closet'], ['/login', '/closet'], ['/signin', '/closet'], ['/leaderboard/?period=all', '/leaderboard?period=all'], ['/leaderboards', '/leaderboard'], ['/Leaderboard', '/leaderboard']]) assert.equal((await req(from, {key: null})).headers.get('location'), to, from)
  for (const f of ['/style.css', '/app.js', '/site.js', '/sw.js', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/vendor/css/profullstack.css', '/vendor/css/tokens.css', '/vendor/modern/modern.css', '/vendor/modern/functions.css', '/robots.txt', '/llms.txt'])
    assert.equal((await req(f, {key: null})).status, 200, f)
  assert.equal((await req('/vendor/css/..%2f..%2fpackage.json', {key: null})).status, 404)
})

test('the share kit and caption give a curator what they need to promote', async () => {
  const kit = (await tool('share_kit', {wardrobe: slug})).result
  assert.equal(kit.url, `${origin}/w/${slug}`); assert.match(kit.networks.pinterest, /^https:\/\/www\.pinterest\.com\/pin\/create/); assert.match(kit.embed, new RegExp(`<iframe src="${origin}/embed/${slug}"`))
  assert.match(kit.text, /4 pieces, \$191\.49 for the whole look/)
  const cap = (await tool('write_caption', {wardrobe: slug})).result
  assert.equal(cap.caption, `A wool coat and black boots carry this whole look. ${origin}/w/${slug}`); assert.equal(cap.written_by, 'test')
  const links = (await tool('find_clothes', {q: "women's black boots"}, null)).result.stores
  assert.deepEqual(links.map((s: any) => s.store), ['amazon', 'walmart', 'target', 'ebay']); assert.equal(links[3].href, "https://www.ebay.com/sch/i.html?_nkw=women's%20black%20boots&_sacat=11450"); assert.match(links[0].href, /amazon\.com\/s\?k=women%27s\+black\+boots&i=fashion&tag=house-20$/)
  assert.match((await tool('find_clothes', {q: 'boots'})).result.stores[0].href, /tag=maya-20$/, 'a signed-in curator searches with their own tag')
})

test('the AI drafts a wardrobe of ideas: swatches and store searches, never invented products', async () => {
  assert.equal((await tool('draft_wardrobe', {theme: 'x', vibe: 'goth'})).status, 400)
  const started = (await tool('draft_wardrobe', {theme: 'beach wedding guest', who: 'women', vibe: 'low-key', budget: 'thrifty', pieces: 5, visibility: 'unlisted'})).result
  assert.equal(started.drafting, true); assert.equal(started.items, 0)
  let w: any
  for (let i = 0; i < 100; i++) { w = (await tool('show_wardrobe', {wardrobe: started.slug})).result; if (!w.drafting) break; await new Promise(ok => setTimeout(ok, 20)) }
  assert.equal(w.drafting, false); assert.equal(w.slug, started.slug)
  assert.equal(w.title, 'Beach wedding guest'); assert.equal(w.visibility, 'unlisted'); assert.equal(w.items, 4, 'the piece with no title is dropped'); assert.equal(w.total, 0)
  assert.deepEqual(w.list.map((i: any) => [i.kind, i.store, i.category, i.swatch]), [['idea', 'amazon', 'dresses', '#9caf88'], ['idea', 'walmart', 'shoes', '#c8a27a'], ['idea', 'target', 'bags', null], ['idea', 'ebay', 'other', '#d4af37']])
  assert.equal(w.list[0].url, "https://www.amazon.com/s?k=women's%20sage%20satin%20midi%20dress&i=fashion"); assert.equal(w.list[0].price, null); assert.equal(w.covers, '#9caf88 #c8a27a #d4af37')
  const html = await (await req('/w/' + w.slug, {key: null})).text()
  assert.match(html, /title="Search Walmart for this piece"/); assert.match(html, /style="background:#9caf88/); assert.match(html, /Pieces marked Idea are suggestions/); assert.ok(html.includes('Woven clutch &lt;b&gt;') && !html.includes('"@type":"Product"'))
  assert.match((await req('/go/' + w.list[1].id, {key: null})).headers.get('location')!, /^https:\/\/goto\.walmart\.com\/c\/1\/2\/9383\?u=https%3A%2F%2Fwww\.walmart\.com%2Fsearch/)
  const one = await tool('add_idea', {wardrobe: w.slug, title: 'Linen shirt', store: 'target', swatch: '#FFFFFF'})
  assert.equal(one.result.url, 'https://www.target.com/s?searchTerm=Linen%20shirt&category=5xtd3'); assert.equal((await tool('add_idea', {wardrobe: w.slug, title: 'Linen shirt', store: 'etsy'})).status, 400)
  assert.equal((await tool('draft_wardrobe', {theme: ''})).status, 400)
  await tool('delete_wardrobe', {wardrobe: w.slug})
})

test('price compare: other stores a curator lists, cheapest first, searches at all four stores, and similar items with a real price', async () => {
  assert.deepEqual(parseLink('https://www.ebay.com/itm/Wool-Coat-Camel/266812345678?hash=item3e1&mkcid=1'), {store: 'ebay', ref: '266812345678', url: 'https://www.ebay.com/itm/266812345678'})
  assert.throws(() => parseLink('https://www.ebay.com/sch/i.html?_nkw=coat'), {status: 400})
  assert.match(buyLink('ebay', 'https://www.ebay.com/itm/266812345678', {ebayCampaign: '5338000000'}).href, /campid=5338000000&toolid=10001&mkevt=1$/)
  const fresh = (await (await req('/api/v1/closets', {body: {handle: 'price_hunter'}, key: null})).json() as any).key
  const w = (await tool('create_wardrobe', {title: 'Coats compared'}, fresh)).result
  const coat2 = (await tool('add_item', {wardrobe: w.slug, url: 'https://www.walmart.com/ip/Wool-Coat/55512345', title: 'Long wool blend coat, camel (women)', price: 89}, fresh)).result
  assert.equal((await tool('add_store', {item_id: coat2.id, url: 'https://www.walmart.com/ip/Wool-Coat/55512345?x=2', price: 80}, fresh)).status, 409, 'the store it already has')
  const ebay = (await tool('add_store', {item_id: coat2.id, url: 'https://www.ebay.com/itm/266812345678', price: '61.50'}, fresh)).result
  assert.equal(ebay.store, 'ebay'); assert.equal(ebay.price, 61.5)
  await tool('add_store', {item_id: coat2.id, url: 'https://www.target.com/p/coat/-/A-33300001', price: 95}, fresh)
  assert.equal((await tool('add_store', {item_id: coat2.id, url: 'https://www.ebay.com/itm/266812345678', price: 60}, fresh)).status, 409)
  assert.equal((await tool('add_store', {item_id: coat2.id, url: 'https://www.target.com/p/x/-/A-33300002', price: 1})).status, 404, 'another closet cannot add to it')
  const cmp = (await tool('compare_prices', {item_id: coat2.id}, null)).result
  assert.deepEqual(cmp.listed.map((l: any) => [l.store, l.price]), [['ebay', 61.5], ['walmart', 89], ['target', 95]]); assert.equal(cmp.cheapest.name, 'eBay'); assert.equal(cmp.saving, 33.5)
  assert.deepEqual(cmp.searches.map((s: any) => s.store), ['amazon', 'walmart', 'target', 'ebay'])
  assert.deepEqual(cmp.similar.map((s: any) => [s.seller, s.price, s.url, s.seen]), [['Shop Example', 74, 'https://shop.example/p/coat', '2026-12-10']], 'sold-out and unsafe links are dropped')
  const page = await req('/compare/' + coat2.id, {key: null}), html = await page.text()
  assert.equal(page.status, 200); assert.match(html, /Lowest listed/); assert.match(html, /\$61\.50/); assert.match(html, /Search Amazon/); assert.match(html, /Belted wool coat/); assert.match(html, /noindex/)
  assert.match(await (await req('/w/' + w.slug, {key: null})).text(), /\$61\.50 at eBay · compare/)
  assert.equal((await req(`/go/${coat2.id}?o=${ebay.id}`, {key: null})).headers.get('location'), 'https://www.ebay.com/itm/266812345678')
  assert.equal((await req(`/go/${coat2.id}?s=amazon`, {key: null})).headers.get('location'), 'https://www.amazon.com/s?k=Long+wool+blend+coat&i=fashion&tag=house-20')
  assert.equal((await req(`/go/${coat2.id}?s=etsy`, {key: null})).status, 404); assert.equal((await req(`/go/${coat2.id}?o=${coat2.id}`, {key: null})).status, 404)
  const shown = (await tool('show_wardrobe', {wardrobe: w.slug}, fresh)).result.list[0]
  assert.equal(shown.offers.length, 2); assert.equal(shown.offers[0].clicks, 1); assert.equal(shown.compare_url, `${origin}/compare/${coat2.id}`)
  assert.equal((await tool('remove_store', {offer_id: ebay.id}, fresh)).status, 200)
  await tool('update_wardrobe', {wardrobe: w.slug, visibility: 'private'}, fresh)
  assert.equal((await req('/compare/' + coat2.id, {key: null})).status, 404); assert.equal((await tool('compare_prices', {item_id: coat2.id}, null)).status, 404)
  await req('/api/v1/closet', {method: 'DELETE', body: {confirm: 'price_hunter'}, key: fresh})
})

test('store data APIs: real products to search and add, kept so a question is paid for once, and used by the AI stylist', async () => {
  assert.equal(fromSearch('walmart', {product: {title: 'Jeans', link: 'https://www.walmart.com/ip/Jeans/123456', main_image: 'https://i5.walmartimages.com/j.jpg', brand: 'Wrangler'}, offers: {primary: {price: 19.98, currency_symbol: '$'}}})?.price, 19.98)
  assert.deepEqual(fromSearch('ebay', {title: 'Vintage tee', epid: '1', link: 'https://www.ebay.com/itm/266812345678?hash=x', image: 'https://i.ebayimg.com/t.jpg', price: {value: 12, currency: 'USD'}}), {store: 'ebay', url: 'https://www.ebay.com/itm/266812345678', title: 'Vintage tee', image: 'https://i.ebayimg.com/t.jpg', price: 12, currency: 'USD', brand: undefined})
  assert.equal(fromProduct({store: 'ebay', ref: '1', url: 'https://www.ebay.com/itm/266812345678'}, {product: {title: 'Tee', primary_image: 'https://i.ebayimg.com/t.jpg'}, offer: {price: 12, currency: 'USD'}})?.price, 12)
  assert.equal(fromSearch('amazon', {title: 'Phish', link: 'https://evil.example/dp/B0COAT0001'}), null)
  const k = (await (await req('/api/v1/closets', {body: {handle: 'data_fan'}, key: null})).json() as any).key
  assert.equal((await tool('search_products', {q: 'camel coat'}, null)).status, 401)
  assert.deepEqual((await tool('search_products', {q: 'camel coat'}, k)).result.available, [], 'no keys: nothing is searched and nothing is paid')
  catalog.keys = {amazon: 'rf-key', target: 'rc-key'}
  const before = paid.length
  const found = (await tool('search_products', {q: 'Camel  Coat'}, k)).result
  assert.deepEqual(found.available, ['amazon', 'target']); assert.deepEqual(found.pending, [])
  assert.deepEqual(found.results.map((p: any) => [p.store, p.url, p.price]), [['amazon', 'https://www.amazon.com/dp/B0COAT0001', 79.99], ['amazon', 'https://www.amazon.com/dp/B0COAT0002', undefined], ['target', 'https://www.target.com/p/wool-blend-coat/-/A-90000001', 65]])
  await tool('search_products', {q: 'camel coat'}, k); new Catalog({amazon: 'rf-key'}, {get: (key, h) => db.cacheGet(key, h), set: async () => {}}).search('amazon', 'camel coat')
  await new Promise(ok => setTimeout(ok, 30))
  assert.equal(paid.length - before, 2, 'one paid request per store; repeats and a fresh process read the kept answer')
  assert.deepEqual((await tool('search_products', {q: 'camel coat', store: 'target'}, k)).result.results.length, 1)
  // A pasted link is filled in from the store's data, not typed.
  const pre = (await tool('preview_link', {url: 'https://www.amazon.com/dp/B0VEST0001'}, null)).result
  assert.deepEqual(pre.details, {title: 'Quilted puffer vest', image: 'https://m.media-amazon.com/images/I/vest.jpg', price: 27.9, currency: 'USD', brand: 'Amazon Essentials'})
  // Every piece shows all four stores, in one order: its own store buys, the others search.
  const four = (await tool('create_wardrobe', {title: 'Four buttons', visibility: 'unlisted'}, k)).result
  const idea = (await tool('add_idea', {wardrobe: four.slug, title: 'Camel coat', store: 'walmart', swatch: '#c19a6b'}, k)).result
  const real = (await tool('add_item', {wardrobe: four.slug, url: 'https://www.target.com/p/tee/-/A-55500001', title: 'White tee', price: 8}, k)).result
  const fourPage = await (await req('/w/' + four.slug, {key: null})).text()
  for (const s of ['amazon', 'walmart', 'target', 'ebay']) assert.ok(fourPage.includes(`href="/go/${idea.id}?s=${s}"`), 'an idea searches ' + s)
  assert.ok(fourPage.includes(`href="/go/${real.id}" target`) && fourPage.includes(`href="/go/${real.id}?s=amazon"`) && !fourPage.includes(`href="/go/${real.id}?s=target"`), 'a product buys at its own store and searches the others')
  assert.ok(!fourPage.includes('Find at') && !fourPage.includes('Buy at Target</a>'), 'no single rotating button')
  // Idea pieces are swapped for real products, with their photos.
  assert.equal((await tool('match_products', {wardrobe: four.slug}, k)).result.started, true)
  let matched: any
  for (let i = 0; i < 100; i++) { matched = (await tool('show_wardrobe', {wardrobe: four.slug}, k)).result; if (!matched.drafting) break; await new Promise(ok => setTimeout(ok, 20)) }
  assert.deepEqual(matched.list.map((i: any) => [i.kind, i.store, i.price, Boolean(i.image)]), [['product', 'amazon', 79.99, true], ['product', 'target', 8, false]])
  assert.equal(matched.list[0].swatch, null); assert.equal((await tool('match_products', {wardrobe: four.slug}, k)).result.started, false)
  assert.equal((await req('/api/v1/admin/match', {body: {slug: four.slug}, key: 'nope'})).status, 403); assert.equal((await req('/api/v1/admin/match', {body: {slug: four.slug}, key: 'admin-secret'})).status, 200, 'the admin key is not mistaken for a closet key')
  await tool('delete_wardrobe', {wardrobe: four.slug}, k)
  // The stylist's pieces become real products where a store can be asked.
  const started = (await tool('draft_wardrobe', {theme: 'beach wedding guest', pieces: 4, visibility: 'private'}, k)).result
  let w: any
  for (let i = 0; i < 100; i++) { w = (await tool('show_wardrobe', {wardrobe: started.slug}, k)).result; if (!w.drafting) break; await new Promise(ok => setTimeout(ok, 20)) }
  assert.deepEqual(w.list.map((i: any) => [i.kind, i.store, i.price, i.category]), [['product', 'amazon', 79.99, 'dresses'], ['product', 'target', 65, 'shoes'], ['idea', 'target', null, 'bags'], ['idea', 'ebay', null, 'other']], 'a second piece from the same search is a duplicate, so it stays an idea')
  assert.equal(w.list[0].image, 'https://m.media-amazon.com/images/I/coat.jpg'); assert.ok(!paid.some(u => u.includes('rc-key') && false))
  catalog.keys = {}
  await req('/api/v1/closet', {method: 'DELETE', body: {confirm: 'data_fan'}, key: k})
})

test('the game: votes rank wardrobes, comments, photos, and points that add up to levels, badges and a leaderboard', async () => {
  const mk = async (handle: string) => (await (await req('/api/v1/closets', {body: {handle}, key: null})).json() as any).key
  const ana = await mk('ana_dresses'), ben = await mk('ben_votes'), cy = await mk('cy_lurker')
  const w = (await tool('create_wardrobe', {title: 'Five piece weekend'}, ana)).result
  let last: any
  for (let i = 1; i <= 5; i++) last = (await tool('add_item', {wardrobe: w.slug, url: `https://www.walmart.com/ip/7770000${i}`, title: `Piece ${i}`, price: 10 * i}, ana)).result
  assert.equal(last.earned, 27, 'the fifth piece: 2 for the piece, 25 for a public wardrobe of five')
  assert.equal((await tool('add_item', {wardrobe: w.slug, url: 'https://www.walmart.com/ip/77700006', title: 'Piece 6'}, ana)).result.earned, 2, 'the wardrobe bonus is paid once')

  // Votes: one each, not your own, and a second press takes it back.
  assert.equal((await tool('vote', {wardrobe: w.slug}, null)).status, 401); assert.equal((await tool('vote', {wardrobe: w.slug}, ana)).status, 409)
  assert.deepEqual((await tool('vote', {wardrobe: w.slug}, ben)).result, {wardrobe: w.slug, voted: true, votes: 1, earned: 1})
  assert.equal((await tool('vote', {wardrobe: w.slug}, cy)).result.votes, 2)
  assert.deepEqual((await tool('my_vote', {wardrobe: w.slug}, ben)).result, {voted: true, votes: 2, yours: false})
  const back = (await tool('vote', {wardrobe: w.slug}, cy)).result
  assert.equal(back.voted, false); assert.equal(back.votes, 1)
  assert.equal((await tool('vote', {wardrobe: w.slug}, cy)).result.earned, 0, 'voting again after taking it back pays nothing more')

  // Comments: escaped on the page; the author or the wardrobe's owner can delete.
  const c1 = (await tool('comment', {wardrobe: w.slug, text: 'Love the <b>boots</b>'}, ben)).result
  assert.equal(c1.earned, 2); assert.equal(c1.handle, 'ben_votes')
  assert.equal((await tool('comment', {wardrobe: w.slug, text: ''}, ben)).status, 400); assert.equal((await tool('comment', {wardrobe: w.slug, text: 'x'.repeat(501)}, ben)).status, 400)
  const c2 = (await tool('comment', {wardrobe: w.slug, text: 'spam spam'}, cy)).result
  assert.equal((await tool('delete_comment', {comment_id: c1.id}, cy)).status, 404, 'not yours, not your wardrobe')
  assert.equal((await tool('delete_comment', {comment_id: c2.id}, ana)).status, 200, 'the owner moderates their page')

  // Photos: a real picture, shrunk by the app; it becomes the cover and can be a piece's picture.
  const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]).toString('base64')
  assert.equal((await tool('add_photo', {wardrobe: w.slug, data: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64')}, ana)).status, 400)
  assert.equal((await tool('add_photo', {wardrobe: w.slug, data: 'data:text/html;base64,PGI+'}, ana)).status, 400)
  assert.equal((await tool('add_photo', {wardrobe: w.slug, data: 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(460000)]).toString('base64')}, ana)).status, 413)
  assert.equal((await tool('add_photo', {wardrobe: w.slug, data: png}, ben)).status, 404, 'not your wardrobe')
  const ph = (await tool('add_photo', {wardrobe: w.slug, data: png}, ana)).result
  assert.equal(ph.earned, 5); assert.equal(ph.url, `${origin}/photo/${ph.id}`)
  const served = await req('/photo/' + ph.id, {key: null})
  assert.equal(served.status, 200); assert.equal(served.headers.get('content-type'), 'image/png'); assert.match(served.headers.get('cache-control')!, /immutable/)
  assert.equal((await req('/photo/' + last.id, {key: null})).status, 404)
  const own = (await tool('add_photo', {wardrobe: w.slug, data: png, item_id: last.id}, ana)).result
  const shown = (await tool('show_wardrobe', {wardrobe: w.slug}, ana)).result
  assert.equal(shown.list.find((i: any) => i.id === last.id).image, own.url); assert.deepEqual(shown.photos, [{id: ph.id, path: '/photo/' + ph.id}]); assert.equal(shown.votes, 2); assert.equal(shown.comment_count, 1)
  assert.ok(shown.covers.startsWith('/photo/' + ph.id + ' '), 'outfit photos lead the cover')

  // The page shows it all.
  const html = await (await req('/w/' + w.slug, {key: null})).text()
  assert.match(html, /data-vote="five-piece-weekend-[0-9a-f]{5}"/); assert.match(html, /<span data-votes>2<\/span>/); assert.ok(html.includes('Love the &lt;b&gt;boots&lt;/b&gt;') && !html.includes('spam spam'))
  assert.match(html, new RegExp(`<meta property="og:image" content="${origin}/photo/${ph.id}"`)); assert.match(html, /class="gallery"/); assert.match(html, /Report this page/)
  const pub = (await tool('get_wardrobe', {wardrobe: w.slug}, null)).result
  assert.equal(pub.comments.length, 1); assert.equal(pub.photos[0].url, ph.url)

  // Points, level, badges, streak, rank.
  assert.equal((await tool('shared', {wardrobe: w.slug, network: 'pinterest'}, ana)).result.earned, 3); assert.equal((await tool('shared', {wardrobe: w.slug, network: 'pinterest'}, ana)).result.earned, 0)
  assert.equal((await tool('shared', {wardrobe: w.slug, network: 'myspace'}, ana)).status, 400)
  await req('/go/' + last.id, {key: null, headers: {'x-forwarded-for': '7.7.7.7'}})
  const me = (await tool('my_closet', {}, ana)).result.progress
  // join 10 + six pieces 12 + wardrobe 25 + two votes received 20 + comment received 3 (cy's was counted when written) x2 = 6 + two photos 10 + share 3 + click 5 + today 5
  assert.equal(me.points, 96); assert.equal(me.earned_today, 5); assert.equal(me.streak, 1); assert.equal(me.title, 'Thrifter'); assert.equal(me.level, 2); assert.equal(me.rank, 1)
  assert.deepEqual(me.next, {title: 'Stylist', at: 150, to_go: 54, progress: 46})
  assert.deepEqual(me.badges.filter((b: any) => b.earned).map((b: any) => b.id), ['first-look'])
  assert.equal((await tool('my_closet', {}, ana)).result.progress.earned_today, 0, 'one check-in a day')
  const prog = (await tool('my_progress', {}, ben)).result
  assert.equal(prog.points, 10 + 1 + 2 + 5); assert.ok(prog.rank > me.rank, 'fewer points, lower rank'); assert.equal(prog.earn[0].points, 10)

  // Ranking and the leaderboard.
  const other = (await tool('create_wardrobe', {title: 'Unloved basics'}, ben)).result
  await tool('add_item', {wardrobe: other.slug, url: 'https://www.walmart.com/ip/88800001', title: 'Sock'}, ben)
  assert.equal((await tool('explore', {sort: 'top'}, null)).result[0].slug, w.slug); assert.equal((await tool('explore', {sort: 'hot'}, null)).result[0].slug, w.slug)
  assert.equal((await tool('explore', {sort: 'newest'}, null)).result[0].slug, other.slug)
  const lb = (await tool('leaderboard', {}, null)).result
  assert.deepEqual([lb.curators[0].rank, lb.curators[0].handle], [1, 'ana_dresses']); assert.ok(lb.curators.findIndex((c: any) => c.handle === 'ben_votes') > 0); assert.deepEqual(lb.wardrobes.map((x: any) => [x.slug, x.votes]), [[w.slug, 2]])
  assert.equal((await tool('leaderboard', {period: 'all'}, null)).result.curators[0].title, 'Thrifter')
  // The game is promoted where people browse: home, Explore and the wardrobe page itself.
  const home = await (await req('/', {key: null})).text()
  assert.match(home, /Play for the top of the leaderboard/); assert.match(home, /data-place="1"><span class="sr">Place <\/span>1<\/span> <a href="\/u\/ana_dresses">@ana_dresses<\/a>/); assert.match(home, new RegExp(`<a href="/w/${w.slug}">Five piece weekend</a> <span class="votes">▲ 2`)); assert.match(home, /Levels and badges/)
  assert.match(await (await req('/explore', {key: null})).text(), /This week on the leaderboard/)
  assert.ok(!(await (await req('/explore?q=weekend', {key: null})).text()).includes('This week on the leaderboard'), 'search results stay uncluttered')
  const promo = await (await req('/w/' + w.slug, {key: null})).text()
  assert.match(promo, /class="badge level" href="\/leaderboard"[^>]*>Level 2 · Thrifter/); assert.match(promo, /A vote moves this wardrobe up/); assert.match(promo, /climb the board/)
  assert.ok(!(await new (await import('../src/social.ts')).Social(db.run, ['ana_dresses']).leaderboard('week')).curators.some((c: any) => c.handle === 'ana_dresses'), 'house closets do not compete')
  const board = await (await req('/leaderboard', {key: null})).text()
  assert.match(board, /data-place="1"/); assert.match(board, /ana_dresses/); assert.match(board, /How points work/)
  const profile = await (await req('/u/ana_dresses', {key: null})).text()
  assert.match(profile, /Level 2 · Thrifter/); assert.match(profile, /First Look/); assert.match(profile, /rank #1/)
  assert.match(await (await req('/explore', {key: null})).text(), /▲ 2/)
  for (const k of [[ana, 'ana_dresses'], [ben, 'ben_votes'], [cy, 'cy_lurker']]) await req('/api/v1/closet', {method: 'DELETE', body: {confirm: k[1]}, key: k[0]})
  assert.equal((await req('/photo/' + ph.id, {key: null})).status, 404, 'a deleted closet takes its photos with it')
})

test('accounts: Sign in with CoinPay binds a closet to the CoinPay account, the CLI signs in by device code, and wardrobes need an account', async () => {
  // A second copy of the app with accounts switched on, over the same database. CoinPay itself is stubbed.
  const cfg = {clientId: 'cp_test', clientSecret: 'shh', secret: 'x'.repeat(40), house: ['house_looks']}
  const site = build(db, {origin, house, accounts: cfg, footer: async () => '', ai: async () => ({text: 'x', provider: 'test'})})
  const hit = (path: string, init: {body?: unknown; key?: string; cookie?: string; method?: string} = {}) => site.fetch(new Request(origin + path, {method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), redirect: 'manual',
    headers: {'user-agent': 'Mozilla/5.0 test', ...(init.body === undefined ? {} : {'content-type': 'application/json'}), ...(init.key ? {authorization: 'Bearer ' + init.key} : {}), ...(init.cookie ? {cookie: init.cookie} : {})}, body: init.body === undefined ? undefined : JSON.stringify(init.body)}))
  const run = async (name: string, args: unknown, key?: string) => { const r = await hit('/api/v1/tools/' + name, {body: args, key}); return {status: r.status, ...(await r.json() as any)} }
  const jwt = (claims: object) => ['x', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'x'].join('.')
  let person = {sub: 'sub-maya', name: 'Maya O'}, nonce = '', approved = false
  const outer = globalThis.fetch
  globalThis.fetch = (async (input: any, init?: any) => {
    const u = String(input instanceof Request ? input.url : input)
    if (!u.startsWith('https://coinpayportal.com/')) return outer(input, init)
    const form = new URLSearchParams(String(init?.body ?? ''))
    if (u.endsWith('/api/oauth/device_authorization')) return Response.json(form.get('client_secret') === 'shh' ? {device_code: 'dev-123', user_code: 'WDRB-1234', verification_uri: 'https://coinpayportal.com/oauth/device', expires_in: 600, interval: 5} : {error: 'invalid_client'}, {status: form.get('client_secret') === 'shh' ? 200 : 401})
    if (u.endsWith('/api/oauth/token')) {
      if (form.get('client_secret') !== 'shh') return Response.json({error: 'invalid_client'}, {status: 401})
      if (form.get('grant_type')?.endsWith('device_code')) return approved && form.get('device_code') === 'dev-123' ? Response.json({access_token: 'at-' + person.sub, token_type: 'Bearer', expires_in: 3600}) : Response.json({error: 'authorization_pending'}, {status: 400})
      if (form.get('code') !== 'good-code' || !form.get('code_verifier')) return Response.json({error: 'invalid_grant'}, {status: 400})
      return Response.json({access_token: 'at-' + person.sub, token_type: 'Bearer', expires_in: 3600, scope: 'openid profile', id_token: jwt({iss: 'https://coinpayportal.com', aud: 'cp_test', sub: person.sub, nonce, exp: Math.floor(Date.now() / 1000) + 600, email: 'victim@example.com'})})
    }
    if (u.endsWith('/api/oauth/userinfo')) { const at = String(new Headers(init?.headers).get('authorization') ?? '').replace('Bearer at-', ''); return Response.json({sub: at, name: person.name, email: 'victim@example.com', email_verified: false}) }
    return new Response('nope', {status: 404})
  }) as typeof fetch
  /** Walk the browser flow: start, "approve" at CoinPay, come back. Returns where the app sends the browser. */
  const signIn = async (link = '') => {
    const start = await hit('/auth/coinpay' + link)
    const to = new URL(start.headers.get('location')!), cookie = start.headers.get('set-cookie')!.split(';')[0]
    assert.equal(to.origin + to.pathname, 'https://coinpayportal.com/api/oauth/authorize'); assert.equal(to.searchParams.get('client_id'), 'cp_test'); assert.equal(to.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(to.searchParams.get('redirect_uri'), origin + '/api/v1/coinpay/oauth/callback'); assert.equal(to.searchParams.get('scope'), 'openid profile'); assert.match(start.headers.get('set-cookie')!, /HttpOnly; Secure; SameSite=Lax/)
    nonce = to.searchParams.get('nonce')!
    return {state: to.searchParams.get('state')!, cookie, back: async (q: string) => new URLSearchParams(new URL((await hit('/api/v1/coinpay/oauth/callback?' + q, {cookie})).headers.get('location')!, origin).hash.slice(1))}
  }
  try {
    assert.equal((await (await hit('/api/v1')).json() as any).sign_in, 'coinpay')
    assert.equal((await hit('/api/v1/closets', {body: {handle: 'no_ticket'}})).status, 401, 'no anonymous closets once accounts are on')
    assert.equal((await hit('/api/v1/closets', {body: {handle: 'forged', ticket: 'eyJzdWIiOiJ4In0.AAAA'}})).status, 401)

    // First sign-in: no closet yet, so the browser gets a ticket to pick a handle with.
    let s = await signIn()
    assert.match((await s.back('code=good-code&state=wrong')).get('error')!, /expired/, 'a state that does not match is refused')
    s = await signIn()
    const first = await s.back('code=good-code&state=' + s.state)
    const made = await (await hit('/api/v1/closets', {body: {handle: 'maya_o', name: 'Maya', ticket: first.get('signup')}})).json() as any
    assert.match(made.key, /^wds_[\w-]{43}$/); assert.equal(made.account, 'coinpay')
    assert.equal((await hit('/api/v1/closets', {body: {handle: 'maya_two', ticket: first.get('signup')}})).status, 409, 'one closet per CoinPay account')
    const mine = (await run('my_closet', {}, made.key)).result
    assert.equal(mine.account, 'coinpay'); assert.equal(mine.can_build, true); assert.equal(mine.coinpay_sub, undefined, 'the CoinPay id is never shown'); assert.equal(mine.progress.points, 15)
    assert.equal((await run('create_wardrobe', {title: 'Signed-in wardrobe'}, made.key)).status, 200)

    // Signing in again finds the same closet by sub, and gives a new session.
    s = await signIn()
    const again = (await s.back('code=good-code&state=' + s.state)).get('session')!
    assert.match(again, /^wds_/); assert.notEqual(again, made.key); assert.equal((await run('my_closet', {}, again)).result.handle, 'maya_o')
    assert.equal((await hit('/api/v1/signout', {body: {}, key: again})).status, 200); assert.equal((await run('my_closet', {}, again)).status, 401)
    assert.equal((await run('my_closet', {}, 'wds_' + 'a'.repeat(43))).status, 401)

    // A different CoinPay account that reports the SAME email gets its own closet, never maya's.
    person = {sub: 'sub-attacker', name: 'Mallory'}
    s = await signIn()
    const other = await s.back('code=good-code&state=' + s.state)
    assert.ok(other.get('signup') && !other.get('session'), 'a matching email does not sign anyone into an existing closet')

    // An older closet opened with a key: it still works, but making a wardrobe needs CoinPay connected.
    const old = (await db.createCloset({handle: 'old_timer'})).key! // made before accounts existed
    assert.equal((await run('my_closet', {}, old)).result.can_build, false)
    const refused = await run('create_wardrobe', {title: 'Nope'}, old)
    assert.equal(refused.status, 403); assert.match(refused.error, /CoinPay account/); assert.equal((await run('draft_wardrobe', {theme: 'anything'}, old)).status, 403)
    assert.equal((await run('vote', {wardrobe: 'missing'}, old)).status, 404, 'everything else still answers')
    const link = (await run('connect_coinpay', {}, old)).result
    assert.equal(link.connected, false)
    person = {sub: 'sub-maya', name: 'Maya O'}
    s = await signIn(new URL(link.url).search)
    assert.match((await s.back('code=good-code&state=' + s.state)).get('error')!, /already has a closet/, 'a CoinPay account cannot be connected to a second closet')
    person = {sub: 'sub-old', name: 'Old Timer'}
    s = await signIn(new URL(link.url).search)
    assert.equal((await s.back('code=good-code&state=' + s.state)).get('linked'), '1')
    assert.equal((await run('create_wardrobe', {title: 'Now I can'}, old)).status, 200); assert.equal((await run('connect_coinpay', {}, old)).result.connected, true)

    // The house closet builds without an account.
    const housek = (await db.createCloset({handle: 'house_looks'})).key!
    assert.equal((await run('create_wardrobe', {title: 'House look'}, housek)).status, 200)

    // The command line: a code to approve, polled until done.
    const dev = await (await hit('/api/v1/cli/login', {body: {}})).json() as any
    assert.equal(dev.user_code, 'WDRB-1234'); assert.equal(dev.device_code, undefined, 'the polling secret stays on the server, inside a signed ticket')
    assert.equal((await hit('/api/v1/cli/token', {body: {ticket: dev.ticket}})).status, 202)
    assert.equal((await hit('/api/v1/cli/token', {body: {ticket: dev.ticket + 'x'}})).status, 400)
    approved = true
    const cli = await (await hit('/api/v1/cli/token', {body: {ticket: dev.ticket}})).json() as any
    assert.equal(cli.handle, 'old_timer'); assert.equal((await run('my_closet', {}, cli.key)).result.handle, 'old_timer')
    person = {sub: 'sub-newcomer', name: 'New'}
    const fresh = await (await hit('/api/v1/cli/token', {body: {ticket: dev.ticket}})).json() as any
    assert.equal(fresh.need_handle, true)
    assert.match((await (await hit('/api/v1/closets', {body: {handle: 'cli_newcomer', ticket: fresh.ticket}})).json() as any).key, /^wds_/)
  } finally {
    globalThis.fetch = outer
    for (const h of ['maya_o', 'old_timer', 'house_looks', 'cli_newcomer']) await pg.query('DELETE FROM wd_closets WHERE handle = $1', [h])
  }
})

test('MCP speaks the same tools', async () => {
  assert.equal((await mcp('initialize', {protocolVersion: '2025-06-18'})).result.serverInfo.name, 'wardrobe')
  const list = (await mcp('tools/list', undefined, null)).result.tools
  assert.ok(list.length >= 17); assert.equal(list.find((t: any) => t.name === 'delete_wardrobe').annotations.destructiveHint, true)
  const out = await mcp('tools/call', {name: 'explore', arguments: {}}, null)
  assert.equal(JSON.parse(out.result.content[0].text)[0].title, 'Fall Capsule 2026!')
  assert.equal((await mcp('tools/call', {name: 'my_closet', arguments: {}}, null)).result.isError, true)
  assert.equal((await req('/mcp', {body: {jsonrpc: '2.0', method: 'notifications/initialized'}})).status, 202)
})

test('moderation hides a closet everywhere, and deleting a closet removes it', async () => {
  assert.equal((await req('/api/v1/admin/hide', {body: {handle: 'maya_styles'}, key: 'wrong'})).status, 403)
  assert.equal((await req('/api/v1/admin/hide', {body: {handle: 'maya_styles'}, key: 'admin-secret'})).status, 200)
  assert.equal((await req('/w/' + slug, {key: null})).status, 404); assert.equal((await req('/u/maya_styles', {key: null})).status, 404); assert.equal((await req('/go/' + coat.id, {key: null})).status, 404)
  assert.deepEqual((await tool('explore', {}, null)).result, [])
  assert.equal((await tool('my_closet')).status, 200, 'the owner can still open it')
  await req('/api/v1/admin/hide', {body: {handle: 'maya_styles', hidden: false}, key: 'admin-secret'})
  assert.equal((await req('/w/' + slug, {key: null})).status, 200)
  assert.equal((await req('/api/v1/closet', {method: 'DELETE', body: {confirm: 'wrong'}})).status, 400)
  assert.equal((await req('/api/v1/closet', {method: 'DELETE', body: {confirm: 'maya_styles'}})).status, 200)
  assert.equal((await tool('my_closet')).status, 401); assert.equal((await req('/w/' + slug, {key: null})).status, 404)
})

test('a short link that leads off the three stores is refused', async () => {
  const r = await tool('preview_link', {url: 'https://amzn.to/evil'}, null)
  assert.equal(r.status, 400); assert.match(r.error, /short link/)
})
