#!/usr/bin/env node
/** v60 在线 embedding 配置解析（不打印 key，不发请求）。 */
import { loadOnlineConfig } from '../../lib/sem/online-embedding.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('OE-1 读取配置', () => {
  const c = loadOnlineConfig()
  assert(c.ok, JSON.stringify({ ok: c.ok, reason: c.reason }))
  assert(c.model === 'text-embedding-v2', c.model)
  assert(c.dim === 1536, String(c.dim))
  assert(/^https:\/\//.test(c.url), c.url)
  assert(c.key && c.key.startsWith('sk-'), 'key 应存在（测试不打印）')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
