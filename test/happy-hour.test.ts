import { expect, test } from 'bun:test'
import { HAPPY_HOUR_HOST, happyHourRequest } from '../src/happy-hour.js'

test('serves Happy Hour reports and assets from the fixed gateway without visitor credentials', async () => {
  for (const path of ['/crawler', '/status', '/dashboard.css', '/healthz']) {
    const req = new Request(`https://${HAPPY_HOUR_HOST}${path}?x=1`, { headers: { cookie: 'session=private' } })
    const fetcher = async (url: string | URL | Request, options?: RequestInit) => {
      expect(String(url)).toBe('http://127.0.0.1:7777/a/ca9fd765ba8013448cce' + path + '?x=1')
      expect(new Headers(options?.headers).has('cookie')).toBe(false)
      return new Response('report', { status: 503 })
    }
    const res = await happyHourRequest(req, 'https', fetcher as typeof fetch)
    expect(res.status).toBe(503)
    expect(await res.text()).toBe('report')
  }
})

test('redirects to HTTPS and rejects unlisted routes and writes', async () => {
  const url = 'http://' + HAPPY_HOUR_HOST + '/status?x=1'
  const redirect = await happyHourRequest(new Request(url), 'http')
  expect(redirect.headers.get('location')).toBe(url.replace('http:', 'https:'))
  expect((await happyHourRequest(new Request(url, { method: 'POST' }), 'https')).status).toBe(405)
  expect((await happyHourRequest(new Request('https://' + HAPPY_HOUR_HOST + '/admin'), 'https')).status).toBe(404)
})
