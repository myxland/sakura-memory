#!/usr/bin/env node
/** v59 记忆 audience 权限过滤。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MA-1 敏感记忆按 audience 过滤', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const a = m.memory.remember({ text: '只给主人的秘密', origin: 'imported', sensitivity: 'sensitive', approved: true })
    assert(a.ok, JSON.stringify(a))
    const owner = m.memory.recall({ query: '秘密', k: 5, audienceRole: 'owner' })
    const friend = m.memory.recall({ query: '秘密', k: 5, audienceRole: 'friend' })
    assert((owner.data?.hits ?? []).some((x) => x.sensitivity === 'sensitive'), 'owner 应看到')
    assert(!(friend.data?.hits ?? []).some((x) => x.sensitivity === 'sensitive'), 'friend 不应看到')
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
