# 切片 D 设计 v3：记忆矛盾检测（实施基线候选）

状态：**设计稿 v3，零源码改动**。v1 / v2 均保留（评审历史）。
路线：**D-A 纯判定器**（已通过方向裁决）。
本稿逐条回应 P0-1…P0-6 与 5 项接口细节。

---

## 0. 与 v2 的关键差异

| # | 问题 | v3 处理 |
|---|---|---|
| P0-1 | 七状态无唯一优先级 | **§2 确定性状态机**，逐步短路，不存在两个状态同时成立 |
| P0-2 | `changeEventRef` 不足以证明 `evolved` | **第一版不产生 `evolved`**（保守），事件契约另立项；状态机保留该步但恒不走通 |
| P0-3 | `multiple + unique` 语义冲突 | 引入 **`exclusivity`**，删除 `unique` |
| P0-4 | 字符串唯一值绑定不当 | 互斥由 `cardinality × exclusivity` 决定；**规定归一化算法** |
| P0-5 | 置信度无公式 | **§5 可执行公式**：固定 base、min 组合、4 位小数、阈值只在事实后判定 |
| P0-6 | 替代方向不明 | **`relation{supersededMemoryId, supersedingMemoryId}`**，顺序无关 |
| 接口 1 | `relatedPredicates` 未入契约 | 加入输入契约，**D 不推断** |
| 接口 2 | `evidenceRefs` 允许空 | **必须非空**，否则 `not_applicable/missing_evidence_refs` |
| 接口 3 | 容差无单位维度 | 容差绑定**基准单位**；单位维度不匹配 → `indeterminate` |
| 接口 4 | 原因码未标准化 | **§7 两份固定编码表** |
| 接口 5 | 逐字节确定性未定义 | **§8 序列化契约** |

---

## 1. 输入契约（v3 最终）

```js
{
  subjectId,                       // 必填，非空字符串
  predicate,                       // 必填，非空字符串
  value: {
    type: 'string' | 'enum' | 'number' | 'boolean',
    data: null,                    // enum: string[]（非空）；number: number；boolean: boolean；string: string
    unit: null,                    // number 专用：'cm'|'m'|'kg'|'g'|null
  },
  polarity: 'positive' | 'negative',
  predicateSemantics: {
    cardinality: 'single' | 'multiple',
    exclusivity: 'exclusive' | 'non_exclusive' | 'unknown',   // ← 取代 v2 的 unique
    valueDomain: 'open' | 'closed',
  },
  relatedPredicates: [],           // 关联属性组（调用方显式给出；D 不推断）
  window,                          // parseWindow 输出
  memoryId,                        // 必填，非空
  evidenceRefs: [],                // **必须非空**
  isChangeEvent: false,            // 仅供记录；第一版不产生 evolved
  changeEventRef: null,            // 仅供记录
  sourceReliability: null,         // 0..1
  completenessFactor: null,        // 0..1
}
```

**验证规则**（全部失败即 `not_applicable`）：

| 检查 | 失败原因码 |
|---|---|
| `subjectId` 非空 | `missing_subject_id` |
| `predicate` 非空 | `missing_predicate` |
| `memoryId` 非空 | `missing_memory_id` |
| `evidenceRefs` 为**非空**数组 | `missing_evidence_refs` |
| `value.type` 合法 / `data` 类型匹配 | `invalid_input` |
| `polarity` 合法 | `invalid_input` |
| `predicateSemantics` 完整 | `invalid_input` |

**原则**：D 只验证，**不猜测、不补全、不推断**（含极性、单位、关联属性）。

---

## 2. 状态判定顺序（P0-1：确定性状态机）

```
步骤 0  输入验证
        └─ 失败 → not_applicable（原因码见 §7.1）  [END]

步骤 1  C1/C2：对象是否成立
        └─ subjectId 不同 / predicate 不在 {本属性} ∪ relatedPredicates → not_applicable  [END]

步骤 2  C3：compareWindows(left.window, right.window)
        ├─ candidate_dependent / unavailable → indeterminate(time_uncertain | timezone_missing)  [END]
        ├─ always_empty → 步骤 3
        └─ always_non_empty → 步骤 4

步骤 3  时间不重叠（无交集）
        ├─ changeEventRef === 对方.memoryId → superseded（附 relation 方向）
        └─ 否则                              → temporally_separated
        [END]

步骤 4  时间重叠：变化事件（第一版恒不走通）
        └─ v1 不产生 evolved；即使 isChangeEvent=true 也继续步骤 5
           （事件契约完成后再启用，见 §11）

步骤 5  值互斥（§4）
        ├─ 互斥 → contradiction
        └─ 可共存 → compatible

步骤 6  置信度门槛（§5）
        └─ confidence < MIN_CONFIDENCE → 降为 indeterminate(confidence_below_threshold)
```

**关键性质**：

- 每一步**短路**，后一步不覆盖前一步 → 任意输入**恰有一个**状态；
- **置信度只在事实条件判定之后**执行，**不得**改变 C1–C4；
- `contradiction` 与 `evolved` **不可能同时成立**（v1 无 evolved；将来启用时 evolved 在步骤 4 短路，先于值比较）。

---

## 3. 变化事件与替代关系（P0-2 / P0-6）

### 3.1 第一版不产生 `evolved`（采纳您的保守方案）

理由：`changeEventRef` 只能证明"有关联"，**不能证明"该事件解释了值的差异"**。
缺少 `eventTime` 与"变化前后记忆对应关系"，`evolved` 会变成免责通道。

**v3 规定**：`isChangeEvent` / `changeEventRef` **只写入 `trace` 与 `basis`，不改变状态**。
`evolved` 状态保留在枚举中但**不可达**，直到事件契约（`changeEvent{eventId,eventTime,affectedSubjectId,affectedPredicate,previousMemoryId,resultingMemoryId,evidenceRefs}`）单独批准。

### 3.2 替代方向（P0-6）

```js
relation: {
  supersededMemoryId: null,     // 被替代者
  supersedingMemoryId: null,    // 替代者
}
```

| 状态 | relation |
|---|---|
| `superseded` | 由 `changeEventRef` 决定：`changeEventRef === right.memoryId` → `supersededMemoryId=left.memoryId`, `supersedingMemoryId=right.memoryId`；反之亦然 |
| 其他状态 | 两字段均为 `null` |

**顺序无关**：交换 left/right 后，`supersededMemoryId` / `supersedingMemoryId` **取值不变**（只随事实关系，不随输入顺序）。

---

## 4. 值互斥（P0-3 / P0-4 统一为 `cardinality × exclusivity`）

### 4.1 互斥矩阵（**唯一依据**）

| cardinality | exclusivity | 值不同时的结论 |
|---|---|---|
| `single` | `exclusive` | **可判互斥** |
| `single` | `non_exclusive` | 可共存 |
| `single` | `unknown` | **不得判矛盾** → `indeterminate(semantic_ambiguity)` |
| `multiple` | `exclusive` | **默认兼容**（多值可同时成立） |
| `multiple` | `non_exclusive` | 可共存 |
| `multiple` | `unknown` | 可共存 |

> 核心：`multiple` **即使** `exclusive` 也不因"值不同"判矛盾 —— 多值属性的两个值本就可并存。

### 4.2 按 `value.type` 的具体比较

| type | 规则 |
|---|---|
| `boolean` | 值相反 且 极性相同 → 互斥；极性相反按 §4.3 |
| `enum` | 依 §4.1；`single+exclusive` 时**交集为空** → 互斥；有交集 → 兼容 |
| `number` | 转基准单位（§4.4）后 `|a-b| <= tolerance` → 兼容，否则按 §4.1 |
| `string` | 依 §4.1；`single+exclusive` 时归一化（§4.5）后不等 → 互斥 |

### 4.3 极性

| 情形 | 结果 |
|---|---|
| 极性相反、值相同 | 互斥 |
| 极性相反、值不同 | `indeterminate(semantic_ambiguity)` |
| 极性相同 | §4.2 |

### 4.4 数值单位与容差（接口 3）

```
单位维度表：length: {cm:1, m:100}（基准 cm）；mass: {kg:1000, g:1}（基准 g）
① 两侧 unit 均非空且同维度 → 转基准单位
② unit 缺失 / 不同维度 / 不在表中 → indeterminate(unit_incomparable)
③ tolerance 以**基准单位**计（默认 0）
```

**禁止**：把未定义单位默认为可转换。

### 4.5 字符串归一化（P0-4，必须可复现）

```
N1: Unicode NFC 规范化
N2: 全角→半角（U+FF01–FF5E → U+0021–007E；U+3000 → U+0020）
N3: 连续空白折叠为单个空格 + 首尾去空白
N4: 拉丁字母 toLowerCase()（不做 locale 相关转换）
```

**版本绑定**：归一化规则集标识 `normalizationVersion: 'n1-4@2026-11'` 写入输出，规则变更必须升版本号。

---

## 5. 置信度公式（P0-5，可执行、可复现）

### 5.1 基础分值（按比较器，固定）

| 比较器 | base |
|---|---|
| `boolean` | 1.0 |
| `enum:single-exclusive` | 1.0 |
| `number:unit/tolerance=0` | 0.95 |
| `number:unit/tolerance>0` | 0.9 |
| `string:single-exclusive` | 0.85 |

### 5.2 组合（确定性，不用乘积以避免过度惩罚）

```
factor(i) = 0.5 if input == null else clamp(input, 0, 1)
confidence = round4( base * min(factorL.sourceReliability, factorR.sourceReliability)
                          * min(factorL.completenessFactor, factorR.completenessFactor) )
```

**说明**：

- 用 **min** 而非乘积：任一证据弱即整体弱，且避免多因子相乘造成"永远低于阈值"；
- `round4` = 四舍五入到 4 位小数（消除浮点尾差）；
- **删除 v2 的 `polarityFactor` 推断项** —— 极性由调用方给出，D 不推断；
- `timeFactor` 不进入公式：时间不确定时状态已为 `indeterminate`，无需评分。

### 5.3 阈值

`confidence < MIN_CONFIDENCE（默认 0.6）` → 状态降为 `indeterminate(confidence_below_threshold)`。
**仅在步骤 6 执行，不改变 C1–C4。**

`not_applicable` / `indeterminate` 的 `confidence` 仍计算并返回（保留信息），但状态已定性。

---

## 6. 输出契约（v3）

```js
{
  status,                    // 6 可达成 + evolved(不可达)
  confidence,                // round4
  normalizationVersion,      // 'n1-4@2026-11'
  subjectId, predicate,
  left:  { memoryId, value, window, evidenceRefs },
  right: { memoryId, value, window, evidenceRefs },
  relation: { supersededMemoryId: null, supersedingMemoryId: null },   // P0-6
  basis: {
    conditions: { sameSubject, samePredicate, timeOverlap, valueMutex },
    windowComparison: { intersectionStatus, setRelation, notComparableReasons },
    valueComparator,         // 'boolean' | 'enum:single-exclusive' | 'number:unit' | 'string:single-exclusive' | 'none'
    predicateSemantics,      // 原样回显（可审计）
    changeEvent: { isChangeEvent, changeEventRef, applied: false },     // v1 恒 applied:false
  },
  parameters: { NUMBER_TOLERANCE, MIN_CONFIDENCE, STRING_NORMALIZE },
  reasonCodes: [],           // §7
  trace: [ ... ],            // 固定步骤序列，见 §8
}
```

---

## 7. 原因码（接口 4，固定编码表）

### 7.1 `not_applicable`

```
missing_subject_id | missing_predicate | missing_memory_id | missing_evidence_refs
subject_mismatch   | predicate_mismatch | invalid_input
```

### 7.2 `indeterminate`

```
time_uncertain | timezone_missing | unit_incomparable
semantic_ambiguity | insufficient_evidence | confidence_below_threshold
```

规则：`status ∈ {not_applicable, indeterminate}` 时 `reasonCodes` **必须非空**；其他状态**必须为空数组**。

---

## 8. 序列化与确定性契约（接口 5）

| 项 | 规定 |
|---|---|
| 对象键序 | 按**字典序**输出（不依赖插入顺序） |
| 数组 | `evidenceRefs` 保持**输入顺序**（不排序）；`trace` 按步骤编号升序 |
| 浮点 | 一律 `round4`；禁止输出未舍入中间值 |
| `null` vs 缺失 | **统一输出 `null`**，不省略键 |
| 禁止项 | 实时时间戳、随机 ID、进程信息、哈希种子 —— **不得进入结果** |
| `trace` 步骤 | 固定 0–6，**即使短路也输出已执行步骤** |

**验收**：相同输入 → `JSON.stringify` **逐字节一致**。

---

## 9. 验收（保留 16 类 + 3 组交叉测试）

### 9.1 既有 16 类（D-1…D-16，见 v2 §7）保留，但按 v3 修订期望：

| 用例 | v3 期望 |
|---|---|
| D-2 窗口不重叠 + `changeEventRef` 指向对方 | `superseded` + **relation 方向正确** |
| D-3 窗口不重叠 + 无 ref | `temporally_separated` + relation 全 null |
| D-9 enum multiple | `compatible`（无论 exclusivity） |
| D-10 `isChangeEvent` 无 ref | **不得 `evolved`** |
| D-11 `isChangeEvent` + ref 指向对方 | **`compatible`/`contradiction` 按值定**，`evolved` **不可达** |
| D-12 `candidate_dependent` | `indeterminate` + `time_uncertain` |
| D-13 时区缺失 | `indeterminate` + `timezone_missing` |

新增：D-17 `exclusivity=unknown` + 值不同 → `indeterminate(semantic_ambiguity)`；D-18 `evidenceRefs=[]` → `not_applicable(missing_evidence_refs)`。

### 9.2 三组交叉测试（新增）

| 交叉 | 目的 |
|---|---|
| **变化事件 × 值互斥 × 时间重叠** | 证明演进标记**不掩盖**真矛盾（v1 应得 `contradiction`） |
| **cardinality × exclusivity × valueType** | 3×3×4 = 36 组合全覆盖，防误判 |
| **左右顺序 × 替代方向** | 交换输入后 `relation` 取值不变 |

### 9.3 量化门槛

| 指标 | 标准 |
|---|---|
| 类别覆盖 | **18/18** + 3 组交叉 |
| 用例总数 | ≥ 60 |
| **误报率**（演进→矛盾 / 兼容→矛盾） | **0%（硬门槛，基于人工标注期望集）** |
| 漏报率 | ≤ 1 类 |
| 原因码规范 | `not_applicable`/`indeterminate` 非空，其他为空 → **100%** |
| 逐字节确定性 | 重复调用**全等** → **100%** |
| 左右对称 | `status`/`confidence`/`relation` 不变 → **100%** |

---

## 10. 依赖与边界

| 依赖 | 状态 | 用法 |
|---|---|---|
| `compareWindows` | 冻结 | **只读**；契约不足另提申请 |
| `provenance` / `referenceNowMs` | 已实施 | 只读 |
| 命题抽取 | 不存在 | 上游提供（D-A 边界） |
| `counted`（切片 E） | 未实现 | **不依赖**（无预留参数） |

---

## 11. 遗留与待决

| 项 | 状态 |
|---|---|
| `evolved` 事件契约（`changeEvent{...}`） | 未批准 → v1 不可达 |
| 置信度 base 分值 | 工程初值，**未经真实数据校准** `[待核]` |
| `valueDomain` 的实际用途 | 仅 enum 校验，尚未参与互斥判定 |
| 与切片 E 的联调时序 | 未定义 |
| 归一化规则 `n1-4@2026-11` | 已验证规则集，版本号需随变更升级 |
