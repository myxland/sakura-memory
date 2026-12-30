#!/usr/bin/env node
/**
 * 记忆质量反馈与体检验收（MQ 系列）。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recordMemoryFeedback, listMemoryFeedback, memoryQualityReport, generateMemoryRepairs, listMemoryRepairs, applyMemoryRepair, runMemoryRepairCycle, getMemoryRepairPolicy, setMemoryRepairPolicy } from '../../lib/sem/quality.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`) }

function fresh(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `mq-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    root,
    mind,
    cleanup() { try { mind.close?.() } catch { /* ignore */ } try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } },
  }
}

function addMemory(mind, text, extra = {}) {
  const r = mind.memory.remember({ text, gist: extra.gist ?? text, salience: 0.6, sensitivity: 'normal', nowMs: extra.nowMs ?? Date.now(), ...extra })
  assert(r.ok, JSON.stringify(r))
  return r.data.id
}

await check('MQ-1', '反馈记录校验、列表过滤与 useful 轻量强化', async () => {
  const e = fresh('1')
  try {
    const id = addMemory(e.mind, '她喜欢在雨天听爵士')
    const bad1 = recordMemoryFeedback(e.mind.db, { memoryId: '', signal: 'useful' })
    eq(bad1.ok, false, '缺 memoryId')
    const bad2 = recordMemoryFeedback(e.mind.db, { memoryId: id, signal: 'bad_signal' })
    eq(bad2.ok, false, '非法信号')
    eq(bad2.reason, 'invalid_signal', '信号错误原因')
    const bad3 = recordMemoryFeedback(e.mind.db, { memoryId: 'mem_missing', signal: 'useful' })
    eq(bad3.ok, false, '记忆不存在')
    const before = e.mind.db.prepare('SELECT last_reinforced_at FROM memories WHERE id = ?').get(id).last_reinforced_at
    const ok1 = recordMemoryFeedback(e.mind.db, { memoryId: id, signal: 'useful', note: '答到点上了', nowMs: 1_700_000_000_000 })
    assert(ok1.ok, JSON.stringify(ok1))
    eq(ok1.effect, 'reinforced', 'useful 强化')
    const after = e.mind.db.prepare('SELECT last_reinforced_at FROM memories WHERE id = ?').get(id).last_reinforced_at
    assert(after && after !== before, 'last_reinforced_at 应更新')
    const ok2 = recordMemoryFeedback(e.mind.db, { memoryId: id, signal: 'wrong', note: '记错了', nowMs: 1_700_000_000_100 })
    assert(ok2.ok && ok2.effect === 'recorded', JSON.stringify(ok2))
    const all = listMemoryFeedback(e.mind.db, { memoryId: id, limit: 10 })
    eq(all.length, 2, '两条反馈')
    eq(listMemoryFeedback(e.mind.db, { signal: 'wrong', limit: 10 }).length, 1, '按信号过滤')
    return '校验/过滤/强化正常'
  } finally { e.cleanup() }
})

await check('MQ-2', '体检统计重复、冲突、陈旧、低置信并给出问题与下一步', async () => {
  const e = fresh('2')
  try {
    const a = addMemory(e.mind, '重复概括的记忆 A', { gist: '同一个概括' })
    const b = addMemory(e.mind, '重复概括的记忆 B', { gist: '同一个概括' })
    const c = addMemory(e.mind, '冲突事实值一', { gist: '事实一' })
    const d = addMemory(e.mind, '冲突事实值二', { gist: '事实二' })
    const old = addMemory(e.mind, '很久没被想起的旧事', { gist: '旧事', nowMs: Date.now() - 400 * 86400e3 })
    const upd = (id, sql, ...args) => e.mind.db.prepare(`UPDATE memories SET ${sql} WHERE id = ?`).run(...args, id)
    upd(c, "fact_key = '用户.城市', value = '上海', confidence = 0.9")
    upd(d, "fact_key = '用户.城市', value = '北京', confidence = 0.9")
    upd(a, "lifecycle = 'active', last_recalled_at = NULL")
    upd(b, "lifecycle = 'active', last_recalled_at = NULL")
    upd(old, 'created_at = ?, last_recalled_at = NULL', new Date(Date.now() - 400 * 86400e3).toISOString())
    const report = memoryQualityReport(e.mind.db, { nowMs: Date.now(), staleDays: 90 })
    eq(report.ok, false, '存在高危冲突时报告 ok=false')
    assert(report.total >= 5 && report.active >= 5, '计数')
    assert(report.duplicateGroups >= 1, `重复组：${report.duplicateGroups}`)
    assert(report.factConflicts >= 1, `冲突：${report.factConflicts}`)
    assert(report.stale >= 1, `陈旧：${report.stale}`)
    assert(report.issues.some((i) => i.kind === 'fact_conflict' && i.severity === 'high'), '冲突问题')
    assert(report.issues.some((i) => i.kind === 'duplicate_gist'), '重复问题')
    assert(report.issues.some((i) => i.kind === 'stale_unrecalled'), '陈旧问题')
    assert(report.samples.duplicateIds.length >= 2, '重复样本 id')
    assert(report.samples.conflictKeys.includes('用户.城市'), '冲突键')
    assert(report.samples.staleIds.includes(old), '陈旧样本')
    assert(report.score < 100, `分数应扣减：${report.score}`)
    return `score=${report.score} dup=${report.duplicateGroups} conflict=${report.factConflicts} stale=${report.stale}`
  } finally { e.cleanup() }
})

await check('MQ-3', '体检与反馈不泄漏记忆正文；负反馈计入问题', async () => {
  const e = fresh('3')
  try {
    const secret = '正文不应出现在体检报告的独特句子-ZEBRA-9173'
    const id = addMemory(e.mind, secret, { gist: '无害概括' })
    const before = memoryQualityReport(e.mind.db, { nowMs: Date.now() })
    assert(before.ok, '无问题时报告 ok=true')
    const fb = recordMemoryFeedback(e.mind.db, { memoryId: id, signal: 'should_forget', note: '用户要求' })
    assert(fb.ok, JSON.stringify(fb))
    const after = memoryQualityReport(e.mind.db, { nowMs: Date.now() })
    assert(after.feedback.should_forget === 1, '负反馈计数')
    assert(after.issues.some((i) => i.kind === 'negative_feedback'), '负反馈问题')
    assert(after.samples.negativeIds.some((x) => x.id === id && x.count === 1), '负反馈样本')
    assert(after.score < before.score, `分数应下降：${before.score} → ${after.score}`)
    const text = JSON.stringify(after) + JSON.stringify(listMemoryFeedback(e.mind.db, { limit: 20 }))
    assert(!text.includes(secret), '报告/反馈列表不应包含正文')
    assert(!text.includes('ZEBRA-9173'), '独特正文片段不应出现')
    return `score ${before.score}→${after.score}，无正文泄漏`
  } finally { e.cleanup() }
})

await check('MQ-4', '负反馈生成修复候选；归档/删除需正确确认并走生命周期', async () => {
  const e = fresh('4')
  try {
    const m1 = addMemory(e.mind, '会被归档的错误记忆')
    const m2 = addMemory(e.mind, '会被删除的记忆')
    const m3 = addMemory(e.mind, '有用的记忆')
    recordMemoryFeedback(e.mind.db, { memoryId: m1, signal: 'wrong', note: '记错了' })
    recordMemoryFeedback(e.mind.db, { memoryId: m2, signal: 'should_forget', note: '用户要求' })
    recordMemoryFeedback(e.mind.db, { memoryId: m3, signal: 'useful' })
    const gen = generateMemoryRepairs(e.mind.db, { nowMs: 1_700_000_060_000 })
    assert(gen.ok && gen.created === 2, JSON.stringify(gen))
    const gen2 = generateMemoryRepairs(e.mind.db, { nowMs: 1_700_000_060_100 })
    eq(gen2.created, 0, '同一反馈不重复生成')
    const pending = listMemoryRepairs(e.mind.db, { status: 'pending' })
    eq(pending.length, 2, '两条待处理')
    assert(pending.every((x) => x.action === 'archive'), '默认动作归档')
    const r1 = applyMemoryRepair(e.mind.db, { id: pending.find((x) => x.memoryId === m1).id, action: 'archive', dataDir: e.mind.dataDir, nowMs: 1_700_000_061_000 })
    assert(r1.ok && r1.status === 'applied', JSON.stringify(r1))
    eq(e.mind.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(m1).lifecycle, 'archived', 'm1 已归档')
    const r1b = applyMemoryRepair(e.mind.db, { id: pending.find((x) => x.memoryId === m1).id, action: 'archive', dataDir: e.mind.dataDir })
    eq(r1b.ok, false, '已应用不可重复应用')
    const rep2 = pending.find((x) => x.memoryId === m2)
    const noConfirm = applyMemoryRepair(e.mind.db, { id: rep2.id, action: 'delete', dataDir: e.mind.dataDir })
    eq(noConfirm.ok, false, '删除需显式确认')
    eq(noConfirm.reason, 'confirm_delete_required', '确认原因')
    eq(e.mind.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(m2).lifecycle, 'active', '未确认不改状态')
    const del = applyMemoryRepair(e.mind.db, { id: rep2.id, action: 'delete', dataDir: e.mind.dataDir, confirmDelete: true, nowMs: 1_700_000_062_000 })
    assert(del.ok && del.status === 'applied' && del.action === 'delete', JSON.stringify(del))
    eq(e.mind.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(m2).lifecycle, 'deleted', 'm2 已删除')
    eq(listMemoryRepairs(e.mind.db, { memoryId: m3 }).length, 0, '有用反馈不生成修复')
    return '生成/幂等/归档/确认删除正常'
  } finally { e.cleanup() }
})

await check('MQ-5', '周期修复：默认待审，开启 autoArchive 后自动归档且不物理删除', async () => {
  const e = fresh('5')
  try {
    const id = addMemory(e.mind, '用户说不要再提的事')
    recordMemoryFeedback(e.mind.db, { memoryId: id, signal: 'should_forget', note: '别再提' })
    eq(getMemoryRepairPolicy(e.mind.db).autoArchive, false, '默认不自动归档')
    const r1 = runMemoryRepairCycle(e.mind.db, { dataDir: e.mind.dataDir, nowMs: 1_700_000_070_000 })
    assert(r1.ok && r1.generated === 1 && r1.applied === 0 && r1.remaining === 1, JSON.stringify(r1))
    eq(e.mind.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(id).lifecycle, 'active', '默认不改')
    const set = setMemoryRepairPolicy(e.mind.db, { autoArchive: true, maxPerRun: 3 })
    assert(set.ok && set.policy.autoArchive === true, JSON.stringify(set))
    const r2 = runMemoryRepairCycle(e.mind.db, { dataDir: e.mind.dataDir, nowMs: 1_700_000_071_000 })
    assert(r2.ok && r2.applied === 1 && r2.remaining === 0, JSON.stringify(r2))
    eq(e.mind.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(id).lifecycle, 'archived', '自动归档')
    const r3 = runMemoryRepairCycle(e.mind.db, { dataDir: e.mind.dataDir, nowMs: 1_700_000_072_000 })
    assert(r3.generated === 0 && r3.applied === 0, '重复周期幂等')
    const bad = setMemoryRepairPolicy(e.mind.db, { autoArchive: 'yes' })
    eq(bad.ok, false, '非法策略拒绝')
    return '待审 → 自动归档 → 幂等正常'
  } finally { e.cleanup() }
})

await check('MQ-6', '修复扫描不被陈旧反馈饿死；终态记忆不卡 pending；策略变更校验并审计', async () => {
  const e = fresh('6')
  try {
    const db = e.mind.db
    const old = addMemory(e.mind, '早已归档的旧记忆')
    recordMemoryFeedback(db, { memoryId: old, signal: 'wrong', nowMs: 1_700_000_090_000 })
    db.prepare("UPDATE memories SET lifecycle = 'archived' WHERE id = ?").run(old)
    const freshId = addMemory(e.mind, '新的错误记忆')
    recordMemoryFeedback(db, { memoryId: freshId, signal: 'wrong', nowMs: 1_700_000_090_100 })
    const gen = generateMemoryRepairs(db, { nowMs: 1_700_000_091_000 })
    assert(gen.ok && gen.created === 1, JSON.stringify(gen))
    eq(gen.scanned, 1, '只扫描仍可修复的记忆')
    const pending = listMemoryRepairs(db, { status: 'pending', limit: 10, oldestFirst: true })
    eq(pending.length, 1, '新反馈不被旧反馈饿死')
    eq(pending[0].memoryId, freshId, '修复指向新记忆')

    db.prepare("UPDATE memories SET lifecycle = 'archived' WHERE id = ?").run(freshId)
    const noop = applyMemoryRepair(db, { id: pending[0].id, action: 'archive', dataDir: e.mind.dataDir, nowMs: 1_700_000_091_100 })
    assert(noop.ok && noop.status === 'applied' && noop.result?.noop === true, JSON.stringify(noop))
    eq(listMemoryRepairs(db, { status: 'pending' }).length, 0, '终态不再挂起')

    const gone = addMemory(e.mind, '即将消失的记忆')
    recordMemoryFeedback(db, { memoryId: gone, signal: 'wrong', nowMs: 1_700_000_092_000 })
    generateMemoryRepairs(db, { nowMs: 1_700_000_092_100 })
    const goneRepair = listMemoryRepairs(db, { status: 'pending', memoryId: gone })[0]
    db.prepare("DELETE FROM memory_fts WHERE memory_id = ?").run(gone)
    db.prepare("DELETE FROM memories WHERE id = ?").run(gone)
    const dismissed = applyMemoryRepair(db, { id: goneRepair.id, action: 'archive', dataDir: e.mind.dataDir, nowMs: 1_700_000_092_200 })
    assert(dismissed.ok && dismissed.status === 'dismissed' && dismissed.result?.noop === true, JSON.stringify(dismissed))

    const bad = setMemoryRepairPolicy(db, { autoArchive: 'yes' })
    eq(bad.ok, false, '非法策略拒绝')
    const unk = setMemoryRepairPolicy(db, { maxPerRunTypo: 2 })
    eq(unk.ok, false, '未知策略键拒绝')
    assert(String(unk.reason).includes('unknown_key'), unk.reason)
    const set = setMemoryRepairPolicy(db, { autoArchive: true, actor: 'tester' })
    assert(set.ok, JSON.stringify(set))
    const audit = db.prepare("SELECT * FROM audit_logs WHERE action = 'memory_repair_policy_set' ORDER BY at DESC LIMIT 1").get()
    assert(audit && audit.actor === 'tester', '策略变更审计')
    return '过滤陈旧反馈；终态 noop/关闭；策略校验与审计正常'
  } finally { e.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 记忆质量反馈与体检验收（MQ 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
