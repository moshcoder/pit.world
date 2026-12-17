import {Fault, money, uuid, CATEGORIES, VISIBILITY} from './core.ts'
import type {Seen} from './market.ts'
import type {Catalog, Product} from './catalog.ts'
import {EARN, POINTS, type Social} from './social.ts'
import type {Accounts} from './auth.ts'
import type {Db} from './db.ts'
import {parseLink, expand, isShort, lookup, buyLink, searchLinks, STORES, type Affiliates, type Parsed} from './stores.ts'

/**
 * Every action the app can take, defined once. The HTTP API, the MCP endpoint, the CLI and the web app
 * all call these by name, so they cannot drift apart.
 */
export type Closet = {id: string; handle: string; name: string; bio: string | null; link: string | null; amazon_tag: string | null; coinpay_sub?: string | null}
export type Ctx = {db: Db; social: Social; accounts?: Accounts; closet: Closet | null; origin: string; house: Affiliates; ai?: (system: string, user: string, maxTokens?: number) => Promise<{text: string; provider: string}>; similar?: (q: string) => Promise<Seen[]>; catalog?: Catalog}
export type Tool = {name: string; description: string; open?: boolean; properties: Record<string, any>; required: string[]; run: (c: Ctx, a: any) => Promise<unknown>}

const S = (description: string, extra = {}) => ({type: 'string', description, ...extra})
const N = (description: string) => ({type: 'number', description})
const me = (c: Ctx) => c.closet!.id
const WARDROBE = S('Which wardrobe: its slug (the last part of its link)')
const ITEM_FIELDS = {
  title: S('What it is, e.g. "Cropped denim jacket"'), brand: S('Brand'), price: N('Price in US dollars'), image: S('https:// address of a picture of it'),
  category: S('Kind of item', {enum: [...CATEGORIES]}), size: S('Size you picked, e.g. M or 8.5'), color: S('Color you picked'), note: S('Your styling note, e.g. "runs small, size up"'),
}

/** The curator's own Amazon tag wins; otherwise the site's. Walmart and Target links use the site's, when it has them. */
export const affiliates = (house: Affiliates, tag?: string | null): Affiliates => ({...house, amazonTag: tag || house.amazonTag})
const parse = (url: unknown): Promise<Parsed> | Parsed => typeof url === 'string' && isShort(url) ? expand(url) : parseLink(url)

export function shape(c: {origin: string}, w: any) {
  const {amazon_tag, list, id, closet, hidden, curator_bio, ...rest} = w
  return {...rest, url: `${c.origin}/w/${w.slug}`, ...(list ? {list: list.map((i: any) => ({...i, buy_url: `${c.origin}/go/${i.id}`, compare_url: `${c.origin}/compare/${i.id}`}))} : {})}
}

/** Everything a curator needs to promote one wardrobe. */
export function shareKit(origin: string, w: {slug: string; title: string; items: number; total: number; curator?: string}) {
  const url = `${origin}/w/${w.slug}`, line = `${w.title}: ${w.items} piece${w.items === 1 ? '' : 's'}${w.total ? `, ${money(w.total)} for the whole look` : ''}. Shop it here`
  const u = encodeURIComponent(url), t = encodeURIComponent(line)
  return {
    url, text: `${line}: ${url}`,
    networks: {
      x: `https://x.com/intent/post?text=${t}&url=${u}`, bluesky: `https://bsky.app/intent/compose?text=${encodeURIComponent(line + ': ' + url)}`,
      threads: `https://www.threads.net/intent/post?text=${encodeURIComponent(line + ': ' + url)}`, facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
      pinterest: `https://www.pinterest.com/pin/create/button/?url=${u}&description=${t}`, reddit: `https://www.reddit.com/submit?url=${u}&title=${encodeURIComponent(w.title)}`,
      whatsapp: `https://wa.me/?text=${encodeURIComponent(line + ': ' + url)}`, email: `mailto:?subject=${encodeURIComponent(w.title)}&body=${encodeURIComponent(line + ': ' + url)}`,
    },
    embed: `<iframe src="${origin}/embed/${w.slug}" title="${w.title.replace(/"/g, '&quot;')}" loading="lazy" style="width:100%;max-width:720px;height:520px;border:0"></iframe>`,
    bio_link: url, tip: 'Put the link in your bio, pin it, or paste the embed code into a blog post. Every Buy button is counted, so stats shows which pieces people want.',
  }
}

/** What a product page says about itself: from the store's data API when the site has a key for that store, else one link-preview request. */
async function details(c: Ctx, p: Parsed) {
  if (c.catalog?.has(p.store)) { const d = await c.catalog.product(p); if (d) return {title: d.title, image: d.image, price: d.price, currency: d.currency, brand: d.brand} }
  return lookup(p)
}
/** Where accounts are on, making a wardrobe takes a closet signed in with CoinPay. Older key-only closets connect one first. */
const canBuild = (c: Ctx) => !c.accounts || Boolean(c.closet!.coinpay_sub) || c.accounts.exempt(c.closet!.handle)
function needAccount(c: Ctx) {
  if (!canBuild(c)) throw new Fault(403, `Making a wardrobe needs a CoinPay account. Open ${c.origin}/closet and press Connect CoinPay (or run "wardrobe login"). Your closet, votes and points stay as they are.`)
}
/** Points for a new piece, and for the wardrobe itself the first time it is public with five pieces. */
async function pieceAdded(c: Ctx, closet: string, wardrobe: string, item: string) {
  let earned = await c.social.award(closet, 'piece', item)
  const w = await c.db.mine(closet, wardrobe)
  if (w.visibility === 'public' && w.items >= 5) earned += await c.social.award(closet, 'wardrobe', w.id)
  return earned
}
const STORE_IDS = Object.keys(STORES) as (keyof typeof STORES)[]
export const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null
async function addIdea(c: Ctx, wardrobe: unknown, a: any) {
  if (!STORE_IDS.includes(a.store)) throw new Fault(400, 'store must be amazon, walmart or target.')
  const q = typeof a.search === 'string' && a.search.trim() ? a.search.trim() : typeof a.title === 'string' ? a.title.trim() : ''
  if (!q || q.length > 120) throw new Fault(400, 'Give the idea a title of up to 120 characters.')
  const item = await c.db.addIdea(c.closet!.id, wardrobe, {store: a.store, url: STORES[a.store as keyof typeof STORES].search(q), title: a.title, category: a.category, color: a.color, note: a.note, swatch: hex(a.swatch)})
  return {...item, buy_url: `${c.origin}/go/${item.id}`, earned: await pieceAdded(c, c.closet!.id, String(wardrobe), item.id)}
}

/** Read the model's JSON even when it wraps it in prose or a code fence. */
function draftOf(text: string, want: number) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}')
  let d: any; try { d = JSON.parse(text.slice(a, b + 1)) } catch { return null }
  const str = (v: unknown, max: number) => typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : undefined
  const pieces = (Array.isArray(d?.pieces) ? d.pieces : []).map((p: any) => ({title: str(p?.title, 80), category: (CATEGORIES as readonly string[]).includes(p?.category) ? p.category : 'other',
    color: str(p?.color, 30), swatch: hex(p?.hex), search: str(p?.search, 80), note: str(p?.note, 160)})).filter((p: any) => p.title).slice(0, want)
  return pieces.length >= 3 ? {title: str(d.title, 70), description: str(d.description, 300), pieces} : null
}

/** Words a store search does well with: the start of the title, without sizes in brackets or a trailing list. */
export const searchWords = (title: string) => title.split(/[,(|]/)[0].trim().split(/\s+/).slice(0, 9).join(' ').slice(0, 90)

/** Where a piece can be bought and for how much, from prices that are real: the curator's, and stores that state theirs. */
export async function compare(c: Ctx, id: unknown) {
  const i = await c.db.publicItem(uuid(id, 'item_id'))
  if (!i) throw new Fault(404, 'No such piece, or its wardrobe is private.')
  const q = searchWords(i.title)
  const listed = [...(i.kind === 'idea' ? [] : [{store: i.store, price: i.price, url: `${c.origin}/go/${i.id}`, first: true}]), ...i.offers.map((o: any) => ({store: o.store, price: o.price, url: `${c.origin}/go/${i.id}?o=${o.id}`, first: false}))]
    .map(o => ({...o, name: STORES[o.store as keyof typeof STORES]?.name ?? o.store})).sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))
  const priced = listed.filter(o => o.price != null)
  return {
    item: {id: i.id, title: i.title, brand: i.brand, image: i.image, swatch: i.swatch, kind: i.kind, currency: i.currency, wardrobe: i.slug, wardrobe_title: i.wardrobe_title, handle: i.handle, url: `${c.origin}/compare/${i.id}`},
    cheapest: priced[0] ?? null, saving: priced.length > 1 ? Math.round((priced.at(-1)!.price - priced[0].price) * 100) / 100 : 0, listed,
    searches: STORE_IDS.map(s => ({store: s, name: STORES[s].name, url: `${c.origin}/go/${i.id}?s=${s}`})),
    similar: c.similar ? await c.similar(q).catch(() => []) : [],
    note: 'Listed prices are what the curator saw when adding each store; similar items are other products with a price the seller states on its own page, not the same piece. Check the store for the current price.',
  }
}

/** Wardrobes the AI is still filling in, by id, with when it started. */
const drafting = new Map<string, number>()
const isDrafting = (id: string) => { const t = drafting.get(id); if (t && Date.now() - t > 6e5) drafting.delete(id); return drafting.has(id) }

/** Find a real product for each idea piece of a wardrobe. Started here, finished in the background (searches take seconds each). */
export async function matchProducts(c: Ctx, closet: string, wardrobe: string) {
  const live = c.catalog?.stores() ?? []
  if (!live.length) throw new Fault(503, 'Product search is not switched on for any store yet, so there is nothing to match against.')
  const ideas = (await c.db.items(wardrobe)).filter((i: any) => i.kind === 'idea')
  if (!ideas.length) return {started: false, ideas: 0, note: 'This wardrobe has no idea pieces left.'}
  if (isDrafting(wardrobe)) return {started: false, ideas: ideas.length, note: 'Already working on this wardrobe.'}
  // Who the wardrobe is for, read from its name and description, so "navy suit trousers" does not match a women's item.
  const about = await c.db.mine(closet, wardrobe), said = `${about.title} ${about.description ?? ''}`.toLowerCase()
  const who = /\bwomen|\bladies|\bher\b|\bbridesmaid|\bgirl/.test(said) ? "women's" : /\bmen\b|\bmen'?s\b|\bmens\b|\bhis\b|\bgroom|\bguys?\b/.test(said) ? "men's" : ''
  drafting.set(wardrobe, Date.now())
  void (async () => {
    const used = new Set<string>()
    try {
      for (const [n, i] of ideas.entries()) {
        // Ask the piece's own store when we can, else spread the pieces over the stores we can ask.
        const store = live.includes(i.store) ? i.store : live[n % live.length]
        const plain = `${i.color && !i.title.toLowerCase().includes(String(i.color).toLowerCase()) ? i.color + ' ' : ''}${i.title}`
        const words = who && !/\b(wo)?men'?s?\b/i.test(plain) ? `${who} ${plain}` : plain
        const found = ((await c.catalog!.search(store, words, 45000)) ?? []).find(x => x.image && x.price && !used.has(x.url))
        if (!found) continue
        used.add(found.url)
        await c.db.upgradeIdea(closet, i.id, parseLink(found.url), found).catch(e => console.error('match failed', e))
      }
    } finally { drafting.delete(wardrobe) }
  })()
  return {started: true, ideas: ideas.length, next: 'Read the wardrobe again with show_wardrobe until drafting is false.'}
}


export const tools: Tool[] = [
  {
    name: 'explore', open: true, description: 'Public wardrobes other people have put together, newest first. Each has a link to its shop page.',
    properties: {q: S('Words to look for in titles, curators, items or brands, e.g. "capsule" or "levi"'), sort: S('hot (votes and comments, fresher first), top (most votes), newest (default) or popular (most viewed)', {enum: ['hot', 'top', 'newest', 'popular']}), limit: N('How many, up to 200')}, required: [],
    run: async (c, a) => (await c.db.explore(a)).map(w => shape(c, w)),
  },
  {
    name: 'get_wardrobe', open: true, description: 'One public wardrobe with every item: title, store, price, picture and its buy link.',
    properties: {wardrobe: WARDROBE}, required: ['wardrobe'],
    run: async (c, a) => {
      const w = typeof a.wardrobe === 'string' ? await c.db.publicWardrobe(a.wardrobe.trim().toLowerCase().split('/').pop()!) : null
      if (!w) throw new Fault(404, 'No public wardrobe with that slug.')
      return {...shape(c, w), photos: (await c.social.photos(w.id)).map(p => ({...p, url: c.origin + p.path})), comments: await c.social.comments(w.id)}
    },
  },
  {
    name: 'find_clothes', open: true, description: 'Search links for a piece of clothing at Amazon, Walmart, Target and eBay. Open one, pick the item you like, then add its product link with add_item.',
    properties: {q: S('What to look for, e.g. "women\'s black ankle boots"')}, required: ['q'],
    run: async (c, a) => {
      if (typeof a.q !== 'string' || !a.q.trim() || a.q.length > 120) throw new Fault(400, 'Say what to look for, in up to 120 characters.')
      return {q: a.q.trim(), stores: searchLinks(a.q.trim(), affiliates(c.house, c.closet?.amazon_tag)), next: 'Open a store, choose an item, and pass its product page link to add_item.'}
    },
  },
  {
    name: 'search_products', description: 'Search the stores for real products, with photo, price and link, to add to a wardrobe with add_item. Only stores the site has a product-data key for are searched (see "available"); when "pending" lists a store, its answer is still coming: call again in a few seconds. With no store available, use find_clothes for search links instead.',
    properties: {q: S('What to look for, e.g. "women\'s camel wool coat"'), store: S('Only this store', {enum: ['amazon', 'walmart', 'target', 'ebay']})}, required: ['q'],
    run: async (c, a) => {
      if (typeof a.q !== 'string' || !a.q.trim() || a.q.length > 120) throw new Fault(400, 'Say what to look for, in up to 120 characters.')
      if (a.store && !STORE_IDS.includes(a.store)) throw new Fault(400, 'store must be amazon, walmart, target or ebay.')
      const available = c.catalog?.stores() ?? [], ask = available.filter(s => !a.store || s === a.store)
      const answers = await Promise.all(ask.map(s => c.catalog!.search(s, a.q)))
      return {q: a.q.trim(), available, pending: ask.filter((_, i) => answers[i] === undefined), results: answers.flatMap(r => r ?? []),
        note: available.length ? undefined : 'Product search is not switched on for any store yet. Use find_clothes for search links, then add_item with the product link.'}
    },
  },
  {
    name: 'preview_link', open: true, description: 'Check a product link from Amazon, Walmart, Target or eBay before adding it: which store, its clean address, and the title, price and picture when the store lets us read them.',
    properties: {url: S('The product page link')}, required: ['url'],
    run: async (c, a) => {
      const p = await parse(a.url), d = await details(c, p)
      return {...p, store_name: STORES[p.store].name, details: d, note: d ? undefined : `${STORES[p.store].name} did not let us read this page. Type the title and price yourself, or use the "Add to Wardrobe" browser button on the product page.`}
    },
  },
  {
    name: 'compare_prices', open: true, description: 'Compare prices for one piece: every store the curator listed it at with the price they saw (cheapest first), a search for it at Amazon, Walmart, Target and eBay, and similar items from other stores that state a price.',
    properties: {item_id: S('The item id (from get_wardrobe)')}, required: ['item_id'], run: (c, a) => compare(c, a.item_id),
  },
  {
    name: 'my_closet', description: 'Your closet: profile, every wardrobe with its item count and total price, and how many views and buy clicks you have had.',
    properties: {}, required: [],
    run: async c => {
      const {id, coinpay_sub, ...profile} = c.closet!
      const day = await c.social.checkIn(me(c))
      return {...profile, account: coinpay_sub ? 'coinpay' : 'key', can_build: canBuild(c), url: `${c.origin}/u/${c.closet!.handle}`, progress: {...(await c.social.progress(me(c), day.streak)), earned_today: day.earned}, stats: await c.db.stats(me(c)), wardrobes: (await c.db.wardrobes(me(c))).map(w => shape(c, w))}
    },
  },
  {
    name: 'update_closet', description: 'Change your public profile. Send only what changes; an empty value clears a field.',
    properties: {name: S('Display name'), bio: S('A line about your style, up to 300 characters'), link: S('Your own https:// link (site or social profile)'),
      amazon_tag: S('Your Amazon Associates tracking ID, e.g. yourname-20. With it, Amazon buy links on your wardrobes carry your tag and you earn the commission.')}, required: [],
    run: async (c, a) => { const {id, coinpay_sub, ...row} = await c.db.updateCloset(me(c), a); return row },
  },
  {
    name: 'list_wardrobes', description: 'Your wardrobes, most recently changed first.', properties: {}, required: [],
    run: async c => (await c.db.wardrobes(me(c))).map(w => shape(c, w)),
  },
  {
    name: 'create_wardrobe', description: 'Start a wardrobe: a named collection of clothes people can shop, e.g. "Fall capsule" or "Wedding guest under $150".',
    properties: {title: S('Its name, up to 80 characters'), description: S('What it is for, up to 600 characters'), visibility: S('public (listed on Explore), unlisted (only people with the link) or private (only you). Default public.', {enum: [...VISIBILITY]})}, required: ['title'],
    run: async (c, a) => { needAccount(c); return shape(c, await c.db.createWardrobe(me(c), a)) },
  },
  {
    name: 'update_wardrobe', description: 'Rename a wardrobe, change its description, or change who can see it.',
    properties: {wardrobe: WARDROBE, title: S('New name'), description: S('New description; empty clears it'), visibility: S('public, unlisted or private', {enum: [...VISIBILITY]})}, required: ['wardrobe'],
    run: async (c, {wardrobe, ...rest}) => shape(c, await c.db.updateWardrobe(me(c), wardrobe, rest)),
  },
  {
    name: 'delete_wardrobe', description: 'Delete a wardrobe and every item in it for good. Its public page stops working.',
    properties: {wardrobe: WARDROBE}, required: ['wardrobe'], run: (c, a) => c.db.deleteWardrobe(me(c), a.wardrobe),
  },
  {
    name: 'show_wardrobe', description: 'One of your wardrobes with every item, including private ones.',
    properties: {wardrobe: WARDROBE}, required: ['wardrobe'],
    run: async (c, a) => { const w = await c.db.mine(me(c), a.wardrobe); return {...shape(c, {...w, list: await c.db.items(w.id)}), photos: await c.social.photos(w.id), comments: await c.social.comments(w.id), drafting: isDrafting(w.id)} },
  },
  {
    name: 'add_item', description: 'Add a piece of clothing to a wardrobe from its product page link at Amazon, Walmart, Target or eBay. The title, price and picture are read from the store when it allows; anything you pass wins.',
    properties: {wardrobe: WARDROBE, url: S('The product page link (a store app\'s share text works too)'), ...ITEM_FIELDS}, required: ['wardrobe', 'url'],
    run: async (c, {wardrobe, url, ...given}) => {
      const p = await parse(url)
      // Only ask the store when something is missing.
      const d = given.title && given.image && given.price !== undefined ? null : await details(c, p)
      const item = await c.db.addItem(me(c), wardrobe, p, {title: d?.title, brand: d?.brand, price: d?.price, image: d?.image, currency: d?.currency, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined && v !== ''))})
      return {...item, buy_url: `${c.origin}/go/${item.id}`, missing: ['image', 'price'].filter(k => item[k] == null), earned: await pieceAdded(c, me(c), wardrobe, item.id)}
    },
  },
  {
    name: 'add_idea', description: 'Add a piece as an idea rather than an exact product: it shows a color swatch and opens a search for it at the store. Use it to sketch a wardrobe first; add exact products with add_item when you have chosen them.',
    properties: {wardrobe: WARDROBE, title: S('What the piece is, e.g. "Camel wool wrap coat"'), store: S('Where its search opens', {enum: ['amazon', 'walmart', 'target']}), search: S('Store search words; the title when left out'),
      category: S('Kind of item', {enum: [...CATEGORIES]}), color: S('Color name'), swatch: S('The color as #rrggbb, shown in place of a photo'), note: S('Styling note')}, required: ['wardrobe', 'title', 'store'],
    run: (c, {wardrobe, ...a}) => addIdea(c, wardrobe, a),
  },
  {
    name: 'draft_wardrobe', description: 'Have the AI start a wardrobe from a theme, e.g. "fall office capsule" or "beach wedding guest". It names the wardrobe and adds pieces as ideas (a color swatch and a store search each, spread over Amazon, Walmart, Target and eBay). No products, brands or prices are invented. Edit it afterwards like any wardrobe.',
    properties: {theme: S('What the wardrobe is for, up to 120 characters'), who: S('Who it is for', {enum: ['women', 'men', 'anyone']}), vibe: S('The style', {enum: ['low-key', 'stand-out', 'classic', 'sporty', 'streetwear']}),
      budget: S('How much to spend', {enum: ['thrifty', 'mid-range', 'splurge']}), pieces: N('How many pieces, 4 to 12; default 8'), visibility: S('public (default), unlisted or private', {enum: [...VISIBILITY]})}, required: ['theme'],
    run: async (c, a) => {
      if (typeof a.theme !== 'string' || !a.theme.trim() || a.theme.length > 120) throw new Fault(400, 'Say what the wardrobe is for, in up to 120 characters.')
      needAccount(c)
      if (!c.ai) throw new Fault(503, 'The AI stylist is not available right now. Start the wardrobe yourself with create_wardrobe.')
      const want = Math.min(Math.max(Math.round(Number(a.pieces)) || 8, 4), 12)
      // The model takes longer than the proxies in front of the app allow one request, so the wardrobe is made
      // now and filled in the background. Callers read it again (show_wardrobe) until drafting is false.
      for (const [k, values] of [['who', ['women', 'men', 'anyone']], ['vibe', ['low-key', 'stand-out', 'classic', 'sporty', 'streetwear']], ['budget', ['thrifty', 'mid-range', 'splurge']]] as const)
        if (a[k] !== undefined && a[k] !== '' && !(values as readonly string[]).includes(a[k])) throw new Fault(400, `${k} must be one of: ${values.join(', ')}.`)
      const brief = [a.who && a.who !== 'anyone' ? `For ${a.who}.` : '', a.vibe ? `Style: ${{'low-key': 'low key, understated, nothing loud', 'stand-out': 'bold pieces that stand out', classic: 'classic and timeless', sporty: 'sporty and athletic', streetwear: 'streetwear'}[a.vibe as string]}.` : '',
        a.budget ? `Budget: ${{thrifty: 'thrifty, basics that are usually cheap', 'mid-range': 'mid-range', splurge: 'worth spending on, premium materials'}[a.budget as string]}.` : ''].filter(Boolean).join(' ')
      const theme = a.theme.trim(), ai = c.ai, closet = me(c)
      const w = await c.db.createWardrobe(closet, {title: theme.slice(0, 70), description: 'The AI stylist is drafting this wardrobe…', visibility: a.visibility})
      drafting.set(w.id, Date.now())
      void (async () => {
        try {
          let d = null
          for (let attempt = 0; attempt < 2 && !d; attempt++) {
            try {
              const r = await ai(`You are a fashion stylist. Answer with one JSON object and nothing else, in this shape: {"title": "name of the wardrobe, up to 50 characters", "description": "one sentence on what it is for", "pieces": [{"title": "plain name of one garment or accessory, up to 50 characters", "category": "one of ${CATEGORIES.join(', ')}", "color": "color name", "hex": "#rrggbb of that color", "search": "3 to 6 words to search a store for it, with women's or men's when it matters", "note": "one short styling tip"}]}. Give exactly ${want} pieces that can be worn together as several outfits. Never name a brand, a store or a price.`, `Theme: ${theme}${brief ? '\n' + brief : ''}`, 1400)
              d = draftOf(r.text, want)
            } catch (e) { console.error('draft failed', e) }
          }
          // Nothing usable: remove the empty wardrobe, so the caller's next read says so (404).
          if (!d) { await c.db.deleteWardrobe(closet, w.id); return }
          let n = 0
          const live = c.catalog?.stores() ?? []
          const used = new Set<string>() // one product per piece: a second piece that finds the same thing stays an idea
          for (const p of d.pieces) {
            const store = STORE_IDS[n % STORE_IDS.length]
            try {
              // With a product-data key the piece becomes a real product with a photo and a price; otherwise it stays an idea.
              const from = live.length ? (live.includes(store) ? store : live[n % live.length]) : null
              const found: Product | undefined = from ? ((await c.catalog!.search(from, p.search ?? p.title, 45000)) ?? []).find(x => x.image && x.price && !used.has(x.url)) : undefined
              if (found) used.add(found.url)
              if (found) await c.db.addItem(closet, w.id, parseLink(found.url), {title: found.title, price: found.price, image: found.image, brand: found.brand, currency: found.currency, category: p.category, color: p.color, note: p.note})
              else await addIdea(c, w.id, {...p, store})
              n++
            } catch (e) { if (!(e instanceof Fault)) throw e }
          }
          await c.db.updateWardrobe(closet, w.id, {title: d.title ?? theme.slice(0, 70), description: d.description ?? ''})
        } catch (e) { console.error('draft failed', e) } finally { drafting.delete(w.id) }
      })()
      return {...shape(c, w), drafting: true, next: 'The pieces arrive within a minute or two. Read the wardrobe again with show_wardrobe until drafting is false. If the AI fails, the wardrobe is removed.'}
    },
  },
  {
    name: 'match_products', description: 'Swap the idea pieces of a wardrobe for real products with photos and prices, found by searching the stores the site has product data for. Runs in the background: read the wardrobe again with show_wardrobe until drafting is false. Pieces with no good match stay ideas.',
    properties: {wardrobe: WARDROBE}, required: ['wardrobe'],
    run: async (c, a) => {
      const w = await c.db.mine(me(c), a.wardrobe)
      return matchProducts(c, me(c), w.id)
    },
  },
  {
    name: 'update_item', description: 'Change an item: its title, price, picture, category, size, color, note or place in the list (position 1 is first).',
    properties: {item_id: S('The item id'), ...ITEM_FIELDS, position: N('Place in the wardrobe; 1 is first')}, required: ['item_id'],
    run: (c, {item_id, ...rest}) => c.db.updateItem(me(c), item_id, rest),
  },
  {
    name: 'add_store', description: 'List the same piece at another store, with the price you saw there, so shoppers can compare. Paste that store\'s product page link (Amazon, Walmart, Target or eBay).',
    properties: {item_id: S('The item id'), url: S('The product page link at the other store'), price: N('Price there in US dollars')}, required: ['item_id', 'url'],
    run: async (c, a) => { const o = await c.db.addOffer(me(c), a.item_id, await parse(a.url), a.price); return {...o, earned: await c.social.award(me(c), 'store', o.item_id)} },
  },
  {
    name: 'remove_store', description: 'Take one of the other stores off a piece.', properties: {offer_id: S('The id of the store link, from show_wardrobe (offers)')}, required: ['offer_id'],
    run: (c, a) => c.db.removeOffer(me(c), a.offer_id),
  },
  {
    name: 'reorder_items', description: 'Put the items of a wardrobe in a new order.',
    properties: {wardrobe: WARDROBE, item_ids: {type: 'array', items: {type: 'string'}, description: 'Item ids, first to last'}}, required: ['wardrobe', 'item_ids'],
    run: (c, a) => c.db.reorder(me(c), a.wardrobe, a.item_ids),
  },
  {
    name: 'remove_item', description: 'Take an item out of its wardrobe.', properties: {item_id: S('The item id')}, required: ['item_id'],
    run: (c, a) => c.db.removeItem(me(c), a.item_id),
  },
  {
    name: 'share_kit', description: 'Everything to promote a wardrobe: its link, ready-made share links for X, Bluesky, Threads, Facebook, Pinterest, Reddit, WhatsApp and email, and embed code for a blog.',
    properties: {wardrobe: WARDROBE}, required: ['wardrobe'],
    run: async (c, a) => {
      const w = await c.db.mine(me(c), a.wardrobe)
      if (w.visibility === 'private') throw new Fault(409, 'This wardrobe is private, so nobody else can open it. Make it public or unlisted first with update_wardrobe.')
      return shareKit(c.origin, w)
    },
  },
  {
    name: 'write_caption', description: 'Draft a short caption for posting a wardrobe on social media, written from its items. A starting point to edit, not a final word.',
    properties: {wardrobe: WARDROBE, tone: S('How it should sound, e.g. casual, minimal, playful, luxe. Default casual.')}, required: ['wardrobe'],
    run: async (c, a) => {
      const w = await c.db.mine(me(c), a.wardrobe), list = await c.db.items(w.id)
      if (!list.length) throw new Fault(409, 'Add a few items first, so there is something to write about.')
      const url = `${c.origin}/w/${w.slug}`
      const plain = `${w.title}. ${list.length} piece${list.length === 1 ? '' : 's'}${w.total ? `, ${money(w.total)} all in` : ''}: ${list.slice(0, 4).map(i => i.title.split(/[,(|]/)[0].trim().toLowerCase()).join(', ')}${list.length > 4 ? ' and more' : ''}.`
      const tone = typeof a.tone === 'string' && a.tone.length <= 40 ? a.tone : 'casual'
      if (c.ai) {
        try {
          const r = await c.ai(`You write social media captions for outfit posts. Write one caption of at most 45 words in a ${tone} tone. Mention two or three of the pieces by what they are, not by long product names. Do not invent prices, discounts, fabrics or claims that are not in the facts. No hashtags, no emojis, no quotation marks, no link. Answer with the caption only.`,
            JSON.stringify({wardrobe: w.title, about: w.description, total_usd: w.total || undefined, pieces: list.slice(0, 20).map(i => ({what: i.title.slice(0, 90), brand: i.brand, category: i.category, color: i.color, note: i.note}))}), 160)
          const caption = r.text.trim().replace(/^["'“]+|["'”]+$/g, '').replace(/\s+/g, ' ').slice(0, 400)
          if (caption.length > 20) return {caption: `${caption} ${url}`, written_by: r.provider, url}
        } catch { /* fall back to the plain line */ }
      }
      return {caption: `${plain} ${url}`, written_by: 'template', url}
    },
  },
  {
    name: 'vote', description: 'Vote for a wardrobe you like, or take your vote back (calling it again undoes it). One vote per wardrobe, and not for your own. Votes decide the ranking on Explore and the leaderboard.',
    properties: {wardrobe: WARDROBE}, required: ['wardrobe'], run: (c, a) => c.social.vote(me(c), a.wardrobe),
  },
  {
    name: 'my_vote', description: 'Whether you have voted for a wardrobe.', properties: {wardrobe: WARDROBE}, required: ['wardrobe'],
    run: async (c, a) => { const w = typeof a.wardrobe === 'string' ? await c.db.publicWardrobe(a.wardrobe.trim().toLowerCase()) : null; if (!w) throw new Fault(404, 'No public wardrobe with that slug.'); return {voted: await c.social.voted(me(c), w.id), votes: w.votes, yours: w.closet === me(c)} },
  },
  {
    name: 'comment', description: 'Leave a comment on a public wardrobe, up to 500 characters. It shows your handle.',
    properties: {wardrobe: WARDROBE, text: S('What you want to say')}, required: ['wardrobe', 'text'],
    run: async (c, a) => ({...(await c.social.comment(me(c), a.wardrobe, a.text)), handle: c.closet!.handle, name: c.closet!.name}),
  },
  {
    name: 'delete_comment', description: 'Delete a comment you wrote, or any comment on your own wardrobe.', properties: {comment_id: S('The comment id')}, required: ['comment_id'],
    run: (c, a) => c.social.deleteComment(me(c), a.comment_id),
  },
  {
    name: 'add_photo', description: 'Add a photo: an outfit photo on a wardrobe (shown at the top of its page, up to 8), or the picture of one piece when item_id is given. Send a JPEG, PNG or WebP as a data: link, under 450 KB.',
    properties: {wardrobe: WARDROBE, data: S('The picture as a data:image/jpeg;base64,… link'), item_id: S('Use the photo as this piece\'s picture instead')}, required: ['wardrobe', 'data'],
    run: async (c, a) => {
      const w = await c.db.mine(me(c), a.wardrobe)
      const p = await c.social.addPhoto(me(c), a.item_id ? null : w.id, a.data)
      if (a.item_id) await c.db.updateItem(me(c), a.item_id, {image: c.origin + p.path})
      return {...p, url: c.origin + p.path}
    },
  },
  {
    name: 'remove_photo', description: 'Remove one of your photos.', properties: {photo_id: S('The photo id')}, required: ['photo_id'], run: (c, a) => c.social.removePhoto(me(c), a.photo_id),
  },
  {
    name: 'shared', description: 'Tell the site you shared a wardrobe on a network, to earn the share points (once per wardrobe per network).',
    properties: {wardrobe: WARDROBE, network: S('Where', {enum: ['x', 'bluesky', 'threads', 'facebook', 'pinterest', 'reddit', 'whatsapp', 'email', 'link', 'embed']})}, required: ['wardrobe', 'network'],
    run: async (c, a) => {
      if (!['x', 'bluesky', 'threads', 'facebook', 'pinterest', 'reddit', 'whatsapp', 'email', 'link', 'embed'].includes(a.network)) throw new Fault(400, 'Unknown network.')
      const w = await c.db.mine(me(c), a.wardrobe)
      if (w.visibility === 'private') throw new Fault(409, 'This wardrobe is private.')
      return {earned: await c.social.award(me(c), 'share', `${w.id}:${a.network}`)}
    },
  },
  {
    name: 'my_progress', description: 'Your points, level, what the next level needs, your streak, rank and badges (earned and still to earn), and what earns points.',
    properties: {}, required: [], run: async c => ({...(await c.social.progress(me(c), (await c.social.checkIn(me(c))).streak)), earn: EARN.map(([k, how]) => ({points: POINTS[k], how}))}),
  },
  {
    name: 'leaderboard', open: true, description: 'Who is on top: curators by points and wardrobes by votes, this week or all time.',
    properties: {period: S('week (default) or all', {enum: ['week', 'all']})}, required: [], run: (c, a) => c.social.leaderboard(a.period),
  },
  {
    name: 'connect_coinpay', description: 'For a closet that was opened with a key: get the link that connects it to your CoinPay account. Open the link in a browser and approve; after that you sign in with CoinPay and can make wardrobes.',
    properties: {}, required: [],
    run: async c => {
      if (!c.accounts) throw new Fault(404, 'CoinPay sign-in is not switched on here.')
      if (c.closet!.coinpay_sub) return {connected: true}
      return {connected: false, url: c.accounts.linkUrl(me(c)), expires_in: 900}
    },
  },
  {
    name: 'stats', description: 'How your wardrobes are doing: page views, buy clicks, and the items people click most.', properties: {}, required: [],
    run: c => c.db.stats(me(c)),
  },
]

const byName = new Map(tools.map(t => [t.name, t]))
export const READ_ONLY = /^(leaderboard|my_progress|my_vote|search_products|compare_prices|explore|get_wardrobe|find_clothes|preview_link|my_closet|list_wardrobes|show_wardrobe|share_kit|write_caption|stats)$/
export const describe = () => tools.map(t => ({name: t.name, description: t.description, needsKey: !t.open, inputSchema: {type: 'object', properties: t.properties, required: t.required, additionalProperties: false}}))

export async function call(c: Ctx, name: unknown, args: unknown) {
  const t = typeof name === 'string' ? byName.get(name) : undefined
  if (!t) throw new Fault(404, `No tool named "${String(name).slice(0, 60)}". See /api/v1/tools.`)
  if (!t.open && !c.closet) throw new Fault(401, 'This needs your closet key as a Bearer token. Make a closet at ' + c.origin + '/closet.')
  const a = args ?? {}
  if (typeof a !== 'object' || Array.isArray(a)) throw new Fault(400, 'Arguments must be a JSON object.')
  for (const k of Object.keys(a)) if (!(k in t.properties)) throw new Fault(400, `${t.name} does not take "${k.slice(0, 40)}". It takes: ${Object.keys(t.properties).join(', ') || 'nothing'}.`)
  for (const k of t.required) if ((a as any)[k] === undefined || (a as any)[k] === null || (a as any)[k] === '') throw new Fault(400, `${t.name} needs ${k}.`)
  return t.run(c, a)
}
