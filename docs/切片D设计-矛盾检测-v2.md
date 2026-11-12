# 切片 D 设计 v2：记忆矛盾检测（修订版，只读设计）

状态：**设计稿 v2，零源码改动**。v1 保留于 `docs/切片D设计-矛盾检测.md`。
裁决：**D-A（纯判定器）** —— 调用方传入归一化命题，切片 D 只做判定。
本稿按人类评审 7 项问题 + 输入契约 + 4 项新验收全部修订。

---

## 0. 与 v1 的差异（逐条对应评审意见）

| # | 评审问题 | v2 修订 |
|---|---|---|
| 1 | `always_empty` 直接等于 `superseded` | 拆为 `temporally_separated`（仅时间不重叠）与 `superseded`（**确认替代关系**） |
| 2 | `isChangeEvent` 无条件免责 | 需 `changeEventRef` 指向被替代记忆 + 同主体 + 相关属性 + 可追溯，否则不输出 `evolved` |
| 3 | enum "集合不相交即互斥" | 按 `predicateSemantics.cardinality` 区分单值/多值 |
| 4 | 数值只看容差 | `value.amount + value.unit`，单位须可转换；否则 `indeterminate` |
| 5 | `candidate_dependent` 两种说法 | **唯一规则：一律 `indeterminate`**，置信度扣减仅用于解释 |
| 6 | `not_applicable` / `indeterminate` 边界模糊 | 定性：对象是否成立；D-11 改为 `indeterminate` |
| 7 | `REQUIRE_BOTH_COUNTED` 冲突 | **移出生效参数**，登记为预留（`false`）；置信度数据来源明确化 |

---

## 1. 输入契约（D 只**验证**，不猜测、不补全）

```js
{
  subjectId,            // 必填
  predicate,            // 必填
  value: {
    type: 'string' | 'enum' | 'number' | 'boolean',
    data: null,         // enum: string[]；number: number；boolean: boolean；string: string
    unit: null,         // number 专用：'cm' | 'm' | 'kg' | 'g' | null
  },
  polarity: 'positive' | 'negative',   // 必填
  predicateSemantics: {
    cardinality: 'single' | 'multiple', // 必填
    unique: false,                      // string 类型是否唯一值语义
    valueDomain: 'open' | 'closed',     // enum 用
  },
  window,               // parseWindow 输出（含 candidates / interval_constructible / precision / timezone / calendarRule）
  memoryId,             // 必填
  evidenceRefs: [],     // 必填（可追溯）
  isChangeEvent: false, // 仅候选依据，不具免责力
  changeEventRef: null, // 指向被替代的 memoryId；为 null 时 isChangeEvent 不得单独生效
  sourceReliability: null,   // 0..1；null = 未知（按 0.5 计并在 trace 标注）
  completenessFactor: null,  // 0..1；null = 未知（按 0.5 计并在 trace 标注）
}
```

**缺失处理**：任何必填字段缺失 → `not_applicable` + `insufficientReasons[]`，**不得**由 D 推断补全。

---

## 2. 状态集（7 种，互斥且完备）

| 状态 | 判据 | 语义 |
|---|---|---|
| `contradiction` | C1 ✅ C2 ✅ C3 ✅(always_non_empty) C4 ✅ | **四项全成立** |
| `superseded` | C1 ✅ C2 ✅ C3 不成立 **且** `changeEventRef` 指向对方 | 确认的替代关系 |
| `temporally_separated` | C1 ✅ C2 ✅ C3 不成立 **且** 无替代关系 | **仅时间不重叠**，不宣称替代 |
| `evolved` | C3 成立 **且** 变更事件与对方存在**可追溯关联** | 事实演进 |
| `compatible` | C3 成立 **且** 值可共存 | 可同时为真 |
| `not_applicable` | C1 或 C2 不成立 / 必要标识缺失 | **比较对象不成立** |
| `indeterminate` | 对象成立，但时间/单位/语义/证据不足以结论 | **不可判定**，必带原因 |

### 2.1 `superseded` vs `temporally_separated`（核心修正）

> 窗口不重叠**只证明**两条命题不同时成立，**不证明**后者取代前者。

```
C3 不成立 + changeEventRef === 对方.memoryId → superseded
C3 不成立 + 无 changeEventRef（或指向第三方） → temporally_separated
```

**禁止**：仅凭"后一条记忆更新"推断 `superseded`。

### 2.2 `isChangeEvent` 的关联约束（核心修正）

`evolved` 需**同时**满足：

| # | 条件 |
|---|---|
| E1 | `isChangeEvent === true` |
| E2 | `changeEventRef != null` **且** `changeEventRef === 对方.memoryId` |
| E3 | 同 `subjectId` |
| E4 | `predicate` 相同或属于**已声明**的关联属性组（`relatedPredicates`，由调用方给出） |
| E5 | 变更事件本身有 `evidenceRefs` 可追溯 |

缺任一 → **不得** `evolved`；回落到 `contradiction` / `compatible` / `indeterminate` 按其余条件判定。

---

## 3. 时间条件（复用冻结的 `compareWindows`，不得改它）

| `intersectionStatus` | 结果 |
|---|---|
| `always_non_empty` | C3 ✅，继续值比较 |
| `always_empty` | C3 ❌ → `superseded` / `temporally_separated`（按 §2.1） |
| **`candidate_dependent`** | **一律 `indeterminate`** + `insufficientReasons: ['time_uncertain']` |
| `unavailable` | `indeterminate` + 具体原因（如 `timezone_missing`） |

**唯一规则（修正 §5 的自相矛盾）**：时间交集未确定 → **绝不输出 `contradiction`**；
置信度扣减**只用于解释不确定程度**，不得让高置信度绕过 C3。

**D 无权重写 `compareWindows`**：若发现契约不足，单独提变更申请，不在本切片内改。

---

## 4. 值互斥判定（按 `value.type` × `predicateSemantics`）

### 4.1 boolean

`data` 相反 **且** `polarity` 相同 → 互斥；极性相反时按 §4.5 处理。

### 4.2 enum

| `cardinality` | 规则 |
|---|---|
| `single` | 两方取值集合**交集为空** → 互斥；有交集 → 兼容 |
| `multiple` | **默认兼容**（多值属性可同时成立）；仅当 `unique === true` 且交集为空才互斥 |

> 修正：「爱好：篮球」vs「爱好：游泳」在 `multiple` 下**兼容**，不是矛盾。

### 4.3 number（含单位）

```
① 单位必须可比：两者都有 unit 且可转换（cm↔m、kg↔g）
② 转成基准单位后比较 amount
③ |a - b| <= tolerance（默认 0）→ 兼容；否则互斥
④ 单位缺失 / 不可转换 / 口径不明 → indeterminate + insufficientReasons: ['unit_incomparable']
```

> 修正：170cm vs 1.70m → **兼容**（转换后相等）。

### 4.4 string

| `unique` | 规则 |
|---|---|
| `false`（默认） | **不判互斥** → `compatible`（保守） |
| `true` | 归一化（去空白/大小写/全半角）后不等 → 互斥 |

### 4.5 极性

| 情形 | 结果 |
|---|---|
| 极性相反、值相同 | 互斥（"是 X" vs "不是 X"） |
| 极性相反、值不同 | `indeterminate`（无法确定指向同一断言） |
| 极性相同 | 按 §4.1–4.4 |

---

## 5. 参数（生效集 / 预留集分离）

### 5.1 生效参数（随结论返回）

| 参数 | 默认 | 作用 |
|---|---|---|
| `NUMBER_TOLERANCE` | 0 | 数值容差（基准单位） |
| `MIN_CONFIDENCE` | 0.6 | 低于此值 → `indeterminate`（**不得**用于绕过 C3） |
| `STRING_NORMALIZE` | `true` | 字符串归一化 |

### 5.2 预留参数（不生效，登记）

| 参数 | 值 | 原因 |
|---|---|---|
| `REQUIRE_BOTH_COUNTED` | **`false`（预留）** | 切片 E 未实现；D **不得**自行模拟 `counted` |

### 5.3 置信度数据来源（修正"公式存在但无法复现"）

| 输入 | 来源 | 范围 | 缺省 |
|---|---|---|---|
| `sourceReliability` | 调用方传入；上游来自记忆的 `source_reliability` | 0..1 | `null` → 按 **0.5** 计，`trace` 标注 `defaulted: true` |
| `completenessFactor` | 调用方传入；上游来自 I2b 的 `completeness` 映射 | 0..1 | `null` → **0.5**，同上 |
| `timeFactor` | `always_non_empty` = 1.0；`candidate_dependent` → 结论为 `indeterminate`，不参与评分 | — | — |
| `polarityFactor` | 显式 `positive/negative` = 1.0；由前后缀推断 = 0.7 | — | — |

---

## 6. 输出契约

```js
{
  status,                       // §2 七种之一
  confidence,                   // 0..1（indeterminate/not_applicable 仍给值，但 status 已定性）
  subjectId, predicate,
  left:  { memoryId, value, window, evidenceRefs },
  right: { memoryId, value, window, evidenceRefs },
  basis: {
    conditions: { sameSubject, samePredicate, timeOverlap, valueMutex },
    windowComparison: { intersectionStatus, setRelation, notComparableReasons },
    valueComparator: 'boolean' | 'enum:single' | 'enum:multiple' | 'number:unit' | 'string:none' | 'string:unique',
  },
  parameters: { ... },          // §5.1 全部生效参数
  insufficientReasons: [],      // status ∈ {indeterminate, not_applicable} 时**必须非空**
  trace: [ ... ],               // 逐步判定轨迹（含 defaulted 标注）
}
```

**约束**：不产出 `decision_state`；`indeterminate` **不得**伪装 `compatible`；每条结论可回溯两侧 `evidenceRefs` 与 `windowComparison`。

---

## 7. 验收：13 类必测 + 4 项新增

| # | 类别 | 期望 |
|---|---|---|
| D-1 | 同主体同属性同窗口、enum single 不同值 | `contradiction` |
| D-2 | 窗口不重叠 + `changeEventRef` 指向对方 | `superseded` |
| D-3 | **窗口不重叠 + 无 changeEventRef** | **`temporally_separated`** |
| D-4 | 窗口重叠 + 值相同 | `compatible` |
| D-5 | 极性相反、值相同 | `contradiction` |
| D-6 | number 超容差 / 未超容差 | `contradiction` / `compatible` |
| D-7 | **170cm vs 1.70m** | **`compatible`**（单位转换） |
| D-8 | string 不等、`unique=false` | `compatible` |
| D-9 | **enum multiple：篮球 vs 游泳** | **`compatible`** |
| D-10 | `isChangeEvent` 但 **无 `changeEventRef`** | **不得 `evolved`** |
| D-11 | `isChangeEvent` + `changeEventRef` 指向对方 | `evolved` |
| D-12 | 窗口 `candidate_dependent` | **`indeterminate`** + `time_uncertain` |
| D-13 | 时区缺失但主体/属性匹配 | **`indeterminate`**（不是 `not_applicable`） |
| D-14 | 缺 `subjectId` | `not_applicable` |
| D-15 | 单位缺失 / 不可转换 | `indeterminate` + `unit_incomparable` |
| D-16 | 置信度低于阈值 | `indeterminate` |

### 7.1 四项新增验收

| 项 | 标准 |
|---|---|
| **重复输入确定性** | 相同输入 + 参数 → 输出**逐字节一致**（含 `trace`） |
| **左右对称性** | 交换 left/right → `status` 与 `confidence` 不变（`basis`/`trace` 允许镜像） |
| **单位转换一致性** | 可转换等价值不得判矛盾（D-7） |
| **变化事件关联性** | 无明确关联的变化事件不得输出 `evolved`（D-10） |

### 7.2 量化门槛

| 指标 | 标准 |
|---|---|
| 类别覆盖 | **16/16** |
| 用例总数 | ≥ 48（每类 ≥3，含正例/反例/边界/缺失信息） |
| **误报率**（演进→矛盾） | **0%（硬门槛）** |
| 漏报率（矛盾→兼容） | ≤ 1 类 |
| `indeterminate`/`not_applicable` 带原因 | **100%** |
| 结论可追溯 | **100%** |
| C3 与 `intersectionStatus` 一致 | **100%** |

**不得通过降低置信度阈值或扩大 `indeterminate` 使用范围来掩盖误报。**

---

## 8. 依赖与边界

| 依赖 | 状态 | 可用性 |
|---|---|---|
| `compareWindows` | 已冻结 | ✅ 只读使用，**不改** |
| `provenance` / `referenceNowMs` | G-C1/G-C2 已实施 | ✅ |
| 命题抽取 | **不存在** | ❌ 由上游/Mind Core 提供（D-A 边界） |
| `counted`（切片 E） | 未实现 | ❌ 预留参数不生效 |

---

## 9. 本次未做

未改源码；未实现命题抽取；未定义与切片 E 的联调时序；置信度公式未经真实数据校准（`[待核]`）。
