#!/usr/bin/env node
/** P0-1 入口级核对：21 个 METHODS 是否真的挂在 createMind 上。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind, METHODS } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'methods-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const missing = []
try {
  for (const name of METHODS) {
    const [ns, fn] = String(name).split('.')
    const impl = fn ? mind?.[ns]?.[fn] : mind?.[ns]
    if (typeof impl !== 'function' && !(impl && typeof impl.check === 'function')) missing.push(name)
  }
  if (missing.length) throw new Error('缺少入口：' + missing.join(', '))
  pass += 1
  console.log(`- ✅ API-1 ${METHODS.length} 个方法入口存在`)
} catch (e) { fail += 1; console.log('- ❌ API-1：' + e.message) } finally { mind.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
