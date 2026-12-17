import {Fault, VERSION} from './core.ts'
import {call, describe, READ_ONLY, type Ctx} from './tools.ts'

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
      capabilities: {tools: {}}, serverInfo: {name: 'wardrobe', title: 'Wardrobe', version: VERSION},
      instructions: 'Wardrobe lets a person put clothes from Amazon, Walmart, Target and eBay into named wardrobes and share a page where others can buy them. explore, get_wardrobe, find_clothes and preview_link need no key; everything else needs the closet key as a Bearer token. To build a wardrobe: create_wardrobe, then add_item with a product page link for each piece (pass title, price and image yourself when the store does not let us read them), then share_kit for the links to post. Wardrobes are named by slug. Ask the person before delete_wardrobe or remove_item, and before making a private wardrobe public.',
    }
  } else if (m.method === 'ping') result = {}
  else if (m.method === 'tools/list') result = {tools: describe().map(({needsKey, ...t}) => ({...t, annotations: {readOnlyHint: READ_ONLY.test(t.name), destructiveHint: /^(delete_wardrobe|remove_item|remove_store|delete_comment|remove_photo)$/.test(t.name)}}))}
  else if (m.method === 'tools/call') {
    try {
      result = {content: [{type: 'text', text: JSON.stringify(await call(c, m.params?.name, m.params?.arguments))}]}
    } catch (e) {
      if (!(e instanceof Fault)) console.error('tool failed', m.params?.name, e)
      result = {isError: true, content: [{type: 'text', text: e instanceof Fault ? e.message : 'That did not work on our side. Try again in a moment.'}]}
    }
  } else return err(-32601, 'Method not found')
  return {jsonrpc: '2.0', id: m.id, result}
}
