#!/usr/bin/env node
/** P2-01：显式启用时 startup/shutdown 入 L0，默认不写。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { readArchiveDay } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-'))
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong', systemEvents: true })
  const started = readArchiveDay(m)
  assert(started.some((x) => x.kind === 'system' && x.text === 'system:startup'), JSON.stringify(started.map((x) => x.text)))
  m.close?.()
  const stopped = readArchiveDay({ dataDir: path.join(root, 'd') })
  assert(stopped.some((x) => x.kind === 'system' && x.text === 'system:shutdown'), JSON.stringify(stopped.map((x) => x.text)))
  const plain = createMind({ dataDir: path.join(root, 'n'), keystore: path.join(root, 'nk'), tz: 'Asia/Hong_Kong' })
  const none = readArchiveDay(plain)
  assert(!none.some((x) => x.kind === 'system'), '默认不应写系统事件')
  plain.close?.()
  pass += 1; console.log('- ✅ SYS-LIFE-1 startup/shutdown/默认不写')
} catch (e) { fail += 1; console.log('- ❌ SYS-LIFE-1：' + e.message) } finally { fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
