import {test} from 'node:test'
import assert from 'node:assert/strict'
import {place, fromNiche, fromOwn, parseQuery, payment, guessType, search} from '../src/homes.ts'
import {METROS, bbox, inBox} from '../src/metros.ts'

test('place strings become filters', () => {
  assert.deepEqual(place('San Jose, CA'), {city: 'san-jose', state: 'ca', zip: undefined})
  assert.deepEqual(place('95129'), {zip: '95129'})
  assert.deepEqual(place('Connecticut'), {state: 'ct'})
  assert.deepEqual(place('pa'), {state: 'pa'})
  assert.deepEqual(place('Felton'), {city: 'felton', state: undefined, zip: undefined})
  assert.deepEqual(place('Pittsburgh, Pennsylvania'), {city: 'pittsburgh', state: 'pa', zip: undefined})
  assert.equal(place('6668 Danridge Dr, San Jose, CA').text, '6668 Danridge Dr, San Jose, CA')
  assert.deepEqual(place(''), {})
})

test('an MLS listing keeps its photos, facts, open houses and attribution', () => {
  const h = fromNiche({id: 945106382, kind: 'property-listing', source: 'ruuster-san-jose-homes', url: 'https://example.test/l/1', summary: 'Nice.', published_at: '2026-12-04T12:34:57Z', image_url: 'https://img.test/0.jpg',
    data: {price: 4250000, currency: 'USD', isRental: false, mlsStatus: 'Active', bedrooms: 6, bathrooms: 5, squareFeet: 3345, lotSizeSquareFeet: 7701, yearBuilt: 2004, propertyType: 'house',
      address: '6668 Danridge Dr, San Jose, CA 95129', city: 'San Jose', state: 'CA', postalCode: '95129', latitude: 37.30324833, longitude: -122.02118504, daysOnMarket: 2,
      photos: ['https://img.test/0.jpg', 'https://img.test/1.jpg', 'http://insecure.test/2.jpg'], openHouses: [{startsAt: '2099-01-01T14:00:00-08:00', endsAt: '2099-01-01T17:00:00-08:00'}, {startsAt: '2001-01-01T14:00:00Z', endsAt: '2001-01-01T15:00:00Z'}],
      attribution: {mls: 'California Regional Multiple Listing Service (CRMLS)', agent: 'Andy Tse'}}})!
  assert.deepEqual([h.id, h.status, h.price, h.beds, h.baths, h.sqft, h.type, h.address, h.zip, h.precise], ['n945106382', 'for-sale', 4250000, 6, 5, 3345, 'house', '6668 Danridge Dr', '95129', true])
  assert.deepEqual(h.photos, ['https://img.test/0.jpg', 'https://img.test/1.jpg'], 'only https photos')
  assert.equal(h.openHouses.length, 1, 'past open houses dropped')
  assert.equal(h.attribution, 'Listed by Andy Tse · California Regional Multiple Listing Service (CRMLS)')
  assert.equal(fromNiche({id: 1, kind: 'property-listing', data: {mlsStatus: 'Pending', isRental: 'false'}})!.status, 'pending')
  assert.equal(fromNiche({id: 6, kind: 'property-listing', data: {mlsStatus: 'Off market', discontinued: true}})!.status, 'off-market')
  assert.equal(fromNiche({id: 7, kind: 'property-listing', data: {status: 'Withdrawn'}})!.status, 'off-market')
  assert.equal(fromNiche({id: 8, kind: 'property-listing', updated_at: '2026-01-01T00:00:00Z', data: {mlsStatus: 'Active', daysOnMarket: 3}})!.status, 'off-market', 'an MLS row unchanged for 14 days is gone')
  assert.equal(fromNiche({id: 9, kind: 'property-listing', updated_at: new Date().toISOString(), data: {mlsStatus: 'Active', daysOnMarket: 3}})!.status, 'for-sale')
  assert.equal(fromNiche({id: 10, kind: 'property-listing', updated_at: '2026-01-01T00:00:00Z', data: {isRental: true, price: 2000}})!.status, 'for-rent', 'no days-on-market field: age says nothing')
  assert.equal(fromNiche({id: 2, kind: 'property-listing', data: {isRental: 'true', price: '3100'}})!.per, 'month')
})

test('a recorded sale is a sold home; a non-market transfer says so; non-US is skipped', () => {
  const h = fromNiche({id: 960931042, kind: 'property-sale', source: 'us-property-sales-nyc', data: {use: 'residential', price: 985000, soldOn: '2026-08-31', currency: 'USD', yearBuilt: 1935, totalUnits: 1, propertyType: 'One Family Dwellings',
    place: {lat: 40.70, lon: -73.74, city: 'NEW YORK', state: 'NY', address: '113-08 208TH STREET', country: 'US', postcode: '11429'}}})!
  assert.deepEqual([h.status, h.price, h.type, h.address, h.city, h.soldOn, h.units], ['sold', 985000, 'house', '113-08 208th Street', 'New York', '2026-08-31', 1])
  assert.match(fromNiche({id: 3, kind: 'property-sale', data: {price: 1, nonUseCode: '07 - Change in Property', place: {country: 'US'}}})!.note!, /non-market/)
  assert.equal(fromNiche({id: 4, kind: 'property-sale', data: {price: 1, place: {country: 'GB'}}}), null)
  assert.equal(fromNiche({id: 5, kind: 'building-permit', data: {}}), null)
})

test('an own listing never carries a street address', () => {
  const h = fromOwn({id: '11111111-1111-1111-1111-111111111111', status: 'available', offer_type: 'rent', price: '2450.00', bedrooms: 1, kind: 'house', use: 'residential', city: 'Felton', region: 'CA', postal_code: '95018', seller: 'Felton Rentals'})
  assert.deepEqual([h.id, h.status, h.price, h.per, h.address, h.precise, h.lat], ['p11111111-1111-1111-1111-111111111111', 'for-rent', 2450, 'month', undefined, false, undefined])
})

test('query checks and payment maths', () => {
  assert.deepEqual(parseQuery({}).status, 'for-sale')
  assert.throws(() => parseQuery({status: 'free'}), /status must be one of/)
  assert.throws(() => parseQuery({beds: 'lots'}), /beds must be a number/)
  const p = payment(500000, 6, {hoa: 100})
  assert.equal(p.loan, 400000); assert.equal(p.principalInterest, 2398) // standard amortization: 400k at 6% for 30 years
  assert.equal(p.total, 2398 + 458 + 146 + 100)
})

test('the 20 metros: unique slugs, a sane box, and metro searches ignore q', () => {
  assert.equal(METROS.length, 20)
  assert.equal(new Set(METROS.map(m => m.slug)).size, 20)
  const ny = METROS[0], [w, s, e, n] = bbox(ny).split(',').map(Number)
  assert.ok(w < -73.98 && e > -73.98 && s < 40.75 && n > 40.75)
  assert.ok(inBox(ny, 40.70, -73.75), 'Queens is in the New York box')
  assert.ok(!inBox(ny, 34.05, -118.24), 'Los Angeles is not')
  assert.deepEqual([parseQuery({metro: 'chicago', q: 'ignored'}).metro, parseQuery({metro: 'chicago', q: 'ignored'}).q], ['chicago', undefined])
  assert.throws(() => parseQuery({metro: 'atlantis'}), /No such metro/)
})

// 2026-12-07: 209 Ocean Ave, San Francisco showed as a $1,700 single-family home for sale. It is ~417 sq ft
// of ground-floor retail for lease at $1,700 a month; the SFAR feed sets no isRental on commercial leases.
test('a commercial lease without isRental is a monthly commercial rental, sized by its own text', () => {
  const h = fromNiche({id: 961175596, kind: 'property-listing', source: 'ruuster-sfar', published_at: '2026-09-19T00:00:00Z',
    summary: "209 Ocean Avenue | San Francisco, CA Prime Mission Terrace Retail Opportunity An excellent opportunity to lease approximately 417 square feet of well-positioned ground-floor retail space along San Francisco's Ocean Avenue corridor.",
    data: {price: 1700, squareFeet: 6984, isRental: 'false', address: '209 Ocean Ave, San Francisco, CA 94112', city: 'San Francisco', state: 'CA'}})!
  assert.equal(h.status, 'for-rent')
  assert.equal(h.per, 'month')
  assert.equal(h.use, 'commercial')
  assert.equal(h.type, 'commercial')
  assert.equal(h.sqft, 417)
})

test('a real sale stays a sale; a sale price too low to buy a building is read as rent', () => {
  const sale = fromNiche({id: 2, kind: 'property-listing', summary: 'Charming 3 bedroom home with a home office space and garden.', data: {price: 1295000, squareFeet: 1800, propertyType: 'Single Family', isRental: 'false'}})!
  assert.equal(sale.status, 'for-sale'); assert.equal(sale.per, undefined); assert.equal(sale.use, 'residential'); assert.equal(sale.sqft, 1800)
  const cheap = fromNiche({id: 3, kind: 'property-listing', summary: 'Two bedroom flat.', data: {price: 3200, propertyType: 'Condo', isRental: 'false'}})!
  assert.equal(cheap.status, 'for-rent'); assert.equal(cheap.per, 'month'); assert.equal(cheap.use, 'residential')
  const land = fromNiche({id: 4, kind: 'property-listing', summary: 'Small lot.', data: {price: 9000, propertyType: 'Land', isRental: 'false'}})!
  assert.equal(land.status, 'for-sale')
  const office = fromNiche({id: 5, kind: 'property-listing', summary: 'Office building for sale, fully leased.', data: {price: 2400000, propertyType: 'Commercial', isRental: 'false'}})!
  assert.equal(office.status, 'for-sale'); assert.equal(office.use, 'commercial')
})

test('commercial search filters on use', () => {
  assert.equal(parseQuery({type: 'commercial', status: 'for-rent'}).type, 'commercial')
})

test('untyped Ruuster listings: a unit number is a condo, a lot is not a house', () => {
  const row = (address: string, extra: any = {}) => fromNiche({id: 11, kind: 'property-listing', updated_at: new Date().toISOString(), data: {mlsStatus: 'Active', provider: 'ruuster', bedrooms: 3, price: 900000, address, ...extra}})!
  assert.equal(row('5298 Wisteria, Livermore, CA 94551', {lotSizeAcres: 0.3385}).type, undefined, 'townhouses have lots too: no guess')
  assert.equal(row('1738 Stanley Dollar Dr #1A, Walnut Creek, CA 94595', {lotSizeAcres: 2.1}).type, 'condo', 'a unit number beats the shared parcel lot')
  assert.equal(row('2500 Ptarmigan Dr Unit 4, Walnut Creek, CA').type, 'condo')
  assert.equal(row('4013 Ralston Common, Fremont, CA 94538').type, undefined, 'no unit and no lot: unknown')
  assert.equal(row('1 Main St', {propertyType: 'Townhouse', lotSizeAcres: 0.1}).type, 'townhouse', 'a stated type wins')
  assert.equal(guessType({address: '9 Elm St #2'}), undefined, 'not a home record without beds or size')
})

test('property details and amenity facets', async () => {
  const row = (id: number, features: any) => ({id, kind: 'property-listing', updated_at: new Date().toISOString(), data: {mlsStatus: 'Active', provider: 'ruuster', bedrooms: 3, price: 900000, address: `${id} Elm St, Novato, CA`, lotSizeAcres: 0.2, latitude: 38.1, longitude: -122.5,
    propertyDetails: [{title: 'Interior Features', items: [{key: 'cooling', label: 'Cooling', value: 'Central Air'}]}], features}})
  const h = fromNiche(row(1, {cooling: ['Central Air'], garageCount: 2, storiesCount: 1}))!
  assert.equal(h.details![0].items[0].value, 'Central Air')
  const homes = [h, fromNiche(row(2, {coolingNone: true, pool: ['In Ground']}))!, fromNiche({...row(3, undefined), data: {...row(3, undefined).data, propertyDetails: undefined, features: undefined}})!]
  const r = await search({status: 'for-sale', has: 'ac'}, async () => [], () => homes)
  assert.deepEqual(r.homes.map(x => x.id), ['n1'])
  assert.equal(r.facets.known, 2)
  assert.equal(r.facets.counts.ac, 1)
  assert.equal(r.facets.counts.pool, 0, 'counts combine with what is already checked')
  const all = await search({status: 'for-sale'}, async () => [], () => homes)
  assert.equal(all.count, 3)
  assert.deepEqual([all.facets.counts.ac, all.facets.counts.pool, all.facets.counts.garage, all.facets.counts['single-story']], [1, 1, 1, 1])
  assert.equal((await search({status: 'for-sale', has: 'ac,pool'}, async () => [], () => homes)).count, 0)
  assert.throws(() => parseQuery({has: 'jacuzzi'}), /has must be/)
})
