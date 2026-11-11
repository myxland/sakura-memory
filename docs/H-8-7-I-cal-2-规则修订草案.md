# H-8-7：`I-cal-2` 规则修订草案（待独立审查，**未生效**）

> 状态：`draft_pending_independent_review`。**未修改夹具中的 `I-cal-2` 原文**（`meta.interpretation_rules[1]` 逐字节未动）。
> 依据人类 2026-11-11 12:3x 审查意见第 3 节：必须先形成正式规则条文 + 案例映射，经独立审查后才决定是否修改。

## 一、现行规则（`I-cal-2`，原文保留）

> 当两侧窗口都按公历日历规则展开时，`normalized = true`。

**问题**：把"日历展开条件"直接当作 `normalized=true` 的**充分条件**。现有 4 条反例（K2-01 / K2-02 / K2-06 / K4-01）均满足"两侧公历展开"但 `normalized=false`。

## 二、拟定新条文（5 条）

**`I-cal-2'`（替代原条文）**

1. **`calendar_rule` 的职责**：只说明该时间表达**应采用什么日历规则展开**（如 `gregorian`），并规定周/日边界的日历算法。它**不证明**展开结果已可靠归一化。
2. **`normalized=true` 的正向条件（全部满足才成立）**：
   a. 该窗口的 `start`/`end` 可被**唯一构造**（不存在需由未定义语义消歧的多解）；
   b. 构造所依赖的每个语义单元都有**已定义的构造规则**（如 `09:00 → [09:00,10:00)`；`上午 → ?` 若未定义则不满足）；
   c. 构造结果 `interval_constructible = true` 且两侧端点 `authoritative = true`；
   d. `calendar_rule`／`timezone`／`basis` 仅作**记录**，不构成加分项。
3. **`normalized=false` 的适用条件**：有足够依据认定当前结果**未**成功归一化（如端点依赖未定义的 AM/PM 分界语义 → 只能得到非权威候选值）。
4. **`unknown` 与 `false` 必须区分**：
   - `false` = 有依据认定**未成功**；
   - `unknown` = 现有证据**不足以判断**归一化状态；
   - 不得为减少状态数量而把二者合并。
5. **三状态互不推导**：`precision`（边界精度元数据）／`interval_constructible`（能否可靠构造区间）／`normalized`（是否已成功归一化为权威可比较区间）**不得互相推导**；尤其**禁止**把 `interval_constructible=false → normalized=false` 写成通用规则（本轮 5 条的 `false` 是**个案裁决**，不是普遍推导）。

## 三、案例映射

| case | 反例依据 | 新条文下 | 说明 |
|---|---|---|---|
| **K2-01** | 右「十一点」无时段词，须依赖"「晚上」跨『到』分布"规则（**未定义**）；否则得倒置窗 | `normalized=false` | 违反 2.b |
| **K2-02** | `9`/`6` 有 AM/PM 二义；缺 `daypart→小时区间`构造表（12:00 归属、下午是否含 18:00） | `normalized=false` | 违反 2.b |
| **K2-06** | 与 K2-02 同构 | `normalized=false` | 违反 2.b |
| **K4-01** | 右「十一点」无时段词；日期/月窗部分虽可构造，但边界级 daypart 不可 | `normalized=false` | 违反 2.b（窗口整体） |
| **K2-03** | 「凌晨零点」= 00:00，**无歧义** | 维持原判（`normalized=true`） | 满足 2.a/2.b |
| **K2-05** | 同上（DST 样本，端点由日历边界唯一确定） | 维持原判 | 满足 2.a/2.b；**不得**因新规则反向套用 |
| **X9-05** | `start/end = null`，区间不可构造 | `normalized=false` | 违反 2.a/2.c（既有形态，不变） |

**为什么 K2-03 / K2-05 不受本次调整影响**：二者的端点由**已定义的日历边界**唯一确定，没有依赖任何未定义语义；新条文对它们是**满足**而非**推翻**。

## 四、需要配套的测试（建议，本轮不新增）

| 类型 | 建议样本 |
|---|---|
| 正例 | 两侧端点均由显式数字时间给出（如 `09:00–18:00`）→ `normalized=true` |
| 反例 | 端点依赖未定义 daypart 消歧 → `normalized=false` |
| 边界 | `calendar_rule=gregorian` + `timezone` 已知，但端点仍需消歧 → **必须** `false`（防"三件套齐备即 true"） |
| 区分力 | 构造一对样本，仅 `normalized` 不同、其余字段相同，验证判据能区分 `false` 与 `true` |
| `unknown` | 证据不足（如缺少 `timezone` 无法判定）→ `unknown`，**不得**填 `false` 或 `true` |

## 五、本轮不做的事

- ❌ 不修改夹具 `meta.interpretation_rules[1]`
- ❌ 不修改 K2-03 / K2-05
- ❌ 不新增 `qualifiers.left/right.daypart`
- ❌ 不新增测试样本（待本草案经独立审查后一并处理）

## 六、待独立审查确认的三点

1. 2.b 的"已定义构造规则"清单是否需要枚举（如 `date / hour / minute / 整点 → 最小半开区间`）；
2. `unknown` 的实际可达场景（当前 5 条均判 `false`，`unknown` 尚无样本）；
3. 新条文是否需要在 `docs/关联性标注规范-修订v3.md` 同步（涉及跨文档一致性）。
