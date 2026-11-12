# 切片 C 设计稿 v4：接口契约收口（C-DESIGN-04）

状态：**文档收口，未改任何源码**。授权：C-DESIGN-04（仅 `docs/`）。
基线：`docs/切片C设计-compareWindows-v3.md`（**保留未覆盖**）。本文件只补五项，不推翻 v3。

标注沿用 v3：`[源码]` 事实 / `[设计]` 要求 / `[待核]` 规范原文依赖。

---

## 收口 1：`consistent` 的语义边界（仅代表交集状态稳定）

### 1.1 正式定义

```
consistent ⟺ windowsComparable === true
          且 非 uniform（relationCounts 中无一关系计数等于 pairs.length）
          且 intersectionStatus !== 'candidate_dependent'
```

### 1.2 它**不**表示什么（必须写进接口注释）

| `consistent` **表示** | `consistent` **不表示** |
|---|---|
| 所有候选对的**交集状态一致**（要么全部有非空交集，要么全部无） | ❌ 所有 `relation` 相同 |
| — | ❌ 包含方向一致（`contains` 与 `contained_by` 混合也属此标签） |
| — | ❌ 端点相接情况一致（`adjacent` 与 `disjoint` 混合也属此标签） |

### 1.3 反例（证明该标签不可用于判断方向）

| 候选对 | relation | 交集 | 结果 |
|---|---|---|---|
| P1 | `contains` | 非空 | — |
| P2 | `contained_by` | 非空 | — |
| **聚合** | 不同 | `always_non_empty` | **`consistent` + `directionVarying=true`** |

| 候选对 | relation | 交集 | 结果 |
|---|---|---|---|
| P1 | `adjacent` | 空 | — |
| P2 | `disjoint` | 空 | — |
| **聚合** | 不同 | `always_empty` | **`consistent` + `directionVarying=false`** |

**两例都叫 `consistent`，但含义完全不同。** 这就是为什么它**非权威**、下游只许读 `dimensions` / `intersectionStatus`。

### 1.4 关于改名的说明

您提出可改名为 `intersection_stable`，但不强制。本稿**不改名**，理由是：
`setRelation` 已降级为非权威标签，改名会与 v1/v2/v3 的术语断档，反而增加审计成本；
改为在字段旁附**明确注释**，并在文档中反复声明其限度（本节即为该声明）。

若您后续仍希望改名，属纯命名变更，可随时执行，不影响算法。

---

## 收口 2：`intersectionStatus` 必须**直接映射** `dimensions.hasIntersection`

### 2.1 硬规则

**禁止为 `intersectionStatus` 另写一套独立算法。** 它是纯映射：

| `dimensions.hasIntersection` | `intersectionStatus` |
|---|---|
| `always_true` | `always_non_empty` |
| `always_false` | `always_empty` |
| `candidate_dependent` | `candidate_dependent` |
| `unavailable` | `unavailable` |

### 2.2 为什么必须映射而非重算

两个字段若各自实现，会在边界输入下产生**互相矛盾**的输出（例如：`hasIntersection=always_true` 而
`intersectionStatus=always_empty`），下游无法判断该信哪个。

**实现形式要求**（设计层，不写具体代码）：

```js
// 允许
intersectionStatus = MAP[dimensions.hasIntersection]
// 禁止
intersectionStatus = computeIntersectionStatus(pairs)   // 第二套算法
```

### 2.3 一致性不变量（新增 I10）

> **I10**：`intersectionStatus` 与 `dimensions.hasIntersection` 必须始终满足 §2.1 的映射关系。

**反例**：若两者分头实现，当 `pairs` 只含一对 `adjacent` 时，可能出现
`dimensions.hasIntersection='always_false'` 而 `intersectionStatus='always_non_empty'`（把"端点相接"误当交集），
下游据后者判"时间重叠成立" → 与 `relation=adjacent` 直接冲突。

---

## 收口 3：必须保留两侧**完整** `precision`

### 3.1 输出结构（设计建议，字段名可调）

```js
precision: {
  left:  { left: 'hour', right: 'hour', aggregate: 'hour' },   // 原样透传，不裁剪
  right: { left: 'date', right: 'date', aggregate: 'date' },
  different: true
}
```

### 3.2 硬约束

| 约束 | 说明 |
|---|---|
| 两侧**原始** `precision` 对象必须完整保留 | 不得只留 `aggregate`，也不得只留汇总值 |
| `different` = `left.aggregate !== right.aggregate` | 纯派生字段，供快速判断 |
| **禁止**因精度不同而对候选区间做**扩张或收缩** | 比较的是绝对区间几何关系；精度只影响"结论的粗糙度标记"，不改变区间本身 |

### 3.3 为什么要保留 `left/right` 的**两侧边界**精度

`precision:{left,right,aggregate}` 里的 `left/right` 是**该窗口自身左右边界的精度**（可能不对称，如"某月15日到月底"）。
只保留 `aggregate` 会丢掉"哪一端更粗"的信息，而这对判断"结论在哪个方向不精确"是必要的。

---

## 收口 4：候选时间戳的**整数毫秒**契约 + 不可比原因的**确定性**处理

### 4.1 时间戳契约

```js
validTimestamp(ms) = Number.isSafeInteger(ms)
```

| 值类型 | 处理 |
|---|---|
| 安全整数 | ✅ 合法 |
| 小数（如 `1.5`） | ❌ `invalid_interval`（当前阶段不支持亚毫秒） |
| `NaN` / `±Infinity` | ❌ `invalid_interval` |
| 超出 `Number.MAX_SAFE_INTEGER` | ❌ `invalid_interval` |

**理由**：`Number.isFinite` 放行小数与超范围值；而毫秒时间戳在当前实现（`parseWindow` 由 `Date.UTC`/`localToUtc` 产出）**必然是整数**。
若未来允许亚毫秒，需**单独**定义精度与比较规则（`[待核]`，不在本稿）。

`validCandidates` 相应修订：

```js
validCandidates(c) =
  Array.isArray(c) && c.length > 0 &&
  c.every(x => x != null &&
    Number.isSafeInteger(x.startMs) && Number.isSafeInteger(x.endMs) &&
    x.startMs < x.endMs)
```

### 4.2 不可比原因：采用**数组**（完整记录），并给确定性优先级

您给了两个方案，我采用**数组为主 + 首个原因为辅**：

```js
notComparableReasons: string[]      // 全部失败条件，按优先级排序
notComparableReason:  string|null   // = reasons[0]，仅供日志/快速判读
```

#### 确定性优先级（数组顺序即此序）

| 序 | 原因码 | 含义 |
|---|---|---|
| 1 | `inconsistent_input` | `interval_constructible` 与 `candidates` 自相矛盾 |
| 2 | `invalid_interval` | 候选含非法时间戳或 `start >= end` |
| 3 | `candidate_count_exceeds_limit` | 单侧候选数 > 32 |
| 4 | `candidate_product_exceeds_limit` | 组合数 > 1024 |
| 5 | `timezone_missing` | 任一侧 `timezone.status==='missing'` |
| 6 | `timezone_invalid` | 任一侧 `timezone.status==='invalid'` |
| 7 | `calendar_rule_mismatch` | 任一侧 `calendarRuleUsable=false` |
| 8 | `precision_unavailable` | 任一侧 `precision==null` |
| 9 | `unsupported_precision` | `aggregate` 不在支持集合 |

**规则**：
- 数组必须**收集全部**命中项（不是遇到第一个就返回）；
- 但**只要命中任意一项，就不得生成任何 `pairs`**（不得"算一部分再报"）；
- `notComparableReason` 取数组首个，**不得**用它替代完整数组。

**为什么用数组**：符合可追溯原则，避免"一个错误覆盖另一个"。
例如同时缺时区且超限时，若只报 `timezone_missing`，实现者会以为"补时区就好"，而超限问题被掩盖。

### 4.3 `calendarRuleUsable` 按您裁决收紧

```js
calendarRuleUsable(cr) =
  cr != null &&
  (cr.status === 'ok' || cr.status === 'missing') &&
  cr.value === 'gregorian'
```

| 情形 | status | value | 可用 |
|---|---|---|---|
| 显式 gregorian | ok | gregorian | ✅ |
| 缺省（I0 默认） | missing | gregorian | ✅ |
| 不支持 | unsupported | null | ❌ |
| 未知状态（未来新增） | 其他 | — | ❌（不会因 `!== 'unsupported'` 意外通过） |

---

## 收口 5：provenance 增加**候选级** fold 诊断 + 修正 fold 反例描述

### 5.1 候选元数据结构（Q9 已批准内嵌）

```js
candidates: [{
  startMs, endMs,
  provenance: {
    localStart:          'YYYY-MM-DDTHH:mm',   // 当地墙钟
    localEnd:            'YYYY-MM-DDTHH:mm',
    startOffsetMinutes:  number,                // 该端点的 UTC 偏移（分钟）
    endOffsetMinutes:    number,
    dstFold:             true | false | null    // ← 新增：候选级 fold 诊断
  }
}]
```

### 5.2 `dstFold` 三值语义（候选级，非顶层）

| 值 | 含义 |
|---|---|
| `true` | 该候选属于 DST fold 的歧义解释之一 |
| `false` | 解析器**明确确认**该候选不属于 fold |
| `null` / 缺失 | 解析器未提供该诊断 → 对外表现为 `unavailable` |

**责任分工（不可颠倒）**：
- **产生**者为 `parseWindow`（唯一知道当地墙钟与偏移的地方）；
- `compareWindows` **只读取并回显**，**不得**据其他字段推断；
- 顶层单一 `dstFold` 标记**不接受**（无法追溯到具体候选）。

### 5.3 修正 v3 §9/T-I6 的 fold 反例描述

**v3 原措辞（不准确，已作废）**：
> "fold 的双候选时间相邻"

**修正后**：
> 同一当地墙钟表达因 DST fold 产生**多个不同绝对时间**的候选（当地墙钟相同、UTC 偏移不同）；
> 或**多个不同索引的候选恰好具有相同的区间数值**。

**为什么原措辞错**：fold 的两个解释是**同一墙钟时刻对应两个不同 UTC 偏移**，
其绝对时间相差通常为 1 小时（**不一定相邻**），且绝不会"墙钟相同、绝对时间也相同"。
原措辞把"当地墙钟"与"绝对时间"混为一谈。

### 5.4 G-C1 保持独立缺口

即使本稿**确定了未来数据结构**，也不代表 `[源码]` 当前已具备该能力：

| 项 | 现状 |
|---|---|
| `[源码]` `candidates` 字段 | **仅** `{startMs, endMs}` |
| `[源码]` 是否产出 provenance | **否** |
| `[源码]` 是否产出候选级 dstFold | **否** |
| **G-C1** | **仍为未实现缺口**，需单独授权扩展切片 A |

---

## 6. 本轮唯一新增的不变量

| # | 不变量 | 反例 |
|---|---|---|
| I10 | `intersectionStatus` 必须由 `dimensions.hasIntersection` 直接映射 | 两处分开实现时，单对 `adjacent` 可能被报成 `always_non_empty`，与 `relation=adjacent` 冲突，导致下游误判"时间重叠成立" |

其余 I1–I9 沿用 v3，不变。

---

## 7. 本次未做 / 未验证

**未做**：未改源码 / 判据 / fixture / schema；未推进 D/E；未新增正式原因码；未开始 C 源码实施。

**未验证**：
- `[待核]` `normalized` 正式语义（Q5 仍未裁决）；
- `[待核]` 亚毫秒时间戳是否需要支持（本稿按整数毫秒处理）；
- `[待核]` `month` 精度是否受规范额外限制；
- G-C1 / G-C2 均未实现（`parseWindow` 侧扩展未授权）。

---

## 8. 待办（等您授权）

| 项 | 状态 |
|---|---|
| C 源码实施 | **未授权** |
| G-C1（provenance + 候选级 dstFold） | 未授权（属切片 A 扩展） |
| G-C2（`referenceNowMs`） | 未授权（同上） |
| D / E | 未授权 |
| Q5 `normalized` 语义 | 待规范 |
