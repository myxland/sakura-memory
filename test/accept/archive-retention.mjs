#!/usr/bin/env node
/** L0 归档保留：计划、显式删除、按天裁剪。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive, getArchiveRetention, setArchiveRetention } from '../../lib/archive/compat.js'
import { archivePlan, deleteArchiveDay, trimArchive, archiveTombstones } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ret-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const now = Date.UTC(2026, 11, 10, 12, 0, 0)
  appendArchive(m, { role: 'user', text: '今天', nowMs: now, allowHistorical: true })
  appendArchive(m, { role: 'user', text: '上个月', nowMs: now - 40 * 86400000, allowHistorical: true })
  assert(setArchiveRetention(m, 10).ok && getArchiveRetention(m) === 10, 'retention set')
  const plan = archivePlan(m, { keepDays: 30, nowMs: now })
  assert(plan.length === 2 && plan.filter((x) => x.old).length === 1, JSON.stringify(plan))
  assert(!deleteArchiveDay(m, plan[0].day, { confirm: 'no' }).ok, '需确认')
  const d = deleteArchiveDay(m, plan.find((x) => x.old).day, { confirm: 'DELETE', nowMs: now })
  assert(d.ok, JSON.stringify(d))
  assert(archiveTombstones(m).length === 1, 'tombstone')
  const t = trimArchive(m, { keepDays: 30, confirm: 'DELETE', nowMs: now })
  assert(t.ok, JSON.stringify(t))
  pass += 1; console.log('- ✅ RET-1 归档保留/删除')
} catch (e) { fail += 1; console.log('- ❌ RET-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
