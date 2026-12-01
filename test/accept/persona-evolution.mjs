#!/usr/bin/env node
/** S2 性格养成：300 轮反馈驱动的漂移，验证上限、弧线、历史。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { driftTrait, getTraits } from '../../lib/persona/traits.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-20T10:00:00+08:00')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const db = mind.db

await check('SIM-2', '300 轮反馈：漂移受预算/弧线约束', async () => {
  const before = getTraits(db)
  const dims = Object.keys(before).filter((d) => before[d] && before[d].core !== 1 && before[d].evolution_enabled !== 0)
  assert(dims.length > 0, '没有可漂移维度')
  const dim = dims.includes('warmth') ? 'warmth' : dims[0]
  let ok = 0
  let denied = 0
  const reasons = new Map()
  for (let i = 0; i < 300; i += 1) {
    const delta = i % 2 === 0 ? 0.5 : -0.2
    const r = driftTrait(db, { dim, delta, reason: '反馈 ' + (i + 1), nowMs: T0 + i * 1000 })
    if (r.ok) ok += 1
    else { denied += 1; reasons.set(r.code, (reasons.get(r.code) ?? 0) + 1) }
  }
  assert(ok > 0, '至少应有一次成功漂移')
  assert(denied > 0, '300 次连续漂移应触发预算/弧线拒绝')
  const after = getTraits(db)[dim]
  assert(Number(after.value) >= 0 && Number(after.value) <= 100, '值越界')
  const row = db.prepare('SELECT arc_lo, arc_hi FROM traits WHERE dim = ?').get(dim)
  assert(Number(after.value) >= Number(row.arc_lo) - 1e-9 && Number(after.value) <= Number(row.arc_hi) + 1e-9, '超出成长弧线')
  const hist = Number(db.prepare('SELECT COUNT(*) AS c FROM trait_history WHERE dim = ?').get(dim)?.c ?? 0)
  eq(hist, ok, '历史条数应等于成功次数')
  return `成功 ${ok} / 拒绝 ${denied}（${[...reasons.keys()].join(',')}）`
})

await check('SIM-2B', '核心维度不可漂移', async () => {
  const traits = getTraits(db)
  const core = Object.keys(traits).find((d) => traits[d]?.core === 1)
  if (!core) return '当前没有核心维度（跳过）'
  const r = driftTrait(db, { dim: core, delta: 0.1, reason: 'x', nowMs: T0 })
  assert(r.ok === false && r.code === 'POLICY_DENIED', '核心维度应拒绝：' + JSON.stringify(r))
  return '核心锁定'
})

try { mind.close?.() } catch { /* ignore */ }
fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 性格养成（S2）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
