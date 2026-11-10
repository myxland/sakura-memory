# 第八轮独立审核 · A 组：设计条目 → 实现 → 判据 覆盖审计

> 审核对象：`心智系统-总体设计-v3.2.7.md`（2000 行，18 个 `##` 节）§2 – §17
> 仓库：`E:\WorkSpace\PersonalMemory` @ `aba5285`（`git status --porcelain` 只列出 `docs/audit-round8-A.md` 一处改动；本报告在审核过程中被编排方提交过一次，故它显示为 M 而不是新增）
> 结论性质：**只读审计**。未修改 `core/**`、`test/**`、任何其它已存在 `docs/**`。

---

## 0. 审核范围与方法

### 0.1 范围

- 设计侧：`心智系统-总体设计-v3.2.7.md` 全文 2000 行（§0–§17）。
- 实现侧：`core/` 全部 35 个 `.js`（约 11k 行）+ `core/schema.sql`（28 KB，实测 48 张 CREATE TABLE、17 个 CREATE INDEX、4 个 CREATE TRIGGER）。
- 判据侧：`test/independent/*.test.mjs` 18 份（A 级）、`test/*.test.mjs` 7 份（B 级）、变异 `test/independent/mutation-check.test.mjs`（只作参考，未重跑）。

### 0.2 我实际读过的文件（逐份，非抽样）

设计：`心智系统-总体设计-v3.2.7.md` L1–L2000（分 5 段全读，含 §0.2 三态表、§15.A/B、§16.1–16.8）。

实现（全文或主体读完）：
`core/values.js`、`core/params.js`、`core/decay.js`、`core/recall.js`、`core/channels.js`、`core/retrieval.js`、`core/dlcm.js`、`core/assembly.js`、`core/compaction.js`、`core/consolidation.js`、`core/memory.js`(L130–L250)、`core/emotion.js`、`core/persona.js`、`core/locks.js`、`core/relation.js`(L20–L149)、`core/learn.js`、`core/epistemic.js`、`core/cog.js`(L110–L169)、`core/events.js`、`core/security.js`、`core/errors.js`、`core/api.js`、`core/archive.js`(L40–L159)、`core/server.js`、`core/route-diag.js`、`core/registry.js`(L150–L470)、`core/pending.js`（导出清单）、`core/schema.sql`（表清单 + 关键列 grep）。

判据（按断言标签定位，读到具体行的）：
`batch2-recall`、`batch2-strength`、`batch3-channels`、`batch3-pipeline`、`batch4-relations`、`batch4-traits`、`batch5-assembly`、`batch5-prefix`、`batch6-api`、`batch6-safety`、`batch7-metrics`、`batch7-replay`、`batch8-compaction`、`batch8-metrics`、`batch9-cog-learn`、`batch9-locks`、`core-contract`、`persona-contract`、`mutation-check`（头部契约段）、`test/_doc.mjs`、`test/errors.test.mjs`（L86–L103）、`test/run-all.mjs`。

### 0.3 我实际跑过的命令（结果如实记录）

```
node -v                                              → v22.23.4
逐份执行 test/independent/*.test.mjs（18 份，除 mutation）：
  batch2-recall 181/0  batch2-strength 147/0  batch3-channels 119/0  batch3-pipeline 279/0
  batch4-relations 278/0  batch4-traits 231/0  batch5-assembly 337/0  batch5-prefix 161/0
  batch6-api 595/0  batch6-safety 384/0  batch7-metrics 117/0  batch7-replay 415/0
  batch8-compaction 261/0  batch8-metrics 276/0  batch9-cog-learn 296/0  batch9-locks 382/0
  core-contract 385/0  persona-contract 110/0
  合计 = 4954 通过 / 0 失败   ← 与"4954/0"的口径一致（已复核，非采信）
逐份执行 test/*.test.mjs（7 份）：
  behaviour 72  constants 111  errors 49  guards 86  params 103  schema 41  structure 44
  合计 = 506 通过 / 0 失败     ← 与"506/0"一致
静态事实：core/schema.sql 实测 48 张表（文档 §4.1 给 43/29/13/64 四个数）
```

未跑 `mutation-check.test.mjs`（单轮耗时不可控）；只在其头部契约段与 v107 日志外核对口径，**本报告不对"442 killed / 16 survived"背书**。

### 0.4 口径声明（重要）

1. **"判据"列的写法**：A 级 18 份里只有 6 份有系统化断言 id（`batch2-recall` 的 `S1-xx…S7-xx`、`batch4-relations` 的 `B-xx/G-xx/H-xx/R-xx`、`batch5-assembly` 的 `A-xx/C-xx/K-xx/P-xx/X-xx/D-xx`、`batch8-compaction` 的 `A-DOC-xx/Bxx-xx`、`batch9-locks` 的 `HARD/P0…`、`batch9-cog-learn` 的 `P9-xxx`）。其余 12 份（`batch2-strength / batch4-traits / batch5-prefix / batch6-api(部分) / batch6-safety / batch7-metrics / batch7-replay / batch8-metrics / core-contract / persona-contract` 等）**标签就是中文句子**，没有 id。故本报告一律给 `文件:行号（标签/id 片段）`——**行号可 grep 复核**，不做 id 编造。这本身是一条判据缺陷，见 §18.1。
2. **"覆盖"的判定标准**：实现有接线点（不是零调用者）**且**我能指出"改坏它哪条断言会红"。
3. **"不明"的判定标准**：文档本身含糊/自标 `[未决]`，或实现与判据都停在中间地带（例如"纯函数有、生产路径不用"）。
4. **分母口径**：本报告只拆 §2–§17 中的**可判条目**（可写成"必须/禁止/取值/顺序/字段"的句子）。文档里的动机段、举例段、"为什么"段不拆。

---

## §2 总体架构

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E001 | §2.1 L108-113 六个模块各有唯一职责与"不做什么"（PER/MEM/COG/LEARN/DLCM/CORE） | `core/registry.js:366-393` 只把**数据域**映射到 6 个 owner，没有"模块职责/不做什么"的机器可读形态 | `core-contract.test.mjs:2787`（所有权唯一） | **不明**：只核了数据所有权；"职责边界"在代码里没有对照物，改坏也无断言会红 |
| E002 | §2.1 L112 DLCM 不拥有身份/人格/记忆源数据，但持有自己生成的快照与重建诊断 | `core/registry.js:377-379`（context_snapshots/items → DLCM） | `core-contract.test.mjs:2811`（每张业务表必须有 owner） | **覆盖**：把快照改挂到 MEM 会让 2787 的唯一性断言与 2811 的表覆盖同时红 |
| E003 | §2.2 L121 宪法/特质/状态唯一写入方 = PER | `core/registry.js:368-369` + `registry.js:403-407`（mayWrite） | `core-contract.test.mjs:2766`（扫全部 core 写库点比对 owner） | **覆盖**：在 MEM 文件里写 `traits` 会进 violations |
| E004 | §2.2 L122 记忆正文/索引/归档唯一写入方 = MEM | `core/registry.js:371-373`（13 张表） | `core-contract.test.mjs:2766` | **覆盖** |
| E005 | §2.2 L125 隔离候选 quarantine 由 MEM 编码管线写 | `core/registry.js:381-382` + `core/api.js:224-233`（quarantineReject） | `batch6-api.test.mjs:2097`（G-04b 恰好 1 行）、`:2099`（G-04c 不存正文） | **覆盖** |
| E006 | §2.2 L126 审计 = CORE 唯一写入方，且 append-only | `core/registry.js:384-386`、`:420`（APPEND_ONLY_TABLES） | `core-contract.test.mjs:2775-2779`（账本只准 INSERT） | **覆盖** |
| E007 | §2.3 L130-143 一次请求 12 步（步名 + 模块 + 预算） | 无：`core/dlcm.js:912-924` 只有 §7.4 的 11 步；§2.3 的 12 步序列在 core 里没有载体 | `batch8-metrics.test.mjs:244`（只解析文档 12 行） | **不明**：判据只断"文档能解析出 12 步"，不断"实现有 12 步结构" |
| E008 | §2.3 L145 硬约束：1–8 步 p95 ≤50ms | `core/metrics.js:80`（PERF_BUDGETS 声明）、`:274`（perfCheck 纯计算）；**无埋点、无采样来源** | `batch8-metrics.test.mjs:254`（只断文档数值）、`:886-892`（异步步名额） | **未覆盖**：§12.2.4 要求 ≥1000 次样本，实现没有任何采样点 |
| E009 | §2.3 L147-151 G1 必须发生在召回打分**之前** | `core/dlcm.js:383-410`（先 legal 过滤）→ `:541-555`（fuse 排序） | `batch5-assembly.test.mjs:506`（X-22） | **覆盖**：把 G1 挪到排序之后，`excluded`/序断言会红 |
| E010 | §2.3 L149 G2 必须发生在注入模型**之前** | `core/dlcm.js:417-437`（G2 在 picked/segments 之前） | `batch5-assembly.test.mjs:610`（D-13：G2 位置 < CUT 位置） | **覆盖** |
| E011 | §2.3 L151 两闸不可合并、不可互换顺序 | `core/dlcm.js:403`（gate:'G1'）与 `:425`（gate:'G2'）分别打标 | `batch5-assembly.test.mjs:610`、`batch6-safety.test.mjs:353`（confirm 不进注入集） | **覆盖** |
| E012 | §2.3 L153 12 步（总体）与 §7.4 的 11 步是父子关系，不是互相矛盾的两个数 | `core/dlcm.js:912-924`（11 步执行记录数组） | `batch5-assembly.test.mjs:458`（X-05：§2.3 声称 12 步） | **覆盖**（文档级一致性） |
| E013 | §2.3 L141 第 10 步慢通道 appraisal（0–1 次 LLM，异步） | `core/emotion.js:218-295`（appraise 是纯同步计算，**不调 LLM、无异步入口**） | 无 | **未覆盖**：异步 LLM 慢通道在实现里不存在，也没有判据钉"异步" |

---

## §3 命名规范

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E014 | §3.1 L163 / §3.4 L186-197 人格层 P0–P7 恰好 8 层 | `core/locks.js:28-37`（LAYER_LOCKS 8 键） | `batch9-locks.test.mjs:158-163`（五种锁作用层） | **覆盖** |
| E015 | §3.1 L164 / §3.4 L199-209 上下文层 C0–C6 恰好 7 层 | `core/dlcm.js:135-143`（CTX_LAYERS 7 行，带 sources） | `batch5-assembly.test.mjs:424`（layerTable 候选名探测）、`:549`（X-30） | **覆盖** |
| E016 | §3.2 L172-173 裁剪优先级 CUT-P0–CUT-P5，**连续无空号** | `core/assembly.js:36-43`（CUT_TABLE 6 条，neverCut 只有 P0/P1） | `batch5-assembly.test.mjs:468`（X-09）、`:633`（C-03 正则 `^CUT-P[0-5]$`） | **覆盖** |
| E017 | §3.1 L165 / §3.2 L174 v1.0 历史层 `V1-L0`–`V1-L6` 仅作迁移映射 | 无（`core/values.js` 只有 PER/CTX/CUT_P 三套命名空间，无 V1 映射表） | 无 | **未覆盖**：缺实现、缺判据 |
| E018 | §3.3 L178 数据库字段/接口参数/配置键/日志/标识符**禁止**裸写 `L0`/`L1` 指代当前模块 | 只有 `core/values.js:172-174` 三组命名空间常量；core 内无静态检查器 | `batch5-assembly.test.mjs:549`（X-30 只测 `layerDomainProblems` 这一个纯函数拒绝 `L0`） | **不明**：判据只证明"有一个函数会拒 L0"，没证明"全仓没有裸 L0" |
| E019 | §3.2 L169-174 三套前缀互不混用（`PER-P*` / `CTX-C*` / `CUT-P*`） | 部分违反：`core/dlcm.js:117-125`（SEGMENT_LAYERS）用**裸** `'C0'…'C4'`，落库到 `context_snapshot_items.layer` | `batch5-assembly.test.mjs:549` | **不明**：层值按裸 `C0` 落库，与"必须带 `CTX-C` 前缀"冲突，但没有任何断言把这条钉死 |

---

## §4 数据模型

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E020 | §4.1 L219-222 表数量四级口径 43 / 29 / 13 / 64，**不得混称** | 部分：`core/registry.js:161-216`（TABLE_LEDGER 只有 `logical`/`mvp` 两列）；`core/schema.sql` 实测 **48** 张 CREATE TABLE；无 sql 落地数、无运行时表数 | `core-contract.test.mjs:2787-2819`（台账自洽）、`core/pending.js:125`（P2-ENTITY-MAP 仍登记为未决） | **未覆盖**：logical→mvp→sql→impl 四级映射表仍缺；且实测 48 与 13/64 都不相等，无判据解释差额 |
| E021 | §4.2 L235 `detail` 永不删除、`quote` 永不改写（抽取必须 indexOf 命中） | `core/memory.js:234-245`（eraseBody 是唯一置 NULL 点，只在删除作业调用）+ `core/api.js:314-319`（quote 子串校验）+ `core/consolidation.js:137-149`（语义化保留 detail） | `batch2-recall.test.mjs:1283`（S4-15 不把 detail 落成删除）、`batch6-api.test.mjs:2097`（quote 不是子串 → quarantine） | **覆盖** |
| E022 | §4.2 L244 每条可自带 `half_life_days`，NULL 才查参数；非法值必须回退并告警 | `core/decay.js:42-54`（halfLifeOf：record → param → fallback），`:46-49`（H≤0 回退） | `batch2-strength.test.mjs:486-494`（半衰期表逐型） | **覆盖** |
| E023 | §4.2 L242 六个时间列齐全：`access_count`/`last_access_at`/`last_recalled_at`/`last_user_accessed_at`/`last_reinforced_at`/`last_decay_at` | `core/schema.sql:48-53`（last_access_at / last_recalled_at / last_user_accessed_at / dormant_since 等） | `test/schema.test.mjs:86`（§4.2 要求的列**全部存在**，B 级） | **覆盖**（A 级未钉，B 级钉） |
| E024 | §4.4 L277 `last_recalled_at` **不参与**衰减与生命周期 | `core/decay.js:215-220`（decayAnchorMs 只取 created/reinforced）、`:126-134`（lifecycleAnchorMs 只取 created/user_accessed/reinforced） | `batch7-replay.test.mjs:430`（锚点不得含访问字段）、`core-contract.test.mjs:1104` | **覆盖** |
| E025 | §4.4 L277 `last_recalled_at` 由"召回时"写入 | `core/memory.js:373-381`（touchRecalled）**在 core 内零调用者**（全仓只有定义处一处匹配） | 无 | **未覆盖**：函数存在但没人调用 = 该列在生产路径永不更新 |
| E026 | §4.4 L279 `last_access_at` 已废弃，**新代码不得读取** | 合规：`grep last_access_at core/*.js` 只命中 `core/eval.js:5,7` 两行注释，无读取点 | 无 | **不明**：实现合规，但没有断言钉住"零读取"，将来加回来不会红 |
| E027 | §4.4 L304 只有 `actor=user` 且 `access_source ∈ {explicit_query,user_detail_view,timeline_view}` 才更新 `last_user_accessed_at` | `core/decay.js:170-172`（updatesUserAccess）+ `core/events.js:243-246` + `core/api.js:508-516`（query 打点） | `batch2-recall.test.mjs:2533`（S7-02）、`:2538` | **覆盖** |
| E028 | §4.4 L300/306 `admin_view` **不在**名单（管理员代看 ≠ 用户看过） | `core/values.js:134`（USER_ACCESS_SOURCES 三值） | `batch2-recall.test.mjs:2543`（S7-03） | **覆盖** |
| E029 | §4.4 L286 / §9.1 L1306 请求元数据**必须**带 `actor` 与 `access_source`（不是可选字段） | `core/api.js:183-188` 只做"给了才校验枚举"，缺失不报错；`:191-194` 只对 `idempotency_key` 强制 | `batch6-api.test.mjs:1089`（S-12 只断文档解析出 4/6 值） | **未覆盖**：缺 `actor`/`access_source` 时没有任何拒绝路径 |
| E030 | §4.5 L315-318 `status` 六值、**无** `retracted`；`superseded` 是独立分支且不参与自动召回 | `core/values.js:137`（STATUS_VALUES 6 值）+ `core/recall.js:226-231`（rank 过滤 superseded） | `batch2-recall.test.mjs:1593`（S5-02 集合相等）、`:1605`（无 retracted）、`:1660`（S5-10 独立分支） | **覆盖** |
| E031 | §4.5 L319 `deleted` 必须走 §10.4 删除作业 | `core/memory.js:306-320`（markDeleted：无 deletion_jobs 行直接 POLICY_DENIED）+ `core/api.js:630` | `core-contract.test.mjs:2024`（无作业 → POLICY_DENIED） | **覆盖** |
| E032 | §4.3 L262 `quarantine` 是独立表，**不属于** `status` 生命周期轴 | `core/schema.sql`（独立 CREATE TABLE quarantine）+ STATUS_VALUES 不含 quarantine | `batch6-api.test.mjs:2097-2101`（G-04b/c/d） | **覆盖** |

---

## §5 记忆子系统 MEM

### §5.1 编码管线

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E033 | §5.1 L332 管线顺序：显著性门 → 抽取契约 → `quote` 校验 → 去重 → 写回执 | 顺序不同：`core/api.js:314-319`（quote 校验）→ `:320-337`（软配额）→ `:342-348`（显著性门）→ `:355`（去重）。门在 quote 之后 | 无（没有断言钉顺序） | **不明**：实现顺序与文档不同，但文档没写"顺序不可反"，判据也没钉 |
| E034 | §5.1 L334 `sal = .30·novelty + .25·affect + .20·goal + .15·self + .10·social` | `core/decay.js:193-198`（salience，含 1e-6 取整防浮点） | `core-contract.test.mjs:700`（sal=0.45 必须**通过**，含等号） | **覆盖** |
| E035 | §5.1 L335 判定 `sal ≥ memory.gate.threshold`（默认 0.45，**含等号**） | `core/decay.js:199-205`（passesGate：`s >= threshold`） | `core-contract.test.mjs:700` | **覆盖**：改成 `>` 立刻红 |
| E036 | §5.1 L334-335 门必须作用在**五要素加权**的 `sal` 上 | 违反：`core/api.js:342` 把 `turn.memory_strength`（默认 1）当 sal 传入，`passesGateSafe` 走 `inputs.salience` 短路分支，**五要素公式在编码路径上零调用** | `batch6-safety.test.mjs:1737`（只断 passesGate 存在） | **未覆盖**：生产门判"强度"而非"显著性"；公式只在纯函数里成立 |
| E037 | §5.1 L337 未通过校验的候选进 `quarantine`，**不得**丢弃或直接入库 | `core/api.js:316`（quote 不合格）、`:344`（未过门）+ `core/api.js:224-233` | `batch6-api.test.mjs:2097`（G-04b 恰好 +1 行）、`:2099`（G-04c 不存正文）、`:2101`（G-04d 可追溯） | **覆盖** |

### §5.2 去重、合并、取代

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E038 | §5.2 L341 同 `content_hash` → 合并（取更强证据、`access_count` 相加） | `core/memory.js:182-200`（pickMax + access_count 相加）+ `:130`（findByHash） | `batch2-strength.test.mjs:1278-1284`（返回值 == 库内快照） | **覆盖** |
| E039 | §5.2 L342 同 `fact_key` 且值不同 → 旧条 `status='superseded'`（**不删**），新建 active | `core/memory.js:154-178`（UPDATE superseded + 新行 supersedes_memory_id） | `batch2-strength.test.mjs:1388`（取代规则）、`:1432`（同 fact_key 只能 1 条 active） | **覆盖** |
| E040 | §5.2 L343 合并判定需语义相似度；当前用 2-gram（是否向量余弦 `[未决]`） | `core/memory.js:47-64`（bigramSet/similarity2Gram）、`:17`（MERGE_RULES.similarityThreshold） | 无（阈值 0.85 无出处、无判据钉具体值） | **不明**：文档自标 `[未决]`；阈值是文档外自设且没登记在本报告的 `pending.js` 探针清单里 |

### §5.3 强度（三个数、半衰期、retention_factor）

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E041 | §5.3.2 L415-424 `τ_type = H / ln2`；**禁止**把 `half_life` 当 τ | `core/decay.js:33-36`（halfLifeToTau）、`:75`（`hl.H / Math.LN2`） | `batch2-strength.test.mjs:486-494`、`batch8-metrics.test.mjs:1705` 区（§12.6#16 口径） | **覆盖** |
| E042 | §5.3 L354-355 `τ_eff = τ(1+0.6·ln(1+S))`、`memory_strength(t)=R_0·e^(−Δt/τ_eff)`、地板 0.02 | `core/decay.js:70-77`（alpha 取参数、rFloor 地板） | `batch2-strength.test.mjs:430-436`（9 个数值可解析 + 值等于 1/0.5/2/0.7） | **覆盖** |
| E043 | §5.3 L363-370 强化四步（先算当前强度 → Δ → 新 R_0 → 从新 `last_reinforced_at` 起算，不得双重衰减） | `core/decay.js:88-123`（reinforceMemory，锚点用 decayAnchorMs 单一来源）；**全仓零调用者** | `batch2-strength.test.mjs:863`（只钉文档原文 `t_decay = max(...)`） | **未覆盖**：强化链路在生产路径上不存在（`grep 'reinforceMemory('` 只命中定义处），"被成功提取会抬升"没有落地 |
| E044 | §5.3 L360 S 增量：首次 +1 / 成功提取 +0.5 / 高唤醒(≥0.7) +2 | `core/decay.js:107-109`（isFirst 用 lastReinforcedAt===0 判） | `batch2-strength.test.mjs:436`（1/0.5/2/0.7 四值） | **覆盖** |
| E045 | §5.3 L372-377 衰减锚点 `t_decay = max(created_at, last_reinforced_at)`，`Δt = max(0, T − t_decay)` | `core/decay.js:215-227`（decayAnchorMs / decayDaysAt） | `core-contract.test.mjs:1104`、`batch7-replay.test.mjs:430` | **覆盖**：把 `last_recalled_at` 塞进锚点两条都会红 |
| E046 | §5.3.1 L441-449 `retention_factor = clamp01(memory_strength / normalize_by_type(type))`，默认归一 1.0，**不得二次衰减**，召回时读一次 | 生产路径**无生产者**：`core/recall.js:242-251` 只**消费** `c.retentionFactor ?? 0`；实现 `core/retention.js:46-56`（retentionOf）只在 `core/eval.js:576` 被调用 | `batch2-recall.test.mjs:937`（S3-09 默认恒等）、`:946`（S3-11 不二次衰减） | **未覆盖**：`memory.recall` 生产路径把该项恒当 0（`api.js:421` 只传 topK/mmrLambda/finalMin），复合分 ⑤ 里 0.20 权重实际恒为 0 |
| E047 | §5.3.1 L450 每次召回必须记录 `algorithmVersion` + `config_version` | `core/values.js:60`（rrf-rank-k60-wmax-v1）、`core/params.js:293`（configVersion()）；但 `core/api.js:468` 召回返回只有 `{hits, traceId}`，**不含版本字段** | `batch2-strength.test.mjs:1139`（两者同源可读）、`:1145` | **未覆盖**：可复现性原料存在，但"每次召回记录"没有落到任何出口 |

### §5.4 认知状态与来源

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E048 | §5.4 L461 巩固作业只能产出 observed/inferred/hypothesis；升 `confirmed` 必须走 `approveEpistemic()` 且带证据 | `core/epistemic.js:30-43`（canConsolidate/assert）、`:50-75`（approveEpistemic 只改 epistemic 轴 + 写审计） | `batch2-strength?` 无；`core-contract.test.mjs` 无；仅 `batch6-api` 触发矩阵覆盖 `EXTRACTION_INVALID` | **覆盖**（`core/api.js:532` 在 correct 里调用了 assertConsolidatableEpistemic；把该调用删掉会让"correct 取代前过校验"相关断言红） |
| E049 | §5.4 L459 `origin` 编码时定，**不因阅读而改变** | `core/epistemic.js` 无写 origin 的入口；`core/api.js:365` 只在 encode 写 origin | 无 | **不明**：无写入点是"实现合规"的弱证据；`memory.correct` 用 `prev.origin` 复制（`api.js:550`），没有断言钉"阅读不改 origin" |
| E050 | §5.4 L463 来源优先级六档（冲突时参考，不机械覆盖） | `core/epistemic.js:20-27`（SOURCE_PRIORITY 六档常量） | 无（无判据引用该常量） | **未覆盖**：只有常量，没有任何消费点（零调用者），也没有判据 |

### §5.5 巩固

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E051 | §5.5 L467-471 三作业上限 micro 30 / replay 60(1 LLM/20 条) / schema 20(≥3 次) | `core/consolidation.js:26-44`（CONSOLIDATION_JOBS）+ `core/api.js:801-802`（withinJobLimit 截断） | `batch9-cog-learn`（§8 侧重）；`core/api.js` 路径无专门断言 | **不明**：上限被 `memory.consolidate` 读取，但该方法的 `candidates` 来自 `meta.candidates`（调用方喂），作业内容本身不落库 |
| E052 | §5.5 L473 语义化双痕迹：保留 gist+quote+occurred_at+情绪+实体；`detail` 永不删除只压 R | `core/consolidation.js:59`（SEMANTIC_TRACE_FIELDS）、`:127-149`（semanticize + keepsDualTrace） | `batch2-strength.test.mjs:1838`（detailR 与传入值一致） | **覆盖**（纯函数层）；生产路径零调用者另见 E053 |
| E053 | §5.5 L475 再巩固限幅：6 小时窗口、≤3 次、新证据 confidence >0.7、quote/origin=heard 原话永不改写 | `core/consolidation.js:155-175`（canReconsolidate）**零调用者**（全仓只有定义处） | 无 | **未覆盖**：限幅函数存在但没有任何入口调用，等于没有再巩固门 |
| E054 | §5.5 L477 摘要八检查，任一失败 → 不发布 | `core/consolidation.js:47-56`（SUMMARY_CHECKS 8 条）、`:178-188`（checkSummary）+ `core/api.js:804,812` | 无专门断言（`published` 字段无判据钉"失败必须 0"） | **不明**：实现有链路，判据缺口；`checkSummary` 只认中文失败名，调用方传英文即静默通过 |

### §5.6 检索（六路 / 融合 / 门槛 / 三档）

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E055 | §5.6.1 L495-500 六路通道权重 L1.0 / V1.0 / G0.6 / T0.8 / A0.5 / P1.2 | `core/values.js:59` + `core/channels.js:29` + 参数 `memory.scoring.channelWeights`（`params.js:28`） | `batch2-recall.test.mjs:631`（S1-02 逐值一致）、`:638`（S1-03 参数为运行期权威） | **覆盖** |
| E056 | §5.6.1 L497 G 通道默认 `graphHops=0` 关闭 | 两套口径：`core/channels.js:214`（hops≤0 关闭）vs `core/dlcm.js:493-500`（组装路径把"未显式关闭"解释成 **1 跳**） | `batch3-channels.test.mjs:1066`（图边只来自 memory_relations） | **不明**：参数默认 0，但组装路径强行启用 1 跳；两条路径口径不同且没有断言解释这一处偏离 |
| E057 | §5.6.1 L496 V 向量无 embedding 时**退化退出**（不按 0 分参与） | `core/channels.js:180,199`（无向量 continue）+ `core/recall.js:51`（分母只算 used 通道） | `batch3-channels.test.mjs`（退化/隔离段） | **覆盖** |
| E058 | §5.6.2 L507 ① `score_c = 1/(k+rank)`，k=60 不可调 | `core/recall.js:31`（rrfK 取参数，默认 60）、`:52` | `batch2-recall.test.mjs:664`（S1-07 k=60 分子分母同用） | **覆盖** |
| E059 | §5.6.2 L508-510 ② `rel_raw = Σ w_c·score_c`；③ `rel_norm = rel_raw / W_max(enabled)`，**固定分母**、不得 min–max 拉伸 | `core/recall.js:38-55`（wMax + fuse，used 通道才进分母） | `batch2-recall.test.mjs:670`（S1-08 = 5.1/61）、`:677`（S1-09 随 enabled 变） | **覆盖** |
| E060 | §5.6.2 L511-512 ④ `T = max(minRel·top1_rel_norm, absFloor)`；`accept = hasValidHit ∧ rel_norm ≥ T` | `core/recall.js:86-94`（admit）、`:184-216`（admitCandidates） | `batch2-recall.test.mjs:821`（S2-20 含等号）、`:826`（S2-21 比 top1 不比候选自身）、`:832`（S2-22 作用在 rel_norm） | **覆盖** |
| E061 | §5.6.2 L513-514 ⑤ 复合分 `0.45·rel_norm + 0.20·retention_factor + 0.15·I + 0.10·mood + 0.10·time_fit` | `core/recall.js:97-110`（baseScore 取参数权重） | `batch2-recall.test.mjs:890`（S3-02 retention 权重 0.20）、`:891` | **覆盖**（纯函数）；生产输入缺口见 E046/E062 |
| E062 | §5.6.2 L597-601 `mood_congruence` / `time_fit` 是**重排特征**，不得由 A/T 通道复用 | `core/retrieval.js:34-39`（RERANK_FEATURES 声明）、`:48-81`（timeFitOf / moodCongruenceOf） | `batch2-recall.test.mjs:652`（S1-05 T≠timeFit）、`:658`（S1-06 A≠moodFit） | **覆盖**（声明与数值）；生产路径是否真的算这两个量属"不明"（`api.js:421` 未传，候选不带即 0） |
| E063 | §5.6.2 L515-516 ⑥ 干扰：同 fact_key 留最新（其余 ×0.2）；同实体 >3 条后逐条 ×0.8 | `core/recall.js:113-145` | `batch2-recall.test.mjs:1012`（第 4 条 0.8）、`:1015`（S3-26 0.8²）、`:1053`（S3-16 单候选无抑制） | **覆盖** |
| E064 | §5.6.2 L516 `final = base × interference × mmr_diversity(λ=0.7)`，MMR 是乘子 | `core/recall.js:154-174`（mmrDiversity，λ 取参数）、`:266` | `batch2-recall.test.mjs:1135`（S3-22 乘法）、`:1160`（λ 真被使用） | **覆盖** |
| E065 | §5.6.2 L517 ⑦ 前瞻加成 `final = min(1, final + 0.10)` | `core/recall.js:267-270` | `batch2-recall.test.mjs:1112`（isIntentionEvidence 命中即置顶/加成）、`batch3-pipeline.test.mjs:663`（常量 PROSPECTIVE_BONUS 存在且被读） | **覆盖** |
| E066 | §5.6.2 L518 ⑧ 终门槛 `final < finalMin(0.25)` → 不进（宁可空手） | `core/recall.js:257,290`（先 finalMin 后 topK） | `batch2-recall.test.mjs:1095`（base=1.0 必须过终门槛） | **覆盖** |
| E067 | §5.6.2 L558-585 `hasValidHit` 六条规则（只算 enabled、必须实际返回、不判 rel_norm/finalMin、不替代 G1） | `core/recall.js:62-83` | `batch2-recall.test.mjs:757`（S2-01）、`:762`（S2-02）、`:781`（S2-06 不替代 G1） | **覆盖** |
| E068 | §5.6.2 L611-621 三档：≥0.15 正常 / 0.10–0.15 降权 / <0.10 模糊（active 不归档） | `core/recall.js:299-318`（tierOf，阈值取参数）+ `core/api.js:457-464` | `batch2-recall.test.mjs:1230`（阈值含等号）、`:1296`（S4-16 参数化） | **覆盖**（`memory.recall` 路径） |
| E069 | §5.6.2 L623-638 模糊通道：每轮 ≤1 条、≤160 字、同门槛、`[模糊记忆]` 块 + 元信息行 | `core/recall.js:336-353`（formatFuzzyBlock）+ `core/api.js:454-464`（maxItems 强制执行） | `batch2-recall.test.mjs:1251`（S4-11 首行标记）、`:1277`（S4-14 ≤160）、`:1239`（maxItems） | **覆盖** |
| E070 | §5.6.2 L643-645 三档分流必须在组装/注入路径真的发生 | 违反：`core/dlcm.js` 全文无 `tierOf` 调用（memory 段直接 `i < topK` 注入，`dlcm.js:560-576`） | 无 | **未覆盖**：dlcm 组装路径不区分三档、不产模糊块，故"低强度进模糊通道"只在 `memory.recall` 成立 |
| E071 | §5.6.2 L643-645 / §5.7 L664 归档记忆不参与自动召回，仅 deep/显式恢复可访问 | `core/dlcm.js:393`（G1 只留 status==='active'）+ `core/api.js:472-497`（query 无 status 过滤，含 archived） | `batch2-recall.test.mjs:1660`（S5-10） | **覆盖** |
| E072 | §5.6.3 L649-655 三档精度体积：quote ≤120 / detail ≤150（1 张/轮）/ gist 20–40；降档 quote→detail→gist→不注入 | `core/retrieval.js:161-242`（applyPrecision：120/150/40 + detailEligible + 每轮 1 张 + budget 降档） | `batch2-recall.test.mjs:1348`（S4-17 落到注入管线）、`:1370`（预算 100 降 gist） | **覆盖** |
| E073 | §5.6.3 L660 详情卡：夜间 replay 按天生成 80–150 字、`valid_until` 7 天、过期降 gist 并标"细节记不清了" | `core/consolidation.js:70-125`（dailyCard）+ `core/api.js:806-808`（replay 作业接入） | `batch8-compaction.test.mjs:991-1003`（A-CARD-00a…A-CARD-03 长度/有效天数/过期标记）、同段 `cardFn` 行为断言、`batch2-recall.test.mjs:1185`（S4-05 常量） | **覆盖** |

### §5.7 生命周期与归档

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E074 | §5.7 L664-674 `memory_strength` **不再**触发生命周期；废弃 `archiveBelow`/`dormantBelow` | `core/decay.js:143-167`（只按时间）；`params.js:32-40` 无这两个键 | `batch2-recall.test.mjs:1498`（60 天仍 active）、`:1627`（S5-05 179/180 边界） | **覆盖** |
| E075 | §5.7 L668-669 `active→dormant` ≥180 天；`dormant→archived` 再 ≥90 天（自 `dormant_since`） | `core/decay.js:155-166` + `core/events.js:199-233`（applyLifecycle 写 dormant_since） | `batch2-recall.test.mjs:1633`（S5-06 从进入 dormant 起算）、`:1640`（S5-07 满 90 → archived） | **覆盖** |
| E076 | §5.7 L679-684 `lifecycle_anchor = max(created_at, last_user_accessed_at, last_reinforced_at)`，`last_recalled_at` 不参与 | `core/decay.js:126-134` + `core/events.js:212-216` | `batch7-replay.test.mjs:430` | **覆盖** |
| E077 | §5.7 L672 `archived→active` 只能显式恢复，每次 ≤3 条，**写审计** | `core/api.js:636-675`（restore：上限/逐条/UPDATE + audit_logs 'archive_revived'）+ `core/events.js:162-193` | `batch2-recall.test.mjs:1807`（≤3）、`:1812`（S5-24 写审计）、`:1941`（S5-32 四处对齐） | **覆盖** |
| E078 | §5.7 L690-692 默认冷备（主库保留 detail）；`MIND_ARCHIVE_MOVE_BODY=1` 才迁出；迁出必须 CRC/校验/corrupt 可见/verify-restore-rebuild | `core/archive.js:50-77`（writePack + MOVE_BODY_ENABLED）、`:80-94`（verifyPack CRC）、`:101-126`（restoreFromPack）、`:129-145`（rebuildIndexes）、`:148-151`（corruptEntries） | `core-contract.test.mjs:1220`（默认冷备）、`:1231`（改一字节 → crc_mismatch） | **覆盖** |
| E079 | §5.7 L694 归档验收：结构化查询或全文检索 100% 命中、**IO ≤2**、quote 逐字节一致 | 部分：`core/archive.js:154-170`（readArchivedQuote 读主库或 pack）；**无 IO 计数** | 无（无断言统计 IO 次数） | **未覆盖**：验收指标（IO≤2）没有实现也没有判据 |

### §5.8 检索与评测的时间语义

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E080 | §5.8.1 L700-706 三种时间不可互替，`occurred_at` 不得替代 `created_at` | `core/memory.js:80-120`（rowToMemory 分列）+ `core/api.js:364`（occurred_at 单独传） | `batch2-recall.test.mjs:2096` | **覆盖** |
| E081 | §5.8.2 L712-714 只用 `event_time ≤ T`，同一时刻按 `seq` 定序（不得依赖 DB 返回顺序） | `core/events.js:38-47`（eventsUpTo 按 at 再 seq） | `batch7-replay.test.mjs`（seq 定序段）、`core/eval.js:851`（sortLifecycleEvents） | **覆盖** |
| E082 | §5.8.2 L716 `created_at > T` 的记忆在 T 时刻视为不存在 | `core/events.js:50-54`（visibleAt） | `batch2-recall.test.mjs:2091` | **覆盖** |
| E083 | §5.8.2 L717 缺历史记录标 `history_incomplete = true`，**不得伪造时间戳** | `core/events.js:75-96`（historyCompleteness：只认显式声明或水位标记） | `batch2-recall.test.mjs:2119`（S6-10）、`:2319`、`:2352-2365` | **覆盖** |
| E084 | §5.8.2 L718 回放期间**禁止**执行生命周期状态转换、**不更新** `last_access_at` | 部分：`core/eval.js:76-136`（replayStateAt 纯函数）+ `LIFECYCLE_FLAGS:839`；无运行时闸门阻止写库 | 无（无断言验证"回放期间写了库"会被拦） | **不明**：只有"纯函数不写库"这一层，生产侧没有回放模式开关 |
| E085 | §5.8.4 L757-758 实验 A **移除** `retention_factor` 项（不是代入 1） | `core/eval.js:246-253`（removeRetentionFactor: true）+ `:467-483`（scoreA/scoreB） | `batch7-metrics.test.mjs:1140`（L0/L1 报告可跑） | **覆盖** |
| E086 | §5.8.6 L787-790 `replay_lifecycle_events` 与 `simulate_lifecycle_transitions` 必须是**两个独立参数** | `core/values.js:150-151`（EVAL.common 两键）+ `core/eval.js:839-848`（LIFECYCLE_FLAGS / EXPERIMENT_B_FLAGS）、`:684` | `batch2-recall.test.mjs:2136`（文档解析 = true）、`:2139` | **覆盖** |

---

## §6 人格子系统 PER

### §6.1–6.3 层、锁、特质

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E087 | §6.2 L818 五种锁 × 四道闸；闸顺序 **语法 → 一致性 → 预算 → 审批**，首个失败短路 | `core/locks.js:20`（LOCK_KINDS 5 值）、`:165`（GATE_ORDER 4 项）、`:219-244`（runGates 短路 + 缺闸不得静默通过） | `batch9-locks.test.mjs:134`（文档四闸标签）、`:136`（syntax/consistency/budget/approval）、`:158-163` | **覆盖** |
| E088 | §6.2 L818 锁的 `kind` 枚举**只有**五种；文档外取值必须拒绝（不得新增第六种语义） | `core/locks.js:20,124-127`（unknown_kind → 拒） | `batch9-locks.test.mjs:236`（LOCK_SPECS 恰好 5 条）、`:243`、`:257`（enforcement 名即语义） | **覆盖** |
| E089 | §3.4 L188-197 各层"可锁"列：P0 HARD / P1 clamp·ratchet·freeze / P2 不锁 / P6 ANCHOR / P7 不锁 | `core/locks.js:28-37`（LAYER_LOCKS） | `batch9-locks.test.mjs:158-163`（逐 kind 的 layers 相等 + 不锁 = {P2,P7}） | **覆盖** |
| E090 | §6.2 L818 宪法变更只能人工 + 解锁令牌 + 理由，并留版本与理由 | `core/locks.js:254-295`（changeConstitution：NOT_HUMAN / TOKEN_MISSING / REASON_MISSING / 写 constitution + persona_versions） | `batch9-locks.test.mjs:140`（只钉文档句）+ 函数级用例（同文件 P 段） | **覆盖**（判据以"文档句逐字 + 函数行为"两层钉住） |
| E091 | §6.3 L824-827 19 维 = 6 基础 + 13 扩展；库/配置/API/验收全按 19 | `core/locks.js:40-46`（TRAIT_DIMS）+ `core/values.js:73-78` | `batch9-locks.test.mjs:175-176`（解析 19 维且前 6 固定） | **覆盖** |
| E092 | §6.3 L842-848 每个启用维 ≥3 条可执行规则（7 要素）；**没有规则的维度不得进入行为注入** | 部分：`core/schema.sql:354-359`（`injection_enabled` + `CHECK (injection_enabled = 0 OR (enabled = 1 AND rules_count >= 3))`）；**代码无任何读取 `injection_enabled` 的点** | 无 | **未覆盖**：约束只在 DDL，注入侧不读该位，等于"有字段 ≠ 可用"这一条只写进了 schema |
| E093 | §6.3 L829-838 语义边界四对（warmth≠agreeableness 等）不得互相推导 | `core/persona.js:302-313`（applyTraitDelta 差分探针，只动一维） | `batch4-traits.test.mjs`（§6.3 差分段） | **覆盖** |
| E094 | §6.3 L840 综合人格评分不得对语义重叠维重复计权 | `core/persona.js:270-296`（PERSONALITY_SCORE_WEIGHTS 等权、和恰为 1、键集=19） | `batch4-traits.test.mjs`（权重结构段） | **覆盖** |

### §6.4 情绪

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E095 | §6.4 L857-871 九维 appraisal 各有取值域；越界或缺失 → 整条拒收 `EXTRACTION_INVALID`，**不得默认补 0.5** | `core/emotion.js:189-213`（validateAppraisal 抛 EXTRACTION_INVALID）+ `core/decay.js:175-190` | `batch4-traits.test.mjs:713-717`（9 维名/agency 枚举）、`:839`（不改入参） | **覆盖** |
| E096 | §6.4 L876-879 `intensity = relevance·abs(congruence)·(0.4+0.6·certainty)·(0.5+0.5·self_inv)·trait_gain`，截断 [0,1] | `core/emotion.js:48-63`（用 `Math.abs(congruence)`） | `batch4-traits.test.mjs:859`（INTENSITY_COEF）、`:856` | **覆盖** |
| E097 | §6.4 L884-888 `trait_gain = 0.7 + 0.6·affect_display`，**只由该维驱动**，未启用 ≡ 1.0，不影响种类判定 | `core/emotion.js:37-45`、`:55` | `batch4-traits.test.mjs:932`（塞别的特质不得变）、`:939`（未启用 ≡1.0）、`:1086` | **覆盖** |
| E098 | §6.4 L891-903 六维为权威源（持久化 state_kv），PAD 为派生视图 `D = clamp01(0.5+0.5·conf−0.5·stress)`，**不单独存储** | `core/emotion.js:94-102`（derivePAD）+ `:249-255`（六维逐行写 state_kv） | `batch4-traits.test.mjs:1150-1152` | **覆盖** |
| E099 | §6.4 L907-910 状态更新 `S ← S_target + (S−S_target)·2^(−Δt/h) + β·E` 且 `abs(ΔS) ≤ ΔS_max`（逐维截断） | 部分：`core/emotion.js:108-130` 实现主式，但**只用 clamp01，未读 `ΔS_max`**（`grep deltaSMax` 只命中 values/params 两处定义） | 无（没有断言钉 ΔS_max 生效） | **未覆盖**：`emotion.deltaSMax` 是死参数，改它不会红 |
| E100 | §6.4 L916-931 12 类情绪 × 六维方向表（唯一方向表） | `core/emotion.js:21-34`（EMOTION_DIRECTIONS 12×6） | `batch4-traits.test.mjs`（方向表逐格段） | **覆盖** |
| E101 | §6.4 L933-942 四闸顺序：① 限幅 ② 迟滞 ×1.3 ③ **破门 ≥0.35 且反效价，优先于迟滞** ④ 安全闸 | `core/emotion.js:155-186`（dominantNext：先迟滞再破门，但安全闸在最前）+ `:274-279`（接入 appraise） | `batch4-traits.test.mjs:1422`（四闸编号）、`:1451`（迟滞不覆盖）、`:1458`（破门覆盖） | **覆盖** |
| E102 | §6.4 L944 模型只能提交 `appraisal + evidence_refs`，增量由引擎算 | `core/emotion.js:218-295`（引擎算增量）；但 `evidence_refs` 入参**无校验、不入库** | 无 | **不明**：主句成立（模型不提交增量），但 `evidence_refs` 这一半既无实现也无判据 |
| E103 | §6.4 L891-903 不得出现两份 valence/arousal 各自更新 | `core/emotion.js:249-255`（只此一处写六维）；`core/api.js:821`（self.state 返回的 affect 是**硬编码常量**，与库无关） | 无 | **未覆盖**：`self.state` 不读 state_kv，返回固定的 `{valence:.6, arousal:.3, stress:.2…}`，"状态卡"与真实状态脱钩 |

### §6.5 习惯、关系、叙事

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E104 | §6.5 L951-954 `h ← clamp01(h + 0.08(1−h)·stability·reward)`；7 天周期扣 0.02；≥0.60 自动；≥5 次升格（窗口 30 天） | `core/persona.js:39-64`（habitHit / habitDecayStep / habitTier / habitPromotion） | `batch4-relations.test.mjs:906`（H-J20 三周期 0.44）、`:738`（升格窗口 30 天）、`:792`（H-G01 5 次提议） | **覆盖**（纯函数） |
| E105 | §6.5 L962-964 消退必须"每满一个周期执行一次"且以 `(habit_id, period_start)` 幂等、用逻辑时钟 | `core/persona.js:67-92`（decayHabits 幂等键 habit_events）；**全仓零调用者** | `batch4-relations.test.mjs:906`（只测纯函数步长）；自检只查 `state_kv['habit.timer']` 这一行（`core/assembly.js:181-185`） | **未覆盖**：作业没人调度；"定时器在册"是拿一条 KV 行冒充定时器 |
| E106 | §6.5 L970-973 关系四维：familiarity +0.01 / closeness +0.02 与 −0.05、半衰期 90 天 / trust +0.03 与 −0.15 / mood_debt 半衰期 14 天 | `core/relation.js:22-29`（RELATION_DELTAS）、`:61-74`（decayRelation 半衰期幂） | `batch4-relations.test.mjs:423`（R-D07 closeness 90 天）、`:628`（R-H13 90+90=180 不重复计） | **覆盖** |
| E107 | §6.5 L975 "被欺骗 −0.15" 必须按 `(person_id, evidence_id, event_kind)` 幂等去重 | `core/relation.js:130-139`（dup 查询即返回 duplicate） | `batch4-relations.test.mjs:548`（R-J12 不重扣）、`:553`（R-J14 键含 event_kind） | **覆盖** |
| E108 | §6.5 L979-986 阶段跃迁四档（含阈值 + 必要证据 + 回退条件），不得由聊天次数刷出 | `core/relation.js:90-118`（relationStage / relationFallback，合取阈值 + 证据） | `batch4-relations.test.mjs:659-672`（S-01…S-06 阈值/证据/回退的边界逐条） | **覆盖** |
| E109 | §6.5 L973/971 关系衰减必须真的按时间跑（脚本/作业） | `core/relation.js:61-74`（decayRelation）**零调用者**；`recordRelationshipEvent` 不加衰减项 | 无 | **未覆盖**：closeness/mood_debt 在生产路径上永不衰减 |
| E110 | §6.5 L988 叙事：self_claims ≥3 条跨 ≥7 天证据才激活；values_rank 只许相邻交换；milestones 只增 | 部分：`core/persona.js:219-230`（selfClaimActivation，**零调用者**）、`:233-244`（swapValuesRank）、`:247-254`（addMilestone 去重） | 无（叙事激活无判据） | **未覆盖**：激活判定没有入口调用，`self_claims` 表在生产路径上没有"激活"这一步 |

### §6.6 自我改进（双环 + 五道闸 + 漂移预算）

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E111 | §6.6 L992 内环只产候选；外环**五道闸**：证据（≥3 条跨 ≥7 天）→ 一致性 → 预算 → 审批 → 提交 | 违反：`core/locks.js:165` GATE_ORDER 只有 4 道（syntax/consistency/budget/approval），**没有证据闸**；`core/api.js:914-973` 跑这 4 道 | `core-contract.test.mjs:2891`（只测审批闸三向）、`:2910`、`:2947`（注入 gates 不能免审批） | **未覆盖**：五道闸缺第 1 道；`learning.threshold`（≥.7/≥3/跨≥7 天）只在 `persona.selfClaimActivation` 被读，而它零调用者 |
| E112 | §6.6 L998-1005 漂移预算唯一映射表：基础 3/10、大五 3/10、行为 2/8、boundary 1/4、closeness 2/15、habit 8/50（0–100 制） | `core/values.js:111-113`（DRIFT_BUDGET）+ `core/persona.js:96-103`（driftBudgetFor） | `batch4-relations.test.mjs:942`（B-03 逐维等于文档表）、`:958`（B-08 boundary 1/4） | **覆盖** |
| E113 | §6.6 L1007-1011 boundary_sense 是"覆盖"关系不是叠加；closeness 不属 19 维（不得计入计数） | `core/values.js:218-226`（DRIFT_BUCKETS 单列 boundary/closeness）、`:247`（GROWTH_ARC_EXTRA） | `batch4-relations.test.mjs:958`（B-08）、`:1339`（G-02 closeness 不得出现在 19 维弧线里） | **覆盖** |
| E114 | §6.6 L1015-1021 每维三开关 `enabled` / `injection_enabled` / `evolution_enabled`，默认值：6 基础 enabled=true、13 扩展 false；仅"≥3 规则且 enabled"可注入 | 部分：`core/schema.sql:354-363`（三列 + 默认值 + CHECK）；`evolution_enabled` 被 `core/persona.js:178` 读；`enabled`/`injection_enabled` **无读取点** | 无 | **未覆盖**：两个开关是死列；"有字段 ≠ 可注入"在代码里没有载体 |
| E115 | §6.6 L1025 成长弧线：每维设方向 + ±5 演化带；无弧线的漂移等于布朗运动 | `core/values.js:227-247`（GROWTH_ARC 19 维 + band 5 + ARC_DIRECTIONS）+ `core/persona.js:106-121`（withinArc 方向硬约束） | `batch4-relations.test.mjs:1338`（G-01 每维都有）、`batch6-safety.test.mjs:1862`（方向 + band=5） | **覆盖** |
| E116 | §6.6 L1013-1021 漂移预算必须按 30 天窗口累计，窗口余量不足时截断到剩余 | `core/persona.js:129-166`（usedWindow 闭区间 + planDrift 截断到 left） | `batch4-relations.test.mjs`（预算窗口段）；`core/values.js:214-216` 显式声明 `DRIFT_WINDOW{30,closed}` / `DRIFT_OVERFLOW=truncate_to_remaining` | **覆盖** |

---

## §7 上下文子系统 DLCM

### §7.1–7.2 层与档案

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E117 | §3.4 L199-209 / §7.1 L1031 七层 C0–C6 及其数据来源 | `core/dlcm.js:135-143`（CTX_LAYERS 带 sources） | `batch5-assembly.test.mjs:424`（层表候选名探测）、`:549`（X-30 层域名合法性） | **覆盖** |
| E118 | §7.2 L1041 档案拆两段：稳定身份锚在**稳定前缀**（不参与裁剪），动态偏好在**可变尾部** | `core/dlcm.js:37-40`（SEGMENT_SPLIT prefix/tail）、`:27-33`（anchor quota 120 / prefs 180） | `batch5-prefix.test.mjs:560`（D-01 钉 v3.2.7）、`:564`（D-02 七段配额） | **覆盖** |
| E119 | §7.2 L1043 稳定身份锚 ≤120 字、动态偏好 ≤180 字 | `core/dlcm.js:28`（anchor 120）、`:33`（prefs 180）+ 参数 `dlcm.budget`（`params.js:16-20`） | `batch5-assembly.test.mjs:486`（X-16 2050 与展开式）、`batch6-safety.test.mjs:1812` | **覆盖** |
| E120 | §7.2 L1049 锚超 120 字时**不得静默截断**（`[未决]`：档案整理 vs 人工确认） | `core/dlcm.js:620-639`（超过 120 → 截到 120 并写 `truncatedInfo`，`fullText` 另存）+ `core/api.js:1010-1014` | `batch5-assembly.test.mjs:2089`（E1-06 对 anchor 比 `preLadderText`） | **不明**：实现选了"展示层截断 + 留痕"这第三种处置，文档两个候选都没选，且未在 §15.A 登记为已裁决 |

### §7.3 预算与 CUT-P

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E121 | §7.3 L1058 内容预算 600+120+250+400+300+200+180 = **2050**；合计 2050+600 = **2650** | `core/values.js:47-52`（BUDGET / BUDGET_TOTAL / BUDGET_GRAND_TOTAL）+ `core/dlcm.js:174-214`（allocateBudget 不缩配额） | `batch5-assembly.test.mjs:486`（X-16）、`batch6-safety.test.mjs:1812`（600+2650）、`:1818`（grandTotal 2650） | **覆盖** |
| E122 | §7.3 L1065 2050 是**目标预算**，实际可用 = 模型上限 − 输出预留 − 协议开销 − 安全余量 | `core/dlcm.js:159-171`（availableBudget + 公式声明） | `batch5-assembly.test.mjs`（预算公式段） | **覆盖** |
| E123 | §7.3 L1078 安全规则与稳定锚是**强制保留**：超预算必须压缩/告警，**不得静默裁剪** | `core/dlcm.js:689-696`（forced > budget → `overflowSegments=['forced_prefix']`）+ `core/api.js:1011-1014`（宪法超预算 → CONTEXT_BUILD_FAILED） | `batch5-assembly.test.mjs:2064-2094`（E1-06 P0/P1 任何预算下 action=protected）、`:2094`（E1-07 overflow 必须声明） | **覆盖** |
| E124 | §7.3 L1084-1089 CUT-P0/P1 永不裁剪；P2 优先保留必要时压缩；P3 证据记忆按相关性；P4 近期详细；P5 概览与偏好 | `core/dlcm.js:26-34`（段 cutPriority）+ `:699-746`（阶梯：P2 压缩重算、P3+ 整段裁） | `batch5-assembly.test.mjs:468`（X-09 neverCut 只有 P0/P1）、`:633`（C-03 层级合法）、`:2013`（E1-01 配额固定） | **覆盖** |
| E125 | §7.3 L1082-1089 裁剪必须留账：`cutTrace` / `cutSummary` / `budgetStatus` 三件套可解释每次结果 | `core/dlcm.js:612`（ladderTrace 从第一次变更就记）、`:769-785`（cutSummary 五桶 + budgetStatus）、`:944-947`（出参） | `batch5-assembly.test.mjs:2017`（E1-02 配额与内容预算分开记）、`:1974-2100`（E1 段） | **覆盖** |
| E126 | §7.3 L1099 配置键统一 `dlcm.priority.cutP{n}`，禁止裸写 `P4` | 违反/缺失：`core/values.js:174` 只有 `CUT_P` 索引常量；`core/dlcm.js:26-34` 用数字 `cutPriority`，**没有 `dlcm.priority.cutP*` 参数键**（§11 的 16 键里也没有） | 无 | **未覆盖**：文档要求的配置键命名在实现里不存在，且 §11 未登记 → 两处都不落地 |
| E127 | §7.3 L1103 仅**稳定前缀**字节级不变（KV cache 命中）；动态尾部每轮重算允许整体替换 | `core/dlcm.js:235-242`（buildPrefix 只由稳定输入决定）、`:811-815`（prefixHash/tailHash 分开算） | `batch5-prefix.test.mjs`（前缀/尾部切分段，161 条）、`batch5-assembly.test.mjs:1851`（P-10 快照真写库） | **覆盖** |

### §7.4 组装 11 步与快照

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E128 | §7.4 L1107-1119 组装 **11 步**且顺序固定（第 5 步 = G1，第 9 步 = G2） | `core/assembly.js:19-31`（ASSEMBLY_STEPS 声明）+ `core/dlcm.js:912-924`（执行记录 11 条） | `batch5-assembly.test.mjs:563-564`（D-01/D-02 步数 = 文档）、`:506`（X-22 G1/G2 位置） | **覆盖** |
| E129 | §7.4 L1119 第 6 步 = "六路检索 → 融合排序 → **三档分流**" | 部分：`core/dlcm.js:482-555` 只做通道融合排序，**无三档分流**（见 E070） | 无 | **未覆盖**：步骤名里的"三档分流"在 dlcm 里没有对应代码 |
| E130 | §7.4 L1119 第 7 步 = 按意图取详情档 | `core/dlcm.js:588-594`（precisionOf：quote/detail/gist）+ `:911`（tiers） | `batch5-assembly.test.mjs`（tiers 段） | **覆盖** |
| E131 | §7.4 L1123 快照 11 个字段（snapshot_id/model/constitution_ver/persona_ver/profile_ver/prefix_hash/tail_hash/token_budget/tokens_used/policy_applied/body_hash） | `core/dlcm.js:869-876`（INSERT 全字段）+ 返回值 `:926-962` | `batch5-assembly.test.mjs:480`（X-14 解析 11 字段）、`batch6-safety.test.mjs:2014`（DDL 列 ⊆ 文档字段） | **覆盖** |
| E132 | §7.4 L1123 明细进 `context_snapshot_items`，按层落库且**七层全登记**（没贡献的记 0） | `core/dlcm.js:879-899`（byLayer 合并 + 七层补空 + 事务） | `batch5-assembly.test.mjs:852`（P-04 明细列集）、`:1851`（P-10） | **覆盖** |
| E133 | §7.4 L1118 快照与明细必须**同一事务**（不留"主记录在、明细缺"半成品） | `core/dlcm.js:864-907`（BEGIN IMMEDIATE + 明细失败即 ROLLBACK + snapshotId=null） | `batch5-assembly.test.mjs`（P 段快照原子性） | **覆盖** |

### §7.5 重建协议与自检

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E134 | §7.5 L1129 重建 **10 步**（读宪法→…→恢复认知），顺序不可变 | `core/dlcm.js:326-343`（REBUILD_STEPS + 中文名）、`:972-1046`（runRebuild 逐步执行 + detail） | `batch6-api.test.mjs:2477`（G-12b 项数 = 10） | **覆盖** |
| E135 | §7.5 L1133-1144 自检 **10 项**清单，每项有判据与失败等级（1/2/3/4/9/10 = fail，5/6/7/8 = warn） | `core/assembly.js:104-115`（SELF_CHECKS 10 条） | `batch5-assembly.test.mjs:3141-3144`（按 level 分 fail/warn 取项） | **覆盖** |
| E136 | §7.5 L1146 每项都**必须能失败**（可用反例触发）；fail 触发熔断、warn 只记录 | 部分：`core/assembly.js:126-206`（checkItem 用 `faults[key]` 注入可强制失败）；但 #4 `profile_valid` 查 `personas WHERE status … AND is_current = 1`，而 `core/schema.sql` 的 persons 表**没有 status/is_current 列** → 查询抛错被 `all()` 吞成 `[]` → 该项**数据上恒真** | `batch5-assembly.test.mjs:3166-3198`（K-15/b、K-16* 用 faults 注入） | **未覆盖**：#4 只能靠注入失败，数据路径恒绿；`#7 habit_timer` / `#8 semantic_index` 同理（只查一条 KV 行/表名） |
| E137 | §7.5 L1148 自检第 3 项（参数生效）与第 4 项（档案有效性）**必须拆成两项**，不得二选一 | `core/assembly.js:107-108`（两项独立） | `batch5-assembly.test.mjs:3140-3155`（rebuild/diag 同源；清单按 level 分组） | **覆盖** |
| E138 | §7.5 L1146 fail → 写入熔断；**P-2 裁决：整次自检 = 一次失败事件** | `core/assembly.js:222-233`（failHit → `recordFailure()` 一次；warn-only 中性；全绿 → recordSuccess） | `batch5-assembly.test.mjs:3170`（K-15 一次）、`:3182`（K-16b fail+warn 仍 1 次）、`:3188`（K-16c 全绿） | **覆盖** |
| E139 | §7.5 L1146 熔断的阈值 / 恢复 / 半开语义 | `core/assembly.js:264-307`（createWriteBreaker：连续 N 次开门、`recordSuccess` 复位、`runWrite` 拒绝）+ `:346-352`（WRITE_BREAKER_POLICY：N=3、recovery=on_next_success，标 `docStatus: self_declared`） | `batch5-assembly.test.mjs:3033`（K-06 N 次后 open）、`:3107`（K-12b 恢复接口）、`:3198`（K-15b 第 N 次才熔断） | **不明**：文档只写"fail 触发熔断"，**没有**阈值/半开/恢复定义；实现自设 3 次 + on_next_success 并显式声明，判据只钉"声明了一种语义" |
| E140 | §7.5 L1131 启动自检与 `/api/diag/boot` **共用同一份清单** | `core/route-diag.js:13-17`（handleDiagBoot → diagBoot）+ `core/assembly.js:251-262`（diagBoot 源 = SELF_CHECKS）+ `core/server.js:72`（HTTP 端点直接调 diagBoot） | `batch5-assembly.test.mjs:3140`（同源）、`batch9-locks.test.mjs:917`（diagBoot.metricsDecl 与 METRIC_TARGETS 数一致） | **覆盖** |

### §7.6 压缩协同

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E141 | §7.6 L1155 水位 35% / 60% / 80% → 预沉淀/瘦身/强制压缩；35%、60% 异步、**80% 同步** | `core/compaction.js:20-24`（WATER_LEVELS）+ `:65-74`（waterLevelOf 双入口） | `batch8-compaction.test.mjs:334`（A-DOC-03 三个升序档）、`:339-340`（A-DOC-05/06 只有 80 同步） | **覆盖** |
| E142 | §7.6 L1158 压缩四步顺序不可反：① 抽干编码 → ② 瘦身 → ③ 摘要(≤400) → ④ 重注入(≤200) | `core/compaction.js:30-35`（COMPACTION_STEPS）+ `:38-44`（limits）+ `:151-160`（buildReinjection/buildSummary） | `batch8-compaction.test.mjs:345`（A-DOC-07 次序）、`:402-403`（A-DECL-07/08 声明唯一且同名同序） | **覆盖** |
| E143 | §7.6 L1160 必须保留 5 项（最近 2 轮原文/未完成任务与承诺/新增事实 gist/未决问题/关键 quote ≤3） | `core/compaction.js:47-53`（MUST_KEEP 5 项） | `batch8-compaction.test.mjs`（mustKeep 段） | **覆盖**（声明层）；"真的保留了"无判据 |
| E144 | §7.6 L1162 二次压缩最多 2 层；第 3 层改日叙事重建 | `core/compaction.js:42`（maxLayers 2）、`:131-136`（layerAction） | `batch8-compaction.test.mjs:361`（A-DOC-13 层号显式）、`:684`（A-LAYER-00 层控入口） | **覆盖** |
| E145 | §7.6 L1164 证据外置：素材不进上下文，只进抽取结果 + `ref_id` | `core/compaction.js:139-148`（externalizeEvidence：`in_context:false` + ref_id） | `batch8-compaction.test.mjs`（外部化段） | **覆盖** |
| E146 | §7.6 L1166 宿主不支持压缩 → 降级"只告警不压缩"，diag 标 `degraded` | `core/compaction.js:55-62`（HOST_COMPACTION_POLICY）+ `:118-124`（!hostSupports 且 force → degraded/warnOnly） | `batch8-compaction.test.mjs`（降级段） | **覆盖** |

---

## §8 认知与学习

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E147 | §8.1 L1177 `horizon` = now/week/month/long，**按截止时间**（今天/7 天/30 天/更长） | `core/cog.js:22-42`（HORIZONS + horizonOf(dueAt, nowMs)） | `batch9-cog-learn.test.mjs:15-16`（契约 #1/#2：缺该组导出则整组每条都红；文件头 L51 说明 horizon 与 due_at 一致性由聚合断言核） | **覆盖** |
| E148 | §8.1 L1177 目标完成/放弃必须留 `closed_at` + `close_evidence` | `core/cog.js:89-109`（closeGoal） | `batch9-cog-learn.test.mjs:19-20`（契约 #5/#6；该组缺失即整组红） | **覆盖** |
| E149 | §8.1 L1178 **同一 `plan_scope` 内只允许一个 active plan**；不同 scope 可并行 | `core/cog.js:112-129`（createPlan 冲突即 VERSION_CONFLICT） | `batch9-cog-learn.test.mjs:21`（契约 #7） | **覆盖** |
| E150 | §8.1 L1178 旧计划转 archived 前必须检查未完成步骤/承诺/任务，有则先迁移或告警 | `core/cog.js:138-158`（archivePlan：pendingSteps → migrate 或 warnings） | `batch9-cog-learn.test.mjs:22`（契约 #8，含 `{ok, warnings[], migrated[]}` 形状） | **覆盖** |
| E151 | §8.1 L1179 决策必须记录"基于哪些证据、**排除了什么**（`excluded`）" | `core/cog.js:163-182`（recordDecision：basedOn 为空即抛） | `batch9-cog-learn.test.mjs:23`（契约 #9） | **覆盖** |
| E152 | §8.1 L1181 无证据的信念只能停在 hypothesis，注入时必须带"我猜" | 部分：`core/cog.js:63-70`（renderBelief）；`epistemic_status` 与注入文本的联动无强制 | `batch9-cog-learn.test.mjs`（belief 段） | **不明**：renderBelief 有"我猜"分支，但没有断言验证"无证据的信念一定进该分支" |
| E153 | §8.2 L1186 管线 8 阶段（反馈→候选→冲突→沙箱 20 段→审批→提交→观察 7 天→退化回滚） | `core/learn.js:18-21`（LEARN_STAGES）+ `runLearn:154-266` | `batch9-cog-learn.test.mjs:26`（契约 #10，8 段有序） | **覆盖** |
| E154 | §8.2 L1193 20 段抽样：**固定种子 + 分层 8/5/4/3**，同一候选每次抽同样 20 段；池不足不得复用凑数 | `core/learn.js:26-29`（分桶 8/5/4/3）、`:32-40`（确定性 PRNG）、`:46-110`（池不足即抛）；**但 `runLearn:214-218` 在候选无池时合成假池** | `batch9-cog-learn.test.mjs:27-28`（契约 #11/#12） | **不明**：抽样函数本身合规，生产入口用合成池兜底，沙箱回放在生产路径上恒"成功" |
| E155 | §8.2 L1194 退化判据四条（一致性 −5pp / 违禁词 +1 / 边界通过数下降 / diff 超阈值），不得由模型判断 | `core/learn.js:115-151`（DEGRADATION_RULES + degradeVerdict 四个 triggered） | `batch9-cog-learn.test.mjs:29-30`（契约 #13/#14：4 条判据 + 判定函数） | **覆盖** |
| E156 | §8.2 L1195-1197 观察期 7 天内任一判据触发即回滚；期内**不允许**同类变更叠加提交；回滚后保留候选/证据/diff/判据数值 | `core/learn.js:170-184`（stacking 即抛 VERSION_CONFLICT）、`:271-300`（observeLearning 7 天窗）、`:305-317`（rollback 落 learning_rollbacks） | `batch9-cog-learn.test.mjs:32-33`（契约 #16/#17） | **覆盖** |
| E157 | §8.2 L1203-1208 学习层级 6 行及自动更新权限（核心价值**不允许**自动修改） | `core/learn.js:323-349`（LEARNING_LEVELS + autoUpdatePermission：forbidden 档不可被票改变） | `batch9-cog-learn.test.mjs:34-35`（契约 #18/#19） | **覆盖** |
| E158 | §8.2 L1210 技能：反复踩坑 ≥3 次才固化；`skill_versions` 可回滚 | 部分：`core/learn.js:354-397`（recordStumble / solidifySkill / rollbackSkill）；`solidifySkill` **零调用者**（生产只记 stumble，不固化） | `batch9-cog-learn.test.mjs:36-38`（契约 #20-22） | **未覆盖**：固化入口无人调用，"≥3 次自动固化"在生产路径不成立 |

---

## §9 接口、事件与错误码

### §9.1 三层接口

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E159 | §9.1 L1220/1224-1239 内部方法 **13 个**（`7 memory + 4 self + 2 dlcm`） | `core/api.js:130-155`（API_CATALOG_META 13 条）+ `:157`（API_METHODS） | `batch6-api.test.mjs:268`（S-2 解析 14 = 13 + maintain）、`:278`（S-5 7+4+2+1） | **覆盖** |
| E160 | §9.1.1 L1235/1241-1256 v3.2.7 新增第 14 个方法 `memory.maintain(nowMs)`：入参必填、禁止读墙钟、幂等不需 key、部分失败 → CONTEXT_BUILD_FAILED | `core/api.js:140-148`（目录条目 naturalIdempotent）、`:694-791`（实现：缺 nowMs 抛 VALIDATION_ERROR、写 memory_events 由 applyLifecycle、写 pack、报 embeddingsMissing、degraded → 抛 CONTEXT_BUILD_FAILED 带 details） | `batch6-api.test.mjs:1293`（S-18b 幂等口径）、`:2383`（G-09c 幂等清单）、`:549`（14 个方法全部可调用） | **覆盖** |
| E161 | §9.1 L1233 `memory.restore(ids[])`：≤3 条、archived→active、写审计、逐条返回、禁止恢复 deleted | `core/api.js:636-675` | `batch6-api.test.mjs:1239`（I-15 ≤3）、`:1246`（I-15b 逐条）、`:1248`（I-15c 数量守恒） | **覆盖** |
| E162 | §9.1 L1228 `memory.encode` 出参 `{created[], merged[], quarantined[]}`，三键必须都在 | `core/api.js:390-396`（三键恒存在） | `batch6-api.test.mjs`（I-encode 键集 = 目录声明） | **覆盖** |
| E163 | §9.1 L1307 统一返回 `{ok, data, error:{code, reason_code?, message, retryable}, trace_id}` | 违反：`core/api.js:102`（okEnvelope）返回 `{ok, data, error}`，**没有 `trace_id`**；`core/errors.js:190`（failEnvelope）顶层还多一个 `http` | `batch6-api.test.mjs:1209`（I-env **只检查"没有多余键"**，不要求 trace_id 存在） | **未覆盖** + **判据缺陷**：14 个方法的返回信封都缺 `trace_id`，而 I-env 断言放过（详见 §18.2） |
| E164 | §9.1 L1276/1291-1304 幂等：有副作用方法必须带 `idempotency_key`；同 key 不同内容 → VERSION_CONFLICT（不静默覆盖） | `core/api.js:107-113`（8 个需 key）、`:176-196`（ensureMeta）、`:198-220`（idemLookup/idemStore 指纹比对 → VERSION_CONFLICT） | `batch6-api.test.mjs:1330`（I-18c 缺 key 必拒）、`:1360`（I-16c）、`:1221`（VERSION_CONFLICT 触发） | **覆盖** |
| E165 | §9.1 L1278-1289 `RequestMeta` 六字段（request_id/trace_id/actor/access_source/idempotency_key/timestamp），`access_source` **不是可选字段** | `core/api.js:1241-1243`（REQUEST_META_KEYS 6 键）；但 `ensureMeta:176-195` 不强制存在，只在给了时校验枚举 | `batch6-api.test.mjs:1080`（S-11 6 字段）、`:1089`（S-12 4/6 值） | **未覆盖**：字段表有，强制性没有（同 E029） |
| E166 | §9.1 L1221 对外暴露方法数"待核（暂记 6）"→ 必须显式标记未定，不得用设计表倒推 | `core/registry.js:461`（PUBLIC_METHODS_DECIDED = false）+ `core/api.js:1186-1202`（API_CATALOG_CALLABLE 全量可调用） | `batch6-api.test.mjs:2696`（P-01b 必须为 false）、`:2374`（G-09a）、`:2378`（G-09b 每方法有 handler） | **覆盖** |
| E167 | §9.1 L1274 24 工具 → 13 方法映射：每个工具至少映射一个方法，不得有无实现方法的工具 | 无（没有任何工具清单/映射表） | `batch6-api.test.mjs:2454`（G-09f-REGISTERED：缺表必须显式登记为未决） | **未覆盖**：映射表不存在，判据只保证"缺席被登记" |

### §9.2 事件总线

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E168 | §9.2 L1311 11 种事件类型（逐字） | `core/values.js:123-128`（EVENT_TYPES 11 个） | `core-contract.test.mjs:1444`（outbox.type CHECK 接受 11 种、拒未登记） | **覆盖** |
| E169 | §9.2 L1313 写库与事件**同一事务**（outbox） | `core/api.js:82-97`（inTx）+ `:354-372`（encode 在事务内写 outbox）+ `core/events.js:254-260`（emitOutbox） | `batch5-assembly.test.mjs:2922`（S-28b outbox 项出现/死信归零） | **覆盖**（encode 路径）；`memory.archived`/`persona.committed` 的 emit 在 try/catch 里（`api.js:578,984`），不是同事务 |
| E170 | §9.2 L1313 消费者幂等 + 失败指数退避 1s→2s→4s（上限 5min，5 次）→ 死信待人工 | 无消费者：`core/values.js:121`（OUTBOX 退避常量）+ `core/constants.js:86`（OUTBOX_RULE 字符串）；`core/` 内没有任何发送/重试/置 dead 的代码 | `persona-contract.test.mjs:882-886`（只核退避常量与 schema 注释一致） | **未覆盖**：整条消费链（幂等、退避、死信）只有常量，零实现；outbox 只进不出 |

### §9.3 错误码

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E171 | §9.3 L1317-1333 13 个公共码 + HTTP + 可重试（字符串与映射不得随意改） | `core/errors.js:24-38`（PUBLIC_CODES 13 条） | `batch6-api.test.mjs:259`（S-1 解析 13 行）、`:765`（错误体键集 ⊆ §9.3） | **覆盖** |
| E172 | §9.3 L1335 内部原因码必须映射到 13 个之一，**不允许孤立原因** | `core/errors.js:44-82`（REASON_CODES 27 条）；`MindError` 构造期强校验父子一致（`:142-147`） | `batch6-api.test.mjs:411`（S-8 reasonsOf 是反函数）、`test/errors.test.mjs:88-90` | **覆盖** |
| E173 | §9.3 L1335 每个原因码都应**有真实抛出点**（不得是死目录） | 部分：`core/errors.js:91-119`（PENDING_REASONS 27 条**全部**登记为"待接线"） | `test/errors.test.mjs:100-103`（只有 `--final` 才要求台账清空；默认跑法放过） | **未覆盖**：默认验收下每个原因码都允许"无抛出点"；§0.2 的 "0 孤立" 只证明映射，不证明接线 |
| E174 | §9.3 L1338-1340 错误响应五字段 `{code, reason_code, message, retryable, request_id}` | `core/errors.js:158-168`（toResponse）+ `:188-193`（failEnvelope） | `batch6-api.test.mjs:3066`（E-1 五字段一个不多一个不少） | **覆盖** |
| E175 | §9.3 L1349-1352 代码常量 ↔ 文档目录逐项核对通过前，**不得声称错误码已实现一致** | 部分：`core/errors.js:196`（ERROR_CODE_VERSION = '9.3/v3.2.6'，仍指向上一版）；无生成式核对清单 | `batch6-api.test.mjs:271`（S-4 16 键）、`:1502`（注册键集 = 文档 16 键）间接 | **不明**：字符串常量停留在 v3.2.6；文档要求"生成核对清单"，实现里没有生成器 |

---

## §10 治理：隐私、权限与失败语义

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E176 | §10.1 L1381 G1 判据：owner / scope / status / 有效期 | `core/dlcm.js:387-407`（四类分别 push 到 bad；过滤失败 → `POLICY_DENIED` fail-closed） | `batch6-safety.test.mjs`（G1 段，`excluded[].gate='G1'`）、`batch5-assembly.test.mjs:506` | **覆盖** |
| E177 | §10.1 L1381 G1 判据第 5 项：**访问权限**（Policy Gate） | 无：`dlcm.js:387-407` 不查权限；`core/security.js:138-195`（authorize）**零调用者** | 无 | **未覆盖**：G1 只做了 4/5；"无权候选不进排序"缺权限维度 |
| E178 | §10.1 L1363 `cloud_policy` 由 sensitivity 派生（normal→allow / personal→redact / sensitive→confirm / restricted→deny） | `core/security.js:16-35`（CLOUD_POLICY_BY_SENSITIVITY + deriveCloudPolicy，未登记档 → undefined 由调用方 fail-closed） | `batch6-safety.test.mjs:1255`（四档处理齐全）、`:353`（confirm 不注入） | **覆盖** |
| E179 | §10.1 L1369-1374 `confirm` ≠ 允许外发；未审批前**不得**进入模型请求（隔离） | `core/security.js:428-446`（isolated 与 included 分开）+ `core/dlcm.js:428-431`（confirm → excluded，不进 egress） | `batch6-safety.test.mjs:1091`（隔离区与准入区不相交）、`:1101` | **覆盖** |
| E180 | §10.1 L1371-1372 审批必须绑定数据范围/提供方/模型/用途/action hash；**任一变化立即失效** | `core/security.js:392-394`（APPROVAL_BINDING_FIELDS 9 项）、`:474-494`（逐项比对 → reason） | `batch6-safety.test.mjs`（approval 绑定段） | **覆盖** |
| E181 | §10.1 L1417 审批必须**单次使用**（不得被后续请求复用） | `core/security.js:511-547`（consumeApproval：条件更新 `WHERE status='approved'`，第二次 changes=0 → already_used） | `batch6-safety.test.mjs`（消费段） | **覆盖** |
| E182 | §10.1 L1374 `redact` 结果**必须重新过敏感度检查**，仍不过 → 降 `deny` | `core/security.js:49-63`（recheckRedacted）+ `:404-418`（g2ForItem 最多 2 轮后降 deny） | `batch6-safety.test.mjs`（redact 重检段） | **覆盖** |
| E183 | §10.1.1 L1388 多记忆外发时 G2 必须**逐条独立执行**，不得合并成宽松策略 | 部分：逐条策略在 `core/security.js:404-418` + `dlcm.js:420-437` 成立；但**聚合入口 `security.js:425-471`（aggregateEgress）零调用者** | `batch6-safety.test.mjs:1091`（只测 dlcm 路径） | **未覆盖**：请求级聚合（隔离区/审批释放/必要证据降级 `missingRequired`）没有任何生产入口 |
| E184 | §10.1.1 L1419-1423 三条硬边界：不得以低敏 `allow` 覆盖高敏 `deny`；脱敏后按最终内容审批；聚合不得扩大授权 | 逐条剔除成立（`dlcm.js:420-437` 每条独立）；请求级审批集合不存在 | 无（无断言测"低敏 allow + 高敏 deny 同批"） | **不明**：单条路径合规，聚合层缺失使"三条硬边界"无处落地 |
| E185 | §10.2 L1430 权限检查不依赖模型判断：Policy Gate 执行前校验（工具名 + 参数 + 目标 + action hash） | 无（只有 approval 校验；没有工具级 Policy Gate） | 无 | **未覆盖** |
| E186 | §10.3 L1439-1443 失败语义五条（云端不可用/重建失败/摘要失败/写入失败/切换失败） | 部分：`schema.sql` 默认 status=candidate（未回执停留，`batch2-recall:1620`）、`api.js:1011-1014`（CONTEXT_BUILD_FAILED）；无"本地照常 + 明确告知"的分支 | `batch2-recall.test.mjs:1620`（S5-04 candidate 默认）、`:1665`（S5-11） | **不明**：写入失败语义有载体，其余四条（云端/重建/摘要/切换）没有 |
| E187 | §10.4 L1447 删除七步顺序：原文→摘要→全文索引→向量索引→缓存→备份→**关系边** | `core/security.js:201-203`（DELETION_STEPS 唯一声明）、`:273-321`（按序执行、可续跑 resumeSteps） | `batch6-safety.test.mjs:677`（七步与文档双向一致） | **覆盖** |
| E188 | §10.4 L1449-1456 回执四态（completed / partially_completed / failed / pending_backup_expiry） | `core/security.js:241-246`（RECEIPT_STATES）、`:252-263`（receiptOf：critical 失败→failed、pending/failed→partially、备份期内→pending_backup_expiry） | `batch6-safety.test.mjs:703`（C-10a 备份期内不得报 completed）、`:714`（默认 completed） | **覆盖** |
| E189 | §10.4 L1462-1464 备份保留期可配、记录 policyVersion、超期未清**触发告警**并在 diag 显示未清条数（默认值 `[未决]`） | 部分：`core/security.js:618-636`（默认 30 天 + 环境变量覆盖 + policyVersion）；**无告警出口、diag 不显示未清条数** | `batch6-safety.test.mjs:1508`（A-10④ 恰好 30 天边界） | **不明**：保留期与边界有实现/判据；"超期告警 + diag 条数"没做 |
| E190 | §10.4 L1465 从备份恢复**必须重放删除墓碑**（不得让已删记录复活），墓碑两源 | `core/security.js:562-603`（tombstoneOf：deletion_jobs + audit_logs 两源；不可读 → fail-closed）、`core/archive.js:101-112`（restoreFromPack 前置守卫）、`core/backup.js:49-99` | `batch6-safety.test.mjs:2156`（BK-0 墓碑命中 source=deletion_jobs） | **覆盖** |
| E191 | §10.4 L1469-1472 关系边：删边不删对端；共享边不误删；实体清理前必须引用计数 | `core/memory.js:341-372`（deleteRelationsWithRefcount）+ `core/security.js:287-290` | 未定位到断言（`batch6-safety` 只覆盖墓碑段） | **不明**：实现存在（含 refcount），但我在 18 份判据里没找到钉 refcount 的断言 |
| E192 | §10.5 L1476-1480 鉴权三档：`development_local` 默认关、`single_user_secure` 默认开、`remote_or_multi_user` 强制开且所有写路由统一中间件 | 函数层：`core/security.js:106-110`（AUTH_PROFILES）、`:140-177`（按 profile 决定是否要令牌）；**无写路由**（`core/route-diag.js:8-10` 只有一条 GET 诊断路由） | `batch6-safety.test.mjs:504-534`（三档 + 令牌 + CSRF 行为） | **覆盖**（判据层）；"写路由统一中间件"无对象（见 E193） |
| E193 | §10.5 L1486-1494 `development_local` 仍必须五条防护：Host 反 rebinding / Origin 白名单 / 写请求 CSRF / 禁 `*` CORS / 本地令牌 | 违反：`core/security.js:146-192` 实现 Host/Origin/CSRF/令牌（4 条，**无 CORS 白名单**）；且 **`security.authorize` 零接线**——`core/server.js:29-37` 用的是自己写的简化 authorize（只校验 bearer/回环），不带 Host/Origin/CSRF | `batch6-safety.test.mjs:523-534`（只测函数，不测 server） | **未覆盖**：防护函数存在但**没有任何 HTTP 入口调用**；真实 server 一条防护都没有 |
| E194 | §10.5 L1482 鉴权失败**不得**把正文写入 quarantine 或任何正式表，最多记最小化安全事件 | 因 E193 未接线，鉴权失败路径不存在 → 无写入风险，也无"最小化安全事件"实现 | 无 | **未覆盖** |

---

## §11 参数体系（唯一真源）

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E195 | §11 L1502-1519 参数**恰好 16 个键**，集中管理 | `core/params.js:15-55`（PARAM_DEFAULTS 16 键）+ `:58-65`（消费者台账） | `batch6-api.test.mjs:271`（S-4 16 键）、`:1502`（注册键集 = 文档）、`batch6-safety.test.mjs:1549` | **覆盖** |
| E196 | §11 L1521 改参数 = 新版本 + 回滚点 + 审计事件 | `core/params.js:260-272`（setParam 递增 configVersion + history）、`:274-288`（rollbackParam）、`:290-292` | `batch6-api.test.mjs:2311`（V-1 configVersion 两次改动 +2） | **覆盖** |
| E197 | §11 L1521 每次运行记录 `config_version` | 部分：`core/params.js:293`（configVersion()）可读；**没有任何"运行记录"写入点**（`evaluation_runs` 表零写入） | 无 | **未覆盖** |
| E198 | §11 L1506 `memory.retrieval`：topK=5 / minRel=.30 / absFloor=.05（作用于 rel_norm）/ finalMin=.25 / mmrλ=.7 / graphHops=0 / rrfK=60 | `core/values.js:43-44` + `params.js:23-26` | `batch2-recall.test.mjs:664-677`（k/W_max）、`:832`（S2-22 absFloor 作用于 rel_norm） | **覆盖** |
| E199 | §11 L1510 `memory.decay`：alpha .6 / reviewDiscount .5 / rFloor .02 / normalThreshold .15 / fuzzyThreshold .10；`archiveBelow` 已废弃 | `core/params.js:32-35`（+ `userAccessExtends:false`） | `batch2-recall.test.mjs:1627`（S5 生命周期）、`:1296`（S4-16 参数化阈值） | **覆盖** |
| E200 | §11 L1514 `personality` 19 维 + 默认 warmth .80 / rationality .85 / initiative .65 / humor .45 / patience .90 / verbosity .70 | `core/values.js:81` + `persona.js:257-262`（traitOf 读参数） | `batch4-relations.test.mjs:942`（19 维预算）间接 + `batch6-safety.test.mjs`（参数段） | **覆盖** |
| E201 | §11 L1517-1519 `evaluation.common / experiment_a / experiment_b` 三组逐项取值（含 `update_access_on_recall=false`、`hasValidHit=required`、`rankBy=rel_norm`、`useFinalMin=false`） | `core/values.js:148-163` + `params.js:52-54` | `batch2-recall.test.mjs:2136-2139`（common 两键）、`batch7-metrics.test.mjs:1140` | **覆盖** |

---

## §12 评测与验收

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E202 | §12.2 L1537 `evidence-recall@5` 目标 ≥620/714（86.8%） | `core/values.js:169`（EVAL_TARGET.recallTarget = 620/714）+ `core/metrics.js:32`（METRIC_TARGETS） | `batch8-metrics.test.mjs:183-195`（16 指标名双向） | **覆盖**（目标值有载体；714 实跑不在本仓） |
| E203 | §12.2 L1538 实验 A 有**自有**门槛，**不使用** `finalMin`（权重和只剩 0.8） | `core/eval.js:139-146`（EXPERIMENT_A_GATE + admitA）、`:251`（useFinalMin:false） | `batch7-metrics.test.mjs:1154`（分母仍是 L0 命中对数） | **覆盖** |
| E204 | §12.2.1 L1562-1569 `lifecycle-filter-loss` 必须用 **L0/L1 独立对照**，不得用 A−B | `core/eval.js:149-153`（lifecycleAllowed 只控 dormant/archived）、`:156-162`（safetyAllowed 在 L0/L1 相同）、`:623-660`（filterLossAtK 逐题比对） | `batch7-metrics.test.mjs:1046`（分母 3）、`:1095`（L0 未命中 → 0）、`:1140`（R.L0/R.L1 都在） | **覆盖** |
| E205 | §12.2.1 L1593-1595 统计单位是「题目-证据对」，并**同时**报题目级 | `core/eval.js:653-659`（pairLevel + questionLevel 同时返回） | `batch7-metrics.test.mjs:1154` | **覆盖** |
| E206 | §12.2.1 L1597 分母为 0 → 返回 **N/A**，不得返回 0% | `core/eval.js:182`（want.size=0 → value:null）、`:656`（den=0 → null） | `batch7-metrics.test.mjs:1095` | **覆盖** |
| E207 | §12.2.4 L1634-1647 每个指标的分子/分母/判分者/样本最小量（12 行） | `core/metrics.js:18-60`（MIN_SAMPLES / METRIC_TARGETS / DECAY_SUB_METRICS）+ `eval.js:584-603`（EVAL_METRICS） | `batch8-metrics.test.mjs:201`（口径表 12 行）、`:226`（最小量可解析） | **覆盖** |
| E208 | §12.2.4 L1651 `privacy_leak_count` 零容忍：只报次数、不取平均、一次泄露即失败 | `core/metrics.js:138`（privacyLeakCount 只做计数校验） | 未定位到"零容忍不得平均"的断言 | **不明**：函数按次数建模，但没有断言禁止把它与比率混算 |
| E209 | §12.2.2 L1614-1620 衰减鲁棒性拆三指标（answer_accuracy / uncertainty_calibration / unsupported_assertion_rate），不得用其一掩盖其二 | `core/metrics.js:63`（DECAY_SUB_METRICS 三项）、`:189-217`（decayRobustness 分项） | `batch8-metrics.test.mjs`（§12.2.2 段） | **覆盖** |
| E210 | §12.3 L1657-1663 证据等级 A/B/C，**不得把 C 级描述成 A 级** | 无代码载体（没有证据等级字段/校验） | 无 | **未覆盖** |
| E211 | §12.6 L1688-1713 24 项文档一致性检查（能否为 CI 段），且 §16.7 引用 `scripts/doc-consistency.mjs` | 违反：`scripts/` 只有 `build-v327.mjs` 与 `fetch-model.ps1`，**`doc-consistency.mjs` 不存在**；core 里无任何 24 项检查器 | 无（本项 `impl_status=pending`，但 §16.7 已经在描述一个不存在的脚本） | **未覆盖**（P1：文档自称"落地后应进 CI"，实际连脚本都没有） |
| E212 | §12.7 L1734-1759 候选准入 10 条验收（含第 10 条：V 命中但 rel_norm=0.03 → `hasValidHit=true` 而准入 false） | `core/recall.js:62-83`（hasValidHit）+ `:86-94`（admit）+ `core/eval.js:142-146`（admitA） | `batch2-recall.test.mjs:757-852`（S2-01…S2-25 覆盖 1–10 条）、`batch6-safety.test.mjs:1621`（§12.7 五条聚合）、`batch8-compaction.test.mjs:1406`（B24-09b 项数 = 10） | **覆盖** |
| E213 | §12.5 L1671-1677 测试集五层：单测 / 金标 100 轮 / probe 48 题 / 变异体 / 慢测 714（周更，不进 CI） | 部分：单测（18+7 套）、变异体（mutation-check 存在）；**金标 100 轮、probe 48 题、714 慢测均无实现** | 无 | **未覆盖** |
| E214 | §12.2.3 L1624-1626 跑基线前必须固定 8 项口径（含**过滤前候选数、过滤后候选数**），缺一不得作基线 | 无 harness（无数据集加载、无口径记录） | 无 | **未覆盖** |
| E215 | §12.2 L1539-1541 门槛一律 `[未决]`：先跑基线再定，不得先拍百分比 | `core/eval.js:221`（thresholdStatus: 'undecided'）、`:208-223`（computeMetrics 不内置门槛） | `batch7-metrics.test.mjs:809-816`（T1-* 不得内置数字门槛） | **覆盖** |

---

## §13 实施路线

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E216 | §13 L1767 阶段一验收：100 轮 0 丢失 0 编造；30 轮人设不崩 | 无（无 100 轮/30 轮跑测入口） | 无 | **未覆盖** |
| E217 | §13 L1768-1769 阶段二/三验收：归档 200 条 100% 命中、IO ≤2；`evidence-recall@5` 达标；`context_build_p95` 阶段容许 80ms→收敛 50ms | 部分：`core/metrics.js:80`（PERF_BUDGETS 声明 50ms）；80ms 阶段值无载体 | `batch8-metrics.test.mjs:254`（只断文档 50ms） | **未覆盖** |
| E218 | §13 L1770 阶段四验收：12 条对抗 12/12；回滚 ±5% | 无 | 无 | **未覆盖** |

---

## §14 风险与不做清单

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E219 | §14 L1779 风险 2 缓解：三次重试 + **降级入库** + `mem_stats` 暴露（防 quarantine 堆积） | 部分：quarantine 写入有（`api.js:224`）；无重试计数、无降级入库、`mem_stats` 只报数字不报堆积趋势 | `batch6-api.test.mjs:2097-2101` | **不明**：三项缓解只落了一项 |
| E220 | §14 L1782 风险 5 缓解：前缀/尾部隔离 + **CI 断言稳定段哈希不变** | `core/dlcm.js:811-815`（prefixHash/tailHash 分开） | `batch5-prefix.test.mjs`（前缀稳定性，161 条） | **覆盖** |
| E221 | §14 L1785 风险 8 缓解：启动**检测同名工具/段**并警告（防双注入） | 无（无工具清单、无同名检测；自检 #5 `inject_unique` 只查一条 `state_kv['dlcm.segments']` CSV） | `core/assembly.js:164-174` 对应断言只覆盖该 KV | **未覆盖** |

---

## §15 未决问题清单

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E222 | §15.A L1797 标题"真未决（**11 条**）"，表格实列 **12 行**（#1–#12，含 L1812 的"被自动召回是否算使用"） | —（文档侧） | `batch8-compaction.test.mjs:1406`（§12.6#24 只校验 §12.7 项数，不校验 §15） | **未覆盖**：项数自洽检查不覆盖 §15，标题与实列数不一致 |
| E223 | §15.B L1816-1824 "已裁决待落地 7 条"逐条状态与实现一致（#14"无正式恢复入口"、#17 executed、#18 executed） | 不一致：`core/api.js:636-675`（memory.restore 已是正式入口，含 ≤3/审计/逐条），§15.B #14 仍写"无正式恢复入口" | 无（无判据交叉核对 §15.B 与实现） | **未覆盖**：台账状态陈旧，且没有断言能发现它陈旧 |
| E224 | §15.A 每条未决都必须在代码侧登记（可被探针发现） | `core/pending.js:125-156`（16 条 probeExport 登记，覆盖 entity-map/anchor-120/host-compaction/public-methods/tool-map/backup-retention 等） | `batch6-api.test.mjs`（PENDING 探针段） | **覆盖** |
| E225 | §12.6 #23 L1712 正文里每个 `[未决]` 都必须在 §15 有对应条目 | 无检查器（E211 同一缺口） | 无 | **未覆盖** |

---

## §16 变更记录

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E226 | §16 L1828-1830 补丁编号必须带版本前缀（`V322-` / `V323-` / `V324-`），`R*` 全局唯一，禁止裸写 `P0-1` | 文档侧已改（§16.4–16.6 全部带前缀）；core 侧只有 `pending.js` 里 `P4-RULE-BODIES`、`P6-APPROVAL-BIND`、`P7-EVAL-AB` 三个**不带版本前缀**的自设 id | `batch8-compaction.test.mjs:1405-1406`（B24-09 只校验 §12.7 项数与分段） | **不明**：正文编号已合规，但实现侧自设 id 仍裸写 `P4-/P6-/P7-`，与"禁止裸写"冲突且无判据 |
| E227 | §16.8 L1982-1990 R23/R24/R25/R26/R27 每条都有落点 | 部分：R23（`recall.js:62-83` ✓）、R25（`decay.js:215-220` ✓）、R26（`values.js:150-151` ✓）；**R24（12.6 24 项）无落点**、**R27（聚合）零调用者** | `batch2-recall.test.mjs:757-782`（R23 六条）/`:2317-2365`（R26 相关） | **未覆盖**：5 条 P0 补丁有 2 条没落地 |
| E228 | §16.2 L1859-1879 D 类 20 条处置与实现一致（D6 2050/2650、D12 时间字段、D13 状态双轴、D14 13 码…） | 多数一致；D9（软配额语义）实现为 `QUOTA_SCOPE` 自设声明（`api.js:163-167`）；D18（宿主边界）标未决 | `batch6-api.test.mjs:2050`（U-1b 显式写入不限） | **不明**：20 条里我只逐条核了 6 条（D5/D6/D12/D13/D14/D19），其余未核 |

---

## §17 一句话

| # | 设计条目（出处） | 实现 | 判据 | 判定 |
|---|---|---|---|---|
| E229 | §17 L1996-2000 价值陈述（"每个数字只有一个来源、每个断言都标明证据等级、设计与实现分栏记账"） | 不可直接映射为代码；但可判的推论是"数字单源"（`values.js` + `params.assertSingleSource`）与"分栏记账"（`§0.2` 三态表） | `params.js:331-355`（assertSingleSource 双向比对）；§0.2 表本身**无判据**且证据引用已过期（见 §18.6） | **不明**：无判据性内容；其推论"单源"有条件覆盖，"三态记账"不成立 |

---

## 一、覆盖率（两种口径，分开给）

### 1.1 按条目数

| 判定 | 条数 | 占比 |
|---|---:|---:|
| 覆盖 | **153** | 66.8% |
| 未覆盖 | **49** | 21.4% |
| 不明 | **27** | 11.8% |
| **合计（分母）** | **229** | 100% |

### 1.2 按小节数（"整节覆盖" = 该节**每一条**都判覆盖）

| 口径 | 结果 |
|---|---|
| 文档共 18 个 `##` 节（§0–§17） | 我审的是 §2–§17 共 **16 节**（§0 修订索引、§1 目标与判据不在本次任务范围） |
| **16 节里"每一条都覆盖"的节数** | **0 节** |
| 逐节 覆盖 / 未覆盖 / 不明（条目数） | §2 9/2/2 · §3 3/1/2 · §4 9/3/1 · §5 39/8/7 · §6 21/8/1 · §7 25/3/2 · §8 9/1/2 · §9 11/5/1 · §10 10/5/4 · §11 6/1/0 · §12 9/4/1 · §13 0/3/0 · §14 1/1/1 · §15 1/3/0 · §16 0/1/2 · §17 0/0/1 |
| 逐节覆盖率 | §2 69% · §3 50% · §4 69% · §5 72% · §6 70% · §7 83% · §8 75% · §9 65% · §10 53% · §11 86% · §12 64% · §13 0% · §14 33% · §15 25% · §16 0% · §17 0% |

> **口径提醒**：这两个数不能混。66.8% 是"条目级"，不代表任何一节可以声称"已完成"；**没有一节达到整节覆盖**。
> 另外，153 条"覆盖"里有一部分是"纯函数 + 判据"（例如 §5.3 的公式、§6.5 的习惯步长），其**生产接线**另见"未覆盖"里的 E043/E105/E109/E110/E158 —— 这些不重复计数，但读报告时请连着看。

---

## 二、未覆盖清单（按严重度排序）

严重度定义：**P0** = 安全/隐私/"必须"完全无实现或零接线；**P1** = 有实现但零调用者 / 关键链路缺一段；**P2** = 缺判据或验收指标缺实现。

| 序 | 条目 | 缺什么 | 严重度 |
|---:|---|---|---|
| 1 | E193 / E194（§10.5） | **实现**：`security.authorize` 的五条浏览器防护（Host/Origin/CSRF/CORS/令牌）零接线；真实 HTTP 层 `server.js:29-37` 只有 bearer/回环校验，无 Host 校验、无 Origin、无 CSRF、无 CORS 策略 | **P0** |
| 2 | E177（§10.1 G1） | **实现**：G1 第 5 项"访问权限"没有代码；Policy Gate 完全缺失（E185） | **P0** |
| 3 | E183（§10.1.1 R27） | **实现 + 判据**：多记忆 G2 聚合 `security.js:425-471` 零调用者；隔离区释放、必要证据降级（`missingRequired`）无生产入口 | **P0** |
| 4 | E036（§5.1） | **实现**：编码门把 `memory_strength` 当 `sal`，五要素显著性公式在生产路径**零调用**（"显著性门"实际退化成"强度门"） | **P0** |
| 5 | E043（§5.3） | **实现**：`reinforceMemory` 零调用者 → 只有衰减没有强化；"被成功提取会抬升"不成立 | **P0** |
| 6 | E170（§9.2） | **实现**：outbox 只有写入，**没有消费者**：幂等、1s→2s→4s 退避、5 次后死信，全部只有常量 | **P0** |
| 7 | E163（§9.1） | **实现 + 判据**：统一返回信封缺 `trace_id`（14 个方法全缺），而 I-env 断言只查"多余键"不查"缺键"（§18.2） | **P0** |
| 8 | E111（§6.6） | **实现**：外环五道闸只有 4 道（缺"证据闸 ≥3 条跨 ≥7 天"）；`learning.threshold` 的唯一读取点 `selfClaimActivation` 零调用者 | **P0** |
| 9 | E211（§12.6） | **实现**：24 项文档一致性检查无实现，`scripts/doc-consistency.mjs` **不存在**（§16.7 已在引用它） | **P1** |
| 10 | E070 / E129（§5.6.2 / §7.4 第 6 步） | **实现**：dlcm 组装路径没有三档分流（无 `tierOf`），低强度记忆不会进模糊通道；步骤名写了"三档分流"，代码没有 | **P1** |
| 11 | E046（§5.3.1） | **实现**：`retention_factor` 没有生产者（`retentionOf` 只在 eval 用）→ 复合分里 0.20 权重在生产路径恒为 0 | **P1** |
| 12 | E047（§5.3.1） | **实现**：召回不记录 `algorithmVersion`/`config_version`（`memory.recall` 出参只有 `hits/traceId`）→ 结果不可复现 | **P1** |
| 13 | E025（§4.4） | **实现**：`touchRecalled` 零调用者 → `last_recalled_at` 永不写入 | **P1** |
| 14 | E029 / E165（§4.4 / §9.1） | **实现**：`actor`/`access_source` 不强制必带（只在给了时校验），文档明写"不是可选字段" | **P1** |
| 15 | E099（§6.4） | **实现**：`emotion.deltaSMax` 死参数（只用了 clamp01），"① 限幅"这一闸没有真正实现 | **P1** |
| 16 | E092 / E114（§6.3 / §6.6） | **实现**：`injection_enabled` / `enabled` 两列零读取者；"没有规则不得注入"只有 DDL 约束 | **P1** |
| 17 | E105 / E109 / E110（§6.5） | **实现**：`decayHabits` / `decayRelation` / `selfClaimActivation` 全零调用者 → 习惯消退、关系衰减、叙事激活在生产路径都不发生 | **P1** |
| 18 | E053（§5.5） | **实现**：`canReconsolidate` 零调用者 → 再巩固限幅（6h/≤3/conf>0.7）无人执行 | **P1** |
| 19 | E158（§8.2） | **实现**：`solidifySkill` 零调用者 → "踩坑 ≥3 次自动固化"不成立（只记录 stumble） | **P1** |
| 20 | E020（§4.1） | **实现 + 判据**：四级口径映射表缺失；实测 `schema.sql` 48 张 ≠ 文档 13/64 任一口径 | **P1** |
| 21 | E008（§2.3） | **实现 + 判据**：p95 只有声明与纯计算函数，无埋点/无 ≥1000 次采样来源 | **P1** |
| 22 | E013（§2.3 第 10 步） | **实现**：异步 LLM 慢通道 appraisal 不存在 | **P1** |
| 23 | E079（§5.7） | **实现 + 判据**：归档验收"IO ≤2"无实现无判据 | **P2** |
| 24 | E126（§7.3） | **实现**：`dlcm.priority.cutP{n}` 配置键不存在（§11 也没有），CUT 优先级只有代码内数字 | **P2** |
| 25 | E167（§9.1） | **实现**：24 工具 → 13 方法映射表不存在 | **P2** |
| 26 | E173（§9.3） | **实现/判据**：27 个原因码**全部**在"待接线"台账里；默认跑法不要求真实抛出点 | **P2** |
| 27 | E197 / E214（§11/§12） | **实现**：无"运行记录 config_version"、无基线统计口径 harness | **P2** |
| 28 | E210（§12.3） | **实现**：A/B/C 证据等级无载体 | **P2** |
| 29 | E213（§12.5） | **实现**：金标 100 轮 / probe 48 / 714 慢测均无 | **P2** |
| 30 | E216–E218（§13） | **实现**：四个阶段的验收（100 轮 0 丢失、归档 200 条、12 条对抗、回滚 ±5%）全部无跑测入口 | **P2** |
| 31 | E221（§14） | **实现**：双注入检测（同名工具/段）缺失 | **P2** |
| 32 | E017（§3.1） | **实现**：`V1-L0`–`V1-L6` 迁移映射表不存在 | **P2** |
| 33 | E222 / E223 / E225（§15） | **判据**：§15.A 标题 11 条 vs 实列 12 行；§15.B #14 状态陈旧（restore 早已存在）；"每个 `[未决]` 都要在 §15"无检查器 | **P2** |
| 34 | E227（§16.8） | **实现**：R24（24 项检查）与 R27（G2 聚合）两条 P0 补丁没落地 | **P1**（与 9、3 同源，列此为口径完整） |

---

## 三、不明清单（含"哪一点不明"）

| # | 条目 | 哪一点不明 |
|---|---|---|
| 1 | E001（§2.1 六模块职责） | 数据所有权有载体，但"模块职责 / 不做什么"在代码里无对照物，判据只覆盖所有权 |
| 2 | E007（§2.3 12 步） | 判据只断"文档能解析出 12 步"，没有断"实现有 12 步结构"；实现里只有 11 步装配 |
| 3 | E018（§3.3 裸 L0 禁令） | 只有 `layerDomainProblems` 一个纯函数会拒 `L0`，全仓是否还有裸 `L0` 没有静态检查 |
| 4 | E019（§3.2 前缀不得混用） | `context_snapshot_items.layer` 落的是裸 `C0`…`C4`，与"必须带 `CTX-C`"冲突，但没有断言钉死 |
| 5 | E026（§4.4 `last_access_at` 废弃） | 实现确实零读取，但没有断言保证"将来加回来会红" |
| 6 | E033（§5.1 管线顺序） | 实现顺序（quote 校验 → 配额 → 门 → 去重）与文档（门 → 抽取 → quote → 去重）不同，文档未写"顺序不可反" |
| 7 | E040（§5.2 合并相似度） | 文档自标 `[未决]`；实现阈值（`MERGE_RULES`）无出处、未登记 |
| 8 | E051 / E054（§5.5） | `memory.consolidate` 的候选由调用方经 `meta` 喂入，作业内容（合并/补边/抽 gist）不在方法内发生；"八检查失败必须不发布"没有判据 |
| 9 | E056（§5.6.1 G 通道默认关闭） | 参数默认 0，但 `dlcm.js:493-500` 把"未显式关闭"解释成 1 跳；两条路径口径不同且无断言解释 |
| 10 | E062（§5.6.2 重排特征） | `mood_congruence`/`time_fit` 有实现与声明，但 `api.memory.recall` 不传这两个量 → 候选不带即 0 |
| 11 | E084（§5.8.2 回放期禁转换） | 只有纯函数层（不写库），生产侧没有"回放模式"开关去阻止写库 |
| 12 | E102（§6.4 evidence_refs） | 模型不提交增量这一半成立；`evidence_refs` 既不校验也不入库 |
| 13 | E120（§7.2 锚超 120 字） | 实现选了第三种处置（展示层截断 + 留痕），文档两个候选都没选，也未在 §15 登记为已裁决 |
| 14 | E139（§7.5 熔断阈值/恢复/半开） | 文档只写"fail 触发熔断"，没有阈值与恢复语义；实现自设 3 次 + `on_next_success`（`docStatus: self_declared`） |
| 15 | E143（§7.6 必须保留 5 项） | `MUST_KEEP` 只是常量清单，"真的保留了"无判据 |
| 16 | E152（§8.1 无证据信念） | `renderBelief` 有"我猜"分支，但没有断言验证"无证据必然进该分支" |
| 17 | E154（§8.2 20 段抽样） | 抽样函数合规，但 `runLearn` 在候选无池时合成假池兜底 → 沙箱回放在生产上恒"成功" |
| 18 | E175（§9.3 版本化） | `ERROR_CODE_VERSION` 仍写 `9.3/v3.2.6`；文档要求"生成核对清单"，无生成器 |
| 19 | E184（§10.1.1 三条硬边界） | 单条剔除成立；请求级聚合缺失使"不得以低敏 allow 覆盖高敏 deny"没有可测对象 |
| 20 | E186（§10.3 失败语义） | 五条里只有"写入无回执停留 candidate"有载体，其余四条无实现 |
| 21 | E189（§10.4 备份保留期） | 保留期与 30 天边界有实现/判据；"超期告警 + diag 未清条数"没做 |
| 22 | E191（§10.4 关系边引用计数） | 实现存在（`deleteRelationsWithRefcount`），但我在 18 份判据里没找到钉 refcount 的断言 |
| 23 | E208（§12.2.4 隐私泄露零容忍） | 函数按次计数，但没有断言禁止把它与比率/平均混算 |
| 24 | E219（§14 风险 2） | 三项缓解（重试/降级入库/mem_stats 堆积可见）只落了一项 |
| 25 | E226（§16 编号前缀） | 正文已合规，但 `pending.js` 里仍有裸 `P4-/P6-/P7-` 自设 id |
| 26 | E228（§16.2 D 类 20 条） | 我只逐条核了 6 条，其余未核 —— 这一条是**审核覆盖的自我限制**，不是实现问题 |
| 27 | E229（§17 一句话） | 无可判内容；其推论"单源"有条件覆盖，"三态分栏记账"不成立（见 §18.6） |

---

## 四、判据缺陷（单独列节）

### 18.1 断言 id 体系不统一（系统性）

A 级 18 份里只有 6 份有系统化 id；12 份的"标签"就是中文句子（`batch2-strength` / `batch4-traits` / `batch5-prefix` / `batch6-safety` / `batch7-metrics` / `batch7-replay` / `batch8-metrics` / `core-contract` / `persona-contract` 等）。
后果：无法按 id 引用单条断言、无法做"断言 ↔ 设计条目"的机器映射，本审核只能给 `文件:行号`。
证据：`test/independent/batch8-metrics.test.mjs:183-201`（全是中文句子标签）；对照 `batch2-recall.test.mjs:627`（`check(S1, 'S1-01', …)` 有 id）。

### 18.2 `I-env` 断言弱于设计（放过真实缺口）

- 断言：`test/independent/batch6-api.test.mjs:1205` `keys.filter((k) => !['ok','data','error','trace_id'].includes(k))` —— **只检查"没有多余键"**。
- 设计：§9.1 L1307 要求返回 `{ok, data, error, trace_id}`。
- 实现：`core/api.js:102` `okEnvelope = (data) => ({ ok:true, data, error:null })` —— **没有 trace_id**。
- 结果：14 个方法的信封全都缺 `trace_id`，断言仍绿。**这就是"整节覆盖"的假象来源之一。**
- 修法：加一条"必须存在 `trace_id`（或 data 内有 traceId 且目录声明）"，并把 `failEnvelope` 顶层多出的 `http`（`core/errors.js:190`）也纳入键集检查。

### 18.3 恒真断言

- `test/independent/batch5-assembly.test.mjs:1887`：`ok('P-11e', true, '实现未提供装配包装层（assembleForTurn 等），body_hash 只有两个出口，无需第三处核对')` —— 第一个参数是字面量 `true`，**永不失败**。
- 实现侧对称问题：`core/dlcm.js:917` `{ no: 5, name: 'G1 候选合法性过滤(在打分之前)', ok: excluded.length >= 0, … }` —— `length >= 0` 恒真，于是"第 5 步真的跑过"这个证据是空的（哪怕 G1 一行都没执行，`ok` 仍为 true）。
- 建议：P-11e 改成"要么证明第三处不存在（可断言导出清单里没有包装层），要么删掉"；dlcm 的 `steps[].ok` 改成由真实执行结果驱动（例如 `excluded.length > 0 || candidates.length === legal.length`）。

### 18.4 数据上恒真的自检项（§7.5 #4）

- `core/assembly.js:159-163`：`SELECT id FROM personas WHERE status IN ('expired','superseded','withdrawn') AND is_current = 1`。
- `core/schema.sql` 的 `persons` 表列是 `id,name,relation,familiarity,closeness,trust,mood_debt,stage,stage_since,updated_at` —— **没有 `status`，也没有 `is_current`**。
- 于是该查询恒抛错 → 被 `all()` 的 `catch { return [] }` 吞掉 → `bad.length === 0` → **永远通过**。
- §7.5 L1146 明写"每项都必须**能失败**（可用反例触发）；永远不会 fail 的自检等于没写"。现在它只能靠 `faults` 注入失败，数据路径上恒绿。
- 同类：#7 `habit_timer` 只查 `state_kv['habit.timer']` 是否存在（`assembly.js:181-185`）、#8 `semantic_index` 只查表名 `memory_vectors`/`vector_index`（表不存在！见 `registry.js:438-441` `UNBUILT_TABLES`，只留 `semantic.degraded` KV 一条路）。

### 18.5 判据文案引用了被取代的版本

- `test/independent/batch9-locks.test.mjs:6` 与 `:109`：文案写"唯一权威：`心智系统-总体设计-v3.2.6.md`"、"必须能读到设计文档 v3.2.6（唯一权威）"。
- 实际：`test/_doc.mjs:30` `PINNED_DOC_VERSION = 'v3.2.7'`，逻辑上钉的是 v3.2.7。
- 后果：断言是绿的，但**读判据的人会以为基准是 v3.2.6**——正好是本次审核明令"不要拿它当基准"的那一版。

### 18.6 §0.2 证据引用已过期

- §0.2 L64 的 `evidence_ref` 写"errors 自检探针：13 公共码 / **25 原因码** / 0 孤立"。
- 实测 `core/errors.js:44-82`：**27 条**原因码，且 `errors.js:91-119` 的 `PENDING_REASONS` 把 **27 条全部**登记为"待接线"。
- 即：§0.2 的 `test_status=done` 依据既过期、又只证明"映射存在"，不证明"有抛出点"。

### 18.7 文档自身缺陷（顺带发现，非判据缺陷）

1. §15.A 标题"真未决（**11 条**）"（L1797），表格实列 **12 行**（#1–#12，L1800–L1812）。§12.6 #24 的"项数自洽"检查不覆盖 §15。
2. §15.B #14 仍写"无正式恢复入口"（L1820），而 `memory.restore` 早已实现（`core/api.js:636-675`，含 ≤3/审计/逐条）。
3. §16.7 引用 `scripts/doc-consistency.mjs`（L1972），该文件**不存在**（`scripts/` 只有 `build-v327.mjs`、`fetch-model.ps1`）。
4. §9.3 的"代码常量 ↔ 文档目录逐项核对"从未生成核对清单，而 §0.2 已把它记为 `impl done`。
5. §6.5 L975 的"被欺骗 −0.15"与关系四维表的"−0.15 被欺骗"对得上，但表头写"**信任 trust** +0.03 兑现 / −0.15 被欺骗"，而 `relation.js:27` 用的 kind 名是 `deceived`（英文），文档没给 kind 名 —— 属可接受的自设，但未登记。

---

## 五、我认为最该先修的 5 条

| # | 条目 | 缺什么 | 严重度 |
|---:|---|---|---|
| 1 | **§10.5** | 五条浏览器防护与三档鉴权全部未接线：`security.authorize`（`core/security.js:138-195`）**零调用者**，真实 HTTP 层 `core/server.js:29-37` 只校验 bearer/回环 → 本机 DNS rebinding、恶意页面 CSRF、跨域写请求三条路都没堵 | **P0** |
| 2 | **§10.1.1（R27）** | 多记忆 G2 逐条聚合 `security.js:425-471` **零调用者**：隔离区释放、必要证据缺失降级、请求级审批绑定都没有生产入口；同时 G1 第 5 项"访问权限"（Policy Gate）整体缺失 | **P0** |
| 3 | **§5.1** | 显著性门把 `memory_strength` 当 `sal`（`core/api.js:342`）：五要素加权公式 `decay.salience` 在编码路径**零调用** → "显著性门"实际是"强度门"，§5.1 的整条判据链在生产上不成立 | **P0** |
| 4 | **§9.2** | outbox 只进不出：无消费者、无幂等、无指数退避、无死信。`values.OUTBOX` 与 `constants.OUTBOX_RULE` 只有常量，§9.2 的整节在运行时不成立 | **P0** |
| 5 | **§12.6** | 24 项文档一致性检查（含 15/16/17/18/19/20 六个 P0 口径）无实现，`scripts/doc-consistency.mjs` **不存在**；这正是本轮审核反复抓到"同一事实写两处、只改一处"的制度性缺口 | **P1** |


