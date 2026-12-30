import { describe, expect, test } from 'bun:test'
import { configFromEnv } from '../src/config.ts'
import { createCrawler } from '../src/crawler.ts'
import { directoryLeads, isDirectoryName } from '../src/directories.ts'
import { extract, refuseTrap } from '../src/extract.ts'
import { MemoryFrontier } from '../src/frontier.ts'

const page = (body: string, url = 'https://toolpile.example/') => extract(`<html><head><title>T</title></head><body>${body}</body></html>`, url)

describe('a crawler trap', () => {
  test('two megabytes of nested tags are refused at once', () => {
    const started = performance.now()
    expect(() => extract('<div>\n'.repeat(350_000), 'https://trap.example/')).toThrow('nested more than')
    expect(performance.now() - started).toBeLessThan(500)
  })
  test('long flat pages, unclosed paragraphs and tags inside scripts are not traps', () => {
    refuseTrap('<div><p>x</div>'.repeat(50_000))
    refuseTrap('<p>one<li>two<br><img src=a>'.repeat(20_000))
    refuseTrap(`<script>${'"<div>"+'.repeat(20_000)}</script><p>fine</p>`)
  })
})

describe('directories for SubmitFleet', () => {
  test('names that say directory, and names that only look like it', () => {
    expect(['aitoolhunt.com', 'saashub.com', 'startupbase.io', 'webdirectory.co.uk', 'submithunt.com', 'launchigniter.com'].filter((h) => !isDirectoryName(h))).toEqual([])
    expect(['nytimes.com', 'bankofamerica.com', 'launchpad.net', 'tools.wordpress.com', 'mariospizza.com', 'data.gov', 'toolstation.com'].filter(isDirectoryName)).toEqual([])
  })
  test("a site's own submit page, and outside sites by name", () => {
    const doc = page('<a href="/submit-your-tool">Add yours</a> <a href="/tool/a">A</a> <a href="https://saashub.com/x">S</a> <a href="https://friend.example/submit">F</a>')
    expect(directoryLeads(doc, 'toolpile.example')).toEqual([
      { site: 'toolpile.example', url: 'https://toolpile.example/submit-your-tool' },
      { site: 'saashub.com', url: 'https://saashub.com/' },
    ])
    expect(directoryLeads(page('<a href="/submit-a-manuscript">M</a> <a href="/blog/how/submit">B</a>'), 'journal.example')).toEqual([])
  })
  test('found while crawling, handed over once, put back when SubmitFleet is down', async () => {
    const config = configFromEnv({ CRAWL_HOST_DELAY_MS: '0', CRAWL_LEADS_URL: 'https://submitfleet.test/api/v1/submit' })
    const frontier = new MemoryFrontier(config.maxPages)
    const sent: unknown[] = []
    let up = false
    const crawler = createCrawler({
      config,
      frontier,
      resolver: async () => true,
      enqueue: { sites: async () => {}, pages: async () => {}, render: async () => {} },
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input)
        if (url.startsWith('https://submitfleet.test')) {
          if (up) sent.push(JSON.parse(String(init?.body)))
          return new Response('{}', { status: up ? 202 : 503 })
        }
        if (url.endsWith('/robots.txt')) return new Response('', { status: 404 })
        const body = url.includes('/trap') ? '<div>'.repeat(9_000) : '<title>Pile</title><main>A pile of many useful tools here. <a href="/submit">Submit</a></main>'
        return new Response(body, { headers: { 'content-type': 'text/html' } })
      }) as typeof fetch,
    })
    const job = { site: 'toolpile.example', url: 'https://toolpile.example/', depth: 0 }
    await crawler.crawlPage(job)
    await crawler.crawlPage({ ...job, url: 'https://toolpile.example/again' })
    expect(await crawler.crawlPage({ ...job, url: 'https://toolpile.example/trap' })).toEqual({ outcome: 'page parked: trap' })
    await expect(crawler.sendLeads()).rejects.toThrow('503')
    up = true
    expect(await crawler.sendLeads()).toBe(1)
    expect(sent).toEqual([{ urls: ['https://toolpile.example/submit'], via: 'pitbot' }])
    expect(await crawler.sendLeads()).toBe(0)
  })
})
