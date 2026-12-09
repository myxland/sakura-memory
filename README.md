# 心智系统 v4（发布候选）

**一句话**：让 AI 拥有一个不依赖模型的自己——记得住、会淡、会变、有脾气、有底线；**记忆可换，人格不换**。

| 项 | 值 |
|---|---|
| 规格版本 | v4.0（`docs/心智系统-总体设计-v4.0.md`，**唯一规格来源**） |
| 实现版本 | 4.0.0（`package.json`） |
| 运行时 | Node ≥ 22（用 `node:sqlite`）；`onnxruntime-node` 为可选依赖 |
| 状态 | **发布候选**：功能三批交付完成；使用说明见 `docs/USER-GUIDE.md`，状态见 `docs/DSH-MIND-v1.0.md` |

---

## 目录

```
PersonalMemory/
├─ AGENTS.md                   ← 实现期硬约束（自动加载）
├─ README.md                   ← 本文件：布局 + 进度
├─ cards/                     ← 种子人物卡
├─ lib/                       ← 实现
├─ test/                      ← 测试
├─ scripts/                   ← 工具脚本
├─ models/                    ← 本地 embedding（不入库）
└─ docs/
   ├─ USER-GUIDE.md           ← 使用/组件/API/MCP/embedding
   ├─ DSH-MIND-v1.0.md        ← 状态/评测/自查
   └─ 心智系统-总体设计-v4.0.md
```

---

## 唯一待办

- 所有未完成项统一维护在 [`docs/TODO.md`](docs/TODO.md)；旧任务/路线图文档已合并删除。

## v70 功能融合（2026-12-08）

- 单入口「心智中心」+ 七页签。
- 情绪/信任/账本/组合、人格旋钮/声音/风格库/演化、梗百科、语义表情、每日记忆摘要、频道与安全层。
- 详细状态、已验证项与未验证边界见 [`docs/V70-STATUS.md`](docs/V70-STATUS.md)。
- 真实 B站/贴吧/QQ/微信账号与真人盲测仍未验，不得写成已通过。

## 当前进度（唯一进度真源）

> 更新时间：2026-12-05 · 阶段：**发布候选**；功能、评测、限制见 `docs/DSH-MIND-v1.0.md` 与 `docs/USER-GUIDE.md`
> 依 AGENTS R1：下表「状态」列不含任何未跑过的结论。

| 模块 | 文件 | 状态 | 证据 |
|---|---|---|---|
| 常量与版本（8 个版本号、预算、阈值） | `lib/constants.js` | 已完成 | `node --check` 通过 |
| 错误码（13 公共码 + 原因码 + 三风格） | `lib/errors.js` | 已完成 | 同上 |
| ID（单调 ULID） | `lib/util/ids.js` | 已完成 | 同上 |
| 时间（UTC/本地日期/时区/夏令时） | `lib/util/time.js` | 已完成 | 同上；**未跑行为用例** |
| 原子写（tmp→fsync→rename、容错读行） | `lib/util/atomic.js` | 已完成 | 同上；**未跑行为用例** |
| 摘要（sha256 / HMAC / 稳定序列化） | `lib/util/hash.js` | 已完成 | 同上；**未跑行为用例** |
| 数据目录与布局（env>指针>默认；keystore 外置校验） | `lib/sys/paths.js` | 已完成 | 探针：`home: env` / `keystore outside: {"ok":true}` |
| 写权与实例（O_EXCL+心跳+世代+inode） | `lib/sys/lock.js` | 已完成（进程级，非内核锁） | 探针：acq→held→release→acq(epoch2) |
| 密钥（KEK/摘要密钥/凭据迁移包） | `lib/crypto/keys.js` | 已完成 | 探针：两把密钥独立、`v1:k_…` 摘要 |
| 载荷仓（外置+DEK 包裹+删除即删文件） | `lib/crypto/payload.js` | 已完成 | 探针：enc/plain、verify=ok、删后 missing |
| 数据库 schema（30 张表 + FTS5） | `lib/db/schema.sql` | 已完成（诚实子集） | `db health: tables 30, fts true, wal` |
| 打开/迁移/事务/提交序号 | `lib/db/db.js` | 已完成 | 探针：seq 1→2 单调、事务回滚生效 |
| 文本（中文 bigram 分词 / MATCH 表达式 / Dice 相似度 / 敏感片段识别） | `lib/util/text.js` | 已完成 | 探针：`豆豆` 可检索、空查询→null、剥否定后相似度 0.667→1.000 |
| 事件流（追加/校验/序列/完整性/容量） | `lib/self/eventlog.js` | 已完成 | 探针：拒正文/拒无 refs/截断尾行可检出 |
| 状态三轴与操作矩阵 | `lib/self/state.js` | 已完成 | 探针：deleted 不可恢复、quarantined 不可召回、superseded 可召回但不可作事实 |
| 撤销账本（多链/动作 v1/因果归约） | `lib/self/ledger.js` | 已完成 | 探针：多链并验、reauthorize 只解引用、顺序无关、删除恒优先、同链同序冲突可检出 |
| 投影器（事件→SQLite 幂等 + 水位补齐 + 重建） | `lib/self/projection.js` | 已完成 | 探针：catchUp 5→0（幂等）、rebuild 后 claims 一致、watermark=target |
| 唯一写入口（growth_commit 语义 + 证据规则） | `lib/self/capture.js` | 已完成 | 探针：拒 stance / 拒无 refs 的 revise / 拒无请求的 refusal |
| 成长判据（四阶段 / 进入退出分开 / 证据化） | `lib/self/growth.js` | 已完成 | 探针：第 0/8/16/26 天依次晋级，`current/completed` 双量正确、`forced` 仅作诊断 |
| 半衰期取值（τ = H/ln2；∞ 分支） | `lib/sem/half-life.js` | 已完成 | 语法通过 |
| 评分数学（C/A/I/P、BM25 归一化、缺失分量） | `lib/sem/scoring.js` | 已完成 | 经 store 探针间接验证（见下） |
| 召回策略（意图门/门槛/去重/名额/弱线索/主因） | `lib/sem/recall.js` | 已完成 | 探针：空池 `no_cue`、chitchat 门、名额 6 |
| L-Sem 契约（encode/recall/redact/health） | `lib/sem/store.js` | 已完成 | 探针：字段加密、fact_key 取代、删除清索引+写账本、**召回接入账本与 G1** |
| 生命周期方法（query/correct/forget/restore/consolidate/maintain） | `lib/sem/lifecycle.js` | 已完成 | 探针：correct 原子、restore ≤3、maintain 按 180 天转 dormant |
| G-Guard（输入过滤：改写/凭据） | `lib/safety/guard.js` | 已完成 | 探针：改写→strip、凭据→block、普通→pass |
| G1/G2 隐私闸（逐条、四态、审批绑定） | `lib/safety/privacy.js` | 已完成 | 探针：allow/redact/deny、篡改审批→deny、判定不可用→deny |
| G-Write 写入闸（来源/证据/敏感/幂等/冲突） | `lib/safety/write-gate.js` | 已完成 | 探针：7 个分支全部按预期拒绝或放行 |
| 特质（19 维/三开关/漂移预算/弧线） | `lib/persona/traits.js` | 已完成 | 探针：19 维、无基线不可注入、单次超 3 拒绝、弧线外拒绝 |
| 派生人格（立场聚合/规矩/疤/折叠） | `lib/persona/claims.js` | 已完成 | 探针：3 条相似判断聚成 1 条立场（提及 3、验证 4）、折叠带日期与「还有 N 条」 |
| 装配（七层/2050/CUT-P/前缀尾部分离/快照） | `lib/persona/assemble.js` | 已完成 | 探针：同输入逐字节相同、核心超预算报错、紧预算按 CUT-P5 丢段 |
| 劲儿（底噪/材料/未回应衰减/阈值） | `lib/presence/energy.js` | 已完成 | 探针：2h→0.24 未就绪、8h+材料→0.90 就绪、未回应 damp=0.7 |
| 日程（额度摊平/确定性采样/四条件门/未回应递减） | `lib/presence/schedule.js` | 已完成 | 探针：间隔 53min、同种子同计划、5 种拒绝理由全命中 |
| 主动性同意（只问一次/7 天重问/违规计数/紧急停止） | `lib/presence/consent.js` | 已完成 | 探针：**`consent_reask_violation = 0`**、agent 回合不提问 |
| 便条与预约（≤5 条/进度/宽限/来源事实） | `lib/presence/notes.js` | 已完成 | 探针：宽限内触发、超期过期、无来源事实拒建、打探内容拒建 |
| 账本序列化（稳定行序） | `lib/self/ledger-io.js` | 已完成 | 语法通过 |
| 新鲜度来源（L0/L1/L2 桩 + 降级判定） | `lib/freshness/sources.js` | 已完成 | 探针：无锚点→阻断、显式降级→`anchor_unverified`、锚点被篡改→阻断 |
| 备份（清单/三切点/密钥隔离/VACUUM 快照） | `lib/port/backup.js` | 已完成 | 探针：`.bin` 被排除、`.enc` 入包、`kek_included=false`、清单校验通过 |
| 恢复（0–7 步/账本并集/删除重放/隔离分类） | `lib/port/restore.js` | 已完成 | 探针：7 步全绿；有密钥→`pass`、无摘要密钥→`pass_with_quarantine` |
| 迁移（预检/复制/逐文件哈希/指针） | `lib/port/migrate.js` | 已完成 | 探针：预检 6 项、复制 6 文件、哈希全等、迁移后自检仍 pass |
| 自检（15 项：目录/事件/账本/库/密钥/指针/容量/档位/同意） | `lib/port/selfcheck.js` | 已完成 | 探针：健康→`pass` 15/15；截断尾行→`blocked`；缺密钥→`pass_with_warnings` |
| 诊断（三风格 + 结果/下一步 + 诊断包） | `lib/port/diagnostics.js` | 已完成 | 探针：健康→「一切正常/无需处理」；缺密钥→`notInstalled`；诊断包 1.8KB 无正文 |
| **装配层（14 方法 + 18 步回合）** | `lib/api.js` | 已完成 | 探针：remember/recall/turn.begin(13步)/turn.end/幂等/guard/persona/presence/self/health 全绿 |
| 身份携带（导出/导入/交接页） | `lib/persona/identity.js` | 已完成 | 探针：摘要篡改被拒、导入落 `persona.md`、二次导入另存不覆盖 |
| DSH 插件适配（8 工具 + 设置面板 + 前缀/尾部） | `lib/index.js` | 已完成（**宿主 API 未实测**，见 D-012） | 探针：伪 ctx 下注册 8 工具 + settings + set；`personaPrefix` 219 字符 |
| CLI（status/backup/restore/migrate/identity/report/handover） | `lib/cli.js` | 已完成 | 探针：remember→recall→backup→verify→restore 全链路 `restored/pass` |
| 验收脚手架（环境隔离 + 25 项注册 + 运行器） | `test/accept/harness.js` · `run.mjs` | 已完成 | `node test/accept/run.mjs --tier L1` 可跑 |
| 验收用例（25 项全覆盖） | `test/accept/cases/*.mjs` | **已通过** | 见下方「验收进度」 |
| 在场运行循环 | `lib/presence/runner.js` + `test/accept/presence.mjs` | 8/8 通过 | 四条件门/劲儿/unknown_delivery 不重发 |
| 人物卡与模式（L-Card） | `lib/cards/*` + `lib/index.js` | 22/22 通过 | 一卡一会话、卡→模式、热重载、用完即无（设计 §17） |
| 参数覆盖层 | `lib/params.js` | 13/13 通过 | 夹取+告警+版本入 trace（D-031 部分） |
| 向量召回（口径②） | `lib/sem/embedding.js` + `test/accept/embedding.mjs` | 7/7 通过 | 512 维/CLS/前缀/sha256 钉扎；未装则 β=0 |
| 提示词注入 + 设置页 | `test/accept/prompt-inject.mjs` | 8/8 通过 | 宿主真实 Context/SystemPrompt/renderPrompt |
| 附录 G 15 场景 | `test/accept/golden-scenarios.mjs` | 15/15 一致 | 逐字节 + recall@5 A/B（0.5→0.75） |
| L2 协调服务（嵌入式 + 远程接口） | `lib/freshness/l2/*` | 已完成 | 票据六项绑定/一次性、屏障、revision、settle 幂等（用例 12/13/14/16） |
| 宿主挂载验证 | `test/accept/host-mount.mjs` | 6/6 通过 | 用宿主真实 `defineTool` |
| golden 基线 | `test/accept/golden.mjs` | 一致 | 已验证能捕获 0.01 分位漂移 |

## 验收进度（§16.5，实跑证据）

**完整报告见 [`ACCEPTANCE.md`](ACCEPTANCE.md)**（含命令、原始输出、退出码）。

运行：`node test/accept/run.mjs --tier L1`（L0 / L2 另跑）

| 档位 | pass | fail | not_applicable | pending_impl | 退出码 |
|---|---|---|---|---|---|
| **L1** | **20** | 0 | 5 | 0 | 0 |
| **L0** | **16** | 0 | 9 | 0 | 0 |
| **L2** | **23** | 0 | 2 | 0 | 0 |

- 已通过（L1 全 20 项）：`1a` `1b` `2` `2b` `3` `4` `5` `6` `7` `8` `9a` `9b` `10a` `10b` `11` `15` `17` `19` `20` `21`
- 不适用：L1 档 `12` `13` `14` `16` `18`；L0 档 `12` `13` `14` `16` `17` 与 `1a` `2` `2b` `3`；L2 档仅 `17` `18`
- **附录 H（版本兼容/迁移五步/恢复演练/降级矩阵）：4/4 通过**（
ode test/accept/appendix-h.mjs）
- **附录 G（golden 评测集）：尚未实现**；16.5-4 的候选队列边界不适用（D-015）

验收期间修掉 11 个产品 bug（详见报告 §4），其中 4 个属高危：换目录恢复复活已删内容、备份目录名撞秒静默覆盖、崩死进程被判持锁、锚点只校验包内链头。

**第 10 轮行为探针结论**（临时脚本，已删除）：

```
lock: write | methods: 14 | keys ready: true      ← 首次运行自动建 KEK/摘要密钥（§5.10）
remember: ok | quarantined: salience=0.050        ← 显著性门 0.45
recall: 1 hit "- 刚刚：猫叫豆豆"
miss reasons: [{"id":"*","reason":"no_cue"}]
turn.begin steps: 13 | prefix核心: true | tail记忆: true   ← 前缀/尾部分离（§6.7）
turn.end: seq=1 {"state":"persisted","delivery":"delivered"}
idempotent: true                                   ← 同 key 同结果（§13.3）
guard: strip rewrite:ignore-previous,rewrite:role-reset
persona.get: traits 19 | doc 219/2800 | injectable 0（无基线不得注入，§6.2）
presence.status: gate=consent_none,hot_window,empty_desk（热窗 10 分钟生效）
self.report: trust {"trust":1,...} | 投影 ok
health: 自检通过（15 项）| writeMode write
```
| 语法自检脚本 | `scripts/syntax-check.mjs` | 已完成 | `npm run check` |
| 偏离登记 | `DEVIATIONS.md` | 已建立（D-001~D-006） | — |

**本轮（第 1 轮）行为探针结论**（临时脚本，已删除；正式用例在测试阶段补）：

```
home: env
layout ok: true payloads: true
keystore outside: {"ok":true}
lock1: true write epoch= 1
lock2: false readonly held | 另一个实例持有写权（心跳有效）
guard: {"ok":true,"reason":"ok"}
acq-after-release: true epoch= 2
sensitive-no-digest: false 敏感载荷需要摘要密钥（HMAC）；缺少时不得回退明文哈希（§5.10）
sensitive-with-digest: true enc v1:k_fdt246n
read verify: true ok
plain no-key verify: true ok "普通一句"
db health: {"ok":true,"schemaVersion":1,"wal":"wal","tables":30,"fts":true,"errors":[]}
seq: 1 2 current: 2
tx rollback ok
```

**第 2 轮行为探针结论**（临时脚本，已删除）：

```
append: true 1 true true
reject text-field: false | 事件行禁止包含正文字段 text（正文必须外置，§5.10）
reject revise-no-refs: false | revise 必须带 refs（指回原判断/原话，§5.4）
integrity: {"ok":true,"count":3,"lastSequence":3,...}
integrity after half-line: {"ok":false,...,"truncatedTail":"{\"event_id\":\"half"}
del: deleted | restore denied: false
recall archived: {"recall":false,...}    recall superseded: {"recall":true,"asFact":false,...}
recall quarantined: {"recall":false,...} withdraw->reauthorize: active
ledger append: true true true seqs: 1 2 1
verify: true chains: cA:2,cB:1
recall revoked? {"revoked":false,"reason":"ok"}      ← reauthorize 只解除了被引用的那条
export revoked? {"revoked":true,"reason":"已撤回用途 export"}
order-independent: true true                          ← §16.5-15
reauthorize w/o causal: [...] | revoked all? true      ← 不得凭空授权
delete wins: true                                     ← 删除恒优先
10b detect: true | 同链同序冲突：cA#1 出现两个不同 hash   ← §16.5-10b
```

**第 3 轮行为探针结论**（临时脚本，已删除）：

```
reject stance: false | 不允许写入的事件类型 stance（stance 等派生实体不得直接提交，§5.3）
reject revise-no-refs: false | revise 必须指回原判断（refs，§5.4）
reject refusal-no-request: false | refusal 必须关联一次真实请求（requestRef，§5.4）

catchUp1: {"applied":5,"skipped":0,"watermark":5,"target":5}
catchUp2(idempotent): {"applied":0,"skipped":0,"watermark":5,"target":5}   ← 幂等
verify: {"ok":true,"watermark":5,"target":5,"indexed":5,"lag":0}
rebuild: 5 applied → claims 与重建前一致（{"refusal":2,"revise":1,"utterance":2}）  ← 可重建

evidence: {"t":3,"a":2,"p":2,"i":2}
day  0: current=trust       completed=trust       next=null  forced=false
day  8: current=autonomy    completed=autonomy    next=null  forced=false
day 16: current=proactive   completed=proactive   next=null  forced=false
day 26: current=integration completed=integration next=null  forced=false
cached: {"current":"integration","completed":"integration","nextGate":null,...}
```

**第 4 轮行为探针结论**（临时脚本，已删除）：

```
looksSensitive 回归: 用户.城市=>false | 13800138000=>true | 杭州市西湖区文三路100号=>true
encode ok: true true | commitSeq: 1 2            ← 写入分配单调提交号（§5.2/§10.1）
supersede: ok
axes: [{"e":"superseded","v":"杭州"},{"e":"current","v":"上海"}]   ← fact_key 取代不删旧条
order: [{g:"猫叫豆豆",I:0.8,P:0.8215},{g:"豆豆不吃猫粮",I:0.6,P:0.7815}]  ← I 用存储重要性
miss: [{"id":"*","reason":"no_cue"}]              ← 空池也有主因（§4.5）
gist encrypted: true | decrypt ok: true            ← 敏感字段级加密（§12.6）
redact delete: {"ok":true,"status":"redacted"}     ← 五态返回
after delete hits: 1 | fts row: 0                  ← 索引同步清理
ledger: [{"chain_id":"c_local","count":1}] | deleted: 1   ← 删除写账本墓碑
```

**第 5 轮行为探针结论**（临时脚本，已删除）：

```
guard: strip | ["rewrite:ignore-previous","rewrite:role-reset"]   ← 只剥离指令性，不吞整轮
guard: block | ["secret:cookie"] | 这段像是密钥，我没往外发
g2 plain: allow,redact,deny,deny                        ← confirm 未批准即 deny
g2 confirm w/ approval: allow | w/ tampered: deny        ← 审批绑定 action_hash（§10.6）
g2 policy-unavailable: deny                              ← 判定不可用不得 fail-open（§4.2）
egress: 逐条决策，不合并宽松策略
redact+recheck: {"text":"我电话[电话]","decision":"allow"}  ← 脱敏后再检通过
write-gate: model writes judgement   POLICY_DENIED/model_cannot_write:stance
write-gate: external writes judgement POLICY_DENIED/external_cannot_write_judgement
write-gate: sensitive w/o approval   APPROVAL_REQUIRED
write-gate: fact conflict            MEMORY_CONFLICT/fact_key_conflict_use_correct
write-gate: gate unavailable         POLICY_DENIED/gate_unavailable
correct: old axis=superseded（原子）
archive+restore: ok | restore >3: 0（拒绝）
maintain1: {"checked":3,"dormant":1}                     ← 180 天转 dormant
after revoke recall: 只剩未被撤回的那条，rejects=[permission_denied]
ledger missing: {"blocked":"no-ledger","hits":0}         ← §16.5-11 召回整体阻断
```

### 未实现清单（按依赖顺序）

**存储与自我域**：`sys/paths` · `sys/lock` · `sys/instance` · `db/db` · `db/schema.sql` ·
`crypto/keys` · `crypto/payload` · `self/eventlog` · `self/projection` · `self/ledger` · `self/state` · `self/capture` · `self/growth` ·
`sem/store` · `sem/scoring` · `sem/retrieval` · `sem/recall` ·
`persona/traits` · `persona/claims` · `persona/assemble` ·
`presence/schedule` · `presence/energy` · `presence/consent` · `presence/notes` ·
`safety/guard` · `safety/privacy` · `safety/write-gate` ·
`port/backup` · `port/restore` · `port/migrate` · `port/selfcheck` · `port/diagnostics` ·
`freshness/*` · `params` · `api.js` · `index.js` · `cli.js`

**测试**：`test/unit/`（0 个）· `test/accept/`（0 个，目标 §16.5 的 25 项按档位适用）

---

## 怎么跑

```sh
cd source
node scripts/syntax-check.mjs   # 语法自检（实测可用，见下方证据）
npm.cmd run check               # 同上（Windows 下必须带 .cmd，见下）
npm.cmd test                    # 单元 + 验收判据（test/ 尚未建立）
```

**环境事实（实测 2026-11-17）**：本机 PowerShell 禁止运行脚本，`npm run check` 会报
`无法加载文件 ...npm.ps1，因为在此系统上禁止运行脚本`。
改用 `node scripts/syntax-check.mjs` 或 `npm.cmd ...` 即可。

**最近一次实测证据**：

```
$ node scripts/syntax-check.mjs
ok    lib\constants.js
ok    lib\errors.js
ok    lib\util\atomic.js
ok    lib\util\hash.js
ok    lib\util\ids.js
ok    lib\util\time.js
ok    scripts\syntax-check.mjs

合计 7 个文件，失败 0 个
exit=0
```

> 设计文档要求：任何「通过」必须附命令 + 原始输出 + 退出码。本仓库的验收报告将按此格式给出。

---

## 设计 → 模块对照（便于按章节找实现）

| 设计章节 | 主题 | 实现位置 |
|---|---|---|
| §3.2 / §3.3 | 两域两真源、数据所有权 | `self/eventlog`（L-Self）、`sem/store`（L-Sem）、`db/db` |
| §3.4 | 18 步请求顺序 | `api.js` + `index.js` |
| §4 | L-Sem：契约 / 评分 / 分档 / 落选原因 | `sem/*` |
| §5.1–§5.8 | L-Self：写入协议、事件类型、成长判据 | `self/*` |
| §5.9 | 状态三轴 + 全状态矩阵 | `self/state.js` |
| §5.10 | 载荷外置、密钥层级、删除协议、撤销账本 | `crypto/*` + `self/ledger` + `port/restore` |
| §6 | 人格装配、19 维、预算、注入点 | `persona/*` |
| §7 | 在场：日程/热窗/劲儿/同意/便条 | `presence/*` |
| §9 | 可见性、失败话术、自检 | `port/diagnostics` + `errors.js` |
| §10 | 备份、恢复 0–7 步、迁移、单实例 | `port/*` + `sys/*` |
| §11 | 身份携带（导出/导入/交接页） | `persona/export` + `port/*` |
| §12 | 四道闸、威胁模型、静态数据保护 | `safety/*` |
| §13 | 14 方法、幂等、trace、参数、版本 | `api.js` + `params.js` + `port/diagnostics` |
| §14 | 指标、发布门、证据规范 | `test/accept/` |
| 附录 A–H | 方法与错误码、人格层、数据模型、闸决策表、评测集、迁移 | 各对应模块 |

---

## 与设计的三处已知张力（详见 `docs/DSH-MIND-v1.0.md`）

1. **D-001**：三种界面风格覆盖不了业务类错误码 → 已补第四类 `businessRefused`（D-080）。
2. **D-002**：Node 无 `flock` → 用「`O_EXCL` 锁文件 + 心跳 + inode 复核」实现进程级互斥，网络盘直接拒绝多实例。
3. **D-003**：L2 协调服务不实现，仅留接口与故障桩；默认 L1（外部只追加锚点）。

---

## 交付方式

按用户 2026-11-17 授权：**先一次性实现全部功能，最后统一跑验收**。
验收阶段将按 §16.5 的 25 项用例（按部署档位判 `适用 / not_applicable`）与附录 H 演练逐项执行，
并在 `ACCEPTANCE.md` 中给出「命令 + 原始输出 + 退出码」。
