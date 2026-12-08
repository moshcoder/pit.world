import { describe, expect, test } from 'bun:test'
import { parseGroups, searchMedia, VERTICALS } from '../src/verticals.ts'
import { groupAction, groupsCard } from '../src/html.ts'

const BODY = {
  groups: [
    { name: 'sci.astro.astronomy', hierarchy: 'sci.astro', description: 'Astronomy, from backyard scopes to deep space.', topic: 'astronomy', url: 'https://social.sci.astro.pit.world/g/sci.astro.astronomy', threads: 1, posts: 3, last: '2026-12-07T21:50:45.493Z' },
    { name: 'sci.astro.help', hierarchy: 'sci.astro', description: 'Ask a question, get an answer.', topic: 'astronomy', url: 'https://social.sci.astro.pit.world/g/sci.astro.help', threads: 0, posts: 0, last: null },
    { name: 'bad', url: 'javascript:alert(1)' },
  ],
  threads: [{ id: 4, group: 'sci.astro.misc', subject: 'Saturn tonight', from: 'ann', date: '2026-12-07T10:00:00Z', url: 'https://social.sci.astro.pit.world/t/4', snippet: 'Rings were sharp' }],
}

describe('the Groups tab', () => {
  test('sits right after All', () => {
    expect(VERTICALS[1]).toEqual({ id: 'groups', label: 'Groups' })
  })
  test('parses groups then threads, and drops rows without an https link', () => {
    const { groups, threads } = parseGroups(BODY)
    expect(groups.map((g) => g.title)).toEqual(['sci.astro.astronomy', 'sci.astro.help'])
    expect(groups[0]).toMatchObject({ host: 'social.sci.astro.pit.world', extra: '1 thread · 3 posts', date: '2026-12-07' })
    expect(groups[1]!.extra).toBe('No threads yet: start one')
    expect(threads[0]).toMatchObject({ title: 'Saturn tonight', channel: 'sci.astro.misc', author: 'ann' })
  })
  test('asks pit-usenet\'s every-name search', async () => {
    const asked: string[] = []
    const fetchImpl = (async (u: any) => {
      asked.push(String(u))
      return Response.json(BODY)
    }) as typeof fetch
    const r = await searchMedia('groups', 'astronomy', {}, { fetch: fetchImpl, groups: 'http://127.0.0.1:7777/a/app/' })
    expect(asked[0]).toBe('http://127.0.0.1:7777/a/app/api/v1/network/search?q=astronomy&limit=20')
    expect(r.provider).toBe('usenet')
    expect(r.hits.map((h) => h.title)).toEqual(['sci.astro.astronomy', 'sci.astro.help', 'Saturn tonight'])
  })
  test('says so when not configured', async () => {
    await expect(searchMedia('groups', 'astronomy', {}, {})).rejects.toThrow()
  })
  test('the All tab card links each group and the Groups tab, escaped', () => {
    const html = groupsCard(parseGroups(BODY).groups, 'astro <b>')
    expect(html).toContain('href="https://social.sci.astro.pit.world/g/sci.astro.astronomy"')
    expect(html).toContain('t=groups')
    expect(html).not.toContain('<b>')
    expect(groupsCard([], 'x')).toBe('')
  })
  test('each row says how to take part: groups start a thread, threads reply', () => {
    const { groups, threads } = parseGroups(BODY)
    expect(groupAction(groups[0]!)).toEqual({ href: 'https://social.sci.astro.pit.world/g/sci.astro.astronomy?compose=1#compose', label: 'Start a thread' })
    expect(groupAction(threads[0]!)).toEqual({ href: 'https://social.sci.astro.pit.world/t/4#reply', label: 'Reply' })
    expect(groupAction({ url: 'https://evil.example/g/x', title: 'x', host: 'evil.example' })).toBeNull()
    expect(groupsCard(groups, 'astronomy')).toContain('compose=1#compose')
  })
})
