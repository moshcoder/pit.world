import { expect, test } from 'bun:test'
import { AGENTIC_CRM_HOST, agenticCrmRequest } from '../src/agentic-crm.js'

test('redirects the public CRM to HTTPS, keeping its path and query', async () => {
  const response = await agenticCrmRequest(new Request(`http://${AGENTIC_CRM_HOST}/mcp?x=1`), 'http', '127.0.0.1')
  expect(response.status).toBe(301)
  expect(response.headers.get('location')).toBe(`https://${AGENTIC_CRM_HOST}/mcp?x=1`)
})

test('sends MCP and session traffic to the fixed app and keeps separate cookies', async () => {
  const request = new Request(`https://${AGENTIC_CRM_HOST}/mcp?x=1`, {
    method: 'POST', body: '{"jsonrpc":"2.0"}',
    headers: { authorization: 'Bearer example', 'mcp-protocol-version': '2025-11-25',
      cookie: 'crm=example', origin: `https://${AGENTIC_CRM_HOST}`, 'x-forwarded-for': 'forged' },
  })
  const handle = async (url: string | URL | Request, options?: RequestInit) => {
    expect(String(url)).toBe('http://127.0.0.1:7777/a/bb8249b225e031c1eed3/mcp?x=1')
    expect(options?.method).toBe('POST')
    expect(options?.redirect).toBe('manual')
    const headers = new Headers(options?.headers)
    expect(headers.get('authorization')).toBe('Bearer example')
    expect(headers.get('mcp-protocol-version')).toBe('2025-11-25')
    expect(headers.get('cookie')).toBe('crm=example')
    expect(headers.get('origin')).toBe(`https://${AGENTIC_CRM_HOST}`)
    expect(headers.get('x-forwarded-for')).toBe('192.0.2.4')
    expect(await new Response(options?.body).text()).toBe('{"jsonrpc":"2.0"}')
    return new Response(null, { status: 202, headers: [['set-cookie', 'first=1'], ['set-cookie', 'second=2']] })
  }
  const response = await agenticCrmRequest(request, 'https', '192.0.2.4', handle as typeof fetch)
  expect(response.status).toBe(202)
  expect(response.headers.getSetCookie()).toEqual(['first=1', 'second=2'])
})
