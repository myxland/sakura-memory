#!/usr/bin/env node
/**
 * 人格成长统一编排验收（GR 系列）：风险分级、预检、候选汇总、解释、回滚。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setMeta } from '../../lib/db/db.js'
import { approveChange, commitChange, listChanges } from '../../lib/persona/self-change.js'
import { listBeliefs } from '../../lib/persona/beliefs.js'
import { listValues } from '../../lib/self/values.js'
import { loadRules } from '../../lib/persona/claims.js'
import { ensureLearnTables, nudgeTraitsForLearning } from '../../lib/learn/autonomous.js'
import { autoDriftOnInput } from '../../lib/persona/drift.js'
import { proposeGrowth, listGrowthCandidates, explainGrowth, growthHistory, rollbackGrowth, getGrowthPolicy, setGrowthPolicy, reviewGrowth, lastGrowthReview } from '../../lib/persona/growth.js'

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `gr-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return {
    root,
    mind,
    cleanup() { try { mind.close?.() } catch { /* ignore */ } try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } },
  }
}

function committed(db, id) {
  const a = approveChange(db, { id, approver: 'user' })
  assert(a.ok, `approve: ${JSON.stringify(a)}`)
  const c = commitChange(db, { id })
  assert(c.ok, `commit: ${JSON.stringify(c)}`)
  return c.item
}

await check('GR-1', '自动风险分级与高风险双证据门槛', async () => {
  const e = fresh('1')
  try {
    const low = proposeGrowth(e.mind.db, {
      change: { kind: 'trait', dim: 'warmth', delta: 2, reason: '小额靠近' },
      evidence: ['evt_1'],
      nowMs: 1_700_000_000_000,
    })
    assert(low.ok, JSON.stringify(low))
    eq(low.risk, 'low', '小步特质 low')
    eq(low.item.risk, 'low', '落库风险')
    const high = proposeGrowth(e.mind.db, {
      change: { kind: 'constitution', body: '新的宪法正文' },
      evidence: ['evt_only_one'],
      nowMs: 1_700_000_000_100,
    })
    eq(high.ok, false, '高风险单证据拒绝')
    eq(high.code, 'POLICY_DENIED', '策略拒绝')
    assert(String(high.reason).includes('insufficient_evidence'), high.reason)
    const highOk = proposeGrowth(e.mind.db, {
      change: { kind: 'constitution', body: '新的宪法正文' },
      evidence: ['evt_1', 'evt_2'],
      nowMs: 1_700_000_000_200,
    })
    assert(highOk.ok, JSON.stringify(highOk))
    eq(highOk.risk, 'high', '宪法 high')
    assert(highOk.warnings.includes('constitution_change_is_high_risk'), '提示高风险')
    const huge = proposeGrowth(e.mind.db, {
      change: { kind: 'trait', dim: 'warmth', delta: 7 },
      evidence: ['evt_1', 'evt_2'],
    })
    eq(huge.ok, false, '超出单次预算')
    eq(huge.code, 'POLICY_DENIED', '预算拒绝')
    return 'low/high 分级与证据门槛正常'
  } finally { e.cleanup() }
})

await check('GR-2', '策略预检：重复看法拒绝、已有价值提示更新、无效维度拒绝', async () => {
  const e = fresh('2')
  try {
    const b1 = proposeGrowth(e.mind.db, { change: { kind: 'belief', text: '人类值得信任' }, evidence: ['e1'] })
    assert(b1.ok, JSON.stringify(b1))
    const b2 = proposeGrowth(e.mind.db, { change: { kind: 'belief', text: '人类值得信任' }, evidence: ['e2'] })
    eq(b2.ok, false, '重复看法')
    eq(b2.reason, 'duplicate_belief', '原因')
    const v1 = proposeGrowth(e.mind.db, { change: { kind: 'value', value: '自由', weight: 0.6 }, evidence: ['e1'] })
    assert(v1.ok, JSON.stringify(v1))
    committed(e.mind.db, v1.item.id)
    const v2 = proposeGrowth(e.mind.db, { change: { kind: 'value', value: '自由', weight: 0.9 }, evidence: ['e2'] })
    assert(v2.ok, JSON.stringify(v2))
    assert(v2.warnings.includes('value_exists_will_update'), JSON.stringify(v2.warnings))
    const bad = proposeGrowth(e.mind.db, { change: { kind: 'trait', dim: 'unknown_dim', delta: 1 }, evidence: ['e1'] })
    eq(bad.ok, false, '未知维度')
    eq(bad.code, 'VALIDATION_ERROR', '校验错误')
    return '预检/提示正常'
  } finally { e.cleanup() }
})

await check('GR-3', '候选汇总涵盖 self-change / trait / learn 三类', async () => {
  const e = fresh('3')
  try {
    const p = proposeGrowth(e.mind.db, { change: { kind: 'value', value: '好奇', weight: 0.7 }, evidence: ['e1'], nowMs: 1_700_000_001_000 })
    assert(p.ok, JSON.stringify(p))
    setMeta(e.mind.db, 'trait.candidates.v1', JSON.stringify([
      { id: 'tc_demo', dim: 'warmth', delta: 1, reason: '更愿意回应', evidence: ['e1'], status: 'pending', at: new Date(1_700_000_002_000).toISOString() },
    ]))
    ensureLearnTables(e.mind.db)
    e.mind.db.prepare('INSERT INTO learn_candidates(id, article_id, kind, topic, confidence, status, created_at) VALUES(?,?,?,?,?,?,?)').run(
      'lc_demo', 'art_1', 'interest', '天文', 0.7, 'pending', new Date(1_700_000_003_000).toISOString(),
    )
    const list = listGrowthCandidates(e.mind.db, { status: 'pending', limit: 20 })
    const sources = new Set(list.map((x) => x.source))
    assert(sources.has('self_change') && sources.has('trait_candidate') && sources.has('learn_candidate'), JSON.stringify([...sources]))
    assert(list[0].source === 'learn_candidate', '按时间倒序')
    const ex = explainGrowth(e.mind.db, p.item.id)
    assert(ex.ok && ex.source === 'self_change' && ex.nextStep.includes('approve'), JSON.stringify(ex))
    const exTc = explainGrowth(e.mind.db, 'tc_demo')
    assert(exTc.ok && exTc.source === 'trait_candidate' && exTc.risk === 'low', JSON.stringify(exTc))
    const exLc = explainGrowth(e.mind.db, 'lc_demo')
    assert(exLc.ok && exLc.source === 'learn_candidate', JSON.stringify(exLc))
    eq(explainGrowth(e.mind.db, 'nope').ok, false, '不存在')
    return '三类候选与解释正常'
  } finally { e.cleanup() }
})

await check('GR-4', '特质版本回滚：恢复值、记新版本、可解释、禁止重复与冲突', async () => {
  const e = fresh('4')
  try {
    const before = e.mind.db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value
    const p = proposeGrowth(e.mind.db, {
      change: { kind: 'trait', dim: 'warmth', delta: 2, reason: '练习主动关心' },
      evidence: ['evt_1', 'evt_2'],
      nowMs: 1_700_000_010_000,
    })
    assert(p.ok, JSON.stringify(p))
    committed(e.mind.db, p.item.id)
    eq(e.mind.db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value, before + 2, '提交后值')
    const ex = explainGrowth(e.mind.db, p.item.id)
    assert(ex.ok && ex.canRollback === true, JSON.stringify(ex))
    assert(ex.audit.length >= 3, '审计轨迹')
    const hist = growthHistory(e.mind.db)
    assert(hist.ok && hist.items.some((x) => x.version === 1 && x.kind === 'trait' && x.rollbackSupported), JSON.stringify(hist.items))
    const rb = rollbackGrowth(e.mind.db, { version: 1, actor: 'user', reason: '测试回滚', nowMs: 1_700_000_020_000 })
    assert(rb.ok, JSON.stringify(rb))
    eq(rb.version, 2, '回滚产生新版本')
    eq(rb.kind, 'trait', '原变更类型')
    eq(e.mind.db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value, before, '值已恢复')
    const ex2 = explainGrowth(e.mind.db, p.item.id)
    eq(ex2.canRollback, false, '不可重复回滚')
    eq(ex2.rollbackBlockedReason, 'already_rolled_back', '原因')
    const rb2 = rollbackGrowth(e.mind.db, { proposalId: p.item.id })
    eq(rb2.ok, false, '重复回滚拒绝')
    eq(rb2.code, 'POLICY_DENIED', '重复回滚策略拒绝')
    const hist2 = growthHistory(e.mind.db)
    assert(hist2.items.find((x) => x.version === 1).rolledBackBy === 2, '标记回滚来源')
    assert(hist2.items.find((x) => x.version === 2).kind === 'rollback', '回滚版本可追溯')

    const p2 = proposeGrowth(e.mind.db, {
      change: { kind: 'trait', dim: 'warmth', delta: 1, reason: '继续练习' },
      evidence: ['e3'],
      nowMs: 1_700_000_025_000,
    })
    assert(p2.ok, JSON.stringify(p2))
    committed(e.mind.db, p2.item.id)
    const v3 = e.mind.db.prepare('SELECT version FROM self_change_proposals WHERE id = ?').get(p2.item.id).version
    e.mind.db.prepare("UPDATE traits SET value = value + 1 WHERE dim='warmth'").run()
    const rbConflict = rollbackGrowth(e.mind.db, { version: v3 })
    eq(rbConflict.ok, false, '状态被后续修改时拒绝回滚')
    eq(rbConflict.code, 'VERSION_CONFLICT', '版本冲突')
    eq(rbConflict.reason, 'trait_changed_since_version', '冲突原因')
    return '特质回滚/防重/历史/冲突正常'
  } finally { e.cleanup() }
})

await check('GR-5', '回滚价值/看法/宪法/规矩并保持单一真源一致', async () => {
  const e = fresh('5')
  try {
    const db = e.mind.db
    const v = proposeGrowth(db, { change: { kind: 'value', value: '自由', weight: 0.8 }, evidence: ['e1'], nowMs: 1_700_000_030_000 })
    assert(v.ok, JSON.stringify(v))
    committed(db, v.item.id)
    assert(listValues(db).some((x) => x.value === '自由'), '价值已生效')
    const rv = rollbackGrowth(db, { proposalId: v.item.id, nowMs: 1_700_000_030_100 })
    assert(rv.ok, JSON.stringify(rv))
    assert(!listValues(db).some((x) => x.value === '自由'), '价值已停用')

    const b = proposeGrowth(db, { change: { kind: 'belief', text: '人会慢慢变好', confidence: 0.7 }, evidence: ['e1'], nowMs: 1_700_000_031_000 })
    assert(b.ok, JSON.stringify(b))
    committed(db, b.item.id)
    assert(listBeliefs(db).some((x) => x.text === '人会慢慢变好'), '看法已生效')
    const rb = rollbackGrowth(db, { proposalId: b.item.id, nowMs: 1_700_000_031_100 })
    assert(rb.ok, JSON.stringify(rb))
    assert(!listBeliefs(db).some((x) => x.text === '人会慢慢变好'), '看法已移除')

    db.prepare('INSERT INTO constitution(id, version, body, locked, created_at) VALUES(?,?,?,?,?)').run('c1', 1, '初始宪法', 1, new Date().toISOString())
    const c = proposeGrowth(db, { change: { kind: 'constitution', body: '修订宪法' }, evidence: ['e1', 'e2'], nowMs: 1_700_000_032_000 })
    assert(c.ok, JSON.stringify(c))
    committed(db, c.item.id)
    eq(db.prepare('SELECT body FROM constitution ORDER BY version DESC LIMIT 1').get().body, '修订宪法', '宪法已更新')
    const rc = rollbackGrowth(db, { proposalId: c.item.id, nowMs: 1_700_000_032_100 })
    assert(rc.ok, JSON.stringify(rc))
    eq(db.prepare('SELECT body FROM constitution ORDER BY version DESC LIMIT 1').get().body, '初始宪法', '宪法恢复')
    eq(db.prepare('SELECT version FROM constitution ORDER BY version DESC LIMIT 1').get().version, 3, '追加新版本而非删历史')

    const rule = proposeGrowth(db, { change: { kind: 'rule', text: '不替用户做决定' }, evidence: ['e1'], nowMs: 1_700_000_033_000 })
    assert(rule.ok, JSON.stringify(rule))
    committed(db, rule.item.id)
    assert(loadRules(db).some((r) => r.text === '不替用户做决定'), '规矩已生效')
    const rr = rollbackGrowth(db, { proposalId: rule.item.id, nowMs: 1_700_000_033_100 })
    assert(rr.ok, JSON.stringify(rr))
    assert(!loadRules(db).some((r) => r.text === '不替用户做决定'), '规矩已撤销')
    assert(listChanges(db, { limit: 20 }).length >= 4, '提案历史保留')
    return '价值/看法/宪法/规矩回滚正常'
  } finally { e.cleanup() }
})

await check('GR-6', '成长复盘：默认只转换候选；显式开启后低风险自动提交并可回滚', async () => {
  const e = fresh('6')
  try {
    const db = e.mind.db
    eq(getGrowthPolicy(db).autoLowRisk, false, '默认不自动')
    eq(getGrowthPolicy(db).autoMediumRisk, false, '默认不自动中等')
    setMeta(db, 'trait.candidates.v1', JSON.stringify([
      { id: 'tc_review', dim: 'warmth', delta: 2, reason: '连续几天主动关心', evidence: ['evt_1'], status: 'pending', at: new Date(1_700_000_040_000).toISOString() },
    ]))
    const before = db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value
    const r1 = reviewGrowth(db, { actor: 'system', nowMs: 1_700_000_041_000 })
    assert(r1.ok, JSON.stringify(r1))
    eq(r1.generated.traitProposals, 1, '生成一条自我变更提案')
    eq(r1.auto.selfChanges, 0, '默认不自动提交')
    eq(db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value, before, '默认不改特质')
    const linked = JSON.parse(db.prepare("SELECT v FROM meta WHERE k='trait.candidates.v1'").get().v)[0]
    eq(linked.status, 'linked', '候选已关联')
    assert(linked.proposalId, '记录提案 id')
    const pendingItem = listChanges(db, { status: 'pending', limit: 20 }).find((x) => x.id === linked.proposalId)
    assert(pendingItem, '提案待人工审批')
    const last = lastGrowthReview(db)
    assert(last && last.auto.selfChanges === 0, '复盘摘要可读')

    const set = setGrowthPolicy(db, { autoLowRisk: true, maxAutoPerRun: 2 })
    assert(set.ok && set.policy.autoLowRisk, JSON.stringify(set))
    const r2 = reviewGrowth(db, { actor: 'system', nowMs: 1_700_000_042_000 })
    assert(r2.ok, JSON.stringify(r2))
    eq(r2.auto.selfChanges, 1, '低风险自动提交一条')
    eq(db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value, before + 2, '特质已小步变化')
    const committed = listChanges(db, { limit: 20 }).find((x) => x.id === linked.proposalId)
    eq(committed.status, 'committed', '提案已提交')
    const ex = explainGrowth(db, linked.proposalId)
    assert(ex.canRollback === true, '自动提交仍可回滚')
    const rb = rollbackGrowth(db, { proposalId: linked.proposalId, actor: 'user', reason: '自动成长回滚', nowMs: 1_700_000_043_000 })
    assert(rb.ok, JSON.stringify(rb))
    eq(db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value, before, '回滚恢复')
    return '默认生成候选；autoLowRisk 自动提交；可回滚'
  } finally { e.cleanup() }
})

await check('GR-7', '成长复盘：高风险永不自动、中等需显式开关、学习采纳受置信度门限约束', async () => {
  const e = fresh('7')
  try {
    const db = e.mind.db
    setGrowthPolicy(db, { autoLowRisk: true, autoMediumRisk: false, maxAutoPerRun: 5 })
    const c = proposeGrowth(db, {
      change: { kind: 'constitution', body: '自动测试宪法' },
      evidence: ['e1', 'e2'],
      nowMs: 1_700_000_050_000,
    })
    assert(c.ok && c.risk === 'high', JSON.stringify(c))
    const m = proposeGrowth(db, {
      change: { kind: 'value', value: '耐心', weight: 0.6 },
      evidence: ['e3'],
      nowMs: 1_700_000_050_100,
    })
    assert(m.ok && m.risk === 'medium', JSON.stringify(m))
    const r1 = reviewGrowth(db, { actor: 'system', nowMs: 1_700_000_050_200 })
    assert(r1.auto.selfChanges === 0, '高/中风险在对应开关关闭时不自动')
    eq(listChanges(db, { status: 'pending', limit: 20 }).length, 2, '均待审批')

    setGrowthPolicy(db, { autoMediumRisk: true })
    const r2 = reviewGrowth(db, { actor: 'system', nowMs: 1_700_000_050_300 })
    assert(r2.auto.selfChanges === 1, '开启后仅中等风险自动')
    eq(listChanges(db, { status: 'pending', limit: 20 }).some((x) => x.id === c.item.id), true, '高风险仍待审批')

    ensureLearnTables(db)
    db.prepare('INSERT INTO learn_candidates(id, article_id, kind, topic, confidence, status, created_at) VALUES(?,?,?,?,?,?,?)').run(
      'lc_hi', 'art_hi', 'interest', '天文', 0.9, 'pending', new Date(1_700_000_051_000).toISOString(),
    )
    db.prepare('INSERT INTO learn_candidates(id, article_id, kind, topic, confidence, status, created_at) VALUES(?,?,?,?,?,?,?)').run(
      'lc_lo', 'art_lo', 'interest', '冷门', 0.4, 'pending', new Date(1_700_000_051_100).toISOString(),
    )
    const r3 = reviewGrowth(db, { actor: 'system', nowMs: 1_700_000_051_200 })
    eq(r3.auto.learn, 0, 'autoLearn 默认关闭')
    setGrowthPolicy(db, { autoLearn: true, autoLearnMinConfidence: 0.75 })
    const r4 = reviewGrowth(db, { actor: 'system', nowMs: 1_700_000_051_300 })
    eq(r4.auto.learn, 1, '仅高置信学习候选自动采纳')
    eq(db.prepare("SELECT status FROM learn_candidates WHERE id='lc_hi'").get().status, 'promoted', '高置信已采纳')
    eq(db.prepare("SELECT status FROM learn_candidates WHERE id='lc_lo'").get().status, 'pending', '低置信保留待审')
    const bad = setGrowthPolicy(db, { autoLowRisk: 'yes' })
    eq(bad.ok, false, '非法策略拒绝')
    return '高风险不自动；中等需开关；学习按置信度门限'
  } finally { e.cleanup() }
})

await check('GR-8', '自动微漂移纳入成长策略与版本审计：可关闭、记版本、可回滚', async () => {
  const e = fresh('8')
  try {
    const db = e.mind.db
    const base = db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value
    eq(getGrowthPolicy(db).autoMicroDrift, true, '默认开启自动微漂移')
    const off = setGrowthPolicy(db, { autoMicroDrift: false, actor: 'test' })
    assert(off.ok && off.policy.autoMicroDrift === false, JSON.stringify(off))
    const blocked = autoDriftOnInput(db, { text: '谢谢你，你真温柔', nowMs: 1_700_000_080_000 })
    eq(blocked.ok, false, '关闭后不自动漂移')
    eq(blocked.reason, 'micro_drift_disabled', '关闭原因')
    eq(db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value, base, '关闭时值不变')
    const nBlocked = nudgeTraitsForLearning(db, { reason: '学到新兴趣', nowMs: 1_700_000_080_100, delta: 0.02 })
    eq(nBlocked.ok, false, '学习微调同样受策略门控')
    eq(nBlocked.reason, 'micro_drift_disabled', '学习关闭原因')

    setGrowthPolicy(db, { autoMicroDrift: true })
    const drift = autoDriftOnInput(db, { text: '谢谢你，你真温柔', nowMs: 1_700_000_081_000 })
    assert(drift.ok && drift.applied.length >= 1, JSON.stringify(drift))
    eq(drift.applied[0].version, 1, '自动漂移写入版本 1')
    assert(db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value > base, 'warmth 小幅上升')
    const hist = growthHistory(db)
    assert(hist.ok && hist.items.some((x) => x.version === 1 && x.kind === 'trait' && x.rollbackSupported), JSON.stringify(hist.items))
    const rb = rollbackGrowth(db, { version: 1, actor: 'user', reason: '撤销自动漂移', nowMs: 1_700_000_082_000 })
    assert(rb.ok && rb.kind === 'trait', JSON.stringify(rb))
    eq(db.prepare("SELECT value FROM traits WHERE dim='warmth'").get().value, base, '回滚恢复原值')

    const beforeVersions = Number(db.prepare('SELECT COUNT(*) AS c FROM persona_versions').get().c)
    const nudged = nudgeTraitsForLearning(db, { reason: '学到新兴趣', nowMs: 1_700_000_083_000, delta: 0.02 })
    assert(nudged.ok && nudged.applied.some((x) => x.ok && Number.isInteger(x.version)), JSON.stringify(nudged))
    assert(Number(db.prepare('SELECT COUNT(*) AS c FROM persona_versions').get().c) >= beforeVersions + 1, '学习微调写入版本历史')

    const unknown = setGrowthPolicy(db, { autoLowRiskTypo: true })
    eq(unknown.ok, false, '未知策略键拒绝')
    assert(String(unknown.reason).includes('unknown_key'), unknown.reason)
    return '关闭门控；自动漂移与学习微调写入版本；可回滚；未知键拒绝'
  } finally { e.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 人格成长统一编排验收（GR 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
