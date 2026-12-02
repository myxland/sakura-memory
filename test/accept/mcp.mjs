#!/usr/bin/env node
/** v54 MCP JSON-RPC 最小验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { handleMcp } from '../../lib/mcp.js'

let pass = 0; let fail = 0
const check = async (name, fn) => { try { await fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

await check('MCP-1 initialize/tools/list', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k') })
  try {
    const init = await handleMcp({ jsonrpc: '2.0', id: 1, method: 'initialize' }, { mind: m })
    assert(init.result?.serverInfo?.name === 'dsh-mind', JSON.stringify(init))
    const list = await handleMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { mind: m })
    assert(list.result?.tools?.some((x) => x.name === 'memory_search'), JSON.stringify(list))
    const call = await handleMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'memory_remember', arguments: { text: '测试记忆' } } }, { mind: m })
    assert(call.result?.content?.[0]?.text?.includes('ok'), JSON.stringify(call))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
