/** v54 MCP JSON-RPC 最小服务：initialize / tools/list / tools/call。 */
const PROTOCOL = '2025-03-26'

const TOOLS = [
  { name: 'memory_search', description: 'Search memories', inputSchema: { type: 'object', properties: { query: { type: 'string' }, k: { type: 'number' } }, required: ['query'] } },
  { name: 'memory_remember', description: 'Write a memory', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'persona_state', description: 'Read persona state', inputSchema: { type: 'object', properties: {} } },
  { name: 'task_context', description: 'Resolve task handoff context', inputSchema: { type: 'object', properties: { runId: { type: 'string' } }, required: ['runId'] } },
]

export async function handleMcp(body, { mind, resolveTaskContext } = {}) {
  const id = body?.id ?? null
  const method = String(body?.method ?? '')
  const reply = (result) => ({ jsonrpc: '2.0', id, result })
  const error = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (method === 'initialize') return reply({ protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'dsh-mind', version: '1.0.0' } })
  if (method === 'tools/list') return reply({ tools: TOOLS })
  if (method === 'ping') return reply({})
  if (method !== 'tools/call') return error(-32601, 'method_not_found')
  const name = String(body?.params?.name ?? '')
  const args = body?.params?.arguments ?? {}
  try {
    if (name === 'memory_search') return reply({ content: [{ type: 'text', text: JSON.stringify(mind.memory.recall({ query: String(args.query ?? ''), k: Number(args.k) || 8 }).data?.hits ?? []) }] })
    if (name === 'memory_remember') return reply({ content: [{ type: 'text', text: JSON.stringify(mind.memory.remember({ text: String(args.text ?? ''), origin: 'imported' })) }] })
    if (name === 'persona_state') return reply({ content: [{ type: 'text', text: JSON.stringify(mind.self.report({}).data ?? {}) }] })
    if (name === 'task_context') return reply({ content: [{ type: 'text', text: JSON.stringify(resolveTaskContext(mind.db, { runId: String(args.runId ?? '') })) }] })
    return error(-32602, 'unknown_tool')
  } catch (e) { return error(-32000, String(e?.message ?? e)) }
}
