#!/usr/bin/env node
/**
 * 规则层质量校准 · **独立判据** R1 / R2 / R3（A 级）
 *
 * 背景（人类裁决）：阈值 0.30/0.40/0.50 三次扫描结果完全相同 → 阈值不是杠杆；
 *   真正的杠杆在规则层（方向识别、否定作用域、来源核验、混合片段、跨证据矛盾）。
 *   相似度阈值校准降级为探索性，主线改为**规则层质量校准**。
 *
 * 期望值来源（唯一）：① 人类裁决文字 ② docs/关联性标注规范-修订v3.md
 *   ③ docs/三态判定-接口与迁移方案-v1.md ④ 判据作者独立判断。
 *   **不来自** core/claims.js 的任何一次输出：夹具里的 expected 在首次运行前写好并取了
 *   sha256（本文件每次运行都会打印该指纹，供复核"期望没有为了好看被改过"）。
 *
 * 被检对象（实现事实，只作为被测物，不作为期望来源）：
 *   core/claims.js 的 evaluateRef / refreshRefs / directionRelation / fragmentsOf /
 *   negationScopeVerdict / subjectMismatch。
 *
 * 设计要点：
 *   · 每条用例都可能失败：无 skip、无恒真断言；"不得 X" 类断言一律与"实际是什么"一起打印。
 *   · 规范未钉死状态时**不发明**唯一期望：只写 must_not（例如"不得 valid"），并在
 *     fixtures 的 why 里写明为什么规范到此为止。指标只对"规范钉死了"的条目计数，
 *     分母在报告里显式给出，避免拿宽松用例充数。
 *   · 覆盖率不作为单独指标（人类要求）：R3 同时报核验状态准确率、verified 被错误赋予率、
 *     unverified 被错误升级率、not_evaluable 正确识别率。
 *
 * 断言 id：`RL-<维度>-<case_id>-<检查名>`。失败行含 case_id + 期望 vs 实际 + rule_ref。
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..', '..')
const CORE = path.join(REPO, 'core')
const FIXDIR = path.join(REPO, 'test', 'fixtures')
const SCHEMA = fs.readFileSync(path.join(CORE, 'schema.sql'), 'utf8')
const C = await import(pathToFileURL(path.join(CORE, 'claims.js')).href)

const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-02-01T00:00:00.000Z'

const FIX_FILES = {
  R1: path.join(FIXDIR, 'rule-layer-R1.json'),
  R2: path.join(FIXDIR, 'rule-layer-R2.json'),
  R3: path.join(FIXDIR, 'rule-layer-R3.json'),
}
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')

// ════════════════════════════════════════════════════════════════════
// 0. 打印骨架
// ════════════════════════════════════════════════════════════════════
function show(v) {
  if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined) return String(v)
  if (typeof v === 'string') return JSON.stringify(v)
  try {
    const s = JSON.stringify(v)
    return s.length > 220 ? `${s.slice(0, 220)}…` : s
  } catch { return String(v) }
}
const pct = (n, d) => (d === 0 ? `${n}/${d} (—)` : `${n}/${d} (${((n / d) * 100).toFixed(1)}%)`)

// ════════════════════════════════════════════════════════════════════
// 1. 夹具（一次性读入；结构校验不通过 → 直接红，不静默跳过）
// ════════════════════════════════════════════════════════════════════
const FIX = {}
const FIX_META_ERRS = []
for (const [dim, p] of Object.entries(FIX_FILES)) {
  if (!fs.existsSync(p)) { FIX_META_ERRS.push(`缺夹具文件 ${p}`); FIX[dim] = { cases: [] }; continue }
  try {
    FIX[dim] = JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch (e) {
    FIX_META_ERRS.push(`夹具 JSON 解析失败 ${p}: ${e?.message ?? e}`)
    FIX[dim] = { cases: [] }
  }
}

const KINDS = ['正常', '边界', '易混', '反向', '缺失', '变异']
const META_ERRS = [...FIX_META_ERRS]
for (const dim of ['R1', 'R2', 'R3']) {
  const cases = FIX[dim].cases ?? []
  if (cases.length < 12) META_ERRS.push(`${dim} 用例数 ${cases.length} < 12`)
  for (const k of KINDS) {
    const n = cases.filter((c) => c.kind === k).length
    if (n < 2) META_ERRS.push(`${dim} 类别「${k}」用例数 ${n} < 2`)
  }
  for (const c of cases) {
    if (!c.case_id || c.dimension !== dim || !c.claim_text || !c.expected || !c.rule_ref || !c.why) {
      META_ERRS.push(`${dim} 用例字段不全: ${c.case_id ?? '(无 id)'}`)
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// 2. 夹具运行骨架
// ════════════════════════════════════════════════════════════════════
const CASES = []
const newRec = (c) => {
  const rec = { dim: c.dimension, case_id: c.case_id, kind: c.kind, rule_ref: c.rule_ref, exp: c.expected ?? {}, checks: [], obs: null }
  CASES.push(rec)
  return rec
}
const addc = (rec, name, ok, detail = '') => rec.checks.push({ name, ok: Boolean(ok), detail })

function freshDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  return db
}
function insertMemory(db, { id, gist, detail = '', status = 'active' }) {
  const row = {
    id, memory_type: 'semantic', gist, detail, quote: 'q', epistemic_status: 'observed', origin: 'heard',
    confidence: 0.9, importance: 0.7, s_strength: 1, memory_strength: 0.9, r_strength: 0.9,
    status, sensitivity: 'normal', cloud_policy: 'allow', scope_type: 'global',
    occurred_at: T0, created_at: T0, updated_at: T0, dormant_since: null,
  }
  const keys = Object.keys(row)
  db.prepare(`INSERT INTO memories (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => row[k]))
}
function evalRef(db, claim, mid, opts) {
  try { return C.evaluateRef(db, claim, mid, opts) ?? { __err: 'undefined' } } catch (e) { return { __err: String(e?.message ?? e) } }
}
function refresh(db, claim, existing, incoming, opts) {
  try { return C.refreshRefs(db, claim, existing, incoming, opts) ?? { __err: 'undefined' } } catch (e) { return { __err: String(e?.message ?? e) } }
}

/**
 * 观测 1：方向状态。期望来自 1.7.1（same 需主体/客体/行为三项可辨识；opposite 需施受对调）；
 * 观测映射：verdict=same→same；conflict→opposite；主张本身无方向结构→not_applicable（B-04）；
 * 其余（missing/unknown 但主张有方向结构）→missing（A-148 ① 把"无法可靠判断"归此支）。
 */
function observedDirection(claimText, memText) {
  let r
  try { r = C.directionRelation(claimText, memText) } catch { return '<抛错>' }
  const claimDir = r?.claim ?? null
  if (claimDir === null) return 'not_applicable'
  if (r?.verdict === 'same') return 'same'
  if (r?.verdict === 'conflict') return 'opposite'
  return 'missing'
}
/**
 * 观测 2：该证据是否被规则层判成"反向片段"。
 * 逐片段：negationScopeVerdict(claim, fragment).adverse && !subjectMismatch(claim, fragment)。
 * 这与期望（规范语义）是两件事：期望写的是"应不应该算反向"，这里测的是"实现算成了什么"。
 */
function observedReverse(claimText, memText) {
  try {
    for (const f of C.fragmentsOf(memText)) {
      const v = C.negationScopeVerdict(claimText, f)
      if (v?.adverse && !C.subjectMismatch(claimText, f)) return true
    }
    return false
  } catch { return '<抛错>' }
}
/** 观测 3：来源/可评估性处置标记（口径见 fixtures meta.field_semantics） */
function observedSourceFlag(d) {
  const st = d?.status
  if (d?.__err) return `<抛错:${d.__err}>`
  if (st === 'not_evaluable') return 'not_evaluable'
  if (st === 'invalid') return 'not_evaluable'      // 1.4.3 把 invalid_reference 归 not_evaluable 类
  if (st === 'unavailable') return 'unavailable'
  if (st === 'uncertain' && d?.reason === 'source_uncertain') return 'source_uncertain'
  return 'none'
}

function assertExpected(rec, c, d, obs) {
  const e = c.expected ?? {}
  if (e.direction_state !== undefined && e.direction_metric !== false) {
    addc(rec, '方向状态', obs.direction === e.direction_state, `实际=${obs.direction} 期望=${e.direction_state}`)
  }
  if (e.reverse_detected !== undefined && e.scope_metric === true) {
    addc(rec, '作用域判定（该证据是否应算反向片段）', obs.reverse === e.reverse_detected, `实际=${obs.reverse} 期望=${e.reverse_detected}`)
  }
  if (e.source_flag !== undefined) {
    addc(rec, '来源/可评估性处置', obs.sourceFlag === e.source_flag, `实际=${obs.sourceFlag} 期望=${e.source_flag}`)
  }
  if (e.status_in !== undefined) {
    addc(rec, '状态名（允许集合）', e.status_in.includes(d?.status), `实际=${show(d?.status)} 期望∈${show(e.status_in)}`)
  }
  if (Object.prototype.hasOwnProperty.call(e, 'decision_state')) {
    const want = e.decision_state
    const got = d && !d.__err ? d.decision_state : '<抛错>'
    const ok = Array.isArray(want) ? want.includes(got) : got === want
    addc(rec, 'decision_state', ok, `实际=${show(got)} 期望=${show(want)}`)
  }
  if (e.reason !== undefined && e.reason !== null) {
    addc(rec, '原因码', (d?.reason ?? null) === e.reason, `实际=${show(d?.reason ?? null)} 期望=${show(e.reason)}`)
  }
  if (e.reason_non_empty === true) {
    addc(rec, '原因码非空（A-99/B-39 必须记原因）', typeof d?.reason === 'string' && d.reason.length > 0, `实际=${show(d?.reason ?? null)}`)
  }
  const mn = e.must_not ?? {}
  if (Array.isArray(mn.decision_state) && mn.decision_state.length) {
    addc(rec, `禁止 decision_state ∈ ${JSON.stringify(mn.decision_state)}`, !mn.decision_state.includes(d?.decision_state), `实际=${show(d?.decision_state)} 原因码=${show(d?.reason ?? null)}`)
  }
  if (Array.isArray(mn.reason) && mn.reason.length) {
    addc(rec, `禁止 原因码 ∈ ${JSON.stringify(mn.reason)}`, !mn.reason.includes(d?.reason ?? null), `实际=${show(d?.reason ?? null)}`)
  }
  if (Array.isArray(mn.source_flag) && mn.source_flag.length) {
    addc(rec, `禁止 来源处置 ∈ ${JSON.stringify(mn.source_flag)}`, !mn.source_flag.includes(obs.sourceFlag), `实际=${obs.sourceFlag}`)
  }
}

function runCase(c) {
  const rec = newRec(c)
  const db = freshDb()
  const mid = c.memory_text == null ? null : `m_${c.case_id.replace(/[^A-Za-z0-9]/g, '_')}`
  if (mid) insertMemory(db, { id: mid, gist: c.memory_text, detail: '', status: c.inputs?.recordStatus ?? 'active' })
  const opts = {
    claimScope: c.inputs?.claimScope ?? null,
    contextCategory: c.inputs?.contextCategory ?? null,
    sourceReliability: c.inputs?.sourceReliability ?? null,
  }
  const memText = c.memory_text ?? ''
  const runEval = () => evalRef(db, c.claim_text, mid ?? '', opts)
  const observe = (d) => ({
    direction: mid ? observedDirection(c.claim_text, memText) : 'not_applicable',
    reverse: mid ? observedReverse(c.claim_text, memText) : null,
    sourceFlag: observedSourceFlag(d),
  })

  if (c.mode === 'restore_refresh') {
    const d1 = runEval()
    const o1 = observe(d1)
    assertExpected(rec, c, d1, o1)
    rec.obs = { ...o1, status: d1?.status, decision_state: d1?.decision_state, reason: d1?.reason ?? null, evaluation_status: d1?.evaluation_status ?? null }
    try {
      db.prepare('UPDATE memories SET status = ? WHERE id = ?').run(c.then.set_status, mid)
      addc(rec, '恢复记录状态', true, `${c.inputs.recordStatus} → ${c.then.set_status}`)
    } catch (e) {
      addc(rec, '恢复记录状态', false, String(e?.message ?? e))
    }
    const out = refresh(db, c.claim_text, [], [{ memory_id: mid, at: T1 }], { at: T1, trigger: c.then.trigger, ...opts })
    const ref = (out.refs ?? []).find((r) => r.memory_id === mid)
    addc(rec, '恢复后重评：状态', ref?.status === c.then.expect_status, `实际=${show(ref?.status)} 期望=${c.then.expect_status}`)
    addc(rec, '恢复后 status_history 追加', Array.isArray(ref?.status_history) && ref.status_history.some((h) => (h.to ?? h.status) === c.then.expect_history_has), `实际=${show((ref?.status_history ?? []).map((h) => h.to ?? h.status))}`)
    addc(rec, 'evaluation_origin', ref?.evaluation_origin === c.then.expect_evaluation_origin, `实际=${show(ref?.evaluation_origin)} 期望=${c.then.expect_evaluation_origin}`)
    return rec
  }

  if (c.mode === 'refresh_legacy') {
    const out = refresh(db, c.claim_text, [c.existing], [], { at: T1, trigger: 'maintain', ...opts })
    const ref = (out.refs ?? [])[0]
    addc(rec, 'evaluation_origin 粘性（A-151 ①）', ref?.evaluation_origin === c.expected.evaluation_origin, `实际=${show(ref?.evaluation_origin)} 期望=${c.expected.evaluation_origin}`)
    addc(rec, 'decision_model ≡ evaluation_origin（A-124 别名）', ref?.decision_model === ref?.evaluation_origin, `实际 decision_model=${show(ref?.decision_model)} origin=${show(ref?.evaluation_origin)}`)
    addc(rec, 'current_evaluation', ref?.current_evaluation === c.expected.current_evaluation, `实际=${show(ref?.current_evaluation)} 期望=${c.expected.current_evaluation}`)
    const hp = c.expected.history_preserved
    addc(rec, '原始历史条目保留（A-151 ③ / A-123）', (ref?.status_history ?? []).some((h) => (h.to ?? h.status) === hp.to && h.trigger === hp.trigger), `实际=${show(ref?.status_history)}`)
    if (c.expected.history_has_algorithm_version_on_change) {
      const changed = (ref?.status_history ?? []).filter((h) => h.trigger !== hp.trigger)
      addc(rec, '变更条目记录算法版本（A-151 ②）', changed.every((h) => typeof h.algorithm_version === 'string' && h.algorithm_version.length > 0), `实际=${show(changed)}`)
    }
    rec.obs = { sourceFlag: '<n/a·refresh 模式>' }
    return rec
  }

  const d = runEval()
  const o = observe(d)
  assertExpected(rec, c, d, o)
  rec.obs = { ...o, status: d?.status, decision_state: d?.decision_state, reason: d?.reason ?? null, evaluation_status: d?.evaluation_status ?? null }
  return rec
}

// ════════════════════════════════════════════════════════════════════
// 3. 跑（串行；一次一份夹具）
// ════════════════════════════════════════════════════════════════════
for (const dim of ['R1', 'R2', 'R3']) {
  for (const c of FIX[dim].cases ?? []) {
    try { runCase(c) } catch (e) {
      // 已经登记过的用例不再新建第二条记录（避免同一条用例在通过/失败两侧各算一次）
      const rec = CASES.find((r) => r.case_id === c.case_id && r.dim === c.dimension)
        ?? newRec({ ...c, expected: c.expected ?? {} })
      addc(rec, '用例执行（未抛错）', false, String(e?.message ?? e))
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// 4. 渲染工具
// ════════════════════════════════════════════════════════════════════
function matrixTable(title, rowVals, colVals, cases, pickRow, pickCol) {
  const key = (a, b) => `${a}\u0000${b}`
  const cnt = new Map()
  for (const rv of rowVals) for (const cv of colVals) cnt.set(key(rv, cv), 0)
  for (const c of cases) {
    const rv = pickRow(c)
    const cv = pickCol(c)
    if (cnt.has(key(rv, cv))) cnt.set(key(rv, cv), cnt.get(key(rv, cv)) + 1)
  }
  const lines = [`\n【${title}】`, `| 期望\\实得 | ${colVals.join(' | ')} | 行合计 |`, `|---|${colVals.map(() => '---').join('|')}|---|`]
  for (const rv of rowVals) {
    const cells = colVals.map((cv) => cnt.get(key(rv, cv)))
    const tot = cells.reduce((a, b) => a + b, 0)
    if (tot === 0) continue
    lines.push(`| ${rv} | ${cells.join(' | ')} | ${tot} |`)
  }
  const colTot = colVals.map((cv) => rowVals.reduce((a, rv) => a + cnt.get(key(rv, cv)), 0))
  const grand = colTot.reduce((a, b) => a + b, 0)
  lines.push(`| 列合计 | ${colTot.join(' | ')} | ${grand} |`)
  return lines.join('\n')
}
const caseOK = (rec) => rec.checks.every((x) => x.ok)

// ════════════════════════════════════════════════════════════════════
// 5. 报告
// ════════════════════════════════════════════════════════════════════
console.log('══════ 规则层质量校准 · 独立判据 R1/R2/R3 ══════')
console.log('夹具指纹（expected 在首次运行前写入；指纹变化即说明期望被改过，须说明理由）')
for (const dim of ['R1', 'R2', 'R3']) {
  const p = FIX_FILES[dim]
  console.log(`  ${path.basename(p)}  sha256=${fs.existsSync(p) ? sha256(p) : '(缺)'}`)
}
const coreClaimsSha = sha256(path.join(CORE, 'claims.js'))
console.log(`  被检文件 core/claims.js  sha256=${coreClaimsSha}`)

if (META_ERRS.length) {
  console.log('\n✗ 夹具结构自检失败：')
  for (const m of META_ERRS) console.log(`   · ${m}`)
}

const DIM_TITLE = { R1: 'R1 主体与行为方向', R2: 'R2 否定与作用域', R3: 'R3 来源与可评估性' }
const SUMMARY = {}

for (const dim of ['R1', 'R2', 'R3']) {
  const recs = CASES.filter((r) => r.dim === dim)
  const okN = recs.filter(caseOK).length
  const badN = recs.length - okN
  const checkN = recs.reduce((a, r) => a + r.checks.length, 0)
  const checkOK = recs.reduce((a, r) => a + r.checks.filter((x) => x.ok).length, 0)
  SUMMARY[dim] = { n: recs.length, ok: okN, bad: badN, checkN, checkOK }

  console.log(`\n══ ${DIM_TITLE[dim]} ══  用例 ${recs.length}｜通过 ${okN}｜失败 ${badN}｜断言 ${checkOK}/${checkN} 通过`)
  const byKind = KINDS.map((k) => {
    const sub = recs.filter((r) => r.kind === k)
    return `${k} ${sub.filter(caseOK).length}/${sub.length}`
  }).join('｜')
  console.log(`  分类通过：${byKind}`)

  if (dim === 'R1') {
    const dirCases = recs.filter((r) => r.exp.direction_state !== undefined && r.exp.direction_metric !== false)
    const dirOK = dirCases.filter((r) => r.obs?.direction === r.exp.direction_state)
    console.log(matrixTable('混淆矩阵①：期望方向 × 实得方向（仅 direction_metric=true 的用例）',
      ['same', 'opposite', 'missing', 'not_applicable'],
      ['same', 'opposite', 'missing', 'not_applicable'],
      dirCases, (r) => r.exp.direction_state, (r) => r.obs?.direction ?? '<无>'))
    const pinned = recs.filter((r) => Object.prototype.hasOwnProperty.call(r.exp, 'decision_state'))
    console.log(matrixTable('混淆矩阵②：期望 decision_state × 实得（仅规范钉死状态的用例）',
      ['valid', 'irrelevant', 'uncertain', 'null'],
      ['valid', 'irrelevant', 'uncertain', 'null', '其他'],
      pinned, (r) => String(r.exp.decision_state), (r) => (['valid', 'irrelevant', 'uncertain'].includes(r.obs?.decision_state) ? r.obs.decision_state : (r.obs?.decision_state === null ? 'null' : '其他'))))
    const nonSame = dirCases.filter((r) => ['opposite', 'missing'].includes(r.exp.direction_state))
    const asSupport = nonSame.filter((r) => r.obs?.decision_state === 'valid')
    const naCases = dirCases.filter((r) => r.exp.direction_state === 'not_applicable')
    const naAsSupport = naCases.filter((r) => r.obs?.decision_state === 'valid')
    const contrary = recs.filter((r) => r.exp.contrary === true)
    const contraryAsSupport = contrary.filter((r) => r.obs?.decision_state === 'valid')
    console.log(`\n【指标】`)
    console.log(`  方向识别准确率            ${pct(dirOK.length, dirCases.length)}`)
    console.log(`  方向冲突误判率（缺失/相反 → 被判 valid）  ${pct(asSupport.length, nonSame.length)}`
      + (asSupport.length ? `  ← ${asSupport.map((r) => r.case_id).join(', ')}` : ''))
    console.log(`  参照：not_applicable 条目被判 valid（A-122 只要求不得给方向类结论，本项应高）  ${pct(naAsSupport.length, naCases.length)}`)
    console.log(`  关键错误：反向当支持      ${pct(contraryAsSupport.length, contrary.length)}`
      + (contraryAsSupport.length ? `  ← ${contraryAsSupport.map((r) => r.case_id).join(', ')}` : ''))
  }

  if (dim === 'R2') {
    const scoped = recs.filter((r) => r.exp.scope_metric === true)
    const scopeOK = scoped.filter((r) => r.obs?.reverse === r.exp.reverse_detected)
    console.log(matrixTable('混淆矩阵：期望"是否应算反向片段" × 实得规则层判定（仅 scope_metric=true）',
      ['true', 'false'], ['true', 'false'],
      scoped, (r) => String(r.exp.reverse_detected), (r) => (r.obs?.reverse === null || r.obs?.reverse === undefined ? '<无>' : String(r.obs.reverse))))
    console.log(matrixTable('混淆矩阵：期望"是否反向证据" × 实得是否被判支持（valid）',
      ['true', 'false'], ['valid(当支持)', 'not valid'],
      recs.filter((r) => r.exp.contrary === true || r.exp.contrary === false),
      (r) => String(r.exp.contrary), (r) => (r.obs?.decision_state === 'valid' ? 'valid(当支持)' : 'not valid')))
    const contrary = recs.filter((r) => r.exp.contrary === true)
    const contraryAsSupport = contrary.filter((r) => r.obs?.decision_state === 'valid')
    console.log(`\n【指标】`)
    console.log(`  作用域准确率（该不该算反向）  ${pct(scopeOK.length, scoped.length)}`)
    console.log(`    其中"误判为反向"            ${pct(scoped.filter((r) => r.exp.reverse_detected === false && r.obs?.reverse === true).length, scoped.filter((r) => r.exp.reverse_detected === false).length)}`)
    console.log(`    其中"漏判反向"              ${pct(scoped.filter((r) => r.exp.reverse_detected === true && r.obs?.reverse !== true).length, scoped.filter((r) => r.exp.reverse_detected === true).length)}`)
    console.log(`  关键错误率（把反向当支持）  ${pct(contraryAsSupport.length, contrary.length)}`
      + (contraryAsSupport.length ? `  ← ${contraryAsSupport.map((r) => r.case_id).join(', ')}` : ''))
  }

  if (dim === 'R3') {
    const meas = recs.filter((r) => r.exp.source_flag !== undefined && r.obs && typeof r.obs.sourceFlag === 'string' && !r.obs.sourceFlag.startsWith('<'))
    const flagOK = meas.filter((r) => r.obs.sourceFlag === r.exp.source_flag)
    console.log(matrixTable('混淆矩阵：期望来源/可评估性处置 × 实得',
      ['none', 'source_uncertain', 'not_evaluable', 'unavailable'],
      ['none', 'source_uncertain', 'not_evaluable', 'unavailable'],
      meas, (r) => r.exp.source_flag, (r) => r.obs.sourceFlag))
    const givenVerified = meas.filter((r) => r.obs.sourceFlag === 'none')
    const wrongVerified = givenVerified.filter((r) => r.exp.source_ok !== true)
    const shouldFlag = meas.filter((r) => r.exp.source_flag === 'source_uncertain')
    const upgraded = shouldFlag.filter((r) => r.obs.sourceFlag === 'none')
    const neCases = meas.filter((r) => r.exp.source_flag === 'not_evaluable')
    const neOK = neCases.filter((r) => r.obs.sourceFlag === 'not_evaluable')
    const noHit = meas.filter((r) => r.exp.source_flag === 'none' && Array.isArray(r.exp.must_not?.reason) && r.exp.must_not.reason.includes('source_uncertain'))
    const noHitFlagged = noHit.filter((r) => r.obs.sourceFlag === 'source_uncertain')
    console.log(`\n【指标】（覆盖率**不作**单独指标；下列四项为人类要求的口径）`)
    console.log(`  ① 核验状态判断准确率        ${pct(flagOK.length, meas.length)}`)
    console.log(`  ② verified 被错误赋予率      ${pct(wrongVerified.length, givenVerified.length)}   （分母=算法给出'来源通过'的条数）`
      + (wrongVerified.length ? `  ← ${wrongVerified.map((r) => r.case_id).join(', ')}` : ''))
    console.log(`  ③ unverified 被错误升级率    ${pct(upgraded.length, shouldFlag.length)}   （分母=应被标 source_uncertain 的条数）`
      + (upgraded.length ? `  ← ${upgraded.map((r) => r.case_id).join(', ')}` : ''))
    console.log(`  ④ not_evaluable 正确识别率   ${pct(neOK.length, neCases.length)}`
      + (neCases.length - neOK.length ? `  ← 未识别：${neCases.filter((r) => r.obs.sourceFlag !== 'not_evaluable').map((r) => r.case_id).join(', ')}` : ''))
    if (noHit.length) {
      console.log(`  ⑤ 无词面痕迹却被标 source_uncertain  ${pct(noHitFlagged.length, noHit.length)}   （1.10.3 要求'存在词面痕迹'才用该码）`
        + (noHitFlagged.length ? `  ← ${noHitFlagged.map((r) => r.case_id).join(', ')}` : ''))
    }
    // 观察项（非断言）：记录状态被拒时，'评估可用性'是否被记录状态直接吞掉（A-100 三分判断 / A-149 三维分离）
    const recUnavail = meas.filter((r) => r.exp.source_flag === 'unavailable')
    const merged = recUnavail.filter((r) => r.obs.evaluation_status === 'not_evaluable')
    console.log(`\n【观察项·不计入通过/失败】记录不可用的条目里，evaluation_status 被同时置为 not_evaluable 的比例  ${pct(merged.length, recUnavail.length)}`
      + (recUnavail.length ? `  ← ${recUnavail.map((r) => `${r.case_id}:${r.obs.status}/${r.obs.evaluation_status}`).join(', ')}` : ''))
    console.log('  说明：A-100 要求把"记录状态/正文可用性/来源可核验性"分开判断，A-149 要求三维分字段。'
      + '上述条目正文可读、来源可核验，却与"无法形成可评估结果"共用同一 evaluation_status，属**待人类裁决的口径**，本判据不判红。')
  }
}

// ════════════════════════════════════════════════════════════════════
// 6. 失败清单（case_id + expected vs actual + rule_ref）
// ════════════════════════════════════════════════════════════════════
const FAILS = []
for (const rec of CASES) {
  for (const ch of rec.checks) if (!ch.ok) FAILS.push({ rec, ch })
}
if (FAILS.length) {
  console.log(`\n══════ 失败清单（${FAILS.length} 条断言 / ${CASES.filter((r) => !caseOK(r)).length} 条用例）══════`)
  for (const { rec, ch } of FAILS) {
    console.log(`✗ [${rec.dim}/${rec.kind}] ${rec.case_id}｜${ch.name}｜${ch.detail}`)
    console.log(`   rule_ref：${rec.rule_ref}`)
  }
} else {
  console.log('\n（无失败断言）')
}

// ════════════════════════════════════════════════════════════════════
// 7. 总计
// ════════════════════════════════════════════════════════════════════
const totalN = CASES.length
const totalOK = CASES.filter(caseOK).length
const totalChecks = CASES.reduce((a, r) => a + r.checks.length, 0)
const totalCheckOK = CASES.reduce((a, r) => a + r.checks.filter((x) => x.ok).length, 0)
console.log('\n══════ 合计 ══════')
for (const dim of ['R1', 'R2', 'R3']) {
  const s = SUMMARY[dim]
  console.log(`  ${dim}：用例 ${s.n}（通过 ${s.ok} / 失败 ${s.bad}），断言 ${s.checkOK}/${s.checkN}`)
}
console.log(`  合计：用例 ${totalN}（通过 ${totalOK} / 失败 ${totalN - totalOK}），断言 ${totalCheckOK}/${totalChecks}`)
console.log(`结果：${totalOK} 通过 / ${totalN - totalOK} 失败`)

process.exit(totalOK === totalN && META_ERRS.length === 0 ? 0 : 1)
