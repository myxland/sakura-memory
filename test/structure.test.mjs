/**
 * 结构性保证测试（针对第二版审核指出的"结构错"，不是细节错）
 *
 * 每条都对应一条真实故障：
 *   · 双份"唯一真源"（constants vs params 各改各的）
 *   · Infinity 经 JSON 往返变 null → identity 会最快衰减
 *   · assertShape 对嵌套对象失效
 *   · §5.3.2 要求未登记类型回退 semantic 并告警，原来直接 throw
 *   · 强化"三段时间语义"只有公式没有函数
 *   · §6.5 阶段跃迁 10 个阈值无落点
 *   · §9.2 11 个事件名零命中
 */
import { loadPinnedDoc, section } from './_doc.mjs'
import * as V from '../core/values.js'
import * as C from '../core/constants.js'
import * as P from '../core/params.js'

const { text: doc } = loadPinnedDoc()
let pass = 0, fail = 0
const t = (n, c, e = '') => { if (c) { pass++; console.log('  ✓', n) } else { fail++; console.log('  ✗', n, e) } }

// ── 1. 单一真源 ──
console.log('── 单一真源（values → constants / params）')
{
  const diffs = P.assertSingleSource()
  t('constants 与 params 的全部重值一致（构造保证）', diffs.length === 0, diffs.join(' | '))
  t('constants 的 BUDGET 来自 values（未另写字面量）', C.BUDGET.constitution === V.BUDGET.constitution)
  t('params 的 budget.total = 七项之和', (() => {
    const b = P.getParam('dlcm.budget')
    return b.total === b.constitution + b.anchor + b.stateCard + b.memory + b.task + b.overview + b.prefs
  })())
  t('半衰期只有 values 一处定义（constants 与之同值）', JSON.stringify(C.HALF_LIFE_DAYS) === JSON.stringify(V.HALF_LIFE_DAYS))
}

// ── 2. Infinity 往返 ──
console.log('\n── Infinity 可落库往返')
{
  const dump = P.dumpForStorage()
  t('落库串里没有裸 Infinity（JSON 不合法）', !/:\s*Infinity/.test(dump))
  t('落库串里 identity 是哨兵', JSON.parse(dump).values['memory.half_life'].identity === '__Infinity__')
  P.resetParams()
  P.loadFromStorage(dump)
  t('往返后 identity 仍是 Infinity', P.getParam('memory.half_life').identity === Infinity)
  t('往返后 identity 仍走不衰减分支', C.isNonDecaying('identity') === true)
  t('往返后 episodic 仍是 31', P.getParam('memory.half_life').episodic === 31)
  P.resetParams()
}

// ── 3. 嵌套形状校验 ──
console.log('\n── 嵌套形状校验')
{
  const emo = P.getParam('emotion')
  const cases = [
    ['缺嵌套字段', { ...emo, baseline: { valence: 0.1 } }],
    ['嵌套类型漂移', { ...emo, baseline: { ...emo.baseline, stress: 'high' } }],
    ['顶层 null', { ...emo, beta: null }],
    ['NaN', { ...emo, beta: NaN }],
    ['多余嵌套字段', { ...emo, baseline: { ...emo.baseline, extra: 1 } }],
  ]
  for (const [label, bad] of cases) {
    let threw = false
    try { P.setParam('emotion', bad) } catch { threw = true }
    t(`拒绝${label}`, threw)
  }
  t('合法写入仍允许', (() => { try { P.setParam('emotion', { ...emo, beta: 1.2 }); return P.getParam('emotion').beta === 1.2 } catch { return false } })())
  P.resetParams()
}

// ── 4. §5.3.2 未登记类型回退 ──
console.log('\n── §5.3.2 未登记类型回退 semantic')
{
  const s532 = section(doc, '#### 5.3.2', '### 5.4')
  t('文档要求"取 semantic 默认并在诊断里告警"', /取\s*`?semantic`?\s*默认并在诊断里告警/.test(s532))
  const r = C.resolveHalfLife('not_a_type')
  t('回退标记为 true', r.fallback === true)
  t('回退后 H = semantic 的 277', r.H === V.HALF_LIFE_DAYS.semantic)
  t('带回告警文案', typeof r.warning === 'string' && r.warning.length > 0)
  t('不因未知类型崩溃', (() => { try { C.halfLifeToTau('not_a_type'); return true } catch { return false } })())
}

// ── 5. 强化三段时间语义 ──
console.log('\n── §5.3 强化四步')
{
  const now = Date.now()
  const tenDaysAgo = new Date(now - 10 * 86400000).toISOString()
  const mem = { type: 'episodic', rStrength: 0.3, sStrength: 1, createdAt: tenDaysAgo }
  const out = C.reinforceMemory(mem, now)

  // 第 1 步：先算当前 R(t)（从 createdAt 起算 10 天）
  const expectCurrent = C.decayFactor({ type: 'episodic', r0: 0.3, sStrength: 1, days: 10 })
  t('第 1 步：先按锚点算出当前 R(t)', Math.abs(out.decayedFrom - expectCurrent) < 1e-9, `${out.decayedFrom} vs ${expectCurrent}`)

  // 第 2 步：ΔR 公式逐项复算
  const spacing = Math.min(1, Math.log1p(10) / C.SPACING_SCALE)
  const expectDelta = C.REINFORCE_GAIN * (1 - expectCurrent) * (1 + spacing) / Math.sqrt(1 + 1) * C.REVIEW_DISCOUNT
  t('第 2 步：ΔR 与文档公式一致', Math.abs(out.delta - expectDelta) < 1e-9, `${out.delta} vs ${expectDelta}`)
  t('spacing = min(1, ln(1+天)/3)', Math.abs(out.spacing - spacing) < 1e-9)

  // 第 3 步：强化后作为新 R_0，并写 lastReinforcedAt
  t('第 3 步：新 R = 旧 R(t) + ΔR', Math.abs(out.rStrength - (expectCurrent + expectDelta)) < 1e-9)
  t('第 3 步：写入 lastReinforcedAt', out.lastReinforcedAt === new Date(now).toISOString())
  t('第 3 步：S 增加', out.sStrength > mem.sStrength)

  // 第 4 步：之后从新 lastReinforcedAt 起算（同刻再算不衰减）
  const after = C.decayFactor({ type: 'episodic', r0: out.rStrength, sStrength: out.sStrength, days: 0 })
  t('第 4 步：新锚点即刻起算无衰减', Math.abs(after - out.rStrength) < 1e-9)
}

// ── 6. §6.5 阶段跃迁（10 个阈值从文档表解析）──
console.log('\n── §6.5 阶段跃迁')
{
  const s65 = section(doc, '### 6.5', '### 6.6')
  // 只认**首列**是跃迁的行（否则 "H→τ 换算" 那行会被误算进来）
  const rows = s65.split('\n')
    .filter((l) => l.trim().startsWith('|'))
    .map((l) => l.split('|').slice(1, -1).map((x) => x.trim()))
    .filter((cells) => /→/.test(cells[0] || ''))
  t('文档解析到 4 条跃迁', rows.length === 4, String(rows.length))
  t('STAGES 也是 4 条', C.STAGES.length === 4, String(C.STAGES.length))
  const need = (label, dim) => {
    const row = rows.find((r) => r[0].includes(label))
    if (!row) return null
    const m = new RegExp(`${dim}\\s*≥\\s*([\\d.]+)`).exec(row[1])
    return m ? Number(m[1]) : null
  }
  t('陌生→认识 familiarity ≥0.10', need('陌生 → 认识', 'familiarity') === C.STAGES[0].need.familiarity)
  t('认识→熟悉 familiarity ≥0.30 且 trust ≥0.40',
    need('认识 → 熟悉', 'familiarity') === C.STAGES[1].need.familiarity &&
    need('认识 → 熟悉', 'trust') === C.STAGES[1].need.trust)
  t('熟悉→亲近 closeness ≥0.60 且 trust ≥0.60',
    need('熟悉 → 亲近', 'closeness') === C.STAGES[2].need.closeness &&
    need('熟悉 → 亲近', 'trust') === C.STAGES[2].need.trust)
  t('亲近→依赖 closeness ≥0.85 且 trust ≥0.80',
    need('亲近 → 依赖', 'closeness') === C.STAGES[3].need.closeness &&
    need('亲近 → 依赖', 'trust') === C.STAGES[3].need.trust)
  t('每条跃迁都带证据要求', C.STAGES.every((s) => s.evidence && Object.keys(s.evidence).length > 0))
  t('文档要求"不得由聊天次数刷出来"', /不得由聊天次数刷出来/.test(s65))
  t('除第一条外都有回退条件', C.STAGES.slice(1).every((s) => s.fallback && Object.keys(s.fallback).length > 0))
}

// ── 7. §9.2 事件类型 11 种 ──
console.log('\n── §9.2 事件类型')
{
  const s92 = section(doc, '### 9.2', '### 9.3')
  // 双向：既要求代码里的 11 个都在文档，也要求文档里没有第 12 个
  const docEvents = [...new Set([...s92.matchAll(/`([a-z]+\.[a-z_]+)`/g)].map((m) => m[1]))]
  t('文档可解析出事件名', docEvents.length >= 11, docEvents.join(','))
  t('事件集合与文档完全相等（双向）',
    JSON.stringify([...docEvents].sort()) === JSON.stringify([...V.EVENT_TYPES].sort()),
    `doc=${docEvents.join(',')} code=${V.EVENT_TYPES.join(',')}`)
  t('EVENT_TYPES 恰好 11 个', V.EVENT_TYPES.length === 11, String(V.EVENT_TYPES.length))
}

// ── 8. §4.4 actor / access_source ──
console.log('\n── §4.4 访问元数据')
{
  const s44 = section(doc, '### 4.4', '### 4.5')
  // 从文档的两张表里抽出「取值列」，与常量做**双向**集合比较（多一个、少一个都红）
  const tableVals = (headerWord) => {
    const lines = s44.split('\n')
    const start = lines.findIndex((l) => l.includes(headerWord) && l.trim().startsWith('|'))
    if (start < 0) return []
    const out = []
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i].trim()
      if (!l.startsWith('|')) break
      const first = l.split('|')[1] || ''
      const v = first.replace(/[`*\s]/g, '')
      if (!v || v === '---' || /^[\-:]+$/.test(v)) continue
      out.push(v)
    }
    return out
  }
  const docActors = tableVals('`actor`')
  const docSources = tableVals('access_source')
  t('文档 actor 表可解析', docActors.length >= 4, docActors.join(','))
  t('actor 集合与文档完全相等（双向）',
    JSON.stringify([...docActors].sort()) === JSON.stringify([...V.ACTORS].sort()),
    `doc=${docActors.join(',')} code=${V.ACTORS.join(',')}`)
  t('access_source 集合与文档完全相等（双向）',
    JSON.stringify([...docSources].sort()) === JSON.stringify([...V.ACCESS_SOURCES].sort()),
    `doc=${docSources.join(',')} code=${V.ACCESS_SOURCES.join(',')}`)
  t('只有三个 source 更新 last_user_accessed_at', V.USER_ACCESS_SOURCES.length === 3)
  t('文档明说 admin_view 不更新', /admin_view[^。]*不更新/.test(s44))
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
