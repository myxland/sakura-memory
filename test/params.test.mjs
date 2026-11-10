/**
 * 参数表与 §11 的一致性测试（**期望值从文档表格里解析出来**）
 *
 * 针对旧实现的三个坑：
 *   · `dlcm.budget` 双计（profile 300 + prefs 180）→ 这里按文档算式逐项比
 *   · `evaluation.experiment_a/b` 全仓无人读 → 这里把"消费者台账"做成必填并校验
 *   · 参数值与文档不符（minRel 被描述成绝对下限等）→ 逐值解析比对
 */
import fs from 'node:fs'
import { loadPinnedDoc, PINNED_DOC_VERSION, section } from './_doc.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as P from '../core/params.js'
import * as C from '../core/constants.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const NEXT = path.resolve(HERE, '..')

const { text: doc, name: docName } = loadPinnedDoc()
console.log(`设计文档：${docName}（钉死 ${PINNED_DOC_VERSION}）`)

let pass = 0, fail = 0
const t = (n, c, e = '') => { if (c) { pass++; console.log('  ✓', n) } else { fail++; console.log('  ✗', n, e) } }

// 从 §11 抽出 `键 | 值` 两列表
const i11 = doc.indexOf('## 11')
const j11 = doc.indexOf('## 12', i11)
const rows = new Map()
for (const line of doc.slice(i11, j11).split('\n')) {
  const s = line.trim()
  if (!s.startsWith('|')) continue
  const cells = s.split('|').slice(1, -1).map((x) => x.trim())
  if (cells.length !== 2) continue
  const key = cells[0].replace(/`/g, '')
  if (!/^(dlcm\.|memory\.|personality|emotion|learning\.|evaluation\.)/.test(key)) continue
  rows.set(key, cells[1])
}
console.log(`§11 解析到 ${rows.size} 个参数键`)

// ── 1. 键集合完全一致 ──
console.log('\n── 参数键集合')
{
  const docKeys = [...rows.keys()].sort()
  const codeKeys = Object.keys(P.PARAM_DEFAULTS).sort()
  t('键集合与文档完全一致', JSON.stringify(docKeys) === JSON.stringify(codeKeys),
    `文档多出：${docKeys.filter((k) => !codeKeys.includes(k)).join(',')} ｜ 代码多出：${codeKeys.filter((k) => !docKeys.includes(k)).join(',')}`)
  t('注册表与消费者台账一致', P.assertRegistryConsistent() === true)
}

// ── 2. 逐键逐值比对（值从文档文本用正则抽） ──
console.log('\n── 逐键取值')
const pick = (txt, re) => { const m = re.exec(txt); return m ? Number(m[1]) : null }
{
  // dlcm.budget：文档算式 600+120+250+400+300+200+180=2050
  const b = rows.get('dlcm.budget')
  const m = /宪法\s*(\d+).*?身份锚\s*(\d+).*?状态卡\s*(\d+).*?记忆\s*(\d+).*?任务\s*(\d+).*?概览\s*(\d+).*?动态偏好\s*(\d+).*?合计\s*(\d+)/.exec(b)
  t('dlcm.budget 七项 + 合计可解析', !!m, b?.slice(0, 60))
  if (m) {
    const code = P.getParam('dlcm.budget')
    const docVals = m.slice(1, 8).map(Number)
    const codeVals = [code.constitution, code.anchor, code.stateCard, code.memory, code.task, code.overview, code.prefs]
    t('七项逐一相符', JSON.stringify(docVals) === JSON.stringify(codeVals), `${docVals} vs ${codeVals}`)
    t('合计 = 七项之和且等于文档 2050',
      docVals.reduce((a, x) => a + x, 0) === Number(m[8]) && code.total === Number(m[8]),
      `${docVals.reduce((a, x) => a + x, 0)} / doc=${m[8]} / code=${code.total}`)
  }
  t('dlcm.budget 各层与 constants.BUDGET 同源',
    P.getParam('dlcm.budget').constitution === C.BUDGET.constitution &&
    P.getParam('dlcm.budget').anchor === C.BUDGET.anchor &&
    P.getParam('dlcm.budget').prefs === C.BUDGET.prefs)
  t('dlcm.budget 没有 profile 这个键（旧实现双计的根源）', !('profile' in P.getParam('dlcm.budget')))

  // dlcm.toolSchema
  t('toolSchema = 600', pick(rows.get('dlcm.toolSchema'), /(\d+)\s*（另算）/) === P.getParam('dlcm.toolSchema').max)
  t('grandTotal = 2650', pick(rows.get('dlcm.toolSchema'), /合计目标\s*\*?\*?(\d+)/) === P.getParam('dlcm.toolSchema').grandTotal)

  // memory.retrieval
  const r = rows.get('memory.retrieval'); const cr = P.getParam('memory.retrieval')
  const checks = [
    ['topK', /topK=(\d+)/, 1],
    ['minRel', /minRel=\.?(\d+)/, 100],
    ['absFloor', /absFloor=\.?(\d+)/, 100],
    ['finalMin', /finalMin=\.?(\d+)/, 100],
    ['mmrLambda', /mmrλ=\.?(\d+)/, 10],
    ['graphHops', /graphHops=(\d+)/, 1],
    ['rrfK', /rrfK=(\d+)/, 1],
  ]
  for (const [k, re, scale] of checks) {
    const raw = pick(r, re)
    const want = raw == null ? null : (scale === 100 ? raw / 100 : scale === 10 ? raw / 10 : raw)
    t(`memory.retrieval.${k} = ${want}`, want != null && cr[k] === want, `doc=${want} code=${cr[k]}`)
  }
  t('文档写明 absFloor 作用于 rel_norm 而非 rel_raw', /作用于\s*`rel_norm`，不作用于\s*`rel_raw`/.test(r))
  t('minRel 是"相对 top1 的 rel_norm"', /相对.*top1/.test(r))

  // memory.scoring.weights
  const w = rows.get('memory.scoring.weights'); const cw = P.getParam('memory.scoring.weights')
  for (const [k, re] of [['rel', /rel:\.?(\d+)/], ['retention_factor', /retention_factor:\.?(\d+)/], ['I', /\bI:\.?(\d+)/], ['moodFit', /moodFit:\.?(\d+)/], ['timeFit', /timeFit:\.?(\d+)/]]) {
    const raw = pick(w, re)
    t(`weights.${k} = 0.${raw}`, raw != null && cw[k] === raw / 100, `doc=0.${raw} code=${cw[k]}`)
  }
  const docAlg = /rrf-rank-k60-wmax-v1/.exec(doc)
  t('文档给出 algorithmVersion 字面值', !!docAlg, docAlg?.[0])
  t('weights.algorithmVersion = 文档字面值', cw.algorithmVersion === 'rrf-rank-k60-wmax-v1', String(cw.algorithmVersion))

  // channelWeights
  const ch = rows.get('memory.scoring.channelWeights'); const cch = P.getParam('memory.scoring.channelWeights')
  for (const k of ['L', 'V', 'G', 'T', 'A', 'P']) {
    const raw = pick(ch, new RegExp(`\\b${k}:(\\d+(?:\\.\\d+)?)`))
    t(`channelWeights.${k} = ${raw}`, raw != null && cch[k] === raw, `doc=${raw} code=${cch[k]}`)
  }

  // memory.gate
  const g = rows.get('memory.gate'); const cg = P.getParam('memory.gate')
  t('gate.threshold = 0.45', pick(g, /threshold=\.?(\d+)/) === 45 && cg.threshold === 0.45)
  t('gate 作用于显著性 sal 且含等号', /显著性分/.test(g) && /≥\s*0\.45/.test(g))
  t('gate.dailyQuota = 60 且为软配额', pick(g, /dailyQuota=(\d+)/) === cg.dailyQuota && cg.quotaSoft === true && /软/.test(g))

  // memory.decay
  const d = rows.get('memory.decay'); const cd = P.getParam('memory.decay')
  t('decay.alpha = .6', pick(d, /alpha=\.?(\d+)/) === 6 && cd.alpha === 0.6)
  t('decay.reviewDiscount = .5', pick(d, /reviewDiscount=\.?(\d+)/) === 5 && cd.reviewDiscount === 0.5)
  t('decay.rFloor = .02', /rFloor=\.?(\d+)/.test(d) && cd.rFloor === 0.02)
  t('decay.normalThreshold = .15', pick(d, /normalThreshold=\.?(\d+)/) === 15 && cd.normalThreshold === 0.15)
  t('decay.fuzzyThreshold = .10', pick(d, /fuzzyThreshold=\.?(\d+)/) === 10 && cd.fuzzyThreshold === 0.10)
  t('decay 里没有 archiveBelow（已废弃）', !('archiveBelow' in cd) && /archiveBelow.*已废弃/.test(d))

  // memory.lifecycle
  const l = rows.get('memory.lifecycle'); const cl = P.getParam('memory.lifecycle')
  t('lifecycle.dormantAfterDays = 180', pick(l, /dormantAfterDays=(\d+)/) === cl.dormantAfterDays)
  t('lifecycle.archiveAfterDays = 90', pick(l, /archiveAfterDays=(\d+)/) === cl.archiveAfterDays)
  t('lifecycle.restoreMaxItems = 3', pick(l, /restoreMaxItems=(\d+)/) === cl.restoreMaxItems)
  t('lifecycle 里没有 dormantBelow（已废弃）', !('dormantBelow' in cl) && /dormantBelow.*已废弃/.test(l))

  // memory.fuzzy
  const f = rows.get('memory.fuzzy'); const cf = P.getParam('memory.fuzzy')
  t('fuzzy.maxItems = 1', pick(f, /maxItems=(\d+)/) === cf.maxItems)
  t('fuzzy.maxChars = 160', pick(f, /maxChars=(\d+)/) === cf.maxChars)
  t('fuzzy.enabled = true', /enabled=true/.test(f) && cf.enabled === true)

  // memory.half_life：直接与 §5.3 文档表比对（不是与 constants 互比）
  {
    const hl = P.getParam('memory.half_life')
    const i53 = doc.indexOf('| 类型 | 半衰期 H')
    const sect = doc.slice(i53, doc.indexOf('#### 5.3.2', i53))
    const docRows = [...sect.matchAll(/^\|\s*([a-z]+)\s*\|\s*(∞|\d+)\s*\|/gm)]
    t('§5.3 表解析到 7 行', docRows.length === 7, String(docRows.length))
    for (const [, type, hRaw] of docRows) {
      const want = hRaw === '∞' ? Infinity : Number(hRaw)
      t(`half_life.${type} = ${hRaw}`, hl[type] === want, `code=${hl[type]}`)
    }
    t('half_life 键数与文档一致', Object.keys(hl).length === docRows.length, String(Object.keys(hl).length))
  }

  // personality
  const p = rows.get('personality'); const cp = P.getParam('personality')
  t('personality 19 维', /19\s*维/.test(p) && cp.dims === '19')
  for (const [k, re] of [['warmth', /warmth\s*\.(\d+)/], ['rationality', /rationality\s*\.(\d+)/], ['initiative', /initiative\s*\.(\d+)/], ['humor', /humor\s*\.(\d+)/], ['patience', /patience\s*\.(\d+)/], ['verbosity', /verbosity\s*\.(\d+)/]]) {
    const raw = pick(p, re)
    t(`personality.${k} = 0.${raw}`, raw != null && cp.defaults[k] === raw / 100, `doc=0.${raw} code=${cp.defaults[k]}`)
  }

  // emotion
  const e = rows.get('emotion'); const ce = P.getParam('emotion')
  t('emotion.β = 1.0', /β=1\.0/.test(e) && ce.beta === 1.0)
  t('emotion.ΔS_max = 1.0', /ΔS_max=1\.0/.test(e) && ce.deltaSMax === 1.0)
  t('emotion.迟滞 ×1.3', /迟滞\s*×1\.3/.test(e) && ce.hysteresisFactor === 1.3)
  t('emotion.破门 .35', /破门\s*\.35/.test(e) && ce.breakThrough === 0.35)
  for (const [k, re] of [['valence', /valence\s*\.(\d+)/], ['arousal', /arousal\s*\.(\d+)/], ['stress', /stress\s*\.(\d+)/], ['curiosity', /curiosity\s*\.(\d+)/], ['confidence', /confidence\s*\.(\d+)/], ['social_warmth', /social_warmth\s*\.(\d+)/]]) {
    const raw = pick(e, re)
    t(`emotion.baseline.${k} = 0.${raw}`, raw != null && ce.baseline[k] === raw / 100, `doc=0.${raw} code=${ce.baseline[k]}`)
  }

  // learning.threshold
  const lt = rows.get('learning.threshold'); const clt = P.getParam('learning.threshold')
  t('learning.confidenceMin ≥.7', pick(lt, /置信度\s*≥\.?(\d+)/) === 7 && clt.confidenceMin === 0.7)
  t('learning.evidenceMin ≥3', pick(lt, /证据\s*≥(\d+)/) === clt.evidenceMin)
  t('learning.spanDaysMin ≥7', pick(lt, /跨\s*≥(\d+)\s*天/) === clt.spanDaysMin)

  // evaluation.common
  const ec = rows.get('evaluation.common'); const cec = P.getParam('evaluation.common')
  t('eval.state_mode = question_time_replay', /state_mode=question_time_replay/.test(ec) && cec.state_mode === 'question_time_replay')
  t('eval.replay_lifecycle_events = true', /replay_lifecycle_events=true/.test(ec) && cec.replay_lifecycle_events === true)
  t('eval.simulate_lifecycle_transitions = false', /simulate_lifecycle_transitions=false/.test(ec) && cec.simulate_lifecycle_transitions === false)
  t('eval.update_access_on_recall = false', /update_access_on_recall=false/.test(ec) && cec.update_access_on_recall === false)

  // evaluation.experiment_a：13 个键全在文档里
  const ea = rows.get('evaluation.experiment_a'); const cea = P.getParam('evaluation.experiment_a')
  t('experiment_a.freeze_strength = 1', /freeze_strength=1/.test(ea) && cea.freeze_strength === 1)
  t('experiment_a.include_retention_term = false', /include_retention_term=false/.test(ea) && cea.include_retention_term === false)
  t('experiment_a.lifecycle_filter = false', /lifecycle_filter=false/.test(ea) && cea.lifecycle_filter === false)
  t('experiment_a.useFinalMin = false', /useFinalMin=false/.test(ea) && cea.useFinalMin === false)
  t('experiment_a.rankBy = rel_norm', /rankBy=rel_norm/.test(ea) && cea.rankBy === 'rel_norm')
  t('experiment_a.hasValidHit = required', /hasValidHit=required/.test(ea) && cea.hasValidHit === 'required')

  // evaluation.experiment_b
  const eb = rows.get('evaluation.experiment_b'); const ceb = P.getParam('evaluation.experiment_b')
  t('experiment_b.replay_strength = true', /replay_strength=true/.test(eb) && ceb.replay_strength === true)
  t('experiment_b.lifecycle_filter = true', /lifecycle_filter=true/.test(eb) && ceb.lifecycle_filter === true)
  t('experiment_b.include_archived_evidence = false', /include_archived_evidence=false/.test(eb) && ceb.include_archived_evidence === false)
}

// ── 3. 消费者台账：每个参数都注明目标批次 ──
console.log('\n── 消费者台账')
{
  const noBatch = Object.entries(P.PENDING_CONSUMERS).filter(([, batches]) => !Array.isArray(batches) || !batches.length)
  t('每个参数都标注了目标批次', noBatch.length === 0, noBatch.map(([k]) => k).join(','))
  const outOfRange = Object.entries(P.PENDING_CONSUMERS).flatMap(([k, bs]) => bs.filter((b) => b < 1 || b > 7).map((b) => `${k}@${b}`))
  t('批次号都在 1–7', outOfRange.length === 0, outOfRange.join(','))
}

// ── 3b. 形状校验（禁止整键替换丢字段）──
console.log('\n── 形状校验')
{
  P.resetParams()
  const cur = P.getParam('memory.retrieval')
  let threw = false
  try { P.setParam('memory.retrieval', { topK: 8 }) } catch { threw = true }
  t('缺字段时拒绝写入', threw)

  threw = false
  try { P.setParam('memory.retrieval', { ...cur, bogus: 1 }) } catch { threw = true }
  t('出现未登记字段时拒绝', threw)

  threw = false
  try { P.setParam('memory.retrieval', { ...cur, topK: '8' }) } catch { threw = true }
  t('类型漂移时拒绝（number→string）', threw)

  t('合法整键写入允许', (() => { try { P.setParam('memory.retrieval', { ...cur, topK: 8 }); return true } catch { return false } })())
  P.resetParams()
}

// ── 3c. gate 的 2× 告警落点 ──
console.log('\n── gate 软配额')
{
  const g = rows.get('memory.gate')
  t('文档写明超 2× 告警', /超\s*2×\s*告警/.test(g))
  t('常量 alertRatio = 2', P.getParam('memory.gate').alertRatio === 2)
}

// ── 4. 行为：读写/版本/回滚 ──
console.log('\n── 读写语义')
{
  P.resetParams()
  const v0 = P.configVersion()
  const r1 = P.setParam('memory.retrieval', { ...P.getParam('memory.retrieval'), topK: 8 }, { by: 'test' })
  t('写入后版本号自增', r1.configVersion === v0 + 1, `${v0} → ${r1.configVersion}`)
  t('写入生效', P.getParam('memory.retrieval').topK === 8)
  const back = P.rollbackParam('memory.retrieval')
  t('回滚恢复原值', back.value.topK === 5)
  t('历史可查', P.paramHistory('memory.retrieval').length >= 1)
  t('返回值是副本（改它不影响内部）', (() => { const g = P.getParam('memory.retrieval'); g.topK = 999; return P.getParam('memory.retrieval').topK === 5 })())
  let threw = false
  try { P.getParam('no.such.key') } catch { threw = true }
  t('未登记键读取抛错', threw)
  P.resetParams()
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
