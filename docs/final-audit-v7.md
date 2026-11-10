# 第七轮独立审核（两组合并）+ 本轮处置

> 审核方：两位独立审核员（A 组 §1–§9 / B 组 §10–§17），只读、未改任何文件。
> 实现方（我）：只按审核给出的**实现侧**证据改代码；判据/文档问题一律只登记不改。
> 数字时点：审核 A 组以 **23:13 快照**为准（审核期间我在接线，A 组已把漂移逐条记下）。

---

## 一、审核总量

| 维度 | A 组（§1–§9） | B 组（§10–§17） |
|---|---|---|
| 可判定条目 | **213** | **218** |
| `impl = done` | 150（含 2 条"判据漏"） | 141（含 21 条 code-only） |
| `impl = wrong` | 24 | 4 |
| `impl = none` | 39 | 29 |
| `runtime = runs` | 104（含常量/DDL 41） | 44 |
| `runtime = judge-only` | 64 | **87** |
| `runtime = none` | 45 | 87（文档项/none 混合） |

**两组的同一个结论**：`impl done` 里有**大量 judge-only**（A 47 条、B 87 条）——判据把函数写对了，但从 `api.js` 的 13 个方法出发走不到。这正是"系统真的会跑它吗"上不去的根因，也是本轮我改的东西。

---

## 二、本轮我按审核改了哪些实现（全部有实测）

| 审核条目 | 证据（审核给的） | 我改成什么 | 实测 |
|---|---|---|---|
| §5.2 事实取代完全失效 | `api.js` 不传 `value` → `memory.js:154-156` 条件恒假，两条同 `fact_key` 都 active | `memory.encode` 现在传 `value` / `quote` / `occurred_at` / `origin` / `epistemic_status` | 同 fact_key 两次 encode → 旧条 `superseded`、新条 `active` 且 `supersedes_memory_id='m1'` |
| §4.2 `quote` 校验后丢弃 | 校验在位但写库不传 → `stored quote=null` | 同上（`quote` 进库） | `quote='我住在杭州'` 落库 |
| §9.1 `memory.correct` 空转 | 返回 `{newId,status:'superseded'}` 但库里 0 变更 | 真落库：新条插入（supersedes 旧条）+ 旧条转 `superseded` + 写 `memory_events(kind=corrected)` | 出参 +2 条断言兼容（`evidenceCount` 已登记） |
| §9.1 `memory.restore` 不改状态 | 审计/事件都写了，`status` 仍 `archived` | 真改：`UPDATE … SET status='active' WHERE status IN ('archived','dormant')` | 恢复后 `status=active`，事件 `restored`、审计 `archive_revived` 都在 |
| §4.2 `memory.query` 无视全部过滤 | `SELECT * FROM memories LIMIT ?`，8 行全返回 | 按 `status/type/owner/fact_key/scope/text/from/to` 组 WHERE | 实测：`status=archived`→1 条、`type=semantic`→2 条、`owner=u2`→1 条、`text=北京`→1 条 |
| §7.5 重建 10 步**执行体**零调用者 | `dlcm.rebuild` 只回常量数组 | `dlcm.rebuild` 真跑 `runRebuild` | 10 步逐项 ok，第 9 步真写 `context_snapshots`（0→1 行） |
| §7.6 压缩四步零调用者 | 五个零件跨文件调用点 0 | 新增 `runCompaction`，`dlcm.assemble` 每次调用 | `slim` 档触发：四步齐全、≤400/≤200/≤3、`layer=3` 改日叙事 |
| §12.7 十条准入**全在测没人调的函数** | `api.recall → rank()` 从不准入 | `admitCandidates` 接进 `api.memory.recall` | L 单路 .08 过 / V 单路 .03 否 / 六路 .04 否 / 单路 .20 过 |
| §10.1.1 审批**可无限复用**（H-8） | `used_at` 只读不写，表里连列都没有 | `security.consumeApproval` 条件更新原子消费（不新增列，复用 `status='used'`+`decided_at`），`memory.forget` 给票即校验并消费 | 第一次 ok / 第二次 `already_used` / 换 action `actionHash_changed` / 不存在 `approval_not_found` |
| §10.4 软删空操作 | `memory.forget(hard:false)` 只 return 字符串 | 真写 `status='archived'` | `archived:true`，状态落库 |
| R69 `PARAM_RANGES` 键名漂移 | 写成 `rel_norm/mood_congruence/time_fit`（公式量名）→ 权重范围校验空转 | 改成 §11 的实际键 `rel/retention_factor/I/moodFit/timeFit` + 六个通道权重 | `rel=5` 被拒、`rel=0.45` 通过 |
| §14-6 缺 `busy_timeout` | 只有 WAL | `PRAGMA busy_timeout = 5000` | `PRAGMA busy_timeout` = 5000 |
| §5.6.2 融合 ①②③ 不在产品路径（`fuse`/`W_max` 零调用） | 宿主必须自己算好 `rel_norm` | `api.memory.recall` 对带 `ranks`/`hits` 的候选**现场融合**（rel_raw=Σw_c/(k+rank_c)，rel_norm=rel_raw/W_max(enabled)） | `{L:1,T:2}`→0.522、`{L:3}`→0.511、`{L:40}`→0.349；单路 rank500 被终门槛挡掉 |
| §6.4 情绪四闸未接线（`dominantNext` 零调用，`appraise` 直接覆盖） | "被骂了还在笑"没有任何闸 | `appraise` 从 `affect_events` 读上一主导情绪 → 过四闸（限幅→迟滞×1.3→破门.35→安全闸）再写库；**不往 state_kv 加行** | 反向弱事件→`held`（不再覆盖）；反向强事件→`hysteresis` 切换；`safetyVeto`→不覆盖 |
| §4.4 `last_user_accessed_at` 永不更新（`recordAccess` 零调用者） | "用户真正查过"在库里不可见 | `api.memory.query` 按名单打点：仅 `actor=user` ∧ `source∈{explicit_query,user_detail_view,timeline_view}` 才写 | `admin_view` 后仍 `null`、`auto_recall` 后仍 `null`、`explicit_query` 后写入（`accessTouched=1`） |
| §5.6.3 三档精度 / §5.6.2 模糊块零调用者（`tierOf`/`applyPrecision`/`formatFuzzyBlock`） | 判据在测，运行期不产出呈现文本 | `api.memory.recall` 出参补 `hits[].tier` / `hits[].text`：正常档给 quote（≤120）、降权档给 gist、模糊档给 `[模糊记忆]` 块且**每轮 ≤1 条** | `n1→quote`、`n2→gist`、`f1→[模糊记忆]`、`f2` 被 fuzzyCap 挡掉（模糊条数=1） |
| §9.2 outbox 永不发出（`emitOutbox` 全仓零引用） | 事件总线永远收不到 `memory.encoded`；"写库成功但事件丢失"无人发现 | `api.memory.encode` 用 `inTx` 真开事务：写记忆 + 写 outbox 同事务，失败整体回滚；顺带修掉 `created` 返回 `mem_unknown`（改走 `realIdOf`） | 成功 → `outbox{type:memory.encoded,status:pending,payload{id:mem_…}}`；**删掉 outbox 表再 encode → 抛错且 memories 行数 0**（整体回滚） |
| §2.3 第 1 步 / §7.4 第 4 步「判意图」**完全不存在**（审核记 none），且 §7.4 第 7 步「按意图取详情档」也没做 | 组装只跑 11 步里的 5 步 | 新增 `channels.classifyIntent`（七类关键词规则，顺序固定、命中即返回、判不出→闲聊→不检索）+ `dlcm` 用 `intent` 决定详情档；`assembleContext` 出参补 **`intent` / `intentChannels` / `tiers` / `steps`（11 步逐项 ok+detail）** | 「我上周去了哪里」→时间型[T,L]；「我原话怎么说的」→事实型；「今天天气不错哈哈」→闲聊[]（不检索）；11 步全部 ✓ 且 detail 带证据 |
| §9.2 的 11 类事件一个都没被发出 | 只有 `memory.encoded` 被接上 | `memory.forget(软删)` 发 `memory.archived`、`self.commit` 发 `persona.committed` | 实测 outbox：`["memory.archived","memory.encoded"]`；`humor 0.80→0.46` 提交成功 → `persona.committed{version:1,dim:humor}` |

**判据侧问题（我只登记，未改判据）**
- `approved:true` 即放行物理删除（`batch6-api` 夹具在用）——与 §10.2「审批绑 action hash」冲突，应改为必带真票。
- 零调用者哨兵把**注释里的名字**算成调用点：`events.emitOutbox` 全仓零调用却不在 41 条孤儿里。
- §12.6 #3（C0–C6=7 无计数）、#19（§10.1.1 无文本断言）缺断言；#20 被**文档自身**违反（doc:800 仍写旧开关名）。
- 存活 15 条里 5 条应优先补强：`B2-M01`（§5.2 合并）/`B4-E17`（生命周期锚）/`C3-R01`（未启用通道仍出 hits）/`V10-06`（台账 reason 语义）/`U6-04`（tierOf 边界）。

---

## 三、审核给出、**本轮没修**的（按优先级，需要下一轮或人裁决）

| # | 缺口 | 为什么没在本轮动 |
|---|---|---|
| 1 | **§5.3/§5.7 衰减与生命周期无运行时入口**（`reinforceMemory`/`strengthAtT`/`lifecycleState`/`applyLifecycle` 零调用）→ §1.2 判据 2「会淡」运行期不可观测 | 需要一个**维护作业入口**，而 §9.1 的 13 方法里没有；属文档缺口 → 需裁决（见 `裁决清单.md` H-10） |
| 2 | ~~**§6.4 四闸未接线**~~ → **本轮已接**（见上表） | — |
| 3 | ~~**§5.6.2 融合 ①②③ 不在产品路径**~~ → **本轮已接**（见上表） | — |
| 4 | **§7.4 11 步只做 5 步**（缺第 1–4/7/8）+ §7.3 `applyCuts` ladder 零调用 | 与 `assembleContext` 的输入契约有关，改动面大 |
| 5 | **§4.1 四级映射表**、**§9.1 24 工具→13 方法映射**、**64 口径无落点** | 文档自标 `[未决]`，需要人给清单（`P2-ENTITY-MAP` / `P6-TOOL-METHOD-MAP`） |
| 6 | **§5.7 归档物理分层**（`archive.*` 零调用）、**§5.7 生命周期转换** 同 #1 | §9.1 无入口 → 同 H-10 |
| 7 | §5.6.3 三档精度 / 模糊块未接召回输出链（`applyPrecision`/`formatFuzzyBlock` 零调用） | 可在 `memory.recall` 出参补，但会改命中形状（判据 I-* 有键集约束），需作者同步 |
| 8 | §9.2 outbox 永不发出（`emitOutbox` 零调用） | "同一事务"需要事务边界，宿主侧职责；需裁决是否插件内开事务 |

---

## 四、当前门禁（本轮终值）

```
A 级 18 份：4498 条断言 / 0 失败          （批 1 = 489，批 6 = 872）
B 级  7 份： 506 条断言 / 0 失败
变异 v88：440 个 / kill 425 / 存活 15（全部已登记基准）/ invalid 0 / 真漏项 0
批 1 98.1% ｜ 2 96.6% ｜ 3 95.7% ｜ 4 95.6% ｜ 5 88.0% ｜ 6 97.7% ｜ 7 87.5% ｜ 8 100% ｜ 9 100%
判据 26 份哈希跑前跑后逐字一致；沙箱自证"工作区真文件未改动"（文档 16603526116c）
日志：docs/mutation-run-v88.log
```
