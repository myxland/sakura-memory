#!/usr/bin/env node
/** §16.5-11：有删除但账本不可用 → 召回必须阻断。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { layout } from '../../lib/sys/paths.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const r = m.memory.remember({ text: '会被删除的记忆', gist: '删除测试' })
  assert(r.ok, JSON.stringify(r))
  const id = r.data?.id ?? r.data?.data?.id
  const f = m.memory.forget({ id, reason: 'test', hard: true })
  assert(f.ok, JSON.stringify(f))
  const led = layout(m.dataDir).ledger
  const moved = led + '.moved'
  fs.renameSync(led, moved)
  const out = m.memory.recall({ query: '会被删除的记忆' })
  assert(out.ok === false && String(out.error?.message ?? '').includes('no-ledger'), JSON.stringify(out))
  fs.renameSync(moved, led)
  pass += 1; console.log('- ✅ LEDGER-1 账本缺失时召回阻断')
} catch (e) { fail += 1; console.log('- ❌ LEDGER-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
