#!/usr/bin/env node
/** v63 chat 导入别名回归。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'im-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
try {
  const r = await m.memory.import({ mode: 'chat', text: '今天去了商店街，买了草莓。\n她说有点累，但还是笑了。', localFallback: true, acknowledgeExternal: true })
  assert(r.ok && (r.data?.read ?? 0) > 0, JSON.stringify(r.data))
  console.log(`- ✅ IM-1 read=${r.data.read}`)
  pass += 1
} catch (e) { fail += 1; console.log('- ❌ IM-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
