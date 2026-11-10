# 第八轮独立审核 · 结论与处置

> 审核对象：`E:\WorkSpace\PersonalMemory`（`core/` 35 模块、`test/` 26 份、权威设计 `心智系统-总体设计-v3.2.7.md`）
> 审核时点：2026-11-10。两份组报告：[A 组](audit-round8-A.md)（648 行 / 229 条条目）｜[B 组](audit-round8-B.md)（287 行 / 12 项）
> **两位审核员都是独立 agent，只读审计，未改 `core/**`、`test/**`。**

## 一、结论（原文数字，不做美化）

| 口径 | 结果 |
|---|---|
| **A 组：按条目数** | 覆盖 **153** / 未覆盖 **49** / 不明 **27**（共 229 条）= **66.8%** |
| **A 组：按小节数** | 审的 16 节（§2–§17）里"每一条都覆盖"的节 = **0 节** |
| **B 组：运行时可达性** | 12 项 → 真可达 **3** / 条件可达 **3** / 未接线 **6** |
| 判据现状（审核员实测复核） | A 级 18 份 **4954/0**、B 级 7 份 **506/0** |

**一句话**：判据全绿 ≠ 系统完整。**"测试绿但生产不通"** 是这一轮最重要的发现（B 组的插桩实测直接证明：从真实 API 入口出发，六路召回实际只有 L+G 两路在跑）。

## 二、两组各自最重的话

### A 组（设计↔实现↔判据逐条）
- **0 节**做到"每条都覆盖"——所以**任何"某模块已完成"的说法都不成立**；
- 153 条"覆盖"里有一部分是"纯函数 + 判据"，**生产接线仍未覆盖**（报告 E043/E046/E105/E109/E110/E158 等）；
- 5 条 P0：§10.5 浏览器防护+三档鉴权未接线｜§10.1.1 多记忆 G2 聚合零调用者 + G1 第 5 项 Policy Gate 整体缺失｜§5.1 显著性门把 `memory_strength` 当 `sal`｜§9.2 outbox 只进不出｜§12.6 24 项文档一致性检查无实现（且 §16.7 引用的 `scripts/doc-consistency.mjs` 不存在）。

### B 组（运行时可达性）
- **"六路"实际只有 L+G**：`api.js` 的 `dlcm.assemble` 只传 `{db,query,privacyMode,now,available}` → 宿主塞 `ctx.queryVector` 也到不了；T/A/P 的 producer 只读 `opts.*Hits`（全仓无人写）；
- **信封在最常触发路径降级**：`mindErr` 造的是 plain Error，`toErrorResponse` 的 `instanceof` 判不过 → 宿主永远拿到 500；
- **`ORPHAN-EXPORTS` 把判据自己算作调用点** → 20+ 零调用者函数逃检（判据缺陷，比实现问题更值得记）；
- `relation` 默认 `kind` 不在 `RELATION_DELTAS` → delta 恒 `{}`，回执 before/after 是硬编码 0.5 的假值。

## 三、处置（按"实现错 / 判据错 / 设计未定"分类）

### 3.1 已修（实现侧，本轮完成并实测）

| 缺陷 | 修法 | 实测 |
|---|---|---|
| 信封降级（B①） | `mindErr` 改为返回真实 `MindError` 实例 | `POLICY_DENIED/403/request_id=req_9`（不再 500） |
| V/T/A/P 被 API 截断（B③） | `dlcm.assemble` 透传 `queryVector/timeAnchor/moodValence/intentions/graphSeeds/graphHops/topK` | 带 `queryVector` → `a[V] b[V]`；不带 → 全空（退化不伪造） |
| T/A/P 假 producer（B②） | 三路真算：T=|occurred_at−anchor|、A=|valence−moodValence|、P=intentions.memory_id 再退回文本相交 | T `a .50/c .33/b .03`、A `a .95/c .65/b .47`、P `a 1.0/c 1.0` |
| T 恒开副作用 | 原来把 `now` 当默认锚 → 每条候选都被 T 命中；改为**只在调用方显式给锚**时启用 | 8 条判据当场抓出后转绿 |
| `relation` delta 恒空（B④） | 默认 kind → `'interaction'`（已登记），状态优先读库里真实关系卡 | delta 非空 |
| `§5.1` 显著性门（A③） | 改走 `decay.salience` 五要素公式；**无要素信号 = 显式编码（通过）**，与旧行为兼容 | `novelty=1+goal=1`(.50)→入库；全 0→quarantine；显式 `salience=1`→入库 |
| `§10.1.1` 多记忆 G2 聚合（A②） | `aggregateEgress` 接线，覆盖**全部候选**（不只 egress），暴露 `g2Aggregate` | 必要证据被 policy 挡 → `degraded:true`/`REQUIRED_EVIDENCE_EXCLUDED_BY_POLICY`；不声明 → `degraded:false` |
| `§9.1` trace_id（A 判据缺陷 1） | API 出口统一补 `trace_id`；抛错时补 `requestId` | `memory.query/recall → trace_id='trace_9'` |
| `dlcm.js:917` 恒真 `ok`（A 判据缺陷 3） | `excluded.length >= 0` → 可失败判定 | — |

### 3.2 待修（判据侧，已派独立作者 `0198bfd9`）
1. `ORPHAN-EXPORTS` 排除 `test/**`（判据不算生产调用点）+ 允许 `RESERVED_EXPORTS` 登记豁免；
2. `I-env` 改双向：信封必须**恰好**含 `ok/data/error/trace_id`，14 方法逐个断言 `trace_id` 值；
3. `batch5-assembly:1887` 的 `ok('P-11e', true, …)` 恒真；
4. `§7.5` 自检 #4 `profile_valid` 恒真（`persons` 无 `status/is_current`）；
5. `batch9-locks:6/109` 文案仍称 v3.2.6 为"唯一权威"；
6. 断言 id 体系（12 份只有中文标签）；
7. **`G-05`/`G-06b` 仍用旧口径**（拿 `memory_strength` 当 salience）→ 改为五要素夹具，并加 `G-07`（显式编码豁免）/`G-08`（`memory_strength` 不得参与判门）。

### 3.3 未修（P0/P1，需排期；这是下一阶段的主线）

| # | 缺陷 | 级别 | 说明 |
|---|---|---|---|
| 1 | §10.5 五条浏览器防护 + 三档鉴权未接线 | P0 | `security.authorize` 零调用者；`server.js` 只有 bearer/回环，无 Host/Origin/CSRF/CORS |
| 2 | §10.1 G1 第 5 项"访问权限"（Policy Gate）整体缺失 | P0 | 与已修的多记忆聚合是两件事 |
| 3 | §9.2 outbox 只进不出 | P0 | 无消费者、无幂等、无 1s→2s→4s 退避、无死信 |
| 4 | §12.6 24 项文档一致性检查无实现 | P1 | §16.7 引用的 `scripts/doc-consistency.mjs` 不存在 |
| 5 | §9.1 中 §5.3 `reinforceMemory/touchRecalled` 零调用（只有衰减没有强化）、`retention_factor` 无生产者（0.20 权重恒 0） | P1 | 权重恒 0 意味着融合公式里有一项形同虚设 |
| 6 | §5.6.2 三档分流在 `dlcm` 组装路径缺失、§6.6 五道闸缺"证据闸"、§6.4 ΔS_max 死参数、§6.3/6.6 `injection_enabled`/`enabled` 死列、§6.5 `decayHabits/decayRelation/selfClaimActivation` 零调用、§5.5 `canReconsolidate` 零调用、§8.2 `solidifySkill` 零调用 | P1 | 均为"有函数无接线" |
| 7 | §4.1 四级口径映射表缺（文档给 43/29/13/64，实测 48 张表）、§4.4 `actor/access_source` 不强制必带 | P2 | 文档与实测口径需对齐 |

## 四、这一轮新增的方法论

- **77（新）**：**"判据全绿"不能推出"系统能跑"** —— 判据大多直接调库函数，绕过了 API/HTTP 入口。必须有一组"从真实入口出发"的可达性审核（插桩实测），否则 `enabled+implemented+executed` 这类自报字段可以完全脱离事实。
- **78（新）**：**"零调用者"检查若把判据文件算作调用点，就永远抓不到未接线** —— 判据不算生产调用点；豁免必须显式登记（`RESERVED_EXPORTS`）。

## 五、给下一阶段的建议顺序

1. **先收敛判据侧 7 条**（已在进行）→ 让"全绿"重新可信；
2. **再做 P0 四条**：outbox 消费链 → 浏览器防护/三档鉴权 → G1 Policy Gate → §5.3 强化链（`reinforceMemory/touchRecalled` + `retention_factor` 生产者）；
3. **然后 P1**：三档分流、五道闸证据闸、死参数/死列清理、`canReconsolidate`/`solidifySkill` 接线；
4. **最后**：`scripts/doc-consistency.mjs`（§12.6 24 项）+ §4.1 口径表；
5. 每完成一批 → 变异重跑（当前 v107：458 → 442 killed / 16 survived / 0 invalid / 1 retired）。


## 六、人类裁决（2026-11-10）：§7.5 #4 的实现边界

> **设计要求**：过期、被取代、撤回的档案不得被标记为当前有效。
>
> **第一版实际实现**：当前 schema 尚未提供统一的档案生命周期状态字段，因此第一版**不声称**能够直接验证档案是否过期、被取代或撤回。现阶段仅验证注入的稳定锚与数据库当前档案内容的**一致性**：宪法档案非空；注入正文包含数据库当前档案的必要关键内容；空注入不能通过一致性检查。
>
> **能力边界**：上述检查属于内容一致性检查，**不等价于**档案生命周期状态检查。不得据此宣称已经验证过期、被取代或撤回档案不会被标记为当前有效。
>
> **后续扩展**：当档案生命周期状态具备正式的数据载体、状态迁移规则和可验证查询接口后，再补充生命周期状态判据。**不得仅为使当前判据通过而虚构状态或放宽断言。**

### 落地（机器可读，防"以后悄悄升格"）

`core/assembly.js` 新增 `SELF_CHECK_CAPABILITIES`，并把能力边界随自检项一起返回：

```js
SELF_CHECK_CAPABILITIES.profile_valid = {
  scope: 'content_consistency',      // 只做内容一致性
  lifecycleChecked: false,           // **不**验证过期/被取代/撤回
  checks:    ['constitution_non_empty', 'injected_contains_profile_key', 'reject_empty_injection'],
  notChecked:['expired', 'superseded', 'withdrawn', 'is_current'],
  reason:    'schema 无档案生命周期状态载体（无同时具备 status 与 is_current 的表）；按裁决不虚构状态、不为通过而放宽',
  extendWhen:'生命周期状态具备正式数据载体 + 状态迁移规则 + 可验证查询接口后',
}
```

自检项 #4 的**名称与判据文字**也同步改口，不再声称生命周期语义：

| | 改前 | 改后 |
|---|---|---|
| name | 档案有效性 | **档案一致性（非生命周期）** |
| criterion | 过期/被取代/撤回的档案没有被标记为当前有效 | 宪法非空 + 注入正文含当前档案关键串 + 空注入不过（**不验证**过期/被取代/撤回） |

判据侧由独立作者加两条守边界（待办）：① `capability.scope === 'content_consistency'` 且 `lifecycleChecked === false`；② 自检项名称/判据文字**不得**出现"过期/被取代/撤回已验证"这类声称（否则红）。

## 七、后续进展（2026-11-10 晚）

| 第八轮的 P0/P1 项 | 状态 |
|---|---|
| §10.5 浏览器防护 + 三档鉴权 | ✅ 已修（61 条对抗性断言） |
| §10.1.1 多记忆 G2 聚合 | ✅ 已接线（`g2Aggregate`，必要证据被挡 → `degraded:true`） |
| §5.1 显著性门 | ✅ 改为五要素公式；顺带删掉 `passesGateSafe` 的**死参数**（阈值只认 §11） |
| §9.2 outbox 只进不出 | ✅ 消费链（认领/幂等/1s→2s→4s 退避/死信）+ OB-1…OB-11 |
| §5.3 只有衰减没有强化 | ✅ 强化链 + `retention_factor` 生产者（复合分按文档公式） |
| §6.5 习惯链 | ✅ 命中证据化（routine+reward）、防重放、升格可达 |
| §6.6 自我声称激活 | ✅ 证据化 + **R8-2 裁决**：`evidence_refs` + 派生计数 + 关联性/有效性两道校验 |
| §8.2 反复踩坑→固化技能 | ✅ stumbles 闭环 |
| **E111 证据闸** | ✅ **已关闭**：`EVIDENCE_GATE` + `OUTER_LOOP_GATE_ORDER` + `runOuterGates`；`runGates` 支持注入顺序（原来按固定 GATE_ORDER 迭代 → 证据闸永不执行）；`self.commit` **默认走外环**，证据闸在开头独立复核且先于票消费；EV-1…EV-10（88 条）｜修掉 D1–D4 |
| §12.6 24 项文档一致性 | ⏳ 未做 |
| 177 个零调用者导出 | ⚠️ 已出逐条处置（A 58 / B 20 / C 77 / D 22），D 桶与 W-1/W-2/W-4 已处理一部分 |
