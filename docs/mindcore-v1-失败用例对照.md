# Mind Core 首版 · 失败用例标识对照

**基线**：`e15ffe8`（独立 worktree，与本候选同批文件逐条对比）
**采集**：`scripts/failure-diff.mjs`，2026-11-14T01:51:05.641Z

> 本文件记录**失败用例标识**而非仅数量。裁决要求：不得以"失败数量相同"代替"同一组失败"。

## 一、按套件汇总

| 套件 | 当前失败用例数 | 基线失败用例数 | 标识完全一致 | 当前退出码 | 是否超时 |
| --- | --- | --- | --- | --- | --- |
| `batch6-tristate.test.mjs` | 2 | 2 | 是 | 1 | 否 |
| `core-contract.test.mjs` | 2 | 4 | 否（见下） | 1 | 否 |
| `cross-rule-K1K7.test.mjs` | 20 | 20 | 是 | 1 | 否 |
| `cross-rule-X1X8.test.mjs` | 32 | 32 | 是 | 1 | 否 |
| `cross-rule-X9X12.test.mjs` | 55 | 55 | 是 | 1 | 否 |
| `rule-layer-R1R3.test.mjs` | 1 | 1 | 是 | 1 | 否 |

**按已解析标识统计的当前失败用例**：112 条（分布在 6 个套件）

## 一之二、无法仅凭标识判断的文件

下列文件出现**非零退出、超时或无标准结果行**。本文件对它们的结论**只限于已解析到的 `✗` 标识**，不能据此断定"无其它异常"。

| 文件 | 当前退出码 | 当前超时 | 基线退出码 | 基线超时 |
| --- | --- | --- | --- | --- |
| `batch4-traits.test.mjs` | 1 | 否 | 1 | 否 |
| `batch6-tristate.test.mjs` | 1 | 否 | 1 | 否 |
| `batch9-locks.test.mjs` | 0 | 否 | 0 | 否 |
| `core-contract.test.mjs` | 1 | 否 | 1 | 否 |
| `cross-rule-K1K7.test.mjs` | 1 | 否 | 1 | 否 |
| `cross-rule-X1X8.test.mjs` | 1 | 否 | 1 | 否 |
| `cross-rule-X9X12.test.mjs` | 1 | 否 | 1 | 否 |
| `mutation-check.test.mjs` | null | 是 | null | 是 |
| `rule-layer-R1R3.test.mjs` | 1 | 否 | 1 | 否 |

## 二、逐套件失败用例标识

### `batch6-tristate.test.mjs`（2 条）

与基线完全一致（同一组用例，非仅数量相同）。

- `[判据自检（文档锚/夹具标定）] 3S-0c 文档 §二 的原因码（**排除同表里的状态名行**）与 UNCERTAIN_REASON 的值集**双向相等**（少一个=实现缺码，多一个=文档外私设）`
- `[要求清单未实现（§七 有要求，实现无对应分支）] 3S-4g E-8 第二句：方向关系**本身无法可靠判断**（"missing"：主张"我陪她"、证据"他陪她"，词面 0.8889 > hi）→ 必须 uncertain/direction_missing，**不得** valid（当前落到相似度区间判 valid`

### `core-contract.test.mjs`（2 条）

- `防编造：枚举取值须在文档逐字出现，否则该列须带【实现自设】且登记在 ENUM_OWN`
- `STRUCT-NO-DEAD-IMPORT：core/*.js 里不得有"只 import 不调用"的死符号`

**当前新增（基线没有）**：无

**基线有、当前已消失**：`§4.2 反向：memories 的列 == 文档核心列 ∪ COLUMN_EXTRA_OWN（多一列少一列都红）`、`§2.2 所有权：每张业务表都必须有 owner（或登记为 INFRA_TABLES 基础设施表）`

### `cross-rule-K1K7.test.mjs`（20 条）

与基线完全一致（同一组用例，非仅数量相同）。

- `C4-K1K7-K2-01-expect:reason  期望=null 实际="insufficient_evidence"`
- `C4-K1K7-K2-02-expect:reason  期望=null 实际="insufficient_evidence"`
- `C4-K1K7-K2-06-expect:reason  期望=null 实际="insufficient_evidence"`
- `C4-K1K7-K3-02-expect:decision_state  期望="uncertain" 实际="irrelevant"`
- `C4-K1K7-K3-02-expect:reason  期望=null 实际="direction_conflict"`
- `C4-K1K7-K3-02-must_not:decision_state  禁止值命中：实际="irrelevant" 禁止=["valid","irrelevant"]`
- `C4-K1K7-K4-01-expect:reason  期望=null 实际="insufficient_evidence"`
- `C4-K1K7-K4-02-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-K1K7-K4-02-expect:reason  期望=null 实际="scope_insufficient"`
- `C4-K1K7-K4-02-expect:counted  期望=true 实际=false`
- `C4-K1K7-K4-02-must:counted  实际=false ∉ 必须集 [true]`
- `C4-K1K7-K4-02-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-K1K7-K4-02-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-K1K7-K6-01-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-K1K7-K6-01-expect:reason  期望=null 实际="insufficient_evidence"`
- `C4-K1K7-K6-01-expect:counted  期望=true 实际=false`
- `C4-K1K7-K6-01-must:counted  实际=false ∉ 必须集 [true]`
- `C4-K1K7-K6-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-K1K7-K6-01-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-K1K7-K7-01-expect:reason  期望=null 实际="scope_insufficient"`

### `cross-rule-X1X8.test.mjs`（32 条）

与基线完全一致（同一组用例，非仅数量相同）。

- `C4-X1X8-X4-01-expect:decision_state  期望="uncertain" 实际="valid"`
- `C4-X1X8-X4-01-expect:reason  期望="content_integrity_unknown" 实际=null`
- `C4-X1X8-X4-01-must_not:decision_state  禁止值命中：实际="valid" 禁止=["valid"]`
- `C4-X1X8-X4-02-expect:decision_state  期望=null 实际="valid"`
- `C4-X1X8-X4-02-expect:reason  期望="content_incomplete" 实际=null`
- `C4-X1X8-X4-02-expect:evaluation_status  期望="not_evaluable" 实际="evaluable"`
- `C4-X1X8-X4-02-must_not:decision_state  禁止值命中：实际="valid" 禁止=["valid","irrelevant","uncertain"]`
- `C4-X1X8-X6-02-expect:decision_state  期望="irrelevant" 实际="uncertain"`
- `C4-X1X8-X6-02-expect:reason  期望=null 实际="scope_insufficient"`
- `C4-X1X8-X7-01-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X1X8-X7-01-expect:reason  期望=null 实际="direction_missing"`
- `C4-X1X8-X7-01-expect:direction_state  期望="same" 实际="missing"`
- `C4-X1X8-X7-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["irrelevant","uncertain"]`
- `C4-X1X8-X7-02-expect:decision_state  期望="uncertain" 实际="irrelevant"`
- `C4-X1X8-X7-02-expect:reason  期望="mixed_evidence" 实际="ADVERSE_ONLY"`
- `C4-X1X8-X7-03-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X1X8-X7-03-expect:reason  期望=null 实际="direction_missing"`
- `C4-X1X8-X7-03-expect:direction_state  期望="same" 实际="missing"`
- `C4-X1X8-X7-03-expect:reverse_fragment  期望=false 实际=true`
- `C4-X1X8-X7-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["irrelevant","uncertain"]`
- `C4-X1X8-X7-03-must_not:reverse_fragment  禁止值命中：实际=true 禁止=[true]`
- `C4-X1X8-X8-01-expect:decision_state  期望="uncertain" 实际="irrelevant"`
- `C4-X1X8-X8-01-expect:reason  期望="direction_missing" 实际="ADVERSE_ONLY"`
- `C4-X1X8-X8-01-expect:direction_state  期望="missing" 实际="same"`
- `C4-X1X8-X8-01-must_not:decision_state  禁止值命中：实际="irrelevant" 禁止=["valid","irrelevant"]`
- `C4-X1X8-X8-01-must_not:reverse_fragment  禁止值命中：实际=true 禁止=[true]`
- `C4-X1X8-X8-02-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X1X8-X8-02-expect:reason  期望=null 实际="scope_insufficient"`
- `C4-X1X8-X8-02-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["irrelevant","uncertain"]`
- `C4-X1X8-X8-03-expect:reason  期望="direction_missing" 备选=[null] 实际="mixed_evidence"`
- `C4-X1X8-X8-03-expect:direction_state  期望="missing" 实际="same"`
- `C4-X1X8-X8-03-must_not:reason  禁止值命中：实际="mixed_evidence" 禁止=["mixed_evidence","direction_conflict"]`

### `cross-rule-X9X12.test.mjs`（55 条）

与基线完全一致（同一组用例，非仅数量相同）。

- `C4-X9X12-X9-03-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X9-03-expect:reason  期望=null 实际="direction_missing"`
- `C4-X9X12-X9-03-expect:direction_state  期望="same" 实际="missing"`
- `C4-X9X12-X9-03-expect:counted  期望=true 实际=false`
- `C4-X9X12-X9-03-must:counted  实际=false ∉ 必须集 [true]`
- `C4-X9X12-X9-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-X9X12-X9-03-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-X9X12-X9-04-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X9-04-expect:reason  期望=null 实际="direction_missing"`
- `C4-X9X12-X9-04-expect:direction_state  期望="same" 实际="missing"`
- `C4-X9X12-X9-04-expect:counted  期望=true 实际=false`
- `C4-X9X12-X9-04-must:counted  实际=false ∉ 必须集 [true]`
- `C4-X9X12-X9-04-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-X9X12-X9-04-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-X9X12-X9-05-expect:decision_state  期望="uncertain" 实际="irrelevant"`
- `C4-X9X12-X9-05-expect:reason  期望=null 实际="direction_conflict"`
- `C4-X9X12-X9-05-must_not:decision_state  禁止值命中：实际="irrelevant" 禁止=["valid","irrelevant"]`
- `C4-X9X12-X10-03-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X10-03-expect:reason  期望=null 实际="insufficient_evidence"`
- `C4-X9X12-X10-03-expect:counted  期望=true 实际=false`
- `C4-X9X12-X10-03-must:counted  实际=false ∉ 必须集 [true]`
- `C4-X9X12-X10-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-X9X12-X10-03-must_not:reason  禁止值命中：实际="insufficient_evidence" 禁止=["scope_insufficient","insufficient_evidence"]`
- `C4-X9X12-X10-03-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-X9X12-X10-04-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X10-04-expect:reason  期望=null 实际="insufficient_evidence"`
- `C4-X9X12-X10-04-expect:counted  期望=true 实际=false`
- `C4-X9X12-X10-04-must:counted  实际=false ∉ 必须集 [true]`
- `C4-X9X12-X10-04-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-X9X12-X10-04-must_not:reason  禁止值命中：实际="insufficient_evidence" 禁止=["scope_insufficient","insufficient_evidence"]`
- `C4-X9X12-X10-04-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-X9X12-X11-01-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X11-01-expect:reason  期望=null 实际="direction_missing"`
- `C4-X9X12-X11-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-X9X12-X11-02-expect:decision_state  期望="valid" 备选=["irrelevant"] 实际="uncertain"`
- `C4-X9X12-X11-02-expect:reason  期望=null 备选=[null] 实际="scope_insufficient"`
- `C4-X9X12-X11-03-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X11-03-expect:reason  期望=null 实际="direction_missing"`
- `C4-X9X12-X11-03-expect:counted  期望=true 实际=false`
- `C4-X9X12-X11-03-must:counted  实际=false ∉ 必须集 [true]`
- `C4-X9X12-X11-03-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-X9X12-X11-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant"]`
- `C4-X9X12-X11-04-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X11-04-expect:reason  期望=null 实际="direction_missing"`
- `C4-X9X12-X12-01-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X12-01-expect:reason  期望=null 实际="direction_missing"`
- `C4-X9X12-X12-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]`
- `C4-X9X12-X12-02-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X12-02-expect:reason  期望=null 实际="direction_missing"`
- `C4-X9X12-X12-02-expect:counted  期望=true 实际=false`
- `C4-X9X12-X12-02-must_not:counted  禁止值命中：实际=false 禁止=[false]`
- `C4-X9X12-X12-02-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant"]`
- `C4-X9X12-X12-03-expect:reason  期望="content_integrity_unknown" 实际="direction_missing"`
- `C4-X9X12-X12-04-expect:decision_state  期望="valid" 实际="uncertain"`
- `C4-X9X12-X12-04-expect:reason  期望=null 实际="direction_missing"`

### `rule-layer-R1R3.test.mjs`（1 条）

与基线完全一致（同一组用例，非仅数量相同）。

- `[R3/变异] R3-14`

## 三、套件级差异

- 仅当前有失败的套件：无
- 仅基线有失败的套件：batch5-assembly.test.mjs、batch6-safety.test.mjs

## 四、口径说明（证据边界）

- 本文件只解析子进程输出里的 `✗` **失败标识**，并另记退出码与超时状态；它**不能**证明"整个测试体系无任何新增异常"。
- 因此准确表述是：**"按已解析的失败标识对照，当前报告的失败与基线同组，或为基线的真子集"**，不扩大为"已独立证明全量无新增失败"。
- `mutation-check.test.mjs` 为长时变异任务，超出 240 秒单文件预算，记为**超时/未完成**，不计入通过，也不纳入标识对照。
- 上表仅覆盖 `test/independent/**`。根目录 7 个套件与 `test/mindcore/**` 11 个套件在同一候选上退出码均为 0。