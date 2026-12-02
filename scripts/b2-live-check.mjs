#!/usr/bin/env node
/** v54 批次 2 运行验收：需 DSH 已重启并加载新后端。 */
import { chromium } from 'playwright-core'

const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
const out = await p.evaluate(async () => {
  const call = async (op, extra = {}) => {
    const r = await fetch('api/dsh-mind/cards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...extra }) })
    return { status: r.status, json: await r.json() }
  }
  const list = await call('list')
  const id = list.json?.cards?.[0]?.id
  if (!id) return { ok: false, error: 'no_card' }
  const affect = await call('affectBody', { id })
  const rel = await call('relationshipStages', { id })
  const cite = await call('lastCitation', { id })
  return {
    ok: Boolean(affect.json?.ok && rel.json?.ok && cite.json?.ok),
    id,
    affect: affect.json,
    relationship: rel.json,
    citation: cite.json,
  }
})
console.log(JSON.stringify(out, null, 2))
await b.close()
process.exit(out.ok ? 0 : 1)
