import { beforeAll, describe, expect, it } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CLEARNET_CSS, clearnetMarkup, clearnetSnippet, FOOTER_CSS, footerMarkup, footerSnippet, parsePricingHosts, PRICING_HOSTS, pricingHost, snippetFor } from '../src/footer.ts'
import { useListings } from '../src/ring.ts'
import { createApp } from '../src/server.ts'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const LIST: unknown = JSON.parse(readFileSync(new URL('../src/pricing-hosts.json', import.meta.url), 'utf8'))
const PRICING = />Pricing<\/a>/g

describe('the Pricing link in the global footer', () => {
  // The ring is shared state: a file that ran before this one may have left claimed listings in it.
  beforeAll(() => useListings(null))

  it('reads pricing-hosts.json once: a sorted array of unique, lowercase hostnames', () => {
    expect(Array.isArray(LIST)).toBe(true)
    const hosts = LIST as string[]
    expect(hosts.length).toBeGreaterThan(0)
    expect(hosts).toEqual([...hosts].sort())
    expect(new Set(hosts).size).toBe(hosts.length)
    for (const host of hosts) {
      expect(host).toBe(host.toLowerCase())
      // Nothing in a listed host needs escaping, so nothing in it can reach an href as markup.
      expect(host).toMatch(/^[a-z0-9.-]+$/)
    }
    // Every entry is loaded, and nothing else is.
    expect([...PRICING_HOSTS].sort()).toEqual(hosts)
    expect(parsePricingHosts(hosts).size).toBe(hosts.length)
  })

  it('gives every listed host a Pricing link to its own /pricing, first in the links, in the right template', () => {
    for (const host of PRICING_HOSTS) {
      const html = snippetFor(host)!
      expect(html.match(PRICING)?.length).toBe(1)
      expect(html).toContain('data-pit-footer')
      expect(html).not.toContain('<script')
      if (host.endsWith('.pit.world')) {
        expect(html).toContain(`<span class="pit-foot-links"><a href="https://${host}/pricing">Pricing</a><a href="https://pit.world/">Search</a>`)
        expect(html).not.toContain('data-net-footer')
        expect(html).not.toContain('Profullstack network')
      } else {
        expect(html).toContain(`<span class="net-foot-links"><a href="https://${host}/pricing">Pricing</a><a href="https://profullstack.com/list">All sites</a>`)
        expect(html).toContain('data-net-footer')
        expect(html).toContain(`<b>${host}</b> is part of the Profullstack network`)
        // No pit.world or Moshpit wording on a clearnet site; its own name (moshcode.sh) is not wording.
        expect(html.replaceAll(host, '')).not.toMatch(/pit\.world|moshpit|moshcode/i)
      }
    }
  })

  it('renders a listed clearnet host, a listed pit.world host and a listed Moshpit name exactly', () => {
    expect(PRICING_HOSTS.has('profullstack.com')).toBe(true)
    expect(snippetFor('profullstack.com')).toBe(`<style>${CLEARNET_CSS}</style>
<nav class="net-foot" aria-label="The Profullstack network" data-pit-footer data-net-footer>
<span><b>profullstack.com</b> is part of the Profullstack network</span>
<span class="net-foot-links"><a href="https://profullstack.com/pricing">Pricing</a><a href="https://profullstack.com/list">All sites</a><a href="https://profullstack.com/">Profullstack</a><a href="https://profullstack.com/contact">Contact</a></span>
</nav>
`)
    expect(PRICING_HOSTS.has('sk33p.pwa.pit.world')).toBe(true)
    expect(snippetFor('sk33p.pwa.pit.world')).toBe(`<style>${FOOTER_CSS}</style>
<nav class="pit-foot" aria-label="The pit.world network" data-pit-footer>
<span><b>sk33p.pwa.pit.world</b> is part of the pit.world network</span>
<span class="pit-foot-links"><a href="https://sk33p.pwa.pit.world/pricing">Pricing</a><a href="https://pit.world/">Search</a><a href="https://pit.world/ring">Ring</a><a href="https://pit.moshcode.sh">Publish here</a></span>
</nav>
`)
    expect(PRICING_HOSTS.has('ghost.writer.pit.world')).toBe(true)
    const moshpit = snippetFor('ghost.writer.pit.world')!
    expect(moshpit).toContain('<b>ghost.writer</b> is a Moshpit name on pit.world')
    expect(moshpit).toContain(
      '<span class="pit-foot-links"><a href="https://ghost.writer.pit.world/pricing">Pricing</a><a href="https://pit.world/">Search</a><a href="https://pit.world/ring">Ring</a><a href="https://pit.moshcode.sh">Publish here</a><button type="button" popovertarget="pit-foot-howto">How do I use this?</button>',
    )
    // The link is the only difference from the same footer rendered for a host that is not listed.
    expect(moshpit.replace('<a href="https://ghost.writer.pit.world/pricing">Pricing</a>', '')).toBe(footerSnippet({ name: 'ghost.writer', moshpit: true, host: 'ghost.writer.not-listed.example' }))
    expect(moshpit.match(PRICING)?.length).toBe(1)
  })

  it('matches a listed host whatever its letter case, scheme, www., port or path', () => {
    const plain = snippetFor('profullstack.com')!
    for (const site of ['PROFULLSTACK.COM', 'ProFullStack.Com', 'www.profullstack.com', 'https://WWW.Profullstack.COM/pricing?x=1#y', 'http://profullstack.com:8080/', 'profullstack.com.']) expect(snippetFor(site)).toBe(plain)
    const pit = snippetFor('sk33p.pwa.pit.world')!
    for (const site of ['SK33P.PWA.PIT.WORLD', 'https://Sk33p.pwa.pit.world/app']) expect(snippetFor(site)).toBe(pit)
    // Called with a name as typed: the name prints as given, the href is the listed lowercase host.
    expect(clearnetMarkup({ name: 'ProFullStack.com' })).toContain('<a href="https://profullstack.com/pricing">Pricing</a>')
    expect(pricingHost({ name: 'ProFullStack.com' })).toBe('profullstack.com')
    expect(pricingHost({ name: 'ghost.writer', moshpit: true, host: 'Ghost.Writer.PIT.world' })).toBe('ghost.writer.pit.world')
  })

  it('reads a Moshpit name given by itself as its pit.world copy, and assumes nothing else is the same site', () => {
    // family.ancestry and family.ancestry.pit.world are one site to this file; so are ghost.writer and its listed copy.
    expect(snippetFor('ghost.writer')).toBe(snippetFor('ghost.writer.pit.world'))
    expect(pricingHost({ name: 'ghost.writer', moshpit: true })).toBe('ghost.writer.pit.world')
    expect(footerMarkup({ name: 'ghost.writer', moshpit: true })).toContain('<a href="https://ghost.writer.pit.world/pricing">Pricing</a><a href="https://pit.world/">Search</a>')
    // saasrow.com redirects to the listed saasrow.pwa.pit.world, and is still not that host.
    expect(PRICING_HOSTS.has('saasrow.pwa.pit.world')).toBe(true)
    expect(PRICING_HOSTS.has('b1dz.com')).toBe(true)
    for (const site of ['saasrow.com', 'www.saasrow.com', 'saasrow.pwa', 'saasrow.pit.world', 'app.b1dz.com', 'b1dz.co', 'b1dz.com.pit.world', 'b1dz.com.evil.example', 'profullstack.com.evil.example', 'ghost.writer.pit.world.evil.example', 'pit.world', 'radio.pit.world', 'hqterm.sh', 'family.ancestry', 'example.org']) {
      expect(snippetFor(site)).not.toBeNull()
      expect(snippetFor(site)).not.toContain('Pricing')
      expect(snippetFor(site)).not.toContain('/pricing')
    }
    // A name that is not a Moshpit name is never given a pit.world copy, and the clearnet template never asks.
    expect(pricingHost({ name: 'ghost.writer', moshpit: false })).toBeNull()
    expect(pricingHost({ name: 'ghost.writer' })).toBeNull()
    expect(clearnetMarkup({ name: 'ghost.writer' })).not.toContain('Pricing')
    expect(clearnetMarkup({ name: 'ghost.writer', moshpit: true } as { name: string })).not.toContain('Pricing')
    // The host the footer is rendered for decides, not the name printed in it.
    expect(pricingHost({ name: 'b1dz.com', moshpit: false, host: 'b1dz.com.pit.world' })).toBeNull()
    expect(pricingHost({ name: 'b1dz.com', moshpit: true })).toBeNull()
    expect(footerMarkup({ name: 'b1dz.com', moshpit: true })).not.toContain('Pricing')
    // <a ring member>.pit.world is named after the member, and is not the member's host.
    expect(snippetFor('sk33p.pwa.pit.world.pit.world')).toContain('<b>sk33p.pwa.pit.world</b> is part of the pit.world network')
    expect(snippetFor('sk33p.pwa.pit.world.pit.world')).not.toContain('Pricing')
    // The same with claimed listings in the ring, as in production: a claimed b1dz.com keeps its link, b1dz.com.pit.world gets none.
    useListings(() => [{ domain: 'b1dz.com', name: 'b1dz', description: '', moshpitOnly: false, feed: '' }])
    try {
      expect(snippetFor('b1dz.com')).toContain('<span class="net-foot-links"><a href="https://b1dz.com/pricing">Pricing</a>')
      expect(snippetFor('b1dz.com.pit.world')).toContain('<b>b1dz.com</b> is part of the pit.world network')
      expect(snippetFor('b1dz.com.pit.world')).not.toContain('Pricing')
    } finally {
      useListings(null)
    }
  })

  it('leaves a host that is not listed with byte for byte the footer it had before', () => {
    // sha256 of what main served for these three before the Pricing link existed (889954a). A change to the
    // footer's CSS or wording on purpose changes them; adding a host to pricing-hosts.json must not.
    const before: Record<string, string> = {
      'radio.pit.world': 'b3d2f3f3b7f866b65842b057c69cc358ca5deba61d680509400c0bb3c7845d84',
      'hqterm.sh': 'a99d58492c440473525fe0a9b279e51c88350578c095eb0c77a90de0f1b63700',
      'family.ancestry': 'bc7106b22dc23b8a38f700a0670614b6d4d936c85994ca6baf44e824c4ad0a84',
    }
    for (const [site, hash] of Object.entries(before)) {
      expect(PRICING_HOSTS.has(site)).toBe(false)
      expect(sha256(snippetFor(site)!)).toBe(hash)
    }
    // The same three, spelled out. A pit.world host:
    expect(snippetFor('radio.pit.world')).toBe(`<style>${FOOTER_CSS}</style>
<nav class="pit-foot" aria-label="The pit.world network" data-pit-footer>
<span><b>radio.pit.world</b> is part of the pit.world network</span>
<span class="pit-foot-links"><a href="https://pit.world/">Search</a><a href="https://pit.world/ring">Ring</a><a href="https://pit.moshcode.sh">Publish here</a></span>
</nav>
`)
    // A clearnet host:
    expect(snippetFor('hqterm.sh')).toBe(`<style>${CLEARNET_CSS}</style>
<nav class="net-foot" aria-label="The Profullstack network" data-pit-footer data-net-footer>
<span><b>hqterm.sh</b> is part of the Profullstack network</span>
<span class="net-foot-links"><a href="https://profullstack.com/list">All sites</a><a href="https://profullstack.com/">Profullstack</a><a href="https://profullstack.com/contact">Contact</a></span>
</nav>
`)
    // A Moshpit name, by itself and by its pit.world host:
    const moshpit = snippetFor('family.ancestry')!
    expect(snippetFor('family.ancestry.pit.world')).toBe(moshpit)
    expect(moshpit).toBe(footerSnippet({ name: 'family.ancestry', moshpit: true }))
    expect(moshpit).toContain(
      '<span class="pit-foot-links"><a href="https://pit.world/">Search</a><a href="https://pit.world/ring">Ring</a><a href="https://pit.moshcode.sh">Publish here</a><button type="button" popovertarget="pit-foot-howto">How do I use this?</button>',
    )
    // The styles did not change either: the link needs none of its own.
    expect(sha256(FOOTER_CSS)).toBe('e913b6c4d1c9206b0f8e17cfa53bd13263d225ea3cb3903534f2470f75d64fb6')
    expect(sha256(CLEARNET_CSS)).toBe('a14539f09db2f26819a0c4892bcf0e8cbc1c19a99b57997ccc9dbdee32391061')
    expect(clearnetSnippet({ name: 'hqterm.sh' })).toBe(snippetFor('hqterm.sh')!)
  })

  it('cannot be made to inject markup, by the host asked for or by the list', () => {
    // A ?site= that is not a hostname gets no footer at all.
    for (const site of ['b1dz.com"><script>alert(1)</script>', 'b1dz.com"onmouseover="x', "b1dz.com'><img src=x>", '<x>.b1dz.com', 'b1dz.com&x', 'b1dz.com x']) expect(snippetFor(site)).toBeNull()
    // Called directly with a hostile name or host: no link, and the name is escaped as before.
    const hostile = 'b1dz.com"><script>alert(1)</script>'
    for (const html of [
      footerMarkup({ name: hostile, moshpit: false }),
      footerMarkup({ name: hostile, moshpit: true }),
      clearnetMarkup({ name: hostile }),
      footerMarkup({ name: 'b1dz.com', moshpit: false, host: hostile }),
      clearnetMarkup({ name: 'b1dz.com', host: hostile }),
    ]) {
      expect(html).not.toContain('<script')
      expect(html).not.toContain('alert(1)<')
      expect(html).not.toContain('Pricing')
    }
    expect(clearnetMarkup({ name: hostile })).toContain('<b>b1dz.com&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;</b>')
    // Only plain lowercase hostnames are taken from the file; anything else in it is left out, not repaired.
    const taken = parsePricingHosts(['ok.example', 'Upper.example', 'a"b.example', '<script>.example', "x'y.example", 'a&b.example', 'nodot', 'a b.example', '-bad.example', 'bad-.example', 'x..example', '.example', 'example.', 'ok.example/pricing', 'https://ok.example', ' ok.example', 42, null, ['nested.example'], { host: 'object.example' }, 'ok.example'])
    expect([...taken]).toEqual(['ok.example'])
    for (const notAList of [null, undefined, 'b1dz.com', 7, { 0: 'b1dz.com', length: 1 }]) expect(parsePricingHosts(notAList).size).toBe(0)
  })

  it('serves the same fragments at /snippets/footer.html and .tmpl, markers included', async () => {
    const app = createApp({ keys: {} })
    const get = (path: string) => app.request(path, {}, { ip: '203.0.113.7' })
    const clear = await get('/snippets/footer.html?site=profullstack.com')
    expect(clear.status).toBe(200)
    expect(clear.headers.get('content-type')).toContain('text/html')
    const clearBody = await clear.text()
    expect(clearBody).toBe(snippetFor('profullstack.com')!)
    expect(clearBody).toContain('<a href="https://profullstack.com/pricing">Pricing</a><a href="https://profullstack.com/list">All sites</a>')
    expect(clearBody).toContain('data-pit-footer data-net-footer>')
    expect(clearBody).not.toMatch(/pit\.world|moshpit|moshcode/i)
    const pit = await (await get('/snippets/footer.html?site=https%3A%2F%2FSK33P.pwa.pit.world%2F')).text()
    expect(pit).toContain('<a href="https://sk33p.pwa.pit.world/pricing">Pricing</a><a href="https://pit.world/">Search</a>')
    expect(pit).toContain('data-pit-footer>')
    expect(pit).not.toContain('data-net-footer')
    expect(await (await get('/snippets/footer.tmpl?site=sk33p.pwa.pit.world')).text()).toBe(pit)
    expect(sha256(await (await get('/snippets/footer.html?site=hqterm.sh')).text())).toBe('a99d58492c440473525fe0a9b279e51c88350578c095eb0c77a90de0f1b63700')
    expect(sha256(await (await get('/snippets/footer.html?site=radio.pit.world')).text())).toBe('b3d2f3f3b7f866b65842b057c69cc358ca5deba61d680509400c0bb3c7845d84')
    expect((await get(`/snippets/footer.html?site=${encodeURIComponent('b1dz.com"><script>alert(1)</script>')}`)).status).toBe(400)
  })
})
