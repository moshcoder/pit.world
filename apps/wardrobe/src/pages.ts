import {esc, money, NAME} from './core.ts'
import {STORES, buyLink, type Affiliates, type StoreId} from './stores.ts'
import {shareKit} from './tools.ts'
import {EARN, POINTS, LEVELS, BADGES} from './social.ts'

/** Pages people and search engines read. Everything a person typed goes through esc(). */
type Shell = {title: string; description: string; body: string; footer: string; canonical?: string; image?: string; noindex?: boolean; active?: string; scripts?: string[]; head?: string; bare?: boolean}
const HANGER = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9.2V8a2.2 2.2 0 1 0-2.2-2.2"/><path d="M12 9.2 3.4 15.4a1.4 1.4 0 0 0 .8 2.6h15.6a1.4 1.4 0 0 0 .8-2.6L12 9.2Z"/></svg>'

export function shell(o: Shell) {
  const nav = [['explore', '/explore', 'Explore'], ['leaderboard', '/leaderboard', 'Leaderboard'], ['help', '/help', 'How it works']]
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(o.title)}</title><meta name="description" content="${esc(o.description)}"><meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(o.description)}"><meta property="og:site_name" content="${NAME}"><meta property="og:type" content="website">${o.canonical ? `<meta property="og:url" content="${esc(o.canonical)}"><link rel="canonical" href="${esc(o.canonical)}">` : ''}${o.image ? `<meta property="og:image" content="${esc(o.image)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(o.image)}">` : '<meta name="twitter:card" content="summary">'}<meta name="robots" content="${o.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}">
<link rel="stylesheet" href="/vendor/css/profullstack.css"><link rel="stylesheet" href="/vendor/modern/modern.css"><link rel="stylesheet" href="/style.css"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-192.png"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#1d1a17">${o.head ?? ''}</head>
<body${o.bare ? ' class="bare"' : ''}>${o.bare ? '' : `<header class="stuck-header"><div class="stuck-header-bar"><div class="container cluster" data-justify="between">
<a class="brand" href="/" aria-label="${NAME} home">${HANGER}<span>${NAME}</span></a>
<nav aria-label="Main navigation"><ul class="cluster" role="list">${nav.map(([k, href, label]) => `<li><a href="${href}"${o.active === k ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}<li><a class="button" data-size="sm" href="/closet"${o.active === 'closet' ? ' aria-current="page"' : ''}>My closet</a></li></ul></nav>
</div></div></header>`}
${o.body}${o.bare ? '' : o.footer}<script src="/site.js" defer></script>${(o.scripts ?? []).map(s => `<script src="${s}" defer></script>`).join('')}${o.bare ? '' : '<script src="https://crawlproof.com/stats.js" defer></script>'}</body></html>`
}

const img = (src: string, alt = '') => `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
/** A block of the piece's color, standing in for a photo. The hanger on it is light or dark, whichever shows. */
const swatch = (hexColor: string, mark = true) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hexColor)
  if (!m) return `<span class="noimg">${HANGER}</span>`
  const light = (parseInt(m[1], 16) * 299 + parseInt(m[2], 16) * 587 + parseInt(m[3], 16) * 114) / 1000 > 150
  return `<span class="noimg sw" style="background:${esc(hexColor)};color:${light ? 'rgb(0 0 0 / 35%)' : 'rgb(255 255 255 / 55%)'}">${mark ? HANGER : ''}</span>`
}
const pieces = (n: number) => `${n} piece${n === 1 ? '' : 's'}`
const ld = (v: unknown) => `<script type="application/ld+json">${JSON.stringify(v).replace(/</g, '\\u003c')}</script>`

/** A wardrobe in a grid: a collage of its first pictures, its name, who made it, and what it costs. */
function wardrobeCard(w: any) {
  const shots: string[] = (w.covers ?? '').split(' ').filter(Boolean)
  return `<li class="subgrid-card look"><a class="collage squircle" data-n="${shots.length}" href="/w/${esc(w.slug)}" tabindex="-1" aria-hidden="true">${shots.length ? shots.map(s => s.startsWith('#') ? swatch(s, shots.length === 1) : img(s)).join('') : `<span class="noimg">${HANGER}</span>`}</a>
<h3><a href="/w/${esc(w.slug)}">${esc(w.title)}</a></h3>
<p class="muted small">${w.handle ? `<a href="/u/${esc(w.handle)}">@${esc(w.handle)}</a> · ` : ''}${pieces(w.items)}${w.total ? ` · ${money(w.total)}` : ''}${w.votes ? ` · <span class="votes" title="Votes">▲ ${w.votes}</span>` : ''}</p></li>`
}
export const wardrobeGrid = (list: any[]) => `<ul class="subgrid-cards looks" role="list" style="--card-rows:3">${list.map(wardrobeCard).join('')}</ul>`

/** The lowest price the curator listed for a piece across stores, when another store beats the first one. */
function lowest(i: any) {
  const priced = [{store: i.store, price: i.price}, ...(i.offers ?? [])].filter(o => o.price != null).sort((a, b) => a.price - b.price)
  return priced.length > 1 && i.price != null && priced[0].price < i.price ? priced[0] : null
}
/** One button per store, always all four and always in the same order: the store the piece is listed at buys it, the others search for it. */
function storeButtons(i: any) {
  const out = 'target="_blank" rel="sponsored nofollow noopener"'
  return (Object.keys(STORES) as StoreId[]).map(s => {
    const offer = (i.offers ?? []).find((o: any) => o.store === s), own = i.kind !== 'idea' && i.store === s
    const href = own ? `/go/${i.id}` : offer ? `/go/${i.id}?o=${offer.id}` : `/go/${i.id}?s=${s}`
    return `<a class="button" data-size="sm"${own || offer ? '' : ' data-variant="secondary"'} href="${href}" ${out} title="${own || offer ? 'Buy this piece at' : 'Search'} ${STORES[s].name}${!own && !offer ? ' for this piece' : ''}">${STORES[s].name}</a>`
  }).join('')
}
function pieceCard(i: any, embed = false) {
  const low = lowest(i), others = (i.offers ?? []).length
  const store = STORES[i.store as StoreId]?.name ?? 'the store', go = `/go/${i.id}`, link = `href="${go}" target="_blank" rel="sponsored nofollow noopener"`
  const facts = [i.brand, i.color, i.size && `Size ${i.size}`].filter(Boolean).map(esc).join(' · ')
  return `<li class="subgrid-card piece"><a class="shot squircle" ${link} tabindex="-1" aria-hidden="true">${i.image ? img(i.image) : i.swatch ? swatch(i.swatch) : `<span class="noimg">${HANGER}</span>`}<span class="badge store" data-store="${esc(i.store)}">${i.kind === 'idea' ? (i.image ? 'Idea · AI picture' : 'Idea') : store}</span></a>
<h3><a ${link}>${esc(i.title)}</a></h3>
<p class="muted small">${facts}${i.note && !embed ? `${facts ? '<br>' : ''}<q>${esc(i.note)}</q>` : ''}</p>
<p class="buy"><strong>${i.price != null ? money(i.price, i.currency) : ''}</strong><span class="stores" role="group" aria-label="Stores">${storeButtons(i)}</span><a class="cmp small" href="/compare/${i.id}" rel="nofollow">${low ? `${money(low.price, i.currency)} at ${STORES[low.store as StoreId]?.name ?? 'another store'} · compare` : others ? `Compare ${others + 1} stores` : 'Compare prices'}</a></p></li>`
}

const shareRow = (kit: ReturnType<typeof shareKit>) => `<div class="share cluster" aria-label="Share this wardrobe">
<button type="button" data-variant="secondary" data-size="sm" data-share="${esc(kit.url)}" data-share-text="${esc(kit.text)}">Share</button>
<button type="button" data-variant="secondary" data-size="sm" data-copy="${esc(kit.url)}">Copy link</button>
${Object.entries({pinterest: 'Pinterest', x: 'X', facebook: 'Facebook', whatsapp: 'WhatsApp'}).map(([k, label]) => `<a class="button" data-variant="ghost" data-size="sm" href="${esc((kit.networks as any)[k])}" target="_blank" rel="noopener">${label}</a>`).join('')}</div>`

function disclosure(w: any, house: Affiliates) {
  const mine = Boolean(w.amazon_tag), a = {...house, amazonTag: w.amazon_tag || house.amazonTag}
  const paid = (w.list as any[]).filter(i => buyLink(i.store, i.url, a).affiliate)
  const ideas = (w.list as any[]).some(i => i.kind === 'idea') ? `<p class="muted small">Pieces marked Idea are suggestions, not exact products: the button opens a search for that piece at the store.${(w.list as any[]).some(i => i.kind === 'idea' && i.image) ? ' Their pictures are AI illustrations of the idea, not photos of a product.' : ''}</p>` : ''
  if (!paid.length) return ideas + '<p class="muted small">Buy buttons go straight to the store. Prices are what the curator saw when adding the item; the store has the current price.</p>'
  const amazon = paid.some(i => i.store === 'amazon')
  return ideas + `<p class="muted small">Some Buy buttons are affiliate links: ${mine ? `@${esc(w.handle)} or ${NAME}` : NAME} may earn a commission when you buy, at no extra cost to you.${amazon ? ` As an Amazon Associate, ${mine ? `@${esc(w.handle)} earns` : `${NAME} earns`} from qualifying purchases.` : ''} Prices are what the curator saw when adding the item; the store has the current price.</p>`
}

const when = (at: string) => new Date(at).toLocaleDateString('en-US', {year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'})
const commentItem = (m: any) => `<li class="comment" id="c-${esc(m.id)}"><p class="small"><a href="/u/${esc(m.handle)}"><strong>@${esc(m.handle)}</strong></a> <span class="muted">${when(m.at)}</span></p><p>${esc(m.text)}</p></li>`
/** Our own photos are stored as paths; anything a card or a preview needs gets the full address. */
const abs = (origin: string, s?: string) => !s || s.startsWith('#') ? undefined : s.startsWith('/') ? origin + s : s

export function wardrobePage(w: any, o: {origin: string; footer: string; house: Affiliates}) {
  const photos: any[] = w.photos ?? [], comments: any[] = w.comments ?? []
  const url = `${o.origin}/w/${w.slug}`, kit = shareKit(o.origin, w), list = w.list as any[]
  const stores = [...new Set(list.map(i => STORES[i.store as StoreId]?.name).filter(Boolean))]
  const description = (w.description || `${w.title}, a wardrobe by @${w.handle}: ${pieces(list.length)}${w.total ? ` for ${money(w.total)}` : ''}${stores.length ? ` from ${stores.join(', ')}` : ''}.`).slice(0, 300)
  const body = `<main class="container stack section" data-space="lg">
<header class="stack" data-space="sm"><p class="eyebrow">Wardrobe by <a href="/u/${esc(w.handle)}">@${esc(w.handle)}</a>${w.standing ? ` <a class="badge level" href="/leaderboard" title="${w.standing.points.toLocaleString('en-US')} points, rank #${w.standing.rank}">Level ${w.standing.level} · ${esc(w.standing.title)}</a>` : ''}</p>
<h1 class="text-balance">${esc(w.title)}</h1>${w.description ? `<p class="lede prose">${esc(w.description)}</p>` : ''}
<p class="facts">${pieces(list.length)}${w.total ? ` · <strong>${money(w.total)}</strong> for everything` : ''}${stores.length ? ` · ${stores.join(', ')}` : ''}</p>
<div class="cluster"><button type="button" class="vote" data-vote="${esc(w.slug)}" aria-pressed="false" title="Vote for this wardrobe">▲ <span data-votes>${w.votes ?? 0}</span> <span data-vote-label>Vote</span></button>${shareRow(kit)}</div>
<p class="muted small">Like it? A vote moves this wardrobe up <a href="/explore">Explore</a> and the <a href="/leaderboard">leaderboard</a>, and earns @${esc(w.handle)} 10 points.</p></header>
${photos.length ? `<ul class="gallery" role="list" aria-label="Photos">${photos.map(p => `<li><a href="${esc(p.path)}" target="_blank" rel="noopener">${img(p.path, 'Outfit photo')}</a></li>`).join('')}</ul>` : ''}
${list.length ? `<ul class="subgrid-cards pieces" role="list" style="--card-rows:4">${list.map(i => pieceCard(i)).join('')}</ul>` : '<p class="alert">Nothing in this wardrobe yet.</p>'}
${disclosure(w, o.house)}
<section class="stack" id="comments" aria-labelledby="comments-h"><h2 id="comments-h">Comments${comments.length ? ` (${comments.length})` : ''}</h2>
<form class="stack" data-comment="${esc(w.slug)}" data-space="sm" hidden><label class="sr" for="comment-text">Your comment</label><textarea id="comment-text" name="text" rows="2" maxlength="500" required placeholder="Say something nice, or ask where the boots are from"></textarea><button data-size="sm">Post comment</button></form>
<p class="muted" data-guest><a href="/closet">Open your closet</a> to vote and comment (commenting earns points too). It is free: sign in with CoinPay and pick a handle.</p>
<ul class="comments stack" role="list" data-comments>${comments.map(commentItem).join('')}</ul>${comments.length ? '' : '<p class="muted small" data-empty>No comments yet. Be the first.</p>'}</section>
<p class="muted small"><a href="mailto:abuse@profullstack.com?subject=${encodeURIComponent('Report: ' + url)}">Report this page</a></p>
<aside class="cta surface stack squircle" data-space="sm"><h2>Make your own and climb the board</h2><p>Every vote, share and Buy click on your wardrobe earns points toward levels, badges and the <a href="/leaderboard">leaderboard</a>. Pick clothes from Amazon, Walmart, Target and eBay, put them in a wardrobe, and share one link people can shop. Free: sign in with CoinPay and pick a handle.</p><p><a class="button" href="/closet">Start your closet</a></p></aside></main>
${ld({'@context': 'https://schema.org', '@type': 'ItemList', name: w.title, description, url, numberOfItems: list.length, author: {'@type': 'Person', name: w.curator, url: `${o.origin}/u/${w.handle}`},
    itemListElement: list.slice(0, 100).map((i, n) => ({'@type': 'ListItem', position: n + 1, item: i.kind === 'idea' ? {'@type': 'Thing', name: i.title} : {'@type': 'Product', name: i.title, ...(i.image ? {image: i.image} : {}), ...(i.brand ? {brand: {'@type': 'Brand', name: i.brand}} : {}),
      ...(i.price != null ? {offers: {'@type': 'Offer', price: i.price, priceCurrency: i.currency, url: `${o.origin}/go/${i.id}`}} : {})}}))})}`
  return shell({title: `${w.title} · @${w.handle} on ${NAME}`, description, body, footer: o.footer, canonical: url, image: abs(o.origin, photos[0]?.path ?? list.find(i => i.image)?.image), noindex: w.visibility !== 'public' || !list.length})
}

export function comparePage(d: any, o: {origin: string; footer: string}) {
  const i = d.item, out = 'target="_blank" rel="sponsored nofollow noopener"'
  const row = (name: string, price: string, extra: string, href: string, label: string, best = false) => `<tr${best ? ' class="best"' : ''}><th scope="row">${esc(name)}${best ? ' <span class="badge" data-tone="success">Lowest listed</span>' : ''}${extra ? `<br><span class="muted small">${extra}</span>` : ''}</th><td>${price}</td><td><a class="button" data-size="sm"${best ? '' : ' data-variant="secondary"'} href="${esc(href)}" ${out}>${label}</a></td></tr>`
  const listedStores = new Set(d.listed.map((l: any) => l.store))
  return shell({title: `Compare prices: ${i.title} · ${NAME}`, description: `Where to buy ${i.title} and what it costs at each store.`, footer: o.footer, noindex: true,
    body: `<main class="container stack section" data-space="lg"><header class="stack" data-space="sm"><p class="eyebrow"><a href="/w/${esc(i.wardrobe)}">← ${esc(i.wardrobe_title)}</a></p>
<div class="cmp-head"><div class="shot squircle">${i.image ? img(i.image) : i.swatch ? swatch(i.swatch) : `<span class="noimg">${HANGER}</span>`}</div><div class="stack" data-space="sm"><h1 class="text-balance">${esc(i.title)}</h1>
<p class="facts">${i.brand ? esc(i.brand) + ' · ' : ''}picked by <a href="/u/${esc(i.handle)}">@${esc(i.handle)}</a>${d.cheapest ? ` · lowest listed <strong>${money(d.cheapest.price, i.currency)}</strong> at ${esc(d.cheapest.name)}` : ''}${d.saving > 0 ? ` · ${money(d.saving, i.currency)} less than the highest` : ''}</p></div></div></header>
<section class="stack" aria-labelledby="stores"><h2 id="stores">${i.kind === 'idea' ? 'Find it at each store' : 'Price at each store'}</h2><div class="scroll"><table><thead><tr><th scope="col">Store</th><th scope="col">Price</th><th scope="col"><span class="sr">Go</span></th></tr></thead><tbody>
${d.listed.map((l: any) => row(l.name, l.price != null ? `<strong>${money(l.price, i.currency)}</strong>` : '<span class="muted">see store</span>', l.first ? 'the curator\'s pick' : 'same piece, listed by the curator', l.url, `Buy at ${esc(l.name)}`, d.cheapest === l && d.listed.length > 1)).join('')}
${d.searches.filter((s: any) => !listedStores.has(s.store)).map((s: any) => row(s.name, '<span class="muted">not listed</span>', 'opens a search for this piece', s.url, `Search ${esc(s.name)}`)).join('')}</tbody></table></div>
<p class="muted small">Listed prices are what the curator saw when adding each store. Stores change prices often: the store's page has today's price, shipping and sizes.</p></section>
${d.similar.length ? `<section class="stack" aria-labelledby="similar"><h2 id="similar">Similar items with a stated price</h2><p class="muted small">Other products matching these words, from stores that publish a price on their own page. Not the same piece.</p><div class="scroll"><table><thead><tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col"><span class="sr">Go</span></th></tr></thead><tbody>
${d.similar.map((s: any) => `<tr><th scope="row">${esc(s.title)}<br><span class="muted small">${esc(s.seller)}${s.seen ? ` · price seen ${esc(s.seen)}` : ''}</span></th><td><strong>${money(s.price, s.currency)}</strong></td><td><a class="button" data-size="sm" data-variant="secondary" href="${esc(s.url)}" target="_blank" rel="nofollow noopener">View</a></td></tr>`).join('')}</tbody></table></div></section>` : ''}
<p><a class="button" data-variant="secondary" href="/w/${esc(i.wardrobe)}">Back to the wardrobe</a></p></main>`})
}

export function embedPage(w: any, o: {origin: string}) {
  const list = w.list as any[]
  return shell({bare: true, noindex: true, footer: '', title: w.title, description: w.title, head: '<base target="_blank">',
    body: `<main class="embed stack" data-space="sm"><header class="cluster" data-justify="between"><h1><a href="${o.origin}/w/${esc(w.slug)}">${esc(w.title)}</a></h1><p class="muted small">by @${esc(w.handle)} · ${pieces(list.length)}${w.total ? ` · ${money(w.total)}` : ''}</p></header>
<ul class="subgrid-cards pieces" role="list" style="--card-rows:4;--card-min:9.5rem">${list.map(i => pieceCard(i, true)).join('')}</ul>
<p class="muted small"><a href="${o.origin}/w/${esc(w.slug)}">Shop this wardrobe on ${NAME}</a> · Buy buttons may be affiliate links.</p></main>`})
}

export function closetPage(c: any, o: {origin: string; footer: string}) {
  const url = `${o.origin}/u/${c.handle}`, description = (c.bio || `Wardrobes by @${c.handle}: clothes picked from Amazon, Walmart, Target and eBay that you can shop.`).slice(0, 300)
  return shell({title: `${c.name} (@${c.handle}) · ${NAME}`, description, footer: o.footer, canonical: url, noindex: !c.wardrobes.length, image: abs(o.origin, c.wardrobes[0]?.covers?.split(' ')[0]),
    body: `<main class="container stack section" data-space="lg"><header class="stack" data-space="sm"><p class="eyebrow">Closet</p><h1>${esc(c.name)}</h1>
<p class="facts">@${esc(c.handle)} · ${c.wardrobes.length} wardrobe${c.wardrobes.length === 1 ? '' : 's'}${c.link ? ` · <a href="${esc(c.link)}" rel="nofollow ugc noopener" target="_blank">${esc(new URL(c.link).hostname.replace(/^www\./, ''))}</a>` : ''}</p>
${c.bio ? `<p class="lede prose">${esc(c.bio)}</p>` : ''}${c.standing ? `<p class="standing cluster"><span class="badge level">Level ${c.standing.level} · ${esc(c.standing.title)}</span><span class="muted small">${c.standing.points.toLocaleString('en-US')} points · rank #${c.standing.rank} · ${c.standing.votes_received} vote${c.standing.votes_received === 1 ? '' : 's'}</span></p>${c.standing.badges.length ? `<ul class="cluster badges" role="list" aria-label="Badges">${c.standing.badges.map((b: any) => `<li class="badge" data-tone="success">${esc(b.name)}</li>`).join('')}</ul>` : ''}` : ''}<div class="cluster"><button type="button" data-variant="secondary" data-size="sm" data-copy="${esc(url)}">Copy link</button></div></header>
${c.wardrobes.length ? wardrobeGrid(c.wardrobes.map((w: any) => ({...w, handle: undefined}))) : '<p class="alert">No public wardrobes here yet.</p>'}</main>
${ld({'@context': 'https://schema.org', '@type': 'ProfilePage', mainEntity: {'@type': 'Person', name: c.name, alternateName: '@' + c.handle, url, ...(c.bio ? {description: c.bio} : {})}})}`})
}

export function explorePage(list: any[], q: string, sort: string, o: {origin: string; footer: string; board?: any}) {
  return shell({title: q ? `"${q}" wardrobes · ${NAME}` : `Explore wardrobes · ${NAME}`, description: 'Wardrobes people put together from Amazon, Walmart, Target and eBay. Open one and shop every piece.', footer: o.footer, active: 'explore',
    canonical: `${o.origin}/explore`, noindex: Boolean(q) || sort !== 'hot' || !list.length,
    body: `<main class="container stack section" data-space="lg"><header class="stack" data-space="sm"><p class="eyebrow">Explore</p><h1>Wardrobes to shop</h1>
<form class="search cluster" method="get" action="/explore" role="search"><label class="sr" for="q">Search wardrobes</label><input id="q" name="q" type="search" value="${esc(q)}" placeholder="capsule, wedding guest, denim…" maxlength="80" enterkeyhint="search">
<label class="sr" for="sort">Sort</label><select id="sort" name="sort"><option value="hot">Hot</option><option value="top"${sort === 'top' ? ' selected' : ''}>Most votes</option><option value="newest"${sort === 'newest' ? ' selected' : ''}>Newest</option><option value="popular"${sort === 'popular' ? ' selected' : ''}>Most viewed</option></select><button>Search</button></form></header>
${q ? '' : gameBand(o.board, {compact: true})}
<p class="muted small">See one you like? Open it and press <b>▲ Vote</b>. Votes set the order here and on the <a href="/leaderboard">leaderboard</a>.</p>
${list.length ? wardrobeGrid(list) : `<div class="alert stack" data-space="sm"><p>${q ? `No wardrobes match "${esc(q)}" yet.` : 'No public wardrobes yet. Yours could be the first.'}</p><p><a class="button" href="/closet">Start your closet</a></p></div>`}</main>`})
}

/** First, second and third place as a gold, silver or bronze disc. Drawn with CSS, so it shows where there is no emoji font. */
const place = (n: number) => `<span class="place" data-place="${n}"><span class="sr">Place </span>${n}</span>`

/** The game, shown wherever people browse: who leads this week, what votes do, and the way in. `board` is the week's leaderboard. */
export function gameBand(board: any, o: {compact?: boolean} = {}) {
  const medal = [1, 2, 3].map(place), top = (board?.curators ?? []).slice(0, 3), looks = (board?.wardrobes ?? []).slice(0, 3)
  const leaders = top.length ? `<ol class="podium" role="list">${top.map((c: any, i: number) => `<li>${medal[i]} <a href="/u/${esc(c.handle)}">@${esc(c.handle)}</a> <span class="muted small">${c.points.toLocaleString('en-US')} pts</span></li>`).join('')}</ol>`
    : '<p class="muted">Nobody is on the board yet this week. The first points take first place.</p>'
  const voted = looks.length ? `<ol class="podium" role="list">${looks.map((w: any, i: number) => `<li>${medal[i]} <a href="/w/${esc(w.slug)}">${esc(w.title)}</a> <span class="votes">▲ ${w.votes}</span></li>`).join('')}</ol>`
    : '<p class="muted">No votes yet this week. Open a wardrobe you like and give it the first one.</p>'
  return `<section class="game surface squircle" aria-labelledby="game-h"><div class="game-head cluster" data-justify="between"><h2 id="game-h">${o.compact ? 'This week on the leaderboard' : 'Play for the top of the leaderboard'}</h2><a class="button" data-size="sm" href="/leaderboard">See the leaderboard</a></div>
${o.compact ? '' : `<p class="muted">Every vote, share and Buy click earns points. Points raise your level from Window Shopper to Icon, unlock ${BADGES.length} badges and move you up the board. Votes decide which wardrobes rank first.</p>`}
<div class="grid" data-columns="${o.compact ? 2 : 3}"><div class="stack" data-space="sm"><h3>Top curators</h3>${leaders}</div><div class="stack" data-space="sm"><h3>Most voted wardrobes</h3>${voted}</div>
${o.compact ? '' : `<div class="stack" data-space="sm"><h3>Fastest ways to score</h3><ul class="earn-short" role="list">${EARN.slice(0, 4).map(([k, how]) => `<li><strong>+${POINTS[k]}</strong> ${esc(how)}</li>`).join('')}</ul><p><a href="/leaderboard#earn">All the rules</a></p></div>`}</div></section>`
}

export function leaderboardPage(d: any, o: {origin: string; footer: string}) {
  const week = d.period === 'week', medal = (n: number) => n <= 3 ? place(n) : String(n)
  return shell({title: `Leaderboard · ${NAME}`, description: 'The curators with the most points and the wardrobes with the most votes, this week and all time.', footer: o.footer, active: 'leaderboard', canonical: `${o.origin}/leaderboard`, noindex: !week,
    body: `<main class="container stack section" data-space="lg"><header class="stack" data-space="sm"><p class="eyebrow">Leaderboard</p><h1>${week ? 'On top this week' : 'On top of all time'}</h1>
<p class="cluster"><a class="button" data-size="sm"${week ? '' : ' data-variant="secondary"'} href="/leaderboard">This week</a><a class="button" data-size="sm"${week ? ' data-variant="secondary"' : ''} href="/leaderboard?period=all">All time</a></p></header>
<div class="grid" data-columns="2"><section class="stack" aria-labelledby="lb-c"><h2 id="lb-c">Curators</h2>${d.curators.length ? `<div class="scroll"><table><thead><tr><th scope="col">#</th><th scope="col">Curator</th><th scope="col">Points</th></tr></thead><tbody>
${d.curators.map((c: any) => `<tr><td class="rank">${medal(c.rank)}</td><th scope="row"><a href="/u/${esc(c.handle)}">${esc(c.name)}</a><br><span class="muted small">@${esc(c.handle)}${c.title ? ` · ${esc(c.title)}` : ''}</span></th><td><strong>${c.points.toLocaleString('en-US')}</strong></td></tr>`).join('')}</tbody></table></div>` : '<p class="alert">Nobody has earned points yet this week. Open your closet and you are first.</p>'}</section>
<section class="stack" aria-labelledby="lb-w"><h2 id="lb-w">Wardrobes</h2>${d.wardrobes.length ? `<div class="scroll"><table><thead><tr><th scope="col">#</th><th scope="col">Wardrobe</th><th scope="col">Votes</th></tr></thead><tbody>
${d.wardrobes.map((w: any) => `<tr><td class="rank">${medal(w.rank)}</td><th scope="row"><a href="/w/${esc(w.slug)}">${esc(w.title)}</a><br><span class="muted small">@${esc(w.handle)} · ${pieces(w.items)}</span></th><td><strong>▲ ${w.votes}</strong></td></tr>`).join('')}</tbody></table></div>` : `<p class="alert">No votes yet${week ? ' this week' : ''}. <a href="/explore">Find a wardrobe you like</a> and give it the first one.</p>`}</section></div>
<section class="stack" aria-labelledby="earn"><h2 id="earn">How points work</h2><ul class="earn" role="list">${EARN.map(([k, how]) => `<li><strong>+${POINTS[k]}</strong> ${esc(how)}</li>`).join('')}</ul>
<p class="muted small">Levels: ${LEVELS.map(([at, name]) => `${esc(name)} (${at.toLocaleString('en-US')})`).join(' → ')}. Badges show on your closet page.</p><p><a class="button" href="/closet">Open your closet</a></p></section></main>`})
}

export function homePage(latest: any[], o: {origin: string; footer: string; board?: any}) {
  const step = (n: number, h: string, p: string) => `<li class="subgrid-card card"><p class="num" aria-hidden="true">${n}</p><h3>${h}</h3><p class="muted">${p}</p></li>`
  const faq: [string, string][] = [
    ['Is it free?', 'Yes. Making a closet, building wardrobes and sharing them costs nothing. You sign in with a CoinPay account, which is also free; there is no separate password here.'],
    ['Which stores can I add clothes from?', 'Amazon, Walmart, Target and eBay. Paste a product link, share it from the store app, or use the Add to Wardrobe browser button while you shop.'],
    ['How do people buy what I picked?', 'Your wardrobe has its own page. Every piece has a Buy button that opens that exact product at the store, where the shopper checks out as usual.'],
    ['Can I earn from my wardrobes?', 'If you are an Amazon Associate, add your tracking ID in your closet settings and every Amazon Buy button on your wardrobes carries your tag. Without one, buttons are plain store links, or site affiliate links where the site has them.'],
    ['Can the AI start one for me?', 'Yes. In your closet, give the AI stylist a theme like "fall office capsule" and it drafts a wardrobe of ideas: each piece is a color swatch with a store search. Swap in the exact products you choose.'],
    ['Can I compare prices?', 'Yes. Every piece has a Compare prices link. It shows each store the curator listed the piece at, cheapest first, a one-click search for it at Amazon, Walmart, Target and eBay, and similar items from other stores that publish a price.'],
    ['What are the points for?', 'Building, sharing and getting votes earns points. Points raise your level, from Window Shopper to Icon, unlock badges on your closet page and put you on the leaderboard. Votes decide which wardrobes rank on Explore.'],
    ['Can I see what works?', 'Yes. Your closet shows page views and how many times each Buy button was clicked.'],
  ]
  return shell({title: `${NAME} · build a wardrobe from Amazon, Walmart, Target and eBay, and share it`, description: 'Pick clothes from Amazon, Walmart, Target and eBay, put them in a wardrobe, and share one page where people can shop every piece. Free, no account.', footer: o.footer, canonical: o.origin + '/',
    image: latest.find(w => w.covers)?.covers.split(' ')[0],
    body: `<main class="stack" data-space="lg">
<section class="hero container section stack"><p class="eyebrow">Amazon · Walmart · Target · eBay</p><h1 class="text-balance">Build a wardrobe. Share one link. Let people shop it.</h1>
<p class="lede prose">Pick the clothes you love, put them together as a wardrobe, and send people to a page where every piece has a Buy button.</p>
<p class="cluster"><a class="button" href="/closet">Start your closet</a><a class="button" data-variant="secondary" href="/explore">Explore wardrobes</a><a class="button" data-variant="ghost" href="/leaderboard">Leaderboard</a></p><p class="muted small">Free. Sign in with CoinPay, no extra password. Earn points, levels and badges as you go.</p></section>
<div class="container">${gameBand(o.board)}</div>
<section class="container stack" aria-labelledby="vibe"><h2 id="vibe">Start with a vibe</h2><p class="muted">Pick one and the AI stylist drafts a wardrobe of ideas you can edit.</p><ul class="subgrid-cards vibes" role="list" style="--card-rows:2">
${[['low-key', 'Low key', 'Clean basics, quiet colors, nothing loud.'], ['stand-out', 'Stand out', 'Color, pattern and one piece people ask about.'], ['classic', 'Classic', 'Timeless shapes that still work in five years.'], ['sporty', 'Sporty', 'Built to move, fine to wear all day.'], ['streetwear', 'Streetwear', 'Relaxed fits, sneakers, layers.']].map(([id, name, line]) => `<li class="subgrid-card card"><h3><a href="/closet?vibe=${id}">${name}</a></h3><p class="muted">${line}</p></li>`).join('')}</ul></section>
<section class="container stack" aria-labelledby="how"><h2 id="how">How it works</h2><ol class="subgrid-cards how" role="list" style="--card-rows:3">
${step(1, 'Choose your clothes', 'Shop Amazon, Walmart, Target or eBay the way you always do. When you find a piece, paste its link or tap Share.')}
${step(2, 'Put them in a wardrobe', 'Name it: fall capsule, wedding guest under $150, first week at the new job. Add your size, color and a styling note.')}
${step(3, 'Promote it', 'One link for your bio, share buttons for every network, embed code for a blog, and a count of every Buy click.')}</ol></section>
<section class="container stack" aria-labelledby="who"><h2 id="who">Who it is for</h2><div class="grid" data-columns="3">
<article class="card stack" data-space="sm"><h3>You have taste</h3><p class="muted">People already ask where you got it. Put your picks on one page, with your own Amazon tag if you have one.</p></article>
<article class="card stack" data-space="sm"><h3>You are starting out</h3><p class="muted">Tell the stylist what it is for. Get a full list of what to look for, then choose the exact pieces at the price you like.</p></article>
<article class="card stack" data-space="sm"><h3>You shop by price</h3><p class="muted">Every piece has a compare page: the stores it is listed at, cheapest first, and a search at Amazon, Walmart, Target and eBay.</p></article></div>
<p class="muted small">Not for you if you want clothes picked and mailed to you: nothing ships from here. You buy at the store, at the store's price.</p></section>
${latest.length ? `<section class="container stack" aria-labelledby="latest"><div class="cluster" data-justify="between"><h2 id="latest">Fresh wardrobes</h2><a href="/explore">See all</a></div>${wardrobeGrid(latest)}</section>` : ''}
<section class="container stack" aria-labelledby="faq"><h2 id="faq">Questions</h2><div class="stack prose" data-space="sm">${faq.map(([q, a]) => `<details class="accordion"><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></section>
<section class="container"><div class="cta surface stack squircle" data-space="sm"><h2>Levels and badges</h2><p class="levels">${LEVELS.map(([at, name], i) => `<span class="badge${i ? '' : ' level'}">${esc(name)}${at ? ` · ${at.toLocaleString('en-US')}` : ''}</span>`).join(' <span aria-hidden="true">→</span> ')}</p><p class="muted">Badges to collect: ${BADGES.map(b => esc(b.name)).join(', ')}.</p><p><a class="button" href="/closet">Start earning</a></p></div></section>
<section class="container section"><div class="cta surface stack squircle" data-space="sm"><h2>For agents and terminals</h2><p>Everything the web app does is also an <a href="/api/v1">API</a>, an <a href="/help#mcp">MCP server</a> and a <a href="/help#cli">command line tool with a live dashboard</a>.</p></div></section></main>
${ld({'@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({'@type': 'Question', name: q, acceptedAnswer: {'@type': 'Answer', text: a}}))})}`})
}

/** The bookmark that reads the product page the shopper is looking at, in their own browser, and hands it to /add. */
export const bookmarklet = (origin: string) => 'javascript:' + encodeURIComponent(`(()=>{const d=document,m=s=>d.querySelector(s)?.content||'',j=[...d.querySelectorAll('script[type="application/ld+json"]')].flatMap(s=>{try{const v=JSON.parse(s.textContent);return [].concat(v['@graph']||v)}catch(e){return[]}}).find(x=>x&&[].concat(x['@type']).some(t=>/^Product/.test(t)))||{},o=[].concat(j.offers||[])[0]||{},g=[].concat(j.image||[])[0],t=d.querySelector('#productTitle')?.textContent.trim()||j.name||m('meta[property="og:title"]')||d.title,i=d.querySelector('#landingImage')?.src||(g&&g.url)||g||m('meta[property="og:image"]'),p=o.price||o.lowPrice||m('meta[property="product:price:amount"]')||d.querySelector('.a-price .a-offscreen,[itemprop=price],[data-test=product-price]')?.textContent||'';open('${origin}/add?'+new URLSearchParams({url:location.href,title:String(t).slice(0,200),image:typeof i=='string'?i:'',price:String(p),brand:String(j.brand&&j.brand.name||'').slice(0,80)}),'wardrobe','width=520,height=760')})()`)

export function helpPage(o: {origin: string; footer: string}) {
  const host = new URL(o.origin).host
  return shell({title: `How ${NAME} works`, description: 'How to add clothes from Amazon, Walmart, Target and eBay, share a wardrobe, earn with your own Amazon tag, and use the command line, API and MCP server.', footer: o.footer, active: 'help', canonical: o.origin + '/help',
    body: `<main class="container section"><article class="prose stack" data-space="lg">
<header class="stack" data-space="sm"><p class="eyebrow">Help</p><h1>How ${NAME} works</h1></header>
<section class="stack" id="start"><h2>Start</h2><ol><li>Open <a href="/closet">My closet</a> and press <b>Sign in with CoinPay</b>. CoinPay is the account: there is no separate password here. No CoinPay account yet? You can make one on that screen.</li><li>Pick a handle. It is your public name and the address of your page.</li><li>Press <b>New wardrobe</b> and give it a name.</li></ol><p>Closets made before accounts existed open with their key (it starts with <code>wd_</code>). They keep working; to make new wardrobes, open the closet and press <b>Connect CoinPay</b> once. We use only your CoinPay account id to recognise you, never your email.</p></section>
<section class="stack" id="links"><h2>Adding clothes</h2><p>Three ways, all of them start at the store:</p><ul>
<li><b>Paste the link.</b> Open the product at Amazon, Walmart, Target or eBay, copy the address, paste it into your wardrobe.</li>
<li><b>Share from your phone.</b> Install ${NAME} (browser menu, <i>Add to Home screen</i>). Then in the store app tap Share and choose ${NAME}.</li>
<li><b>Browser button.</b> Drag this to your bookmarks bar, then click it on any product page: <a class="button" data-variant="secondary" data-size="sm" href="${esc(bookmarklet(o.origin))}" title="Drag me to your bookmarks bar">Add to ${NAME}</a></li></ul>
<p>When you paste a link we ask the store once for the product's name, price and picture, the way a link preview does (as <code>WardrobeLinkPreview</code>). Stores often say no to that. Then you type the name and price yourself, or use the browser button, which reads the page you are already looking at. We do not get around a store's checks.</p>
<p>Links are stored clean: tracking codes and anyone else's affiliate tags are removed.</p></section>
<section class="stack" id="promote"><h2>Sharing and promoting</h2><p>Every wardrobe has a page at <code>${host}/w/…</code>. Open <b>Share</b> on a wardrobe for the link, share buttons, a caption draft, and embed code for a blog. <b>Public</b> wardrobes are listed on Explore and in search engines, <b>unlisted</b> ones open only with the link, <b>private</b> ones only for you. Your closet shows views and Buy clicks.</p></section>
<section class="stack" id="points"><h2>Votes, comments, photos and points</h2><p>Anyone with a closet can vote for a wardrobe (once, and not their own) and comment on it. Votes rank wardrobes on Explore and the <a href="/leaderboard">leaderboard</a>. You earn points for building, sharing, opening your closet each day and, most of all, for votes and Buy clicks you receive; points add up to levels and badges. Add outfit photos to a wardrobe under <b>Photos</b>, or upload a picture for any piece when editing it. Photos are shrunk in your browser before they are sent. You can delete comments on your own wardrobes.</p></section>
<section class="stack" id="compare"><h2>Comparing prices</h2><p>Found the same piece cheaper somewhere else? On a piece, open <b>Prices</b> and paste that store's link with the price you saw. Your wardrobe page then shows the lowest price, and the piece's compare page lists every store, cheapest first. Shoppers also get a search for the piece at all four stores. We cannot read live prices from the stores, so a listed price is the one you saw; the page says so.</p></section>
<section class="stack" id="earn"><h2>Affiliate links</h2><p>If you are an <a href="https://affiliate-program.amazon.com/" rel="noopener">Amazon Associate</a>, put your tracking ID (like <code>yourname-20</code>) in closet settings. Amazon Buy buttons on your wardrobes then carry your tag, and Amazon pays you. Follow the Associates rules: your page already shows the required disclosure.</p><p>Without your own tag, a Buy button is a plain store link, or carries the site's affiliate tag where the site has one. Either way the shopper pays the same, and the page says so.</p></section>
<section class="stack" id="cli"><h2>Command line</h2><pre><code>npm install -g ${o.origin}/wardrobe-cli.tgz
wardrobe login                      # sign in with CoinPay: shows a code to approve in your browser
wardrobe create-wardrobe --title "Fall capsule"
wardrobe add-item --wardrobe fall-capsule-ab12c --url https://www.amazon.com/dp/B0EXAMPLE1 --title "Wool coat" --price 89
wardrobe share-kit --wardrobe fall-capsule-ab12c
wardrobe tui                        # live dashboard: views and clicks
wardrobe tools                      # every command</code></pre></section>
<section class="stack" id="mcp"><h2>AI agents (MCP)</h2><p>Point an MCP client at <code>${o.origin}/mcp</code> (streamable HTTP) with <code>Authorization: Bearer &lt;your token&gt;</code> (closet settings, <b>Copy access token</b>), or run <code>wardrobe mcp</code> for stdio after <code>wardrobe login</code>. Browsing public wardrobes needs no key.</p></section>
<section class="stack" id="api"><h2>API</h2><p>Every action is a tool: <code>GET ${o.origin}/api/v1/tools</code> lists them, <code>POST /api/v1/tools/&lt;name&gt;</code> runs one with a JSON body. Sign in from a script the way the CLI does: <code>POST /api/v1/cli/login</code>, approve the code at CoinPay, then <code>POST /api/v1/cli/token</code>.</p></section>
<section class="stack" id="rules"><h2>Rules and removal</h2><p>Wardrobes link only to Amazon, Walmart, Target and eBay product pages. Product names, pictures and prices belong to the stores and brands. ${NAME} is not affiliated with or endorsed by Amazon, Walmart, Target or eBay. To delete your closet, open settings and choose <b>Delete closet</b>. To report a page, write to <a href="mailto:abuse@profullstack.com">abuse@profullstack.com</a> with its link.</p></section>
</article></main>`})
}

export const appPage = (o: {footer: string; add?: boolean}) => shell({title: o.add ? `Add to ${NAME}` : `My closet · ${NAME}`, description: 'Build and share your wardrobes.', footer: o.add ? '' : o.footer, noindex: true, active: 'closet', scripts: ['/app.js'], bare: o.add,
  body: `<main id="app" class="container stack section" data-space="lg" aria-live="polite"><p class="muted">Loading…</p><noscript><p class="alert" data-tone="warning">The closet editor needs JavaScript. Public wardrobe pages work without it.</p></noscript></main>`})

export const notFoundPage = (title: string, textLine: string, footer: string) => shell({title: `${title} · ${NAME}`, description: textLine, noindex: true, footer,
  body: `<main class="container stack section"><h1>${esc(title)}</h1><p class="lede">${esc(textLine)}</p><p class="cluster"><a class="button" href="/explore">Explore wardrobes</a><a class="button" data-variant="secondary" href="/closet">Start your closet</a><a class="button" data-variant="ghost" href="/leaderboard">Leaderboard</a></p></main>`})
