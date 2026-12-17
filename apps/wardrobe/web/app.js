// The closet editor. Every action is a tool on the server (/api/v1/tools/<name>), the same ones the CLI and MCP use.
const root = document.getElementById('app'), adding = location.pathname === '/add'
const store = {get key() { try { return localStorage.getItem('wardrobe.key') || '' } catch { return '' } }, set key(v) { try { v ? localStorage.setItem('wardrobe.key', v) : localStorage.removeItem('wardrobe.key') } catch {} }}
const CATEGORIES = ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'bags', 'accessories', 'jewelry', 'activewear', 'swim', 'sleepwear', 'underwear', 'beauty', 'other']
const STORE = {amazon: 'Amazon', walmart: 'Walmart', target: 'Target', ebay: 'eBay'}
const isToken = k => /^wds?_[\w-]{43}$/.test(k)
// Coming back from CoinPay: the result is in the URL fragment, which no server sees. Take it and clean the address bar.
const arrived = Object.fromEntries(new URLSearchParams(location.hash.slice(1)))
if (arrived.session || arrived.signup || arrived.linked || arrived.error) history.replaceState(null, '', location.pathname + location.search)
if (arrived.session && isToken(arrived.session)) store.key = arrived.session
const usd = n => n == null || n === '' ? '' : '$' + Number(n).toLocaleString('en-US', {minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2})

/** h('button.small', {onclick}, 'Text', child…): an element with classes, attributes and children. */
function h(spec, ...rest) {
  const [tag, ...cls] = spec.split('.'), el = document.createElement(tag || 'div')
  if (cls.length) el.className = cls.join(' ')
  for (const x of rest.flat(Infinity)) {
    if (x == null || x === false) continue
    if (x instanceof Node || typeof x !== 'object') el.append(x instanceof Node ? x : String(x))
    else for (const [k, v] of Object.entries(x)) {
      if (v == null || v === false) continue
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k in el && k !== 'list' && k !== 'form') el[k] = v; else el.setAttribute(k, v === true ? '' : v)
    }
  }
  return el
}
const field = (label, input, hint) => h('label', label, input, hint && h('small.muted', hint))
const button = (text, onclick, variant, extra = {}) => h('button', {type: 'button', onclick, 'data-variant': variant, 'data-size': 'sm', ...extra}, text)
const img = src => !src ? null : src.startsWith('#') ? h('span.sw', {style: 'background:' + src}) : h('img', {src, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer'})

async function api(path, body, method) {
  let r
  try { r = await fetch(path, {method: method || (body === undefined ? 'GET' : 'POST'), headers: {...(body === undefined ? {} : {'content-type': 'application/json'}), ...(store.key ? {authorization: 'Bearer ' + store.key} : {})}, body: body === undefined ? undefined : JSON.stringify(body)}) }
  catch { throw Error('Could not reach the server. Check your connection and try again.') }
  const out = await r.json().catch(() => ({}))
  if (r.status === 401 && store.key && path !== '/api/v1/closets') { store.key = ''; render(); throw Error('That key no longer opens a closet. Paste your key again.') }
  if (!r.ok) throw Error(out.error || 'That did not work. Try again in a moment.')
  return out
}
const tool = async (name, args = {}) => (await api('/api/v1/tools/' + name, args)).result
/** Run a form's action with its button disabled, showing any error next to it. */
function submit(form, fn) {
  form.addEventListener('submit', async e => {
    e.preventDefault()
    const btn = form.querySelector('button:not([type=button])'), old = form.querySelector('.alert[data-tone=danger]')
    old?.remove(); if (btn) btn.disabled = true
    try { await fn(Object.fromEntries(new FormData(form))) }
    catch (err) { form.append(h('p.alert', {'data-tone': 'danger', role: 'alert'}, err.message)) }
    finally { if (btn) btn.disabled = false }
  })
  return form
}
/** Shrink a photo in the browser before sending it: the longest side to 1200 px, JPEG, small enough to store. */
async function shrink(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw Error('That file is not a picture this browser can read.') })
  const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height)), cv = Object.assign(document.createElement('canvas'), {width: Math.round(bmp.width * k), height: Math.round(bmp.height * k)})
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height)
  for (const q of [0.82, 0.7, 0.55, 0.4]) { const d = cv.toDataURL('image/jpeg', q); if (d.length < 580000) return d }
  throw Error('That photo is too large even after shrinking. Try a smaller one.')
}
/** A button that opens the file picker and hands the shrunken photo to `send`. */
function photoButton(label, send, variant = 'secondary') {
  const input = h('input', {type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true}), btn = button(label, () => input.click(), variant)
  input.addEventListener('change', guard(async () => {
    if (!input.files[0]) return
    btn.disabled = true; const old = btn.textContent; btn.textContent = 'Uploading…'
    try { await send(await shrink(input.files[0])) } finally { btn.disabled = false; btn.textContent = old; input.value = '' }
  }))
  return h('span', btn, input)
}
const earned = (n, what = '') => toast(n ? `${what ? what + ' ' : ''}+${n} points` : what || 'Done.')
const guard = fn => async (...a) => { try { await fn(...a) } catch (e) { toast(e.message) } }
const show = (...nodes) => { root.replaceChildren(...nodes.flat().filter(Boolean)); window.scrollTo(0, 0) }

// ---------------------------------------------------------------- signed out

async function welcome() {
  const site = await fetch('/api/v1').then(r => r.json()).catch(() => ({}))
  if (site.sign_in === 'coinpay') {
    if (arrived.signup) return pickHandle(arrived.signup)
    const old = submit(h('form.card.stack', h('h2', 'I have a closet key'), h('p.muted.small', 'For closets made before accounts. Keys start with wd_.'),
      field('Closet key', h('input', {name: 'key', required: true, placeholder: 'wd_…', autocomplete: 'off', spellcheck: false})), h('button', {'data-variant': 'secondary'}, 'Open my closet')), async v => {
      const k = v.key.trim()
      if (!isToken(k)) throw Error('That is not a closet key. Keys start with wd_ and are 46 characters long.')
      store.key = k
      try { await tool('my_closet') } catch (e) { store.key = ''; throw e }
      render()
    })
    return show(h('header.stack', {'data-space': 'sm'}, h('p.eyebrow', adding ? 'Add to Wardrobe' : 'My closet'), h('h1', 'Your wardrobes live here.'), h('p.lede', 'Sign in, add clothes from Amazon, Walmart, Target and eBay, and share a page people can shop.')),
      arrived.error && h('p.alert', {'data-tone': 'danger', role: 'alert'}, arrived.error),
      h('div.grid', {'data-columns': '2'}, h('section.card.stack', h('h2', 'Sign in'), h('p', 'Your closet, votes, points and badges belong to your CoinPay account. It is free, and there is no extra password to remember.'),
        h('p.muted.small', 'Signing in starts your score: +10 for joining, +5 each day you come back, +10 for every vote your wardrobes get. ', h('a', {href: '/leaderboard'}, 'See the leaderboard')),
        h('p', h('a.button', {href: '/auth/coinpay'}, 'Sign in with CoinPay')), h('p.muted.small', 'New here? The same button makes your closet: you pick a handle after signing in. We use only your CoinPay account id, never your email.')), old))
  }
  const create = submit(h('form.card.stack', h('h2', 'Start your closet'),
    field('Pick a handle', h('input', {name: 'handle', required: true, minLength: 3, maxLength: 24, pattern: '[A-Za-z0-9_]+', placeholder: 'maya_styles', autocomplete: 'username', autocapitalize: 'none', spellcheck: false}), 'Your page will be /u/your_handle. Letters, numbers and underscores.'),
    field('Your name', h('input', {name: 'name', maxLength: 60, placeholder: 'Maya', autocomplete: 'name'})),
    h('button', 'Create closet'), h('p.muted.small', 'Free. No email and no password: you get one key that opens your closet.')), async v => {
    const made = await api('/api/v1/closets', {handle: v.handle, name: v.name || undefined})
    store.key = made.key; keyScreen(made)
  })
  const open = submit(h('form.card.stack', h('h2', 'I have a key'),
    field('Closet key', h('input', {name: 'key', required: true, placeholder: 'wd_…', autocomplete: 'off', spellcheck: false})), h('button', {'data-variant': 'secondary'}, 'Open my closet')), async v => {
    const k = v.key.trim()
    if (!isToken(k)) throw Error('That is not a closet key. Keys start with wd_ and are 46 characters long.')
    store.key = k
    try { await tool('my_closet') } catch (e) { store.key = ''; throw e }
    render()
  })
  show(h('header.stack', {'data-space': 'sm'}, h('p.eyebrow', adding ? 'Add to Wardrobe' : 'My closet'), h('h1', 'Your wardrobes live here.'), h('p.lede', 'Make a closet, add clothes from Amazon, Walmart, Target and eBay, and share a page people can shop.')), h('div.grid', {'data-columns': '2'}, create, open))
}

/** First sign-in: the CoinPay account has no closet yet, so pick the public handle. */
function pickHandle(ticket) {
  show(h('header.stack', {'data-space': 'sm'}, h('p.eyebrow', 'Almost there'), h('h1', 'Pick your handle')), submit(h('form.card.stack',
    field('Handle', h('input', {name: 'handle', required: true, minLength: 3, maxLength: 24, pattern: '[A-Za-z0-9_]+', placeholder: 'maya_styles', autocomplete: 'username', autocapitalize: 'none', spellcheck: false}), 'Your page will be /u/your_handle. Letters, numbers and underscores.'),
    field('Your name', h('input', {name: 'name', maxLength: 60, placeholder: 'Maya', autocomplete: 'name'})), h('button', 'Create my closet')), async v => {
    const made = await api('/api/v1/closets', {handle: v.handle, name: v.name || undefined, ticket})
    store.key = made.key; toast('Welcome. +10 points'); render()
  }))
}

function keyScreen(made) {
  show(h('section.card.stack', h('p.eyebrow', 'One thing first'), h('h1', 'Save your key'),
    h('p', 'This key is the only way into your closet. There is no password and no email reset, so put it in your password manager or notes now. It is not shown again like this.'),
    h('p.keybox', made.key),
    h('div.cluster', button('Copy key', () => navigator.clipboard.writeText(made.key).then(() => toast('Key copied.'), () => {})), h('a.button', {href: 'data:text/plain;charset=utf-8,' + encodeURIComponent(`Wardrobe closet key for @${made.handle}\n${made.key}\n${location.origin}/closet\n`), download: `wardrobe-key-${made.handle}.txt`, 'data-variant': 'secondary', 'data-size': 'sm'}, 'Download as a file')),
    h('p', h('button', {type: 'button', onclick: () => render()}, 'I saved it. Open my closet'))))
}

// ---------------------------------------------------------------- closet

async function closetView() {
  const me = await tool('my_closet')
  const create = submit(h('form.card.stack', {'data-space': 'sm'}, h('h2', 'New wardrobe'),
    field('Name', h('input', {name: 'title', required: true, maxLength: 80, placeholder: 'Fall capsule, wedding guest under $150…'})),
    field('What is it for? (optional)', h('textarea', {name: 'description', maxLength: 600, rows: 2})), h('button', 'Create wardrobe')), async v => {
    const w = await tool('create_wardrobe', {title: v.title, description: v.description || undefined})
    location.hash = 'w/' + w.slug
  })
  const draft = submit(h('form.card.stack', {'data-space': 'sm'}, h('h2', 'Or let the AI start one'),
    h('div.fields', field('For', h('select', {name: 'who'}, [['', 'Anyone'], ['women', 'Women'], ['men', 'Men']].map(([v, l]) => h('option', {value: v}, l)))),
      field('Vibe', h('select', {name: 'vibe'}, [['', 'No preference'], ['low-key', 'Low key'], ['stand-out', 'Stand out'], ['classic', 'Classic'], ['sporty', 'Sporty'], ['streetwear', 'Streetwear']].map(([v, l]) => h('option', {value: v, selected: new URLSearchParams(location.search).get('vibe') === v}, l)))),
      field('Budget', h('select', {name: 'budget'}, [['', 'No preference'], ['thrifty', 'Thrifty'], ['mid-range', 'Mid-range'], ['splurge', 'Splurge']].map(([v, l]) => h('option', {value: v}, l))))),
    field('What is it for?', h('input', {name: 'theme', required: true, maxLength: 120, placeholder: 'Fall office capsule, beach wedding guest, gym bag basics…'}), 'You get a wardrobe of ideas: each piece is a color and a store search, not an exact product. Swap in your own picks.'),
    h('button', {'data-variant': 'secondary'}, 'Draft with AI')), async v => {
    const b = draft.querySelector('button'); b.textContent = 'Drafting… this can take a minute'
    try { location.hash = 'w/' + (await tool('draft_wardrobe', {theme: v.theme, who: v.who || undefined, vibe: v.vibe || undefined, budget: v.budget || undefined, visibility: 'unlisted'})).slug } finally { b.textContent = 'Draft with AI' }
  })
  const tiles = me.wardrobes.map(w => h('li.tile', h('a.thumb', {href: '#w/' + w.slug}, img((w.covers || '').split(' ')[0])),
    h('div.stack', {'data-space': 'sm'}, h('h3', h('a', {href: '#w/' + w.slug}, w.title)), h('p.muted.small', `${w.items} piece${w.items === 1 ? '' : 's'}${w.total ? ' · ' + usd(w.total) : ''} · ${w.visibility} · ${w.views} view${w.views === 1 ? '' : 's'} · ${w.clicks} buy click${w.clicks === 1 ? '' : 's'}`)),
    h('div.acts', h('a.button', {href: '#w/' + w.slug, 'data-size': 'sm'}, 'Open'), w.visibility !== 'private' && h('a.button', {href: w.url, target: '_blank', 'data-variant': 'secondary', 'data-size': 'sm'}, 'View page'))))
  const s = me.stats
  const p = me.progress
  if (arrived.linked) { arrived.linked = ''; setTimeout(() => toast('CoinPay connected. You can make wardrobes now.'), 300) }
  if (arrived.error) { const msg = arrived.error; arrived.error = ''; setTimeout(() => toast(msg), 300) }
  // A closet opened with a key, on a site with accounts: everything works except making wardrobes, until CoinPay is connected.
  const connect = !me.can_build && h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Connect CoinPay to make wardrobes'),
    h('p', 'Wardrobes now belong to accounts. Connect your CoinPay account once: your closet, wardrobes, votes and points stay exactly as they are, and from then on you sign in with CoinPay instead of the key.'),
    h('div.cluster', button('Connect CoinPay', guard(async () => { const r = await tool('connect_coinpay'); if (r.url) location.href = r.url; else render() }), undefined)))
  if (p.earned_today) setTimeout(() => toast(`Welcome back. +${p.earned_today} points${p.streak > 1 ? `, ${p.streak} days in a row` : ''}`), 400)
  const game = h('section.card.stack', {'data-space': 'sm'},
    h('div.cluster', {'data-justify': 'between'}, h('p', h('span.badge.level', `Level ${p.level} · ${p.title}`), ' ', h('strong', p.points.toLocaleString('en-US') + ' points')),
      h('p.muted.small', `Rank #${p.rank} · ${p.streak}-day streak · ${p.votes_received} vote${p.votes_received === 1 ? '' : 's'} · `, h('a', {href: '/leaderboard'}, 'leaderboard'))),
    p.next && h('div.stack', {'data-space': 'sm'}, h('div.meter', {role: 'progressbar', 'aria-valuenow': p.next.progress, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Progress to the next level'}, h('span', {style: `width:${p.next.progress}%`})),
      h('p.muted.small', `${p.next.to_go.toLocaleString('en-US')} points to ${p.next.title}`)),
    h('ul.cluster.badges', p.badges.map(b => h('li.badge', b.earned ? {'data-tone': 'success', title: 'Earned: ' + b.how} : {'data-locked': true, title: b.how}, (b.earned ? '✓ ' : '') + b.name))),
    h('details', h('summary', 'How to earn points and badges'), h('ul', p.badges.filter(b => !b.earned).slice(0, 5).map(b => h('li', h('b', b.name), ': ' + b.how))),
      h('p.muted.small', 'Votes from others earn the most (+10 each), then a public wardrobe with 5 pieces (+25), Buy clicks (+5), photos (+5) and opening your closet each day (+5). ', h('a', {href: '/leaderboard#earn'}, 'All the rules'))))
  show(h('header.stack', {'data-space': 'sm'}, h('p.eyebrow', 'My closet'), h('h1', me.name),
      h('p.facts', '@' + me.handle, ' · ', h('a', {href: me.url, target: '_blank'}, 'public page'), ' · ', h('a', {href: '#settings'}, 'settings'))), game,
    h('div.grid', {'data-columns': '4'}, ...[['Wardrobes', s.wardrobes], ['Pieces', s.items], ['Page views', s.views], ['Buy clicks', s.clicks]].map(([k, v]) => h('div.card', h('p.stat', String(v)), h('p.muted.small', k)))),
    me.wardrobes.length ? h('section.stack', h('h2', 'Wardrobes'), h('ul.tiles', tiles)) : h('p.alert', 'You have no wardrobes yet. Make your first one below.'),
    connect || h('div.grid', {'data-columns': '2'}, create, draft),
    s.most_clicked?.length ? h('section.stack', h('h2', 'Most clicked'), h('table', h('thead', h('tr', h('th', {scope: 'col'}, 'Piece'), h('th', {scope: 'col'}, 'Store'), h('th', {scope: 'col'}, 'Buy clicks'))), h('tbody', s.most_clicked.map(i => h('tr', h('td', h('a', {href: '#w/' + i.wardrobe}, i.title)), h('td', STORE[i.store] || i.store), h('td', String(i.clicks))))))) : null)
}

// ---------------------------------------------------------------- one wardrobe

/** The form for an item's details, used when adding and when editing. */
function itemFields(v = {}) {
  return [h('div.fields',
    field('What is it?', h('input', {name: 'title', required: true, maxLength: 200, value: v.title || '', placeholder: 'Cropped denim jacket'})),
    field('Price (USD)', h('input', {name: 'price', inputMode: 'decimal', value: v.price ?? '', placeholder: '39.99'})),
    field('Brand', h('input', {name: 'brand', maxLength: 80, value: v.brand || ''})),
    field('Kind', h('select', {name: 'category'}, CATEGORIES.map(c => h('option', {value: c, selected: (v.category || 'other') === c}, c[0].toUpperCase() + c.slice(1))))),
    field('Size', h('input', {name: 'size', maxLength: 40, value: v.size || '', placeholder: 'M'})),
    field('Color', h('input', {name: 'color', maxLength: 40, value: v.color || ''}))),
  field('Picture link', h('input', {name: 'image', type: 'url', value: v.image || '', placeholder: 'https://…'}), 'On the product page, right-click (or long-press) the photo and choose "Copy image address".'),
  field('Your styling note (optional)', h('input', {name: 'note', maxLength: 300, value: v.note || '', placeholder: 'Runs small, size up'}))]
}
const itemArgs = v => ({title: v.title, price: v.price === '' ? (v._edit ? '' : undefined) : v.price, brand: v.brand, category: v.category, size: v.size, color: v.color, image: v.image, note: v.note})
const clean = (o, edit) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined && (edit || x !== '')))

/** Step two of adding: the details, filled in from the store when it allowed, for the person to check. */
function detailsForm(slug, url, given, done) {
  const d = given || {}
  return submit(h('form.stack', h('h3', 'Check the details'),
    h('div.preview', h('div.thumb', img(d.image)), h('p.muted.small', d.title ? 'Read from the store. Fix anything that is off.' : 'The store did not let us read this page, so type what it is. It takes a few seconds.', h('br'), h('a', {href: url, target: '_blank', rel: 'noopener'}, 'Open the product page'))),
    itemFields(d), h('div.cluster', h('button', 'Add to wardrobe'), button('Cancel', () => done(false), 'ghost'))), async v => {
    await tool('add_item', {wardrobe: slug, url, ...clean(itemArgs(v))})
    toast('Added.'); done(true)
  })
}

async function wardrobeView(slug, tab = 'pieces') {
  const w = await tool('show_wardrobe', {wardrobe: slug}), again = t => guard(() => wardrobeView(w.slug, t))()
  const slot = h('div')
  // While the AI is still drafting, look again every few seconds; the pieces appear as they are added.
  if (w.drafting) setTimeout(() => { if (location.hash === '#w/' + w.slug && !document.querySelector('dialog[open]') && !slot.firstChild) wardrobeView(w.slug, tab).catch(() => { toast('The AI stylist could not draft this one. Try another theme.'); location.hash = '' }) }, 4000)
  // The details form goes beside the paste form, not inside it: a form cannot hold another form.
  const paste = submit(h('form.stack', {'data-space': 'sm'}, h('h2', 'Add a piece'),
    field('Paste a product link from Amazon, Walmart, Target or eBay', h('input', {name: 'url', required: true, placeholder: 'https://www.amazon.com/dp/…', autocomplete: 'off', inputMode: 'url'})),
    h('div.cluster', h('button', 'Add'))), async v => {
    const p = await tool('preview_link', {url: v.url})
    slot.replaceChildren(detailsForm(w.slug, p.url, p.details, ok => ok ? again('pieces') : slot.replaceChildren()))
    paste.querySelector('input').value = ''
  })
  const results = h('div.cluster')
  let added = false
  const find = submit(h('form.card.stack', {'data-space': 'sm'}, h('h2', 'Find clothes'),
    field('What are you looking for?', h('input', {name: 'q', required: true, maxLength: 120, placeholder: "women's black ankle boots"})),
    h('div.cluster', h('button', {'data-variant': 'secondary'}, 'Search the stores')), results,
    h('p.muted.small', 'Each store opens in a new tab. When you find the one, copy its link and paste it on the left. ', h('a', {href: '/help#links', target: '_blank'}, 'Faster ways to add'))), async v => {
    const r = await tool('find_clothes', {q: v.q})
    const links = r.stores.map(s => h('a.button', {href: s.href, target: '_blank', rel: 'noopener sponsored', 'data-size': 'sm', 'data-variant': 'secondary'}, 'Search ' + s.name))
    results.replaceChildren(...links)
    // Where the site has product data for a store, show real products to add in one press. The answer can take a few seconds.
    let found = await tool('search_products', {q: v.q}).catch(() => null)
    for (let i = 0; found?.pending.length && i < 8; i++) { await new Promise(ok => setTimeout(ok, 3000)); found = await tool('search_products', {q: v.q}).catch(() => found) }
    if (found?.results.length) results.replaceChildren(h('ul.tiles.w-full', found.results.map(p => {
      const add = button('Add', guard(async () => { add.disabled = true; await tool('add_item', {wardrobe: w.slug, url: p.url, title: p.title, price: p.price, image: p.image, brand: p.brand}); add.textContent = 'Added'; added = true }))
      return h('li.tile', h('a.thumb', {href: p.url, target: '_blank', rel: 'noopener'}, img(p.image)), h('div.stack', {'data-space': 'sm'}, h('h3', p.title), h('p.muted.small', [STORE[p.store], usd(p.price), p.brand].filter(Boolean).join(' · '))), h('div.acts', add))
    })), h('div.cluster', button('Show my wardrobe', () => again('pieces'), 'secondary'), ...links))
  })

  const move = (i, by) => guard(async () => {
    const ids = w.list.map(x => x.id), j = i + by
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    await tool('reorder_items', {wardrobe: w.slug, item_ids: ids}); again('pieces')
  })
  const edit = item => {
    const dlg = h('dialog', {closedby: 'any'}), form = submit(h('form.stack', h('h2', 'Edit piece'), itemFields(item), h('p', photoButton('Upload a photo of it', async data => { const r = await tool('add_photo', {wardrobe: w.slug, item_id: item.id, data}); form.querySelector('[name=image]').value = r.url; earned(r.earned, 'Photo added.') })), h('div.cluster', h('button', 'Save'), button('Cancel', () => dlg.close(), 'ghost'))), async v => {
      await tool('update_item', {item_id: item.id, ...clean(itemArgs({...v, _edit: true}), true)}); dlg.close(); again('pieces')
    })
    dlg.append(form); dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal()
  }
  // The same piece at other stores, with the price seen there: what the public compare page is built from.
  const prices = item => {
    const dlg = h('dialog', {closedby: 'any'}), rows = h('ul.tiles')
    const draw = offers => rows.replaceChildren(h('li.tile.plain', h('span', STORE[item.store] + (item.price != null ? ' · ' + usd(item.price) : ''), h('small.muted', ' your pick'))),
      ...offers.map(o => h('li.tile.plain', h('span', STORE[o.store] + (o.price != null ? ' · ' + usd(o.price) : ' · no price'), h('small.muted', ` ${o.clicks || 0} click${o.clicks === 1 ? '' : 's'}`)),
        button('Remove', guard(async () => { await tool('remove_store', {offer_id: o.id}); offers = offers.filter(x => x !== o); draw(offers) }), 'ghost'))))
    let offers = [...(item.offers || [])]; draw(offers)
    const form = submit(h('form.stack', {'data-space': 'sm'}, field('Same piece at another store', h('input', {name: 'url', required: true, placeholder: 'https://www.walmart.com/ip/…', autocomplete: 'off', inputMode: 'url'})),
      field('Price there (USD)', h('input', {name: 'price', inputMode: 'decimal', placeholder: '34.99'})), h('div.cluster', h('button', 'Add store'), button('Done', () => dlg.close(), 'ghost'))), async v => {
      const o = await tool('add_store', {item_id: item.id, url: v.url, price: v.price || undefined}); offers.push({...o, clicks: 0}); offers.sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9)); draw(offers); form.reset()
    })
    dlg.append(h('div.stack', h('h2', 'Prices at other stores'), h('p.muted.small', 'Shoppers see these on the piece\'s compare page, cheapest first, and the lowest price shows on your wardrobe page.'), rows, form,
      h('p.small', h('a', {href: '/compare/' + item.id, target: '_blank'}, 'Open the compare page'))))
    dlg.addEventListener('close', () => { dlg.remove(); again('pieces') }); document.body.append(dlg); dlg.showModal()
  }
  const tiles = w.list.map((i, n) => h('li.tile', h('a.thumb', {href: i.url, target: '_blank', rel: 'noopener'}, img(i.image || i.swatch)),
    h('div.stack', {'data-space': 'sm'}, h('h3', i.title), h('p.muted.small', [i.kind === 'idea' ? 'Idea · ' + STORE[i.store] + ' search' : STORE[i.store], usd(i.price), i.brand, i.color, i.size && 'Size ' + i.size, `${i.clicks} click${i.clicks === 1 ? '' : 's'}`].filter(Boolean).join(' · ')),
      i.kind !== 'idea' && (!i.image || i.price == null) && h('p.small', h('span.badge', {'data-tone': 'warning'}, !i.image ? 'No picture yet' : 'No price yet'))),
    h('div.acts', button('↑', move(n, -1), 'ghost', {'aria-label': 'Move up', disabled: n === 0}), button('↓', move(n, 1), 'ghost', {'aria-label': 'Move down', disabled: n === w.list.length - 1}), i.kind !== 'idea' && button(i.offers?.length ? `Prices (${i.offers.length + 1})` : 'Prices', () => prices(i), 'secondary'), button('Edit', () => edit(i), 'secondary'),
      button('Remove', guard(async () => { if (confirm(`Remove "${i.title}" from this wardrobe?`)) { await tool('remove_item', {item_id: i.id}); again('pieces') } }), 'ghost'))))

  const panes = {
    photos: () => [h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Outfit photos'), h('p.muted', 'Show the wardrobe worn or laid out. Photos sit at the top of its page and become its cover. Up to 8.'),
      w.photos.length ? h('ul.photos', w.photos.map(ph => h('li', h('img', {src: ph.path, alt: 'Outfit photo', loading: 'lazy'}), button('Remove', guard(async () => { await tool('remove_photo', {photo_id: ph.id}); again('photos') }), 'secondary')))) : h('p.alert', 'No photos yet.'),
      h('div.cluster', photoButton('Add a photo', async data => { const r = await tool('add_photo', {wardrobe: w.slug, data}); earned(r.earned, 'Photo added.'); again('photos') }, undefined)),
      h('p.muted.small', 'Only post photos you took or have the right to use. Photos are shrunk in your browser before upload.'))],
    comments: () => [w.comments.length ? h('ul.tiles', w.comments.map(m => h('li.tile.plain', h('div', h('p.small', h('strong', '@' + m.handle), h('span.muted', ' ' + new Date(m.at).toLocaleDateString())), h('p', m.text)),
      button('Delete', guard(async () => { if (confirm('Delete this comment?')) { await tool('delete_comment', {comment_id: m.id}); again('comments') } }), 'ghost')))) : h('p.alert', 'No comments yet. Share the wardrobe to get the first one.')],
    pieces: () => [h('div.grid', {'data-columns': '2'}, h('section.card.stack', paste, slot), find), w.list.length ? h('ul.tiles', tiles) : h('p.alert', 'Nothing here yet. Paste your first product link above.')],
    share: () => {
      if (w.visibility === 'private') return [h('p.alert', {'data-tone': 'warning'}, 'This wardrobe is private, so nobody else can open it. Change it to public or unlisted under Settings to share it.')]
      const box = h('div.stack', h('p.muted', 'Loading…'))
      guard(async () => {
        const k = await tool('share_kit', {wardrobe: w.slug}), caption = h('textarea', {rows: 4, readOnly: true, placeholder: 'Press the button for a caption written from your pieces.'})
        box.replaceChildren(
          h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Your link'), h('p.keybox', k.url), h('div.cluster', button('Copy link', () => navigator.clipboard.writeText(k.url).then(() => toast('Copied.'))), h('a.button', {href: k.url, target: '_blank', 'data-variant': 'secondary', 'data-size': 'sm'}, 'Open page')), h('p.muted.small', k.tip)),
          h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Post it'), h('div.cluster', Object.entries({pinterest: 'Pinterest', x: 'X', threads: 'Threads', bluesky: 'Bluesky', facebook: 'Facebook', reddit: 'Reddit', whatsapp: 'WhatsApp', email: 'Email'}).map(([id, label]) => h('a.button', {href: k.networks[id], target: '_blank', rel: 'noopener', 'data-variant': 'secondary', 'data-size': 'sm', onclick: () => tool('shared', {wardrobe: w.slug, network: id}).then(r => r.earned && earned(r.earned, 'Shared.')).catch(() => {})}, label))),
            h('p.muted.small', 'Instagram and TikTok do not take links in posts: put the link in your bio and say "link in bio".')),
          h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Caption'), caption, h('div.cluster',
            button('Write a caption', guard(async e => { const b = e.currentTarget; b.disabled = true; caption.value = 'Writing…'; try { caption.value = (await tool('write_caption', {wardrobe: w.slug})).caption } catch (err) { caption.value = ''; throw err } finally { b.disabled = false; caption.readOnly = false } })),
            button('Copy', () => caption.value && navigator.clipboard.writeText(caption.value).then(() => toast('Copied.')), 'secondary')), h('p.muted.small', 'A draft to edit. Check it says what you mean before posting.')),
          h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Embed on a blog'), h('p.keybox', k.embed), h('div.cluster', button('Copy code', () => navigator.clipboard.writeText(k.embed).then(() => toast('Copied.'))))))
      })()
      return [box]
    },
    settings: () => [submit(h('form.card.stack', h('h2', 'Wardrobe settings'),
      field('Name', h('input', {name: 'title', required: true, maxLength: 80, value: w.title})),
      field('Description', h('textarea', {name: 'description', maxLength: 600, rows: 3}, w.description || '')),
      field('Who can see it', h('select', {name: 'visibility'}, [['public', 'Public: on Explore and in search engines'], ['unlisted', 'Unlisted: only people with the link'], ['private', 'Private: only me']].map(([v, l]) => h('option', {value: v, selected: w.visibility === v}, l)))),
      h('div.cluster', h('button', 'Save'), button('Delete wardrobe', guard(async () => { if (confirm(`Delete "${w.title}" and its ${w.items} piece(s) for good?`)) { await tool('delete_wardrobe', {wardrobe: w.slug}); location.hash = '' } }), 'danger'))), async v => {
      await tool('update_wardrobe', {wardrobe: w.slug, title: v.title, description: v.description, visibility: v.visibility}); toast('Saved.'); again('settings')
    })],
  }
  show(h('header.stack', {'data-space': 'sm'}, h('p.eyebrow', h('a', {href: '#'}, '← My closet')), h('h1', w.title),
      h('p.facts', `${w.items} piece${w.items === 1 ? '' : 's'}${w.total ? ' · ' + usd(w.total) : ''} · ${w.visibility} · ▲ ${w.votes} vote${w.votes === 1 ? '' : 's'} · ${w.views} view${w.views === 1 ? '' : 's'} · ${w.clicks} buy click${w.clicks === 1 ? '' : 's'}`)),
    w.visibility === 'public' && w.items >= 5 && !w.votes && h('p.alert', {role: 'status'}, 'This wardrobe has no votes yet. Share it: each vote is +10 points and moves it up Explore and the leaderboard.'),
    !w.drafting && w.list.some(i => i.kind === 'idea') && h('p.alert', {role: 'status'}, 'Some pieces are still ideas (a color and a search). ', button('Find real products with photos', guard(async () => { const r = await tool('match_products', {wardrobe: w.slug}); toast(r.started ? 'Searching the stores. Pieces update as matches come in.' : r.note); again(tab) }), undefined)),
    w.drafting && h('p.alert', {role: 'status'}, 'The AI stylist is drafting this wardrobe. Pieces appear here as they are added, usually within a minute.'),
    h('div.tabs.cluster', {role: 'tablist'}, [['pieces', 'Pieces'], ['photos', `Photos${w.photos.length ? ` (${w.photos.length})` : ''}`], ['share', 'Share'], ['comments', `Comments${w.comments.length ? ` (${w.comments.length})` : ''}`], ['settings', 'Settings']].map(([id, label]) => h('button', {type: 'button', role: 'tab', 'aria-selected': String(tab === id), onclick: () => again(id)}, label))),
    panes[tab]())
}

// ---------------------------------------------------------------- closet settings

async function settingsView() {
  const me = await tool('my_closet'), book = await api('/api/v1/bookmarklet').catch(() => null)
  const profile = submit(h('form.card.stack', h('h2', 'Profile'),
    field('Name', h('input', {name: 'name', required: true, maxLength: 60, value: me.name})),
    field('About your style', h('textarea', {name: 'bio', maxLength: 300, rows: 2}, me.bio || '')),
    field('Your link', h('input', {name: 'link', type: 'url', value: me.link || '', placeholder: 'https://instagram.com/you'})),
    field('Amazon Associates tracking ID (optional)', h('input', {name: 'amazon_tag', value: me.amazon_tag || '', placeholder: 'yourname-20', autocapitalize: 'none', spellcheck: false}), 'With your ID, Amazon Buy buttons on your wardrobes carry your tag and Amazon pays you the commission.'),
    h('button', 'Save')), async v => { await tool('update_closet', v); toast('Saved.') })
  show(h('header.stack', {'data-space': 'sm'}, h('p.eyebrow', h('a', {href: '#'}, '← My closet')), h('h1', 'Settings')), profile,
    h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Add clothes faster'), h('p', 'Drag this button to your bookmarks bar. On any product page at Amazon, Walmart, Target or eBay, click it and the piece comes here with its name, price and picture.'),
      book && h('p', h('a.button', {href: book.href, 'data-variant': 'secondary', onclick: e => { e.preventDefault(); toast('Drag it to your bookmarks bar instead of clicking it here.') }}, 'Add to Wardrobe')),
      h('p.muted.small', 'On a phone: install Wardrobe from your browser menu (Add to Home screen), then use Share in the store app.')),
    me.account === 'coinpay'
      ? h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Signed in with CoinPay'), h('p', 'This closet belongs to your CoinPay account. From a terminal, sign in with "wardrobe login". MCP clients use the access token below, which works for 90 days. Anyone who has it can edit your closet.'),
        h('div.cluster', button('Copy access token', () => navigator.clipboard.writeText(store.key).then(() => toast('Token copied.')), 'secondary'), button('Sign out', guard(async () => { await api('/api/v1/signout', {}).catch(() => {}); store.key = ''; location.hash = ''; render() }), 'secondary')))
      : h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Your key'), h('p', 'The key opens this closet on any device, in the command line and for AI agents. Anyone who has it can edit your closet.'),
        h('div.cluster', button('Copy key', () => navigator.clipboard.writeText(store.key).then(() => toast('Key copied.'))), button('Sign out on this device', () => { if (confirm('Sign out? You need your key to get back in.')) { store.key = ''; location.hash = ''; render() } }, 'secondary'))),
    h('section.card.stack', {'data-space': 'sm'}, h('h2', 'Delete closet'), h('p', 'Removes your profile, every wardrobe and every public page for good.'),
      h('div.cluster', button('Delete closet', guard(async () => { if (prompt(`Type your handle (${me.handle}) to delete everything:`) === me.handle) { await api('/api/v1/closet', {confirm: me.handle}, 'DELETE'); store.key = ''; location.href = '/' } }), 'danger'))))
}

// ---------------------------------------------------------------- /add: from the browser button or the phone's share sheet

async function addView() {
  const q = new URLSearchParams(location.search)
  const link = [q.get('url'), q.get('text'), q.get('title')].find(v => v && /https?:\/\//.test(v)) || q.get('url') || ''
  const me = await tool('my_closet')
  let p
  try { p = await tool('preview_link', {url: link}) }
  catch (e) { return show(h('h1', 'Add to Wardrobe'), h('p.alert', {'data-tone': 'warning'}, e.message), h('p', h('a.button', {href: '/closet'}, 'Open my closet'))) }
  const price = (q.get('price') || '').replace(/[^\d.]/g, ''), fromPage = q.get('image') || q.get('price') ? {title: (q.get('title') || '').trim(), image: q.get('image') || '', price, brand: q.get('brand') || ''} : null
  const d = {...(p.details || {}), ...Object.fromEntries(Object.entries(fromPage || {}).filter(([, v]) => v))}
  const pick = h('select', {name: 'wardrobe'}, me.wardrobes.map(w => h('option', {value: w.slug}, w.title)), h('option', {value: ''}, '+ New wardrobe…'))
  const fresh = h('input', {name: 'new_title', maxLength: 80, placeholder: 'Name of the new wardrobe', hidden: me.wardrobes.length > 0})
  pick.addEventListener('change', () => { fresh.hidden = pick.value !== '' })
  const form = submit(h('form.card.stack', h('div.preview', h('div.thumb', img(d.image)), h('p.muted.small', STORE[p.store], h('br'), d.title ? 'Check the details, then add.' : 'Type what it is, then add.')),
    field('Wardrobe', pick), fresh, itemFields(d), h('button', 'Add to wardrobe')), async v => {
    let slug = v.wardrobe
    if (!slug) { if (!v.new_title) throw Error('Name the new wardrobe.'); slug = (await tool('create_wardrobe', {title: v.new_title})).slug }
    await tool('add_item', {wardrobe: slug, url: p.url, ...clean(itemArgs(v))})
    show(h('h1', 'Added.'), h('p.lede', 'It is in your wardrobe.'), h('p.cluster', h('a.button', {href: '/closet#w/' + slug, target: window.opener ? '_blank' : '_self'}, 'Open the wardrobe'), window.opener && button('Close', () => window.close(), 'secondary')))
  })
  show(h('header.stack', {'data-space': 'sm'}, h('p.eyebrow', 'Add to Wardrobe'), h('h1', 'Add this piece')), form)
}

async function render() {
  if (!store.key) return welcome()
  root.setAttribute('aria-busy', 'true')
  try {
    if (adding) return await addView()
    const hash = location.hash.slice(1)
    if (hash.startsWith('w/')) await wardrobeView(hash.slice(2)); else if (hash === 'settings') await settingsView(); else await closetView()
  } catch (e) {
    if (store.key) show(h('h1', 'Something went wrong'), h('p.alert', {'data-tone': 'danger'}, e.message), h('p', h('a.button', {href: '/closet', onclick: () => { location.hash = '' }}, 'Back to my closet')))
  } finally { root.removeAttribute('aria-busy') }
}
addEventListener('hashchange', render)
render()
