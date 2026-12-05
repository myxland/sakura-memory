#!/usr/bin/env node
/** v61 embedding 配置读写/掩码。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { embeddingConfigView, saveOnlineConfig } from '../../lib/sem/embedding-config.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('EC-1 保存/读取/掩码', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ec-'))
  const file = path.join(root, 'embedding.txt')
  try {
    const r = saveOnlineConfig({ key: 'sk-test-1234567890', url: 'https://example.com/v1/', model: 'text-embedding-v2', dim: 1536, prefer: 'online' }, { file })
    assert(r.ok, JSON.stringify(r))
    const v = embeddingConfigView({ file })
    assert(v.online.configured && v.online.model === 'text-embedding-v2', JSON.stringify(v.online))
    assert(v.online.keyMasked.includes('****'), v.online.keyMasked)
    assert(!JSON.stringify(v).includes('1234567890'), '不应返回完整 key')
    const r2 = saveOnlineConfig({ key: '', url: 'https://example.com/v1', model: 'text-embedding-v2', dim: 1536, prefer: 'local' }, { file })
    assert(r2.ok && embeddingConfigView({ file }).online.prefer === 'local', 'prefer save')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
