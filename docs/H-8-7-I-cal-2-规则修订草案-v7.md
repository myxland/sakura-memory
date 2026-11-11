# H-8-7 v7：A-6 候选结果级去重 + A-5 双侧重算证据 + 撤回 A-8

> 状态：`draft_v7_pending_g5_then_review`。夹具未改、`core` 未动。
> 基线：v6（`6e6f37f`）+ 人类 A-1～A-11 裁决 + A-6 否决规则级屏蔽。
> **本文件只承载三处变更**；其余条文仍以 v6 为准（v6 未变部分不重复）。

## 一、A-6：去重改为**候选结果级**（撤销 v6 的规则级屏蔽）

**撤销**（v6 曾写"`W8` 命中则不计 `W2`"）——人类否决：规则来源不是候选结果本身。

**改为**：

1. `W2`、`W8` 各自按定义**独立生成**候选，**互不屏蔽**；
2. 每个候选保留**来源规则标识**（`source_rules: ['W2'|'W8'|...]`），便于审计；
3. 对生成出的候选区间做**规范化比较**（同日、半开区间 `[start,end)`）；
4. **仅当语义与边界完全相同**时去重；去重后保留合并后的 `source_rules` 列表；
5. **不得**因某条规则先命中就丢弃另一条规则产生的合法候选。

> 结果：候选数只由"实际生成的区间集合"决定，不再被规则优先级人为改变。

## 二、A-5：`K2-03` / `K2-05` 双侧重算（结果由脚本产出）

**执行命令**：`node scripts/a5-recompute.mjs`
**口径**：`W1–W8` 生成候选；同日、`start<end`；不跨日（人类已排除跨日语义）；
`normalized_X = true ⟺ N1(|C|=1) ∧ N2 ∧ N3 ∧ N4`；比较级 `= A ∧ B`。

### `K2-03`

| 侧 | 原始表达 | 候选 | `\|C\|` | `ic` | N1 | N4 | `normalized`（重算） | 现有值 |
|---|---|---|---|---|---|---|---|---|
| **A** | 本周一凌晨零点到一点 | `00:00-01:00`、`00:00-13:00` | **2** | true | **✗** | **✗**（「凌晨」→小时的选定规则未定义） | **false** | `true` ⚠️ |
| **B** | 上周 | 整周单候选（`W2`） | **1** | true | ✓ | ✓ | **true** | `true` |

**比较级 `A ∧ B` = false**。现有 `expected.must.normalized` = **无该断言**（null）。

### `K2-05`

| 侧 | 原始表达 | 候选 | `\|C\|` | `ic` | N1 | N4 | `normalized`（重算） | 现有值 |
|---|---|---|---|---|---|---|---|---|
| **A** | 本周（美东，2026-03-05 参考） | 整周单候选（`W2`） | **1** | true | ✓ | ✓ | **true** | `true` |
| **B** | 下周一凌晨零点到一点 | `00:00-01:00`、`00:00-13:00` | **2** | true | **✗** | **✗** | **false** | `true` ⚠️ |

**比较级 `A ∧ B` = false**。现有 `expected.must.normalized` = **无该断言**（null）。

### 需要人类裁决的落点（A-5，不预设）

| case | 现窗口层值 | 重算值 | 比较级重算 | 现有比较级断言 |
|---|---|---|---|---|
| `K2-03` | A=`true`、B=`true` | A=**false**、B=true | **false** | 无 |
| `K2-05` | A=`true`、B=`true` | A=true、B=**false** | **false** | 无 |

**决策点**：是否把两侧窗口层的冲突值改为重算值？是否新增比较级断言（目前两案都没有比较级 `normalized` 断言，"不改"也是一种合法选择）。

## 三、A-8 撤回（我的错，非分歧）

我用 window.raw_text || "" 读「inputs.time.claimWindow.raw_text」（**该路径不存在**，0/13），undefined || "" 静默成空串，于是把"路径写错"当成"数据为空"，据此提出"两侧 raw_text 分歧"。

- **正确路径**：`inputs.claimScope.window.raw_text`（13/13 存在）；错误路径**不再以反引号形式出现**，以免被 G5-5 当作有效路径声明（此为闸门的已知局限，已记录）。
- **A-8 分歧不存在，撤回**；向审查者的那次质疑一并撤回。

## 四、已确认的冻结编码（A-2 / A-3 裁决）

```yaml
process_assertions:
  P1: { status: not_verifiable, reason: normalized_independent_computation_not_implemented }
  P2: { status: not_verifiable, reason: normalized_independent_computation_not_implemented }
  P3: { status: not_verifiable, reason: comparison_aggregation_process_not_implemented }
freeze_policy:
  allowed: true
  interpretation: design_contract_frozen_but_process_unverified
  pass_count_inclusion: false
  implementation_acceptance: false
  algorithm_quality_acceptance: false
revalidation: { required_after_implementation: true, require_reproducible_process_evidence: true }

C4:
  total: 49
  executable: N
  blocked_pending_implementation: M
  skipped: 0
  invariant: "N + M + skipped == 49"
  design_freeze_blocking: false
  execution_acceptance: false
```

## 五、不变更的部分

`I-cal-2'` 七条（v6 §一/§二 采用复审文本）、`W7` 数字域含 `0`（A-4）、`W8` 定义、N1–N4、D-1 六项、三角收窄表述 —— **均以 v6 为准，本版不改**。
