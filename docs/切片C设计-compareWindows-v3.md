# 切片 C 设计稿 v3：`compareWindows`（C-DESIGN-03 修订版）

状态：**设计修订，未改任何源码**。授权：C-DESIGN-03（仅 `docs/`）。
v1 / v2 均**保留未覆盖**。

**三类标注（按第 9 项要求）**：
- `[源码]` = 我在 `core/*.js` 实际读到的行为
- `[设计]` = 本稿提出的要求，尚未实现
- `[待核]` = 依赖规范原文，本仓无原文，不得据此改实现或改规范

---

## 0. 本轮九项要求的落地位置

| # | 要求 | 本节 |
|---|---|---|
| 1 | 修复 `setRelation` 不完备 | §2 |
| 2 | D1–D5 聚合算法形式化 | §3 |
| 3 | `windowsComparable` 完整公式 + 候选合法性 | §4 |
| 4 | `calendarRule.status==='missing'` 处置 | §5 ★与 I0 有冲突，需裁决 |
| 5 | `referenceNowMs` 缺失规则与产生者 | §6 |
| 6 | provenance 与候选索引关联 | §7 |
| 7 | 新增方向变化 / contains+overlap 反例 | §9 |
| 8 | 保留八条不变量 + 补充 pair 索引追溯 | §10 |
| 9 | 三类标注分离 | 全文标注 + §11 |

---

## 1. 您给的 `contains + overlap` 反例：我确认成立

| 候选对 | relation | D1 | D2 | D3 | D4 | D5 |
|---|---|---|---|---|---|---|
| P1 | contains | true | true | false | false | false |
| P2 | overlap | true | false | false | false | false |
| **聚合** | — | always_true | **candidate_dependent** | always_false | always_false | always_false |

按 v2 定义：不是 `uniform`（relation 不同）、不满足 v2 的 `consistent`（有 dependent 维度）、也不满足 v2 的 `conflicting`（D1/D4 非 dependent）→ **无归属，定义有空洞。我确认。**

---

## 2. 修复：`setRelation` 改为**完备且互斥**，并**降级为非权威标签**

### 2.1 决策权的调整（采纳您的倾向）

| 层 | 内容 | 是否权威 |
|---|---|---|
| **第一层（权威）** | `relationCounts` / `dimensions` / `intersectionStatus` | **是** —— 下游只许消费这一层 |
| **第二层（便利标签）** | `setRelation` + `directionVarying` | **否** —— 仅便于人读与日志，**禁止**作为决策依据 |

**明确写死**：切片 D/E **不得**依赖 `setRelation` 做判断；如需判断，必须读维度矩阵。

### 2.2 完备且互斥的分类（覆盖全部合法输入）

```
若 windowsComparable === false                     → 'insufficient'
否则若 relationCounts 中恰有一个关系计数 = pairs.length   → 'uniform'
否则若 intersectionStatus === 'candidate_dependent'     → 'conflicting'
否则                                                → 'consistent'
```

**完备性证明**：四个分支按顺序判定，第一分支覆盖不可比；其余三路覆盖可比输入，
且第三路只在 `hasIntersection` 依赖候选时触发，第四路兜住其余一切 → **无遗漏**。

**互斥性证明**：`uniform` 要求所有 relation 相同（此时 D1 必然 always_* 而非 dependent），
与第三路条件互斥；第三、四路由 `intersectionStatus` 取值二分 → 互斥。

### 2.3 您举的反例在新定义下的归属

`contains + overlap` → 不可比？否。uniform？否。`intersectionStatus` = `always_non_empty`（非 dependent）→ **`consistent`**，
并附 `directionVarying: true`（因为 D2 为 `candidate_dependent`）。

**这就补上了 v2 的空洞。**

### 2.4 新增字段 `directionVarying`（替代"方向一致"的模糊说法）

```js
directionVarying = (dimensions.leftContainsRight   === 'candidate_dependent')
                || (dimensions.rightContainsLeft    === 'candidate_dependent')
```

**语义**：候选对之间存在**包含方向的变化**。它**不是**矛盾，只是"方向不唯一"。
所以 `contains + overlap` 属 `consistent` 且 `directionVarying=true` —— 既保留了方向信息，也不谎称矛盾。

---

## 3. D1–D5 聚合算法（形式化）

对某维度 `D`，令 `V = pairs.map(p => D(p))`（布尔数组，长度 `= |pairs|`）：

```
若 |V| === 0        → 'unavailable'        // 无候选对（仅当不可比时出现）
若 V 全为 true      → 'always_true'
若 V 全为 false     → 'always_false'
否则                → 'candidate_dependent'
```

**要求**：
- 五个维度**用同一套规则**，不得各写一套；
- `'unavailable'` 与 `'always_false'` **必须区分**（前者=没算，后者=算了且都为假）；
- `candidate_dependent` 只表示"存在 true 也存在 false"，不表示"矛盾"。

单对关系 `relation` 的六值定义（半开区间）**沿用 v2 §4.2，不变**：
`equal / contains / contained_by / overlap / adjacent / disjoint`。

---

## 4. `windowsComparable` 完整公式

```js
windowsComparable =
  left.interval_constructible  === true &&
  right.interval_constructible === true &&
  left.precision  != null &&
  right.precision != null &&
  SUPPORTED_PRECISION.has(left.precision.aggregate)  &&
  SUPPORTED_PRECISION.has(right.precision.aggregate) &&
  left.timezone.status  === 'ok' &&
  right.timezone.status === 'ok' &&
  calendarRuleUsable(left.calendarRule)  &&
  calendarRuleUsable(right.calendarRule) &&
  validCandidates(left.candidates)  &&
  validCandidates(right.candidates)  &&
  left.candidates.length  <= MAX_CANDIDATES_PER_SIDE &&
  right.candidates.length <= MAX_CANDIDATES_PER_SIDE &&
  left.candidates.length * right.candidates.length <= MAX_PAIRS
```

`validCandidates(c)`：

```js
Array.isArray(c) && c.length > 0 &&
c.every(x =>
  x != null &&
  Number.isFinite(x.startMs) && Number.isFinite(x.endMs) &&
  x.startMs < x.endMs
)
```

**一致性要求（新增，防止自相矛盾输入）**：

```
interval_constructible === true  ⇒  candidates.length >= 1     （否则视为输入不一致 → 不可比）
interval_constructible === false ⇒  candidates.length === 0    （否则视为输入不一致 → 不可比）
```

不一致时 `notComparableReason = 'inconsistent_input'`（比较器局部码，见 Q6）。

---

## 5. `calendarRule.status === 'missing'` 的处置 ★需要您裁决

### 5.1 冲突点（我必须先指出）

您建议："`status !== 'ok'` → 不可比"。

但 I0 已被批准的语义是：

```
未传 calendarRule → { status:'missing', value:'gregorian', source:'default' }
```

`[源码]` `core/contract.js` 实际如此实现，且 `value` 就是 `'gregorian'`。

若按"`status !== 'ok'` 即不可比"，则**所有未传 calendarRule 的调用都会不可比** ——
与"缺省允许 gregorian"的既有裁决**直接冲突**，等于让默认路径永久失效。

### 5.2 我的方案（不按 status，按 value）

```js
calendarRuleUsable(cr) =
  cr != null &&
  cr.status !== 'unsupported' &&
  cr.value === 'gregorian'
```

| 情形 | status | value | 可用？ |
|---|---|---|---|
| 显式传入 gregorian | ok | gregorian | ✅ |
| 未传（缺省） | missing | gregorian | ✅（按 I0 裁决） |
| 传入 lunar | unsupported | null | ❌ |
| 传入非法值 | unsupported | null | ❌ |

`source`（`explicit`/`default`）**仅回显**，不参与判比；但输出里保留，供审计区分"显式还是默认"。

### 5.3 为什么这能满足您的担忧

您担心"两侧都 missing 时被误认为历法一致"。
在本方案下：两侧 missing 的 `value` 都是 `gregorian`（I0 保证），**确实一致**，且这是**已批准的默认语义**，不是"因为状态相同所以一致"。

若您希望**更严**（未显式传就不可比），那是**修改 I0 的默认语义**（L2/L3 级），不能由本稿决定。

**→ 列入 Q8 待裁决。**

---

## 6. `referenceNowMs`：缺失规则与产生者

### 6.1 产生者（明确）

| 项 | 结论 |
|---|---|
| 应由谁产生 | **`parseWindow`**（解析时即知道 now 与 timezone） |
| `[源码]` 当前是否提供 | **不提供**（`parseWindow` 返回体无 `now`/`referenceNowMs`） |
| 是否由比较器推断 | **禁止** |

→ **登记缺口 G-C2**（与 G-C1 同级，均在 `parseWindow` 侧，均**不在本轮实现**）。

### 6.2 缺失时的三值规则

```js
referenceTimeDifferent =
  'true' | 'false' | 'unavailable'
```

| 左 | 右 | 结果 |
|---|---|---|
| 有值 | 有值且相等 | `false` |
| 有值 | 有值且不等 | `true` |
| 任一侧缺失 | — | **`unavailable`**（不得判 true，也不得判 false） |
| 两侧都缺失 | — | `unavailable` |

**`referenceTimeDifferent` 由比较器根据两侧 `referenceNowMs` 计算**，
但**前提是这两个值由 `parseWindow` 提供** —— 比较器只做"比较两个已给的值"，不推断其来源。

（这回应了您指出的矛盾：字段产生者=解析器；比较器只负责比较，不负责生成。）

---

## 7. provenance 与候选索引的关联

### 7.1 要求（若 `parseWindow` 未来提供）

```js
candidates: [{ startMs, endMs, provenance: { localStart, localEnd, startOffsetMinutes, endOffsetMinutes } }]
```

**硬约束**：
- `provenance` **内嵌在候选对象内**（不是顶层数组），从而**天然一一对应**；
- 若未来选择顶层数组形式，则必须 `provenance.length === candidates.length` 且**同索引对应**，否则 `dstFold='unavailable'`；
- 顶层整体标记（如单一 `dstFold:true`）**不接受** —— 无法追溯是哪个候选。

### 7.2 谁判定 fold

| 责任 | 归属 |
|---|---|
| 产生可信 fold 诊断 | **`parseWindow`**（候选级） |
| 读取并回显 | `compareWindows` |
| 缺失时 | `dstFold = 'unavailable'`（三值，永不伪造 false） |
| 从不完整元数据推断 | **禁止** |

**G-C1 保持独立缺口**，不在本轮实现。

---

## 8. 追溯：pair 必须带候选索引

```js
pairs: [{
  leftIndex: i, rightIndex: j,       // ← 必须，且与输入候选数组索引一致
  relation, overlapMs,
  left:  { startMs, endMs },
  right: { startMs, endMs },
}]
```

**为什么必须带索引**：若两侧存在**区间完全相同但索引不同**的候选（DST fold 的两个候选时间可能相同吗？
不同；但 W7 多候选中可能出现重复区间），仅凭绝对毫秒无法区分是哪一对，
审计时无法验证"3×2 六对都算过"。索引是**唯一可验证身份**。

---

## 9. 新增反例测试（设计目标，未实施）

| # | 场景 | 期望 |
|---|---|---|
| T1 | **您给的 `contains + overlap`** | `setRelation='consistent'`、`directionVarying=true`、`intersectionStatus='always_non_empty'`、6 项 relationCounts 齐全 |
| T2 | `overlap + disjoint` | `setRelation='conflicting'`、`intersectionStatus='candidate_dependent'` |
| T3 | 全 `disjoint` | `uniform`、`always_empty`、`directionVarying=false` |
| T4 | `contains` 与 `contained_by` 混合 | `consistent` + `directionVarying=true`、`always_non_empty` |
| T5 | 单候选 `adjacent` | `uniform='adjacent'`、`always_empty`、D5 `always_true`、D1 `always_false` |
| T6 | 两侧各 3 候选全 equal | `uniform`、`always_non_empty`、pairs 长度 9 且索引齐全 |
| T7 | `ic=true` 但 candidates 为空（不一致输入） | 不可比、`inconsistent_input` |
| T8 | 32×32 | 允许（1024 对） |
| T9 | 33×1 / 32×33 | 拒绝，且**不产生部分 pairs** |
| T10 | 超限结果 | **不得**表现为 `disjoint` 或 `conflicting` |

---

## 10. 算法不变量（保留 8 条 + 新增 I9）

I1 组合不遗漏 ｜ I2 禁止多数投票 ｜ I3 `normalized=false` 不自动不可比 ｜ I4 `adjacent` 不误判 `overlap`
I5 跨时区用绝对时间 ｜ I6 fold 不隐式择一 ｜ I7 不可比不伪装 `disjoint` ｜ I8 结论可追溯到候选对

**新增 I9：每个 pair 必须携带左右候选索引，且索引空间与输入数组一一对应。**

**反例**：两侧候选区间恰好相同但来自不同索引（如 fold 的双候选时间相邻、或同一表达重复产生相同区间）。
若不带索引，两个 pair 的 `{startMs,endMs}` 完全一致，审计无法证明"6 对都算过"，
也无法在出现 `conflicting` 时指出是**哪一对**给出的相反结论。

---

## 11. 三类标注汇总（第 9 项）

| 类别 | 内容 |
|---|---|
| `[源码]` **当前事实** | `candidates` 仅 `{startMs,endMs}`；`normalized = n1 && n4`；`calendarRule` 缺省为 `{missing, gregorian, default}`；`parseWindow` **不返回** `referenceNowMs` / `provenance` / `dstFold` |
| `[设计]` **本稿要求** | 五维聚合算法；`windowsComparable` 完整公式；`validCandidates`；`ic` 与 `candidates` 一致性；`referenceTimeDifferent` 三值；provenance 内嵌候选；pair 带索引；上限 32/1024 |
| `[待核]` **规范原文依赖** | `normalized` 正式语义（N1∧N4 还是 N1–N4）；`month` 精度是否受额外限制；`precision` 是否允许跨精度比较的表述 |

**禁止**：把 `[源码]` 事实升级为 `[设计]` 契约；也不得用 `[待核]` 当作实现借口。

---

## 12. 待您裁决（Q1–Q7 已裁，新增 Q8–Q9）

| # | 问题 | 状态 |
|---|---|---|
| Q1–Q4、Q6、Q7 | 已有裁决 | 本稿按裁决落地 |
| **Q5** | `normalized` 正式语义 | **暂不裁决**（本稿只写"当前实现 N1∧N4"，不作契约） |
| **Q8** | `calendarRule` 缺省（`status='missing'`，`value='gregorian'`）是否**可用**？<br>本稿按 I0 既有裁决判"可用"；若您要求"未显式传即不可比"，则需修改 I0 默认语义 | **请裁决** |
| **Q9** | provenance 采用**内嵌候选**（推荐）还是**顶层并行数组**？ | **请裁决** |

---

## 13. 本轮未做 / 未验证

**未做**：未改源码/判据/fixture/schema；未推进 D/E；未新增正式原因码；未开始 C 源码实施。

**未验证**：规范原文逐条语义；`parseWindow` 应否提供 provenance/referenceNowMs（属切片 A 扩展，需单独授权）；32/1024 的实际性能（仅按当前最大候选数 6 估算，**未做性能验收**）。
