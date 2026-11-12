# 切片 C 设计稿 v4.1：诊断完整性补丁（C-DESIGN-05）

状态：**文档补丁，未改任何源码**。授权：C-DESIGN-05（仅 `docs/`）。
基线：`docs/切片C设计-compareWindows-v4-收口.md`（**保留未覆盖**）。本补丁只补三项。

---

## 补丁 1：新增原因码 `interval_not_constructible`（优先级 2）

### 1.1 缺口（您指出的成立）

v4 的九种原因**遗漏**了一种合法且常见的不可比情形：

```json
{ "interval_constructible": false, "candidates": [] }
```

这**不矛盾**（按 v3 一致性规则，`false` 配空数组是合法的），表示"该窗口确实无法构造候选"。
但 v4 列表里没有对应原因码 → 会出现：

```js
windowsComparable === false
notComparableReasons === []        // ← 空数组，无法解释
notComparableReason === null       // ← 违反可追溯原则
```

### 1.2 完整原因码表（十项，`interval_not_constructible` 插在优先级 2）

| 优先级 | 原因码 | 含义 |
|---|---|---|
| 1 | `inconsistent_input` | `interval_constructible` 与 `candidates` **自相矛盾**，或字段类型非法 |
| **2** | **`interval_not_constructible`** | **任一侧 `interval_constructible === false` 且候选为空**（合法状态，非错误） |
| 3 | `invalid_interval` | 候选含非安全整数时间戳或 `start >= end` |
| 4 | `candidate_count_exceeds_limit` | 单侧候选数 > 32 |
| 5 | `candidate_product_exceeds_limit` | 组合数 > 1024 |
| 6 | `timezone_missing` | 任一侧 `timezone.status === 'missing'` |
| 7 | `timezone_invalid` | `timezone.status === 'invalid'` **或为 I0 契约之外的未知值** |
| 8 | `calendar_rule_mismatch` | `calendarRuleUsable === false` |
| 9 | `precision_unavailable` | 任一侧 `precision == null` |
| 10 | `unsupported_precision` | `aggregate` 不在支持集合 |

### 1.3 输入一致性判定表（完整，替代 v3 的两行规则）

| `interval_constructible` | `candidates` | 判定 | 原因码 |
|---|---|---|---|
| `true` | 非空且全部合法 | 一致 | —（继续比较） |
| `true` | 空数组 | **矛盾** | `inconsistent_input` |
| `false` | 空数组 | **合法** | **`interval_not_constructible`** |
| `false` | 非空 | **矛盾** | `inconsistent_input` |
| 非布尔 / 缺失 | 任意 | **非法** | `inconsistent_input` |

**语义说明**：`interval_not_constructible` **不表示系统错误**，只表示"该窗口没有可供比较的候选区间"。
例如 W5 周窗缺 timezone 时，上游给出 `interval_constructible=false` + `candidates=[]` —— 这是**如实反映**，不是故障。

---

## 补丁 2：未知 `timezone.status` 一律拒绝

### 2.1 规则

```js
timezoneUsable(tz) =
  tz != null &&
  tz.status === 'ok' &&
  typeof tz.value === 'string' && tz.value !== ''
```

| `status` | 处理 |
|---|---|
| `'ok'` | ✅ 可用 |
| `'missing'` | ❌ `timezone_missing` |
| `'invalid'` | ❌ `timezone_invalid` |
| **其他任何值（未来新增状态）** | ❌ **`timezone_invalid`**（按无效处理，**不得默认放行**） |

### 2.2 为什么必须白名单而不是黑名单

v4 若写成 `status !== 'missing' && status !== 'invalid'` 即放行，
则未来 I0 一旦新增第三种状态（如 `'ambiguous'`），**旧比较器会自动放行**那些它并不理解的状态 ——
这正是"未来扩展导致意外通过"的典型漏洞。

**因此采用白名单：只有 `'ok'` 可用。**

---

## 补丁 3：新增不变量 I11（诊断完整性）

### 3.1 I11 正式定义

> **I11**：`windowsComparable === false` ⟺ `notComparableReasons.length >= 1`；
> 且 `notComparableReasons.length >= 1` 时，**不得生成任何 `pairs`**（`pairs` 必须为空数组）。

同时约束快速判读字段与完整诊断数组的一致性：

```js
notComparableReason === (notComparableReasons[0] ?? null)
```

### 3.2 反例（证明该约束必要）

**反例 A（漏诊断）**：某实现命中 `interval_constructible=false` 但原因表未覆盖 →
返回 `windowsComparable=false` + `notComparableReasons=[]`。
下游看到空数组只能认为"不可比但不知道为什么"，审计无法判断是缺数据还是实现缺陷。

**反例 B（半算）**：某实现先算出 3×1 中的 2 对、再发现超限 →
若允许"部分 pairs"，则 `relationCounts` 只统计 2 对却看起来完整，
任何基于它的 `intersectionStatus` 都是**伪结论**。

**反例 C（字段不一致）**：`notComparableReason='timezone_missing'` 但数组为 `['invalid_interval']` →
两个字段互相矛盾，日志与诊断指向不同原因。

### 3.3 与其他不变量的关系

I11 补充 I7（不可比不伪装 `disjoint`）：
I7 约束"不得给出具体关系"，I11 约束"**必须**给出诊断原因" —— 二者共同封住"不可比"这一状态的两侧。

---

## 4. 不变量总表（截至 v4.1）

| # | 不变量 |
|---|---|
| I1 | 任何候选组合都不能被遗漏（`pairs.length === |L| × |R|`） |
| I2 | 不同候选组合的关系不能被多数投票覆盖 |
| I3 | `normalized=false` 不自动变成不可比较 |
| I4 | `adjacent` 不误判为 `overlap` |
| I5 | 跨时区比较使用绝对时间 |
| I6 | DST fold 不隐式择一 |
| I7 | 不可比较不伪装成 `disjoint` |
| I8 | 集合级结论可追溯到原始候选对 |
| I9 | 每个 pair 携带左右候选索引 |
| I10 | `intersectionStatus` 必须直接映射 `dimensions.hasIntersection` |
| **I11** | **不可比 ⟺ 至少一个诊断原因；有原因则零 pairs；快速字段与数组一致** |

---

## 5. 本次改动范围

| 项 | 内容 |
|---|---|
| 新增原因码 | **1 个（`interval_not_constructible`）**，仅比较器局部码，**不进 `UNCERTAIN_REASON`**（Q6 已批准的原则） |
| 修改规则 | `timezoneUsable` 改为白名单（只 `'ok'`） |
| 新增不变量 | I11 |
| 新增判定表 | 输入一致性五行表（替代 v3 两行） |

**未改**：比较算法主体、六值 relation、五维聚合、`windowsComparable` 公式其余部分、`consistent` 命名。

---

## 6. 本次未做 / 未验证

**未做**：未改源码 / 判据 / fixture / schema；未推进 D/E；未开始 C 源码实施；未扩展切片 A（G-C1/G-C2 仍未授权）。

**未验证**：
- `[待核]` Q5 `normalized` 正式语义；
- `[待核]` 亚毫秒时间戳是否需要支持；
- `[待核]` `month` 精度是否受规范额外限制；
- 32/1024 的实际性能（未做性能验收，Q7 仍为暂定批准）。

---

## 7. 状态

| 项 | 状态 |
|---|---|
| C 设计审查 | **本轮补丁后即具备关闭条件**（等您确认） |
| C 源码实施 | **未授权** |
| G-C1 / G-C2 | **未授权**（属切片 A 扩展，须独立授权包） |
| D / E | 未授权 |
| Q5 | 待规范 |
