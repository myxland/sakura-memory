#!/usr/bin/env node
/** v54 批次 3 运行验收：需 DSH 已重启。 */
import { chromium } from 'playwright-core'

const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
const out = await p.evaluate(async () => {
  const post = async (path, body) => {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const text = await r.text()
    try { return { status: r.status, json: JSON.parse(text) } } catch { return { status: r.status, json: { ok: false, error: text.slice(0, 80) } } }
  }
  const mcp = await post('api/dsh-mind/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize' })
  const list = await post('api/dsh-mind/cards', { op: 'list' })
  const id = list.json?.cards?.[0]?.id
  const tasks = id ? await post('api/dsh-mind/cards', { op: 'scheduleTaskList', id }) : { json: { ok: false } }
  const profiles = await post('api/dsh-mind/diagnostics', { op: 'profiles' })
  return { ok: Boolean(mcp.json?.result?.serverInfo && tasks.json?.ok && profiles.json?.ok), mcp: mcp.json, tasks: tasks.json, profiles: profiles.json }
})
console.log(JSON.stringify(out, null, 2))
await b.close()
process.exit(out.ok ? 0 : 1)
