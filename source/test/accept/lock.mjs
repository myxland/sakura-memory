#!/usr/bin/env node
/** A2 应用层锁（B 方案）行为：单写者、二手只读、释放后可取。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { acquire } from '../../lib/sys/lock.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('LOCK-1 第一个实例取得写权', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'))
  const a = acquire(dir, { nowMs: Date.now() })
  assert(a.ok && a.mode === 'write', JSON.stringify(a))
  a.release()
  fs.rmSync(dir, { recursive: true, force: true })
})
check('LOCK-2 第二个实例只读', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'))
  const a = acquire(dir, { nowMs: Date.now() })
  assert(a.ok, 'first')
  const b = acquire(dir, { nowMs: Date.now() + 1000 })
  assert(!b.ok && b.mode === 'readonly' && b.state === 'held', JSON.stringify(b))
  a.release()
  fs.rmSync(dir, { recursive: true, force: true })
})
check('LOCK-3 释放后可重新取得', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'))
  const a = acquire(dir, { nowMs: Date.now() })
  a.release()
  const b = acquire(dir, { nowMs: Date.now() + 2000 })
  assert(b.ok && b.mode === 'write', JSON.stringify(b))
  b.release()
  fs.rmSync(dir, { recursive: true, force: true })
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
