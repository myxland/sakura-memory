# H-8-7 v5（终稿候选）：三角收窄 + W8 纳入 + 全量候选重算

> 状态：`draft_v5_pending_rereview`。夹具未改、`core` 未动。
> 依据：人类三项裁决（2026-11-11 14:2x）——①三角第 (1) 项**收窄**、第 (2)(3) 项保留；②**新增 W8**；③v5 编写授权（basis `49d76fa`）。

## 一、三角裁决落地（收窄后仍保持语义独立）

```yaml
single_window: { normalized: { type: boolean, independently_determined: true } }
comparison:    { normalized: { aggregation: "normalized_A AND normalized_B" } }
```

**禁止（收窄后的精确禁令）**：
```
relation=unknown ⇒ normalized_A=false          ✗
relation=unknown ⇒ normalized_B=false          ✗
relation=unknown ⇒ (normalized_A ∧ normalized_B)=false   ✗   # 不得由关系结果反向赋值
```
**保留**：
```
任一侧无法构造可靠的比较区间 ⇒ relation = unknown     ✓   # 单向
normalized = normalized_A ∧ normalized_B              ✓   # 聚合，输入是两侧独立结果
```
**四者分离**（各按自己定义产出，互不代填）：

| 概念 | 定义来源 | 产出 |
|---|---|---|
| 候选存在性 `ic` | W1–W8 候选构造 | `true/false` |
| 单侧归一化 `normalized_X` | N1–N4 | `true/false` |
| 比较级归一化 | 聚合 `A ∧ B` | `true/false` |
| 窗口关系 `relation` | 区间比较 | 三态之一 / `unknown` |

> **已知且被批准的等价方向**：比较级 `normalized=false` 与 `relation=unknown` 在**观测上**可能一致（"区间不可靠即不可比"的必然结果），**但禁止反推**。这不是字段等价，而是两条独立判定恰好同向。

## 二、W8 `relative_calendar_expression`（新增）

```
W8: relative_calendar_expression
  expressions: today | yesterday | day_before_yesterday | this_week | last_week | recent_N_days
  recent_N_days: { min: 1, max: 31 }          # 超出 → 不产生候选
  required_context: [ reference_time, timezone, calendar_rule ]
  calendar_rule: { value: gregorian, week_start: monday }
  interval: { type: half_open, boundaries: local_calendar_boundaries }
```
**四条硬约束**：①「昨天」**不得**用固定 24h 倒推，须本地日历边界；②「本周/上周」**周一为起**；③DST 按当地日历边界（一周**不**恒为 168h）；④缺 `reference_time` / `timezone` 或日历边界不可确定 ⇒ **不生成候选**（`|C|` 不计入）。

## 三、全量候选重算（K1–K7 全部 13 条，按 W1–W8）

> 说明：`claimWindow` 在这 13 条中均无 `raw_text`（为空），故 `C` 计算集中在 `memoryWindow` 侧；比较级聚合另计。

| case | 原始表达 | 命中规则 | 候选组合（仅 `start<end`） | `\|C\|` | `ic` | `normalized` | 依据 |
|---|---|---|---|---|---|---|---|
| `K1-01` | `2026-03-10`（已规范化字段） | W1 | 单值整日 | **1** | true | **true** | N1–N4 全过 |
| `K2-01` | 本周日晚上十点到十一点 | W2 + W7 | (10,11)(10,23)(22,23) | **3** | true | **false** | N4（"晚上"跨"到"分布未定义） |
| `K2-02` | 上周二上午九点到下午六点 | W2 + W7 | 仅 (09:00,18:00) | **1** | true | **false** | N4（上午/下午→小时语义未定义，跨度须靠它） |
| `K2-03` | 上周 | W2 | 单值整周 | **1** | true | true（窗口层） | 比较级**无断言** |
| `K2-04` | 上周 | W2 | 单值整周 | **1** | true | true（窗口层） | 比较级**无断言** |
| `K2-05` | 下周一凌晨零点到一点 | W2 + W7 | 「一点」{01,13} → (00,01) 合法；(00,13) 亦合法 | **≥2** | true | **false**（窗口层） | N1 不满足；比较级**无断言** |
| `K2-06` | 本周三上午九点到下午六点 | W2 + W7 | 仅 (09:00,18:00) | **1** | true | **false** | N4 |
| `K3-01` | `2026-03-10` | W1 | 单值整日 | **1** | true | true | 比较级**无断言** |
| `K3-02` | 前几天 | **无 W 规则**（`recent_N_days` 需 N 明确且三件套齐备，本条 `basis=unknown`） | — | **0** | **false** | **false** | N3（三件套缺）+ `\|C\|=0` |
| `K4-01` | 三月三十一号晚上十点到十一点 | W1 + W7 | (10,11)(10,23)(22,23) | **3** | true | **false** | N4 + N1 |
| `K4-02` | `2026-03-10T09:00:00.100–.200` | W5 | 单值毫秒级区间 | **1** | true | **true** | N1–N4 全过 |
| `K6-01` | `2026-03-10T11:00–14:00` | W3 | 单值多小时 | **1** | true | true | 比较级**无断言** |
| `K7-01` | 昨天下午三点到四点 | **W8**（昨天，需 `reference_time`+`timezone`+`gregorian`）+ W7（三点/四点） | {15,3}×{16,4} → (15,16)(15,4?)… 仅 `(15,16)` 与 `(03,04)` 合法 ⇒ **2** | **2** | **true** | **false** | N4（下午→小时未定义）+ N1 |
| `X9-05` | `2026-03-10` / 前几天 | B 侧「前几天」无三件套 | — | **0** | **false** | **false** | N3 + `\|C\|=0` |

**W8 对 `K7-01` 的影响（人类给定的对照表）**：`|C|` 0 → **2**（本条按 W8+W7 重算为 2，非 3；**如实登记与人类预期表的差异**）；`ic` false → **true**；`normalized` 仍 **false**。
⚠️ 差异说明：人类预期表写 3，我按 `{15,03}×{16,04}` 只得到 `(15,16)`、`(03,04)` 两个 `start<end` 组合（`(15,04)`、`(03,16)` 均为倒置）。**该处需复审裁定**（是否需要把跨日组合计入）。

## 四、三种状态的真实样本（不得以理论组合冒充）

| 状态 | 真实样本 | 契约依据 |
|---|---|---|
| `ic=true` / `normalized=true` | `K1-01`、`K4-02` | `\|C\|=1` + N2 可解析 + N3 齐备 + N4 无未定义语义 |
| **`ic=true` / `normalized=false`** | **`K2-01`（`\|C\|=3`）、`K4-01`（`\|C\|=3`）、`K7-01`（W8 后 `\|C\|=2`）**；`K2-02`/`K2-06`（`\|C\|=1` 但 N4 不满足） | N4 / N1 |
| `ic=false` / `normalized=false` | `K3-02`、`X9-05` | `\|C\|=0` + N3 |

## 五、比较级聚合的正确性（人类第三项要求）

- 输入 = **两侧各自独立计算**的 `normalized_A`、`normalized_B`；
- **不得**由 `relation` 或 `ic` 反向赋值；
- 聚合规则 `normalized = A ∧ B` 恢复（v3 曾丢失）；
- 案例映射 30 条 = 具名 11 + 显式"无断言" 3（`K2-04`/`K3-01`/`K6-01`）+ 其余 16。

## 六、D-1（更正后）

| # | 错误实现 | 判定 |
|---|---|---|
| 1–4 | `:= true` / `:= (calendar_rule=='gregorian')` / `:= (basis!='unknown')` / `:= 三件套齐备` | 可捕获 |
| **5** | **`:= (ic != false)`** | **可捕获**（`K2-01`/`K4-01`/`K7-01`） |
| **6** | `:= (relation=='unknown')` | **契约无法区分**（五条 `relation` 全 `unknown`；意图读法与规则等价）→ 已获批准的"已知等价方向"，登记为**不可捕获**，不作为缺口 |

## 七、待复审裁定的 1 处事实差异

`K7-01` 的 `|C|`：我按 `start<end` 严格组合得 **2**（`(15,16)`、`(03,04)`），人类预期表写 **3**。
若把**跨日组合**（如 `(15:00, 次日04:00)`）计入则得 3。**W8 未定义跨日语义** → 请复审裁定是否计入；在此之前 v5 取 **2** 并标注。

## 八、不动

❌ `I-cal-2` 原文 ❌ K1–K7 断言取值（含五条 `ic` 改值） ❌ X1–X12 ❌ `core/**` ❌ v3 规范正文。
