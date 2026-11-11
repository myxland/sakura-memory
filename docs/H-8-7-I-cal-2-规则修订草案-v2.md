# H-8-7 v2：`I-cal-2'` 规则条文 + 案例映射 + 测试契约（待复审）

> 状态：`draft_v2_pending_rereview`。**未生效**；夹具 `meta.interpretation_rules[1]` **仍未改**（待复审通过 + 人类批准后落地）。
> 修订基础：独立审查意见 `docs/H-8-7-独立审查意见.md`（`151942f`）§4.1 / §4.2 / §4.3 / §4.4 —— **逐字采用**，仅按人类 4 项裁决做 3 处删改（见 §三）。
> v1 结论为**不通过**，本版不是 v1 的局部修补，而是按审查者条文重写。

## 一、人类四项裁决（本版硬约束，逐条体现）

```yaml
normalized_domain: { decision: boolean, unknown: prohibited }
interval_constructible:
  decision: promote_to_contract_field
  requires: [formal_definition, type_and_allowed_values, producer_consumer_contract, independent_semantics]
  implication_to_normalized: prohibited
start_authoritative: not_approved_for_contract
end_authoritative: not_approved_for_contract
H7: { decision: case_specific_ruling, generalization: prohibited }
K2_02/K2_06: { normalized: false }
```

追加裁决：`K4-01` 从 `calendar_rule` 反例映射移除；正确反例集 = `K2-01`/`K2-02`/`K2-06`/`K7-01`；`K2-03`/`K2-05` **不得**宣称"维持 `normalized=true`"；测试须修补识别力。

## 二、`I-cal-2'` 条文（采用审查者 §4.1 全文，7 条）

> 以下 7 条逐字采用审查者提供的替换文本（含层级聚合、封闭白名单 W1–W7、`false` 三情形、`unknown` 冻结、三层分离、保留条款）。
> 完整文本见 `docs/H-8-7-独立审查意见.md` §4.1（行 249–285）。
> **落地方式**：整串替换 `K1-K7.json` · `meta.interpretation_rules[1].rule`。

**v2 对审查者文本的 3 处删改（均因人类裁决）：**

| # | 审查者原文 | v2 处理 | 依据 |
|---|---|---|---|
| 1 | §4.3 `P-2` 要求"补 `interval_constructible` / `start_authoritative` / `end_authoritative` 断言" | **删去两个 `authoritative` 字段**，只保留 `interval_constructible` | 人类裁决 2.2：两个 authoritative **暂不升为契约字段**，不得作为 `normalized` 的判断条件 |
| 2 | §4.1 第 3 条判据用 `start`/`end` 候选集合 | **保持**（未引用 `authoritative`），并在 §四补 `interval_constructible` 的契约定义 | 人类裁决 2.1：`interval_constructible` 升契约字段但**不得**进 `normalized` 必要条件式 |
| 3 | §4.1 第 5 条 `unknown` | **保持**并强化为硬约束：值域 boolean，**不得输出 `unknown`、不得以 `unknown` 构造样本** | 人类裁决 1：不引入 `unknown` |

## 三、`interval_constructible` 契约定义（新增，人类裁决 2.1 要求）

```yaml
interval_constructible:
  type: boolean
  values: [true, false]
  definition: >
    该时间窗的 start / end 能否在适用构造规则下唯一构造为满足 start < end 的半开区间。
    true  = 存在唯一合法构造；false = 不存在（0 个合法候选、≥2 个互斥候选、或端点不可解析）。
  producer: 时间窗解析/归一化模块（当前未实现，属设计缺口）
  consumers:
    - normalized 判定（仅作为输入事实之一，不得直接映射）
    - relation 计算的前置检查（false ⇒ relation: unknown）
  unknown_handling: 无法判断时不得默认 true；按 false 处理并在 fact_basis 记录原因
  independence:
    - "interval_constructible 与 normalized 是两个独立语义状态"
    - "不得仅凭 interval_constructible 推导 normalized"
    - "不得仅凭 normalized 推导 interval_constructible"
  derivation_to_relation: "interval_constructible=false ⇒ relation=unknown（允许）"
  derivation_to_normalized: PROHIBITED
```

> **注意**：本定义**不**把 `interval_constructible` 放进 `I-cal-2'` 的必要条件式。`I-cal-2'` 3.a–3.e 中与"可构造"相关的是"候选集合恰有 1 个元素"，那是**独立的事实判定**，不是读 `interval_constructible` 字段。

## 四、案例映射（采用审查者 §4.2 全表，12 行）

> 逐行采用（含行号与可核依据）。要点摘录：

| case | 断言现状 | 新条文下 | v1 差异 |
|---|---|---|---|
| `K1-01` | `must=[true]` | `true`（3.a/3.c） | v1 **漏列正向断言** |
| `K2-01` | `must=[false]` | `false`（3.a+3.b） | v1 只归 2.b |
| `K2-02` | `must=[false]` | `false`（3.b+3.a） | v1 需补 3.a |
| `K2-06` | `must=[false]`、`must_not=[true]` | `false` | v1 未提 `must_not` |
| `K4-01` | `must=[false]` | `false`（3.b+集合级聚合） | **前提不适用 §13.7① → 移出 calendar_rule 反例集** |
| `K7-01` | `must=[false]`、`must_not=[true]` | `false`（3.b） | **v1 漏列**（唯一证明 `basis=normalized_relative` 与 `false` 并存） |
| `K3-02` | `must=[false]` | `false`（4.b） | v1 漏列 |
| `K4-02` | `must=[true]` | `true`（3.a–3.e 全过） | v1 **漏列正向断言** |
| `X9-05` | `must=[false]` | `false`（3.a+4.b） | v1 归 2.c 有误 |
| `K2-03` | **无比较级断言**，仅窗口层 `true` | 窗口层 `true`；比较级无断言 | v1 称"维持 true"**不准确** |
| `K2-05` | 同上 | 同上 | 同上 |
| 其余 16 条 | 无该断言 | 不适用；**无断言 ≠ true** | v1 未声明 |

**反例集（人类裁定）**：`K2-01`、`K2-02`、`K2-06`、`K7-01`。

## 五、测试契约（采用审查者 §4.3，按人类裁决调整 P-2）

| 编号 | 样本要求 | 期望 | 现状 |
|---|---|---|---|
| **P-1** | 两侧显式绝对时刻、端点可解析、无 daypart | `normalized=true` | 已有 `K4-02` |
| **P-2** | 相对表达 + 三件套齐备 + 端点**仅**由日历边界定值；**只补 `interval_constructible` 断言**（`authoritative` 字段不补） | 窗口层 `true`、比较级 `true` | **缺** |
| **N-1** | 边界含日内时段词（现 5 条形态） | `false` | 已有 5 条 |
| **N-2** | 孪生对：`start/end` 逐字节相同且 `ic=true`；A 侧 `basis=explicit`、B 侧 `basis=unknown` | A `true` / B `false` | **缺**（唯一能抓 `normalized := ic` 的样本对） |
| **N-3** | `calendar_rule=gregorian` + `timezone` 已知，但端点仍需 daypart 消歧 | `false` | 已有 |
| **D-1** | 错误实现矩阵 6 种：`:= true` / `:= (calendar_rule=='gregorian')` / `:= (basis!='unknown')` / `:= 三件套齐备` / **`:= (ic != false)`** / **`:= (relation=='unknown')`** 各须被 ≥1 条判错 | 6/6 捕获 | 前 4 种已捕获，**后 2 种未捕获** → 需 N-2 + 1 条 `ic=false / normalized=false` 但 `relation` 非 `unknown` 的样本 |
| U-1/U-2/U-3 | `unknown` 样本 | **不得构造**（值域 boolean） | 不可用 |

> **人类约束**：不得为制造测试差异而伪造样本；若 `normalized` 是输入条件的确定函数，**不要强求**"其他输入完全相同、仅 `normalized` 不同"的样本对。

## 六、`v3` 规范的两处指针（采用审查者 §4.4，待批准后落地）

1. `§1.9.1` S2「时间」项后追加一句指针（全文见审查意见 §4.4-1）；
2. `B-54` 核对项追加一句指针（全文见审查意见 §4.4-2）。

> 不复制规则正文；`v3` 内 `normalized` / `calendar_rule` / `归一化` 现命中 0，无既有条文需改写。

## 七、本版不动的对象（人类明确未授权）

- ❌ `K1-K7.json` · `meta.interpretation_rules[1]`（`I-cal-2` 原文仍逐字节未动）
- ❌ 任何夹具（K1–K7 / X1–X12）的断言取值
- ❌ `core/**`
- ❌ `docs/关联性标注规范-修订v3.md`
- ❌ `start_authoritative` / `end_authoritative` 不进契约

## 八、复审要点（供原独立审查者核对）

1. 7 条条文是否完整采用（含 W1–W7 封闭清单与禁项）；
2. 3 处删改是否恰当（尤其 P-2 去掉 authoritative 后，3.c 是否仍可核）；
3. `interval_constructible` 契约定义是否满足"定义/类型/生产者-消费者/独立语义"四项，且**未**被塞进必要条件式；
4. 案例映射 12 行是否与夹具行号一致（含 `K7-01`、`K3-02`、`K1-01`、`K4-02`）；
5. D-1 六种错误实现是否**均可被现有或待补样本捕获**（后 2 种仍缺样本，需在测试契约中登记为 gap）；
6. 是否引入任何新的 `ic ⇒ normalized` 或 `relation ⇒ normalized` 推导。
