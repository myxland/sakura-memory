#!/usr/bin/env node
/**
 * 记忆质量反馈与体检验收（MQ 系列）。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { recordMemoryFeedback, listMemoryFeedback, memoryQualityReport } from '../../lib/sem/quality.js'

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

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 记忆质量反馈与体检验收（MQ 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
