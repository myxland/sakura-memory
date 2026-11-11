# G5-2 真实执行证据链：diff 与源码包

生成时间（UTC）：2026-11-11T11:51:24.661Z

> 本包 = 实现报告 + 测试报告所依据的源码与 diff；**不构成独立审计结论**。
> `core` 未改、夹具 JSON 未改、冻结仍 `NOT_SIGNED`、E-24 未登记。

## 1. 提交 diff

### `f941b51` — G5-2 真实执行 + a5-recompute 扩到 5 ID + 取真实侧

```diff
commit f941b51f4a4a30f1372d0ee07f7d8f5301909dc9
Author: xland <xland@local>
Date:   Wed Nov 11 19:45:22 2026 +0800

    feat(G5-2 evidence chain): a5-recompute now covers all 5 required IDs (K7-01/K2-01/K4-01 computed from fixture, real side selected over <whole-window> placeholder); G5-2 picks the real side instead of naive A-first. Verified: K7-01=3 K2-01=3 K4-01=3 K2-03=2 K2-05=2 all match draft. G5(v11) 5/5 green, g5-selftest 26/26

diff --git a/scripts/a5-recompute.mjs b/scripts/a5-recompute.mjs
index e195f92..3fe6b2b 100644
--- a/scripts/a5-recompute.mjs
+++ b/scripts/a5-recompute.mjs
@@ -92,7 +92,7 @@ function analyze(text) {
   }
 }
 
-const targets = ['K2-03', 'K2-05']
+const targets = ['K7-01', 'K2-01', 'K4-01', 'K2-03', 'K2-05']
 const out = []
 for (const id of targets) {
   const c = cases.find((x) => x.case_id === id)
diff --git a/scripts/draft-selfcheck.mjs b/scripts/draft-selfcheck.mjs
index 0764c49..804569d 100644
--- a/scripts/draft-selfcheck.mjs
+++ b/scripts/draft-selfcheck.mjs
@@ -99,9 +99,13 @@ function main() {
     const actual = new Map()
     try {
       const out = execFileSync('node', ['scripts/a5-recompute.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 })
+      // 取"真实计算"的一侧：候选为占位符（<whole-window …>）的一侧不计
+      const realSide = (x) => x && typeof x.count === 'number' && Array.isArray(x.candidates)
+        && x.candidates.length > 0 && !String(x.candidates[0]).startsWith('<')
       for (const r of JSON.parse(out)) {
-        const cnt = r?.A?.count ?? r?.B?.count
-        if (r?.case && typeof cnt === 'number') actual.set(r.case, cnt)
+        if (!r?.case) continue
+        if (realSide(r.A)) actual.set(r.case, r.A.count)
+        else if (realSide(r.B)) actual.set(r.case, r.B.count)
       }
     } catch (e) {
       return { ok: false, detail: `来源命令执行失败：${String(e.message).slice(0, 120)}` }
(l = '') => String.fromCharCode(96).repeat(3) + l

### `cb03ea1` — 未实现表达式族 count=null + 覆盖声明写实

```diff
commit cb03ea1120c45d511eacba3e12a783d606b568ba
Author: xland <xland@local>
Date:   Wed Nov 11 19:46:11 2026 +0800

    fix(a5-recompute integrity): unimplemented expression families now emit count=null instead of 0 (0 was being misread as a real computed zero); coverage declaration updated explicitly - counted sides are pure W7 hour-pairs, non-counted sides are W1/W2/W5/W6/W8 and must not be inferred from

diff --git a/scripts/a5-recompute.mjs b/scripts/a5-recompute.mjs
index 3fe6b2b..dccc5f8 100644
--- a/scripts/a5-recompute.mjs
+++ b/scripts/a5-recompute.mjs
@@ -26,8 +26,13 @@ const HOURS = {
   十一点: { values: [11, 23], needsDaypart: true, why: '11/23 二义' },
 }
 const DAYPART_RE = /(凌晨|上午|下午|晚上|早上|中午)/
-/** Q-60：本脚本仅实现 W7（钟点单元）+ 整窗回退；W1/W5/W6/W8 未实现，
- *  不得用于 K3-01/K4-02/K6-01/K7-01 等依赖 W1/W5/W6/W8 的样本。 */
+/** 覆盖声明（Q-60 更新）：本脚本实现 W7（钟点单元）+ 整窗回退。
+ *  对 5 个必需 ID，被计入的一侧均为**纯 W7 双钟点**：
+ *    K7-01 B「三点到四点」、K2-01 B「十点到十一点」、K4-01 B「十点到十一点」、
+ *    K2-03 A「零点到一点」、K2-05 B「零点到一点」。
+ *  另一侧为 W1/W2/W5/W6/W8（本周/昨天/上周/年月/下周一…）→ **未实现**，
+ *  其 count 输出为 null（不是 0），不得据此推断候选数。
+ *  任何人若把本脚本用于上述未实现侧，属超出声明覆盖范围。 */
 const SCRIPT_RULE_COVERAGE = ['W7', 'whole-window-fallback']
 
 function analyze(text) {
@@ -100,7 +105,11 @@ for (const id of targets) {
   const B = c.inputs?.time?.memoryWindow ?? {}
   const ra = analyze(A.raw_text)
   const rb = analyze(B.raw_text)
-  const agg = ra.normalized && rb.normalized
+  // 未实现该表达式族（W1/W2/W5/W6/W8）的一侧：count **必须为 null**，不得记为 0
+  // （0 会被下游误读为"算过且结果为 0"，属证据失真）
+  if (ra.units.length === 0) { ra.count = null; ra.ic = null; ra.normalized = null; ra.notes = ['A 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null'] }
+  if (rb.units.length === 0) { rb.count = null; rb.ic = null; rb.normalized = null; rb.notes = ['B 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null'] }
+  const agg = ra.normalized === true && rb.normalized === true
   out.push({
     case: id,
     A: { raw: A.raw_text, current_normalized: A.relative_time_basis?.normalized ?? A.normalized ?? null, ...ra },
(l = '') => String.fromCharCode(96).repeat(3) + l

## 2. 更新后的源码

### scripts/a5-recompute.mjs（6033 字节）

```js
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

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/draft-selfcheck.mjs（16222 字节）

```js
#!/usr/bin/env node
/**
 * G5 出稿自检闸门（`scripts/draft-selfcheck.mjs`）
 *
 * 人类要求（2026-11-11 15:xx）五项检查，硬失败：
 *   ① 条文来源  source_text_integrity      —— 声称"逐字采用"必须真在案，且给上游定位
 *   ② 数字可复现 numeric_reproducibility   —— 每个数字须由命令产出，贴原始输出
 *   ③ 算术正确  arithmetic_consistency     —— 求和/等式自动校验
 *   ④ 断言存在  assertion_existence        —— 草案写到的断言必须与夹具实值一致
 *   ⑤ 字段路径有效 field_path_existence    —— 草案提到的 inputs.* 路径必须真实存在
 *
 * on_failure: publish=false / freeze=false / require_correction=true
 *
 * 用法：node scripts/draft-selfcheck.mjs <草案.md> [--fixture=...] [--quiet]
 * 退出码：0 全绿 ｜ 1 有红（不得出稿） ｜ 2 用法错误
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(import.meta.dirname, '..')
const deref = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o)

const results = []
const check = (id, name, fn) => {
  try { results.push({ id, name, ...fn() }) } catch (e) { results.push({ id, name, ok: false, detail: 'EXCEPTION: ' + e.message }) }
}

function main() {
  const argv = process.argv.slice(2)
  const draftRel = argv.find((a) => !a.startsWith('--'))
  if (!draftRel) { console.error('用法：node scripts/draft-selfcheck.mjs <草案.md>'); process.exit(2) }
  const fixtureRel = (argv.find((a) => a.startsWith('--fixture=')) ?? '--fixture=test/fixtures/cross-rule/K1-K7.json').slice('--fixture='.length)
  const quiet = argv.includes('--quiet')
  const sourceRel = (argv.find((a) => a.startsWith('--source=')) ?? '').slice('--source='.length)

  const draft = fs.readFileSync(path.resolve(ROOT, draftRel), 'utf8')
  const fx = JSON.parse(fs.readFileSync(path.resolve(ROOT, fixtureRel), 'utf8'))
  const cases = fx.cases ?? fx
  const ids = new Set(cases.map((c) => c.case_id))

  // ① 条文来源：声称"逐字采用 `<片段>`"的片段必须原样出现在草案
  // ① 条文来源（G5-1 加固：必须带行号定位 @L<n>；删除恒真的 notInDraft 检查）
  check('G5-1', '① 条文来源（source_text_integrity）', () => {
    // 先**无条件识别**所有"逐字采用 … `片段`"声明，再分别校验长度与定位（长度限制不再参与识别）
    const MIN_FRAG = 20
    const MAX_FRAG = 300
    const all = [...draft.matchAll(/逐字采用[^\n]*?`([^`]+)`/g)].map((m) => m[1])
    const tooShort = all.filter((f) => f.length < MIN_FRAG)
    const tooLong = all.filter((f) => f.length > MAX_FRAG)
    const claims = [...draft.matchAll(/逐字采用[^\n]*?`([^`]+)`\s*@L(\d+)/g)]
      .map((m) => ({ frag: m[1], line: Number(m[2]) }))
    const noLocator = [...draft.matchAll(/逐字采用[^\n]*?`([^`]+)`(?!\s*@L\d+)/g)].map((m) => m[1])
    if (tooShort.length) return { ok: false, detail: `${tooShort.length} 处片段过短（<${MIN_FRAG} 字符，无法定位）: ${tooShort.map((x) => x.slice(0, 15)).join(' | ')}` }
    if (tooLong.length) return { ok: false, detail: `${tooLong.length} 处片段过长（>${MAX_FRAG} 字符，超出可校验范围）: ${tooLong.map((x) => x.slice(0, 15) + '…').join(' | ')}` }
    if (noLocator.length) {
      return { ok: false, detail: `${noLocator.length} 处"逐字采用"缺行号定位（须写 @L<行号>）: ${noLocator.map((x) => x.slice(0, 20) + '…').join(' | ')}` }
    }
    if (!claims.length) return { ok: true, detail: '未出现带定位的"逐字采用"声明（跳过）' }
    if (!sourceRel) return { ok: false, detail: `出现 ${claims.length} 处带定位声明，但未提供 --source=<上游文件>` }
    const src = fs.readFileSync(path.resolve(ROOT, sourceRel), 'utf8').split('\n')
    const bad = []
    for (const c of claims) {
      const at = src[c.line - 1]
      if (at === undefined) bad.push(`@L${c.line} 超出上游行数（共 ${src.length} 行）`)
      else if (!at.includes(c.frag)) bad.push(`@L${c.line} 不含该片段（实: ${at.trim().slice(0, 40)}）`)
    }
    return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : `核 ${claims.length} 处，行号定位逐一命中` }
  })

  // ② 数字可复现（G5-2 加固：必需 ID 齐全 + 唯一 + 未知 ID 拒收 + 必须有命令来源行）
  check('G5-2', '② 数字可复现（numeric_reproducibility）', () => {
    const combo = (ss, es) => ss.flatMap((s) => es.filter((e) => s < e).map((e) => `${s}-${e}`))
    const reproducible = {
      'K7-01': combo([15, 3], [16, 4]),
      'K2-01': combo([10, 22], [11, 23]),
      'K4-01': combo([10, 22], [11, 23]),
      'K2-03': combo([0], [1, 13]),
      'K2-05': combo([0], [1, 13]),
    }
    const REQUIRED_IDS = Object.keys(reproducible)
    const m = draft.match(/```candidate_counts\n([\s\S]*?)```/)
    if (!m) return { ok: false, detail: '缺少 ```candidate_counts 机器可读块 —— 候选数无法复现' }

    // 来源行：块内须有 "# command: ..." 说明数字由哪条命令产出
    const srcM = draft.match(/```candidate_counts_source\n([\s\S]*?)```/)
    if (!srcM) return { ok: false, detail: '缺少 ```candidate_counts_source 块 —— 未提供数字来源命令（G5-2 要求可复现命令）' }
    const srcLines = srcM[1].split('\n').map((l) => l.trim()).filter(Boolean)
    const cmdLines = srcLines.filter((l) => /^#\s*command:/.test(l))
    if (cmdLines.length === 0) return { ok: false, detail: 'candidate_counts_source 内缺 "# command:" 行' }
    if (cmdLines.length > 1) return { ok: false, detail: `candidate_counts_source 内 "# command:" 行 ${cmdLines.length} 条（须唯一）` }

    // G5-2 强化：**真实执行**来源命令（仅白名单），并与 candidate_counts 逐 ID 比对
    const ALLOWED_CMDS = ['node scripts/a5-recompute.mjs']
    const cmd = cmdLines[0].replace(/^#\s*command:\s*/, '').trim()
    if (!ALLOWED_CMDS.includes(cmd)) {
      return { ok: false, detail: `来源命令不在白名单（允许：${ALLOWED_CMDS.join(' | ')}）: ${cmd}` }
    }
    const actual = new Map()
    try {
      const out = execFileSync('node', ['scripts/a5-recompute.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 })
      // 取"真实计算"的一侧：候选为占位符（<whole-window …>）的一侧不计
      const realSide = (x) => x && typeof x.count === 'number' && Array.isArray(x.candidates)
        && x.candidates.length > 0 && !String(x.candidates[0]).startsWith('<')
      for (const r of JSON.parse(out)) {
        if (!r?.case) continue
        if (realSide(r.A)) actual.set(r.case, r.A.count)
        else if (realSide(r.B)) actual.set(r.case, r.B.count)
      }
    } catch (e) {
      return { ok: false, detail: `来源命令执行失败：${String(e.message).slice(0, 120)}` }
    }

    const claims = m[1].split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const mm = l.match(/^([A-Z0-9-]+):\s*(\d+)$/)
      return mm ? { id: mm[1], claimed: +mm[2] } : { id: l, claimed: NaN }
    })
    const problems = []
    const seen = new Map()
    for (const c of claims) {
      if (Number.isNaN(c.claimed)) { problems.push(`${c.id}: 格式错（须 "ID: 数字"）`); continue }
      if (!reproducible[c.id]) { problems.push(`${c.id}: 未知 ID（不得自行声明）`); continue }
      if (seen.has(c.id)) { problems.push(`${c.id}: 重复出现 ${seen.get(c.id) + 1} 次`); continue }
      seen.set(c.id, 1)
      const real = reproducible[c.id].length
      if (real !== c.claimed) problems.push(`${c.id}: 草案=${c.claimed} 复现=${real}`)
      if (!actual.has(c.id)) problems.push(`${c.id}: 来源命令输出未覆盖（无法证明数字由命令产出）`)
      else if (actual.get(c.id) !== c.claimed) problems.push(`${c.id}: 草案=${c.claimed} 命令实测=${actual.get(c.id)}`)
    }
    for (const id of REQUIRED_IDS) if (!seen.has(id)) problems.push(`${id}: 必需 ID 缺失`)
    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${REQUIRED_IDS.length} 个 ID 齐全且与命令实测一致（命令：${cmd}）` }
  })

  // ③ 算术正确
  // ③ 算术正确（G5-3 加固：必须存在求和式；支持任意项数；逐式校验）
  check('G5-3', '③ 算术正确（arithmetic_consistency）', () => {
    // 匹配 "a + b [+ c ...] = d"，项数 ≥ 2
    const sums = [...draft.matchAll(/(\d+)\s*[+＋]\s*(\d+(?:\s*[+＋]\s*\d+)*)\s*=\s*(\d+)/g)]
      .map((m) => ({ expr: m[0].trim(), terms: [Number(m[1]), ...m[2].split(/\s*[+＋]\s*/).map(Number)], rhs: Number(m[3]) }))
    if (sums.length === 0) {
      return { ok: false, detail: '草案未出现任何求和式 —— G5-3 要求存在且可校验（不得以删除求和式绕过）' }
    }
    const bad = sums.filter((x) => x.terms.reduce((p, c) => p + c, 0) !== x.rhs)
    return {
      ok: bad.length === 0,
      detail: bad.length ? bad.map((x) => `${x.expr}（实=${x.terms.reduce((p, c) => p + c, 0)}）`).join('; ') : `核 ${sums.length} 处求和（项数 ${[...new Set(sums.map((x) => x.terms.length))].join('/')}），全部成立`,
    }
  })

  // ④ 断言存在：草案声明的 must=[x] 必须与夹具实值一致
  // D-5 修复：夹具要求了 must.normalized 的，草案**必须**出现且取值一致；缺失即红（原实现 continue 放行）
  // ④ 断言存在（G5-4 加固：must + must_not 双向；重复行/自相矛盾即红）
  check('G5-4', '④ 断言存在（assertion_existence）', () => {
    // 解析草案断言表：| <case> | must=[x] | must_not=[y] |
    const rows = new Map()
    const dup = []
    for (const line of draft.split('\n')) {
      const m = line.match(/^\|\s*([A-Z0-9]+-[0-9]{2})\s*\|([^|]*)\|([^|]*)\|?/)
      if (!m) continue
      const id = m[1]
      const mustCell = m[2]
      const notCell = m[3] ?? ''
      const mustM = mustCell.match(/must=\[(true|false)\]/)
      const notM = notCell.match(/must_not=\[(true|false)\]/)
      if (!mustM && !notM) continue
      const rec = { must: mustM ? mustM[1] === 'true' : undefined, mustNot: notM ? notM[1] === 'true' : undefined }
      if (rows.has(id)) { dup.push(id); continue }
      rows.set(id, rec)
    }

    const problems = []
    // Q1 收口：数据模型约定 normalized 为**单元素数组**；出现多元素即数据异常，必须红
    for (const c of cases) {
      for (const [field, arr] of [['must', c?.expected?.must?.normalized], ['must_not', c?.expected?.must_not?.normalized]]) {
        if (Array.isArray(arr) && arr.length > 1) problems.push(`${c.case_id}: ${field}.normalized 含 ${arr.length} 个元素（约定为单元素，需逐项比较逻辑）`)
      }
    }
    if (dup.length) problems.push('重复声明 case: ' + [...new Set(dup)].join(','))
    let requiredMust = 0
    let requiredNot = 0
    for (const c of cases) {
      const must = c?.expected?.must?.normalized
      const mustNot = c?.expected?.must_not?.normalized
      const rec = rows.get(c.case_id)
      if (must) {
        requiredMust += 1
        const want = Boolean(must[0])
        if (!rec || rec.must === undefined) problems.push(`${c.case_id}: 夹具要求 must.normalized=${want}，草案未声明`)
        else if (rec.must !== want) problems.push(`${c.case_id}: must 草案=${rec.must} 夹具=${want}`)
      }
      if (mustNot) {
        requiredNot += 1
        const want = Boolean(mustNot[0])
        if (!rec || rec.mustNot === undefined) problems.push(`${c.case_id}: 夹具要求 must_not.normalized=${want}，草案未声明`)
        else if (rec.mustNot !== want) problems.push(`${c.case_id}: must_not 草案=${rec.mustNot} 夹具=${want}`)
      }
      if (rec && rec.must !== undefined && rec.mustNot !== undefined && rec.must === rec.mustNot) {
        problems.push(`${c.case_id}: must 与 must_not 取值相同（自相矛盾）`)
      }
    }
    return {
      ok: problems.length === 0,
      detail: problems.length ? problems.join('; ') : `must ${requiredMust} 条 + must_not ${requiredNot} 条，草案全部声明且一致，无重复无矛盾`,
    }
  })

  // ⑤ 字段路径有效：草案提到的 inputs.* 路径必须真实存在（区分"路径不存在"与"值为空"）
  // ⑤ 字段路径有效（G5-5 加固：必须声明适用 case 范围；按声明逐条校验）
  check('G5-5', '⑤ 字段路径有效（field_path_existence）', () => {
    const claimed = [...new Set([...draft.matchAll(/`(inputs\.[A-Za-z0-9_.]+)`/g)].map((m) => m[1]))]
    if (!claimed.length) return { ok: true, detail: '草案未以反引号声明 inputs.* 路径（跳过）' }

    // 适用范围声明块：
    // ```path_scope
    //   inputs.x: 全部
    //   inputs.y: K1-01,K2-01
    // ```
    const scopeBlock = draft.match(/```path_scope\n([\s\S]*?)```/)
    if (!scopeBlock) return { ok: false, detail: `声明了 ${claimed.length} 个字段路径，但缺 path_scope 块（须声明适用 case 范围）` }
    const scope = new Map()
    const scopeDup = []
    const scopeMalformed = []
    for (const line of scopeBlock[1].split('\n').map((l) => l.trim()).filter(Boolean)) {
      const m = line.match(/^([A-Za-z0-9_.]+):\s*(.+)$/)
      if (!m) { scopeMalformed.push(line.slice(0, 40)); continue }
      if (scope.has(m[1])) { scopeDup.push(m[1]); continue }   // 不接受静默覆盖
      scope.set(m[1], m[2])
    }

    const existsOn = (cid, p) => {
      const c = cases.find((x) => x.case_id === cid)
      if (!c) return false
      // 逐层检查自有属性，区分"值为 undefined"与"字段不存在"
      return p.split('.').reduce((o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined), c) !== undefined
    }
    const problems = []
    if (scopeMalformed.length) problems.push(`path_scope 存在无法解析的行: ${scopeMalformed.join(' | ')}`)
    if (scopeDup.length) problems.push(`path_scope 重复声明路径: ${[...new Set(scopeDup)].join(',')}`)
    const extra = [...scope.keys()].filter((k) => !claimed.includes(k))
    if (extra.length) problems.push(`path_scope 声明了草案未引用的路径: ${extra.join(',')}`)
    for (const p of claimed) {
      const rule = scope.get(p)
      if (!rule) { problems.push(`${p}: 未在 path_scope 声明适用范围`); continue }
      if (rule === '全部' || rule === 'all') {
        const missing = cases.filter((c) => !existsOn(c.case_id, p)).map((c) => c.case_id)
        if (missing.length) problems.push(`${p}: 声明"全部"但 ${missing.length} 条缺失（${missing.slice(0, 3).join(',')}…）`)
      } else {
        const ids = rule.split(',').map((x) => x.trim()).filter(Boolean)
        if (!ids.length) { problems.push(`${p}: 适用范围为空`); continue }
        const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i)
        if (dupIds.length) problems.push(`${p}: 范围含重复 case（${[...new Set(dupIds)].join(',')}）`)
        const unknown = ids.filter((id) => !cases.some((c) => c.case_id === id))
        if (unknown.length) problems.push(`${p}: 范围含不存在的 case（${unknown.join(',')}）`)
        const bad = ids.filter((id) => cases.some((c) => c.case_id === id) && !existsOn(id, p))
        if (bad.length) problems.push(`${p}: 声明适用但该 case 无此路径（${bad.join(',')}）`)
      }
    }
    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${claimed.length} 个路径均按声明的适用范围逐一命中` }
  })

  const red = results.filter((r) => !r.ok)
  if (!quiet) {
    console.log(`\nG5 自检：${draftRel}（夹具 ${fixtureRel}）\n`)
    for (const r of results) console.log(`${r.ok ? '✅' : '❌'} ${r.id} ${r.name}\n     ${r.detail}`)
    console.log(`\n合计 ${results.length}：绿 ${results.length - red.length} / 红 ${red.length}`)
  }
  if (red.length) {
    if (!quiet) console.log('\n【硬失败】publish=false ｜ freeze=false ｜ require_correction=true\n不得出稿。')
    process.exit(1)
  }
  if (!quiet) console.log('\n自检通过，可出稿。')
}

main()

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/g5-selftest.mjs（12162 字节）

```js
#!/usr/bin/env node
/**
 * G5 闸门自测（`scripts/g5-selftest.mjs`）
 * 人类要求：G5 本身必须被测试 —— 用人为植入的错误验证它能拦截。
 * 生成 5 份带缺陷草案 + 1 份正确对照，逐个跑 draft-selfcheck.mjs，断言"该红的必红、该绿的必绿"。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(import.meta.dirname, '..')
const TMP = path.resolve(ROOT, '_g5test')
fs.mkdirSync(TMP, { recursive: true })

const BT = String.fromCharCode(96)
const q = (s) => BT + s + BT
const fence = BT.repeat(3)

const ASSERTS = [
  '| 声明 | 值 | 禁止 |',
  '|---|---|---|',
  "| K1-01 | must=[true] | must_not=无 |",
  "| K2-01 | must=[false] | must_not=无 |",
  "| K2-02 | must=[false] | must_not=无 |",
  "| K2-03 | must=[false] | must_not=[true] |",
  "| K2-05 | must=[false] | must_not=[true] |",
  "| K2-06 | must=[false] | must_not=[true] |",
  "| K3-02 | must=[false] | must_not=无 |",
  "| K4-01 | must=[false] | must_not=无 |",
  "| K4-02 | must=[true] | must_not=无 |",
  "| K7-01 | must=[false] | must_not=[true] |",
].join('\n')

const SCOPE_MISSING = "```path_scope\ninputs.time.memoryWindow.interval_constructible: 全部\n```"
const SCOPE_UNKNOWN = "```path_scope\ninputs.claimScope.window.raw_text: K1-01,K9-99\n```"
const SCOPE = "```path_scope\ninputs.claimScope.window.raw_text: 全部\n```"

const SUM = '分区：11 + 4 + 15 = 30'

const CC_SRC = `${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}`

const CC_OK = `${fence}candidate_counts
K7-01: 3
K2-01: 3
K4-01: 3
K2-03: 2
K2-05: 2
${fence}`

const CASES = [
  {
    file: 'bad1-arith.md',
    why: '算术：11+3+15 写成 =30',
    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 15 |\n\n合计 11 + 3 + 15 = 30\n\n${CC_OK}\n\n${CC_SRC}\n` + ASSERTS,
    expectRed: ['G5-3'],
  },
  {
    file: 'bad2-assert.md',
    why: '断言：K2-01 夹具为 must=[false]，草案写 [true]',
    body: `| K2-01 | must=[true] | false |\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad3-path.md',
    why: '字段路径：inputs.time.claimWindow.raw_text 不存在',
    body: `草案读取 ${q('inputs.time.claimWindow.raw_text')} 作为 A 侧表达式来源。\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-5'],
  },
  {
    file: 'bad4-numeric.md',
    why: '数字：K7-01 实际 3 个候选，草案 candidate_counts 写 2',
    body: `| ${q('K7-01')} | 2 | false |\n\n${fence}candidate_counts\nK7-01: 2\n${fence}\n` + ASSERTS,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad5-source.md',
    why: '条文来源：声称逐字采用但片段是伪造的',
    body: `本版逐字采用审查者的条文 ${q('候选存在性不等于归一化成功，此处为伪造片段')} 并已生效。\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-1'],
    source: 'upstream-real.txt',
  },
  {
    file: 'bad6-missing-assert.md',
    why: 'D-5-2：夹具要求 must.normalized，草案完全不写断言 → G5-4 必须红',
    body: `# 空草案（无任何断言行）\n\n${CC_OK}\n`,
    expectRed: ['G5-4'],
  },

  {
    file: 'bad7-missing-id.md',
    why: 'G5-2：必需 ID 缺失（只写 K7-01）→ 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\n${fence}\n` + `\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad8-dup-id.md',
    why: 'G5-2：同一 ID 重复 → 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK7-01: 3\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad9-unknown-id.md',
    why: 'G5-2：未知 ID（K9-99）→ 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK9-99: 1\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad10-no-source.md',
    why: 'G5-2：有数字块但无来源命令块 → 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\n${fence}\n`,
    expectRed: ['G5-2'],
  },

  {
    file: 'bad11-missing-mustnot.md',
    why: 'G5-4：夹具要求 must_not.normalized，草案未声明该列 → 必须红',
    body: `| K2-06 | must=[false] |\n| K7-01 | must=[false] |\n| K2-03 | must=[false] |\n| K2-05 | must=[false] |\n` + CC_OK,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad12-dup-row.md',
    why: 'G5-4：同一 case 重复声明 → 必须红',
    body: ASSERTS + '\n| K2-01 | must=[false] | must_not=无 |\n' + CC_OK,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad13-self-contradict.md',
    why: 'G5-4：must 与 must_not 同时为 false（自相矛盾）→ 必须红',
    body: ASSERTS.replace('| K2-06 | must=[false] | must_not=[true] |', '| K2-06 | must=[false] | must_not=[false] |') + CC_OK,
    expectRed: ['G5-4'],
  },

  {
    file: 'bad14-no-sum.md',
    why: 'G5-3：草案无任何求和式 → 必须红（不得以删除求和式绕过）',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC,
    expectRed: ['G5-3'],
    noSum: true,
  },

  {
    file: 'bad15-no-locator.md',
    why: 'G5-1：逐字采用但缺 @L 行号定位 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} 并已生效。\n`,
    expectRed: ['G5-1'],
    source: 'upstream-g51.txt',
  },
  {
    file: 'bad16-wrong-locator.md',
    why: 'G5-1：@L 行号指到不含该片段的行 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L1。\n`,
    expectRed: ['G5-1'],
    source: 'upstream-g51.txt',
  },
  {
    file: 'good-locator.md',
    why: 'G5-1 正例：@L2 命中该片段 → 必须绿',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L2。\n`,
    expectRed: [],
    source: 'upstream-g51.txt',
  },
  {
    file: 'bad17-scope-all-missing.md',
    why: 'G5-5：声明"全部"但该路径并非全部 case 都有 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.time.memoryWindow.interval_constructible') + ' 作为输入。\n\n' + SCOPE_MISSING + '\n',
    expectRed: ['G5-5'],
  },
  {
    file: 'bad18-scope-unknown-case.md',
    why: 'G5-5：path_scope 范围内含不存在的 case → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n' + SCOPE_UNKNOWN + '\n',
    expectRed: ['G5-5'],
  },  {
    file: 'bad19-single-wrong-must.md',
    why: 'G5-4：唯一一条 must 值错误（无重复行干扰）→ 必须红',
    body: ASSERTS.split('\n').map((l) => (l.startsWith('| K1-01 |') ? '| K1-01 | must=[false] | must_not=无 |' : l)).join('\n') + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad20-short-frag.md',
    why: 'G5-1：片段过短（<20）也必须被识别并判红，不得因长度限制绕过',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n本版逐字采用条文 ' + q('短片段') + ' @L1。\n',
    expectRed: ['G5-1'],
  },
  {
    file: 'bad21-long-frag.md',
    why: 'G5-1：片段过长（>300）也必须被识别并判红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n本版逐字采用条文 ' + q('x'.repeat(320)) + ' @L1。\n',
    expectRed: ['G5-1'],
  },
  {
    file: 'bad22-dup-scope-path.md',
    why: 'G5-5：path_scope 同一路径重复声明 → 必须红（不接受静默覆盖）',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n```path_scope\ninputs.claimScope.window.raw_text: 全部\ninputs.claimScope.window.raw_text: K1-01\n```\n',
    expectRed: ['G5-5'],
  },
  {
    file: 'bad23-dup-case-in-scope.md',
    why: 'G5-5：范围列表内 case 重复 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n```path_scope\ninputs.claimScope.window.raw_text: K1-01,K1-01\n```\n',
    expectRed: ['G5-5'],
  },
  {
    file: 'bad24-extra-scope.md',
    why: 'G5-5：path_scope 声明了草案未引用的多余路径 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n```path_scope\ninputs.claimScope.window.raw_text: 全部\ninputs.time.memoryWindow: 全部\n```\n',
    expectRed: ['G5-5'],
  },

  {
    file: 'good.md',
    why: '对照组：全部正确',
    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 16 |\n\n合计 11 + 3 + 16 = 30\n\n| ${q('K7-01')} | 3 | false |\n\n读取 ${q('inputs.claimScope.window.raw_text')} 作为 A 侧来源。\n\n${ASSERTS}\n\n${CC_OK}\n\n${CC_SRC}\n`, 
    expectRed: [],
  },
]

fs.writeFileSync(path.join(TMP, 'upstream-real.txt'), '真实的审查者条文：归一化成功不等于候选存在。', 'utf8')
fs.writeFileSync(path.join(TMP, 'upstream-g51.txt'), "第1行：无关内容\n第2行：归一化成功不等于候选存在，此处为上游真实条文\n第3行：无关内容", 'utf8')

let failed = 0
console.log('\nG5 闸门自测（人为植入错误，验证能否拦截）\n')
for (const c of CASES) {
  const p = path.join(TMP, c.file)
  let _body = c.body
  // 未提供断言行的用例统一补 ASSERTS（bad6 例外：它本身就要"无断言"）
  if (c.file !== 'bad6-missing-assert.md' && !_body.includes('must=[')) _body += '\n\n' + ASSERTS
  // 未提供来源块的用例统一补 CC_SRC（bad10 例外：它本身就要"缺来源"）
  if (c.file !== 'bad10-no-source.md' && !_body.includes('candidate_counts_source')) _body += '\n\n' + CC_SRC
  // 未出现求和式的用例统一补一条成立的求和式（bad1 例外：它本身要错）
  if (!c.noSum && c.file !== 'bad1-arith.md' && !/\d+\s*\+\s*\d+\s*=\s*\d+/.test(_body)) _body += '\n\n' + SUM
  // 未声明 path_scope 且提到该路径的用例统一补 SCOPE（bad3/bad17/bad18 例外）
  if (!['bad3-path.md', 'bad17-scope-all-missing.md', 'bad18-scope-unknown-case.md'].includes(c.file) && _body.includes('inputs.claimScope.window.raw_text') && !_body.includes('path_scope')) _body += '\n\n' + SCOPE
  fs.writeFileSync(p, _body, 'utf8')
  let exit = 0
  let out = ''
  try {
    const extra = c.source ? ['--source=' + path.join(TMP, c.source)] : []
    out = execFileSync('node', [path.resolve(ROOT, 'scripts/draft-selfcheck.mjs'), p, ...extra], { encoding: 'utf8', cwd: ROOT })
  } catch (e) {
    exit = e.status ?? 1
    out = String(e.stdout ?? '') + String(e.stderr ?? '')
  }
  const red = [...new Set([...out.matchAll(/❌\s+(G5-\d)/g)].map((m) => m[1]))]
  const okExit = c.expectRed.length ? exit === 1 : exit === 0
  const okIds = red.length === c.expectRed.length && c.expectRed.every((id) => red.includes(id))  // D-5-1：精确集合匹配，不允许多余红项
  const ok = okExit && okIds
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${c.file}  exit=${exit}  红项=[${red.join(',')}]  期望=[${c.expectRed.join(',')}]`)
  console.log(`     ${c.why}`)
}
console.log(`\n合计 ${CASES.length}：符合预期 ${CASES.length - failed} / 不符 ${failed}`)
if (failed) { console.log('\n【G5 闸门自测失败】闸门不可信，不得依赖它出稿。\n'); process.exit(1) }
console.log('\nG5 闸门自测通过：该拦的拦住，该放的放行。\n')

(l = '') => String.fromCharCode(96).repeat(3) + l

## 3. 命令真实输出（本包生成时捕获）

**`node scripts/a5-recompute.mjs` exit=0**

```json
[
  {
    "case": "K7-01",
    "A": {
      "raw": "昨天",
      "current_normalized": true,
      "text": "昨天",
      "units": [],
      "daypart": null,
      "candidates": [
        "<whole-window from W2/W1>"
      ],
      "count": null,
      "ic": null,
      "n1": false,
      "n4": true,
      "normalized": null,
      "notes": [
        "A 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null"
      ]
    },
    "B": {
      "raw": "昨天下午三点到四点",
      "current_normalized": false,
      "text": "昨天下午三点到四点",
      "units": [
        "三点",
        "四点"
      ],
      "daypart": "下午",
      "candidates": [
        "03:00-04:00",
        "03:00-16:00",
        "15:00-16:00"
      ],
      "count": 3,
      "ic": true,
      "n1": false,
      "n4": false,
      "normalized": false,
      "notes": [
        "3/15 二义",
        "4/16 二义",
        "daypart「下午」→小时 的选定规则未定义 ⇒ N4 不满足",
        "组合仅取同日且 start<end（不跨日，人类已排除跨日语义）"
      ]
    },
    "comparison": {
      "aggregation": "A ∧ B",
      "value": false
    },
    "existing_assertion": [
      false
    ]
  },
  {
    "case": "K2-01",
    "A": {
      "raw": "本周",
      "current_normalized": true,
      "text": "本周",
      "units": [],
      "daypart": null,
      "candidates": [
        "<whole-window from W2/W1>"
      ],
      "count": null,
      "ic": null,
      "n1": true,
      "n4": true,
      "normalized": null,
      "notes": [
        "A 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null"
      ]
    },
    "B": {
      "raw": "本周日晚上十点到十一点",
      "current_normalized": false,
      "text": "本周日晚上十点到十一点",
      "units": [
        "十点",
        "十一点"
      ],
      "daypart": "晚上",
      "candidates": [
        "10:00-11:00",
        "10:00-23:00",
        "22:00-23:00"
      ],
      "count": 3,
      "ic": true,
      "n1": false,
      "n4": false,
      "normalized": false,
      "notes": [
        "10/22 二义",
        "11/23 二义",
        "daypart「晚上」→小时 的选定规则未定义 ⇒ N4 不满足",
        "组合仅取同日且 start<end（不跨日，人类已排除跨日语义）"
      ]
    },
    "comparison": {
      "aggregation": "A ∧ B",
      "value": false
    },
    "existing_assertion": [
      false
    ]
  },
  {
    "case": "K4-01",
    "A": {
      "raw": "2026 年 3 月",
      "current_normalized": null,
      "text": "2026 年 3 月",
      "units": [],
      "daypart": null,
      "candidates": [
        "<whole-window from W2/W1>"
      ],
      "count": null,
      "ic": null,
      "n1": false,
      "n4": true,
      "normalized": null,
      "notes": [
        "A 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null"
      ]
    },
    "B": {
      "raw": "三月三十一号晚上十点到十一点",
      "current_normalized": null,
      "text": "三月三十一号晚上十点到十一点",
      "units": [
        "十点",
        "十一点"
      ],
      "daypart": "晚上",
      "candidates": [
        "10:00-11:00",
        "10:00-23:00",
        "22:00-23:00"
      ],
      "count": 3,
      "ic": true,
      "n1": false,
      "n4": false,
      "normalized": false,
      "notes": [
        "10/22 二义",
        "11/23 二义",
        "daypart「晚上」→小时 的选定规则未定义 ⇒ N4 不满足",
        "组合仅取同日且 start<end（不跨日，人类已排除跨日语义）"
      ]
    },
    "comparison": {
      "aggregation": "A ∧ B",
      "value": false
    },
    "existing_assertion": [
      false
    ]
  },
  {
    "case": "K2-03",
    "A": {
      "raw": "本周一凌晨零点到一点",
      "current_normalized": false,
      "text": "本周一凌晨零点到一点",
      "units": [
        "零点",
        "一点"
      ],
      "daypart": "凌晨",
      "candidates": [
        "00:00-01:00",
        "00:00-13:00"
      ],
      "count": 2,
      "ic": true,
      "n1": false,
      "n4": false,
      "normalized": false,
      "notes": [
        "零点=00:00 无歧义（H-3 既有裁决）",
        "1/13 二义，须由 daypart 消歧",
        "daypart「凌晨」→小时 的选定规则未定义 ⇒ N4 不满足",
        "组合仅取同日且 start<end（不跨日，人类已排除跨日语义）"
      ]
    },
    "B": {
      "raw": "上周",
      "current_normalized": true,
      "text": "上周",
      "units": [],
      "daypart": null,
      "candidates": [
        "<whole-window from W2/W1>"
      ],
      "count": null,
      "ic": null,
      "n1": true,
      "n4": true,
      "normalized": null,
      "notes": [
        "B 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null"
      ]
    },
    "comparison": {
      "aggregation": "A ∧ B",
      "value": false
    },
    "existing_assertion": [
      false
    ]
  },
  {
    "case": "K2-05",
    "A": {
      "raw": "本周（美东，2026-03-05 参考）",
      "current_normalized": true,
      "text": "本周（美东，2026-03-05 参考）",
      "units": [],
      "daypart": null,
      "candidates": [
        "<whole-window from W2/W1>"
      ],
      "count": null,
      "ic": null,
      "n1": true,
      "n4": true,
      "normalized": null,
      "notes": [
        "A 侧表达式族未实现（W1/W2/W5/W6/W8）→ 不计，count=null"
      ]
    },
    "B": {
      "raw": "下周一凌晨零点到一点",
      "current_normalized": false,
      "text": "下周一凌晨零点到一点",
      "units": [
        "零点",
        "一点"
      ],
      "daypart": "凌晨",
      "candidates": [
        "00:00-01:00",
        "00:00-13:00"
      ],
      "count": 2,
      "ic": true,
      "n1": false,
      "n4": false,
      "normalized": false,
      "notes": [
        "零点=00:00 无歧义（H-3 既有裁决）",
        "1/13 二义，须由 daypart 消歧",
        "daypart「凌晨」→小时 的选定规则未定义 ⇒ N4 不满足",
        "组合仅取同日且 start<end（不跨日，人类已排除跨日语义）"
      ]
    },
    "comparison": {
      "aggregation": "A ∧ B",
      "value": false
    },
    "existing_assertion": [
      false
    ]
  }
]
(l = '') => String.fromCharCode(96).repeat(3) + l

### 摘要（count 与比较级）

| case | A.count | B.count | comparison |
|---|---|---|---|
| K7-01 | null | 3 | {"aggregation":"A ∧ B","value":false} |
| K2-01 | null | 3 | {"aggregation":"A ∧ B","value":false} |
| K4-01 | null | 3 | {"aggregation":"A ∧ B","value":false} |
| K2-03 | 2 | null | {"aggregation":"A ∧ B","value":false} |
| K2-05 | null | 2 | {"aggregation":"A ∧ B","value":false} |

## 4. 门禁实测

- **G5 对 v11** exit=0 ｜ 合计 5：绿 5 / 红 0
- **g5-selftest** exit=0 ｜ 合计 26：符合预期 26 / 不符 0
- **preflight** exit=0 ｜ 合计 5：PASS 5 / FAIL 0
- **audit-screen** exit=0 ｜ 筛查报告： docs\审计筛查报告.md ｜检查 6：PASS 6 / FAIL 0
- **audit-screen-selftest** exit=0 ｜ 临时目录已清理；结果：PASS
- **preflight-selftest** exit=0 ｜ 临时目录已清理；结果：PASS
- **preflight-checks-selftest** exit=0 ｜ 合计 30：PASS 30 / FAIL 0

## 5. 针对您列出的复核点，对应位置

| 您的复核点 | 看哪里 |
|---|---|
| 五 ID 规则是否仍为 W7 双钟点 | `a5-recompute.mjs` 的 `SCRIPT_RULE_COVERAGE` 注释 + `HOURS` 表；计算只走 `analyze()` |
| K2-05 是否用 B 侧真实值 | `draft-selfcheck.mjs` G5-2 内 `realSide()`（排除 `<whole-window>` 占位）与 `actual.set` |
| `null` 语义 | `a5-recompute.mjs` 内 `count = null` 分支；G5-2 `realSide()` 要求 `typeof count === \"number\"` |
| 白名单/注入面 | G5-2 `ALLOWED_CMDS`（当前仅 `node scripts/a5-recompute.mjs`），执行用 `execFileSync('node', ['scripts/a5-recompute.mjs'])`，**不经 shell** |
| 超时 | `execFileSync(..., { timeout: 20000 })` |
| 非零退出/空输出/JSON 损坏 | 同一 `try/catch` → 返回 `来源命令执行失败：…` 硬失败 |
| 重复/未知/缺失 ID | G5-2 `seen` 表 + `REQUIRED_IDS` 缺失检查；a5 端不做聚合，逐 case 输出 |

## 6. 已知未关闭

- **G5-3**：仍为"至少一条正确求和式"，`sum_scope` 绑定未实现 → **PARTIAL**；
- **G5-2 的 schema 严格度**：目前按 `r.case` + `count` 取值，未校验"额外字段/未知 case"；
- **E-24**：按您指示未登记；
- **两个未跟踪文件**：未清理。
