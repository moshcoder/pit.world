import {test} from 'node:test'
import assert from 'node:assert/strict'
import {walkScore, walkMinutes, nearbyHomes, schools, transit, places} from '../src/neighborhood.ts'
import {fromNiche} from '../src/homes.ts'

test('walkability: a full block scores high, an empty one low, labels follow', () => {
  const all = {grocery: 5, restaurant: 20, cafe: 6, park: 3, school: 2, pharmacy: 2, health: 3, shopping: 8, bank: 2, library: 1, fitness: 2, entertainment: 2, bar: 4}
  assert.deepEqual([walkScore(all, 8).score, walkScore(all, 8).label], [100, 'Everything on foot'])
  assert.deepEqual([walkScore({}, 0).score, walkScore({}, 0).label], [0, 'A car helps'])
  const some = walkScore({grocery: 1, restaurant: 4, park: 1}, 2)
  assert.ok(some.score > 15 && some.score < 50, String(some.score))
  assert.equal(walkMinutes(0.8), 13)
})

test('nearby properties: closest first, never the home itself, within 2 km', () => {
  const at = (id: number, lat: number, lon: number) => fromNiche({id, kind: 'property-listing', updated_at: new Date().toISOString(), data: {price: 1000, latitude: lat, longitude: lon, isRental: true, address: id + ' St'}})!
  const me = at(1, 37.71, -122.45)
  const near = nearbyHomes(me, [me, at(2, 37.712, -122.45), at(3, 37.711, -122.45), at(4, 37.80, -122.45)])
  assert.deepEqual(near.map(n => n.home.id), ['n3', 'n2'])
  assert.ok(near[0].distance > 0.1 && near[0].distance < 0.12)
})

test('schools from NCES, transit from nichedb, and no walkability without places data', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (async (u: string) => {
    if (u.startsWith('https://nces.ed.gov/')) return new Response(JSON.stringify({features: [
      {attributes: {NCESSCH: '1', SCH_NAME: 'Far Middle', SCHOOL_LEVEL: 'Middle', GSLO: '06', GSHI: '08', MEMBER: 900, STUTERATIO: 22, CHARTER_TEXT: 'No', LATCOD: 37.725, LONCOD: -122.45, VIRTUAL: 'Not Virtual'}},
      {attributes: {NCESSCH: '2', SCH_NAME: 'Cleveland Elementary', SCHOOL_LEVEL: 'Elementary', GSLO: 'KG', GSHI: '05', MEMBER: 306, STUTERATIO: 18, CHARTER_TEXT: 'No', LATCOD: 37.7105, LONCOD: -122.4505, VIRTUAL: 'Not Virtual'}},
      {attributes: {NCESSCH: '3', SCH_NAME: 'Online Academy', LATCOD: 37.71, LONCOD: -122.45, VIRTUAL: 'Full Virtual'}}]}))
    if (u.includes('kind=transit-station')) return new Response(JSON.stringify({items: [{title: 'Balboa Park (San Francisco Bay Area)', kind: 'transit-station', data: {name: 'Balboa Park', system: 'BART', place: '{"lat":37.721747,"lon":-122.447457}', lines: '[{"name":"Yellow-S","color":"#FFFF33"},{"name":"Yellow-N","color":"#FFFF33"},{"name":"Green-S","color":"#339933"}]'}}]}))
    if (u.includes('kind=transit-stop')) return new Response(JSON.stringify({items: [
      {kind: 'transit-stop', data: {name: 'Mission St & Persia Ave', agency: 'SF Muni', mode: 'bus', lat: 37.7105, lon: -122.4495, routes: [{short: '14'}]}},
      {kind: 'transit-stop', data: {name: 'Mission St & Persia Ave', agency: 'SF Muni', mode: 'bus', lat: 37.7106, lon: -122.4494, routes: [{short: '49'}]}}]}))
    if (u.includes('collection=places')) return new Response(JSON.stringify({items: []}))
    throw Error('unexpected ' + u)
  }) as any
  try {
    const s = await schools(37.7102, -122.4506)
    assert.deepEqual(s.map(x => [x.name, x.grades, x.students]), [['Cleveland Elementary', 'K–5', 306], ['Far Middle', '6–8', 900]])
    const t = await transit(37.7102, -122.4506)
    assert.deepEqual(t.stations.map(x => [x.name, x.lines.map(l => l.name)]), [['Balboa Park', ['Yellow', 'Green']]])
    assert.deepEqual(t.stops.map(x => [x.name, x.lines.map(l => l.name)]), [['Mission St & Persia Ave', ['14', '49']]], 'one entry per stop name, all its routes')
    assert.equal(await places(37.7102, -122.4506, 1), null)
  } finally { globalThis.fetch = real }
})
