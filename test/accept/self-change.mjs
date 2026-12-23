#!/usr/bin/env node
/**
 * 自我变更提案与审批验收（SC 系列）：self.propose / self.commit。
 *
 * 验证：证据门槛、审批门槛、幂等、宪法版本、值/看法/规矩提交、审计与版本记录。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { listChanges } from '../../lib/persona/self-change.js'
import { layout } from '../../lib/sys/paths.js'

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `sc-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    root,
    mind,
    cleanup() { try { mind.close?.() } catch { /* ignore */ } try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } },
  }
}

await check('SC-1', '无证据提案被拒（POLICY_DENIED）', async () => {
  const e = fresh('1')
  try {
    let err = null
    try { e.mind.self.propose({ change: { kind: 'trait', dim: 'warmth', delta: 2 } }) } catch (x) { err = x }
    assert(err && err.code === 'POLICY_DENIED', `应 POLICY_DENIED：${err?.code} ${err?.message}`)
    return 'evidence_required → POLICY_DENIED'
  } finally { e.cleanup() }
})

await check('SC-2', '未审批 commit 被拒（APPROVAL_REQUIRED），批准后提交并记版本', async () => {
  const e = fresh('2')
  try {
    const before = e.mind.db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value
    const p = e.mind.self.propose({
      change: { kind: 'trait', dim: 'warmth', delta: 2, reason: '更愿意靠近' },
      evidence: ['arc:evt_1'],
      risk: 'low',
      idempotencyKey: 'sc-trait-1',
    })
    assert(p.ok, JSON.stringify(p))
    eq(p.data.status, 'pending', '提案状态')
    const cid = p.data.candidateId
    assert(p.data.diff.before.value === before && p.data.diff.after.value === before + 2, JSON.stringify(p.data.diff))

    let err = null
    try { e.mind.self.commit({ candidateId: cid }) } catch (x) { err = x }
    assert(err && err.code === 'APPROVAL_REQUIRED', `未审批应 APPROVAL_REQUIRED：${err?.code}`)

    const ap = e.mind.db.prepare("UPDATE self_change_proposals SET status='approved', approved_by='user', decided_at=? WHERE id=?").run(new Date().toISOString(), cid)
    eq(ap.changes, 1, '模拟人工批准')
    const c1 = e.mind.self.commit({ candidateId: cid })
    assert(c1.ok, JSON.stringify(c1))
    eq(c1.data.version, 1, '首个变更版本')
    eq(c1.data.duplicate, false, '首次提交')
    eq(c1.data.item.status, 'committed', '状态')
    const after = e.mind.db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value
    eq(after, before + 2, '特质值已变化')

    const c2 = e.mind.self.commit({ candidateId: cid })
    eq(c2.data.duplicate, true, '重复提交幂等')
    eq(c2.data.version, c1.data.version, '重复提交不改版本')

    const pv = e.mind.db.prepare('SELECT * FROM persona_versions WHERE version = ?').get(1)
    assert(pv && String(pv.diff_json).includes('warmth'), 'persona_versions 应有记录')
    const audit = e.mind.db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action IN ('self_change_proposed','self_change_committed')").get().c
    assert(audit >= 2, `应有审计记录：${audit}`)
    return `version=${c1.data.version}，${before}→${after}，重复提交 duplicate=true`
  } finally { e.cleanup() }
})

await check('SC-3', '幂等键：同键同内容返回同一提案，同键异内容 VERSION_CONFLICT', async () => {
  const e = fresh('3')
  try {
    const a = e.mind.self.propose({ change: { kind: 'value', value: '诚实', weight: 0.8 }, evidence: ['evt_a'], idempotencyKey: 'sc-val-1' })
    const b = e.mind.self.propose({ change: { kind: 'value', value: '诚实', weight: 0.8 }, evidence: ['evt_a'], idempotencyKey: 'sc-val-1' })
    eq(a.data.candidateId, b.data.candidateId, '同键同内容')
    eq(b.data.duplicate, true, 'duplicate')
    let err = null
    try { e.mind.self.propose({ change: { kind: 'value', value: '诚实', weight: 0.2 }, evidence: ['evt_a'], idempotencyKey: 'sc-val-1' }) } catch (x) { err = x }
    assert(err && err.code === 'VERSION_CONFLICT', `应 VERSION_CONFLICT：${err?.code}`)
    return '同键同内容幂等；异内容 VERSION_CONFLICT'
  } finally { e.cleanup() }
})

await check('SC-4', '宪法：批准后追加新版本，旧版本保留', async () => {
  const e = fresh('4')
  try {
    const p = e.mind.self.propose({ change: { kind: 'constitution', body: '不替用户做决定，不编造共同经历。' }, evidence: ['evt_b'], risk: 'high' })
    assert(p.ok, JSON.stringify(p))
    const cid = p.data.candidateId
    const approve = (id) => e.mind.db.prepare("UPDATE self_change_proposals SET status='approved', approved_by='user' WHERE id=?").run(id)
    approve(cid)
    const c = e.mind.self.commit({ candidateId: cid })
    assert(c.ok, JSON.stringify(c))
    const rowsCon = e.mind.db.prepare('SELECT version, body FROM constitution ORDER BY version ASC').all()
    assert(rowsCon.length >= 1 && rowsCon[rowsCon.length - 1].body.includes('不替用户做决定'), JSON.stringify(rowsCon))
    return `宪法版本 v${rowsCon[rowsCon.length - 1].version}`
  } finally { e.cleanup() }
})

await check('SC-5', '看法 / 规矩：批准提交生效；规矩撤销走追加 revise', async () => {
  const e = fresh('5')
  try {
    const pb = e.mind.self.propose({ change: { kind: 'belief', text: '她更看重稳定而不是速度', confidence: 0.7 }, evidence: ['evt_c'] })
    e.mind.db.prepare("UPDATE self_change_proposals SET status='approved', approved_by='user' WHERE id=?").run(pb.data.candidateId)
    const cb = e.mind.self.commit({ candidateId: pb.data.candidateId })
    assert(cb.ok, JSON.stringify(cb))

    const pr = e.mind.self.propose({ change: { kind: 'rule', action: 'add', text: '不主动提成绩', scope: '聊天' }, evidence: ['evt_d'] })
    e.mind.db.prepare("UPDATE self_change_proposals SET status='approved', approved_by='user' WHERE id=?").run(pr.data.candidateId)
    const cr = e.mind.self.commit({ candidateId: pr.data.candidateId })
    assert(cr.ok, JSON.stringify(cr))
    const ruleId = cr.data.item.result.ruleId
    assert(ruleId, '应返回 ruleId')

    const prev = e.mind.self.propose({ change: { kind: 'rule', action: 'revoke', id: ruleId }, evidence: ['evt_e'] })
    e.mind.db.prepare("UPDATE self_change_proposals SET status='approved', approved_by='user' WHERE id=?").run(prev.data.candidateId)
    const crev = e.mind.self.commit({ candidateId: prev.data.candidateId })
    assert(crev.ok, JSON.stringify(crev))
    const rev = e.mind.db.prepare("SELECT evidence_refs FROM self_claims WHERE kind='revise' ORDER BY created_at DESC LIMIT 1").get()
    assert(rev && String(rev.evidence_refs).includes(ruleId), '应有追加的 revise 引用')
    const listed = listChanges(e.mind.db, { limit: 10 })
    assert(listed.length >= 3, `提案列表应有记录：${listed.length}`)
    return `看法、立规矩、撤规矩均提交成功（列表 ${listed.length} 条）`
  } finally { e.cleanup() }
})

await check('SC-6', '只读模式拒绝 propose/commit', async () => {
  const e = fresh('6')
  try {
    const dataDir = e.mind.dataDir
    const keystore = e.mind.keystore
    e.mind.close?.()
    const ro = createMind({ dataDir, keystore, tz: 'Asia/Hong_Kong', readOnly: true, acquireLock: false })
    let err = null
    try { ro.self.propose({ change: { kind: 'value', value: 'x' }, evidence: ['e'] }) } catch (x) { err = x }
    assert(err && err.code === 'POLICY_DENIED', `只读应 POLICY_DENIED：${err?.code}`)
    ro.close?.()
    return '只读拒绝'
  } finally { try { fs.rmSync(e.root, { recursive: true, force: true }) } catch { /* ignore */ } }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 自我变更提案与审批验收（SC 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
