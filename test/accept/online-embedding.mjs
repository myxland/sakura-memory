#!/usr/bin/env node
/** v60 在线 embedding 配置解析（临时假配置；不读取仓库/本机 key，不发请求）。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadOnlineConfig } from '../../lib/sem/online-embedding.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-'))
const file = path.join(root, 'embedding.txt')
fs.writeFileSync(file, ['key: sk-test-fake', 'openApi兼容url: https://example.test/v1', '模型名称: text-embedding-v2', '维度: 1536'].join('\n'))

check('OE-1 读取配置', () => {
  const c = loadOnlineConfig({ file })
  assert(c.ok, JSON.stringify({ ok: c.ok, reason: c.reason }))
  assert(c.model === 'text-embedding-v2', c.model)
  assert(c.dim === 1536, String(c.dim))
  assert(/^https:\/\//.test(c.url), c.url)
  assert(c.key === 'sk-test-fake', 'key 应存在（测试不打印）')
})

fs.rmSync(root, { recursive: true, force: true })
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
