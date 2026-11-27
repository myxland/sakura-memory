#!/usr/bin/env node
/** P1-11 秘密：有 KEK 时加密，无 KEK 不泄露明文。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addSecret, listSecrets, secretBrief } from '../../lib/self/secrets.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('SEC-1 加密写入/解密读取', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = addSecret(m.db, { text: '他怕黑，别笑他', withName: '小樱', kek: m.kek })
    assert(r.ok && r.item.enc === true, JSON.stringify(r))
    const plain = listSecrets(m.db)
    assert(plain[0].text === '[加密]', JSON.stringify(plain))
    const read = listSecrets(m.db, { kek: m.kek })
    assert(read[0].text.includes('怕黑'), JSON.stringify(read))
    assert(secretBrief(m.db, { withName: '小樱', kek: m.kek }).includes('怕黑'), 'brief')
    assert(secretBrief(m.db, { withName: '别人', kek: m.kek }) === '', '别人不提')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
