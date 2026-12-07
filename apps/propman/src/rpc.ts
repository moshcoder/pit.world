import {Fault, VERSION} from './core.ts'
import {call, describe, type Ctx} from './tools.ts'

const PROTOCOLS = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']

/** MCP over one JSON-RPC message. Returns null for a notification (nothing to answer). */
export async function rpc(m: any, c: Ctx) {
  const err = (code: number, message: string) => ({jsonrpc: '2.0', id: m?.id ?? null, error: {code, message}})
  if (!m || Array.isArray(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string' || (m.id !== undefined && typeof m.id !== 'string' && typeof m.id !== 'number')) return err(-32600, 'Invalid request')
  if (m.id === undefined) return null
  let result
  if (m.method === 'initialize') {
    result = {
      protocolVersion: PROTOCOLS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : PROTOCOLS.at(-1),
      capabilities: {tools: {}}, serverInfo: {name: 'propman', title: 'Property Manager', version: VERSION},
      instructions: 'Property Manager keeps a landlord\'s properties, units, tenants, leases, rent ledger and maintenance, residential and commercial. Start with summary. Ids are UUIDs returned by the list_ and add_ tools. market_search, geocode and public_listings work without a key and read public records from nichedb.dev; everything else needs the workspace key as a Bearer token. Money is in the workspace\'s own currency, as plain numbers. Ask the person before delete_record, end_lease or publish_listing: the first two change records and the last makes a unit public.',
    }
  } else if (m.method === 'ping') result = {}
  else if (m.method === 'tools/list') result = {tools: describe().map(({needsKey, ...t}) => ({...t, annotations: {readOnlyHint: /^(list_|summary|rent_roll|property_comps|market_search|geocode|public_listings|draft_listing|marketing_advice)/.test(t.name), destructiveHint: t.name === 'delete_record'}}))}
  else if (m.method === 'tools/call') {
    try {
      const value = await call(c, m.params?.name, m.params?.arguments)
      result = {content: [{type: 'text', text: JSON.stringify(value)}]}
    } catch (e) {
      if (!(e instanceof Fault)) console.error('tool failed', m.params?.name, e)
      result = {isError: true, content: [{type: 'text', text: e instanceof Fault ? e.message : 'That did not work on our side. Try again in a moment.'}]}
    }
  } else return err(-32601, 'Method not found')
  return {jsonrpc: '2.0', id: m.id, result}
}
