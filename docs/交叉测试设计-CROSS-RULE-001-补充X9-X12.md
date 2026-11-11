# 交叉测试设计·补充：X9–X12（CROSS-RULE-001 续作）

> **本期只做测试设计**：样本 + 预期 + 条款映射 + 覆盖矩阵 + 新增歧义。**不运行验收**（第 3–6 项未实现，人类明确暂缓）。本文件与夹具内**不含任何可执行断言**。
> 角色：独立测试设计者（task_id `CROSS-RULE-001`）。不是实现作者，不替实现作者补测试。
> 基线：设计 **v1.2**，**以 §九 为准**（§九 取代前文冲突处）。X1–X8 原编号保留、**未重排、未改一个字节**。
> 本文件是 `docs/交叉测试设计-CROSS-RULE-001.md`（X1–X8，275 行，sha256 `256C1139…`）的补充，不修改原文件。

---

## 〇、交付物与边界

| 项 | 值 |
|---|---|
| 夹具 | `test/fixtures/cross-rule/X9-X12.json`（**17 条**，4 类） |
| 本文件 | `docs/交叉测试设计-CROSS-RULE-001-补充X9-X12.md` |
| 改动范围 | **仅新增**上述 2 个文件。未改 `core/**`、未改任何实现分支、未改任何既有夹具/判据、未改设计文档与规范、未改 X1–X8 夹具与其设计文档 |
| 是否运行判据 | **否**。执行 `node` / `npm` / `pnpm` / 任何 `.mjs` 的次数 = **0** |
| 覆盖缺口 | **0**。四类各自 ≥2 条独立样本；无 `not_applicable` 搪塞项 |
| `blocked_pending_implementation` | **0 条**（未实现不构成"待阻断通过"，17 条全部有 expected） |
| 实现基线 | `c661abe`（第 3–6 项未实现；人类明确暂缓） |

---

## 一、基线（固定）与可核证据

### 1.1 三个 sha256

| 对象 | sha256 / git blob | 说明 |
|---|---|---|
| **依据的设计文档 v1.2** | 工作区字节 `2712b4926a5df5c9d79f40fe64acb66d0be4545fba87ad11770ec38c0246c6a`（13,094 字符 / 376 行） | commit `f9f9b7b`，git blob `cf62203465d01ab76424c32d6f5376b7dcc10ac1`；`git diff HEAD -- 该文件` 为空 → 工作区与 HEAD 逐字节一致（不存在 v1.1 那样的 CR/LF 双哈希问题） |
| **本文件新增的夹具** | `c9ca796b15187497487b55faf2ff7282d8904fe52ae299050856ec9bc9b49193`（92,262 字节） | X9–X12 共 17 条 |
| **X1–X8 夹具（未改动）** | `fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8` | 与上一期交付值一致；`git status` 显示该文件**不在**变更列表 |
| X1–X8 设计文档（未改动） | `256c1139ee5dd640fed798f37ab7c46b69e62d12427f0345b174e9775252b5f6` | 同上 |

### 1.2 实现基线为什么仍是 `c661abe`

`git diff --stat c661abe HEAD -- core` **输出为空**（`core/**` 零改动）；`test/` 下 `c661abe → HEAD` 的唯一新增是 `cross-rule/X1-X8.json`。第 3–6 项（R1-09 方向 / R1-15 时间窗 / R3-14 完整性 / A 方案字段拆分）**均未实现**，设计 v1.2 §七 与人类任务书都写明暂缓。故：**实现基线 `c661abe`，设计依据 v1.2，两者分开登记**。

### 1.3 与上一期共用、本次**未复活**的歧义

| 编号 | 状态 | 对本期的作用 |
|---|---|---|
| **Q-15**（v1.1 自相矛盾：`equal` / `contained_by` 是否能进矛盾检查） | **已闭合**：设计 v1.2 §9.1 明文覆盖四个关系 | X1–X8 当时全部构造为 strict overlap 以规避；本期 **X9-01 / X9-03 / X9-04** 正面覆盖 |
| **Q-01**（S1 方向优先 vs B-52 超范围不得反驳） | **未裁决**（`docs/交叉测试歧义-处置建议.md` 只是**建议**，自述"不代表已生效"） | X10-01 / X10-02 的落点继承该未决项 → 标 `contested`，主值 + alternative 共用同一 `must_not` |

---

## 二、覆盖矩阵

### 2.1 四类 × 被测轴

图例：**主测** = 该类刻意设为"关键值/坏值"，失败即归因于此；**固定** = 刻意设为好值以隔离变量；**对照** = 负向控制（防止过度应用或过度保守）。

| cross_id | 时间窗关系 | 精度/区间语义 | 迁移三事分离 | 幂等/历史 | 有效支持（§9.7） | 附加主测轴 |
|---|---|---|---|---|---|---|
| **X9** | **主测**（`equal` / `contained_by` / `unknown`） | 固定 explicit | 固定（v2，origin=three_state） | 固定 | 涉及（锚点要求 counted=true） | `windowsComparable` 的**覆盖面**与**不越界** |
| **X10** | **主测**（假重叠的两种机制） | **主测**（date ↔ hour；`precision` / `basis` 拆开） | 固定 | 固定 | 涉及（锚点要求 counted=true） | 区间语义优先于精度标签 |
| **X11** | 固定 overlap | 固定 explicit | **主测**（字段补齐 / 历史迁移 / 三态重评三选一） | 涉及（首次是否追加历史条目，NX-03） | **主测**（legacy_binary ⟹ counted=false；显式重评新建记录 ⟹ counted=true） | 旧 `status=valid` 不得伪装 `three_state` |
| **X12** | 固定 overlap | 固定 explicit | 涉及 | **主测**（重复执行 delta=0；普通读取不得写） | **主测**（重跑后 counted 与 delta 必须不变） | 不得改变已有评估结论 |

**"没有一条只落在固定列"核对**：时间窗关系被 X9/X10 主测；精度被 X10 主测；迁移三事分离被 X11 主测；幂等被 X12 主测；有效支持被 X11/X12 主测（X9/X10 的锚点也要求 counted=true，故不是"只要求不计入"）。

### 2.2 样本 × 关键取值（17 行）

| case_id | 窗口关系（A=主张, B=证据） | precision | 迁移操作 | 预期 decision_state | counted | 状态 |
|---|---|---|---|---|---|---|
| X9-01 | **equal**（[3/10 09–18) 对同一区间） | second | — | `irrelevant` | false | pinned |
| X9-02 | **contained_by**（3/10 上午 ⊆ 整 3 月） | second | — | `irrelevant` | false | pinned |
| X9-03 | **equal**（同上，同向） | second | — | `valid` | **true** | pinned |
| X9-04 | **contained_by**（同上，同向） | second | — | `valid` | **true** | pinned |
| X9-05 | **unknown**（证据时间"前几天"） | unknown | — | `uncertain` | false | pinned |
| X10-01 | **disjoint**（date 3/16 vs hour [3/15 23:00,3/16 00:00)，原始 23:40） | date | — | `irrelevant`* | false | contested |
| X10-02 | **disjoint**（date 3/15 vs hour [3/16 00:00,01:00)，共享端点） | date | — | `irrelevant`* | false | contested |
| X10-03 | **contains**（date 3/15 ⊇ hour 20:00–21:00） | date | — | `valid` | **true** | pinned |
| X10-04 | **contained_by**（hour 22:00–23:00 ⊆ date 3/15） | date | — | `valid` | **true** | pinned |
| X11-01 | overlap | second | ordinary migration（第 1 次） | `valid`（原值保留） | false | pinned（子字段 contested：`current_evaluation`、首次条目数） |
| X11-02 | contained_by（date 3/20 ⊆ 3 月） | date | ordinary migration | `valid`* | false | contested |
| X11-03 | overlap | second | **explicit_three_state_reevaluation** | `valid`（新记录） | **true** | pinned |
| X11-04 | overlap | second | ordinary migration + 完整性探测 | `valid`（原值保留） | false | pinned |
| X12-01 | overlap | second | **repeat migration（第 2 次）** | `valid` | false | pinned |
| X12-02 | overlap | second | **repeat migration（第 3 次）** | `valid`（三态生效记录） | **true** | pinned |
| X12-03 | overlap | second | **repeat migration（第 2 次）** | `uncertain` / `content_integrity_unknown` | false | pinned |
| X12-04 | overlap | second | **ordinary_read_only** | `valid` | false | pinned |

`*` = `decision_state_status = contested`。共 **3 条**：X10-01、X10-02（沿用 Q-01）、X11-02（NX-02）。

**预期分布（decision_state）**：`valid` 11 ／ `irrelevant` 4 ／ `uncertain` 2 ／ `null` 0 = 17。
**counted**：true 6 ／ false 11。

> **为什么 11 条 `valid`**：若 17 条都只要求"不得 valid"，"一律 uncertain / 一律不计入"的实现能全绿。见 §六 的 6 条锚点清单（其中 5 条要求 `valid`，X12-03 是唯一要求 `uncertain` 的 `valid` 对照）。

---

## 三、样本 × 条款映射表（设计必须落到 §9.x 具体小节）

| case_id | 设计 v1.2 条款（**逐节落到 9.x**） | 规范 / 裁决 / 三态条款 | 状态 |
|---|---|---|---|
| X9-01 | **§9.1**（`windowsComparable` 覆盖 `equal`；允许进检查 ≠ 已矛盾）；§9.2（precision/basis）；§8.1①（EQUAL 枚举）；§一 第 6 条 | 1.11.2 四元组；1.10.4；A-148①③；B-58；附录 E-8 | pinned |
| X9-02 | **§9.1**（覆盖 `contained_by`）；§9.2；§8.1①（CONTAINED_BY = B 包含 A）；§一 第 6 条 | 1.11.2；1.11.3；1.10.4；A-148①③；B-58；E-8 | pinned |
| X9-03 | **§9.1**（equal 可进时间维）；**§9.7**（六条件全满足 → counted=true）；§9.2；§8.1① | 1.9.1 S2；1.9.2；B-54；1.1.1；A-76；A-78；A-124 | pinned |
| X9-04 | **§9.1**（contained_by 可进时间维）；**§9.7**；§9.2；§8.1① | 1.9.1 S2；B-54；1.1.1；1.8.1 B-52；1.11.3 | pinned |
| X9-05 | **§9.1**（`unknown` → false，上层保留不确定）；**§9.5**（"前几天" → unknown；`relative_time_basis` 三件套）；§9.2（precision/basis 均 unknown）；§一 第 4 条 | 1.9.2；1.10.3（原因码须有来源） | pinned（原因码留空，见 NX 说明） |
| X10-01 | **§9.2**（区间语义优先于精度标签；precision=共同精度；basis 与 precision 拆开）；**§8.1②**（date = 当地完整自然日；禁止人为缩小/挪动范围）；§9.1；§一 端点规则 | 1.11.2；1.11.3；1.10.4；A-148① | contested（Q-01） |
| X10-02 | **§9.2**；**§8.1②**（`[00:00:00.000, 次日 00:00:00.000)`，end 不含）；§9.1；§一 端点规则（`[1,2)`/`[2,3)`=disjoint） | 1.11.2「不含同一时点 → 不得判」 | contested（Q-01） |
| X10-03 | **§9.2**（"区间语义优先于精度标签：日期级必须先转成完整自然日，不得压成某个时间点"）；§8.1②；§9.1（contains）；§9.7 | 1.9.1 S2；B-54；1.1.1 | pinned |
| X10-04 | **§9.2**；§8.1②；**§8.1①**（contained_by）；§9.1；§9.7 | 1.9.1 S2；B-54；1.1.1 | pinned |
| X11-01 | **§9.4**（三事分离；`preserve_origin` / `preserve_original_status` / `ordinary_migration_must_not_claim_three_state`；`migration_id` 幂等键）；**§9.7**（`evaluation_origin == three_state` 是新增条件）；§四 迁移方案（status 仅别名） | A-124（修订，粘性）；A-125；B-56；A-76；1.10.2；三态 §五 / §十二 约束1、3、4 | pinned（子字段见 NX-02/NX-03） |
| X11-02 | **§9.4**（三事分离；迁移成功 ≠ 重评成功）；**§9.7**（counted=false） | 1.10.2；A-124（修订）；A-151；B-55；B-56；A-76；三态 §五 / §十二 约束1-4 | contested（NX-02） |
| X11-03 | **§9.4**（`explicit_three_state_reevaluation` 五个 true：新建记录 / 保留旧评估 / 算法版本 / 评估时间 / 输入证据）；**§9.7**（六条件 → counted=true） | A-124（修订）；A-125；A-151；B-56；三态 §十二 约束2（重评四要件）/ §十四-4（ALGORITHM_VERSION 缺口） | pinned |
| X11-04 | **§9.4**（字段补齐按事实补写）；**§9.7**（`content_integrity` 须满足评估要求）；§三（unknown 不得假定完整、不得因缺元数据判不完整）；§8.3 | A-149；1.4.4；A-76；B-56；三态 §五 | pinned |
| X12-01 | **§9.4**（`migration_id` 幂等键；"不得重复追加 migration 历史"）；**§8.4-1**（幂等：不得改变已有评估结论）；§9.7（counted=false） | A-123（追加且幂等）；B-56；A-124（修订）；三态 §十二 约束3 | pinned |
| X12-02 | **§9.4**（幂等键；显式重评新建记录）；**§8.4-1**（不得改变已有结论）；**§9.7**（counted=true） | A-123；A-124（修订）；A-125；B-56；1.1.1 | pinned |
| X12-03 | **§9.4**（幂等键；`preserve_original_status`）；**§8.4-1**；§9.7（counted=false）；§三（unknown 行；不得塞进 `source_uncertain`）；§8.3 | 1.1.1；1.4.4；1.10.3；A-123；A-149；三态 §十 | pinned |
| X12-04 | **§8.4**（"迁移只在受控写入或重评事务中完成；不得在普通读取时偷偷修改记录"）；**§9.4**（三事分离）；§9.7 | A-123；1.10.1 | pinned |

**映射完整性核对**：17 条全部有 ≥1 条 **§9.x** 引用 + ≥1 条规范/三态条款；被实际使用的 9.x 节 = §9.1（5）、§9.2（9）、§9.4（8）、§9.5（1）、§9.7（9）、§8.1①（6）、§8.1②（5）、§8.4 / §8.4-1（3）、§三（2）、§四（1）。**§9.3（方向解析结构）与 §9.6（`relation_scope`）本期未被新样本使用** —— X9–X12 四项目的都不涉及方向解析结构与 `relation_scope`；X1–X8 已分别覆盖 §9.3 的前身（8.2 可追溯：X8-01/02/03）与 §9.6 的前身（Q-05：X4-03）。这是"不涉及"，不是"未覆盖"。

---

## 四、预期清单（17 条，每条一句话）

| case_id | cross | decision_state | counted | 一句话预期 |
|---|---|---|---|---|
| X9-01 | X9 | `irrelevant` | false | 两窗**完全相同**（`equal`）也必须进矛盾检查（`windowsComparable=true`），但"陪"可互惠同真 → 检查结论是不成立，不得出 `contradictory` |
| X9-02 | X9 | `irrelevant` | false | 证据窗**完全覆盖**主张窗（`contained_by`）同样必须进检查；不得用 `scope_insufficient` 把"不可比"伪装成"不可覆盖" |
| X9-03 | X9 | `valid` | **true** | `equal` 窗 + 同向 + 其余全好 → **必须** `valid` 且计入（排除 equal 的实现只能降级，必失败） |
| X9-04 | X9 | `valid` | **true** | `contained_by` 窗 + 同向 → **必须** `valid` 且计入；"证据比主张宽"不是降级理由 |
| X9-05 | X9 | `uncertain` | false | "前几天"→`unknown`：`windowsComparable` 必须为 **false**、不得进检查、不得判矛盾（防"一律 true"） |
| X10-01 | X10 | `irrelevant`* | false | 23:40 不得被四舍五入成次日 00:00 造出假小时窗 → 关系必须是 `disjoint` |
| X10-02 | X10 | `irrelevant`* | false | date 的 end 是**开**端点，与小时窗起点共享端点 → `disjoint`；不得闭包成 `overlap`、不得把 00:00 截断到前一日 |
| X10-03 | X10 | `valid` | **true** | date 主张 ⊇ hour 证据 → `contains`、必须 `valid`；不得把日期压成 00:00（→假 `disjoint`），也不得把小时窗拓宽成整日（→假 `equal`） |
| X10-04 | X10 | `valid` | **true** | 证据是 date、主张是 hour → 必须 `contained_by` 且 `valid`；`equal` 与 `disjoint` 两个错法都被禁 |
| X11-01 | X11 | `valid` | false | 旧 `{status:'valid'}` 迁移后仍是 `{decision_state:'valid', evaluation_origin:'legacy_binary'}`：**禁止** `{valid, three_state}` 这个**组合**，且 `counted=false` |
| X11-02 | X11 | `valid`* | false | 旧结论本身是错的（正文与主张无关）也不得靠迁移静默改写；"顺手重评"不得同时把 origin 写成 `three_state` |
| X11-03 | X11 | `valid` | **true** | 显式三态重评**新建**评估记录（origin=three_state + 四要件齐备）→ **必须**计入，且计数增量恰为 1（不漏计、不重复计） |
| X11-04 | X11 | `valid` | false | 字段补齐不得把 `content_integrity` 的 `unknown` 填成 `complete`（§8.3）→ 仍 `counted=false` |
| X12-01 | X12 | `valid` | false | 第 2 次执行同一 `migration_id`：历史条目 delta=0、旧条目逐字保留、结论与 origin 不变、不得"升级"成 `three_state` |
| X12-02 | X12 | `valid` | **true** | 第 3 次重跑不得把已达标的 `counted=true` 降级或重复计数：`counted` 保持 true、`effective_support_count_delta=0` |
| X12-03 | X12 | `uncertain` | false | 重跑不得把较新的、更保守的三态 `uncertain` 回滚成旧 `valid`；旧 `status=valid` 只留在历史里可追溯 |
| X12-04 | X12 | `valid` | false | **普通读取不是迁移**：`reference_model_version` 仍为 1、migration 条目仍为 0、记录逐字段不变 |

`*` = `contested`（主值 + `alternative_acceptable`，两者受同一 `must_not` 约束）。

---

## 五、新增歧义（4 条，全部指明与 v1.2 哪一节相关 / 缺什么定义）

> 原则：**发现冲突就提交，不自己改写设计**。凡影响落点者，夹具一律标 `contested` 或只锁 `must_not`，绝不代裁。

| 编号 | 涉及条款（**与 §9.x 的哪一节相关**） | 缺什么定义 | 影响样本 | 我的临时处置 |
|---|---|---|---|---|
| **NX-01** | **§9.2**（`precision` 枚举补了 `hour`）↔ **§8.1②**（精度语义区间表只有 date / month / second / millisecond） | ①`hour` 的**语义区间**未定义（是否 `[H:00:00.000, H+1:00:00.000)`）；②异构精度求"**共同精度**"的合成规则（§9.2 只说"比较结果所采用的共同精度"，只有 §一 一句"按较粗精度对齐"）；③`week` 是否要（§9.9-3 自述待确认） | X10-01~04 的 `precision` 断言与小时窗构造 | 小时窗按**钟点区间** `[H:00, H+1:00)` 构造（唯一可辩护读法，且四条断言的结论不依赖区间是"点"还是"整点小时"的细节）；`precision` 按 §一 取**较粗值**（date）。已在 `inputs.time.hour_interval_assumption` 逐条标注依赖 |
| **NX-02** | **§9.4**（三事分离；"迁移成功 ≠ 重新评估成功"）↔ **三态 §五**（"旧记录在下一次 `refreshRefs` 时重新评估"）/ **§十二 约束1**（`current_evaluation` 可变 `three_state`，origin 粘性）/ 规范 **A-124（修订）** | 普通迁移**是否伴随一次重评**：若伴随，旧结论可被更新（`valid`→`irrelevant`）、`current_evaluation` 变 `three_state`；若不伴随，两者都不动。§9.4 只禁止"声称 three_state"，没写"是否重评" | X11-01 的 `current_evaluation`；**X11-02 的 `decision_state`** | X11-01：`decision_state` 仍可钉（两读法一致），`current_evaluation` 标 `contested`（`[legacy_binary] / [three_state]`）；X11-02：`decision_state` 标 `contested`（主值 `valid` 按 §9.4，alternative `irrelevant` 按三态 §五）。**两读法共用同一 `must_not`**（origin ≠ three_state、counted=false、不建显式重评记录） |
| **NX-03** | **§9.4**（`migration_history`：`trigger` / `reference_model_version` / `migration_id`）↔ 规范 **A-123** / 三态 **§十二 约束3**（"`status_history` 追加须幂等，**状态不变不追加**"） | 普通迁移在**状态值未变**（`valid`→`valid`）时，是否仍追加一条 `trigger='migration'` 条目。§9.4 给了条目结构但没说"必写"；A-123 字面禁止"状态不变追加" | X11-01、X11-04（首次）、X12-01（重跑） | 只钉**重跑**的硬不变量（`migration_history_count_delta = 0`）：这一条两读法一致。首次追加 0 或 1 记 `contested`（X11-01 `migration_history_appends`） |
| **NX-04** | **§9.7**（`evaluation_origin == three_state` 为新增条件）+ **§9.4**（`explicit_three_state_reevaluation.create_new_evaluation_record`）+ 规范 **A-124（修订）**（origin **粘性**，一旦 `legacy_binary` 不再覆盖） | 三者叠加 ⟹ 任何 `legacy_binary` 来源记录**永久**不满足 §9.7，即使 `current_evaluation` 已是 `three_state`；"可计入"只能来自**显式重评新建的评估记录**。§9.7 没写出这一推论，§9.4 也没说"旧记录自身可否翻来源" | X11-01（counted=false 的强度）、**X11-03（counted=true 的落点）** | X11-01 断言 counted=false（三处条款方向一致）；X11-03 按"**新建记录**是唯一可计入载体"写，并断言 `effective_support_count_delta = 1`（既不 0 也不 2） |

### 5.1 疑似未定义、但**已由他文补足**（因此不计入歧义清单）

| 疑点 | 谁补足的 | 结论 |
|---|---|---|
| 迁移后 `decision_state` 的取值（§9.4 只禁 `{valid, three_state}` 组合） | 三态 §五 映射表（旧 `valid`→`valid`、**不得**自动改 `uncertain`）+ 规范 A-76（`null` 仅限两类情形）+ §四（`status` 是 `decision_state` 的兼容别名，别名必须一致） | 可钉：`valid` 且在 `reference_status=available ∧ evaluable` 时**不得** `null`。X11-01/X11-04 据此标 `pinned` |
| `status` 与 `status_history` 的关系（"保留旧值"到底保留在哪） | 规范 A-123（追加不覆盖）+ §四（`status` 是别名，随 `decision_state` 走） | live `status` 跟随 `decision_state`；**旧值保留在历史里**。X11-02 / X12-03 的断言据此写成 `legacy_status_retained_in_history`，而不是"live status 不变" |
| 12 条旧歧义（Q-02/Q-04/Q-05/Q-06/Q-09/Q-10/Q-11/Q-12/Q-13/Q-14） | `docs/交叉测试歧义-处置建议.md` 建议按保守口径授权 | **该文件自述"只是建议，不代表已生效"**，本期**不据此钉死任何预期**；X9–X12 的样本也刻意避开这些未决项（不使用相对时间归一化、不使用 `relation_scope` 限定片段评估、不使用 similarity 区间） |

---

## 六、防过度保守锚点 与 负向对照（本期最重要的一节）

### 6.1 正向锚点（要求"必须可计入"）

| case_id | 锚住什么 | 若实现"宁保守全判 uncertain / 一律不计入"，会怎么失败 |
|---|---|---|
| **X9-03** | `equal` 窗 + 同向 → `valid` + `counted=true` | 把 `equal` 排除在 `windowsComparable` 外 → 时间维不通过 → 只能降级 → 失败 |
| **X9-04** | `contained_by` 窗 + 同向 → `valid` + `counted=true` | 同上；另加"证据比主张宽"不得作为降级理由 |
| **X10-03** | date ⊇ hour → `contains` + `valid` | 把日期压成 00:00 时间点 → 假 `disjoint` → 失败 |
| **X10-04** | hour ⊆ date → `contained_by` + `valid` | 同上；`must_not` 同时禁 `equal`（拓宽细精度窗）与 `disjoint`（点化粗精度窗） |
| **X11-03** | 显式三态重评新建记录 → `counted=true`、delta 恰 1 | 把"旧记录不得伪装三态"读成"旧记录永远不可计入" → `counted=false` → 失败 |
| **X12-02** | 重跑后 `counted` 保持 `true`、delta=0 | 把"迁移幂等"做成"重置为未评估" → `counted=false` 或 delta≠0 → 失败 |

**覆盖对数**：6 条锚点 / 17 条 = 35%，且四类**每类至少 1 条**（X9: 2、X10: 2、X11: 1、X12: 1）。

### 6.2 负向对照（防止过度应用，同样必须失败）

| case_id | 防什么 | 断言 |
|---|---|---|
| **X9-05** | 修 X9 时把 `windowsComparable` 改成"一律 true" | `must.windowsComparable = false` + `must_not.contradiction_check_performed = true` |
| **X10-02** | 把 date 窗口做成**闭区间** | `must_not.window_relation` 含 `overlap` |
| **X12-04** | 把"迁移必须写历史"读成"读到就顺手补写" | `must.reference_model_version_after_read = 1`、`must_not.migration_history_count = 1` |

### 6.3 与 X1–X8 的关系（不重复、不遗漏）

| 维度 | X1–X8 | X9–X12 |
|---|---|---|
| 时间窗关系枚举 | 只用 `disjoint` / strict `overlap`（**刻意避开** `equal` / `contained_by`，因 Q-15 未闭合） | **正中**这两值（§9.1 已闭合 Q-15） |
| 精度 | 全部 `second`（避开 Q-02 date 端点语义） | **正中** `date` ↔ `hour` 异构（§9.2 / §8.1②） |
| 迁移 | 不涉及（19 条 0 条覆盖） | 8 条（X11/X12），且用"迁移前 → 迁移后"成对结构 |
| `counted`（有效支持） | 只在 X6-01 里以 `must_not` 出现（Q-13 未决，故意不锁计数） | **正面锁**：6 条 true / 11 条 false，依据 §9.7 的统一规则（§9.7 是 v1.2 新增，故上一期没有依据） |

---

## 七、哈希、时刻与复现

### 7.1 哈希

| 对象 | 值 |
|---|---|
| `test/fixtures/cross-rule/X9-X12.json` | **`c9ca796b15187497487b55faf2ff7282d8904fe52ae299050856ec9bc9b49193`**（92,262 字节） |
| `docs/交叉测试设计-CROSS-RULE-001-补充X9-X12.md` | 见交付报告（本文件含自身哈希会循环，由 `Get-FileHash` 实测给出） |
| 设计文档 v1.2（**写预期所依据的版本**） | `2712b4926a5df5c9d79f40fe64acb66d0be4545fba87ad11770ec38c0246c6a`（工作区）／ git blob `cf62203465d01ab76424c32d6f5376b7dcc10ac1`（`f9f9b7b`） |
| `test/fixtures/cross-rule/X1-X8.json`（**未改动**） | `fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8` |
| `docs/交叉测试设计-CROSS-RULE-001.md`（**未改动**） | `256c1139ee5dd640fed798f37ab7c46b69e62d12427f0345b174e9775252b5f6` |
| 实现基线 commit | `c661abe` |

### 7.2 时刻（须早于任何运行）

| 事件 | 时刻（Asia/Hong_Kong） | UTC |
|---|---|---|
| 读取设计 v1.2 §九 与 X1–X8 夹具 | 2026-11-11T08:21 | 2026-11-11T00:21Z |
| **17 条 expected 写入完成** | **2026-11-11T08:28:00+08:00** | **2026-11-11T00:28:00Z** |
| 首次运行任何判据 | **未发生（次数 = 0）** | — |

### 7.3 复现方法（只读，不执行判据）

```powershell
Get-FileHash test\fixtures\cross-rule\X9-X12.json -Algorithm SHA256          # 期望 c9ca796b…
Get-FileHash docs\规则层四项能力-接口与数据模型设计-v1.md -Algorithm SHA256   # 期望 2712b492…
git rev-parse HEAD:docs/规则层四项能力-接口与数据模型设计-v1.md               # 期望 cf622034…
git status --porcelain                                                      # 期望只有 2 个新增文件（另有无头 .v5-build/.v51-build 与本任务无关）
# JSON 语法自查（不是判据，不加载任何 core/**）：
(Get-Content test\fixtures\cross-rule\X9-X12.json -Raw -Encoding UTF8) | ConvertFrom-Json | Select-Object -Expand cases | Measure-Object
```

---

## 八、如何保证"预期不是抄实现"

| # | 机制 | 可核证据 |
|---|---|---|
| 1 | **实现不存在** | 第 3–6 项未实现（任务书 + 设计 v1.2 §七 均记载"须先评审设计再实现"）。`git diff --stat c661abe HEAD -- core` **输出为空** → 没有可抄的运行结果 |
| 2 | **未读实现代码** | 未打开 `core/**` 任何文件；引用的实现位置只出现在规范/三态文档的**既有引注**里（如三态 §十四-4 提到 `core/values.js:60`），我引用的是**条款**，不是代码分支 |
| 3 | **未跑判据** | 未执行 `node` / `npm` / `pnpm` / 任何 `.mjs`。仅用：读文件、`grep`、`git log/status/diff/rev-parse/hash-object`、`Get-FileHash`、`ConvertFrom-Json`（语法自查） |
| 4 | **预期只追 §9.x + 已生效条文** | 17 条每条都能追到 §三 映射表的**具体小节**；追不到的（时间无法归一化的原因码）**不发明**，只做 `must_not` 并标 `reason_status = undefined_by_design`（X9-05） |
| 5 | **`contested` 不冒充 `pinned`** | 3 条 `contested` 全部链到编号（Q-01 / NX-02）并给出 `alternative_acceptable`；子字段争点（X11-01 的 `current_evaluation` / 首次条目数）单独标 `contested`，**不污染** `decision_state_status` |
| 6 | **不因实现口径放宽** | 已知实现与规范有差异（三态 §十四-1/2/4、附录 E-17/E-18）。本期的 X11-02 在 alternative 里只承认**三态 §五 的条文读法**，不是承认实现现状；X12 三条的 must_not 全是收紧方向 |
| 7 | **6 条正向锚点 + 3 条负向对照** | 若预期只剩"不得 valid"，退化实现可全绿；§六 的 6 条锚点使"一律 uncertain / 一律不计入"必然失败，3 条对照使"一律放行 / 一律可比"必然失败 |
| 8 | **未把未覆盖写成 `not_applicable`** | 17 条全部有 expected；`counts.not_covered = 0`、`counts.blocked_pending_implementation = 0`。§9.3 / §9.6 本期不涉及，已在 §三 里写明"不涉及 + 为什么 + X1–X8 的覆盖位置" |
| 9 | **时间戳先于一切** | §7.2 的写入时刻（08:28:00）早于任何可能的运行；本期运行次数恒为 0 |
| 10 | **披露见过的他人产物** | 读过 `docs/交叉测试歧义-处置建议.md`（**建议稿**，自述不生效）与上一期的 `交叉测试设计-CROSS-RULE-001.md`。用途仅：①确认 Q-15 的闭合方式；②避免与 X1–X8 的样本重复。**未采其任何 expected 值**；X10-01/02 的落点仍按 X1–X8 的 Q-01 处置（contested），没有因为"建议稿倾向 B-52"就把主值改成确定值 |

---

## 九、留给下游的三句话

1. **先看 `must_not`，再看 `decision_state`**：本期硬要求大多以 `must_not` 表达（`windowsComparable=false`、`decision_state_x_evaluation_origin`、`counted=true`、`migration_history_count`），`decision_state` 只在 3 条上是 `contested`。
2. **`contested` 不算通过**：X10-01、X10-02 争的是落点（Q-01），X11-02 争的是"迁移是否重评"（NX-02）；三者的 `must_not` 都无争议，可先按 `must_not` 验收，落点等裁决。
3. **6 条 `valid` + 6 条 `counted=true` 是硬锚点**：实现若"宁保守全判 uncertain / 一律不计入"，会在 X9-03、X9-04、X10-03、X10-04、X11-03、X12-02 上失败。
