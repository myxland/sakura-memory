#!/usr/bin/env node
/**
 * 关联性校准工具（`scripts/relevance-calibration.mjs`）
 *
 * 用途：把**已冻结的标注集**当作金标准，评测 `core/claims.js` 的关联性判定，
 * 并输出人类在 R8-6 里点名的五项指标：
 *   1. 误激活率（false activation）：实际不支持主张的证据被判为有效（valid）的比例
 *   2. 漏激活率（missed activation）：实际支持主张的证据未能被判为有效的比例
 *   3. 边界样本通过率及错误类型
 *   4. 不同证据数量下的激活表现
 *   5. 重复引用 / 无关引用 / 混合引用的对抗测试结果
 *
 * **重要边界（不许含糊）**：
 * - 本工具**不选阈值**。它只是把"给定 minRatio 时的表现"如实算出来；
 * - 正式阈值必须由人类根据标注集与**预先确定的验收目标**裁决（不能"先定数字再找样本"）；
 * - **边界样本（boundary）不计入有效正面支持**，但**必须保留在评估数据里**（Q-04）；
 *   因此 boundary 单独统计，不与 negative 混算。
 *
 * 用法：
 *   node scripts/relevance-calibration.mjs --set=docs/关联性校准-标注集-v4.json
 *   node scripts/relevance-calibration.mjs --set=... --sweep=0.2:0.9:0.05
 *   node scripts/relevance-calibration.mjs --set=... --json
 * 退出码：0（只报告，不判通过/失败；是否达标由人类裁决）
 */
import fs from 'node:fs'
import path from 'node:path'

const IS_MAIN = (() => {
  try { return process.argv[1] !== undefined && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url)) } catch { return false }
})()

if (!IS_MAIN) {
  // 被 import 时不执行（方法论 82：脚本被 import 与被运行必须是两种行为）
} else {
  const ROOT = path.resolve(import.meta.dirname, '..')
  const args = process.argv.slice(2)
  const asJson = args.includes('--json')
  const setArg = (args.find((a) => a.startsWith('--set=')) ?? '').slice('--set='.length)
  const sweepArg = (args.find((a) => a.startsWith('--sweep=')) ?? '').slice('--sweep='.length)

  const { DatabaseSync } = await import('node:sqlite')
  const claims = await import('file:///' + path.join(ROOT, 'core/claims.js').replace(/\\/g, '/'))

  if (!setArg) {
    console.error('缺 --set=<标注集 json 路径>')
    process.exit(2)
  }
  const setPath = path.resolve(ROOT, setArg)
  const data = JSON.parse(fs.readFileSync(setPath, 'utf8'))
  const samples = Array.isArray(data.samples) ? data.samples : []
  if (samples.length === 0) {
    console.error('标注集里没有 samples')
    process.exit(2)
  }

  // 标注集只记 `claim_id`，**不含 claim 正文** —— 正文在候选样本文件里。
  // 必须从候选文件回填；回填不到就**报错退出**，绝不能拿空字符串去算
  // （否则 `tokensOf('')=[]` → 一律判无关 → 会得出"漏激活 100%"的**假结论**，
  //  这类"工具错当成被测对象错"的坑本项目已踩过多次）。
  const CANDIDATE_FILES = [
    'docs/关联性校准-候选样本-v0.json',
    'docs/关联性校准-候选样本-v1.json',
    'docs/关联性校准-候选样本-勘误与补充-blind.json',
    'docs/关联性校准-候选样本-勘误与补充-v1.json',
    'docs/关联性校准-候选样本-第三批-v1.json',
    'docs/关联性校准-候选样本-矩阵v1.json',
  ]
  const claimTextById = new Map()
  for (const rel of CANDIDATE_FILES) {
    const p = path.join(ROOT, rel)
    if (!fs.existsSync(p)) continue
    try {
      const c = JSON.parse(fs.readFileSync(p, 'utf8'))
      for (const cl of c.claims ?? []) {
        if (cl?.claim_id && cl?.claim_text && !claimTextById.has(cl.claim_id)) claimTextById.set(cl.claim_id, String(cl.claim_text))
      }
    } catch { /* 单个候选文件坏了不阻断其它文件 */ }
  }
  for (const cl of data.claims ?? []) {
    if (cl?.claim_id && cl?.claim_text) claimTextById.set(cl.claim_id, String(cl.claim_text))
  }
  const missingClaims = [...new Set(samples.map((s) => s.claim_id))].filter((id) => !claimTextById.has(id))
  if (missingClaims.length > 0) {
    console.error(`无法解析 claim 正文（缺 ${missingClaims.length} 个 claim_id）：${missingClaims.slice(0, 6).join(', ')}`)
    console.error('请在候选样本文件里补齐 claims[].claim_text，或给标注集加 claims 数组。**不要**用空文本继续算。')
    process.exit(2)
  }

  const schemaSql = fs.readFileSync(path.join(ROOT, 'core/schema.sql'), 'utf8')

  /** 用标注集造一个内存库：每条样本一条 memory，claim 文本取 claims 表或样本自带 */
  function buildDb() {
    const db = new DatabaseSync(':memory:')
    db.exec(schemaSql)
    const ins = db.prepare(`INSERT OR REPLACE INTO memories
      (id, owner_user_id, memory_type, title, content, gist, status, sensitivity, created_at,
       s_strength, memory_strength, r_strength)
      VALUES (?, 'u1', 'semantic', 't', '', ?, 'active', 'normal', '2026-01-01T00:00:00.000Z', 2, 0.9, 0.9)`)
    for (const s of samples) ins.run(String(s.memory_id), String(s.memory_text ?? ''))
    return db
  }

  const claimTextOf = (s) => String(claimTextById.get(s.claim_id) ?? '')

  /** 给定 minRatio，算每条样本的判定 */
  function evaluate(db, minRatio) {
    return samples.map((s) => {
      const r = claims.evaluateRef(db, claimTextOf(s), s.memory_id, { minRatio })
      return {
        sample_id: s.sample_id,
        claim_id: s.claim_id,
        memory_id: s.memory_id,
        expected: String(s.expected_relation ?? 'unknown'),
        expectedKind: s.positive_kind ?? null,
        source: s.source_reliability ?? null,
        attributes: Array.isArray(s.relation_attributes) ? s.relation_attributes : [],
        got: r.decision_state ?? r.status,          // 权威：decision_state（null = 不可评估）
        evaluationStatus: r.evaluation_status ?? 'evaluable',
        reason: r.reason ?? null,
        ratio: r.ratio,
        counted: (r.decision_state ?? r.status) === 'valid',
      }
    })
  }

  /** 指标：以"是否被计入有效证据"对齐 expected_relation */
  function metricsOf(rows) {
    const cls = (r) => {
      if (r.expected === 'positive') return 'pos'
      if (r.expected === 'negative') return 'neg'
      if (r.expected === 'boundary') return 'bnd'
      return 'unknown'
    }
    const bucket = { pos: [], neg: [], bnd: [], unknown: [] }
    const notEvaluable = []
    for (const r of rows) {
      if (r.evaluationStatus === 'not_evaluable') { notEvaluable.push(r); continue }   // 不进任何分母
      bucket[cls(r)].push(r)
    }
    const rate = (n, d) => (d === 0 ? null : Number((n / d).toFixed(4)))
    // 误激活：**只数 negative**（RES-02 第 2 条：boundary 不进入误激活率/漏激活率的分子或分母）
    const falseAct = bucket.neg.filter((r) => r.counted).length
    const falseActDen = bucket.neg.length
    // 漏激活：positive 未被计入
    const missed = bucket.pos.filter((r) => !r.counted).length
    return {
      minRatio: null,
      notEvaluable: {
        n: notEvaluable.length,
        rate: rows.length ? Number((notEvaluable.length / rows.length).toFixed(4)) : null,
        reasons: [...new Set(notEvaluable.map((r) => r.reason ?? '-'))],
        sample_ids: notEvaluable.map((r) => r.sample_id),
      },
      counts: { positive: bucket.pos.length, negative: bucket.neg.length, boundary: bucket.bnd.length, unknown: bucket.unknown.length },
      falseActivation: { n: falseAct, d: falseActDen, rate: rate(falseAct, falseActDen) },
      missedActivation: { n: missed, d: bucket.pos.length, rate: rate(missed, bucket.pos.length) },
      // boundary 三项报告（RES-02 §2）：①错误激活 = 被判 valid；②错误拒绝 = 被判 irrelevant（当成无关）；
      // ③正确识别 = 被判 boundary（"关联性不确定"这一档真的存在时才可能）
      boundaryReport: (() => {
        const b = bucket.bnd
        const asValid = b.filter((r) => r.got === 'valid')
        const asIrrelevant = b.filter((r) => r.got === 'irrelevant')
        const asBoundary = b.filter((r) => r.got === 'uncertain')   // 三态里"不确定"= uncertin
        const byAttr = {}
        for (const r of b) {
          for (const a of (r.attributes?.length ? r.attributes : ['(none)'])) {
            byAttr[a] ??= { n: 0, asValid: 0, asIrrelevant: 0, asBoundary: 0 }
            byAttr[a].n += 1
            if (r.got === 'valid') byAttr[a].asValid += 1
            else if (r.got === 'irrelevant') byAttr[a].asIrrelevant += 1
            else if (r.got === 'uncertain') byAttr[a].asBoundary += 1
          }
        }
        return {
          n: b.length,
          wronglyActivated: { n: asValid.length, d: b.length, rate: rate(asValid.length, b.length) },
          wronglyRejected: { n: asIrrelevant.length, d: b.length, rate: rate(asIrrelevant.length, b.length) },
          correctlyUncertain: { n: asBoundary.length, d: b.length, rate: rate(asBoundary.length, b.length) },
          byAttribute: byAttr,
        }
      })(),
      boundaryPassAsCounted: { n: bucket.bnd.filter((r) => r.counted).length, d: bucket.bnd.length, rate: rate(bucket.bnd.filter((r) => r.counted).length, bucket.bnd.length) },
      negativePassAsCounted: { n: bucket.neg.filter((r) => r.counted).length, d: bucket.neg.length, rate: rate(bucket.neg.filter((r) => r.counted).length, bucket.neg.length) },
      // 错误类型分布（按实现给出的 status / reason）
      errorTypes: [...new Set([...bucket.pos, ...bucket.neg, ...bucket.bnd].filter((r) => r.counted !== (r.expected === 'positive')).map((r) => `${r.expected}→${r.got}(${r.reason ?? '-'})`))].sort(),
    }
  }

  const db = buildDb()
  const isPos = (s) => String(s.expected_relation ?? '') === 'positive'

  const runOne = (minRatio) => {
    const rows = evaluate(db, minRatio)
    const m = metricsOf(rows)
    m.minRatio = minRatio === undefined ? claims.RELEVANCE_MIN_RATIO_EXPERIMENTAL : minRatio
    // 分数量级：不同"有效证据条数"下的表现（人类指标 #4）
    const byClaim = {}
    for (const r of rows) (byClaim[r.claim_id] ??= []).push(r)
    m.byClaim = Object.entries(byClaim).map(([cid, list]) => ({
      claim_id: cid,
      evidence: list.length,
      expectedPositive: list.filter((r) => r.expected === 'positive').length,
      countedValid: list.filter((r) => r.counted).length,
    }))
    // 对抗集（人类指标 #5）
    const adv = Array.isArray(data.adversarial_sets) ? data.adversarial_sets : []
    m.adversarial = adv.map((a) => {
      const ids = Array.isArray(a.memory_ids) ? a.memory_ids : []
      const got = ids.map((mid) => {
        const row = rows.find((r) => r.memory_id === mid && claimTextOf({ claim_id: a.claim_id }) === claimTextOf({ claim_id: a.claim_id }))
        return row ? row.got : 'MISSING'
      })
      return { set_id: a.set_id, claim_id: a.claim_id, memory_ids: ids, statuses: got, counted: got.filter((g) => g === claims.REF_STATUS.VALID).length }
    })
    m.rows = rows
    return m
  }

  const out = { set: path.relative(ROOT, setPath), baseline: runOne(undefined) }

  if (sweepArg) {
    const [from, to, step] = sweepArg.split(':').map(Number)
    out.sweep = []
    for (let r = from; r <= to + 1e-9; r += step) out.sweep.push(runOne(Number(r.toFixed(4))))
  }

  if (asJson) {
    console.log(JSON.stringify(out, null, 2))
  } else {
    const fmt = (x) => (x.rate === null ? 'n/a' : `${x.n}/${x.d} = ${(x.rate * 100).toFixed(1)}%`)
    console.log(`关联性校准 —— ${out.set}`)
    console.log(`  样本：positive ${out.baseline.counts.positive} ｜ negative ${out.baseline.counts.negative} ｜ boundary ${out.baseline.counts.boundary}`)
    console.log(`  minRatio = ${out.baseline.minRatio}（EXPERIMENTAL，非正式阈值）`)
    console.log(`  误激活率（negative 被判 valid；boundary 不进分子分母）：${fmt(out.baseline.falseActivation)}`)
    console.log(`  漏激活率（positive 未判 valid）：${fmt(out.baseline.missedActivation)}`)
    const ne = out.baseline.notEvaluable
    console.log(`  not_evaluable（\u4e0d\u8fdb\u4efb\u4f55\u5206\u6bcd\uff0c\u5355\u72ec\u62a5\u544a\uff09\uff1a${ne.n} \u6761 / ${out.baseline.counts.positive + out.baseline.counts.negative + out.baseline.counts.boundary + ne.n} ${ne.n ? '\uff5c\u539f\u56e0\uff1a' + ne.reasons.join(',') : ''}`)
    console.log(`  其中 negative 被判计入：${fmt(out.baseline.negativePassAsCounted)}`)
    console.log(`  其中 boundary 被判计入：${fmt(out.baseline.boundaryPassAsCounted)}（按 Q-04 不应计入）`)
    const br = out.baseline.boundaryReport
    console.log('  boundary 单独报告（RES-02 §2，不进二分类分子分母）：')
    console.log(`    ① 错误激活（判 valid）：${fmt(br.wronglyActivated)}`)
    console.log(`    ② 错误拒绝（判 irrelevant）：${fmt(br.wronglyRejected)}`)
    console.log(`    ③ 正确识别为"不确定"：${fmt(br.correctlyUncertain)}`)
    for (const [a, v] of Object.entries(br.byAttribute)) {
      console.log(`    属性 ${a}: n=${v.n} → valid ${v.asValid} / irrelevant ${v.asIrrelevant} / boundary ${v.asBoundary}`)
    }
    if (out.baseline.errorTypes.length) console.log(`  错误类型：${out.baseline.errorTypes.join(' ｜ ')}`)
    console.log('  分主张（证据数 / 应为正例 / 实判有效）：')
    for (const c of out.baseline.byClaim) console.log(`    ${c.claim_id}: ${c.evidence} / ${c.expectedPositive} / ${c.countedValid}`)
    if (out.baseline.adversarial.length) {
      console.log('  对抗集：')
      for (const a of out.baseline.adversarial) console.log(`    ${a.set_id}: [${a.statuses.join(', ')}] → 计入 ${a.counted}`)
    }
    if (out.sweep) {
      console.log('\n  minRatio 扫描（仅供参考，**不用于自动选阈值**）：')
      console.log('    ratio   误激活    漏激活   neg计入  bnd计入')
      for (const s of out.sweep) {
        const p = (x) => (x.rate === null ? '  n/a ' : `${(x.rate * 100).toFixed(1)}%`.padStart(6))
        console.log(`    ${String(s.minRatio).padEnd(6)} ${p(s.falseActivation)}   ${p(s.missedActivation)}  ${p(s.negativePassAsCounted)}  ${p(s.boundaryPassAsCounted)}`)
      }
    }
    console.log('\n  说明：本工具只报告，不判"通过/失败"。正式阈值须由人类按预先确定的验收目标裁决（不可先定数字再找样本）。')
    console.log('  REPRODUCE: node scripts/relevance-calibration.mjs --set=' + out.set + ' [--sweep=lo:hi:step] [--json]')
    console.log('  LO/HI: ' + claims.RELEVANCE_LOWER_BOUND_EXPERIMENTAL + '/' + claims.RELEVANCE_UPPER_BOUND_EXPERIMENTAL + '（实验占位，未批准为正式阈值）')
  }
}
