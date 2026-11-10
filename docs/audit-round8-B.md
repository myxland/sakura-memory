# 第八轮独立审核 · B 组：运行时可达性审核

> 审核对象：`E:\WorkSpace\PersonalMemory`（HEAD `aba5285`）
> 权威设计：`心智系统-总体设计-v3.2.7.md`
> 审核人：第八轮独立审核 B 组（不采信作者报告，全部自跑）
> 审核日期：2026-11-10
> 本文档为**纯新增**，未修改 `core/**`、`test/**`、任何已存在的 `docs/**`。

---

## 0. 一句话结论

**12 项里，真可达 3 项 / 条件可达 3 项 / 未接线 6 项。**

最要紧的是：**判据全绿（4954/0）证明的是"每个零件单独能用"，不是"从真实入口走一遍真的会跑"。**
其中 `ORPHAN-EXPORTS` 这条唯一管接线的判据，把**判据自己**算作调用点（`core-contract.test.mjs:2627`），
因此"只有测试在调、生产从不调"的函数永远不会被判为孤儿。

---

## 1. 审计范围与方法

### 1.1 起点（真实入口，不从 `core/` 任意函数出发）

| 入口 | 位置 |
|---|---|
| `memory.encode/recall/query/correct/forget/restore/consolidate/maintain` | `core/api.js:258-1058`（`createApi` 返回的对象） |
| `self.state/appraise/propose/commit` | 同上 |
| `dlcm.assemble/rebuild` | 同上（`api.js:998`、`api.js:1035`） |
| HTTP `GET /api/diag/boot` | `core/server.js:43` → `core/route-diag.js:13` |
| `assembly.js#runSelfCheck` / `diagBoot` | `core/assembly.js:208` / `:251` |

### 1.2 我判定"可达"的三条标准（只有 ③ 才算"接线"）

1. **有定义** —— 文件里 `export function X` 存在；
2. **有内部调用** —— `core/` 内部有调用点（含被别的库函数调用）；
3. **从真实入口可达** —— 从 §1.1 的入口出发、沿**调用链**（不是名字相似、不是注释、不是判据）能走到，且**输入能从入口边界传进来**。

判据里出现的调用**不计入**标准 ③（这是本次审核最关键的一条，理由见 §5.1）。

### 1.3 三种"接线"的判词

- **接线**：入口可达 + 入口能把所需输入传进来 + 实测该分支真的执行；
- **条件接线**：入口可达，但**缺输入时退化**（不崩、不伪造），或只在特定输入/参数下才执行；
- **未接线**：入口不可达（零调用者，**或调用链在入口边界被截断**，例如 API 不透传入参）；
- **宿主约定**：设计上就不归 core 内部触发（由宿主/调度调用）。我另外核"这条约定有没有被登记、判据有没有覆盖"。

### 1.4 实证方法（不只看代码）

1. `grep -n` 建立调用链（所有结论都给 `文件:行号`）；
2. **插桩探针**：把 `core/` **复制**到 `%TEMP%\probe8B\core\`，在 60+ 个候选函数入口插入计数器
   （`globalThis.__HIT[name]++`），**不改仓库任何文件**；然后用 §1.1 的真实入口逐一驱动，读命中表；
3. **行为探针**：最小库（`node:sqlite` + `core/schema.sql` 建表），分别测"给了输入"和"没给输入"两种情形，
   看返回值 / 副作用 / 表行数 / 事件数；
4. 关键结论（V 通道边界、embedText/backfill 真推理）**再用未插桩的真实 `core/` 复核一遍**。

探针脚本：`%TEMP%\probe8B\{instrument,probe,dbg-*}.mjs`（跑完已删除，复现命令见 §8）。

### 1.5 基线复跑（先确认我没有在跟一个红着的仓库说话）

| 判据 | 我实跑结果 |
|---|---|
| `test/independent/core-contract.test.mjs` | **385 通过 / 0 失败** |
| `test/independent/batch5-assembly.test.mjs` | **337 通过 / 0 失败**（18 块全执行） |
| `test/independent/batch6-api.test.mjs` | **595 通过 / 0 失败** |

（`test/independent/` 实际是 **19** 份文件 = 18 份判据 + `mutation-check.test.mjs`，与任务书"18 份"的口径一致。）

---

## 2. 主表

| # | 项 | 真实入口 | 调用链（文件:行号） | 实测：给了输入 / 没给输入 | 判定 |
|---|---|---|---|---|---|
| 1 | **V 向量通道** | `api.dlcm.assemble` | 入口 `api.js:998` → 组装 `api.js:1007` `assembleContext({db,query,privacyMode,now,available})` → `dlcm.js:473-480` 读 `payload.queryVector`（**api 不传**）→ `dlcm.js:490` → `channels.js:337-338` `vectorChannel` → `channels.js:175-205` | 模块层给 `queryVector`：`channels=["V"]`；**真实入口给 `queryVector`：`channels=[]`**（被丢弃）；不给：`V.enabled=false, hits=0`（退化，不崩） | **未接线**（入口边界截断）<br>候选向量写入 = **宿主约定** |
| 2 | **G 图通道** | `api.dlcm.assemble` | `api.js:1007` → `dlcm.js:492` `seedsForGraph`（定义 `dlcm.js:251-272`）→ `dlcm.js:493-500` graphHops → `channels.js:341` → `channels.js:208-232` `graphChannel` | 有强边：`channels` 含 `G`；`memory_relations` 为空：`G.enabled=true, hits=0`（开着无命中，§5.6.2③ 语义，不崩） | **接线** |
| 3 | **T / A / P 三路** | `api.dlcm.assemble` | `api.js:1007` → `dlcm.js:486` 传 `timeAnchor`（`payload.now` 兜底）、`dlcm.js:487` 传 `mood/intentions` → **`channels.js:342-344` 的 producer 只读 `opts.timeHits/affectHits/prospectiveHits`**（全仓无任何写入点）→ `retrieval.js:91/112/129` 三个函数**零调用者** | 给全 `timeAnchor+mood+intentions`：`T/A/P.enabled=true, hits 全 0`；手工补 `timeHits/affectHits/prospectiveHits` 才 `1/1/1` | **未接线**（假开） |
| 4 | **`memory.maintain` 8 步** | `api.memory.maintain` | `api.js:694-791`：①`api.js:711` ②`api.js:719` `strengthAtT`+`lifecycleState`（`decay.js`）④`api.js:729` `applyLifecycle`（`events.js:199`）⑤`api.js:737-738` `writePack`→`verifyPack`（`archive.js:50/80`）⑥`api.js:750` `rebuildIndexes`（`archive.js:129`）⑥b`api.js:761` 向量缺口 ⑦`api.js:780` state_kv ⑧`api.js:767-778` 诊断 | 实测：`{"dormant":["old1"]}` → 第二次 `{"archived":["old1"]}` + `pack={entries:1, verified:true}` + `memory_events=2` + `state_kv maintain:last` 落库 | **接线** |
| 5 | **`consolidate('replay')` / `forget(hard)` 七步 / `archive.writePack+verifyPack`** | `api.memory.consolidate`、`api.memory.forget`、`api.memory.maintain` | replay：`api.js:807` `dailyCard`（`consolidation.js:70`）；七步：`api.js:614` `runDeletion`（`security.js:265-359`）+ `api.js:630` `markDeleted`；pack：`api.js:737-738` | replay：`card={"day":"2026-01-01","text":"用户住在杭州…"}`（**纯计算，不落库**）；hard：`steps` 七键全 `done`、`gist=［§10.4 原文已按删除流程清除］`、`detail/quote=null`、`deletion_jobs.status=completed`、`audit_logs(memory_deleted)=1`；pack：`verified=true` | **条件接线**（replay 只产卡不落库）／七步与 pack = **接线** |
| 6 | **compaction 四步** | `api.dlcm.assemble` | `api.js:1018-1030` `runCompaction`（`compaction.js:181`）→ `layerAction:184` + `externalizeEvidence:198` + `buildSummary:202` + `buildReinjection:205` + `capQuotes:208` | 预算 200 → `pct=80 level=force steps=[drain_encode,slim,summarize,reinject]`；预算 400 → `pct=35 level=presediment` 同四步；预算 2000/6000 → `level=null steps=[]`（**四步零件仍每次都被调用**，只是 `steps` 清单为空） | **接线** |
| 7 | **learn 观察期/回滚 · habit 发现 · relation 增量 · drift 预算** | `api.memory.encode`、`api.self.appraise`、`api.self.commit`、`api.memory.maintain` | learn：`api.js:50` `noteFailure`→`learn.js:354` `recordStumble`（唯一接线点）；`runLearn:154`/`observeLearning:271`/`rollbackLearning:305`/`solidifySkill:365` **零调用者**。habit：`persona.js:58 habitPromotion`/`:67 decayHabits`/`:39 habitHit`/`:53 habitTier` **零调用者**。relation：`api.js:834/838` → `relation.js:44/130`。drift：`api.js:885` → `persona.js:174` | learn：写库层失败 → `recordStumble=1`、`stumbles` 1 行；quote 非法（前置校验）→ **0**。relation：默认 kind `'positive_interaction'` **不在** `RELATION_DELTAS`（`relation.js:22-29`）→ `delta={}`；改传 `'interaction'` → `+0.01/+0.02` 且 `relationship_events.delta_json` 有值，但 `persons` 仍 `[]`（该人不存在时 UPDATE 影响 0 行）。drift：`humor 45→请求 30` 实际只到 `44`（单次预算截断），`trait_history`/`persona_versions`/`audit(persona_commit)` 全部落库 | learn **条件接线**（窄）／habit **未接线**／relation **接线但接错 kind**／drift **接线** |
| 8 | **eval 实验 A/B 与回放 · metrics 报告** | 无 | `eval.js` 只被 `api.js:29` 引入 `evalParamsNow`（用于 `api.js:1049`）；`runExperiment:484`/`replayAt:326`/`buildReport:274`/`computeMetrics:208`/`runEvaluation:674` **零调用者**；`metrics.js` 只被 `route-diag.js:6` 引入 3 个常量，`summarize:329`/`measureSteps:291` **零调用者** | 插桩命中 = 0（跑遍 14 个 API 方法 + HTTP 后） | **未接线** |
| 9 | **`server.js`** | 无生产入口 | `createServer:43`、`listenEphemeral:82-86`；`core/` 内**唯一** `http.createServer` 在 `server.js:44`；`createServer` 的唯一调用点是 `server.js:83`（在 `listenEphemeral` 内）；`scripts/`、`README.md`、根目录 md **均无**启动点 | 我手工 `listenEphemeral({db})` → `GET /api/diag/boot` **200**，`body.checks` 10 项，与 `diagBoot()` 同源 | **未接线**（宿主启动／库函数） |
| 10 | **`backup.js`（A-10 保留期/墓碑重放）** | 无 | `planRestore:55`、`replayTombstones:92`、`backupAgeState:31`；**整个 `core/backup.js` 零 importer**（`grep "from './backup.js'"` = 0 命中） | 无法从任何入口观测（模块从未被加载） | **未接线**（已登记为库函数，见 §4.10） |
| 11 | **`SIX_CHANNEL_STATUS.verified`** | 无 | 定义 `channels.js:290-297`；**运行时零读者**（只有 `registry.js:577` 的文字登记 + 判据 `batch5-assembly.test.mjs:956/1066-1082`） | 改 `verified:true`：运行时**无任何行为变化**（没有消费者）；判据侧 `W-06c` 红；改 `overall:'verified'` 则 `W-05/W-05b` 红 | **未接线**（无运行时消费者） |
| 12 | **错误信封（`failEnvelope` 五字段）** | 14 个 API 方法 + HTTP | `failEnvelope` 定义 `errors.js:188`；**唯一真实出口是 `server.js:75`**；`api.js:104` 只是 re-export；14 个方法抛的是 `api.js:53-66` `mindErr()` 造的 **plain Error（`name='MindError'`，但不是 `errors.MindError` 实例）** | 宿主 `catch(e)` 后调 `failEnvelope(e)` 实测得到 `{code:"CONTEXT_BUILD_FAILED", message:"内部错误（未分类异常）", http:500}` —— **真实码 `VALIDATION_ERROR` 丢失**；`e.toResponse()` 字段齐但 `request_id` **恒 null**（`api.js:61`）；写库约束失败抛 `{code:"ERR_SQLITE_ERROR"}` —— **连 `toResponse` 都没有**，非 §9.3 目录码直接泄漏 | **条件接线**（可观测，但会降级/漏码） |

---

## 3. 逐项详证（只在主表说不清的地方展开）

### 3.1 第 1 项 V：真推理跑得通，但真实入口把入参丢了

三段证据：

1. **宿主侧供给层是好的**（用未插桩的真实 `core/` 跑）：
   ```
   localModelStatus = {"available":true,...,"dim":512,"reason":null}
   embedText('用户住在杭州西湖区') → len=512 前3=0.0022,-0.0285,0.0663 用时=298ms
   embedTexts/backfill → {"scanned":2,"embedded":2,"failed":0,"model":"bge-small-zh-v1.5"}
   memory_embeddings 行数 = 2
   ```
   即：`models/bge-small-zh-onnx/onnx/model_quantized.onnx`（24 MB）在、`embedText` 真的出 512 维、`backfill` 真的落库。

2. **模块层 V 真的参与融合**（同一个库、同一批数据）：
   ```
   DL.assembleContext({db, query:'杭州', now, available:1200, queryVector: v})
     → refs 的 channels 集合 = ["V"]
   ```
   代码路径：`dlcm.js:473-476`（取 `payload.queryVector`）→ `dlcm.js:477-480` `loadEmbeddings` → `dlcm.js:491` 把向量挂到候选 → `channels.js:337-338` → `channels.js:175-205`。

3. **真实入口把 `queryVector` 丢了**：
   `api.js:1007`
   ```js
   const r = assembleContext({ db, query: String(query ?? ''), privacyMode: privacyMode ?? 'external', now: nowOf(ctx), available: b })
   ```
   只传 5 个键。宿主即使把 `queryVector` 放进第 4 个参数 `ctx`（`api.js:998`），也**永远到不了** `assembleContext`。
   实测（真实 `core/`）：
   ```
   API 层    api['dlcm.assemble']('杭州',1200,'external',{now:T0, queryVector:v}) → channels = []
   模块层    assembleContext({db,...,queryVector:v})                             → channels = ["V"]
   ```
   > 这不是"退化为无命中"——是**输入通道不存在**。`CHANNEL_AVAILABILITY.V.enableWhen`（`channels.js:261`）写的是"提供 queryVector 且 …"，但**没有任何调用方有能力提供**。

4. `embedding.saveEmbeddings` 在 `core/` 里的调用点：**只有一处**，`embedding.js:189`，在 `backfill`（`embedding.js:180`）内部；而 `backfill` 在 `core/` 内**零调用者**（`grep -n backfill core/*.js` → 定义 1 + 注释 3）。→ **候选向量写入 = 宿主约定**，已登记在 `registry.js:563`，判据直接测 `saveEmbeddings`（`batch5-assembly.test.mjs:1310/1317`），**未测"谁能把 queryVector 送进真实入口"**。

### 3.2 第 3 项 T/A/P：`enabled:true` 是假的，producer 恒返回空数组

`channels.js:336-344`（逐字）：
```js
put('L', query.length > 0, () => lexicalChannel({...}))
put('V', Array.isArray(queryVector) && hasEmbedding, () => { ... })
put('G', graphHops > 0 && seeds.length > 0, () => graphChannel({...}).hits)
put('T', Boolean(opts.timeAnchor ?? opts.from ?? opts.to), () => opts.timeHits ?? [])
put('A', (opts.mood !== undefined && ...), () => opts.affectHits ?? [])
put('P', Array.isArray(opts.intentions), () => opts.prospectiveHits ?? [])
```
- T/A/P 的"命中"来自 `opts.timeHits / affectHits / prospectiveHits` —— **全仓没有任何代码写这三个键**（`grep` 结果：只在 `channels.js:342-344` 出现各 1 次）。
- 真正会算 T/A/P 的函数 `retrieval.timeChannel:91` / `affectChannel:112` / `prospectiveChannel:129` **零调用者**（`retrieval.js` 只被 `api.js:34` 引入 `applyPrecision`）。
- `dlcm.js:486-487` 确实把 `timeAnchor`（`payload.now` 兜底）、`mood`、`moodValence`、`intentions` 传进 `runChannels` —— 于是 `T/A/P` 的**开关判定为真**，但 producer 返回 `[]`。

实测（模块层，输入给全）：
```
runChannels(enabled)=["L","T","A","P"]
runChannels(T/A/P hits)={"T":0,"A":0,"P":0}
补 timeHits/affectHits/prospectiveHits 后：{"T":1,"A":1,"P":1}
retrieval.timeChannel(...) = ["m1"] / affectChannel = [] / prospectiveChannel = ["m1"]   ← 函数本身是好的
```
→ **"通道开着但永不命中"不是设计允许的退化，是接线缺一段**：`runChannels` 期望调用方先算好 hits，而 `dlcm` 只会传原始输入。判据单测了三个通道函数（`batch3-pipeline.test.mjs:429/556/591/741`），却没测"它们在组装路径上有没有被调用"。

另外：`api.js:1007` 连 `timeAnchor/mood/intentions` 都不透传（只有 `now` 顺带兜底成 `timeAnchor`）。所以 **T 在真实入口里也只能"开"不能"命中"**。

### 3.3 第 2 项 G：接线了，但"参数能关掉"是假的

- 种子：`dlcm.js:492` `seedsForGraph(egress, queryText, 3, payload)`（定义 `dlcm.js:251-272`）。优先级：`payload.graphSeeds` → 词面命中前 3 → 无命中时 `scored.slice(0,1)`。**种子的真实来源是组装函数自己算的，不是宿主**，所以 G 不依赖宿主输入。
- 跳数：`dlcm.js:493-500`
  ```js
  const v = getParam('memory.retrieval').graphHops   // 参数默认 0
  return Number.isFinite(v) && v > 0 ? v : 1          // 0 → 1
  ```
  实测：参数 `memory.retrieval.graphHops = 0`，默认路径下 `channels = ["G","L"]` —— **参数层的"默认关闭"在组装路径上不生效**（注释 `dlcm.js:495-497` 自己承认"只在组装路径这样做"）。这会让"关掉 G"变成不可能（除非改代码）。
- `memory_relations` 为空：`G.enabled=true, G.hits=0, faults=[]` —— 与 §5.6.2③"开着≠有命中"一致，**属设计允许**。

### 3.4 第 4 项 `memory.maintain`：8 步真的都跑，但"跳过"被报成 `ok:true`

`applyLifecycle` 的调用点：**只有 `api.js:729`**（历史 audit 记的"零调用者"已修）。实测（干净库、一条 2025-06-01 的 active）：
```
maintain(2026-06-01) → {"dormant":["old1"]}      dormant_since 已写；memory_events +1
maintain(2027-06-01) → {"archived":["old1"]}     pack={"entries":1,"verified":true,"bad":[]}
memory_events = [{"status":"active→dormant"},{"status":"dormant→archived"}]
state_kv maintain:last = {"at":"2026-06-01...","checked":4,"degraded":0}
```
steps 数组实测 6 项：`load / compute_strength / apply_lifecycle / archive_pack / rebuild_indexes / embeddings_scan`；
文档注释里的 ⑦（写 `state_kv`，`api.js:779-783`）与 ⑧（返回诊断）不在 steps 里 —— 可接受，但**"⑥ 可选重建索引"未请求时返回 `ok:true, detail:"skipped:not_requested"`**：
```
maintain steps（含 skipped）= [{"step":"archive_pack","ok":true,"detail":"skipped:no_new_archive"},
                              {"step":"rebuild_indexes","ok":true,"detail":"skipped:not_requested"}]
maintain 顶层 ok = true
```
→ **"没跑"和"跑成功"在 `steps[].ok` 上不可区分**（只能读 detail 字符串）。这是可观测性缺口，不是功能缺口。

> 一个容易误判的坑（我踩了并查清）：`memory.query` 带 `actor:'user' + access_source:'explicit_query'` 会给每条结果写 `last_user_accessed_at`（`api.js:508-516` → `events.js:236-247`）。实测：
> ```
> query 前 last_user_accessed_at = null
> query 后 last_user_accessed_at = "2026-01-01T00:00:00.000Z"
> ```
> 生命周期锚点取 `max(created_at, last_user_accessed_at, last_reinforced_at)`（`events.js:212-216`），所以**先查一次再 maintain，记录就不沉了**。这是设计正确行为，不是 maintain 失效。

### 3.5 第 5 项 `consolidate('replay')`：只是算了一张卡，没写任何东西

`api.js:794-816` 全函数只做：`withinJobLimit` → `checkSummary` → `dailyCard` → 拼返回值。**不读库、不写库**。
实测：`replay → card={"day":"2026-01-01","text":"用户住在杭州（记录时间：…）","valid_until":"2026-01-08…","precision":"detail","refs":["m1"]}`；
对同一 db 调用前后逐表比对行数：
```
consolidate(replay) 前后表行数变化 = （无变化）
```
→ **`memory.consolidate('replay')` 是纯函数式回执，库里一行都没写**（连 `narratives`/`memory_events` 都没动）。

`consolidation.js` 里另外 4 个"巩固"零件**零调用者**：`semanticize:127`、`canReconsolidate:155`、`keepsDualTrace:144`、`learningThresholdNow:19`。它们的登记只出现在 `registry.js:514-516`。
→ **"巩固作业"在真实入口上只有配额/摘要检查 + 生成卡片**；语义化、可再巩固判定、双痕迹复检都没接。

### 3.6 第 6 项 compaction：四步每次组装都跑（这条是好消息）

`api.js:1018-1030` 无条件调 `runCompaction`；`compaction.js:181-233` 内部依次调 `layerAction:184`、`externalizeEvidence:198`、`buildSummary:202`、`buildReinjection:205`、`capQuotes:208`。
插桩命中（4 次 assemble）：`runCompaction=4 layerAction=4 externalizeEvidence=4 buildSummary=4 buildReinjection=4 capQuotes=4 planCompaction=8`。

唯一需要指出的语义偏差：§7.6 把 35%/60%/80% 分成"预沉淀/瘦身/强制压缩"三档，而实现**在任何一档都产出全部四步**（`steps` 恒为四项）。是否要按档裁剪属产品口径，不在本组判"错"。

### 3.7 第 7 项 relation：接了，但默认 kind 不在表里 → 增量恒为空

`api.js:831-839`：
```js
const kind = String(event.relationEvent ?? 'positive_interaction')
const delta = applyRelationEvent({ familiarity: 0.5, closeness: 0.5, trust: 0.5, moodDebt: 0 }, { kind, payload: ... })
recordRelationshipEvent(db, { personId: event.personId, kind, at: ..., delta })
```
`relation.js:22-29` 的 `RELATION_DELTAS` 键是 `interaction / positive / conflict / promise_kept / deceived / resolved` —— **没有 `positive_interaction`**。
实测：
```
relationDelta('positive_interaction') = {}
relationDelta('interaction')          = {"familiarity":0.01,"closeness":0.02}
调用方不给 relationEvent →
  relationship_events = [{"event_kind":"positive_interaction","delta_json":"{}"}]
  persons(p1) = []                      ← UPDATE 影响 0 行（该人不存在；api 不建档）
改传 'interaction' →
  relationship_events = [{"event_kind":"interaction","delta_json":"{\"familiarity\":0.01,\"closeness\":0.02}"}]
```
即：**默认路径下关系永不增量**（写了一条空 delta 的事件，看起来"有记录"）。另外 `api.js:835` 用**硬编码 0.5 基线**算一遍 delta 只用于回执，与库里真值无关 —— 回执里的 `before/after` 会误导。

### 3.8 第 7 项 learn：`recordStumble` 只在"写库层失败"才记账

`api.js:373-379` 的 `catch` 包住的是 `dedupeOrMerge`；而 quote 校验（`api.js:314`）、配额（`api.js:329`）、显著性门（`api.js:343`）都在它**之前**抛。
实测：`quote` 非子串 → `recordStumble` 命中 **0**；写库 CHECK 失败（`sensitivity:'非法值'`）→ 命中 **1**，`stumbles` 1 行。
→ §8.2"编码失败计入踩坑"在真实入口只覆盖 DB 级失败，**"被 §5.1 拒收"这类最常发生的失败不记账**（`memory.gate.dailyQuota` 打满同理）。
`learn` 的观察期/回滚/固化（`runLearn/observeLearning/rollbackLearning/solidifySkill`）**零调用者**。

### 3.9 第 9 项 HTTP：端点是真的，但没有生产启动点

- `core/server.js:43` `createServer` → `:44 http.createServer`；唯一调用点 `:83`（在 `:82 listenEphemeral` 内）。
- 全仓（`core/`、`scripts/`、`README.md`、根 md）**没有**任何 `createServer(...).listen(...)` 的启动点；`bin/`、`main.js`、`index.js` 都不存在。
- 实测（我手工起）：`GET http://127.0.0.1:<port>/api/diag/boot` → **200**，`{"ok":true,"status":200,"body":{"checks":[10 项…]}}`。
- 判据也做了同一件事：`batch6-api.test.mjs:2934` `await SRV.listenEphemeral({db,nowMs:T0MS,token:null})` → `:2935` 请求 → 断言 200/10 项。
→ "HTTP 端点可用"的证明来自**判据自己起了一个 server**，不是来自产品启动路径。属 `宿主约定`（登记：`registry.js:559-562`"不 listen，由调用方决定端口与生命周期"）。**判据覆盖了"handler 能用"，没有覆盖"谁来启动它"。**

### 3.10 第 12 项 错误信封：`failEnvelope` 在 API 出口会降级

`errors.js:172-181` 用 `err instanceof MindError` 判别；`api.js:53-66` 的 `mindErr()` 造的是 `new Error(...)` + `err.name='MindError'`（**不是实例**）。
实测（同一个 err 两种用法）：
```
e.toResponse()            → {"code":"VALIDATION_ERROR","message":"k 必须是非负整数","retryable":false,"request_id":null}   ← 码对，request_id 恒 null
failEnvelope(e)           → {"ok":false,"data":null,"error":{"code":"CONTEXT_BUILD_FAILED","message":"内部错误（未分类异常）",
                             "retryable":true,"request_id":null,"details":{"name":"MindError"}},"http":500}          ← 真实码丢了
写库约束失败抛出           → {name:'Error', code:'ERR_SQLITE_ERROR', errcode:275, errstr:'constraint failed'}，无 toResponse   ← 目录外码泄漏
```
另外 `api.js:61` 把 `request_id` 写死 `null`，连 `meta.request_id='REQ-42'` 都带不出来（实测输出里 `request_id:null`）。
→ 五字段**形状**能凑齐（`errors.js:188-193`），但**值不可信**：`code` 会降级成 `CONTEXT_BUILD_FAILED`、`request_id` 恒 null、SQLite 类错误根本没有五字段。宿主若按 `errors.js` 的注释去调 `failEnvelope(e)`，拿到的信息比 `e.code` 更差。

---

## 4. "未接线"清单（6 条 + 2 条附带）

每条写：**该不该接** / **谁该接** / **现在为什么没接**。

### 4.1 V 向量通道（`api.dlcm.assemble` 不透传 `queryVector`）
- **该不该接**：该。`channels.js:253-263` 已把 V 登记为 `enabled+implemented+implStatus:'executed'`，`ACTIVE_CHANNELS` 也含 V；对外声明"V 已接线"就必须真能参与。
- **谁该接**：`api.js:1007` 的 `assembleContext({...})` 调用点（把 `ctx.queryVector / ctx.timeAnchor / ctx.mood / ctx.moodValence / ctx.intentions / ctx.graphHops / ctx.graphSeeds` 透传下去）。一行改动、无算法风险。
- **为什么没接**：`dlcm.js` 侧按"入参由调用方准备"实现了（`dlcm.js:469-476`），但 `api.js` 这一层只透传了 5 个固定键，宿主**无处可给**。判据 `batch5-assembly.test.mjs:1324` 直接调 `assembleContext`（`callAssemble` 解析的符号是 `assembleContext`，见 `:414`），所以这条缝一直没被暴露。

### 4.2 T/A/P 三路（producer 读没人写的 `*Hits`）
- **该不该接**：该。这是"六路召回"里的三路，登记为 `implStatus:'executed'`（`channels.js:250-252`）。
- **谁该接**：`dlcm.js:484-501` 在调 `runChannels` 前，用 `retrieval.timeChannel/affectChannel/prospectiveChannel` 算出 `timeHits/affectHits/prospectiveHits` 再传（三个纯函数都已实现且单测通过）。
- **为什么没接**：`runChannels` 被设计成"只做编排，hits 由调用方给"（`channels.js:342-344`），而唯一的调用方 `dlcm.js:484` 没算。判据把三个通道函数单独测（`batch3-pipeline.test.mjs:429/556/591/741`），没测"组装路径有没有产出 hits"。

### 4.3 eval A/B 与回放、metrics 报告
- **该不该接**：`eval.replayAt/runExperiment`（§12.2 实验 B 回放）与 `metrics.summarize`（§12 指标报告）在文档里是**评测/报告期**的入口，属"没有产品内定时器也要有可调入口"的一类。
- **谁该接**：需要一个**明确的宿主/CLI 入口**（例如 `scripts/eval-*.mjs`），或登记进 `RESERVED_EXPORTS` 说明"评测 harness 未落地"。
- **为什么没接**：没有任何调用方；`registry.js` 只登记了 `eval.js:buildReport`（`:535`，注释写"harness 重建后才有调用点"）与 `REPLAY_FLAGS/REPLAY_RULES`（`:532-533`），**`runExperiment/replayAt/computeMetrics/runEvaluation` 与 `metrics.summarize/measureSteps` 一个都没登记** —— 它们靠"判据里有引用"逃过了 `ORPHAN-EXPORTS`（见 §5.1）。

### 4.4 `server.js` 无生产启动点
- **该不该接**：按 A1"最小 HTTP 层"的承诺，端点要"可用"，就得有人启动。
- **谁该接**：宿主启动脚本（core 明确不自建 HTTP，`registry.js:559`）。
- **为什么没接**：设计上就归宿主，**但仓库里没有给出这个宿主入口，也没有模板**；证据只有判据自起的临时 server。→ 严格说是 `宿主约定`，之所以列进"未接线"，是因为**除判据外没有任何"可运行的启动方式"存在于仓库**。

### 4.5 `backup.js`（`planRestore` / `replayTombstones`）
- **该不该接**：`replayTombstones` 是 §10.4 "从备份恢复必须重放删除墓碑"（doc:1465）的判据实现，**恢复流程必须有它**。
- **谁该接**：管理员恢复流程（宿主命令）。
- **为什么没接**：`core/backup.js` **零 importer**，整个模块从未被加载。已登记为库函数（`registry.js:553-554`），属"设计上归宿主"；判据也直接测它（`batch6-safety.test.mjs:2094/2110/2127`）。→ **`宿主约定`，但"宿主恢复流程"在仓库里不存在**，等于这条安全要求目前只有函数、没有流程。

### 4.6 `SIX_CHANNEL_STATUS.verified`（无运行时消费者）
- **该不该接**：B6 要求"升级必须是显式动作"。现在**有没有这个开关**被判据管着（`batch5-assembly.test.mjs:1066-1082`），但**没有任何运行时代码读它**。
- **谁该接**：`assembly.runSelfCheck`（10 项自检里没有"通道验收状态"这一项，`assembly.js:104-115`）或 `route-diag` 的 `/api/diag/boot` 响应。
- **为什么没接**：`channels.js:283-289` 的注释自己写了"本模块只承载状态"，但没有下游读者 → **把 `verified` 改 true，运行时一点变化都没有**（只是判据红/绿），这正是 B6 想避免的"改字符串就算验收"的镜像问题：**开关改了没人反应**。

### 4.7 附带：`learn` 的观察期/回滚、`habit` 发现、`consolidation` 的语义化/可再巩固/persona 的里程碑与特质增量
- **该不该接**：文档给了明确语义（§8 LEARN 五段、§6.6 习惯 cue→routine、§5.5 语义化与再巩固、§6.7 里程碑）。
- **谁该接**：`memory.maintain`（唯一"维护调度入口"）或 `memory.consolidate`（巩固作业入口）。
- **为什么没接**：`maintain` 的 8 步里没有它们（`api.js:677-693` 的注释就是全部步骤）；`consolidate` 只做配额+摘要+卡片。以下函数在 `core/` 内**零调用者**且**未登记进 `RESERVED_EXPORTS`**：
  `learn.runLearn:154 / observeLearning:271 / rollbackLearning:305 / solidifySkill:365`、
  `persona.habitHit:39 / habitTier:53 / habitPromotion:58 / decayHabits:67 / addMilestone:247 / applyTraitDelta:302 / personalityScore:290 / selfClaimActivation:219`、
  `consolidation.semanticize:127 / canReconsolidate:155 / keepsDualTrace:144 / learningThresholdNow:19`、
  `relation.decayRelation:61 / relationFallback:112`、
  `metrics.summarize:329 / measureSteps:291`。

### 4.8 附带：`maintain` 的 `steps[].ok` 把 "skipped" 报成成功
- **该不该接**：可观测性要求"没跑"要能被机器读出来（`api.js:689` 注释："部分失败不得报成功"）。
- **谁该接**：`api.js:744/754`（`skipped:*` 分支应给 `ok:null` 或单独 `skipped:true`）。

---

## 5. "判据是否覆盖该接线"

### 5.1 元级问题：唯一管接线的判据把**判据自己**算作调用点

`core-contract.test.mjs:2638` 的 `ORPHAN-EXPORTS` 是全场唯一检查"每个导出都有调用点"的判据。它的实现：
```js
2626  for (const [g, a] of analyzed) if (g !== f) refs += countNameIn(a.code, name)   // core 内部
2627  for (const a of testAnalyzed) refs += countNameIn(a.code, name)                  // ← 判据文件也算
2631  const probed = stringSet.has(name)                                              // ← 字符串整串等于名字也算
2632  if (refs === 0 && !probed) orphans.push(key)
```
后果：**只要有一份判据 import 了 `runLearn` 并调用它，`learn.js:runLearn` 就永远不会被判为孤儿**，哪怕产品里没人调。
这正是本次 6 条"未接线"能长期潜伏的机制原因。判据自身的负向对照（`:2642-2654`）只测"注释/字符串不算调用点"，没测"**判据里的调用不算产品调用点**"。

### 5.2 只测函数、不测可达性的判据（单列）

| 判据 | 它测什么 | 它没测什么（本次因此漏掉的） | 关联未接线项 |
|---|---|---|---|
| `batch5-assembly.test.mjs:1324`（V-1b） | 直接调 `assembleContext({queryVector})` → `channels` 含 `V` | 真实入口 `api.dlcm.assemble` 是否透传 `queryVector` | **V** |
| `batch5-assembly.test.mjs:414` | 符号解析顺序 `['assembleContext', ...]`（即永远拿模块函数） | `api.js` 14 方法入口 | V/T/A/P 全部 |
| `batch3-pipeline.test.mjs:429/556/591/741` | `timeChannel/affectChannel/prospectiveChannel` 纯函数行为 | 组装路径有没有产 `timeHits/affectHits/prospectiveHits` | **T/A/P** |
| `batch3-channels.test.mjs:798/828/866` | `vectorChannel/runChannels` 直接喂 `queryVector`/`queryEmbedding` | 同上 | V |
| `batch9-cog-learn.test.mjs:31-33/405-407` | `runLearn/observeLearning/rollbackLearning` 直接调 | 谁在运行时触发它们 | learn |
| `batch4-relations.test.mjs:28-39/301-326` | `habitPromotion/decayHabits/decayRelation/addMilestone` 直接调 | 谁在运行时触发习惯发现/关系衰减 | habit/relation 衰减 |
| `batch7-metrics.test.mjs:606+` | `runExperiment` 直接调（52 处） | 实验 A/B 在产品/调度里有没有入口 | eval |
| `batch6-safety.test.mjs:2094-2127` | `planRestore/replayTombstones` 直接调 | `backup.js` 有没有 importer、恢复流程在哪 | backup |
| `batch5-assembly.test.mjs:956/1066-1082`（W-05/W-06） | `SIX_CHANNEL_STATUS` 的字符串与开关 | 运行时有谁读 `verified` | verified |
| `batch6-api.test.mjs:2934`（H-1） | 判据自起 `listenEphemeral` → 200 | 产品启动点在哪 | server |
| `batch6-api.test.mjs:3045` | `failEnvelope(err)` 对**手工构造**的错误返回五字段 | `api.js` 的 `mindErr()` 产物喂给 `failEnvelope` 会不会降级 | 信封 |

### 5.3 覆盖了、且判得住的接线（这类要保留）

| 接线 | 判据 | 说明 |
|---|---|---|
| `applyLifecycle` 只被 `maintain` 调 | `batch6-api.test.mjs:2890-2894`（HM-7/HM-8） | 断言"重跑不新增 memory_events"+"无需 key 也能跑"，直接锁了 `maintain` 的真实执行与幂等 |
| `memory.forget(hard)` 七步 + 真票 | `batch6-api.test.mjs`（APPROVAL/DELETION 段）+ `batch6-safety` | 我实测一致：无票 `APPROVAL_REQUIRED`、有票七步 `done` |
| compaction 四步 | `batch8-compaction.test.mjs:639/648/653`（步序不可反）+ `api.js:1018`（唯一调用点） | 步序有判据、调用点只有一个；但"每次组装都调"这一点是我用插桩证出来的，判据未断言 |
| `writePack/verifyPack` | `batch5/batch6` 若干 + `api.js:737` | 我给的是"真实入口实测"证据 |
| `runSelfCheck`/`diagBoot` 同源 | `batch5-assembly` T-06c/T-06d + `batch6-api` H-1/H-2 | HTTP 200 与我手工请求一致 |

---

## 6. 我最担心的 5 条

1. **"六路召回"里真正参与融合的最多 3 路（L/V/G），且 V 在真实入口被截断 → 实际只有 L + G。**
   `CHANNEL_AVAILABILITY`（`channels.js:248-272`）却把 6 路全登记为 `enabled + implemented + implStatus:'executed'`。
   这是**对外声明与运行时的最大落差**：宿主/审计台读登记表会以为六路都在跑。
   （证据：`channels.js:342-344` 的 producer 恒 `[]`；`api.js:1007` 丢 `queryVector`。）

2. **`ORPHAN-EXPORTS` 把判据里的调用算作调用点（`core-contract.test.mjs:2627`）。**
   这条判据是"接线"的唯一守门人，它一失效，"零调用者"就永远不会红。我列的 20+ 个零调用者函数，全是靠判据引用逃过检查的。修法很小（`testAnalyzed` 不计入 `refs`，或只允许"产物断言"类引用），但影响面很大。

3. **`failEnvelope` 在 API 出口会降级成 `CONTEXT_BUILD_FAILED` + HTTP 500（`errors.js:173` vs `api.js:53`）。**
   宿主按注释调 `failEnvelope(e)`，拿到的是**错误码丢失**；不调它只读 `e.code` 又拿不到 `reason_code/http/request_id`（`request_id` 还恒 `null`）。
   而且 SQLite 类失败直接抛裸 `ERR_SQLITE_ERROR`（目录外码）。**§9.3 的错误分类在这条最常被触发的路径上不成立**。

4. **relation 的默认 `kind='positive_interaction'` 不在 `RELATION_DELTAS` 里（`api.js:833` vs `relation.js:22-29`）。**
   于是 `self.appraise(personId)` 会写入一条 `delta_json="{}"` 的事件 —— **看起来在记关系，实际增量恒为 0**，而且回执里给的 `before/after` 是硬编码 0.5 基线的算术结果，与库里真值无关。这种"有痕迹、无效果"最难被发现。

5. **V 的三段（`embedText`/`backfill`/`saveEmbeddings`）全都真的能用，唯独最后一米被 API 掐断。**
   这不是"没做"，是"做完了没接上"：我实测 `embedText` 298 ms 出 512 维、`backfill` 写入 2 条、`assembleContext` 能命中 `V`；
   但 `api.js:1007` 只传 5 个键。**同一条缝让 T/A/P 也无法从真实入口生效**（`api.js` 不透传 `timeAnchor/mood/intentions`）。
   修一条缝，四项判定（V + T/A/P）会一起从"未接线"变"条件接线"。

---

## 7. 数字汇总

| 判定 | 项数 | 项 |
|---|---|---|
| **接线（真可达）** | **3** | ② G 图；④ `maintain` 8 步（含 `applyLifecycle`/`writePack`/`verifyPack`）；⑥ compaction 四步 |
| **条件接线（缺输入退化 / 只在特定输入下）** | **3** | ⑤ replay+七步+pack（replay 纯计算不落库）；⑦ learn/habit/relation/drift（learn 窄、habit 断、relation 接错 kind、drift 好）；⑫ 错误信封（形状齐、值会降级） |
| **未接线** | **6** | ① V；③ T/A/P；⑧ eval+metrics；⑨ `server.js` 启动点；⑩ `backup.js`；⑪ `SIX_CHANNEL_STATUS.verified` |
| 其中属"宿主约定（设计如此）" | 3 | `embedding.saveEmbeddings/backfill`（§5 判据覆盖了函数、未覆盖"谁提供 queryVector"）；`server.js`（登记 `registry.js:559`）；`backup.js`（登记 `registry.js:553-554`） |

**12 项里：真可达 3 / 条件可达 3 / 未接线 6。**

---

## 8. 复现（探针都在 `%TEMP%`，跑完已删）

```powershell
# 1) 插桩：复制 core/ 并在 60+ 函数入口插计数器（不改仓库）
node %TEMP%\probe8B\instrument.mjs

# 2) 全入口驱动：14 个 API 方法 + HTTP，读 __HIT 命中表
node %TEMP%\probe8B\probe.mjs

# 3) 专项：V/G/T/A/P 在 API 层 vs 模块层
node %TEMP%\probe8B\dbg-channels.mjs
# 4) 专项：真实模型推理 + backfill + V 边界（未插桩的真实 core/）
node %TEMP%\probe8B\dbg-embed.mjs
# 5) 专项：maintain / applyLifecycle / archive pack
node %TEMP%\probe8B\dbg-maintain.mjs
# 6) 专项：relation kind / drift 预算
node %TEMP%\probe8B\dbg-rel2.mjs
# 7) 专项：错误信封 / recordStumble 触发路径
node %TEMP%\probe8B\dbg-envelope.mjs
# 8) 专项：graphHops 参数 / skipped 步的 ok
node %TEMP%\probe8B\dbg-last.mjs
```

---

## 9. 审核边界声明

- 未修改 `core/**`、`test/**`、任何已存在的 `docs/**`；本文档为唯一新增文件。
- 所有"接线/未接线"结论均给出 `文件:行号`；所有"行为"结论均给出探针输出原文。
- 我**没有**评"设计对不对"（那是 A 组的活）；我评的是"从真实入口走一遍，这个函数/分支真的会被调到吗"。
- 任务书提到"18 份判据、4954/0"：`test/independent/` 实际 19 个文件（18 判据 + `mutation-check`），我复跑了其中 3 份（385/337/595 全绿），未逐份复跑全部。
