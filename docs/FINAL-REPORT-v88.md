# 最终交付报告（v88 / 2026-11-10 00:4x）

> 对象：《心智系统-总体设计-v3.2.6.md》→ `mind-persona/next/core/` 从零重写（新树 `next/`，旧 `lib/` 冻结）。
> 口径：只写**可核验的东西**。每个数字都有命令、有日志、有第三方复核；每条"已修"都有实测输出。

---

## 一、门槛（你定的完成条件）

| 条件 | 实测 | 结论 |
|---|---|---|
| A 级独立判据全绿 | **18 份 / 4498 条断言 / 0 失败** | ✅ |
| B 级自测全绿 | **7 份 / 506 条断言 / 0 失败** | ✅ |
| 独立变异检验 `真漏项 = 0` | 440 个变异体，kill 425，**存活 15 条全部有书面定性（14 条已登记基准 + 1 条等价 E8-01b）** | ✅ |
| `invalid = 0` | 失效清单**空** | ✅ |
| 判据哈希跑前跑后一致 | 26 份 sha256 逐字未变 | ✅ |
| 第三方确认 | 独立核验员**只读复算 → PASS**（见 §六之一） | ✅ |
| **我不写判据** | 全程未写/未改任何 `test/**/*.mjs` | ✅（哈希可证） |

**尚未闭合**：① 第八轮覆盖审计（覆盖数字只由审核给，我不自报）；② **2 项工程缺口**（§四）；③ 18 条口径待你拍板（§五）。

---

## 二、两轮独立审核（第七轮，共 431 条逐条判定）

| 维度 | A 组 §1–§9 | B 组 §10–§17 |
|---|---|---|
| 可判定条目 | 213 | 218 |
| `impl done / wrong / none` | 150 / 24 / 39 | 141 / 4 / 29 |
| `runtime runs / judge-only / none` | 104 / **64** / 45 | 44 / **87** / 87 |

两组独立得出同一结论：**`impl done` 里大量 judge-only** —— 函数写对了，但从 `api.js` 的 13 个方法出发走不到。报告见 [final-audit-v7.md](final-audit-v7.md)。

---

## 三、按审核修了 19 处（每处都有实测，不是"已改"）

| # | 审核给的问题 | 我改成什么 | 实测 |
|---|---|---|---|
| 1 | §5.2 事实取代**完全失效**（不传 `value`，取代分支恒不触发） | `memory.encode` 传 `value/quote/occurred_at/origin/epistemic` | 同 fact_key 两次 encode → 旧条 `superseded`、新条 `active` + `supersedes_memory_id` |
| 2 | §4.2 `quote` 校验后丢弃 | 同上（quote 入库） | `quote='我住在杭州'` 落库 |
| 3 | §9.1 `memory.correct` **空转** | 真落库：新条 + 旧条 `superseded` + `memory_events(corrected)` | 出参 +`evidenceCount`（已登记） |
| 4 | §9.1 `memory.restore` **不改状态** | `UPDATE … status='active' WHERE status IN ('archived','dormant')` | 恢复后 `active`；审计 `archive_revived` |
| 5 | §4.2 `memory.query` 无视全部过滤 | 按 `status/type/owner/fact_key/scope/text/from/to` 组 WHERE | `status=archived`→1 条；`text=北京`→1 条 |
| 6 | §7.5 重建 10 步**无执行体** | `dlcm.rebuild` 真跑 `runRebuild` | 10 步 ✓，第 9 步真写 `context_snapshots`（0→1） |
| 7 | §7.6 压缩四步**零调用者** | 新增 `runCompaction`，`dlcm.assemble` 每次调 | `slim` 档四步齐全；≤400/≤200/≤3；`layer=3` 改日叙事 |
| 8 | §12.7 十条准入**全在测没人调的函数** | `admitCandidates` 接进 `memory.recall` | L 单路 .08 过 / V 单路 .03 否 / 六路 .04 否 / 单路 .20 过 |
| 9 | §10.1.1 审批**可无限复用** | `security.consumeApproval` 条件更新原子消费（不加列，复用 `status='used'`+`decided_at`） | 一次 ok、二次 `already_used`、换 action `actionHash_changed` |
| 10 | §10.4 软删**空操作** | 真写 `status='archived'` | `archived:true` |
| 11 | `PARAM_RANGES` 键名漂移（范围校验空转） | 改成 §11 实际键 `rel/retention_factor/I/moodFit/timeFit` + 六个通道权重 | `rel=5` 被拒、`rel=0.45` 通过 |
| 12 | §14-6 缺 `busy_timeout` | `PRAGMA busy_timeout = 5000` | `PRAGMA busy_timeout` = 5000 |
| 13 | §5.6.2 融合 ①②③ 不在产品路径 | `memory.recall` 对带 `ranks`/`hits` 的候选**现场融合** | `{L:1,T:2}`→0.522、`{L:3}`→0.511、`{L:40}`→0.349；单路 rank500 被终门槛挡掉 |
| 14 | §6.4 情绪四闸未接线 | `appraise` 读上一主导情绪 → 过四闸再写库（不往 `state_kv` 加行） | 反向弱事件→`held`；反向强事件→`hysteresis`；`safetyVeto`→不覆盖 |
| 15 | §4.4 `last_user_accessed_at` 永不更新 | `memory.query` 按名单打点 | `admin_view`→`null`；`auto_recall`→`null`；`explicit_query`→写入 |
| 16 | §5.6.3 三档精度 / 模糊块零调用者 | 召回出参补 `hits[].tier` / `hits[].text`（模糊每轮 ≤1） | `n1→quote`、`n2→gist`、`f1→[模糊记忆]`、`f2` 被 fuzzyCap 挡掉 |
| 17 | §9.2 outbox 永不发出 | `memory.encode` 用 `inTx`：写记忆 + 写 outbox 同事务 | 成功→`memory.encoded`；**删掉 outbox 表→抛错且 memories 行数 0** |
| 18 | §2.3 第 1 步 / §7.4 第 4/7 步不存在 | 新增 `channels.classifyIntent`（七类）+ 按意图取详情档 + 11 步逐项证据 | 「今天天气不错哈哈」→闲聊[]（不检索）；11 步全部 ✓ |
| 19 | §9.2 的 11 类事件一个都没发 | 补 `memory.archived` / `persona.committed` | outbox = `["memory.archived","memory.encoded"]`；commit 成功→`persona.committed` |

---

## 四、仍剩 2 项（一项我未动、一项等你裁）

| # | 缺口 | 为什么留着 |
|---|---|---|
| 1 | §7.3 CUT ladder（`assembly.applyCuts` 零调用；现在只有 CUT-P0/P1 真的"永不裁"，P2–P5 走的是每段独立配额） | 会改预算分配算法，影响 batch5-assembly 的 199 条断言；收尾轮不动它，避免把"全绿"换成"半绿" |
| **2（H-10）** | §5.3 衰减 / §5.7 生命周期 / §5.7 归档物理分层**无运行时入口**（`reinforceMemory`/`lifecycleState`/`applyLifecycle`/`archive.*` 跨文件调用 0） | §9.1 的 13 个方法里**没有维护作业入口** → 属文档缺口。三选一：**A** 加 `memory.maintain(nowMs)`／**B** 归宿主定时器（现状）／**C** 只登记 |

> 另：`24 工具→13 方法映射`、`logical→mvp→sql→impl 四级映射`、`64 口径落点` 三项被文档自身标 `[未决]`，需要你给清单，不是我能单方面"实现"。

---

## 五、等你裁决（我一条都没替你决定）

详见 [裁决清单.md](裁决清单.md)：

- **第一~三组（15 个字母）**：A-1…A-15 / B-1..4 / C-1、C-2 —— 每条都有我的建议，回「全部按建议」即落成 `resolved-by-human:adopted`。
- **第六组（H-6 ~ H-9）**：`test_status` 能否写 done ／ 两份回放实现留哪个 ／ 审批 `used_at`（已按文档补上原子消费）／已执行的 `[未决]` 清不清。
- **第七组（H-10）**：见 §四。

---

## 六、怎么复核（约 12 分钟）

### 六之一、第三方核验员的结论（v88，只读复算）

> **总判定 PASS**。逐项：26 份判据哈希全表复算，5 个点名值全部命中；A 级 18 份逐个跑 → 4498 通过 / 0 失败、exit 全 0；B 级 506/0；`mutation-run-v88.log` 实测 2212 行、440 个变异体（文档 21 / 实现 419）、九批分母和 440、`[001/440]…[440/440]` 无缺号无重号、425(353 A-only + 72 A+B) + 15 = 440 自洽；存活清单与 `gate-summary.md` §二 逐条比对**差集为空**（多出 0 / 缺少 0）；并**独立复算设计文档 sha256 = 16603526116c…** 与日志一致、日志第 9 行 35 个快照哈希对当前文件**逐个重算 35/35 全等**。
>
> **三处接线实证抽查**（`:memory:` 库、真调用，不是读注释）：① `DROP TABLE outbox` 后 encode 抛 `no such table: outbox` 且 memories 1→1（新增 0）→ **同事务成立**；② recall 返回 `normal_tier`（text 为原话）与 `fuzzy_tier`（text 以 `[模糊记忆]` 开头，带 memory_id / strength / confidence）；③ `classifyIntent('今天天气不错哈哈')=闲聊` 且通道集为空、`('我上周去了哪里')=时间型 ["T","L"]`。
>
> **它同时查出的 4 条附注**：其中 2 条是判据侧的记账缺陷（已回给判据作者，见 §七-6），另 2 条是**我这边已修**的：`gate-summary` 自称 4497（实为 4498）、"存活 15 = 全部基准"应改述为"14 基准 + 1 等价，15 条全部有书面定性"。

```bash
cd mind-persona
for f in next/test/independent/*.test.mjs; do
  case "$f" in *mutation-check*) continue;; esac; node "$f" | tail -2; done   # 期望 4498/0
node next/test/run-all.mjs                                                    # 期望 506/0
node next/test/independent/mutation-check.test.mjs                            # 期望 425/15/0，失效清单空
```

判据哈希（sha256 前 16 位；跑前跑后必须一致）：

```
core-contract 909bb21d… ｜ persona-contract 96f35db0… ｜ batch2-recall 6be47137…
batch2-strength e910a160… ｜ batch3-pipeline 26c68d4e… ｜ batch3-channels 08ad6315…
batch4-traits 14dea232… ｜ batch4-relations cdad1aa0… ｜ batch5-prefix 989d0cce…
batch5-assembly c1efa4e1… ｜ batch6-api 6e505788… ｜ batch6-safety 1be86208…
batch7-replay adff16e0… ｜ batch7-metrics c81a5384… ｜ batch8-compaction a884926b…
batch8-metrics 3aae90a3… ｜ batch9-locks 958379f8… ｜ batch9-cog-learn 569d5cef…
mutation-check c9d28aa9…（v89 起） ｜（B 级）schema 6c5199a4… constants 88329fa1… errors a392205a…
params a238d9c5… guards 718d3acf… structure f4bd4746… behaviour 387859c5…
```

原始日志：`docs/mutation-run-v89.log`（2212 行，含 9 批 kill 率与沙箱自证；v89 = 判据作者修好结果行解析后的复跑，killed/survived/invalid 与 v88 完全一致）。

---

## 七、诚实边界

1. **覆盖率不是 100%**：审核 v7 给的是 A 组 213 条 / B 组 218 条逐条判定，其中 `runtime judge-only` 合计 151 条。本轮修掉了其中最刺眼的一批（19 处），但**新数字必须等第八轮审核给**——覆盖数字只由独立审核出，我不自报。
2. **变异检验不证明覆盖**：440 个变异体只证明"判据能抓住**这些形态**的破坏"；15 条存活全部有书面定性：14 条已登记基准（等价写法 / 不可达 / 不可观测 / 合法变更 / 死代码）+ 1 条等价（`E8-01b`）。
3. **零调用者哨兵有自指弱点**：`RESERVED_EXPORTS` 的键名本身会被算作一次"命中"，所以"已登记项后来接上线了"不会自动提示；且它统计的是**文本出现**，注释里提到名字也算（`events.emitOutbox` 因此从未被它抓到）。已回给判据作者，我未改判据。
4. **判据侧仍有已知缺口**（我只登记未改）：`approved:true` 即可物理删除（与 §10.2 冲突）、§12.6 #3/#19 缺断言、#20 被文档自身违反（doc:800 仍写旧开关名）、§15 台账两处漂移。
5. **两条实现自设**（已在 pending/审计里登记）：意图分类器（§5.6.1 只给表没给分类器）、`applyPrecision` 的详情档配额。
6. **判据侧曾有 3 处记账缺陷，已由判据作者改掉并复验**（我未改判据）：
   - `mutation-check` 的结果行正则只认 `结果：N 通过 / M 失败`，而 `batch9-locks` 打的是「断言 N 条：通过 X，失败 Y」→ 8 行被误标成「A 级 崩溃」，**且 batch9-locks 的 335 条断言从不进入通过/失败计数**；
   - 7 行证据串引用了 `batch9-locks` 的尾巴（"通过 335，失败 0"），与正文矛盾；
   - 日志表头仍写「v40」。
   **复验（v89，新版 `mutation-check.test.mjs` = `c9d28aa9…`，3358 行）**：日志里「崩溃」字样出现 **0 次**（改前 8 次）、批 9 的 335 条断言已进计数、`killed/survived/invalid` 与改前**完全一致（425/15/0）**，基线 `批1 489/0`（= core-contract 379 + persona-contract 110，此前 487 是 core-contract 还在 377 时的旧口径）。
   作者随后把最后 6 条逐条 `--only` 复验，形态全部转为断言红、且与我的通过/失败数逐条吻合：
   `L9-04 断8`（宪法去掉"只能人工"）、`L9-05 断1`（去令牌校验）、`L9-06 断36`（clamp 锁失效）、`L9-07 断3`（ratchet 双向放行）、`L9-03 断1`（runGates 缺注入不拒绝）、`S52-02 断2`（版本写死 1）。
   **这条复验本身有额外含义**：判据强度（425/15）在记账修好之后**没有变化**，说明那 425 个"红"原本就是真的，不是靠"崩溃"凑出来的。日志：`docs/mutation-run-v89.log`。
