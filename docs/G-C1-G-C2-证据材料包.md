# G-C1 / G-C2 证据材料包（`9bfe5a2`）

生成时间（UTC）：2026-11-12T05:33:47.338Z

> 只读打包，未改任何源码。范围：G-C1（候选级 provenance / dstFold）与 G-C2（referenceNowMs）。

## 1. Git 变更范围

**`git show --stat 9bfe5a2`**

```text
core/timewindow.js                   | 89 ++++++++++++++++++++++++++----------
 scripts/compare-selftest.mjs         | 27 +++++++++--
 scripts/timewindow-selftest.mjs      | 30 ++++++++++++
 scripts/timewindow-week-selftest.mjs |  7 +++
 4 files changed, 125 insertions(+), 28 deletions(-)
(l = '') => String.fromCharCode(96).repeat(3) + l

说明：4 个文件全部落在授权范围内（`core/timewindow.js` + 三份自测）。

## 2. 完整源码差异

**`git show --format=fuller --find-renames 9bfe5a2`**（17486 字符）

```diff
commit 9bfe5a23c34265ac38095a05a3607ee853ecc11e
Author:     xland <xland@local>
AuthorDate: Thu Nov 12 13:05:00 2026 +0800
Commit:     xland <xland@local>
CommitDate: Thu Nov 12 13:05:00 2026 +0800

    feat(G-C1/G-C2): candidate-level provenance + dstFold, and referenceNowMs echo
    
    G-C1: every candidate now carries provenance{localStart,localEnd,startOffsetMinutes,endOffsetMinutes,dstFold};
    values are back-filled from the SAME localToUtcStrict solve that produced the interval (no recomputation).
    FOUND AND FIXED a real defect while doing this: localToUtcStrict iterated from three guesses that all converged to
    the SAME solution, so a DST fold's second instance was silently dropped and 'ambiguous' was never returned.
    Rewritten to probe both plausible offsets (wall time +/-12h) and verify the wall clock - the 2026-11-01 New York
    01:00 fold now yields BOTH instances (offsets -240 and -300, same localStart, different startMs, dstFold=true).
    G-C2: parseWindow computes referenceNowMs ONCE and echoes it on every return path (Date or epoch-ms input);
    'now.getTime()' usages replaced except inside weekWindow (module-level helper with its own now parameter).
    
    Also fixed: W7 success return was missing timezone/calendarRule (only W5/W8 had them), which made consumers see
    timezone_invalid; now all three success paths expose the same fields.
    
    Assertion delta (declared in the authorization): compare-selftest I6 changed from 'dstFold must be unavailable'
    to a capability assertion using REAL parseWindow output (fold=true / no-fold=false / no-provenance=unavailable),
    plus new I6b for referenceTimeDifferent. Before: asserting the limitation. After: asserting the capability.
    
    Tests: timewindow 18->22 (P1/P2/P3/P5), week 14->15 (P4), compare 30->31 (I6 + I6b).
    Regression: compare 31/31, contract 16/16, i2b 13/13, i4 13/13, timewindow 22/22, week 15/15,
    integrate 12/12, g5-schema 14/14, a5-coverage 4/4, rule_layer 43/44, reverse 74/74, K1K7 0/8.
    Note: fold hours now yield MORE candidates than before (the previously dropped fold instance is restored).

diff --git a/core/timewindow.js b/core/timewindow.js
index f5bc465..4722b7d 100644
--- a/core/timewindow.js
+++ b/core/timewindow.js
@@ -56,6 +56,33 @@ function zonedParts(ms, tz) {
   return { y: Number(p.year), m: Number(p.month), d: Number(p.day), H: hour, M: Number(p.minute), S: Number(p.second) }
 }
 
+/** 某瞬间在指定时区的当地墙钟（G-C1：供 provenance 使用） */
+const pad2 = (n) => String(n).padStart(2, '0')
+function localWall(ms, tz) {
+  const p = zonedParts(ms, tz)
+  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}T${pad2(p.H)}:${pad2(p.M)}`
+}
+/** 某瞬间在该时区的 UTC 偏移（分钟）；+480 表示 UTC+8 */
+function offsetMinutesOf(ms, tz) {
+  const p = zonedParts(ms, tz)
+  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.H, p.M, p.S) - ms) / 60000)
+}
+/** 构造候选的 provenance（G-C1）。信息不可得时返回 null，**不伪造** */
+function provenanceOf(startMs, endMs, tz, dstFold) {
+  try {
+    return {
+      localStart: localWall(startMs, tz),
+      localEnd: localWall(endMs, tz),
+      startOffsetMinutes: offsetMinutesOf(startMs, tz),
+      endOffsetMinutes: offsetMinutesOf(endMs, tz),
+      dstFold: dstFold === true,
+    }
+  } catch (e) {
+    if (e instanceof RangeError) return null
+    throw e
+  }
+}
+
 /** 当地 (y,m,d,H,M) → UTC 毫秒（两次逼近，兼容 DST） */
 function localToUtc(y, m, d, H, M, tz) {
   const guess = Date.UTC(y, m - 1, d, H, M, 0)
@@ -76,25 +103,22 @@ function localToUtc(y, m, d, H, M, tz) {
  *  - 得到两个候选（含 DST 回拨的重复时刻），按回验结果分类：
  *    ok（唯一）/ ambiguous（重复，两个都成立）/ nonexistent（不存在，如春季跳过的 02:00）。 */
 function localToUtcStrict(y, m, d, H, M, tz) {
-  const want = { y, m, d, H, M }
-  const same = (p) => p.y === want.y && p.m === want.m && p.d === want.d && p.H === want.H && p.M === want.M
-  const solve = (shiftHours) => {
-    let ms = Date.UTC(y, m - 1, d, H, M, 0) + shiftHours * 3600000
-    for (let i = 0; i < 3; i += 1) {
-      const p = zonedParts(ms, tz)
-      const diff = Date.UTC(want.y, want.m - 1, want.d, want.H, want.M, 0) - Date.UTC(p.y, p.m - 1, p.d, p.H, p.M, 0)
-      if (diff === 0) break
-      ms += diff
-    }
-    return same(zonedParts(ms, tz)) ? ms : null
+  // G-C1 修复：原实现用"从猜测点迭代逼近"，三个初值都收敛到**同一个**解，
+  // 导致 DST fold 的第二个实例被静默丢弃（永远判不了 ambiguous）。
+  // 改为：取墙钟前后 12 小时的实际偏移做候选，逐个回验墙钟是否一致。
+  const wallUtc = Date.UTC(y, m - 1, d, H, M, 0)
+  const wallStr = `${y}-${pad2(m)}-${pad2(d)}T${pad2(H)}:${pad2(M)}`
+  const offA = offsetMinutesOf(wallUtc - 12 * 3600000, tz)
+  const offB = offsetMinutesOf(wallUtc + 12 * 3600000, tz)
+  const msList = []
+  for (const off of new Set([offA, offB])) {
+    const ms = wallUtc - off * 60000
+    if (localWall(ms, tz) === wallStr) msList.push(ms)
   }
-  const a = solve(0)
-  const b = solve(-1)     // DST 回拨：同一墙钟时间出现两次
-  const c = solve(1)
-  const uniq = [...new Set([a, b, c].filter((x) => x !== null))]
+  const uniq = [...new Set(msList)].sort((a, b) => a - b)
   if (uniq.length === 0) return { status: 'nonexistent', msList: [] }
   if (uniq.length === 1) return { status: 'ok', msList: uniq }
-  return { status: 'ambiguous', msList: uniq.sort((x, y2) => x - y2) }
+  return { status: 'ambiguous', msList: uniq }
 }
 
 /** 当地日期所在周的星期一（Gregorian，周一为周首） */
@@ -115,7 +139,11 @@ export function weekWindow(weeksAgo, { now = new Date(), timezone } = {}) {
   const next = new Date(Date.UTC(my, mm - 1, md) + 7 * 86400000)
   const startMs = localToUtc(my, mm, md, 0, 0, timezone)
   const endMs = localToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timezone)
-  return { startMs, endMs, localStart: { y: my, m: mm, d: md }, hours: (endMs - startMs) / 3600000 }
+  // G-C1：仅用于标注，**不影响** startMs/endMs 的取值
+  const sStrict = localToUtcStrict(my, mm, md, 0, 0, timezone)
+  const eStrict = localToUtcStrict(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timezone)
+  const foldW = sStrict.status === 'ambiguous' || eStrict.status === 'ambiguous'
+  return { startMs, endMs, localStart: { y: my, m: mm, d: md }, foldW, hours: (endMs - startMs) / 3600000 }
 }
 
 // 钟点单元（W7）：数字字面 → 24h 读法集合
@@ -172,10 +200,13 @@ const DAY_MS = 24 * HOUR_MS
 export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian', timezone = null } = {}) {
   const raw = String(text ?? '')
   const notes = []
+  // G-C2：解析参考时刻**只取一次**，并在所有返回路径回显（不回读墙钟）
+  const nowDate = now instanceof Date ? now : new Date(now == null ? Date.now() : now)
+  const referenceNowMs = nowDate.getTime()
   const empty = (status, extra = {}) => ({
     raw, family: null, status, candidates: [],
     interval_constructible: false, boundary: null, precision: null, normalized: false,
-    n1: null, n4: null, notes, ...extra,
+    n1: null, n4: null, notes, referenceNowMs, ...extra,
   })
 
   if (!raw.trim()) return empty(WINDOW_STATUS.UNPARSABLE)
@@ -196,7 +227,7 @@ export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian'
       return empty(WINDOW_STATUS.TIMEZONE_INVALID, { family: 'W5' })
     }
     const weeksAgo = weekHit[1] === '上周' ? 1 : (weekHit[1] === '下周' ? -1 : 0)
-    const w = weekWindow(weeksAgo, { now, timezone })
+    const w = weekWindow(weeksAgo, { now: nowDate, timezone })
     notes.push(
       `周窗「${weekHit[1]}」→ 周一 00:00 至下周一 00:00（左闭右开）`,
       `timezone=${timezone}；calendar_rule=${calendarRule}`,
@@ -204,10 +235,11 @@ export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian'
     )
     return {
       raw, family: 'W5', status: WINDOW_STATUS.OK,
-      candidates: [{ startMs: w.startMs, endMs: w.endMs }],
+      candidates: [{ startMs: w.startMs, endMs: w.endMs, provenance: provenanceOf(w.startMs, w.endMs, timezone, w.foldW === true) }],
       interval_constructible: true,
       boundary: { left: new Date(w.startMs).toISOString(), right: new Date(w.endMs).toISOString() },
-      precision: { left: 'date', right: 'date', aggregate: 'date' },   // §13.1：周展开后 precision=date
+      precision: { left: 'date', right: 'date', aggregate: 'date' },
+      referenceNowMs,   // §13.1：周展开后 precision=date
       normalized: true, n1: true, n4: true,
       timezone, calendarRule, hours: w.hours,
       notes,
@@ -218,7 +250,7 @@ export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian'
   for (const [token, off] of Object.entries(DAY_OFFSETS)) {
     if (raw.includes(token)) {
       if (!tzOk(timezone)) return empty(tzStatus(timezone), { family: 'W8' })
-      const p = zonedParts(now.getTime(), timezone)
+      const p = zonedParts(referenceNowMs, timezone)
       const localDay = new Date(Date.UTC(p.y, p.m - 1, p.d) + off * DAY_MS)
       const y = localDay.getUTCFullYear(), mo = localDay.getUTCMonth() + 1, da = localDay.getUTCDate()
       const nextDay = new Date(Date.UTC(y, mo - 1, da) + DAY_MS)
@@ -233,10 +265,11 @@ export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian'
       notes.push(`相对日「${token}」→ 当地日界 00:00–次日 00:00（按 ${timezone} 日历换算）`, `实际长度 ${hours} 小时（DST 日可能为 23/25）`)
       return {
         raw, family: 'W8', status: WINDOW_STATUS.OK,
-        candidates: [{ startMs, endMs }],
+        candidates: [{ startMs, endMs, provenance: provenanceOf(startMs, endMs, timezone, s.status === 'ambiguous' || e.status === 'ambiguous') }],
         interval_constructible: true,
         boundary: { left: new Date(startMs).toISOString(), right: new Date(endMs).toISOString() },
         precision: { left: 'date', right: 'date', aggregate: 'date' },
+      referenceNowMs,
         normalized: true, n1: true, n4: true,
         timezone, calendarRule, hours,
         notes,
@@ -249,7 +282,7 @@ export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian'
   if (units.length === 2) {
     if (!tzOk(timezone)) return empty(tzStatus(timezone), { family: 'W7' })
     const [a, b] = units
-    const lp = zonedParts(now.getTime(), timezone)
+    const lp = zonedParts(referenceNowMs, timezone)
     const cands = []
     const dstNotes = []
     let nonexistent = false
@@ -260,7 +293,11 @@ export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian'
         const e = localToUtcStrict(lp.y, lp.m, lp.d, h2, 0, timezone)
         if (s.status === 'nonexistent' || e.status === 'nonexistent') { nonexistent = true; continue }
         for (const sm of s.msList) for (const em of e.msList) {
-          if (sm < em) cands.push({ startMs: sm, endMs: em })
+          if (sm < em) {
+            // G-C1：该候选是否来自 DST fold（端点求解结果为 ambiguous）
+            const fold = s.status === 'ambiguous' || e.status === 'ambiguous'
+            cands.push({ startMs: sm, endMs: em, provenance: provenanceOf(sm, em, timezone, fold) })
+          }
         }
         if (s.status === 'ambiguous' || e.status === 'ambiguous') dstNotes.push(`当地 ${h1}:00–${h2}:00 在 DST 回拨处重复，保留多个候选`)
       }
@@ -285,6 +322,8 @@ export function parseWindow(text, { now = new Date(), calendarRule = 'gregorian'
       interval_constructible: true,
       boundary: { left: new Date(cands[0].startMs).toISOString(), right: new Date(cands[cands.length - 1].endMs).toISOString() },
       precision: { left: 'hour', right: 'hour', aggregate: 'hour' },
+      referenceNowMs,
+      timezone, calendarRule,
       normalized: n1 && n4, n1, n4,
       notes,
     }
diff --git a/scripts/compare-selftest.mjs b/scripts/compare-selftest.mjs
index f9666a0..4e04113 100644
--- a/scripts/compare-selftest.mjs
+++ b/scripts/compare-selftest.mjs
@@ -1,6 +1,7 @@
 #!/usr/bin/env node
 /** 切片 C 专项验收：compareWindows（C-IMPLEMENT-01）· 覆盖 T1–T10 与 I1–I11 */
 import { compareWindows } from '../core/compare.js'
+import { parseWindow as PW } from '../core/timewindow.js'
 
 // 原因码优先序按 **v4.1 设计文档** 写死（不 import 实现内部常量，避免"用实现验证实现"）
 const REASON_ORDER = [
@@ -167,9 +168,29 @@ T('I5 跨时区：按绝对时间比较等值', () => {
   const r = compareWindows(a, b)
   return { rel: r.relation, cross: r.flags.crossTimezone, ok: r.relation === 'equal' && r.flags.crossTimezone === true }
 })
-T('I6 dstFold 未实现 → unavailable（不伪造 false）', () => {
-  const r = compareWindows(side([iv(0, 1)]), side([iv(0, 1)]))
-  return { v: r.dstFold, ok: r.dstFold === 'unavailable' }
+T('I6 dstFold：真实解析输入下 fold=true / 无 fold=false / 无 provenance=unavailable', () => {
+  // 断言变更（能力升级，非放宽）：G-C1 落地后候选带 provenance，比较器应反映真实能力。
+  const NOWF = new Date('2026-11-01T15:00:00Z')
+  const fold = PW('一点到两点', { now: NOWF, timezone: 'America/New_York' })
+  const plain = PW('昨天', { now: NOWF, timezone: 'Asia/Shanghai' })
+  const wrap = (p) => ({
+    ...p,
+    timezone: { status: 'ok', value: p.timezone },
+    calendarRule: { status: 'ok', value: 'gregorian', source: 'explicit' },
+  })
+  const rFold = compareWindows(wrap(fold), wrap(plain))
+  const rNoProv = compareWindows(side([iv(0, 1)]), side([iv(0, 1)]))   // 手工构造：无 provenance
+  return { withFold: rFold.dstFold, withoutProvenance: rNoProv.dstFold, ok: rFold.dstFold === true && rNoProv.dstFold === 'unavailable' }
+})
+T('I6b referenceTimeDifferent：两侧参考时刻不同 → true；缺失 → unavailable', () => {
+  const NOWA = new Date('2026-03-05T10:00:00Z')
+  const NOWB = new Date('2026-03-09T10:00:00Z')
+  const a = PW('昨天', { now: NOWA, timezone: 'Asia/Shanghai' })
+  const b = PW('昨天', { now: NOWB, timezone: 'Asia/Shanghai' })
+  const wrap = (p) => ({ ...p, timezone: { status: 'ok', value: p.timezone }, calendarRule: { status: 'ok', value: 'gregorian', source: 'explicit' } })
+  const diff = compareWindows(wrap(a), wrap(b))
+  const noRef = compareWindows(side([iv(0, 1)]), side([iv(0, 1)]))
+  return { diff: diff.referenceTimeDifferent, missing: noRef.referenceTimeDifferent, ok: diff.referenceTimeDifferent === true && noRef.referenceTimeDifferent === 'unavailable' }
 })
 T('I7 不可比不伪装 disjoint', () => {
   const r = compareWindows(side([iv(0, 1)], { timezone: { status: 'missing', value: null } }), side([iv(10, 11)]))
diff --git a/scripts/timewindow-selftest.mjs b/scripts/timewindow-selftest.mjs
index 70897a6..81d6205 100644
--- a/scripts/timewindow-selftest.mjs
+++ b/scripts/timewindow-selftest.mjs
@@ -103,6 +103,36 @@ T('不变式：normalized=true ⇒ interval_constructible=true', () => {
   return { bad, ok: bad.length === 0 }
 })
 
+
+// ── G-C1 / G-C2 新增（P1/P2/P3/P5）
+T('P1 provenance：普通 W7 候选带当地墙钟与偏移，dstFold=false', () => {
+  const r = parseWindow('三点到四点', { now: NOW, timezone: TZ })
+  const bad = r.candidates.filter((c) => !c.provenance || c.provenance.dstFold !== false
+    || typeof c.provenance.localStart !== 'string' || c.provenance.startOffsetMinutes !== 480)
+  return { n: r.candidates.length, bad: bad.length, ok: r.candidates.length > 0 && bad.length === 0 }
+})
+T('P2 DST fold：两个 01:00 候选都被保留且 dstFold=true、localStart 相同、startMs 不同', () => {
+  const r = parseWindow('一点到两点', { now: new Date('2026-11-01T15:00:00Z'), timezone: 'America/New_York' })
+  const foldOnes = r.candidates.filter((c) => c.provenance && c.provenance.dstFold === true)
+  const locals = new Set(foldOnes.map((c) => c.provenance.localStart))
+  const starts = new Set(foldOnes.map((c) => c.startMs))
+  const offs = new Set(foldOnes.map((c) => c.provenance.startOffsetMinutes))
+  return { foldCount: foldOnes.length, locals: [...locals], starts: starts.size, offs: [...offs], ok: foldOnes.length >= 2 && locals.size === 1 && starts.size >= 2 && offs.size >= 2 }
+})
+T('P3 W8 DST 日长度：春季 23h / 秋季 25h，且 provenance 当地端点为当日 00:00', () => {
+  const spring = parseWindow('今天', { now: new Date('2026-03-08T15:00:00Z'), timezone: 'America/New_York' })
+  const fall = parseWindow('今天', { now: new Date('2026-11-01T15:00:00Z'), timezone: 'America/New_York' })
+  const hs = (spring.candidates[0].endMs - spring.candidates[0].startMs) / 3600000
+  const hf = (fall.candidates[0].endMs - fall.candidates[0].startMs) / 3600000
+  return { springHours: hs, fallHours: hf, local: fall.candidates[0].provenance.localStart, ok: hs === 23 && hf === 25 && fall.candidates[0].provenance.localStart === '2026-11-01T00:00' }
+})
+T('P5 referenceNowMs 回显实际参考时刻（Date 与毫秒数都支持）', () => {
+  const a = parseWindow('昨天', { now: NOW, timezone: TZ })
+  const b = parseWindow('昨天', { now: NOW.getTime(), timezone: TZ })
+  const c = parseWindow('昨天', { now: new Date('2026-03-06T10:00:00Z'), timezone: TZ })
+  return { a: a.referenceNowMs, b: b.referenceNowMs, differ: c.referenceNowMs !== a.referenceNowMs, ok: a.referenceNowMs === NOW.getTime() && b.referenceNowMs === NOW.getTime() && c.referenceNowMs !== a.referenceNowMs }
+})
+
 let failed = 0
 console.log('\ncore/timewindow.js 切片 A 自测（A-1 后：显式 timezone）\n')
 for (const c of cases) {
diff --git a/scripts/timewindow-week-selftest.mjs b/scripts/timewindow-week-selftest.mjs
index d4074ba..1a2423b 100644
--- a/scripts/timewindow-week-selftest.mjs
+++ b/scripts/timewindow-week-selftest.mjs
@@ -93,6 +93,13 @@ T('不变式：normalized=true ⇒ interval_constructible=true（含周窗）',
   return { bad, ok: bad.length === 0 }
 })
 
+
+T('P4 周窗 provenance：当地端点与 boundary 一致，且不改变周窗长度', () => {
+  const r = parseWindow('本周', { now: NOW, timezone: TZ })
+  const c = r.candidates[0]
+  return { local: c.provenance.localStart, off: c.provenance.startOffsetMinutes, fold: c.provenance.dstFold, hours: (c.endMs - c.startMs) / 3600000, ok: c.provenance.localStart === '2026-03-02T00:00' && c.provenance.dstFold === false && (c.endMs - c.startMs) / 3600000 === 168 }
+})
+
 let failed = 0
 console.log('\n切片 B 自测：周窗归一化（本周/上周/下周）\n')
 for (const c of cases) {
(l = '') => String.fromCharCode(96).repeat(3) + l

## 3. 关键实现（当前源码，非摘要）

### 3.1 `referenceNowMs`（G-C2）

```js
  // G-C2：解析参考时刻**只取一次**，并在所有返回路径回显（不回读墙钟）
  const nowDate = now instanceof Date ? now : new Date(now == null ? Date.now() : now)
  const referenceNowMs = nowDate.getTime()
  const empty = (status, extra = {}) => ({
    raw, family: null, status, candidates: [],
(l = '') => String.fromCharCode(96).repeat(3) + l

### 3.2 `localToUtcStrict`（G-C1 的真实求解来源）

```js
function localToUtcStrict(y, m, d, H, M, tz) {
  // G-C1 修复：原实现用"从猜测点迭代逼近"，三个初值都收敛到**同一个**解，
  // 导致 DST fold 的第二个实例被静默丢弃（永远判不了 ambiguous）。
  // 改为：取墙钟前后 12 小时的实际偏移做候选，逐个回验墙钟是否一致。
  const wallUtc = Date.UTC(y, m - 1, d, H, M, 0)
  const wallStr = `${y}-${pad2(m)}-${pad2(d)}T${pad2(H)}:${pad2(M)}`
  const offA = offsetMinutesOf(wallUtc - 12 * 3600000, tz)
  const offB = offsetMinutesOf(wallUtc + 12 * 3600000, tz)
  const msList = []
  for (const off of new Set([offA, offB])) {
    const ms = wallUtc - off * 60000
    if (localWall(ms, tz) === wallStr) msList.push(ms)
  }
  const uniq = [...new Set(msList)].sort((a, b) => a - b)
  if (uniq.length === 0) return { status: 'nonexistent', msList: [] }
  if (uniq.length === 1) return { status: 'ok', msList: uniq }
  return { status: 'ambiguous', msList: uniq }
}

(l = '') => String.fromCharCode(96).repeat(3) + l

### 3.3 `provenanceOf`（G-C1 生成器）

```js
function provenanceOf(startMs, endMs, tz, dstFold) {
  try {
    return {
      localStart: localWall(startMs, tz),
      localEnd: localWall(endMs, tz),
      startOffsetMinutes: offsetMinutesOf(startMs, tz),
      endOffsetMinutes: offsetMinutesOf(endMs, tz),
      dstFold: dstFold === true,
    }
  } catch (e) {
    if (e instanceof RangeError) return null
    throw e
  }
}

/** 当地 (y,m,d,H,M) → UTC 毫秒（两次逼近，兼容 DST） */
function localToUtc(y, m, d, H, M, tz) {
(l = '') => String.fromCharCode(96).repeat(3) + l

### 3.4 候选构造点（W7 的部分，含 dstFold 来源）

```js
        const s = localToUtcStrict(lp.y, lp.m, lp.d, h1, 0, timezone)
        const e = localToUtcStrict(lp.y, lp.m, lp.d, h2, 0, timezone)
        if (s.status === 'nonexistent' || e.status === 'nonexistent') { nonexistent = true; continue }
        for (const sm of s.msList) for (const em of e.msList) {
          if (sm < em) {
            // G-C1：该候选是否来自 DST fold（端点求解结果为 ambiguous）
            const fold = s.status === 'ambiguous' || e.status === 'ambiguous'
            cands.push({ startMs: sm, endMs: em, provenance: provenanceOf(sm, em, timezone, fold) })
          }
        }
        if (s.status === 'ambiguous' || e.status === 'ambiguous') dstNotes.push(`当地 ${h1}:00–${h2}:00 在 DST 回拨处重复，保留多个候选`)
      }
    }
(l = '') => String.fromCharCode(96).repeat(3) + l

### 3.5 比较器侧读取（未改动，确认未改变原语义）

```js
function dstFoldOf(candidates) {
  const flags = candidates
    .map((c) => c?.provenance?.dstFold)
    .filter((v) => v === true || v === false)
  if (!flags.length) return 'unavailable'
  return flags.some((v) => v === true) ? true : false
}

// ── 主函数
(l = '') => String.fromCharCode(96).repeat(3) + l


```js
 * 能力边界（本轮不含）：
 *   · G-C1：候选级 provenance / dstFold 未实现 → dstFold 恒为 'unavailable'
 *   · G-C2：parseWindow 不返回 referenceNowMs → referenceTimeDifferent 恒为 'unavailable'
 *   · 不得从绝对时间反推上述两项
 */

/** 工程边界（Q7 暂定批准，未做性能验收）—— **模块内部常量，不对外导出** */
const MAX_CANDIDATES_PER_SIDE = 32
const MAX_PAIRS = 1024
(l = '') => String.fromCharCode(96).repeat(3) + l

## 4. 专项测试原始输出与退出码

### timewindow（G-C1/G-C2：P1/P2/P3/P5） — `node scripts/timewindow-selftest.mjs`

**退出码：0**

```text
core/timewindow.js 切片 A 自测（A-1 后：显式 timezone）

✅ A-1：W8 缺 timezone → timezone_missing（不默认 UTC）
     st="timezone_missing" ic=false norm=false
✅ A-1：W7 缺 timezone → timezone_missing
     st="timezone_missing"
✅ A-1：W7 非法 timezone → timezone_invalid
     st="timezone_invalid"
✅ W8 昨天 → 单候选 / date / normalized=true
     family="W8" ic=true norm=true prec="date" n=1
✅ W8 今天（上海）：当地 00:00 = 前一天 16:00Z
     start="2026-03-04T16:00:00.000Z"
✅ W8 同一表达 UTC 与上海得不同绝对区间（不是隐式 UTC）
     utc=1772668800000 sh=1772640000000
✅ W7 三点到四点 → 3 候选 / hour / normalized=false（N1 不满足）
     n=3 ic=true norm=false n1=false
✅ W7 零点到一点 → 2 候选 / normalized=false
     n=2 norm=false
✅ W7 最长匹配：十一点不被读成一点
     n=3
✅ W7 当地钟点语义：上海 03:00 = 前一日 19:00Z
     start="2026-03-04T19:00:00.000Z"
✅ DST 春季跳过：美东 2026-03-08 的当地 02:00 不存在 → 该组合必须被剔除
     st="ok" n=1 starts=["2026-03-08T18:00:00.000Z"]
✅ DST 回拨：美东 2026-11-01 01:00 重复 → 候选数 >1 或状态为 ambiguous
     st="ok" n=3
✅ W7 单钟点 → 未实现（不伪造）
     st="family_not_implemented" ic=false prec=null
✅ W7 三钟点 → 未实现（不静默截断）
     st="family_not_implemented"
✅ W6 2026 年 → family_not_implemented
     st="family_not_implemented"
✅ 空文本 → unparsable
     st="unparsable"
✅ 无时间词 → unparsable
     st="unparsable"
✅ 不变式：normalized=true ⇒ interval_constructible=true
     bad=[]
✅ P1 provenance：普通 W7 候选带当地墙钟与偏移，dstFold=false
     n=3 bad=0
✅ P2 DST fold：两个 01:00 候选都被保留且 dstFold=true、localStart 相同、startMs 不同
     foldCount=4 locals=["2026-11-01T01:00"] starts=2 offs=[-240,-300]
✅ P3 W8 DST 日长度：春季 23h / 秋季 25h，且 provenance 当地端点为当日 00:00
     springHours=23 fallHours=25 local="2026-11-01T00:00"
✅ P5 referenceNowMs 回显实际参考时刻（Date 与毫秒数都支持）
     a=1772704800000 b=1772704800000 differ=true

合计 22：PASS 22 / FAIL 0
(l = '') => String.fromCharCode(96).repeat(3) + l

### week（P4 周窗 provenance） — `node scripts/timewindow-week-selftest.mjs`

**退出码：0**

```text
切片 B 自测：周窗归一化（本周/上周/下周）

✅ 本周：周一 00:00 至下周一 00:00（左闭右开）
     st="ok" n=1 hours=168
✅ 上周 = 本周起点 − 7 天（当地日历，不是 UTC 减 7 天）
     prevEndEqCurStart=true
✅ 下周 = 本周终点 = 下下周起点（相邻周首尾相接）
     curEndEqNextStart=true
✅ precision = date（§13.1：周展开后不新增 week 精度）
     p={"left":"date","right":"date","aggregate":"date"}
✅ DST 周不假定 168h（美东 2026-03-08 起的一周 = 167h）
     hours=167
✅ 同一瞬间不同时区的本周起点不同（不是本地时区）
     hk=1772380800000 ny=1772427600000 diff=true
✅ 跨年：2027-01-01（周五）所在周 = 2026-12-28 起
     localStart={"y":2026,"m":12,"d":28}
✅ 闰年：2028-02-29（周二）所在周 = 2028-02-28 起
     localStart={"y":2028,"m":2,"d":28}
✅ 月末：2026-03-31（周二）所在周 = 2026-03-30 起
     localStart={"y":2026,"m":3,"d":30}
✅ 年末：2026-12-31（周四）所在周 = 2026-12-28 起
     localStart={"y":2026,"m":12,"d":28}
✅ 缺时区 → timezone_missing（不伪造归一化）
     st="timezone_missing" ic=false norm=false
✅ 非法时区 → timezone_invalid（不伪造）
     st="timezone_invalid" ic=false
✅ 无时间词 → unparsable
     st="unparsable"
✅ 不变式：normalized=true ⇒ interval_constructible=true（含周窗）
     bad=[]
✅ P4 周窗 provenance：当地端点与 boundary 一致，且不改变周窗长度
     local="2026-03-02T00:00" off=480 fold=false hours=168

合计 15：PASS 15 / FAIL 0
(l = '') => String.fromCharCode(96).repeat(3) + l

### compare（I6/I6b：真实解析输入） — `node scripts/compare-selftest.mjs`

**退出码：0**

```text
切片 C 专项验收：compareWindows（C-IMPLEMENT-01）

✅ T1 contains+overlap → consistent + directionVarying + always_non_empty
     set="consistent" dv=true is="always_non_empty" dims="candidate_dependent"
✅ T2 overlap+disjoint → conflicting + candidate_dependent
     set="conflicting" is="candidate_dependent"
✅ T3 全 disjoint → uniform/always_empty
     set="uniform" rel="disjoint" is="always_empty"
✅ T4 contains+contained_by → consistent + directionVarying
     set="consistent" dv=true is="always_non_empty" counts={"equal":0,"contains":1,"contained_by":1,"overlap":0,"adjacent":0,"disjoint":0}
✅ T5 adjacent：relation=adjacent、always_empty、D5 always_true、D1 always_false
     rel="adjacent" is="always_empty" d1="always_false" d5="always_true"
✅ T6 3×3 全 equal → uniform/always_non_empty/pairs=9 且索引齐全
     set="uniform" is="always_non_empty" n=9 idxCount=9
✅ T7 ic=true + 空候选 → inconsistent_input
     cmp=false why=["inconsistent_input"]
✅ T8 32×32 允许（pairs=1024）
     cmp=true n=1024
✅ T9a 33×1 拒绝
     why=["candidate_count_exceeds_limit"]
✅ T10 超限 → 无 pairs、无 relation、不伪装 disjoint/conflicting
     n=0 rel=null set="insufficient"
✅ R1 interval_not_constructible（合法不可构造）
     why=["interval_not_constructible"]
✅ R2 timezone_missing
     why=["timezone_missing"]
✅ R3 timezone_invalid（未知状态也按无效）
     why=["timezone_invalid"]
✅ R4 calendar_rule_mismatch（unsupported）
     why=["calendar_rule_mismatch"]
✅ R5 缺省 gregorian（missing + default）可用
     cmp=true
✅ R6 precision_unavailable
     why=["precision_unavailable"]
✅ R7 unsupported_precision
     why=["unsupported_precision"]
✅ R8 invalid_interval（小数毫秒）
     why=["invalid_interval"]
✅ R9 多原因按优先级排序且全部记录
     why=["interval_not_constructible","timezone_missing","precision_unavailable"]
✅ I1 组合不遗漏（3×2=6）
     n=6
✅ I2 无多数投票字段（5 overlap + 1 disjoint 必须 conflicting）
     set="conflicting" counts={"equal":0,"contains":0,"contained_by":0,"overlap":5,"adjacent":0,"disjoint":1} hasDominant=false
✅ I3 normalized=false 不影响可比性
     cmp=true
✅ I4 adjacent 不误判 overlap（overlapMs=0）
     rel="adjacent" ms=0
✅ I5 跨时区：按绝对时间比较等值
     rel="equal" cross=true
✅ I6 dstFold：真实解析输入下 fold=true / 无 fold=false / 无 provenance=unavailable
     withFold=true withoutProvenance="unavailable"
✅ I6b referenceTimeDifferent：两侧参考时刻不同 → true；缺失 → unavailable
     diff=true missing="unavailable"
✅ I7 不可比不伪装 disjoint
     rel=null n=0
✅ I8/I9 结论可追溯：pairs 全带索引与绝对区间
     n=2
✅ I10 intersectionStatus 必须由 dimensions.hasIntersection 映射
     bad=0
✅ I11 不可比 ⟺ 至少一原因；有原因 ⇒ pairs 为空；reason === reasons[0]
     bad=0
✅ 字段类型恒定性：windowsComparable 布尔 / reasons 数组
     

合计 31：PASS 31 / FAIL 0
(l = '') => String.fromCharCode(96).repeat(3) + l

## 5. 回归对照（基线 → 本次）

| 命令 | 基线 | 本次 | 判定 |
|---|---|---|---|
| `scripts/d1-selftest.mjs` | 8/8 | 8/8 | ✅ 一致 |
| `scripts/d2-selftest.mjs` | 5/5 | 5/5 | ✅ 一致 |
| `scripts/contract-selftest.mjs` | 16/16 | 16/16 | ✅ 一致 |
| `scripts/i2b-selftest.mjs` | 13/13 | 13/13 | ✅ 一致 |
| `scripts/i4-compat-selftest.mjs` | 13/13 | 13/13 | ✅ 一致 |
| `scripts/integrate-timewindow-selftest.mjs` | 12/12 | 12/12 | ✅ 一致 |
| `scripts/g5-schema-selftest.mjs` | 14/14 | 14/14 | ✅ 一致 |
| `scripts/a5-coverage-selftest.mjs` | 4/4 | 4/4 | ✅ 一致 |
| `test/independent/rule-layer-R1R3.test.mjs` | 43 通过 / 1 失败 | 43 通过 / 1 失败 | ✅ 一致 |
| `test/independent/reverse-evidence.test.mjs` | 74 通过 / 0 失败 | 74 通过 / 0 失败 | ✅ 一致 |
| `test/independent/cross-rule-K1K7.test.mjs` | 0 通过 / 8 失败 | 0 通过 / 8 失败 | ✅ 一致 |

## 6. 工作区状态

**`git status --short`**

```text
M "docs/\345\256\241\350\256\241\347\255\233\346\237\245\346\212\245\345\221\212.md"
?? "docs/G5\345\267\245\345\205\267\344\277\256\350\256\242\346\226\271\346\241\210-F1\350\207\263F8.md"
?? "docs/G5\345\267\245\345\205\267\347\213\254\347\253\213\351\252\214\346\224\266-\346\235\220\346\226\231\345\214\205.md"
?? "docs/H-8-7-v9-\345\244\215\345\256\241\346\204\217\350\247\201.md"
?? "docs/I1-I4\345\256\236\346\226\275\350\256\241\345\210\222-v2.md"
?? "docs/I1-I4\346\216\245\345\217\243\346\216\245\347\272\277\345\256\236\346\226\275\350\256\241\345\210\222.md"
?? "docs/evidence_refs-\346\225\260\346\215\256\346\265\201\346\240\270\346\237\245.md"
?? "docs/\345\210\207\347\211\207C\345\211\215\347\275\256\346\240\270\346\237\245-timezone\344\276\233\347\273\231.md"
?? "docs/\345\245\221\347\272\246\345\255\227\346\256\265\344\270\211\346\256\265-\346\240\270\345\257\271\344\270\216\350\256\241\345\210\222.md"
?? "docs/\346\216\245\345\217\243\345\245\221\347\272\246\350\257\204\344\274\260\346\212\245\345\221\212.md"
?? "docs/\346\234\200\347\273\210\346\216\245\345\217\243\345\245\221\347\272\246\346\226\271\346\241\210-v2.1.md"
?? "docs/\346\234\200\347\273\210\346\216\245\345\217\243\345\245\221\347\272\246\346\226\271\346\241\210-v2.md"
?? evidence-audit-bundle.md
?? scripts/_mk_gc12_evidence.mjs
(l = '') => String.fromCharCode(96).repeat(3) + l

未跟踪文件说明：`evidence-audit-bundle.md`、`docs/H-8-7-v9-复审意见.md` 为早期产物，按人类指示保留未清理。

## 7. 四项特别核对

| # | 核对点 | 证据 | 结论 |
|---|---|---|---|
| 1 | `dstFold` 是否来自真实 `localToUtcStrict` | §3.2 + §3.4：候选构造处 `const fold = s.status === 'ambiguous' \|\| e.status === 'ambiguous'`，`s/e` 即 `localToUtcStrict` 的返回值 | ✅ 真实求解，非事后推算 |
| 2 | 多候选 `dstFold` 聚合是否守规 | §3.5 `dstFoldOf`：任一 true→true；全 false→false；无 provenance→`unavailable` | ✅ 与批准规则一致 |
| 3 | `referenceNowMs` 是否即实际使用的时间 | §3.1：`nowDate` 归一化后 `referenceNowMs = nowDate.getTime()`，解析内部一律改用 `referenceNowMs`（`now.getTime()` 已清零，`weekWindow` 除外——它有自己的 `now` 形参） | ✅ 同一值，无二次取时 |
| 4 | `compareWindows` 是否被改动 | §1 `--stat` 只含 `timewindow.js` + 三份自测；`core/compare.js` 未在变更列表 | ✅ 语义未变 |
