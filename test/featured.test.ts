import { describe, expect, test } from 'bun:test'
import { backfillFor, featuredFor } from '../src/featured.ts'

describe('backfill for a search that matched none of our sites', () => {
  test('is stable for a query, varies across queries, and is never pit.world itself', () => {
    expect(backfillFor('kitchen remodel')?.name).toBe(backfillFor('Kitchen  remodel')?.name)
    const picks = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((q) => backfillFor(`query ${q}`)?.name))
    expect(picks.size).toBeGreaterThan(2)
    expect(picks.has('pit.world')).toBe(false)
  })
})

const names = (q: string) => featuredFor(q).map((s) => s.name)

describe('featured ring sites in search', () => {
  test('the podcast, by its title or its name', () => {
    expect(names('off the record podcast')[0]).toBe('offtherecord.podcast')
    expect(names('offtherecord.podcast')[0]).toBe('offtherecord.podcast')
    expect(names('agentic coding podcast')).toContain('offtherecord.podcast')
  })
  test('every core site is found by its own name', () => {
    for (const q of ['group call', 'seo rank', 'family ancestry', 'pay agent', 'built indie', 'deadman switch', 'watch wallet', 'resident alerts', 'search peptides', 'auto hacker', 'ad network', 'live streaming', 'pics collage', 'my ip'])
      expect(names(q).length).toBeGreaterThan(0)
    expect(names('group call')[0]).toBe('group.call.pit.world')
    expect(names('pics collage')[0]).toBe('pics.collage')
    expect(names('what is my ip')[0]).toBe('my.ip')
    expect(names('auctions')[0]).toBe('auctions.pit.world')
    expect(names('art auction')[0]).toBe('auctions.pit.world')
  })
  test('by what people search for', () => {
    expect(names('family tree maker')).toContain('family.ancestry')
    expect(names('police scanner san jose')).toContain('resident.alerts')
    expect(names('free pentest')).toContain('auto.hacker')
    expect(names('conference call line')).toContain('group.call.pit.world')
  })
  test('unrelated searches get no box, and at most two', () => {
    expect(names('weather tomorrow')).toEqual([])
    expect(names('pizza near me')).toEqual([])
    expect(names('the')).toEqual([])
    expect(featuredFor('crypto wallet alerts payment link pentest family tree').length).toBeLessThanOrEqual(2)
  })
})

test('rental, sale and lease searches feature property.pit.world (2026-12-07: "san francisco rentals" showed none)', () => {
  for (const q of ['san francisco rentals', 'apartments for rent in oakland', 'homes for sale san jose', 'office space for lease', 'real estate austin'])
    expect(featuredFor(q).map((s) => s.name)).toContain('property.pit.world')
})
