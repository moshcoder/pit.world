import { describe, expect, it } from 'bun:test'
import { bundledTemplate, renderFooter } from '@profullstack/footer'
import { footerIcon, footerIconPath, footerIconResponse } from '../src/footer-icons.ts'
import { ownOutsideIcons, ringFooter, ringFooterOptions, setRingFooter } from '../src/ring-footer.ts'

const png = new Uint8Array([137, 80, 78, 71])
const answers = (body: BodyInit | null, type: string, status = 200) => {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, ...(init ? { init } : {}) })
    return new Response(body, { status, headers: { 'content-type': type } })
  }) as unknown as typeof fetch
  return { calls, impl }
}
const idOf = (url: string) => footerIconPath(url).slice('/pfs-icon/'.length)

describe('footer icons from our own host', () => {
  it('rewrites outside pictures, decodes the address, and leaves our own hosts alone', () => {
    const out = ownOutsideIcons('<img class="x" src="https://www.google.com/s2/favicons?domain=a.example&amp;sz=64" alt="A"><img src="https://pwamart.com/icon.svg" alt="P">')
    expect(out).toBe(`<img class="x" src="${footerIconPath('https://www.google.com/s2/favicons?domain=a.example&sz=64')}" alt="A"><img src="https://pwamart.com/icon.svg" alt="P">`)
  })

  it('fetches each picture once for everyone, and only ones a footer named', async () => {
    const up = answers(png, 'image/png')
    const id = idOf('https://icons.example/once.png')
    const [a, b] = await Promise.all([footerIcon(id, up.impl), footerIcon(id, up.impl)])
    expect(a?.type).toBe('image/png')
    expect(b?.body.length).toBe(4)
    await footerIcon(id, up.impl)
    expect(up.calls.map((c) => c.url)).toEqual(['https://icons.example/once.png'])
    expect(await footerIcon('0123456789abcdef', up.impl)).toBeNull()
    expect(up.calls.length).toBe(1)
  })

  it('keeps the generic picture a favicon service sends with a 404, and refuses anything not a picture', async () => {
    expect((await footerIcon(idOf('https://icons.example/globe'), answers(png, 'image/png', 404).impl))?.type).toBe('image/png')
    expect((await footerIconResponse(idOf('https://icons.example/page'), answers('<script>1</script>', 'text/html').impl)).status).toBe(404)
  })

  it('keeps the last good picture when a refresh fails', async () => {
    const id = idOf('https://icons.example/flaky.png')
    await footerIcon(id, answers(png, 'image/png').impl, 0)
    expect((await footerIcon(id, answers(null, 'text/plain', 500).impl, 8 * 24 * 3_600_000))?.type).toBe('image/png')
  })

  it('serves a picture that can run nothing as our origin', async () => {
    const res = await footerIconResponse(idOf('https://icons.example/a.svg'), answers('<svg/>', 'image/svg+xml').impl)
    expect(res.headers.get('content-security-policy')).toContain('sandbox')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('accepts a refreshed footer with every launch-directory icon', () => {
    const before = ringFooter()
    const next = renderFooter(bundledTemplate, ringFooterOptions([]))
    expect(next.length).toBeGreaterThan(64_000)
    expect(setRingFooter(next, bundledTemplate.css)).toBe(true)
    expect(ringFooter()).not.toContain('www.google.com')
    if (before) setRingFooter(before) // the page tests share this module's footer
  })
})
