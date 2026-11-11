# 切片 C 设计稿：`compareWindows`（C-DESIGN-01）

状态：**设计阶段，未改任何源码**。
授权包：C-DESIGN-01（只允许新增/修改 `docs/`）。
依据：`core/timewindow.js`（A/B 切片实际实现）、`core/contract.js`（I0）、§9.1 / §9.2 / §9.7 / §11.1① / §12.1 / §13.1 / §13.3 / §13.8（条款号取自判据 `design_ref`）。

> **本稿只回答"应该怎么比较"，不实现、不接线、不新增原因码。**

---

## 0. 一句话结论

`compareWindows` 比较的是**两侧候选区间的集合**，不是某一对区间；
输出必须能表达"所有组合一致 / 部分一致 / 冲突 / 信息不足"四种情形，
**不得为输出一个 `overlap` 而任意挑选一组候选**。

---

## 1. 十个必答问题（逐条）

### ① 窗口比较需要哪些输入？

```js
compareWindows(left, right) 的每一侧（side）需：
{
  candidates: [{startMs, endMs}],     // 来自 parseWindow；可能 0/1/N 个
  interval_constructible: boolean,     // 第一层：是否构造出 ≥1 个候选
  precision: {left, right, aggregate} | null,   // 第二层：边界表达精度
  normalized: boolean,                 // 第三层：N1–N4
  timezone: string | null,             // 有效时区（A-1 后 W5/W7/W8 必填）
  calendarRule: 'gregorian' | null,
  raw: string,                         // 原始表达（可追溯）
  status: string,                      // ok / timezone_missing / timezone_invalid / family_not_implemented / …
}
```

**必需**：`candidates`、`interval_constructible`、`precision`、`timezone`、`calendarRule`。
**用于追溯**：`raw`、`status`。
**不参与比较**：`normalized`（它是三态判定的输入，不是比较的输入；见 ②）。

---

### ② `interval_constructible` 与 `normalized` 如何影响可比较性？

| 字段 | 是否影响"可比较" | 理由 |
|---|---|---|
| `interval_constructible` | **是**（硬门槛） | 没有候选区间就没有比较对象 → `not_comparable: candidate_unavailable` |
| `normalized` | **否**（不影响可比较性） | 归一化是"能否得出权威单值区间"，而比较只需要**候选集合**；多候选恰恰是可比较的（只是结果可能不确定） |

**关键区分（本设计最重要的一条）**：

```
interval_constructible=false → 连比较对象都没有 → 不可比较
interval_constructible=true 且 normalized=false → 有多个候选 → **可以比较，但结果是集合级/可能不确定**
```

**禁止**：把 `normalized=false` 当成"不可比较"。否则多候选场景永远无法进入矛盾判定（切片 D 会直接失效）。

---

### ③ 两侧 precision 不一致时如何比较？

`precision` 只能由**边界表达**决定（§13.8 明确禁止由跨度推导）。

粗粒度序（`coarseness`，数越大越粗）：

| precision | coarseness |
|---|---|
| `minute` | 1 |
| `hour` | 2 |
| `date` | 3 |
| `month` | 4 |

规则：

| 情形 | 处理 |
|---|---|
| 任一侧 `precision === null` | **不可比较**（`precision_unavailable`） |
| 两侧 `aggregate` 相同 | 正常比较，`precisionMismatch:false` |
| 两侧不同 | **可比较**，但 `precisionMismatch:true`，且关系必须标 `coarse`（取两侧粗者） |
| 一侧 `date` 一侧 `hour` 且判定为 `overlap` | 记为 `overlap@coarse(date)` —— **不得**说成"精确重叠" |
| 任一侧含 `month`（当前实现未产出） | 预留；若出现则 `unsupported_precision` |

**禁止**：为了"看起来精确"而把 `date` 提升成 `hour`，或反之把 `hour` 降成 `date` 后**丢弃**精度差异。

---

### ④ 两个窗口跨时区时如何处理？

| 情形 | 处理 |
|---|---|
| 两侧 `timezone` 均有效且相同 | 正常比较 |
| 两侧 `timezone` 均有效但不同 | **可比较**：候选已是绝对毫秒（UTC 时间轴），直接比较；输出 `crossTimezone:true` 与两侧 timezone |
| 任一侧 `timezone` 缺失/非法 | **不可比较**（`timezone_missing` / `timezone_invalid`） |
| 两侧 `calendarRule` 不同 | **不可比较**（`calendar_rule_mismatch`）—— 不同历法的"周/月"边界不同构 |
| 一侧 `calendarRule` 为 `gregorian`、另一侧缺省视为 `gregorian` | 可比较（I0 已规定缺省=`gregorian` 且标记 `source:'default'`） |

**注意**：跨时区**不是**不可比较，而是"比较结果需要标注上下文"。
真正的不可比较只来自：缺时区、非法时区、历法不一致。

---

### ⑤ DST gap/fold 产生的多候选区间如何比较？

- **gap（不存在的当地时刻）**：`parseWindow` 已把该组合剔除；若因此候选为 0 → `interval_constructible=false` → 不可比较（`candidate_unavailable`）。
- **fold（重复的当地时刻）**：`parseWindow` 会保留**两个**候选（对应两个偏移量）。比较时**两个都参与**，作为候选集合的成员。
- 输出须标 `dstFold:true`（任一侧出现"同一当地墙钟、不同 UTC 偏移"的候选对时）。

**禁止**：只取 fold 的其中一个候选做比较（那等于隐式择一）。

---

### ⑥ 两侧候选存在多种可能关系时，如何表达不确定性？

**核心：关系不是单值，而是"候选对关系矩阵"的汇总。**

```
对 left.candidates × right.candidates 的每个组合 (i,j) 计算单对关系 r_ij
→ 得到关系集合 R = { r_ij }
```

汇总为四种**集合级结论**：

| 集合级结论 | 判据 | 语义 |
|---|---|---|
| `uniform` | R 中所有元素相同 | 无论选哪组候选，关系都一样 |
| `consistent` | R 中所有元素属于**同一相容族**（见 §3），但不同 | 关系方向一致，仅细节不同 |
| `conflicting` | R 中同时存在"相容族"内与**与之矛盾**的关系（典型：既有 overlap 又有 disjoint） | **不同候选给出相反结论** |
| `insufficient` | 任一侧不可比较 | 信息不足 |

**`conflicting` 是最重要的输出**：它正是"切片 D 矛盾判定"要消费的信号。
若只输出 `overlap`，则 `conflicting` 信息被销毁 —— **这是本设计明确禁止的做法**。

---

### ⑦ 如何区分包含、相交、相邻、分离、完全相同？

对单对区间 `[a1,a2)` 与 `[b1,b2)`（半开区间）：

| 关系 | 定义 |
|---|---|
| `equal` | `a1 === b1 && a2 === b2` |
| `contains` | `a1 <= b1 && a2 >= b2`（且非 equal） |
| `contained_by` | 反之 |
| `overlap` | `a1 < b2 && b1 < a2`（有非空交集，且非包含/相等） |
| `adjacent` | `a2 === b1 \|\| b2 === a1`（仅端点相接，交集为空） |
| `disjoint` | 交集为空且不相邻 |
| `unknown` | 输入不完整（仅当上游给出不可比信号时出现） |

**半开区间语义**：`[start, end)` ⇒ `a2 === b1` 视为 `adjacent`（不重叠）。这与 W5/W7/W8 的构造一致。

---

### ⑧ `windowsComparable` 的权威定义

```js
windowsComparable === true  ⟺  以下全部成立：
  1) 两侧 interval_constructible === true（候选非空）
  2) 两侧 precision !== null 且 aggregate 在支持集合内
  3) 两侧 timezone 有效（status 为 ok）
  4) 两侧 calendarRule 兼容（同为 gregorian）
  5) 两侧候选数组非空且每个候选 startMs < endMs
```

**只由第 1–5 条决定，不由"结果好不好看"决定。**
`windowsComparable=false` 时**必须**给出 `notComparableReason`（枚举，见 §4），
**不得**返回 `disjoint` 或任何具体关系来代替。

---

### ⑨ 哪些输入必须返回不可比较，而不是猜测？

| 编号 | 情形 | `notComparableReason` |
|---|---|---|
| N1 | 任一侧 `interval_constructible=false` | `candidate_unavailable` |
| N2 | 任一侧 `precision=null` | `precision_unavailable` |
| N3 | 任一侧 `timezone` 缺失 | `timezone_missing` |
| N4 | 任一侧 `timezone` 非法 | `timezone_invalid` |
| N5 | 两侧 `calendarRule` 不同 | `calendar_rule_mismatch` |
| N6 | 任一侧 `precision.aggregate` 不在支持集合 | `unsupported_precision` |
| N7 | 候选数组存在 `startMs >= endMs`（空/倒置区间） | `invalid_interval` |

**刻意不列入不可比**（否则过度保守）：
- `normalized=false`（多候选）→ 可比较，结果可能是 `consistent` / `conflicting`；
- 跨时区 → 可比较，标 `crossTimezone`；
- 精度不同 → 可比较，标 `precisionMismatch` + `coarse`。

---

### ⑩ 如何保证结果可追溯到原始窗口与候选区间？

输出必须自带**证据指针**，不得只给结论：

```js
{
  windowsComparable: boolean,
  notComparableReason: string | null,
  setRelation: 'uniform' | 'consistent' | 'conflicting' | 'insufficient',
  relation: string | null,            // setRelation==='uniform' 时为该唯一关系，否则 null
  consistentFamily: string | null,    // setRelation==='consistent' 时的相容族名
  pairs: [                            // **全量**组合，不省略
    { leftIndex:i, rightIndex:j, relation:'overlap', overlapMs: 3600000,
      left:{startMs,endMs}, right:{startMs,endMs} }
  ],
  relationCounts: { equal:0, contains:0, contained_by:0, overlap:3, adjacent:0, disjoint:0 },
  left:  { raw, timezone, calendarRule, precision, interval_constructible, candidateCount },
  right: { raw, timezone, calendarRule, precision, interval_constructible, candidateCount },
  flags: { crossTimezone, precisionMismatch, coarsePrecision, dstFold }
}
```

**可追溯性要求**：
- `pairs` 必须覆盖 `candidateCount_left × candidateCount_right` **全部**组合；
- 每个 pair 携带两侧区间的绝对毫秒；
- 两侧原始表达、时区、精度、候选数都要回显 —— 便于人审"结论从哪来"。

---

## 2. 算法步骤（伪代码，非实现）

```
compareWindows(left, right):
  1. 校验两侧输入 → 任一命中 N1–N7 ⇒ return { windowsComparable:false, setRelation:'insufficient', notComparableReason }
  2. coarseness = max(coarse(left.precision.aggregate), coarse(right.precision.aggregate))
     flags.precisionMismatch = left.precision.aggregate !== right.precision.aggregate
     flags.crossTimezone   = left.timezone !== right.timezone
  3. pairs = []
     for i in left.candidates: for j in right.candidates:
        r = relationOf(left[i], right[j])      // §1⑦
        pairs.push({i,j,r,overlapMs})
  4. R = distinct(pairs.r)
  5. if |R| == 1                       → setRelation='uniform', relation=R[0]
     else if 同一相容族(R)              → setRelation='consistent', consistentFamily=familyOf(R)
     else                              → setRelation='conflicting'
  6. flags.dstFold = 任一侧存在"同墙钟不同偏移"的候选对
  7. return { windowsComparable:true, setRelation, relation, consistentFamily, pairs, relationCounts, left, right, flags }
```

---

## 3. 相容族定义（决定 `consistent` vs `conflicting`）

| 族 | 成员 | 语义 |
|---|---|---|
| `touching` | `equal`, `contains`, `contained_by`, `overlap` | **有非空交集** |
| `apart` | `adjacent`, `disjoint` | **交集为空** |
| `identical` | `equal` | 完全相同 |

判定：

- `R ⊆ touching` 或 `R ⊆ apart` → **consistent**（同一族）
- `R ⊄ 任一单族`（如同时含 `overlap` 与 `disjoint`）→ **conflicting**

**依据**：矛盾判定的本质是"能否同时成立"。同一族内不同关系仍是"可共存的不精确描述"；跨族则意味着**候选集合给出相反结论**。

---

## 4. 输出契约（正式字段表）

| 字段 | 类型 | 必有 | 说明 |
|---|---|---|---|
| `windowsComparable` | boolean | ✅ | §1⑧ 定义 |
| `notComparableReason` | string\|null | ✅ | 仅当 false 时非 null，取值见 §1⑨ |
| `setRelation` | enum | ✅ | uniform / consistent / conflicting / insufficient |
| `relation` | string\|null | ✅ | 仅 uniform 时非 null |
| `consistentFamily` | string\|null | ✅ | 仅 consistent 时非 null |
| `pairs` | array | ✅ | 全量组合 |
| `relationCounts` | object | ✅ | 六种关系的计数 |
| `left` / `right` | object | ✅ | 回显 §1① 的追溯字段 |
| `flags` | object | ✅ | crossTimezone / precisionMismatch / coarsePrecision / dstFold |

**不引入**：`decision_state`、`reason`、`counted` —— 比较结果**不得**直接产出三态结论（那是切片 D/E 的职责）。

---

## 5. 测试矩阵（设计目标，未实施）

| 维度 | 取值 |
|---|---|
| 关系 | equal / contains / contained_by / overlap / adjacent / disjoint |
| 候选数 | 1×1、1×N、N×1、N×M（N,M ∈ {2,3}） |
| 集合级结论 | uniform / consistent / conflicting / insufficient |
| 精度 | 同精度、date×hour、hour×date、任一 null |
| 时区 | 同区、跨区、缺失、非法 |
| DST | 春季 gap（候选被剔除）、秋季 fold（双候选） |
| 历法 | 同为 gregorian、缺省 gregorian、不一致 |
| 边界 | 端点相接（adjacent）、零长区间（invalid）、完全相同（equal） |

**必测的"反糊弄"用例**：
1. 候选 3×2，其中**仅一对** `disjoint`、其余 `overlap` → 必须 `conflicting`，**不得**输出 `overlap`；
2. `normalized=false` 但 `ic=true` → 必须 `windowsComparable=true`；
3. 精度 `date × hour` 且判 `overlap` → 必须带 `coarse` 标记；
4. 跨时区 → 必须 `crossTimezone=true` 且仍给出关系；
5. 缺 timezone → 必须 `notComparableReason='timezone_missing'`，**不得**给 `disjoint`。

---

## 6. 与已有切片的兼容性

| 已有能力 | 兼容性 |
|---|---|
| A 切片（W7/W8 候选构造） | 直接消费 `candidates`；`dstFold` 依据其 fold 双候选 |
| B 切片（W5 周窗） | 直接消费；`precision=date` 参与 coarse 计算 |
| I0（`normalizeContract`） | 只提供 timezone/calendarRule 的**状态**；`compareWindows` 只读状态，不重复校验 |
| I2/I2b（逐 ref completeness） | **无关**——比较不消费 completeness；矛盾判定（切片 D）才需要 |

---

## 7. 设计目标 vs 已实现能力（明确区分）

| 项 | 状态 |
|---|---|
| 候选区间构造（W5/W7/W8） | **已实现**（A/B 切片） |
| 契约规范化（timezone/calendarRule） | **已实现**（I0） |
| **`compareWindows` 本体** | **本稿=设计；未实现** |
| 多候选集合级结论（uniform/consistent/conflicting） | **设计** |
| 精确/粗粒度比较（precision） | **设计** |
| 矛盾判定（切片 D） | **未设计、未实现** |
| `counted` 六条件（切片 E） | **未设计、未实现** |

---

## 8. 开放问题（需所有者裁决，我不擅自定）

| # | 问题 | 我的建议 |
|---|---|---|
| Q1 | `adjacent` 是否应归入 `apart` 族（交集为空）还是单独一族？ | 归 `apart`（半开区间语义下确实无交集） |
| Q2 | `consistent` 时是否需要在 `relationCounts` 之外再给"最强公共结论"（如交集非空）？ | **需要**，否则 `consistent` 对下游信息量不足；建议加 `strongestCommon` 字段 |
| Q3 | 跨时区比较是否要求两侧 `now` 相同？ | 不要求——候选已是绝对毫秒；但输出应回显两侧 `now`（当前 `parseWindow` 未返回，需补） |
| Q4 | `precision` 的 `month` 级是否现在就进 `coarseness` 表？ | 进表但标"当前实现不产出" |

**在 Q1–Q4 裁决前，本稿的 §3 相容族与 §4 契约按"我的建议"写成草案，不视为最终契约。**
