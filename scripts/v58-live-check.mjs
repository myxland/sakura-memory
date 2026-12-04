#!/usr/bin/env node
/** v58 运行验收：cardContext / cardExplain / 关系注入。重启 DSH 后运行。 */
import { chromium } from 'playwright-core'

const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
const out = await p.evaluate(async () => {
  const call = async (op, extra = {}) => {
    const r = await fetch('api/dsh-mind/cards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...extra }) })
    const text = await r.text()
    try { return JSON.parse(text) } catch { return { ok: false, error: text.slice(0, 120) } }
  }
  const list = await call('list')
  const id = list.cards?.[0]?.id
  if (!id) return { ok: false, error: 'no_card' }
  const world = await call('cardContext', { id, section: 'world' })
  const named = await call('cardExplain', { id, query: '知世姐今天来吗' })
  const pronoun = await call('cardExplain', { id, query: '她今天来吗' })
  const ctxSearch = await call('cardContextSearch', { id, query: '现在几点了' })
  return {
    ok: Boolean(world.ok && named.ok && pronoun.ok && ctxSearch.ok && named.tail.includes('【关于知世】') && pronoun.tail.includes('【关于知世】')),
    id,
    world,
    named: { ok: named.ok, hasPerson: named.tail?.includes('【关于知世】') },
    pronoun: { ok: pronoun.ok, hasPerson: pronoun.tail?.includes('【关于知世】') },
    ctxSearch,
  }
})
console.log(JSON.stringify(out, null, 2))
await b.close()
process.exit(out.ok ? 0 : 1)
