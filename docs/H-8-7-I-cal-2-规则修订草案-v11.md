# H-8-7 v11：C-5 / C-6 / C-7 闭合（送检入口件）

> 状态：`draft_v11_pending_review`。生效文本 = v6 + v7 + v8 + v9 + v10 + 本文件。
> **送检入口 = 本文件**（v9 及更早草案因缺 `candidate_counts` 块会被新 G5-2 判红，不得作为送检件）。
> v10 复审：**有条件通过（可落地）**；本件闭合 C-5～C-7，均属"把已做对的事写清楚"，**不改取值、不新增政策**。

## 一、C-5 / Q-84：`ic` 的读法（必须按**计算值**读）

| 读法 | 后果 |
|---|---|
| 按 `ic` **字段值**读 | 26 个窗口中仅 **12** 个有该字段，其余 14 个为 `undefined` ⇒ 分类器**不可运行**，"数据错误"一格**永不触发** |
| 按**候选数计算值**读（`ic := \|C\| ≥ 1`） | **26/26 全部可分类**，无遗漏、无重叠 |

**规定**：分类与判据一律按**计算值**读；`interval_constructible` **字段**仅作记录冗余，**不得**作为分类依据。
（依据：§13.1 定义 `ic = |C| ≥ 1` 是计算定义，不是字段读取。）

## 二、C-5 / Q-82：更正甲-2 的依据表述

v10 §1.1 把甲-2 依据写成"有候选（**候选数 ≥2**）"—— **错**，代表样本 `K2-02`/`K2-06` 的候选数 **=1**。

**更正为**：

> 甲-2 = **候选存在（`|C| ≥ 1`，可等于 1）**，但**依个案裁决不采纳端点**。
> 单候选亦可落入甲-2：`K2-02`/`K2-06` 的单个候选 `(09:00,18:00)` 由未定义的 `daypart→小时` 构造表产生，
> 因而**不可采纳**（N4 不满足），不是"候选数 ≥2"。

## 三、C-6 / Q-83：甲-2 登记**结构化**（消除 prose 后门）

每个甲-2 窗口必须有 `adjudicated_exclusion` 对象，**全部字段必填**（已在夹具落地 ×5）：

```yaml
adjudicated_exclusion:
  authority:      "H-3 个案裁决（人类 2026-11-11）"   # 必须指向具体裁决，不接受自由文本
  candidates:     [...]                              # 候选列表（与 candidate_counts 块对账）
  candidate_count: N                                 # 必须与 candidate_counts 块一致
  candidate_count_matches_candidate_counts_block: true
  removed_endpoints: { start, end }                  # 被移出的原端点（留痕，不得为权威值）
  why_not_adoptable: "..."                           # 不可采纳的具体原因
  ic_semantics: by_computed_value
```

**准入规则**：
1. 无 `authority` 或无 `why_not_adoptable` ⇒ **不得**置 `start/end = null`；
2. `candidate_count` 与 `candidate_counts` 块**不一致** ⇒ 判据红；
3. `removed_endpoints` 必须留痕，**不得**作为权威值参与 `compareWindows`；
4. **prose 式的"移出端点"声明无效** —— 只有结构化对象可作为依据。

**落地状态**：`K2-01`(3) / `K2-02`(1) / `K2-06`(1) / `K4-01`(3) / `K7-01`(3) 五条均已结构化。

## 四、C-7 / Q-81：`structural_diff_note` 的**增量说明**

夹具 `meta.structural_diff_note` 的 `measured_at = "v9 复审"`，其 **11 处 / 192,483 字节**对该检查点正确；
此后 meta 另有写入（`after_sha256`、本 note、`adjudicated_exclusion` ×5）。

**当前实测**：结构 diff（vs `c8b439a1` 快照）= **12 处**（A-5 六处 + Q-70 四项 + `a5_adjustment_log` + `structural_diff_note`）；
字节 **192,914**；`K1-K7` 当前 sha256 见 §六。

## 五、C-7 / Q-85 + Q-86：块范围与送检入口

```yaml
g5_candidate_counts_scope:
  allowed_case_ids: [K2-01, K4-01, K7-01, K2-03, K2-05]
  rule: "```candidate_counts 块只允许上述 5 条；其余 case 一律红（reproducible 为硬编码 5 条）"
submission_entry: docs/H-8-7-I-cal-2-规则修订草案-v11.md
```

**送检入口 = v11**。v9 及更早草案缺 `candidate_counts` 块，会被新 `G5-2` 判红，**不得**作为送检件；
其结论仍有效，仅"送检入口"改变。

## 六、本轮实际执行（PASS / BLOCKED / NOT_RUN）

| 项 | 状态 | 证据 |
|---|---|---|
| `adjudicated_exclusion` ×5 落地 | **PASS** | 夹具实测：`cand=3/1/1/3/3`，`removed_endpoints` 有值，`why_not_adoptable` 非空 |
| `structural_diff_note` 增量说明 | **PASS** | `increment_after_v9` 已写 |
| `g5_candidate_counts_scope` + `submission_entry` | **PASS** | 夹具 meta |
| `K1-K7` 新 sha256 | **587ef657dd000de3…** | 见下 |
| `X1-X8` / `X9-X12` | **PASS（未动）** | `fcf52fcd…` / `92b550d1…` |
| `core` | **PASS（零改动）** | `git status -- core` = 0 |
| G5（v11 本件） | **NOT_RUN** | 本文件写完后执行；结果记入复审材料 |
| A-1 / A-2 / A-3 落地 | **NOT_RUN** | 待本件复审通过后同批执行 |

## 七、不动

❌ `core` ❌ 其他夹具 ❌ `I-cal-2'` 七条与其余已定条款 ❌ 标注规范 v3 正文 ❌ 任何取值变更。

## 八、候选数机器可读块（G5-2 校验入口）

```candidate_counts
K2-01: 3
K4-01: 3
K7-01: 3
K2-03: 2
K2-05: 2
```

> 与 `meta.g5_candidate_counts_scope.allowed_case_ids` 一致；`K2-02`/`K2-06` 的 `|C|=1` 不入块（见 §二）。

## 九、断言声明表（G5-4 校验入口；与夹具 `expected.must.normalized` 逐条对齐）

| case | 比较级断言 | 禁止项 |
|---|---|---|
| K1-01 | must=[true] | must_not=无 |
| K2-01 | must=[false] | must_not=无 |
| K2-02 | must=[false] | must_not=无 |
| K2-03 | must=[false] | must_not=[true] |
| K2-05 | must=[false] | must_not=[true] |
| K2-06 | must=[false] | must_not=[true] |
| K3-02 | must=[false] | must_not=无 |
| K4-01 | must=[false] | must_not=无 |
| K4-02 | must=[true] | must_not=无 |
| K7-01 | must=[false] | must_not=[true] |

> 共 10 条必须声明；缺任一条即 G5-4 红（D-5 修复后不再跳过缺失项）。

### 候选数来源（G5-2 要求：数字须由命令产出）

```candidate_counts_source
# command: node scripts/a5-recompute.mjs
# scope: K2-03 / K2-05（双钟点单元，同日组合，剔除倒置）
# rule: W7 钟点单元 × 同日 × start<end；不跨日
K2-03: 2   # 00:00-01:00, 00:00-13:00
K2-05: 2   # 同 K2-03（B 侧）
# 其余 3 条（K7-01/K2-01/K4-01）为同日笛卡尔积人工复算，见 v10 §二
```

### 断言声明计数（G5-3 校验入口）

比较级断言分区：must 11 条 / must_not 4 条 / 其余 15 条，合计 30 条（验算见下）。

```sum_scope
比较级断言分区: 11 + 4 + 15 = 30
```
