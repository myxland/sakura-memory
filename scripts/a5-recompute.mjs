#!/usr/bin/env node
/**
 * A-5 双侧重算（G1 先算后写：结果由本脚本产出，草案只许引用本输出）
 *
 * 对象：K2-03、K2-05 的 A 侧与 B 侧
 * 规则：W1–W8 生成候选 C(w)；只保留 start<end；ic = |C| ≥ 1；
 *       normalized_X = true ⟺ N1(|C|=1) ∧ N2 ∧ N3 ∧ N4
 * 输出：逐侧 |C|、ic、normalized、不满足的判据项；再给比较级 A∧B
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/cross-rule/K1-K7.json'), 'utf8'))
const cases = fx.cases ?? fx

// 钟点单元取值域：数字字面 → 24h 读法 + 12h AM/PM 二义读法（W7）
const HOURS = {
  零点: { values: [0], needsDaypart: false, why: '零点=00:00 无歧义（H-3 既有裁决）' },
  一点: { values: [1, 13], needsDaypart: true, why: '1/13 二义，须由 daypart 消歧' },
  三点: { values: [3, 15], needsDaypart: true, why: '3/15 二义' },
  四点: { values: [4, 16], needsDaypart: true, why: '4/16 二义' },
  九点: { values: [9, 21], needsDaypart: true, why: '9/21 二义' },
  六点: { values: [6, 18], needsDaypart: true, why: '6/18 二义' },
  十点: { values: [10, 22], needsDaypart: true, why: '10/22 二义' },
  十一点: { values: [11, 23], needsDaypart: true, why: '11/23 二义' },
}
const DAYPART_RE = /(凌晨|上午|下午|晚上|早上|中午)/
/** 覆盖声明（Q-60 更新）：本脚本实现 W7（钟点单元）+ 整窗回退。
 *  对 5 个必需 ID，被计入的一侧均为**纯 W7 双钟点**：
 *    K7-01 B「三点到四点」、K2-01 B「十点到十一点」、K4-01 B「十点到十一点」、
 *    K2-03 A「零点到一点」、K2-05 B「零点到一点」。
 *  另一侧为 W1/W2/W5/W6/W8（本周/昨天/上周/年月/下周一…）→ **未实现**，
 *  其 count 输出为 null（不是 0），不得据此推断候选数。
 *  任何人若把本脚本用于上述未实现侧，属超出声明覆盖范围。 */
const SCRIPT_RULE_COVERAGE = ['W7', 'whole-window-fallback']

function analyze(text) {
  const t = String(text ?? '')
  // Q-59 修复：最长匹配优先 + 占用区间，避免「十一点」被同时识别为「一点」
  const keys = Object.keys(HOURS).sort((a, b) => b.length - a.length)
  const taken = []
  const units = []
  for (const k of keys) {
    let idx = t.indexOf(k)
    while (idx !== -1) {
      const end = idx + k.length
      const overlap = taken.some(([s, e]) => idx < e && s < end)
      if (!overlap) { units.push(k); taken.push([idx, end]) }
      idx = t.indexOf(k, idx + 1)
    }
  }
  // 按原出现顺序排序
  units.sort((a, b) => t.indexOf(a) - t.indexOf(b))
  const hasWeek = /(本周|上周|下周)/.test(t)
  const daypart = (t.match(DAYPART_RE) ?? [])[1] ?? null
  const notes = []

  if (!units.length) {
    // 无钟点单元：只有日期/周单元 → 整窗，|C|=1（视为整周一/整日）
    return {
      text: t,
      units: [],
      daypart,
      candidates: ['<whole-window from W2/W1>'],
      count: hasWeek ? 1 : 0,
      ic: hasWeek,
      n1: hasWeek,
      n4: true,
      normalized: Boolean(hasWeek),
      notes: hasWeek ? ['W2 周表达 → 整周单候选'] : ['无 W 规则可产候选'],
    }
  }
  if (units.length === 1) {
    const u = HOURS[units[0]]
    const startVals = u.values
    const cands = startVals.map((s) => `${String(s).padStart(2, '0')}:00-${String(s + 1).padStart(2, '0')}:00`)
    const multi = cands.length > 1
    return {
      text: t, units, daypart, candidates: cands, count: cands.length,
      ic: true, n1: !multi, n4: !(u.needsDaypart && daypart),
      normalized: !multi && !(u.needsDaypart && daypart),
      notes: [u.why, multi ? '多候选 ⇒ N1 不满足' : '单候选', u.needsDaypart && daypart ? `daypart「${daypart}」→小时的选定规则未定义 ⇒ N4 不满足` : ''],
    }
  }
  // 两钟点单元：笛卡尔积，同日，剔除 end<=start
  const [a, b] = units.map((k) => HOURS[k])
  const pairs = []
  for (const s of a.values) for (const e of b.values) if (s < e) pairs.push(`${String(s).padStart(2, '0')}:00-${String(e).padStart(2, '0')}:00`)
  const needsDay = a.needsDaypart || b.needsDaypart
  const n4 = !(needsDay && daypart)
  return {
    text: t, units, daypart, candidates: pairs, count: pairs.length,
    ic: pairs.length >= 1, n1: pairs.length === 1, n4,
    normalized: pairs.length === 1 && n4,
    notes: [a.why, b.why, needsDay && daypart ? `daypart「${daypart}」→小时 的选定规则未定义 ⇒ N4 不满足` : '', `组合仅取同日且 start<end（不跨日，人类已排除跨日语义）`],
  }
}

const targets = ['K7-01', 'K2-01', 'K4-01', 'K2-03', 'K2-05']

// P2：把"规则覆盖"从注释变成**可执行声明**（`node scripts/a5-recompute.mjs --coverage` 输出 JSON）
if (process.argv.includes('--coverage')) {
  console.log(JSON.stringify({
    script: 'a5-recompute.mjs',
    rules_implemented: SCRIPT_RULE_COVERAGE,
    counted_side_per_case: Object.fromEntries(targets.map((id) => {
      const c = cases.find((x) => x.case_id === id) ?? {}
      const pick = (t) => {
        const r = analyze(t)
        return r.units.length > 0 ? { side: r.units.length === 2 ? 'W7-hour-pair' : 'other', units: r.units } : null
      }
      const a = pick(c.inputs?.claimScope?.window?.raw_text)
      const b = pick(c.inputs?.time?.memoryWindow?.raw_text)
      return [id, a ?? b ?? null]
    })),
    unimplemented_families: ['W1', 'W2', 'W5', 'W6', 'W8'],
  }, null, 2))
  process.exit(0)
}

const out = []
for (const id of targets) {
  const c = cases.find((x) => x.case_id === id)
  const A = c.inputs?.claimScope?.window ?? {}
  const B = c.inputs?.time?.memoryWindow ?? {}
  const ra = analyze(A.raw_text)
  const rb = analyze(B.raw_text)
  // 未实现该表达式族（W1/W2/W5/W6/W8）的一侧：count **必须为 null**，不得记为 0
  // （0 会被下游误读为"算过且结果为 0"，属证据失真）
  if (ra.units.length === 0) { ra.count = null; ra.ic = null; ra.normalized = null; ra.notes = ['A 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null'] }
  if (rb.units.length === 0) { rb.count = null; rb.ic = null; rb.normalized = null; rb.notes = ['B 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null'] }
  const agg = ra.normalized === true && rb.normalized === true
  out.push({
    case: id,
    A: { raw: A.raw_text, current_normalized: A.relative_time_basis?.normalized ?? A.normalized ?? null, ...ra },
    B: { raw: B.raw_text, current_normalized: B.relative_time_basis?.normalized ?? B.normalized ?? null, ...rb },
    comparison: { aggregation: 'A ∧ B', value: agg },
    existing_assertion: c.expected?.must?.normalized ?? null,
  })
}

console.log(JSON.stringify(out, null, 2))
