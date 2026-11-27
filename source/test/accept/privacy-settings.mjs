#!/usr/bin/env node
/** V35-9 隐私设置。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { getPrivacySettings, setPrivacySettings, privacyAllowsSecrets, privacyAllowsBoundaries } from '../../lib/self/privacy-settings.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('PRIV-1 默认值/更新/非法值', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'priv-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const d = getPrivacySettings(m.db)
    assert(d.secretAccess === 'owner' && d.redactSensitive === true, JSON.stringify(d))
    const r = setPrivacySettings(m.db, { secretAccess: 'ask', redactSensitive: false })
    assert(r.ok && r.settings.secretAccess === 'ask' && r.settings.redactSensitive === false, JSON.stringify(r))
    const bad = setPrivacySettings(m.db, { secretAccess: 'hack' })
    assert(bad.settings.secretAccess === 'ask', JSON.stringify(bad))
    assert(privacyAllowsSecrets({ secretAccess: 'owner' }) === true, 'owner')
    assert(privacyAllowsSecrets({ secretAccess: 'ask' }) === false, 'ask')
    assert(privacyAllowsBoundaries({ showBoundaries: false }) === false, 'boundary off')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
