# 切片 C 设计稿 v2：`compareWindows`（C-DESIGN-02 修订版）

状态：**设计修订，未改任何源码**。
授权：C-DESIGN-02（仅 `docs/`）。
基线：`core/timewindow.js`（A/B 切片实际实现）、`core/contract.js`（I0 实际输出）。
原稿保留：`docs/切片C设计-compareWindows.md`（**不覆盖**，差异见 §7）。

---

## 0. 本次修订清单（对应您指出的五个问题）

| # | 原稿问题 | 本稿处理 |
|---|---|---|
| 1 | 输入结构与 I0 实际输出不一致 | **改为直接消费 I0 的 `{status,value,source}`**（§1） |
| 2 | "`normalized=false` ⇒ 多候选" | **删除该推论**；多候选只看 `candidates.length`（§2） |
| 3 | DST fold 无法从 `{startMs,endMs}` 识别 | **声明能力缺口 G-C1**，不猜（§3） |
| 4 | `consistent` 语义过度概括 | **改为多维聚合矩阵**（§4） |
| 5 | 全量 pairs 无资源边界 | **输入校验阶段定上限**，超限即不可比（§5） |

---

## 1. 输入契约：与 I0 实际输出对齐（问题 1）

### 1.1 事实核对（源码）

`normalizeContract(opts)` 实际返回：

```js
{
  timezone:     { status: 'ok'|'missing'|'invalid', value: string|null },
  calendarRule: { status: 'ok'|'missing'|'unsupported', value: 'gregorian'|null, source: 'explicit'|'default' },
  completeness: { status: 'ok'|'missing'|'invalid', value: ... },
  deprecatedInput, conflicts
}
```

**原稿 §1 写成 `timezone: string|null` 是错的。** 本稿改为直接消费状态对象。

### 1.2 修订后的输入结构

```js
compareWindows(left, right)

side = {
  candidates: [{ startMs, endMs }],        // 实际结构（仅此两字段）
  interval_constructible: boolean,
  normalized: boolean,
  precision: { left, right, aggregate } | null,
  timezone:     { status, value },          // ← I0 原样传入，不再拆成字符串
  calendarRule: { status, value, source },  // ← 保留 source 以便追溯
  raw: string,
  status: string,
  // 以下为**设计要求的解析器补充输出**，当前实现未提供（见 §3 / G-C2）
  referenceNowMs: number | null,
  candidateProvenance: null | [{ localStart, localEnd, startOffsetMinutes, endOffsetMinutes }],
  dstFold: true | false | 'unavailable',
}
```

### 1.3 比较器只读状态，不重复校验

| 字段 | 比较器如何用 |
|---|---|
| `timezone.status` | `!== 'ok'` → 不可比（`timezone_missing` / `timezone_invalid`） |
| `timezone.value` | 仅用于**回显**与 `crossTimezone` 判定 |
| `calendarRule.status` | `'unsupported'` → 不可比（`calendar_rule_mismatch`） |
| `calendarRule.value` | 两侧必须同为 `'gregorian'` |
| `calendarRule.source` | **仅回显**，不参与判比（`default` 与 `explicit` 的 gregorian 等价） |

**禁止**：在比较器内重新解析 IANA 名称、重新判断缺省值 —— 那是 I0 的职责。

---

## 2. `interval_constructible` 与 `normalized` 的正确语义（问题 2）

### 2.1 源码事实

`core/timewindow.js` 实际实现：

```js
normalized: n1 && n4          // W7
normalized: true, n1: true, n4: true   // W5 / W8
```

**即：当前实现是 N1 ∧ N4，不是 N1–N4。** 原稿写"N1–N4"与源码不符，本稿以源码为准（正式语义仍待规范原文核实，见 §8 Q5）。

### 2.2 三层语义（不得互相替代）

| 字段 | 回答的问题 | 影响可比较性？ |
|---|---|---|
| `interval_constructible` | 候选集合是否非空（`|C| ≥ 1`） | **是（硬门槛）** |
| `precision` | 边界表达精度 | **是**（null → 不可比） |
| `normalized` | 是否满足归一化条件（N1∧N4） | **否** |

### 2.3 删除的错误推论

**原稿写"`normalized=false` ⇒ 多候选"—— 这是错的，本稿删除。**

正确说法：

```
是否多候选  ⟺  candidates.length > 1        ← 只看候选数
normalized=false 可能来自多种原因（N1 不满足 / N4 不满足），与候选个数无必然关系
```

反例（证明原推论不成立）：

| 情形 | candidates.length | normalized | 说明 |
|---|---|---|---|
| W8「昨天」 | 1 | **true** | 单候选且 N4 满足 |
| W7「三点到四点」 | 3 | false | 多候选，N1 不满足 |
| 假设某表达 | 1 | **false** | 单候选但 daypart 无法消歧（N4 不满足）→ **单候选也可以 normalized=false** |

**结论**：`normalized` **不参与**窗口几何比较；**也不得**用来推断候选个数。

---

## 3. DST fold 无法从当前候选结构识别（问题 3）

### 3.1 源码事实

`candidates` 实际只有：

```js
{ startMs, endMs }
```

**没有当地墙钟时间（localStart/localEnd），也没有 UTC 偏移。**

### 3.2 因此产生的结论

**`compareWindows` 无法仅凭两个绝对毫秒判断"这两个候选是不是 DST fold 的两个解释"。**
任何尝试都是猜测。

**能力缺口 G-C1（记录，不在本轮实现）**：
> `parseWindow` 需在候选上提供 `provenance:{localStart,localEnd,startOffsetMinutes,endOffsetMinutes}`，
> 或在结果顶层提供 `dstFold:boolean`。

### 3.3 本稿的处理（不猜）

| 情形 | compareWindows 行为 |
|---|---|
| 侧未提供 `candidateProvenance` / `dstFold` | 输出 `dstFold: 'unavailable'`（**三值，不是 false**） |
| 侧提供 `dstFold` | 原样回显 |
| 侧提供 provenance | 由 provenance 自行判定（同墙钟不同偏移 → true） |

**禁止**：缺信息时输出 `dstFold:false`（那等于断言"没有 fold"，属伪造）。

**但 fold 候选本身仍全部参与比较** —— 这一点不变：候选数 N 就比 N×M 组合。

---

## 4. 集合级结论：从"族"改为"多维聚合矩阵"（问题 4）

### 4.1 为什么废弃 `consistentFamily`

原稿把 `equal/contains/contained_by/overlap` 归为 `touching` 后称"方向一致"——
**这是错的**：`contains`（左含右）与 `contained_by`（右含左）方向**相反**，只因交集非空被归为一类。

### 4.2 五个独立判断维度

| 维度 | 定义（对单对区间） |
|---|---|
| **D1 有非空交集** | `a1 < b2 && b1 < a2` |
| **D2 左含右** | `a1 <= b1 && a2 >= b2` |
| **D3 右含左** | `b1 <= a1 && b2 >= a2` |
| **D4 完全相等** | `a1 === b1 && a2 === b2` |
| **D5 仅端点相接** | `a2 === b1 \|\| b2 === a1` |

单对关系 `relation` 仍是六值（equal / contains / contained_by / overlap / adjacent / disjoint），**保持不变**。

### 4.3 每个维度单独聚合

```js
dimensions = {
  hasIntersection:   'always_true' | 'always_false' | 'candidate_dependent',
  leftContainsRight: 'always_true' | 'always_false' | 'candidate_dependent',
  rightContainsLeft: 'always_true' | 'always_false' | 'candidate_dependent',
  exactlyEqual:      'always_true' | 'always_false' | 'candidate_dependent',
  touchesAtEndpoint: 'always_true' | 'always_false' | 'candidate_dependent',
}
```

### 4.4 `setRelation` 的重新定义（不再依赖"族"）

| setRelation | 判定 |
|---|---|
| `uniform` | 所有候选对的 `relation` **完全相同** |
| `consistent` | `relation` 不同，但**五个维度中没有任何一个出现 `candidate_dependent`** … 且 `hasIntersection` 一致 |
| `conflicting` | **存在某维度为 `candidate_dependent`**，且该维度是**结论性维度**（D1 或 D4） |
| `insufficient` | 输入不满足比较条件（`windowsComparable=false`） |

**新增关键字段 `intersectionStatus`**（按您裁决，替代 `strongestCommon`）：

```js
intersectionStatus: 'always_non_empty' | 'always_empty' | 'candidate_dependent'
```

| 候选对关系组合 | intersectionStatus |
|---|---|
| 全为 overlap / contains / equal | `always_non_empty` |
| 全为 adjacent / disjoint | `always_empty` |
| 同时出现 overlap 与 disjoint | **`candidate_dependent`** |

**`relationCounts` 必须保留**，不得只给汇总。

---

## 5. 全量 pairs 的资源边界（问题 5）

### 5.1 原则

**全量证据是契约**：不得先算部分、再冒充完整矩阵；不得为省输出而静默抽样。

### 5.2 工程约束（在**输入校验阶段**处理）

```js
const MAX_CANDIDATES_PER_SIDE = 32;      // 单侧上限（设计值，待批准）
const MAX_PAIRS = 1024;                  // 组合上限（设计值，待批准）
```

| 情形 | 行为 |
|---|---|
| `left.length > 32` 或 `right.length > 32` | **不可比**，`notComparableReason='candidate_count_exceeds_limit'` |
| `left.length * right.length > 1024` | **不可比**，`notComparableReason='candidate_product_exceeds_limit'` |
| 未超限 | 输出**全部** pairs |

**即：超限在"比较前"拒绝，绝不"算一半再报 conflict"。**

> `candidate_count_exceeds_limit` / `candidate_product_exceeds_limit` 是**比较器局部原因码**，
> 不进 `UNCERTAIN_REASON`；是否允许新增仍需批准（见 §8 Q6）。

### 5.3 上限依据

当前解析器单侧候选最大为 3（W7 双钟点 2×2 去倒置后为 3；fold 双候选最多 6）。
32/1024 留有充裕余量，同时防止未来表达式族膨胀导致组合爆炸。

---

## 6. 算法不变量与反例证明（您要求新增的一节）

> 每条不变量都配"违反它会怎样"的反例，证明该约束不是形式条款。

### I1 任何候选组合都不能被遗漏

**不变量**：`pairs.length === left.candidates.length × right.candidates.length`。

**反例**：`left` 有 3 候选、`right` 有 2 候选。
若只比对"第一个候选"，当 `(0,0)=overlap` 而 `(2,1)=disjoint` 时，
输出会漏掉唯一能证明"两边可能不重叠"的证据 → 下游矛盾判定永远看不到冲突。

### I2 不同候选组合的关系不能被多数投票覆盖

**不变量**：禁止出现"取多数关系"的字段（如 `dominantRelation`）；只允许 `relationCounts` + 维度聚合。

**反例**：3×2 组合中 5 对 `overlap`、1 对 `disjoint`。
多数投票会输出 `overlap`，而事实是"存在一组候选与另侧完全不重叠"→ 该信息被销毁，
后续 `counted` 会错误地认为时间条件成立。

### I3 `normalized=false` 不会自动变成不可比较

**不变量**：`windowsComparable` 的 5 个条件里**不含** `normalized`。

**反例**：「下午三点到四点」`normalized=false`（3 候选）。
若据此判不可比，则所有 W7 表达永远无法参与时间判定 → 切片 D/E 对多候选完全失效。

### I4 `adjacent` 不会被误判为 `overlap`

**不变量**：`a2 === b1` 或 `b2 === a1` ⇒ `adjacent`，且 **D1 hasIntersection=false**。

**反例**：`[10:00,11:00)` 与 `[11:00,12:00)`。
若用闭区间判断（`a2 >= b1`），会被判 `overlap` → 制造"11:00 这一点同时属于两边"的伪交集。

### I5 跨时区比较使用绝对时间

**不变量**：比较只用 `startMs/endMs`（UTC 毫秒），**不得**用当地墙钟分量。

**反例**：`Asia/Shanghai [今天 00:00, 次日 00:00)` = `2026-03-04T16:00Z …`
若按当地墙钟比较（`00:00` vs `00:00`），会与 `UTC [今天 00:00, …)` 误判为 `equal`。

### I6 DST fold 不会隐式择一

**不变量**：fold 产生的每个候选都进入 `pairs`；`dstFold` 只做标记，**不用于过滤**。

**反例**：美东 2026-11-01 01:00 重复 → 2 个候选（EDT/EST 各一）。
若只取其中一个，另一半时间里真实发生的重叠/分离关系会被永久丢失。

### I7 不可比较不会伪装成 `disjoint`

**不变量**：`windowsComparable=false` 时 `relation===null` 且 `pairs===[]`（或仅诊断信息）。

**反例**：缺 timezone 时若返回 `disjoint`，下游会把它当作"时间上确实不重叠"的证据，
从而错误地判 `irrelevant` —— 而事实是**根本不知道**。

### I8 所有集合级结论都能追溯到原始候选对

**不变量**：`setRelation` / `intersectionStatus` / `dimensions` 任一非 null 时，
`pairs` 必须非空且与候选笛卡尔积等长；每个 pair 携带两侧绝对区间。

**反例**：只输出 `intersectionStatus='always_non_empty'` 而不给 pairs，
审计方无法验证该结论是否由 1 对还是 6 对推得，也无法发现漏对。

---

## 7. 与原稿的差异（原稿保留，未覆盖）

| 项 | 原稿 v1 | 本稿 v2 |
|---|---|---|
| timezone/calendarRule 输入 | `string \| null` | **I0 状态对象** |
| normalized 与多候选 | "`normalized=false` ⇒ 多候选" | **删除；只看 `candidates.length`** |
| normalized 语义 | "N1–N4" | **N1 ∧ N4（按源码）** |
| 集合级结论 | `consistentFamily` | **五维聚合矩阵 + `intersectionStatus`** |
| DST fold | 要求比较器识别 | **标 `'unavailable'`，不猜；记缺口 G-C1** |
| 全量 pairs | 无边界 | **输入阶段上限 32/1024** |
| 追溯字段 | 无 referenceNowMs | **两侧 referenceNowMs + `referenceTimeDifferent`** |

---

## 8. Q1–Q4 的重新回答（按您的裁决）

| # | 裁决 | 本稿落地 |
|---|---|---|
| **Q1** | `adjacent` 归入 `apart`，但**保留独立关系** | §4.2 六值不变；D1 判定为 false；`intersectionStatus` 归 `always_empty` |
| **Q2** | 不采用 `strongestCommon`，改为 **`intersectionStatus`** | §4.4 完整落地，三值枚举 |
| **Q3** | 不强制两侧 now 相同，但**必须保留** | §1.2 增 `referenceNowMs`；`flags.referenceTimeDifferent` 由两侧值比较得出，**不得由比较器推断** |
| **Q4** | `month` 纳入精度序，但**不得声称解析器支持** | 见 §9 精度表：`month` 标注「比较器支持 / 解析器当前不产出」 |

### 新增待裁决问题

| # | 问题 | 我的建议 |
|---|---|---|
| **Q5** | `normalized` 的正式语义是 N1∧N4 还是 N1–N4？源码是前者，规范原文未核 | 以源码为准，待规范核实后统一 |
| **Q6** | 是否允许 `compareWindows` 使用**局部**原因码（`candidate_count_exceeds_limit` 等）而不进 `UNCERTAIN_REASON`？ | 允许（它们是比较器内部诊断，不改变三态语义） |
| **Q7** | `MAX_CANDIDATES_PER_SIDE=32` / `MAX_PAIRS=1024` 是否可接受？ | 可接受（当前实际最大 6） |

---

## 9. 精度序（Q4 落地）

| precision | coarseness | 比较器支持 | 解析器当前产出 |
|---|---|---|---|
| `minute` | 1 | ✅ | ❌（未产出） |
| `hour` | 2 | ✅ | ✅（W7） |
| `date` | 3 | ✅ | ✅（W5/W8） |
| `month` | 4 | ✅（**仅序参**） | ❌（未产出） |

**注意**：`month` 进序**不等于**支持月窗解析；两者必须分开陈述。

---

## 10. 职责边界（守死）

| 层 | 职责 |
|---|---|
| `timewindow.js` | 表达式 → 候选区间 + 三层字段 |
| `contract.js` | 输入规范化 |
| **`compareWindows`** | **只描述区间关系与关系稳定性** |
| 切片 D | 矛盾判定（未设计） |
| 切片 E | `counted` 六条件（未设计） |

**`compareWindows` 不得输出** `decision_state` / `reason` / `counted` / 任何"矛盾"结论。

---

## 11. 本轮未做 / 未验证

**未做**：未改任何源码、判据、fixture、schema；未推进 D/E；未新增正式原因码。

**未验证**：
- 规范原文未在本仓，条款号语义未逐条核对（尤其 `normalized` 的 N1–N4 与 `month` 限制）；
- `parseWindow` 是否**应当**提供 `provenance`（属切片 A 扩展，需单独授权）；
- 资源上限 32/1024 的实际充足性（仅按当前最大候选数 6 估算）。
