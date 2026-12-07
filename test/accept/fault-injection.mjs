#!/usr/bin/env node
/** v63 故障注入：配置/导入不崩，返回可解释错误。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadOnlineConfig } from '../../lib/sem/online-embedding.js'
import { saveOnlineConfig } from '../../lib/sem/embedding-config.js'
import { runImport } from '../../lib/port/import.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('FI-1 配置缺失不崩', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fi-'))
  const old = process.cwd()
  try {
    process.chdir(root)
    const r = loadOnlineConfig({ file: path.join(root, 'no-such-embedding.txt') })
    assert(!r.ok && r.reason === 'online_embedding_not_configured', 'missing config should fail')
  } finally { process.chdir(old); fs.rmSync(root, { recursive: true, force: true }) }
})

check('FI-2 非法 URL 被拒', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fi-'))
  const file = path.join(root, 'embedding.txt')
  try {
    const r = saveOnlineConfig({ key: 'sk-x', url: 'not a url', model: 'm' }, { file })
    assert(!r.ok && /url/.test(r.error), JSON.stringify(r))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})



{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fi-'))
  try {
    const r = await runImport({ dataDir: path.join(root, 'd'), db: null, text: '   ' })
    assert(!r.ok && String(r.reason).includes('text'), JSON.stringify(r))
    pass += 1
    console.log('- ✅ FI-3 空导入返回验证错误')
  } catch (e) { fail += 1; console.log('- ❌ FI-3 空导入：' + e.message) } finally { fs.rmSync(root, { recursive: true, force: true }) }
}

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
