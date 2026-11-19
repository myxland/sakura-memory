#!/usr/bin/env node
/** 冲突修复（REPAIR）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { startConflict, advanceRepair, repairBrief, repairState } from '../../lib/self/repair.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('REPAIR-1', '吵架后先冷战：不秒道歉、不讨好', async () => {
  const e = env()
  const r = startConflict(e.db, { note: '为了回帖的事吵了', nowMs: T0 })
  assert(r.ok && r.state.stage === 'cold', '冷战')
  const brief = repairBrief(e.db)
  assert(brief.includes('不秒道歉') && brief.includes('不翻旧账'), '约束：' + brief)
  e.cleanup()
  return '冷战'
})

await check('REPAIR-2', '只能往前走：cold→thaw→repair→resolved', async () => {
  const e = env()
  startConflict(e.db, { nowMs: T0 })
  eq(advanceRepair(e.db, { stage: 'repair' }).state.stage, 'repair', '跳到修复')
  eq(advanceRepair(e.db, { stage: 'cold' }).reason, 'cannot_go_back', '不能倒退')
  eq(advanceRepair(e.db, { stage: 'resolved' }).state.stage, 'resolved', '已修复')
  eq(repairBrief(e.db), '', '修复后不再提')
  e.cleanup()
  return '阶段'
})

await check('REPAIR-3', '冷战进注入；修复后不占预算', async () => {
  const e = env()
  startConflict(e.db, { nowMs: T0 })
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗' })
  assert((String(inj.tail) + String(inj.state)).includes('还在别扭'), '注入：' + String(inj.tail).slice(0, 160))
  advanceRepair(e.db, { stage: 'resolved' })
  const inj2 = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗' })
  assert(!(String(inj2.tail) + String(inj2.state)).includes('还在别扭'), '修复后不注入')
  e.cleanup()
  return '注入/退出'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 冲突修复（REPAIR）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
