import {Fault, period} from './core.ts'
import {entities, schemaOf} from './model.ts'
import type {Db} from './db.ts'
import * as market from './market.ts'
import * as homes from './homes.ts'
import {METROS} from './metros.ts'
import {openListing, titleOf} from './listing.ts'

/**
 * Every action the app can take, defined once. The HTTP API, the MCP endpoint,
 * the CLI and the PWA all call these by name, so they cannot drift apart.
 */
export type Ctx = {db: Db; ws: {id: string; name: string} | null; origin: string; ai?: (system: string, user: string, maxTokens?: number) => Promise<{text: string; provider: string}>}
export type Tool = {name: string; description: string; open?: boolean; properties: Record<string, any>; required: string[]; run: (c: Ctx, a: any) => Promise<unknown>}

const S = (description: string, extra = {}) => ({type: 'string', description, ...extra})
const N = (description: string) => ({type: 'number', description})
const ws = (c: Ctx) => c.ws!.id
const address = (p: any) => [p.address, p.city, p.region, p.postal_code].filter(Boolean).join(', ')

export const tools: Tool[] = [
  {
    name: 'summary', description: 'The whole portfolio at a glance: properties, units, occupancy, monthly rent, what tenants owe, collected and spent this year, open maintenance.',
    properties: {}, required: [], run: c => c.db.summary(ws(c)),
  },
]

for (const [name, e] of Object.entries(entities)) {
  const full = schemaOf(name), part = schemaOf(name, true)
  const filters = Object.fromEntries(Object.entries(e.fields).filter(([, f]) => f.type === 'uuid' || f.type === 'enum').map(([k, f]) => [k, S(`Only ${name} with this ${k}`, f.values ? {enum: [...f.values]} : {})]))
  tools.push(
    {name: `list_${name}`, description: `List ${name}. Each is ${e.label}.`, properties: filters, required: [], run: (c, a) => c.db.list(ws(c), name, a)},
    {
      name: `add_${e.one}`, description: `Add ${e.label}.` + (name === 'properties' ? ' A US street address is placed on the map for you, which is what market comparisons use.' : name === 'leases' ? ' The unit becomes occupied.' : ''),
      properties: full.properties, required: full.required,
      run: async (c, a) => {
        if (name === 'properties' && a.lat === undefined && a.address && (a.country ?? 'US') === 'US') {
          const g = await market.geocode(address(a)).catch(() => null)
          if (g) a = {...a, lat: g.lat, lon: g.lon, city: a.city ?? g.city, region: a.region ?? g.region, postal_code: a.postal_code ?? g.postal_code}
        }
        return c.db.create(ws(c), name, a)
      },
    },
    {
      name: `update_${e.one}`, description: `Change fields of ${e.label}. Send only what changes.`,
      properties: {id: S(`The ${e.one} id`), ...part.properties}, required: ['id'],
      run: (c, {id, ...rest}) => c.db.update(ws(c), name, id, rest),
    },
  )
}

tools.push(
  {
    name: 'delete_record', description: 'Delete one record for good. Deleting a property also deletes its units, leases, ledger and tickets; deleting a unit or tenant deletes its leases.',
    properties: {type: S('What to delete', {enum: [...Object.values(entities).map(e => e.one), 'ledger_entry']}), id: S('Its id')}, required: ['type', 'id'],
    run: (c, a) => {
      if (a.type === 'ledger_entry') return c.db.removeEntry(ws(c), a.id)
      const name = Object.keys(entities).find(k => entities[k].one === a.type)
      if (!name) throw new Fault(400, 'type must be property, unit, tenant, lease, ticket or ledger_entry.')
      return c.db.remove(ws(c), name, a.id)
    },
  },
  {
    name: 'end_lease', description: 'End an active lease. The unit becomes vacant. The lease and its ledger stay on record.',
    properties: {lease_id: S('The lease id'), end_date: S('Last day (YYYY-MM-DD); today when left out')}, required: ['lease_id'],
    run: (c, a) => c.db.endLease(ws(c), a.lease_id, a.end_date),
  },
  {
    name: 'rent_roll', description: 'Every lease with its property, unit, tenant, monthly rent and what the tenant currently owes (balance above zero means behind).',
    properties: {status: S('active (default), ended or all', {enum: ['active', 'ended', 'all']})}, required: [],
    run: (c, a) => c.db.rentRoll(ws(c), a.status ?? 'active'),
  },
  {
    name: 'post_rent', description: 'Charge every active lease its rent for one month. Safe to repeat: a lease is charged once per month.',
    properties: {period: S('The month, YYYY-MM; this month when left out')}, required: [],
    run: (c, a) => c.db.postRent(ws(c), period(a.period)),
  },
  {
    name: 'record_payment', description: 'Record money received from a tenant against a lease.',
    properties: {lease_id: S('The lease id'), amount: N('Amount received'), date: S('Date received (YYYY-MM-DD); today when left out'), memo: S('Note, e.g. "check 1042"')}, required: ['lease_id', 'amount'],
    run: (c, a) => c.db.addEntry(ws(c), {...a, kind: 'payment'}),
  },
  {
    name: 'add_charge', description: 'Charge a tenant something other than monthly rent: a late fee, utilities, damage, CAM for a commercial lease.',
    properties: {lease_id: S('The lease id'), amount: N('Amount'), category: S('e.g. late-fee, utilities, cam, damage'), date: S('Date (YYYY-MM-DD); today when left out'), memo: S('Note')}, required: ['lease_id', 'amount'],
    run: (c, a) => c.db.addEntry(ws(c), {...a, kind: 'charge'}),
  },
  {
    name: 'add_expense', description: 'Record money you spent on a property: repairs, tax, insurance, utilities, mortgage.',
    properties: {property_id: S('The property id'), amount: N('Amount'), category: S('e.g. repairs, tax, insurance, utilities, mortgage'), date: S('Date (YYYY-MM-DD); today when left out'), memo: S('Note')}, required: ['property_id', 'amount'],
    run: (c, a) => c.db.addEntry(ws(c), {...a, kind: 'expense'}),
  },
  {
    name: 'list_ledger', description: 'Charges, payments and expenses, newest first.',
    properties: {lease_id: S('Only this lease'), property_id: S('Only this property'), limit: N('How many, up to 1000 (default 100)')}, required: [],
    run: (c, a) => c.db.ledger(ws(c), a),
  },
  {
    name: 'publish_listing', description: 'Put a unit on the public listings page, and in the OpenListing index other directories read. The street address is never published, only city, state and ZIP. Tenant details are never published.',
    properties: {unit_id: S('The unit id'), offer_type: S('rent (default), lease (commercial) or sale', {enum: ['rent', 'lease', 'sale']}), price: N('Monthly rent or sale price; the unit\'s market rent when left out'), title: S('Headline; written for you when left out'), description: S('Description'), available_from: S('Date it is available (YYYY-MM-DD)')}, required: ['unit_id'],
    run: async (c, a) => { const r = await c.db.publish(ws(c), a); return {url: `${c.origin}/listings/${r.id}`, listing: openListing(c.origin, r)} },
  },
  {
    name: 'close_listing', description: 'Mark a published listing closed (let or sold), pending or withdrawn. A closed listing stays readable for 90 days so directories learn it is gone.',
    properties: {unit_id: S('The unit id'), status: S('closed (default), pending or withdrawn', {enum: ['closed', 'pending', 'withdrawn']})}, required: ['unit_id'],
    run: async (c, a) => { const r = await c.db.closeListing(ws(c), a.unit_id, a.status ?? 'closed'); return {url: `${c.origin}/listings/${r.id}`, status: r.status} },
  },
  {
    name: 'draft_listing', description: 'Have AI draft a headline and description for a unit from its facts (bedrooms, area, city). Only those facts are sent, never the address or tenant. Nothing is saved or published: pass the result to publish_listing.',
    properties: {unit_id: S('The unit id'), notes: S('Anything to mention, e.g. "new roof, walk to the park"')}, required: ['unit_id'],
    run: async (c, a) => {
      if (!c.ai) throw new Fault(503, 'AI drafting is not configured on this server.')
      if (a.notes !== undefined && (typeof a.notes !== 'string' || a.notes.length > 600)) throw new Fault(400, 'notes must be text of up to 600 characters.')
      const u = await c.db.get(ws(c), 'units', a.unit_id), p = await c.db.get(ws(c), 'properties', u.property_id)
      const facts = {kind: p.kind, use: p.use, bedrooms: u.bedrooms, bathrooms: u.bathrooms, square_feet: u.floor_area, year_built: p.year_built, city: p.city, state: p.region, monthly_rent: u.market_rent, landlord_notes: a.notes}
      const {text, provider} = await c.ai('You write honest property listings for a landlord. Use only the facts given; never invent features, schools, views or distances. Reply with exactly two parts: a headline of at most 12 words on the first line, then a blank line, then a description of 60 to 110 words in plain sentences. No emoji, no exclamation marks, no markdown.',
        'Facts (absent means unknown, do not mention it):\n' + JSON.stringify(Object.fromEntries(Object.entries(facts).filter(([, v]) => v != null && v !== ''))))
      const [head, ...rest] = text.trim().split(/\n+/)
      return {title: head.replace(/^["#*\s]+|["*\s]+$/g, '').slice(0, 140), description: rest.join(' ').trim().slice(0, 4000), written_by: provider, saved: false}
    },
  },
  {
    name: 'marketing_advice', description: 'A marketing advisor for one unit: how its asking price sits against public records nearby, how long it has been vacant, a headline, where to advertise it, what photos to take and what to fix first. A checklist comes back every time; the written plan is AI (c0mpute first). Only facts about the unit and its area are sent, never the address or tenant.',
    properties: {unit_id: S('The unit id'), goal: S('fill-fast (default) or top-rent', {enum: ['fill-fast', 'top-rent']}), notes: S('Anything the advisor should know, e.g. "new kitchen, no parking"')}, required: ['unit_id'],
    run: async (c, a) => {
      if (a.notes !== undefined && (typeof a.notes !== 'string' || a.notes.length > 600)) throw new Fault(400, 'notes must be text of up to 600 characters.')
      const u = await c.db.get(ws(c), 'units', a.unit_id), p = await c.db.get(ws(c), 'properties', u.property_id)
      const commercial = p.use === 'commercial' || p.kind === 'commercial'
      const offer = u.offer_type ?? (commercial ? 'lease' : 'rent'), asking = u.price ?? u.market_rent
      const vacantDays = u.status === 'vacant' && u.listed_at ? Math.floor((Date.now() - Date.parse(u.listed_at)) / 864e5) : null
      // Public listings near it, for context only. Most are homes for sale, so their prices are never compared with a rent.
      let nearby: any[] = []
      try { nearby = (await market.search({kind: 'listing', use: ['residential', 'commercial'].includes(p.use) ? p.use : undefined, lat: p.lat ?? undefined, lon: p.lon ?? undefined, city: p.city, region: p.region, limit: 12})).results } catch {}
      const comparable = nearby.filter(r => offer === 'sale' ? true : /rent|lease/i.test(`${r.title} ${r.status} ${r.summary}`))
      const prices = market.stats(comparable)
      const hud = !commercial && offer !== 'sale' ? await market.fairRent(p.lat, p.lon, p.region, u.bedrooms).catch(() => null) : null
      const vsHud = hud?.for_bedrooms && asking ? Math.round((asking / hud.for_bedrooms - 1) * 100) : null

      const checklist = [
        asking ? null : `Set an asking ${offer === 'sale' ? 'price' : 'rent'} on the unit (update_unit market_rent): nothing can be advertised without one.`,
        u.bedrooms == null && !commercial ? 'Add bedrooms and bathrooms to the unit: they are the first filter every renter uses.' : null,
        u.floor_area ? null : commercial ? 'Add the usable floor area in square feet: commercial tenants and brokers filter on it first.' : 'Add the floor area in square feet; listings without it get fewer enquiries.',
        u.listing_status === 'available' ? `It is listed publicly at ${c.origin}/listings/${u.id}; share that link in every channel.` : 'Publish it (publish_listing): it gets a public page to share and is offered to open directories through OpenListing.',
        'Photos: daylight, every room, the outside and the street, the best one first. Ten good photos beat thirty dark ones.',
        commercial ? 'For commercial space, state the lease type (NNN, gross), the usable area, power, parking and signage. Tenants and brokers ask about these first.' : 'State the deposit, pets, parking, laundry and which utilities are included. These are the questions you will get otherwise.',
        vsHud != null ? `Asking ${'$' + asking.toLocaleString('en-US')} is ${Math.abs(vsHud)}% ${vsHud >= 0 ? 'above' : 'below'} HUD's ${hud!.year} Fair Market Rent for ${u.bedrooms === 0 ? 'a studio' : u.bedrooms + ' bedrooms'} in ${hud!.area} (${'$' + hud!.for_bedrooms.toLocaleString('en-US')}, rent plus utilities, 40th percentile).${vsHud > 25 ? ' That is well above the area benchmark: the listing has to show why.' : ''}` : null,
        vacantDays != null && vacantDays > 21 ? `It has been listed ${vacantDays} days. After three weeks with few enquiries, the price or the photos are usually what needs to change.` : null,
        'Fair housing: describe the property, not the people you want in it. No words about age, family, religion, national origin, disability or sex. Use the same screening rules for every applicant.',
      ].filter(Boolean)

      const facts = {offer, use: p.use, kind: p.kind, city: p.city, state: p.region, bedrooms: u.bedrooms, bathrooms: u.bathrooms, square_feet: u.floor_area, year_built: p.year_built,
        asking, status: u.status, days_listed: vacantDays, listed_publicly: u.listing_status === 'available', goal: a.goal ?? 'fill-fast', landlord_notes: a.notes,
        nearby_public_listings: comparable.slice(0, 8).map(r => ({title: r.title?.replace(/^\d+[^,]*,\s*/, ''), price: r.price, beds: r.bedrooms, sqft: r.floor_area, status: r.status})),
        hud_fair_market_rent: hud?.for_bedrooms ? {area: hud.area, year: hud.year, monthly: hud.for_bedrooms, asking_vs_benchmark: `${Math.abs(vsHud!)}% ${vsHud! >= 0 ? 'above' : 'below'}`, meaning: '40th percentile gross rent incl. utilities for the whole area; a benchmark, not a comp'} : undefined,
        nearby_median: prices[0] ? {currency: prices[0].currency, median: prices[0].median, count: prices[0].count} : 'none found'}
      let plan: string | undefined, written_by: string | undefined, note: string | undefined
      if (c.ai) {
        try {
          const r = await c.ai(`You are a practical marketing advisor for a small landlord. Use only the facts given; absent means unknown, so say what to find out rather than guessing. Never invent amenities, schools, distances or market numbers. If nearby listings are given, use them only as rough context and say how comparable they are; a sale price is never evidence about a rent. Do no arithmetic: when asking_vs_benchmark is given, quote it exactly; within 10% either way is close to the benchmark, not far from it.
Write plain text, no markdown headings, no emoji, under 260 words, in this order:
1. Price: one or two sentences on the asking ${offer === 'sale' ? 'price' : 'rent'} and what would change your view.
2. Headline: one line, at most 12 words.
3. Where to advertise: three to five specific channels for this kind of ${commercial ? 'commercial space' : 'home'} in this area, each with one reason.
4. This week: three concrete actions, most important first.
Follow US fair housing rules: describe the property, never the kind of person wanted.`, 'Facts:\n' + JSON.stringify(Object.fromEntries(Object.entries(facts).filter(([, v]) => v != null && v !== ''))), 700)
          plan = r.text.trim(); written_by = r.provider
        } catch (e) { note = e instanceof Fault ? e.message : 'The AI advisor is busy; the checklist above still applies.' }
      } else note = 'AI advice is not configured on this server; the checklist still applies.'
      return {unit: u.label, property: p.name, offer, asking, days_listed: vacantDays, fair_market_rent: hud ?? undefined, nearby_listings: comparable.length, nearby_prices: prices, checklist, plan, written_by, note}
    },
  },
  {
    name: 'property_comps', description: 'Public records near one of your properties, from nichedb.dev: recent sales, listings and building permits, matched to its use (residential or commercial), with the median price. Looks within the radius first, then the same city, then the same state.',
    properties: {property_id: S('The property id'), kind: S('sale (default), listing, permit or statistic', {enum: market.MARKET_KINDS}), radius_km: N('Search radius in km (default 10)'), limit: N('How many, up to 50 (default 20)')}, required: ['property_id'],
    run: async (c, a) => {
      const p = await c.db.get(ws(c), 'properties', a.property_id)
      if (p.lat == null && !p.city && !p.region) throw new Fault(400, 'This property has no address yet. Add its city and state (update_property) so it can be compared.')
      const use = ['residential', 'commercial', 'industrial', 'land', 'mixed'].includes(p.use) ? p.use : undefined
      const place = {lat: p.lat ?? undefined, lon: p.lon ?? undefined, city: p.city, region: p.region, radius_km: a.radius_km, limit: a.limit}
      // Public records are uneven: an area may publish sales but not say what each property is used for, or publish
      // listings but no sales. Rather than show nothing, widen one step at a time and say what was widened.
      const tries: [string, string | undefined, string | undefined][] = [[a.kind ?? 'sale', use, undefined]]
      if (use) tries.push([a.kind ?? 'sale', undefined, `No records marked ${use} here, so these are records of every use.`])
      if (!a.kind) tries.push(['listing', undefined, 'No recorded sales are published for this area yet, so these are current listings instead.'])
      let r: any = {scope: 'none', results: []}, note: string | undefined
      for (const [kind, u, say] of tries) {
        r = await market.search({...place, kind, use: u})
        if (r.results.length) { note = say; break }
        note = r.note
      }
      const fair_market_rent = use === 'commercial' ? undefined : await market.fairRent(p.lat, p.lon, p.region).catch(() => null) ?? undefined
      return {property: p.name, scope: r.scope, prices: market.stats(r.results), fair_market_rent, note, results: r.results}
    },
  },
  {
    name: 'workspace', description: 'Read or change the workspace: its name (shown as the landlord on public listings) and the contact link shown on listings.',
    properties: {name: S('New name'), contact: S('An https:// or mailto: link people can reach you at')}, required: [],
    run: (c, a) => a.name || a.contact ? c.db.updateWorkspace(ws(c), a) : Promise.resolve(c.ws),
  },
  {
    name: 'market_search', open: true, description: 'Search public property data from nichedb.dev without an account: recorded sales, listings, building permits and statistics such as mortgage rates and rents, residential and commercial. Give words to search, or a place (a US street address in near, or city and region).',
    properties: {q: S('Words to search for, e.g. a street or a town'), kind: S('sale, listing, permit or statistic', {enum: market.MARKET_KINDS}), use: S('residential, commercial, industrial, land or mixed', {enum: market.MARKET_USES}), near: S('A US street address to search around'), city: S('City'), region: S('State, e.g. CA'), lat: N('Latitude'), lon: N('Longitude'), radius_km: N('Radius in km (default 10)'), limit: N('How many, up to 50 (default 20)')}, required: [],
    run: async (_c, a) => { const r = await market.search(a); return {...r, prices: market.stats(r.results)} },
  },
  {
    name: 'search_homes', open: true, description: 'Search homes like a property site: for sale or for rent (listings brokers publish openly, and units landlords list here) or recently sold (public sale records), by city, ZIP or address, with price, bed, bath, type and amenity (air conditioning, pool, garage, fireplace, laundry, view, single story) filters. Each result has a page at property.pit.world/homes/<id>.',
    properties: {metro: S('One of the 20 largest US metro areas, instead of q', {enum: METROS.map(m => m.slug)}), q: S('City, ZIP or address, e.g. "San Jose, CA", "15106", "Connecticut"'), status: S('for-sale (default), for-rent or sold', {enum: [...homes.STATUSES]}), min: N('Lowest price'), max: N('Highest price'), beds: N('At least this many bedrooms'), baths: N('At least this many bathrooms'), type: S('Home type', {enum: [...homes.TYPES]}), has: {type: 'array', items: {type: 'string', enum: [...homes.FEATURE_KEYS]}, description: 'Only homes whose listed property details include all of these: ' + homes.FEATURE_KEYS.map(k => `${k} (${homes.FEATURES[k].label})`).join(', ') + '. Homes without published details are left out.'}, sort: S('newest (default), price-low, price-high or sqft', {enum: [...homes.SORTS]}), limit: N('How many, up to 200 (default 120)')}, required: [],
    run: async (c, a) => { const r = await homes.search(a, () => c.db.listings()); return {count: r.count, query: r.query, facets: r.facets, homes: r.homes.map(h => ({...h, url: `${c.origin}/homes/${h.id}`, photos: h.photos.slice(0, 3)}))} },
  },
  {
    name: 'get_home', open: true, description: 'One home with everything known: photos, facts, open houses, the estimated monthly cost at this week\'s mortgage rate, the area\'s HUD rent, recent sales nearby and similar homes.',
    properties: {id: S('Home id from search_homes, e.g. n945106382')}, required: ['id'],
    run: async (c, a) => { const h = await homes.get(a.id, id => c.db.listing(id)); const x = await homes.extras(h); return {home: h, url: `${c.origin}/homes/${h.id}`, payment: h.price && !h.per && x.rate && h.status !== 'sold' ? {...homes.payment(h.price, x.rate.rate, {hoa: h.hoa}), rate: x.rate} : undefined, rent_benchmark: x.rent, sold_nearby: x.sold, similar: x.similar} },
  },
  {
    name: 'geocode', open: true, description: 'Place a US street address on the map (US Census Bureau geocoder).',
    properties: {address: S('Full street address')}, required: ['address'],
    run: async (_c, a) => (await market.geocode(a.address)) ?? {found: false, note: 'No match. The lookup covers US street addresses.'},
  },
  {
    name: 'public_listings', open: true, description: 'Units landlords have published here, as OpenListing documents: to rent, to lease or for sale.',
    properties: {}, required: [],
    run: async c => (await c.db.listings()).filter(r => r.status === 'available' || r.status === 'pending').map(r => ({title: titleOf(r), ...openListing(c.origin, r)})),
  },
)

export const byName = new Map(tools.map(t => [t.name, t]))

/** Run one tool by name after checking its arguments. This is the only way in. */
export async function call(c: Ctx, name: string, args: unknown) {
  const t = byName.get(name)
  if (!t) throw new Fault(404, `Unknown tool "${name}".`)
  if (!t.open && !c.ws) throw new Fault(401, 'This needs your workspace key. Create a workspace in the app, or run "propman setup".')
  const a = args ?? {}
  if (typeof a !== 'object' || Array.isArray(a)) throw new Fault(400, 'Arguments must be an object.')
  const unknown = Object.keys(a).find(k => !(k in t.properties))
  if (unknown) throw new Fault(400, `${name} does not take "${unknown}". It takes: ${Object.keys(t.properties).join(', ') || 'nothing'}.`)
  const missing = t.required.find(k => (a as any)[k] === undefined || (a as any)[k] === '')
  if (missing) throw new Fault(400, `${name} needs ${missing}: ${t.properties[missing].description}.`)
  for (const [k, v] of Object.entries(a)) {
    const s = t.properties[k]
    if (s.enum && v !== undefined && v !== null && v !== '' && !s.enum.includes(v)) throw new Fault(400, `${k} must be one of: ${s.enum.join(', ')}.`)
  }
  return t.run(c, a)
}

export const describe = () => tools.map(t => ({name: t.name, description: t.description, needsKey: !t.open, inputSchema: {type: 'object', properties: t.properties, required: t.required, additionalProperties: false}}))
