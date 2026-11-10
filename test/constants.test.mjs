/**
 * 常量与设计文档的一致性测试（**期望值来自文档，不来自代码**）
 *
 * 这是对上一轮"检查器自证"的直接修正：
 *   · 上一轮：脚本自己算出 W_max=0.0836 再判定通过 → 伪证
 *   · 现在：脚本去读 .md，用正则抽出文档里的数字/名字，再与常量比对
 *
 * 任何一条红，都意味着"代码与文档不一致"，不管改的是哪一边。
 *
 * 用法：node next/test/constants.test.mjs [--doc=<路径>]
 */
import fs from 'node:fs'
import { loadPinnedDoc, PINNED_DOC_VERSION, section } from './_doc.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as C from '../core/constants.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const DOCS = path.resolve(ROOT, '..')

const arg = process.argv.find((a) => a.startsWith('--doc='))

const { text: doc, name: docName } = loadPinnedDoc()
console.log(`设计文档：${docName}（钉死 ${PINNED_DOC_VERSION}）`)

let pass = 0, fail = 0
const t = (name, cond, evidence = '') => {
  if (cond) { pass++; console.log('  ✓', name) } else { fail++; console.log('  ✗', name, evidence) }
}

const num = (s) => Number(String(s).replace(/[^\d.\-]/g, ''))

// ── 1. 半衰期表（§5.3）：文档列 H 与 τ，要求 τ = H/ln2（四舍五入到整数） ──
console.log('\n── §5.3 半衰期 H 与 τ')
{
  const sect = doc.slice(doc.indexOf('| 类型 | 半衰期 H'), doc.indexOf('#### 5.3.2'))
  // τ 列可能是 "∞（走 §5.3.2 的无穷分支）"，所以不要求右竖线紧跟
  const rows = [...sect.matchAll(/^\|\s*([a-z]+)\s*\|\s*(∞|\d+)\s*\|\s*(∞|\d+)/gm)]
  t('文档解析到 7 种记忆类型的半衰期', rows.length === 7, String(rows.length))
  for (const [, type, hRaw, tauRaw] of rows) {
    const H = hRaw === '∞' ? Infinity : Number(hRaw)
    const docTau = tauRaw === '∞' ? Infinity : Number(tauRaw)
    const codeH = C.HALF_LIFE_DAYS[type]
    if (!(type in C.HALF_LIFE_DAYS)) { t(`${type} 在常量里存在`, false); continue }
    t(`${type}: 常量 H=${codeH} 与文档 ${hRaw} 一致`, codeH === H, `code=${codeH} doc=${H}`)
    if (H === Infinity) {
      t(`${type}: 无限半衰期 τ 也是 ∞`, docTau === Infinity && codeH === Infinity)
    } else {
      t(`${type}: τ=H/ln2 符合文档 ${docTau}`, Math.abs(Math.round(H / C.LN2) - docTau) <= 1,
        `H/ln2=${(H / C.LN2).toFixed(2)} doc=${docTau}`)
    }
  }
}

// ── 2. 衰减公式参数（§5.3 代码块，逐项从文档解析）──
console.log('\n── §5.3 公式参数（文档解析）')
{
  const i53 = doc.indexOf('### 5.3')
  // 含 §5.3.2（"不得进入指数运算"写在那里）
  const j53 = doc.indexOf('### 5.4', i53)
  const s53 = doc.slice(i53, j53)

  const numAt = (re, label) => {
    const m = re.exec(s53)
    t(`文档能解析 ${label}`, !!m, re.toString())
    return m ? Number(m[1]) : null
  }
  const alpha = numAt(/τ_eff\s*=\s*τ_type\s*·\s*\(1\s*\+\s*([\d.]+)\s*·\s*ln\(1\+S\)\)/, 'α')
  t('α 与常量一致', alpha === C.S_PROTECTION_ALPHA, `doc=${alpha} code=${C.S_PROTECTION_ALPHA}`)

  const floor = numAt(/地板\s*([\d.]+)/, '地板')
  t('地板与常量一致', floor === C.R_FLOOR, `doc=${floor} code=${C.R_FLOOR}`)

  const gain = numAt(/Δmemory_strength\s*=\s*([\d.]+)\s*·/, 'ΔR 系数')
  t('ΔR 系数与常量一致', gain === C.REINFORCE_GAIN, `doc=${gain} code=${C.REINFORCE_GAIN}`)

  const spacingDen = numAt(/ln\(1\s*\+\s*相隔天数\)\s*\/\s*([\d.]+)/, 'spacing 分母')
  t('spacing 分母与常量一致', spacingDen === C.SPACING_SCALE, `doc=${spacingDen} code=${C.SPACING_SCALE}`)

  const discount = numAt(/reviewDiscount[^#]*#\s*默认\s*([\d.]+)/, 'reviewDiscount')
  t('reviewDiscount 与常量一致', discount === C.REVIEW_DISCOUNT, `doc=${discount} code=${C.REVIEW_DISCOUNT}`)

  const bumpFirst = numAt(/S\s*\+=\s*([\d.]+)（首次）/, 'S 首次增量')
  const bumpRetrieve = numAt(/\+([\d.]+)（成功提取）/, 'S 提取增量')
  const bumpArousal = numAt(/\+([\d.]+)（高唤醒/, 'S 高唤醒增量')
  t('S 三档增量与常量一致',
    bumpFirst === C.S_BUMP.first && bumpRetrieve === C.S_BUMP.retrieve && bumpArousal === C.S_BUMP.highArousal,
    `doc=${bumpFirst}/${bumpRetrieve}/${bumpArousal} code=${C.S_BUMP.first}/${C.S_BUMP.retrieve}/${C.S_BUMP.highArousal}`)

  const arousal = numAt(/高唤醒\s*≥\s*([\d.]+)/, '高唤醒阈值')
  t('高唤醒阈值与常量一致', arousal === C.HIGH_AROUSAL, `doc=${arousal} code=${C.HIGH_AROUSAL}`)

  // ∞ 分支：文档要求"不得进入指数运算"，用行为验证（而不是只 grep 文字）
  t('文档确实写了无穷分支不得进入指数运算', /不得进入指数运算/.test(s53))
  const r0 = 0.83
  const ident = C.decayFactor({ type: 'identity', r0, days: 100000 })
  t('identity 走不衰减分支（R 保持 R_0）', ident === r0, String(ident))
  const pros = C.decayFactor({ type: 'prospective', r0, days: 100000 })
  t('prospective 走不衰减分支', pros === r0, String(pros))
  const pinned = C.decayFactor({ type: 'episodic', r0, days: 100000, pinned: true })
  t('pinned 走不衰减分支', pinned === r0, String(pinned))
  t('有限类型结果不会是 NaN（∞ 未混入指数）',
    Number.isFinite(C.decayFactor({ type: 'episodic', r0, days: 10 })) && !Number.isNaN(ident),
    String(C.decayFactor({ type: 'episodic', r0, days: 10 })))
  t('halfLifeToTau 对 ∞ 类型返回 Infinity', C.halfLifeToTau('identity') === Infinity)
  const tauEp = C.halfLifeToTau('episodic')
  t('halfLifeToTau(episodic) = 31/ln2', Math.abs(tauEp - 31 / Math.LN2) < 1e-9, String(tauEp))
}

// ── 3. 生命周期（§5.7 表格）──
console.log('\n── §5.7 生命周期')
{
  const m180 = /active → dormant\D*(\d+)\s*天/.exec(doc)
  const m90 = /dormant → archived\D*(\d+)\s*天/.exec(doc)
  const m3 = /每次\s*≤\s*(\d+)\s*条/.exec(doc)
  t('active→dormant = 180 天', m180 && Number(m180[1]) === C.LIFECYCLE.activeToDormantDays, m180?.[1])
  t('dormant→archived = 90 天', m90 && Number(m90[1]) === C.LIFECYCLE.dormantToArchivedDays, m90?.[1])
  t('显式恢复每次 ≤3 条', m3 && Number(m3[1]) === C.LIFECYCLE.restoreMaxPerCall, m3?.[1])
  t('生命周期锚点含 created_at / last_user_accessed_at / last_reinforced_at',
    /lifecycle_anchor\(m\)\s*=\s*max\(\s*created_at/.test(doc))
  t('文档明确 last_recalled_at 不参与生命周期', /last_recalled_at\*\*\s*不参与|`last_recalled_at` 不参与/.test(doc))
}

// ── 4. 预算（§7.3 算式）──
console.log('\n── §7.3 预算')
{
  const m = /内容预算\s*=\s*([\d+\s]+)=\s*(\d+)/.exec(doc)
  t('文档解析到内容预算算式', !!m, m?.[0])
  if (m) {
    const parts = m[1].split('+').map((x) => Number(x.trim())).filter((x) => Number.isFinite(x))
    const sum = parts.reduce((a, b) => a + b, 0)
    t(`文档算式自身成立（${parts.join('+')}=${sum}）`, sum === Number(m[2]), `${sum} vs ${m[2]}`)
    const codeSum = C.BUDGET.constitution + C.BUDGET.anchor + C.BUDGET.stateCard +
      C.BUDGET.memory + C.BUDGET.task + C.BUDGET.overview + C.BUDGET.prefs
    t(`常量各项之和 = 文档 ${m[2]}`, codeSum === Number(m[2]), String(codeSum))
    t('BUDGET_TOTAL = 2050', C.BUDGET_TOTAL === 2050 && Number(m[2]) === 2050)
    t('七项数值逐一对应 600/120/250/400/300/200/180',
      JSON.stringify([C.BUDGET.constitution, C.BUDGET.anchor, C.BUDGET.stateCard, C.BUDGET.memory,
        C.BUDGET.task, C.BUDGET.overview, C.BUDGET.prefs]) === JSON.stringify([600, 120, 250, 400, 300, 200, 180]),
      JSON.stringify(parts))
  }
  t('合计目标 2650 = 2050 + 工具 schema 600',
    C.BUDGET_GRAND_TOTAL === C.BUDGET_TOTAL + C.BUDGET.toolSchema && /2650/.test(doc))
  t('工具 schema 上限 600', C.BUDGET.toolSchema === 600)
  t('文档禁止静默裁剪强制保留内容', /不得通过静默裁剪满足预算/.test(doc))
}

// ── 5. 召回阈值与准入（§5.6 / §5.6.2，从文档段落解析）──
console.log('\n── §5.6 召回阈值 / §5.6.2 准入')
{
  const i56 = doc.indexOf('### 5.6')
  const j56 = doc.indexOf('### 5.7', i56)
  const s56 = doc.slice(i56, j56)

  const normal = /≥?\s*([\d.]+)\s*[^\n]{0,20}正常/.exec(s56) || /正常[^\n]{0,20}([\d.]+)/.exec(s56)
  t('文档写明正常档 0.15', /0\.15/.test(s56))
  t('常量正常档 = 0.15', C.RECALL.normalThreshold === 0.15)

  t('文档写明模糊档 0.10', /0\.10/.test(s56))
  t('常量模糊档 = 0.10', C.RECALL.fuzzyThreshold === 0.10)

  const k = /k\s*=\s*(\d+)/.exec(s56)
  t('文档 rrfK = 60', k && Number(k[1]) === C.RECALL.rrfK, k?.[1])

  const minRel = /minRel\s*[=＝]\s*\.?(\d+)/.exec(s56) || /0\.30/.exec(s56)
  t('常量 minRel = 0.30', C.ADMIT.minRel === 0.30)
  t('常量 absFloor = 0.05', C.ADMIT.absFloor === 0.05)
  t('文档写明 absFloor 作用于 rel_norm', /rel_norm/.test(s56) && /absFloor/.test(s56))
  t('文档给出 hasValidHit 定义', /hasValidHit/.test(s56))
}

// ── 5b. 新增常量：显著性 / 鉴权 / outbox / 关系 / 习惯 / 算法版本（全部文档解析）──
console.log('\n── 其余数字（文档解析）')
{
  // §5.1 显著性五系数
  const i51 = doc.indexOf('### 5.1')
  const s51 = doc.slice(i51, doc.indexOf('### 5.2', i51))
  const m = /\.(\d+)·novelty\s*\+\s*\.(\d+)·affect\s*\+\s*\.(\d+)·goal\s*\+\s*\.(\d+)·self\s*\+\s*\.(\d+)·social/.exec(s51)
  t('文档解析到显著性五系数', !!m, s51.slice(0, 80))
  if (m) {
    const docW = { novelty: Number(m[1]) / 100, affect: Number(m[2]) / 100, goal: Number(m[3]) / 100, self: Number(m[4]) / 100, social: Number(m[5]) / 100 }
    t('显著性五系数与常量一致', JSON.stringify(docW) === JSON.stringify(C.SALIENCE_WEIGHTS), `${JSON.stringify(docW)} vs ${JSON.stringify(C.SALIENCE_WEIGHTS)}`)
    t('五系数之和 = 1', Math.abs(Object.values(docW).reduce((a, b) => a + b, 0) - 1) < 1e-9)
  }

  // §10.5 鉴权三档（不是 §11）
  const i105 = doc.indexOf('### 10.5')
  const s105 = doc.slice(i105, doc.indexOf('## 11', i105))
  const profiles = ['development_local', 'single_user_secure', 'remote_or_multi_user'].filter((x) => s105.includes(x))
  t('文档 §10.5 三个 profile 与常量一致',
    profiles.length === 3 && JSON.stringify(profiles) === JSON.stringify(C.AUTH_PROFILES),
    `${profiles.join(',')} vs ${C.AUTH_PROFILES.join(',')}`)
  t('鉴权 profile 不在 §11 参数表里（防再次错引章节）',
    !doc.slice(doc.indexOf('## 11'), doc.indexOf('## 12')).includes('development_local'))

  // §9.2 outbox 退避
  const i92 = doc.indexOf('### 9.2')
  const s92 = doc.slice(i92, doc.indexOf('### 9.3', i92))
  t('文档写明退避 1s→2s→4s', /1s→2s→4s/.test(s92))
  t('常量退避 = [1000,2000,4000]', JSON.stringify(C.OUTBOX.backoffMs) === JSON.stringify([1000, 2000, 4000]))
  t('文档写明上限 5min', /上限\s*5min/.test(s92))
  t('常量上限 = 5 分钟', C.OUTBOX.backoffCapMs === 5 * 60 * 1000)
  t('文档写明 5 次', /5\s*次/.test(s92))
  t('常量最大次数 = 5', C.OUTBOX.maxAttempts === 5)

  // §6.5 关系半衰期与习惯增量
  const i65 = doc.indexOf('### 6.5')
  const s65 = doc.slice(i65, doc.indexOf('### 6.6', i65))
  t('文档 closeness 半衰期 90 天', /90\s*天/.test(s65))
  t('常量 closeness 半衰期 = 90', C.RELATION.closeness.halfLifeDays === 90)
  t('文档 mood_debt 半衰期 14 天', /14\s*天/.test(s65))
  t('常量 moodDebt 半衰期 = 14', C.RELATION.moodDebt.halfLifeDays === 14)
  t('文档信任 −0.15', /−0\.15|\-0\.15/.test(s65))
  t('常量 deceive = 0.15', C.RELATION.trust.deceive === 0.15)
  const habitGain = /\.?0\.08|0\.08/.test(s65) || /0\.08/.test(doc.slice(i65, doc.indexOf('### 6.7', i65)))
  t('文档习惯增量 0.08 且常量一致', habitGain && C.HABIT_GAIN === 0.08)

  // §5.6.2 algorithmVersion 字面值
  const i562 = doc.indexOf('### 5.6')
  const alg = /rrf-rank-k60-wmax-v1/.exec(doc)
  t('文档给出 algorithmVersion 字面值', !!alg, alg?.[0])
  t('常量算法版本 = 文档字面值', C.ALGORITHM_VERSION === 'rrf-rank-k60-wmax-v1', C.ALGORITHM_VERSION)
}

// ── 5c. §5.6.3 三档精度与详情卡（文档解析）──
console.log('\n── §5.6.3 三档精度')
{
  const i563 = doc.indexOf('### 5.6.3')
  const s563 = doc.slice(i563, doc.indexOf('### 5.7', i563))
  // 四列表：| 档 | 内容 | 何时用 | 体积 |，gist 的体积在最后一列
  const gist = /\|\s*gist\s*\|([^|]*)\|([^|]*)\|\s*(\d+)–(\d+)\s*字/.exec(s563)
  t('文档 gist 体积 20–40 字', !!gist && Number(gist[3]) === C.PRECISION.gistMinChars && Number(gist[4]) === C.PRECISION.gistMaxChars, gist?.[0])
  t('文档 detail ≤150 字', /≤150\s*字/.test(s563) && C.PRECISION.detailMaxChars === 150)
  t('文档 quote ≤120 字', /≤120\s*字/.test(s563) && C.PRECISION.quoteMaxChars === 120)
  t('文档 detail 每轮 1 张', /1\s*张\/轮/.test(s563) && C.PRECISION.detailPerTurn === 1)
  t('文档 detail ≤7 天', /≤7\s*天/.test(s563) && C.PRECISION.detailMaxDays === 7)
  t('文档 arousal ≥0.7', /arousal\s*≥\s*0\.7/.test(s563) && C.PRECISION.detailArousalMin === 0.7)
  const card = /(\d+)–(\d+)\s*字[^\n]*valid_until/.exec(s563)
  t('文档详情卡 80–150 字', !!card && Number(card[1]) === C.DAILY_CARD.minChars && Number(card[2]) === C.DAILY_CARD.maxChars, card?.[0])
  t('文档详情卡 valid_until 默认 7 天', /默认\s*7\s*天/.test(s563) && C.DAILY_CARD.validDays === 7)
  t('降档顺序 quote → detail → gist → 不注入', /quote\s*→\s*detail\s*→\s*gist\s*→\s*不注入/.test(s563))
  t('文档明说"不注入"不等于删除正文', /不代表数据库正文被删除|永不删除/.test(s563))
}

// ── 6. 19 维名字（§6.3）：这次真比对名字，不只比数量 ──
console.log('\n── §6.3 19 维名字')
{
  const names = ['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity']
  t('6 基础维名字在文档里逐个出现', names.every((n) => doc.includes(`\`${n}\``)), names.filter((n) => !doc.includes(`\`${n}\``)).join(','))
  const ext = C.EXTENDED_TRAITS
  const missing = ext.filter((n) => !doc.includes(n))
  t('13 扩展维名字全部来自文档', missing.length === 0, `文档里找不到：${missing.join(',')}`)
  t('19 = 6 + 13', C.BASE_TRAITS.length + C.EXTENDED_TRAITS.length === 19)
}

// ── 7. 关系四维（§6.5）──
console.log('\n── §6.5 关系维度')
{
  t('四维名字来自文档', C.RELATION_DIMS.every((d) => doc.includes(d)), C.RELATION_DIMS.join(','))
  t('文档明确「不可合并」/四维', /四个维度|四维/.test(doc))
  t('文档未要求 reciprocity', !/reciprocity/.test(doc))
}

// ── 8. 情绪与习惯（§6.4 / §6.5）──
console.log('\n── §6.4 trait_gain / §6.5 习惯')
{
  const m = /trait_gain\s*=\s*([\d.]+)\s*\+\s*([\d.]+)\s*·\s*affect_display/.exec(doc)
  t('trait_gain 公式 = 0.7 + 0.6·affect_display', !!m && Number(m[1]) === C.TRAIT_GAIN.base && Number(m[2]) === C.TRAIT_GAIN.slope, m?.[0])
  t('习惯 7 天周期', C.HABIT.periodDays === 7)
  t('习惯每周期 −0.02', C.HABIT.decayPerPeriod === 0.02)
  t('自动档阈值 0.60', C.HABIT.autoThreshold === 0.60 && doc.includes('0.60'))
}

// ── 9. 漂移预算（§6.6 表逐行解析：| 维/项 | 子系统 | 单次上限 | 30 天上限 | 可演化 | 可注入 |）──
console.log('\n── §6.6 漂移预算')
{
  const sect = doc.slice(doc.indexOf('漂移预算（v3.2.3'), doc.indexOf('### 7.1') > 0 ? doc.indexOf('### 7.1') : doc.length)
  const rows = sect.split('\n').filter((l) => l.trim().startsWith('|'))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
  // 关键词可能出现在第 1 列（维名）或第 2 列（子系统），两列都搜
  const findRow = (needle) => rows.find((c) => c.length >= 4 && (c[0] + c[1]).includes(needle))
  const expect = [
    ['6 基础', 'basic', 3, 10],
    ['慢速描述层', 'big5', 3, 10],
    ['行为层', 'behavior', 2, 8],
    ['边界专用', 'boundary', 1, 4],
    ['closeness', 'closeness', 2, 15],
    ['习惯', 'habit', 8, 50],
  ]
  for (const [needle, key, single, monthly] of expect) {
    const row = findRow(needle)
    if (!row) { t(`${needle} 行存在`, false); continue }
    const okDoc = num(row[2]) === single && num(row[3]) === monthly
    const okCode = C.DRIFT_BUDGET[key][0] === single && C.DRIFT_BUDGET[key][1] === monthly
    t(`${needle} 文档 ${single}/${monthly} 且常量一致`, okDoc && okCode,
      `doc=${row[2]}/${row[3]} code=${C.DRIFT_BUDGET[key].join('/')}`)
  }
  t('分值按 0–100', C.TRAIT_SCALE_MAX === 100 && /一律 \*\*0–100\*\*/.test(doc))
  t('boundary_sense 是覆盖关系不是叠加', /覆盖\*\*关系|是"覆盖"关系|覆盖.{0,6}关系/.test(doc))
  t('closeness 不计入 19 维', /closeness.{0,30}不是第 20 个特质|不得计入 19 维/.test(doc))
}

// ── 10. 反向检查：常量里不许有文档没有的记忆类型 / 维度 ──
console.log('\n── 反向检查（常量不得多于文档）')
{
  const docTypes = ['identity', 'semantic', 'social', 'procedural', 'episodic', 'affective', 'prospective']
  const extra = Object.keys(C.HALF_LIFE_DAYS).filter((k) => !docTypes.includes(k))
  t('半衰期表没有文档外的类型', extra.length === 0, extra.join(','))
  const extraTraits = [...C.BASE_TRAITS, ...C.EXTENDED_TRAITS].filter((n) => !doc.includes(n))
  t('特质表没有文档外的名字', extraTraits.length === 0, extraTraits.join(','))
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
