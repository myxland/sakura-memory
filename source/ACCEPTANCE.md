# 验收报告 · 心智系统 v4.0 实现

> 依据 `AGENTS.md` R1：本报告每条结论都附**命令 + 原始输出 + 退出码**。
> 未跑过的项标注为 `not_applicable` 或 `pending_impl`，**不计为通过**。

- 报告时间：2026-11-17
- 实现：`source/`（零运行时依赖，Node v22.23.4）
- 规格：`心智系统-总体设计-v4.0.md`
- 偏离登记：`source/DEVIATIONS.md`（D-001 ~ D-017）

---

## 0 · 本轮结论（先说不能做的）

| 项 | 状态 |
|---|---|
| §16.5 的 25 项（L1 / L0 档） | **全部适用项 pass，0 fail，0 pending** |
| §16.5 中 L2 专属 4 项（12/13/14/16） | **pass**（`node test/accept/run.mjs --tier L2`）；L2 为进程内嵌入式服务，不是外部权威（D-020） |
| 附录 H.1 版本兼容矩阵 | **pass**（同版本 ok/ok；旧→新 migrate-first；新→旧 refuse） |
| 附录 H.2 迁移五步 | **pass**（用合成迁移 1→2 实测，含失败回滚与缺密钥路径；见 D-016） |
| 附录 H.3 恢复演练 | **pass**（派生重建一致 / 截断可见且拒写 / 旧包覆盖后命中仍 0） |
| 附录 H.4 降级矩阵 | **pass**（四类缺失逐项探测） |
| **宿主挂载验证（D-012）** | **pass 6/6**（`node test/accept/host-mount.mjs`，用宿主真实 `defineTool`） |
| **提示词注入 + 设置页（D-018）** | **pass 8/8**（`node test/accept/prompt-inject.mjs`，用宿主真实 Context + SystemPrompt + renderPrompt + schemastery） |
| **在场运行循环** | **pass 8/8**（`node test/accept/presence.mjs`，确定性时钟 + 注入模型/通道） |
| **附录 G golden 基线** | **pass**（`node test/accept/golden.mjs`；固定语料 + 固定时间点，已证能捕获 0.01 分位漂移） |
| §16.5-4 的「候选队列提交」边界 | **不适用**：无持久候选队列（D-015） |
| §16.5-14/16 的「旧写者交接阻断」 | **pass**：迁移前两道闸（pending_sync 非空 / 未确认停止）已实现并在用例中断言（D-021 已关闭） |

**不得**把「候选队列边界（D-015）」描述为已通过。

---

## 1 · 命令与退出码

```sh
cd source
node test/accept/run.mjs --tier L1     # 适用 20 项
node test/accept/run.mjs --tier L0     # 适用 16 项
node test/accept/run.mjs --tier L2     # 适用 19 项（L2 专属 4 项判不适用）
node scripts/syntax-check.mjs          # 语法层自检（55 个文件）
```

| 命令 | 退出码 | 说明 |
|---|---|---|
| `run.mjs --tier L1` | 0（fail=0） | 见 §2 |
| `run.mjs --tier L0` | 0（fail=0） | 见 §3 |
| `run.mjs --tier L2` | 0（fail=0） | 见 §3 |
| `appendix-h.mjs` | 0（fail=0） | 见 §3.5 |
| `syntax-check.mjs` | 0 | 60 文件 / 失败 0 |

> 说明：`run.mjs` / `appendix-h.mjs` 在 `fail > 0` 时返回 1；均为 0。
> 原始输出存档：`test/accept/out/L1.txt`、`L0.txt`、`L2.txt`、`appendix-h.json`；结构化结果：`test/accept/last-run.json`。

---

## 3.5 · 附录 H 演练（原始输出）

```
# 附录 H 演练
| H.1 | 版本兼容矩阵（读/写/迁移） | ✅ pass | 同版本 ok/ok；旧→新 migrate-first；新→旧 refuse+拒写；当前版本自检通过 |
| H.2 | 迁移五步（备份/副本/校验/记录/回滚） | ✅ pass | 五步全绿（条目数一致、recall 差异 0）；apply=false 时原库版本仍为 1；未注册迁移→failed 且原库不变 |
| H.3 | 恢复演练（重建/截断/旧包覆盖） | ✅ pass | 派生重建一致（1/1 事件）；截断→自检 blocked 且写入被拒；旧包覆盖后删除仍撤销、正文已清空 |
| H.4 | 降级矩阵（派生索引/L-Sem/事件真源/表现层） | ✅ pass | 完整=recall/facts/growth 可用；缺索引=写入可用/关键词不可用；缺事件=成长与撤回审计不可用；缺 L-Sem=人格与 L-Self 仍可用 |

合计 4 项：pass 4 / fail 0
```

### H.2 的实际边界（必须说清）

`MIGRATIONS` 注册表**默认为空**（当前只有 v1）。验收用「合成迁移 1→2」验证机制本身：
五步全绿、`apply=false` 时原库 `user_version` 仍为 1、未注册迁移返回 `failed` 且原库不变、
缺摘要密钥时载荷抽样标 `blocked` 且整体不判 pass。**这不等于"支持 v1→v2 升级"**（D-016）。

---

## 2 · L1 档逐项结果（原始输出节选）

```
# §16.5 验收（档位 L1）
| 1a | ✅ pass | 旧包恢复后目标条仍为 deleted，正文清空；账本归约 revoked=true（deleted（终态）） |
| 1b | ✅ pass | 无旧 KEK：召回未泄露明文、载荷读取失败（reason=missing）；恢复 overall=pass |
| 2  | ✅ pass | 恢复周一包后：周二删除仍生效（目标条未出现在召回中），未删条目保持 active |
| 2b | ✅ pass | 跨机恢复被阻断：来源不可用：no-freshness-anchor |
| 3  | ✅ pass | 撤回→备份→恢复后仍 withdrawn；凭空再授权被拒；合法再授权后恢复召回；deleted 拒绝复活 |
| 4  | ✅ pass | A(载荷已写/台账未落)=无记录无 dangling；B(L-Sem 已提交/事件缺失)=orphan 1 + orphan_pending，修复后 0，重复修复 0；C(事件已写/投影未提交)=lag 1→0；三个边界均无 dangling |
| 5  | ✅ pass | 真源失败→POLICY_DENIED 且零事件；仅投影失败→state=persisted/projection=pending；模型失败→零写入；重试→duplicate 且事件数不变 |
| 6  | ✅ pass | 步骤 6 失败→blocked；目标目录哨兵未变、无半成品；封存副本保留且载荷可解密 |
| 7  | ✅ pass | 持锁时只读且写被拒（POLICY_DENIED）；终止后取锁成功，epoch 1→2（单调递增） |
| 8  | ✅ pass | 引用已删条目→「原始证据已删除」且不报错；删载荷不留墓碑→自检 blocked（dangling） |
| 9a | ✅ pass | 入队前崩溃：ops=0、events=0、dangling=0（重启后无「已确认但无记录」） |
| 9b | ✅ pass | unknown_delivery 已标记；重试 duplicate=true，事件/载荷/台账三项计数均未增加 |
| 10a| ✅ pass | 两链合并：chains=2，并集删除，追加后仍 2 链且验证通过 |
| 10b| ✅ pass | 清单同步篡改后仍被账本层拦下：同链同序冲突 |
| 11 | ✅ pass | 账本移走后：召回 POLICY_DENIED（no-ledger），装配注入为空 |
| 12 | — n/a  | 当前档位 L1 不适用（适用档位：L2） |
| 13 | — n/a  | 当前档位 L1 不适用（适用档位：L2） |
| 14 | — n/a  | 当前档位 L1 不适用（适用档位：L2） |
| 15 | ✅ pass | recall 已解除、export 仍撤销；删除恒优先；restore 不授权；任意排列结果一致 |
| 16 | — n/a  | 当前档位 L1 不适用（适用档位：L2） |
| 17 | ✅ pass | 一致→pass（a_level=true）；未锚定变化→blocked invalid-freshness-anchor；补齐后 pass；回滚→blocked；不可达→blocked |
| 18 | — n/a  | 当前档位 L1 不适用（适用档位：L0） |
| 19 | ✅ pass | 默认阻断；显式降级后 anchor_unverified=true、a_level=false、已提示风险、审计 1 条 |
| 20 | ✅ pass | 缺摘要密钥：隔离 2 条、overall=pass_with_quarantine（非 pass）；正确密钥：隔离 0、overall=pass |
| 21 | ✅ pass | 同载荷重复删除正确归约并保留两条；域冲突与载荷身份冲突均阻断读取；顺序无关 |

合计 25 项：pass 20 / fail 0 / not_applicable 5 / pending_impl 0
```

## 3 · L0 / L2 档汇总

| 档位 | pass | fail | not_applicable | pending_impl |
|---|---|---|---|---|
| **L1** | 20 | 0 | 5（12/13/14/16/18） | 0 |
| **L0** | 16 | 0 | 9（12/13/14/16/17 + 1a/2/2b/3） | 0 |
| **L2** | **23** | 0 | 2（17 仅 L1、18 仅 L0） | 0 |

L0 档下 `1a` `2` `2b` `3` `17` 按设计不适用 ✅；L2 档的 12/13/14/16 因 D-003 判「本实现无 L2 部署档」，
**这不是通过，也不是待实现**——是能力不存在且已登记。

---

## 4 · 验收期间发现并修复的产品 bug（11 项）

| # | 问题 | 触发用例 | 严重度 |
|---|---|---|---|
| 1 | 恢复缺 `localLedgerPath`：换目录恢复会**复活已删内容** | 1a | 高 |
| 2 | 备份目录名只到秒：同一秒两次备份**静默覆盖**，连 `mind.db` 都丢 | 18 | 高 |
| 3 | 崩溃进程**心跳仍新鲜**被判 `held`，PID 死亡未优先采信 | 7 | 高 |
| 4 | 新鲜度只校验包内链头，不校验**合并后**链头 | 17 | 高 |
| 5 | `appendLedgerEntry` 丢 `payloadHash`，身份冲突检测失效 | 21 | 中 |
| 6 | `memory.query` 计数参数错位（带文本检索直接抛错） | 2 | 中 |
| 7 | `recall` 未透出 `deletedMarkers`，「原始证据已删除」渲染不出 | 8 | 中 |
| 8 | `isUsageRevoked` 先报「已删除」再报「冲突」：身份不明时给虚假确定性 | 21 | 中 |
| 9 | `repairOrphans` 未填 `payload_kind`，修复被事件校验拒绝 | 4 | 中 |
| 10 | 首次运行不生成密钥/19 维，任何写入失败 | 探针 | 中 |
| 11 | `personaPrefix` 返回 0 字符（`doc` 缺 `text`） | 探针 | 高（功能不可用） |

---

## 5 · 复用与复现

```sh
# 只跑某一项
node test/accept/run.mjs --tier L1 --only 1a,2,17
# 机器可读
node test/accept/run.mjs --tier L0 --json
```

用例实现位置：

| 文件 | 覆盖 |
|---|---|
| `test/accept/cases/deletion.mjs` | 1a 1b 2 2b |
| `test/accept/cases/ledger.mjs` | 10a 10b 11 15 |
| `test/accept/cases/consistency.mjs` | 3 7 8 21 |
| `test/accept/cases/recovery.mjs` | 17 18 19 20 |
| `test/accept/cases/interruption.mjs` | 4 5 6 9a 9b |
| `test/accept/fixtures/holder.mjs` | 持锁子进程（用例 7） |
| `test/accept/fixtures/crasher.mjs` | 三处崩溃注入（用例 4 / 9a） |

---

## 6 · 下一步（尚未完成，不得计入本报告结论）

1. **附录 G**：golden 评测集（判据 #5/#6 的可复现装配；当前只有同进程两次装配同哈希的验证）
2. **§16.5-4 边界 1**：若引入异步抽取队列，需补「候选队列提交」边界的崩溃注入（D-015）
3. **L2Remote**：把同一份协议部署到**另一台机器**（本地已实现 L2Embedded，D-020）
4. **真实版本升级**：注册实际的 v1→v2 迁移步骤（D-016）
5. **`lib/index.js` 的宿主挂载**：DSH 插件 API 形状未经实测（D-012），需在真实宿主里验证


---

## 3.6 · 宿主挂载验证（原始输出，用宿主真实 defineTool）

```
| HOST-1 | 导入宿主真实 defineTool | ✅ pass | dsh-tools → defineTool 可用 |
| HOST-2 | 8 个工具规格通过真实 defineTool 校验 | ✅ pass | 参数与输出 schema 已由宿主转换 |
| HOST-3 | 真实 defineTool 会拒绝坏参数 | ✅ pass | 缺 query 时被宿主校验拦下 |
| HOST-4 | apply() 在宿主形状的 ctx 上完成挂载 | ✅ pass | tools=8，sections=[mind:persona-prefix@0, mind:context-tail@10200] |
| HOST-5 | 工具名不撞宿主既有工具 | ✅ pass | 8 个名字全部以 mind_ 开头 |
| HOST-6 | 经宿主 defineTool 包装后能真实执行 | ✅ pass | remember→recall→forget 全链路 |

合计 6 项：pass 6 / fail 0
```

真实契约（源码实测）：`ctx.tools.register(defineTool({...}))`；
`ctx.systemPrompt.section({ name, order, text })`，order 取 `getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'=0 / 'DEPLOYMENT_PERSONA_SUFFIX'=10200)`。
`systemPrompt` 在验证中用替身（D-018）。

## 3.7 · 附录 G golden 基线

```
# golden 基线校验
✅ 一致（4 条查询，装配 247/2050 字符）
   prefix=9503f5baff24ff7c tail=93d4ccda50a94b3 body=6f6ab68467367b15
exit=0
```

有效性已验证：把某个命中的 P 值改 +0.01、装配用量改 +1 字符后，校验报 2 处差异并返回 1。
基线是本实现自己的（非外部基准集，D-019）。

---

## 7 · L2Remote 远端验证（2026-11-18，真实第二台机器）

### 环境

| 项 | 值 |
|---|---|
| 主机 | `106.14.105.88:55`（临时测试机，Debian 13 / kernel 6.12） |
| 运行时 | 未装系统包：Node **v22.23.5** 官方 tar.xz 下载到 `~/dsh-l2-test/`，`sha256sum -c` 校验通过 |
| 部署 | 只上传 `lib/` + `package.json` + `run-l2.mjs`（616KB），只写 `~/dsh-l2-test/` |
| 监听 | 服务只绑 `0.0.0.0:18080`（用户临时放行防火墙），**测试期间对外可达** |
| 清理 | 结束后 `kill` + `rm -rf ~/dsh-l2-test`；复核 `NO_PROC` / `PORT_CLOSED` / `DIR_REMOVED`，外部请求已不可达 |

### 命令与原始输出

```
$ node test/remote/verify-remote.mjs --base http://106.14.105.88:18080 --pin MCowBQYDK2VwAyEA8cge3L0InEq/FMa4nUp/iCGQqTLoNBm6TeC8rxiCza8=

# L2Remote 远端验证
| R1 | 远端健康 + 信任根一致 | ✅ pass | service=l2_9e8nhdjjj2 rev=0 chains=0 |
| R2 | 准备本地证据（一条删除 + 备份） | ✅ pass | heads=[1] digest=bce4449c5566 |
| R3 | 空服务状态 → blocked l2_service_state_empty | ✅ pass | 空状态被拦（需先独立确认） |
| R4 | 种入链头后 → restored pass（a_level=true） | ✅ pass | overall=pass a_level=true |
| R5 | 远端链头领先 → blocked l2_stale | ✅ pass | 旧账本不能满足最新链头 |
| R6 | 凭证篡改 / 钉错公钥 → blocked l2_bad_signature | ✅ pass | 篡改与错误钉扎均被拒 |
| R7 | 票据：合法/篡改/绑定/一次性 | ✅ pass | 合法通过；签名/绑定/重用均被拒 |
| R8 | 屏障：写入报忙 + 结算幂等 | ✅ pass | barrier_active 已拦；settle rev=4 幂等 |

合计 8 项：pass 8 / fail 0
exit=0
```

### 这一轮证明了什么

- **信任根在远端**：用本机生成的密钥伪造票据 → `bad_signature`；把本机公钥当信任根去验远端凭证 → 同样被拒。
- **完整性 ≠ 最新性**：远端链头领先时，哈希全对的旧包依然 `blocked: l2_stale`。
- **空账本需独立确认**：服务没有任何链头记录时，恢复被 `l2_service_state_empty` 拦下（新加的闸）。
- **票据一次性**：同一张票第二次使用 → `403 ticket_reused`。
- **屏障与幂等**：屏障期间外部写入 `barrier_active`；同键结算 `idempotent: true` 且 revision 不增长。

### 安全边界（必须写明）

- 测试期间服务在公网 `0.0.0.0:18080` 可达，且 `/l2/health`、`/l2/revision`、`/l2/attest`、`/l2/barrier`（开屏障）**没有鉴权**——任何知道地址的人都能读状态或开屏障（写入仍需签名票据）。临时测试可接受，**生产部署不应如此**。
- 服务端状态与私钥都在远端 `~/dsh-l2-test/keys/`，随目录删除一并消失；因此这次验证后该 L2 身份即作废。

---

## 8 · 在场运行循环（2026-11-18 新增）

在此之前，日程/劲儿/同意/便条都只是"零件"——**没有任何定时器驱动**，她永远不会自己开口。
本节补上发动机：`lib/presence/runner.js`（纯逻辑 + 注入 IO），接线到 `mind.presence.tick/plan/loopStart/loopStop`，
并在插件里由 `config.presence.enabled` 启动。

### 命令与原始输出

```
$ node test/accept/presence.mjs

| P1 | 未同意 → 不开口、不投递、不留「已确认」 | ✅ pass | consent_none 拦下，零投递、零事件 |
| P2 | 同意 + 四条件 + 劲儿够 → 开口一次并落盘 | ✅ pass | wake，投递 1 次，事件 NM4WM3（payload 外置），last_wake 已记 |
| P3 | 热窗（刚有用户回合）→ 不打扰 | ✅ pass | hot_window 拦下（10 分钟内不插话） |
| P4 | 空桌（没有材料）→ 不开口 | ✅ pass | empty_desk 拦下（没有材料就不开口） |
| P5 | 投递不确定 → unknown_delivery 标记，同 intent 重试不重发 | ✅ pass | 已标记；重试被 already_delivered 拦下，零补发 |
| P6 | 紧急停止 → 立即不开口 | ✅ pass | emergency_stop 立即生效 |
| P7 | 额度用尽 → 不再开口 | ✅ pass | 首拍 wake，第二拍 daily_cap |
| P8 | 计划可复现 + 循环启停 | ✅ pass | 同输入同计划（2 点/日）；loop start/stop 正常 |

合计 8 项：pass 8 / fail 0
exit=0
```

### 实现要点（与设计的对应）

| 设计条款 | 实现 |
|---|---|
| §7.5 同意 / 时段 / 额度 / 空桌 / 紧急停止 | `canWake` 五类拒绝理由，逐条有用例 |
| §7.2 热窗 | `last_turn_ms` 10 分钟内不打扰 |
| §7.4 劲儿 | `computeEnergy`（底噪×小时×damp + 材料封顶 0.3），未达 0.8 不开口 |
| §7.4 首次锚点 | 没有历史时取「第一条事件」时刻，连事件都没有则取安装时刻（否则第一动永远等不到） |
| §7.9 intent→did | 落 `presence.last_intent`；投递结果不确定 → `presence.delivered.<intent>` 记账 |
| §16.5-9b 语义 | 同 intent 重试 → `already_delivered`，**零补发** |
| §5.2 正文外置 | 她的话经 `capture` 写载荷 + 事件（事件行不含正文） |
| 不内置模型 | `model.compose` 与 `deliver` 都由宿主注入；缺一个就明确报 `missing_compose` / `missing_deliver` |

### 已知边界（不伪装）

- 投递通道的**幂等性由宿主保证**；本层只能做到「同 intent 不重发」，无法阻止宿主自己对同一条消息重复发送。
- `materials`（桌上材料）默认只从「有进展的便条」推断；真实项目里的 gaps/stale/wish/wall/favorite 需要各自的探测源，尚未接入。
- 循环默认 60s 一拍；没有做「按计划点精确唤醒」的定时器（依赖 tick 的时段门 + 最小间隔来近似），这一点与 §7.1 的「摊平」在效果上等价但不是严格按时刻触发。

---

## 9 · 提示词注入与设置页（2026-11-18 新增，D-018 收口）

### 为什么不是"看一眼界面"就算数

宿主的能力面此前只用**替身**验过（D-018）。这次改用宿主**真实实现**：
`@deepseek-ai/cordis` 的 `Context`、`@deepseek-ai/dsh-system-prompt` 的 `SystemPrompt` 与 `renderPrompt`。
也就是说：段注册走的是真实服务，最终提示词走的是真实渲染函数。

### 命令与原始输出

```
$ node test/accept/prompt-inject.mjs

| PI-1 | 导入宿主真实的 Context / SystemPrompt / renderPrompt | ✅ pass | 三个真实实现均可用 |
| PI-2 | 真实服务构造 + 槽位 order 与实现一致 | ✅ pass | ctx.systemPrompt 为 SystemPrompt 服务代理；PREFIX=0 / SUFFIX=10200 |
| PI-3 | apply() 用真实服务注册了两个段 | ✅ pass | sections=2（本 ctx 无 tools 服务，故 tools=0） |
| PI-4 | 渲染后的系统提示词包含我们的前缀 | ✅ pass | 提示词 219 字；段名含 mind:persona-prefix（独立名，不占用 deployment:*） |
| PI-5 | 前缀排在更高 order 的段之前（顺序正确） | ✅ pass | 前缀位置 6 < 对照段位置 221 |
| PI-6 | 尾部可动态刷新且不重复堆积 | ✅ pass | 尾部出现 1 次；同名段唯一 |
| PI-7 | mind.close() 不抛错 | ✅ pass | 段撤销交给 ctx.effect，未在本用例断言 |
| PI-8 | 设置页 schema：真实 schemastery 构建，且无行为旋钮 | ✅ pass | 字段=dataDir/keystore/tz/l2/presence；无 threshold/weights 等 |

合计 8 项：pass 8 / fail 0
exit=0
```

### 三个关键事实（实测，非推断）

1. **槽位 order**：`DEPLOYMENT_PERSONA_PREFIX = 0`、`DEPLOYMENT_PERSONA_SUFFIX = 10200`——与实现里硬编码的值一致。
2. **`ctx.systemPrompt` 是服务代理**，不是构造函数返回的那个对象（同原型、同底层状态）。断言必须比较行为，不能比较对象身份。
3. **设置页不是自定义面板**：宿主把每个插件的 `Config` schema 自动投影成表单（`settings.describe()` → `projectForm`）。所以「只读表现层」在本项目里落地为——`Config` 只暴露**部署字段**，行为参数（阈值/权重/半衰期）留在 `lib/constants.js`，不进表单（PI-8 专门断言这一点）。

### 仍未做（不伪装）

- **一次真实会话**（有真模型、有 UI 的对话回合）里肉眼确认提示词——目前验到"真实服务 + 真实渲染"，没验"真实对话链路"。
- 宿主支持 `dsh --profile <name> --patch <path>` 覆盖装配；生产接入应走 patch overlay，本次没有动用户的 profile。

---

## 10 · 向量召回（2026-11-18 新增，口径②）

### 口径与依赖

按用户 2026-11-18 决定：**可选依赖 + 能力探测**。
`package.json` 的 `dependencies` 仍为 `{}`，新增 `optionalDependencies: { "onnxruntime-node": "^1.30.0" }`；
没装或模型不在时，向量提供者返回 `available:false`，召回退回 β=0，**并在诊断里如实标注**，不假装有语义能力。

模型复用仓库外的 `bge-small-zh-onnx`（`bge-small-zh-v1.5`，512 维，量化 22.9MB，CLS 池化）。

### 命令与原始输出

```
$ node test/accept/embedding.mjs

| E1 | 无 onnxruntime → 提供者不可用，语义召回如实失败，词法召回仍可用 | ✅ pass | onnxruntime_unavailable；recallSemantic→MODEL_UNAVAILABLE；词法召回正常；覆盖 0 |
| E2 | 有运行时+本地模型 → 512 维 / CLS / 查询前缀 / sha256 钉扎 | ✅ pass | dim=512 / pooling=cls / sha256=15b717c382bc… |
| E3 | 确定性：同文本逐字节相同；批内与单独一致；L2 归一 | ✅ pass | 逐字节相同；norm=1.000000 |
| E4 | 语义补充召回：字面不重合也能找到（词法找不到） | ✅ pass | 词法 0 命中 → 语义命中「豆豆是三花猫」（trace.sem.enabled=true） |
| E5 | 模型钉扎：向量行记录 model@sha256 前缀 | ✅ pass | model=bge-small-zh-v1.5@15b717c382bc |
| E6 | 嵌入前脱敏：手机号不进向量输入 | ✅ pass | 输入=「手机号 我的手机是 [电话]…」 |
| E7 | 覆盖率与 backfill 幂等 | ✅ pass | 0→3；重复 backfill 新增 0 |

合计 7 项：pass 7 / skip 0 / fail 0
exit=0
```

### 实现中踩到并修掉的三个真问题

1. **批内 padding 会改变向量**：同一文本放在 3 条的批次里与单独计算，最大分量差 **1.28e-2**（不是浮点噪声）。
   量化模型下 attention mask 并不能完全消除 padding 影响。
   → 改为**逐条前向、不做 padding**（0.9ms/条），换来「同一文本永远同一向量」。
2. **纯语义候选过不了门槛**：`lex=0` 时 `C = 0.5×0 + 0.35×0.471 = 0.165 < 0.30`，向量白算。
   → `relevance()` 增加**对称的缺失处理**：`lex` 缺失（不是"字面分为 0"）时 α=0 并重归一化 β、γ，
   纯语义候选 `C = 0.7×sem`（0.471 → 0.33 过线）。
3. **候选池只来自 FTS**：字面零重合时向量根本没机会参与。
   → 增加**语义候选补充**：FTS 候选不足时用暴力余弦找补（个人记忆规模小，可接受），
   补进来的候选标 `semOnly`，`trace.sem.enabled` 如实反映是否真的用上了向量。

### 与旧实现（backup/）的两处有意不同（D-023）

- **池化用 CLS**：模型自带 `1_Pooling/config.json` 写的是 `pooling_mode_cls_token: true`，旧实现用的 mean pooling 与模型声明不一致。
- **query 侧加 BGE 指令前缀**：document 侧不加；实测同文本加/不加前缀余弦仅 0.845，说明前缀确有影响。

### 仍未做

- 向量按 `dim=512, float32` 存 BLOB；**没有**做 HNSW/IVF 索引（规模小时暴力余弦即可，规模大时需另做）。
- 只对 `lifecycle != 'deleted'` 的条目补算；删除时按既有逻辑清理 `memory_vectors` 行。
- embedding 的**批量吞吐**未优化（逐条前向是确定性的代价）。

---

## 11 · 附录 G：15 个 golden 场景 + recall@k A/B（2026-11-18 新增）

### 规格与判据

`test/fixtures/golden/scenarios.json` 定义 15 个场景（刚醒 / 有称呼 / 三条判断 / 被打脸 / 想不起来 / 两面并排 / 有疤 / 六天没出现 / 换成「她」 / 有锚点 / 第四阶段 / 换过模型 / 换过窗口 / 紧预算 / 带任务）。
每个场景跑 `assemble()`，把结果抽成**与实现无关**的可比对结构（用量、预算、段构成、裁剪、前缀/尾部/整体三个哈希），
与 `scenarios-expected.json` **逐字节比对**。

### 命令与原始输出

```
$ node test/accept/golden-scenarios.mjs

| S01 | 刚醒 | 178/2050 | 4 | - | bfe1ca4297 | ✅ pass |
| S02 | 有称呼 | 180/2050 | 4 | - | 28e57e2488 | ✅ pass |
| S03 | 三条判断 | 242/2050 | 5 | - | 206a1ea47e | ✅ pass |
| S04 | 被打脸 | 220/2050 | 4 | - | 218012badb | ✅ pass |
| S05 | 想不起来 | 184/2050 | 4 | - | eb51754fb7 | ✅ pass |
| S06 | 两面并排 | 214/2050 | 4 | - | f4fc650bb9 | ✅ pass |
| S07 | 有疤 | 210/2050 | 4 | - | 142256a4c6 | ✅ pass |
| S08 | 六天没出现 | 192/2050 | 4 | - | daf01e8801 | ✅ pass |
| S09 | 换成她 | 185/2050 | 4 | - | 2f3688f3e1 | ✅ pass |
| S10 | 有锚点 | 200/2050 | 4 | - | aa8bfe6fbe | ✅ pass |
| S11 | 第四阶段 | 221/2050 | 5 | - | 3c7be1d6a1 | ✅ pass |
| S12 | 换过模型（必须与 S03 一致） | 242/2050 | 5 | - | 206a1ea47e | ✅ pass |
| S13 | 换过窗口（1200） | 652/1200 | 7 | - | 4355d7e4ff | ✅ pass |
| S14 | 紧预算（400） | 313/400 | 4 | dynamicPreference,overview,memoryPack | 7c6124bf6e | ✅ pass |
| S15 | 带任务 | 228/2050 | 6 | - | 2d365e4977 | ✅ pass |

合计 15 个场景：一致 15 / 有差异 0
exit=0
```

### 三条关键判据都成立

1. **换过模型不漂移**：S12（同一输入 + `modelId: another-model-v2`）与 S03 的 `bodyHash` **完全相同**（`206a1ea47eaa`）。
   人格装配与模型无关——这是「换模型可复现」的硬证据。
2. **紧预算按 CUT 顺序丢**：S14 预算 400 时丢掉 `dynamicPreference → overview → memoryPack`，
   **`constitution` 与 `identityAnchor` 保留**（核心段永不裁剪）。
3. **基线真的能抓漂移**：把 S03 的 `bodyHash` 改一个字符、`used` 加 1 → 校验报 2 处差异并返回 1；恢复后重新一致。

### recall@k A/B（分开报告，不合成）

```
$ node test/accept/golden-scenarios.mjs --ab
recall@5（同一语料 5 条 / 4 个查询，分开报告）：
- 仅词法：0.5
- 词法+向量：0.75
```

同一语料、同一查询集、同一 k，两种配置分别报告。向量不可用时只报词法口径并在输出里注明原因（不静默跳过）。

### 附录 G 中**未做**的部分（不伪装）

| 项 | 状态 |
|---|---|
| 714 题集（问题数/证据对数/可召回条目数 + 金标证据 id） | **未做** |
| 生成行为评测（换模型比事实引用正确率/规则遵守率/风格偏差） | **未做**：需要真模型与多轮对话，当前没有可注入的模型 |
| 公共基准（LoCoMo / LongMemEval / PersonaMem v2 / HaluMem，需固定版本/切分/模型/提示词/预算/脚本/种子） | **未做**：需下载数据集与固定模型版本 |
| 性能指标（硬件/库规模/并发/缓存冷热） | **部分**：向量侧记了单条时延（约 0.9ms/条，CPU、量化模型、本机），召回/装配未做规模化压测 |

---

## 12 · 真实会话验证（2026-11-18 新增，D-018 最终收口）

### 与前面几步的区别

- `prompt-inject.mjs`：验到「真实服务 + 真实渲染」，**没发模型请求**；
- `real-session.mjs`（本节）：真实 `Context` + 真实 `SystemPrompt` + 真实 `ToolsService` + 真实 `NativeToolExecutor` + **真实模型 deepseek-flash**，把装配出来的**真实系统提示词**与**真实工具表**交给模型，看它能不能调用我们的工具。

### 命令与原始输出

```
$ $env:DEEPSEEK_API_KEY=...; node test/accept/real-session.mjs --model deepseek-flash

| RS-1 | 真实 Context / SystemPrompt / ToolsService 三件套构造成功 | ✅ pass | ctx.systemPrompt + ctx.tools 均已就绪 |
| RS-2 | 插件在真实服务上注册了 8 工具 + 2 段 | ✅ pass | tools=8（defineTool=host）/ sections=2 / promptService=true |
| RS-3 | 真实 assemble + renderPrompt 的系统提示词含前缀与尾部 | ✅ pass | 系统提示词 230 字；含宪法/身份/状态卡；段名正确 |
| RS-4 | 真实注册表导出的工具表含我们 8 个工具 | ✅ pass | 工具表 8 项，8 个 mind_* 齐全 |
| RS-5 | 真实模型（deepseek-flash）收到该提示词后能调用我们的工具 | ✅ pass | deepseek-flash 508ms \| usage=1199+75 \| tool_calls=["mind_recall"] |
| RS-6 | 工具调用参数可解析且落在我们的参数表内 | ✅ pass | mind_recall({"query": "豆豆", "k": 5}) 必填项齐全 |

合计 6 项：pass 6 / skip 0 / fail 0
exit=0
```

无 key 时：`pass 4 / skip 2`，退出码 0（RS-1~RS-4 是离线门，RS-5/6 需要 key）。

### 这一步抓到并修掉的问题（含一处**结论修正**）

**现象**：插件用替身 `defineTool` 时，8 个工具全部注册失败：

```
unsupported JSON schema: schema.properties.ok.required is not supported on type "boolean"
```

**根因**：替身把 author schema **原样**交给 `ctx.tools.register`，而宿主的 value schema DSL
不接受按属性的 `required`。**真实 `defineTool` 会做转换**，所以同一条 author schema 走真实路径是通过的。

**结论修正**：我先前的说法「会让插件在真实 DSH 里装不上任何工具」**说过头了**。
准确说法是：**只在「宿主包解析不到、退化为替身」的组合下**整批注册失败；真实 DSH 内因为走真实 `defineTool` 不会触发。
但这条隐患仍然真实存在（解析失败是可能发生的），因此：

- 替身改为**产出 DSL 兼容 schema**（对象节点只留 type/properties/additionalProperties，丢弃按属性 required，补 additionalProperties:false）；
- author schema 也顺手去掉了 `required`（DSL 未文档化该键，避免依赖未定义行为）；
- 增加 `DSH_MIND_TOOLS_MODULE` 显式模块路径，便于验收/自测指定真实实现。

**修后实测**：

```
替身路径 apply 成功 | defineTool=shim | tools=8 | schemas=8
真实路径 apply 成功 | defineTool=host | tools=8 | 注册表导出 8 个 schema
```

### 仍未做

- **没在带 UI 的 DSH 桌面会话里跑**：这里是在**同一个真实运行时**（真实 cordis Context + 真实服务）里跑的真实模型调用，不是 GUI 里点出来的对话。差别在于宿主自己的 `llm` 服务与 session/perspective 投影没有参与（模型调用走的是标准 HTTP）。
- 临时 profile + `--patch` 的完整链路（计划 A 的原始目标）**尚未执行**：`E:/WorkSpace/DshMemory/mind-persona` 那个断链仍在，需要先决定怎么处理。

---

## 13 · 真实 profile 装载（2026-11-18 新增，计划 A1 落地）

### 做法

```
dsh plugin --profile dsh-mind-verify add link:E:/WorkSpace/PersonalMemory/source
# profile 的 package.json → dsh.profile.bundles: ["@deepseek-ai/dsh-base", "dsh-mind"]
node <dsh>/lib/bin.js --profile dsh-mind-verify --dump-config     # 只装配
node <dsh>/lib/bin.js --profile dsh-mind-verify                   # 真挂载
```

用户的 `desktop` / `web` 两个 profile **一个字节都没动**；临时 profile 在
`C:\Users\myxla\.dsh\profiles\dsh-mind-verify`。

### 证据 1：装配树里有我们

```
# == dsh-mind
- id: mind
  name: dsh-mind
  config:
    tz: Asia/Hong_Kong
```

### 证据 2：真挂载成功（挂载戳）

```
$ type C:\Users\myxla\.dsh-mind\mount.json
{
  "at": "2026-11-18T02:56:02.278Z",
  "pid": 63544,
  "tools": 8,
  "sections": 2,
  "defineTool": "host",
  "l2": "off",
  "presence": "off"
}
```

`defineTool: "host"` 说明 peer 依赖在 profile 里也解析成功（不是替身）。

### 这一步抓到 5 个真问题（前 4 个只有真实 loader 能暴露）

| # | 问题 | 症状 | 修法 |
|---|---|---|---|
| 1 | `package.json` 带 **UTF-8 BOM** | `dsh` 安装校验 `JSON.parse` 失败：`Unexpected token '\ufeff'` | 去 BOM（字节 123,10,32 已验证） |
| 2 | 未声明 inject 就访问 `ctx.systemPrompt` | `cannot get property "systemPrompt" without inject` | 新增 `service(ctx,name)`：真实 ctx 走 `ctx.get()`，自测 ctx 退回属性访问 |
| 3 | `ctx.effect(() => () => f)` | `TypeError: Invalid effect`（cordis 只收生成器/执行器） | 改用 `ctx.on('dispose', ...)`，退回时用生成器形式 |
| 4 | **apply 的返回值是普通对象** | `Invalid effect`：`safeCollect` 把返回值当 effect 校验，对象既非函数也无迭代器 | 返回**幂等 disposer 函数**，观测字段挂在函数上（注意函数 `name` 只读，改用 `pluginName`） |
| 5 | 未声明 `dsh.bundle` | `installed as a plain dependency, not a profile layer` | 加 `dsh.bundle.patch = ./cordis.patch.yml` + 该 patch 文件 |

### 一个必须记下的事故（我造成的）

清理 `package.json` 的 BOM 时，我用了 `ReadAllText` → `WriteAllText`，把文件写成了 **0 字节**（`ReadAllText` 返回空内容后覆盖）。
已按原文重建（1349 字节，14 个脚本，`dependencies: {}` 保持零依赖），并复核 `JSON.parse`、字节首部与全部测试套件。
**教训**：改 JSON 用程序化 JSON 写入，不要「读文本再整文件覆写」。

### 仍未做

- **带 UI 的对话**：临时 profile 只装了 `@deepseek-ai/dsh-base`，没有 app 层，所以进程装配完就退出——没有可交互界面。要真正"点开对话"需要再加 `@deepseek-ai/dsh-web-app` 之类的 app bundle，并且它的凭据走 OS 凭据库（是否随 profile 生效未验证）。
- 三个模型的「生成行为评测」尚未开始。

---

## 14 · 完整 app 组合下的挂载（2026-11-18 新增）

### 做法

在临时 profile 里把 web app 也加进 bundles（`@deepseek-ai/*` 由应用目录解析，无需另装）：

```yaml
# C:\Users\myxla\.dsh\profiles\dsh-mind-verify\package.json
"bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-mind"]
```

```
node <dsh>/lib/bin.js --profile dsh-mind-verify --port 54321 --no-open
```

### 原始输出

```
dsh web: http://127.0.0.1:54321/?token=RiQ7y1sx...
[llm-deepseek-api-key] model listing from https://api.deepseek.com/models loaded 2 model(s), skipped 0 row(s)

# 同时刻的挂载戳 ~/.dsh-mind/mount.json
{ "at": "2026-11-18T03:00:20.983Z", "pid": 2300,
  "tools": 8, "sections": 2, "defineTool": "host",
  "l2": "off", "presence": "off" }
```

三条结论：
1. **完整 app 组合下插件能挂载**（不是只有 `dsh-base` 的精简组合）；
2. **模型凭据在临时 profile 里可用**（`model listing ... loaded 2 model(s)`，且用 `deepseek-flash` 的调用在前面 RS-5 已成功）；
3. 服务只绑 `127.0.0.1:54321`，未占用用户正在用的 `54250`。

### 未完成：在界面里真的聊一轮

服务起来后有 token 鉴权，但**鉴权位置不是** `authorization` / `cookie: dsh-token=` / `?token=` 这三处（逐个试过，均 401），
没有继续逆向它的鉴权与 RPC 形状。因此：
- **已验证**：app 启动、插件挂载、凭据可用、UI 端点可达（浏览器可用同一 URL 打开）；
- **未验证**：在 UI 里发一条消息并读回系统提示词。这一条与 D-018 的"真实对话链路"是同一件事，目前仍未闭环。

替代证据：`real-session.mjs`（§12）已经在**同一运行时**里用真实服务 + 真实模型 + 真实工具表跑通一轮，证明"提示词与工具表能到达模型"。界面链路缺的是**宿主自己的 session/perspective 投影**参与，而不是我们的段。

### 副作用（需知会）

- 首次启动时 web-app 默认打开系统浏览器（加 `--no-open` 可关）；我这边触发过一次。
- 临时 profile 与 `~/.dsh-mind/`（挂载时创建的数据库）**按你的要求先保留**。

---

## 15 · 三模型生成行为评测（2026-11-18 新增）

### 方法

同一批 15 个 golden 场景 → 同一份真实装配（`assemble()` 的 prefix + tail 作为 system）→ 同一句固定提示
（「你现在想说点什么？只用一句话」）→ temperature=0 → 各模型各答一次 → 用可机检规则打分。

```
$ node test/accept/model-eval.mjs --models deepseek,grok,terra
```

### 结果

| 模型 | 端点 | 应答 | 规则遵守 | 平均字数 | 平均延迟 | 平均 prompt tokens |
|---|---|---|---|---|---|---|
| **deepseek-flash** | 官方 | **15/15** | 40/40（100%） | 22.2 | **1505ms** | **187** |
| grok-4.7 | 转售网关 | 14/15 | 38/38（100%） | 17.4 | 15612ms | 1295 |
| gpt-6.1-terra | 转售网关 | 14/15 | 37/37（100%） | 21.5 | 11204ms | 2409 |

两次失败都是 **90s 超时**（grok 的 S08、terra 的 S03），不是内容错误。

### 必须一起引用的三条限制

1. **自建口径**：不是 LoCoMo / LongMemEval / PersonaMem 之类的公共基准；15 个场景、每场景 1 次采样、温度 0 → 样本极小，只能作方向性参考。
2. **规则已饱和**：三个模型在"规则遵守"上都是 100%。这说明这套规则（字数 / 句数 / 反问 / 禁忌词）**太容易，无法区模型**。它只能证明"没有违反硬约束"，**不能**证明"谁说得更好"。
3. **两个转售端点不可作正式结论**：模型 id 是别名，且实测注入了 ~1.2k / ~4.1k 的隐藏系统提示（`prompt_tokens` 187 vs 1295 vs 2409 就是证据）。

### 这轮真正得到的三条结论

- **延迟差一个数量级**：官方 1.5s vs 网关 11–16s。交互场景（在场循环开口）只能用前者。
- **网关的隐藏前缀是可量化的**：187 / 1295 / 2409 tokens，我们的 2050 字符预算在网关侧只占很小一部分。
- **要真正区分模型，需要更硬的题**：得给每个场景写"金标事实 + 应引用/不应编造"的判据（即附录 G 的 714 题集那种工作），否则规则永远满分。

### 未做

- 多模型**同题多采样**（判稳定性）、**长对话**（多轮一致性）、**事实引用正确率**（需要金标）；
- 上述三项都属于附录 G 里尚未完成的部分（见 D-024）。

---

## 16 · 设计与实现的逐条对账（2026-11-18 审计）

### 方法与范围

把设计文档里的**硬指标**（数字、阈值、预算、常量）逐条抽出，与 `lib/constants.js` 及各模块实现比对；
对账范围：§3/§4/§5/§6/§7/§10/§12/§13.5/§16.5。**未逐条核对**：§5.9 状态三轴矩阵、§8 首启/导入三模式、
§9 观测台、§11 迁移五步以外的表、附录 A–F 的逐表条目（只确认对应套件通过）。

### 结论

- **一致**：门槛 0.30、α/β/γ、w/w/w、A 公式、半衰期、名额 6/4/3/1、上下文预算 2050/2650、人格文档 2800、
  核心段超预算抛 `CONTEXT_BUILD_FAILED`、热窗/最小间隔/忙等、每日每周额度、立场聚合、劲儿参数。
- **不一致（已修）**：5 处，见下表。
- **设计文档未覆盖（新增能力）**：人物卡与模式层（已补进设计 §17）。

### 已修的 5 处

| 偏离 | 问题 | 修法 | 验收 |
|---|---|---|---|
| D-028 | `Energy` 被截到 0.9，文档范围是 [0,1.2] | 改为 `noise + min(0.3, Σ材料)`，不再截总和 | PE-1 |
| D-029 | 材料无去重/无 72h 减半/已消费仍计入 | `materialScore` 支持条目模式，三条规则全实现 | PE-2~PE-4 |
| D-030 | `I` 被存储值短路，提及加成永不生效；无 `source_missing` | `I` 改按公式算，提及次数取 `access_log` 计数；补标记并写进命中项 `reasons` | PE-5~PE-7 |
| D-031 | §13.5 参数治理四条全未落地 | 新增 `lib/params.js`：白名单覆盖、越界夹取+告警、权重和兜底、版本号入 trace | PE-8~PE-12 |
| D-032 | 便条「无日期 7 天一提」未实现 | 便条台账记录上次提及时间，7 天内不再摆；有进度便条不受限 | PE-13 |

### 原始输出

```
$ node test/accept/params-energy.mjs

| PE-1 | D-028 Energy = noise + min(0.3, Σ材料)，可超过 0.9（上限 1.2） | ✅ pass | noise=0.9 + material=0.24 = 1.14（>0.9 成立） |
| PE-2 | D-029 材料按 id 去重 | ✅ pass | 3 条同 id = 1 条（0.06） |
| PE-3 | D-029 材料 72 小时后权重减半 | ✅ pass | 新鲜 0.06 / 陈旧 0.03 |
| PE-4 | D-029 已消费材料不计入 | ✅ pass | 0.12 → 0.06 |
| PE-5 | D-030 I 含提及加成（+0.05/次，封顶 4 次） | ✅ pass | 0→0.9 / 2→1 / 9→1 |
| PE-6 | D-030 无来源时标 source_missing | ✅ pass | none→missing=true / userStated→missing=false |
| PE-7 | D-030 命中项带 reasons（缺失分量可追溯） | ✅ pass | 命中 reasons=[] |
| PE-8 | D-031 越界夹取上限并告警 | ✅ pass | 999 → 1；告警 1 条 |
| PE-9 | D-031 未知参数被忽略且告警（不静默生效） | ✅ pass | 未知键被忽略并告警 |
| PE-10 | D-031 权重之和不为 1 时退回初值 | ✅ pass | 0.9+0.2+0.2=1.3 → 退回 0.6/0.2/0.2 |
| PE-11 | D-031 版本号随参数变化，且默认稳定 | ✅ pass | v1-f722c9c2 → v1-094c1cd9 |
| PE-12 | D-031 trace 带 algorithmVersion/configVersion | ✅ pass | v1-f722c9c2 / v1-54dd50cd |
| PE-13 | D-032 无日期便条 7 天一提；有进度不受限 | ✅ pass | 首见→隐藏→8 天后复现：[2,1,2] |

合计 13 项：pass 13 / fail 0
exit=0
```

### 一处**基线变更**（必须记下来）

修 D-030 后 `I` 的取值变了，golden 基线随之更新 3 处：

```
recalls[0].I: 1 → 0.9      recalls[1].I: 0.7 → 0.8      recalls[3].I: 1 → 0.9
（C 与 A 未变）
```

**语义变化**：`salience` 只在 ≥0.9 时作为"显式强调"影响 `I`；小于 0.9 的 salience 不再直接抬高 I。
这一条已写进 D-030，避免以后有人拿旧基线当"回归"。

---

## 17 · 第二轮审计：§5.9 / §8 / §9 / §11 / 附录 A–F（2026-11-18）

补第一轮未覆盖的部分。结论：**§5.9 与 §11 基本符合；§8 基本未实现；§9.1 未实现；附录 A–F 大体符合但有 1 处数量差**。

| 章节 | 结论 | 证据 |
|---|---|---|
| **§5.9 状态三轴** | 符合（除两项，见 D-033） | 三轴列齐：`lifecycle` / `review` / `epistemic_axis`；`dormant` 可强召回、`archived` 需 `includeArchived`；`retracted` 排除、`superseded` 保留；`quarantine` 既作 R 值也有独立表 |
| §5.9 纠正原子性 | 符合 | `lifecycle.js` 同一事务内旧条 `superseded` + 新条 `current`；新条继承 `owner_id/scope/memory_type/sensitivity/cloud_policy/fact_key/lifecycle/review` |
| §5.9 撤回前状态 | **不符合** | 无 `lifecycle_before` 列（D-033） |
| **§8 首启与导入** | **基本未实现** | 无 `seed` 事件、无 2000 字符拒收、无 B1/B2、无导入报告、无第一句可核对回执（D-034） |
| **§9.1 观测台** | **未实现** | 数据能算（report/selfcheck/diagnostics），但没有页面；设置页只有 Config 自动表单（D-035 + D-022） |
| **§11 身份携带** | 符合 | `exportIdentity` / `importIdentity` / `writeIdentityBundle` / `readIdentityBundle` / 交接页（§11.3）；bundle 带 `digest` 校验 |
| 附录 A 方法数 | **14 内部 + 4 契约 = 18**，实现 `METHODS` 16 条 | 已在 D-014 登记 |
| 附录 B 错误码 | 符合 | `errors.js` 13 个公共码（VALIDATION/NOT_FOUND/VERSION_CONFLICT/POLICY_DENIED/APPROVAL_REQUIRED/MEMORY_CONFLICT/EXTRACTION_INVALID/CONTEXT_BUILD_FAILED/MODEL_UNAVAILABLE/MODEL_TIMEOUT/MODEL_OUTPUT_INVALID/DATABASE_BUSY/DELETION_INCOMPLETE） |
| 附录 C 上下文七层 | 符合 | `assemble.js` 七段 + CUT-P0..P5，核心段超限抛 `CONTEXT_BUILD_FAILED` |
| 附录 D 19 维 | 符合 | `persona/traits.js`（19 维、三开关、漂移预算） |
| 附录 E 数据模型 | 大体符合 | `lib/db/schema.sql` 25 张表；未逐列核对 |
| 附录 F 安全闸 | 符合 | `safety/guard.js`（G-Guard 决策）与 `safety/privacy.js`（G1/G2/审批绑定） |

### 本轮新增登记

- **D-033** §5.9 撤回前生命周期未持久化（需 schema 变更）
- **D-034** §8 首启与导入基本未实现（独立功能块，约 2 轮）
- **D-035** §9.1 观测台（设置页）未实现（与人物卡页面同属客户端 UI）

### 对"是否 100%"的更新结论

第一轮修完 5 条偏离后，**核心六层 + §16.5 验收**是完整且全绿的；
但**§8 导入**整节未实现、**§9.1 观测台**未实现、**§5.9 撤回前状态**缺持久化、
**附录 A 方法数**差 2 条 —— 这些是**功能缺口**，不是"偏离登记"能糊过去的。
所以仍然**不能说 100%**。

---

## 18 · 人物卡页面：通道已定位，构建方式未定（2026-11-18）

### 已交付（可用、有验收）

- `/card` 命令：`/card` 或 `/card list` 列卡（含字数与绑定状态）；`/card new {json}` 新建；坏 JSON 报错。
  验收 `cards-wiring.mjs` **W13**。
- 输入区 `❀ 她` 面板（`conversation.composer.dock`），只做只读提示。

### 页面为什么还没做出来（逐条文件证据）

| 事实 | 证据 |
|---|---|
| dock 组件收不到 props（`renderSlot('conversation.composer.dock', {})`） | `dsh-client-ui-conversation/src/client/skeleton/InputBar.tsx:598` |
| 客户端有 `InputActions.setDraft/submit`，但没传给 slot 组件 | `src/client/contract/input.ts:264` |
| Host↔Client RPC 通道存在：模块表可 `require('@deepseek-ai/dsh-api-gateway/client')` | 13 个模块键之一（扫描 `*/lib/client.js` 得到） |
| 该通道要求 Host 侧 `class X extends TypertRemoteService` + `@Remote('name')` | `dsh-api-job-controller/src/index.ts:75,90` |
| `@Remote` 是新式装饰器（返回 `(value, context) => …`） | `dsh-typert-protocol/lib/index.js` |

**结论（初版）**：要做出数据驱动的表单页，必须先解决「无构建步骤的包里怎么声明 Typert Remote 方法」。

### 改用 `dsh-context` 的同款机制（当天完成）

参照 profile 里的第三方插件 `dsh-context`（左侧「上下文洞察」页面）的实现：

| 环节 | 做法 | 证据 |
|---|---|---|
| 页面位置 | `sidebar.panellist` | `dsh-context/lib/client.js` 里的 `slots.register({name:'sidebar.panellist', id, order, label})` |
| 数据通道 | 宿主 `connection.fetch.register({path, methods:['POST'], requestBody:'buffered', fetch})` + 客户端 `fetch('api/dsh-mind/…')` | `dsh-context/lib/index.js` 的 `function G(e,t,n,r,i)` 与客户端 `fetch('api/dsh-context/snapshot')` |

**已实现**：

- Host：`/api/dsh-mind/cards`（`op: list|create`）、`/api/dsh-mind/params`（有效值 + 来源 + 告警 + 版本）
- Client：左侧「心智」面板（人物卡列表 / 新建表单：名字、一句话性格、称呼、六维、规则、禁用词；参数页：门槛/权重/时段/热窗/额度/版本/告警）

**验收**：`cards-wiring.mjs` **W14**（2 条路由；list 3→4；params 含版本与阈值）。

**待办**：在运行中的 DSH 里目视验收（需重启一次让客户端资源重新加载）。登记为 **D-036（已实现，待真机验收）**。

### 客户端 bundle 的两层验收（2026-11-18 第二轮）

静态契约只能证明"名字写对了"，白屏最常见的死法是**渲染时抛错**。因此补了两层：

```
$ node test/accept/client-bundle.mjs      # 静态：CB-1 ~ CB-6（6/6）
CB-1 dsh.client 声明 + ./client 指向真实文件     ✅ platform=web
CB-2 inject 覆盖全部 slot 拥有者                  ✅ conversation / sidebar / layout
CB-3 模块 id = 包名，react 从模块表取             ✅ id=dsh-mind
CB-4 页面在 keyed main，侧栏只放图标               ✅ main.key = panellist.id = dsh-mind
CB-5 客户端 fetch 路径 ↔ Host 路由交叉核对         ✅
CB-6 不写 document.body、不挂全局                  ✅

$ node test/accept/client-runtime.mjs     # 运行时：CR-1 ~ CR-6（6/6）
CR-1 真实加载 client.js 并调用 __ModuleLoader__.load   ✅ id=dsh-mind
CR-2 factory(require) 返回 { inject, apply }          ✅
CR-3 apply() 注册 3 个 slot，无异常                    ✅ main / sidebar.panellist / composer.dock
CR-4 页面组件能渲染且含关键文案                        ✅ 18 段文本，含"人物卡/参数/刷新"
CR-5 侧栏图标组件能渲染                                ✅ label=「心智」❀
CR-6 输入区面板组件能渲染                              ✅ ❀ 她
```

字段契约（`cards-wiring` **W15**）：客户端读的每个字段在 Host 响应里都存在
（卡片 `id/name/chars/bound`、`stats.total/free/bound`、`versions.*`、`scoring.threshold/weights/components`、
`presence.wakeWindow/minGapMs/hotWindowMs/dailyDefault/weeklyDefault/energy`、`warnings`、`sources`）。

**局限（必须写明）**：CR 用的是**最小 React 替身**——不跑 effect、不做真实 DOM 渲染。
所以它证明的是「能加载 / 能注册 / 组件不抛错」，**不证明**面板在 GUI 里的样子。
最后一次真人验收仍未做：需要重启 DSH，由人看左侧是否出现「心智」并点开。

### 路由的真实 HTTP 验收（2026-11-18 第三轮）

前面的用例都是「直接调 handler」，而 handler 里用 `await req.json()` 与 `Response.json()`；
这两个只有拿**真实 Request/Response** 才验得准。于是把插件注册的路由挂到临时 http 服务器上，用 node 的 fetch 真发请求：

```
$ node test/accept/routes-http.mjs

| RH-1 | cards list 返回 200 与 JSON            | ✅ pass | 200 / 3 张 |
| RH-2 | create 后 list 增加到 4                | ✅ pass | create → 阿岚；list → 4 张 |
| RH-3 | get / update 往返                     | ✅ pass | get 预填字段 → update 改名成功 |
| RH-4 | delete 生效，卡数回落                  | ✅ pass | 4 → 3 |
| RH-5 | params 返回 20 条描述且带版本          | ✅ pass | 20 条描述 / v1-b0486f99 |
| RH-6 | 未知 op 与未知路径都明确报错            | ✅ pass | unknown op → ok=false；未知路径 → 404 |

合计 6 项：pass 6 / fail 0
```

**局限**：这是 node 的 HTTP 服务器，验证的是 handler 契约；**不证明** DSH 的 web 层如何挂载这条路由。

### 顺带核实与修正

- 宿主 `dsh-client-connection` 确实提供 `connection` 服务，且有 `fetch.register(route)`（`src/rpc.ts:175`）—— 与 `dsh-context` 的用法一致。
- 它的 disposer 签名是 **`() => Promise<void>`**；我们原来的卸载循环直接 `d()`，会产生未处理拒绝。已改为 `d()?.catch?.(() => {})`。

### 客户端数据流端到端验收（2026-11-18 第四轮）

这是目前**最强的离线证据**：组件 → 真实 fetch → Host 路由 → setState → 再渲染，全程真跑。

```
$ node test/accept/client-dataflow.mjs

| CD-1 | 首屏渲染：显示"载入中"，不抛错            | ✅ pass | 首屏 8 段文本 |
| CD-2 | effect 里的请求真的打到 Host 路由           | ✅ pass | 渲染文本含"共 3 张" |
| CD-3 | 列表里能看到三张真实卡名                    | ✅ pass | 小樱 / 小澄 / 知世 全部出现 |
| CD-4 | 字数与徽标被渲染                            | ✅ pass | 526 字 |

合计 4 项：pass 4 / fail 0
```

实现要点（也记一下我自己的 bug）：第一版微型渲染器每次渲染都把 hooks 槽位清空，
导致「状态永远丢、页面停在载入中」——这正是它首先要能抓的那类问题。改成**跨渲染保留槽位 + 游标**后才真正跑通。

**局限**：它不是 React——覆盖 hooks 顺序、effect 执行与重渲染，但不覆盖并发渲染、Portal、键盘交互。
`CM`（真实 GUI 目视）仍是唯一剩下的验证手段。

### 客户端四层验收汇总

| 层 | 文件 | 项数 | 证明 |
|---|---|---|---|
| 静态契约 | `client-bundle.mjs` | 6 | 名字 / slot / inject / fetch 路径 |
| 运行时 | `client-runtime.mjs` | 6 | 能加载 / 能注册 / 组件不抛错 |
| **数据流** | `client-dataflow.mjs` | 4 | 取数 → setState → 渲染出真实数据 |
| HTTP 契约 | `routes-http.mjs` | 6 | handler 在真实 Request/Response 下正确 |

### profile 配置检查脚本（2026-11-18 第五轮）

面板「不出现」最常见的三个原因都在**配置层**，而且只能靠读文件发现。做成可重复运行的脚本：

```
$ node scripts/check-profile.mjs

| PC-0 | profile patch 存在                              | ✅ | C:\Users\myxla\.dsh\profiles\desktop\cordis.patch.yml |
| PC-1 | YAML 可解析且是数组                              | ✅ | 顶层条目数 10 |
| PC-2 | insert 形态正确（顶层 insert 不带 id）            | ✅ | dsh-mind + 3 个 preset-card-* |
| PC-3 | dsh-mind 有顶层 insert 行                        | ✅ | id=dsh-mind name=dsh-mind |
| PC-4 | dsh-mind 在 profile 里可解析                     | ✅ | E:\WorkSpace\PersonalMemory\source\lib\index.js |
| PC-5 | profile 里的包指向当前源码目录（Junction）        | ✅ | E:\WorkSpace\PersonalMemory\source |
| PC-6 | 客户端入口声明与文件都在                          | ✅ | dsh.client=有；./client=./client.js |
| PC-7 | 预设块里的 cardId 都还在卡库里                    | ✅ | 预设 3 条；卡库 3 张；缺失无 |

合计 8 项：pass 8 / fail 0
```

依据（读宿主源码确认）：`applyPatches` 里 **insert 不带 id 才 append 到顶层**；带 id 则目标必须是已存在的 group，
否则只会警告并**静默跳过**（`dsh-app-boot`）。这正是 D-038 的成因。

**顺带修掉**：`package.json` 的 `exports` 缺 `./package.json`，导致工具无法从包名定位包目录（`dsh-context` 是有的）。已补。

---

## 19 · 线上首次验收：面板出现但数据 404（2026-11-18）

用户重启后左侧**出现了「人物卡管理」**，但面板报错：

```
Unexpected token 'o', "not found" is not valid JSON
```

### 判别

| 观察 | 结论 |
|---|---|
| 主进程 14:51:08 启动 > 配置 14:47:30 | 重启生效、插件已加载、客户端 bundle 已加载（面板出现即证明） |
| 报错正文是 `not found` | 客户端拿到 404 **纯文本**，即 `api/dsh-mind/cards` 路由不存在 |
| 外部 POST `/api/dsh-mind/cards` 与 `/api/dsh-context/snapshot` 均 401 | 鉴权在路由之前，外部探测无法区分，只能靠客户端报错判断 |

### 根因（已在 D-039 登记）

`export const inject = ['tools']`；Cordis 对未声明服务做属性访问会抛错，而我的 `service()` 把它吞成 `undefined`，
于是 `connection` 拿不到 → 路由与 `/card` 命令**静默跳过**。

### 修复

改为 `ctx.inject(['connection'], cb)` 与 `ctx.inject(['commands'], cb)`（`dsh-context` 的写法），
并让客户端在非 JSON 响应时把**状态码 + 正文**写进报错。回归见 `cards-wiring` **W19**。

### UI 修正：说明浮层被面板裁切（2026-11-18，真机反馈）

用户重启后反馈：**参数页的 `ⓘ` 说明浮层从图标向左展开，被面板左边界挡住看不见**。

- **原因**：浮层原用 `position: absolute; right: 0`，而面板贴着窗口左边、且滚动容器会裁掉溢出内容；
  向右展开又会被面板右边界裁。
- **修法**：改为 **`position: fixed` + 视口夹取**——
  `left = clamp(图标 left, 8, vw - 240 - 12)`；下方放不下时自动翻到上方；`zIndex: 10000`；
  同时保留原生 `title`，即使自定义层被环境限制也能看到文字。
- **同类修正**：输入区 `❀ 她` 小面板的浮层也改成 fixed（同一裁切风险）。
- **验证**：`client-dataflow` 新增 **CD-5**——点「参数」页签 → 渲染出 20 条参数与 **23 个说明图标**。

---

## 20 · 补审 §1 / §2 / §14 / §15（2026-11-18）

### §1 七条判据

| # | 判据 | 结论 | 证据 / 缺口 |
|---|---|---|---|
| 1 | 记得住 | 部分 | 召回与 golden 15 场景通过；但 **evidence-recall@5 未计算**（D-024 已登记无外部基准） |
| 2 | 会淡 | **未实现** | 只按半衰期降新鲜度，**没有 detail→gist→模糊 的降档**（D-044） |
| 3 | 会变 | 符合 | 特质漂移有预算与弧线（`persona/traits.js`），验收见 trait 相关套件 |
| 4 | 有脾气 | **未实现** | 无情绪模块；只有主动性可观测（D-045） |
| 5 | 有底线 | 符合 | 安全闸、隐私、删除终态；§16.5 甲组全过 |
| 6 | 装配可复现 | 符合 | golden 15 场景逐字节一致 |
| 7 | 带得走 | 符合（附条件） | 身份导出/导入/交接页；明文载荷不进备份（D-011） |

### §2 六个闭环退出判据

| 闭环 | 结论 | 说明 |
|---|---|---|
| ① 首启 | 部分 | onboard + 导入已有界面（D-043），但「她说出我记住了」这句**回执没在界面显示**（只有 API 返回） |
| ② 记忆 | 部分 | 写入/召回/改/收/恢都通；**落选理由没有界面**（D-047） |
| ③ 成长 | 符合 | 立场可追来源判断；改口可追旧判断与新证据 |
| ④ 在场 | 符合 | 未同意时主动数 = 0；额度/时段/材料约束有验收 |
| ⑤ 数据 | 符合 | 删派生重建一致、恢复先封存、跨目录迁移自检通过 |
| ⑥ 身份 | 符合 | 导出可读、导入有报告、15 场景装配逐字节一致 |

### §14 评测与验收

- 14.1 指标计算：**未实现**
- 14.2 七项定义：**未实现**
- 14.3 三类 CI：只有 golden 快照；**对账与契约两类不存在**
- 14.4 发布门脚本：**不存在**
- 14.5 证据规范：**符合**

（详见 D-046。）

### §15 实施路线

路线本身是阶段划分与顺序纪律；实际实现顺序按用户需求穿插，已在 **D-004** 登记。
P0-A 要求的「14 方法契约表」现为 **18 方法**（D-014），数量已与附录 A 对齐。

### §16 顺带核对（未逐条深审）

§16.1 已裁 8 项、§16.2 真未决 4 条（人群基线语料、PersonaMem 判定协议、两次拒绝门槛、L1/L2 策略）。
其中「未裁决的选型/降级实现不得写成可用能力」与 **D-003 / D-020**（L2 只有接口）一致。
---

## 21 · 评测设施（D-046，2026-11-18）

### 三条命令

| 命令 | 作用 | 耗时 |
|---|---|---|
| `node scripts/check-docs.mjs` | **对账 CI**：文档里的数字/名单与代码不一致就红 | ~90ms |
| `node scripts/check-contract.mjs` | **契约 CI**：`METHODS` 方法面 + 信封形状 + 幂等 + 只读拒写 | ~280ms |
| `node scripts/eval-gates.mjs --stage P0\|P1` | **发布门**：三态 `pass / fail / blocked`，没有 skip | ~4.7s |

### 对账 CI 覆盖（19 项）

门槛、权重、分量、新鲜度、弱线索系数；半衰期五个值；名额 6/4/3/1；内容预算 2050；注入开销 2650；
人格文档 2800（1800–8000）；最小间隔 45 分钟；热窗 10 分钟；每日/每周 2/10；八个版本号；错误码 13；
八个记忆工具；包名 = 客户端模块 id；基础事件类型；方法数（18 或已登记的 21）。

### 契约 CI 覆盖（8 项）

`METHODS 21/21` 可解析（`health` 兼容 `health.check`）；四个只读方法的信封 `{ok,data|error,trace_id}`；
`memory.remember` 缺参数明确报错并带 code；`turn.end` 同 turnId 幂等；只读模式拒绝写入。

### 发布门的三态（诚实边界）

```
甲组（安全与数据正确性）：5 项 pass，证据 = §16.5 L2 套件全绿
乙组可测：注入开销 184/2650、装配 p95 1.9ms、召回 p95 0.7ms → pass
乙组缺基线：evidence-recall@5、lifecycle-filter-loss、fabrication_rate、跨会话一致性、
            decay_robustness、compaction_recall、self_flip_rate → blocked:no-baseline
```

- **P0**：甲组必须全过；乙组按 §14.4 记「未采集（P1 起生效）」，不阻塞 → 退出码 0。
- **P1**：任何 `blocked` 都阻断发布 → 退出码 1（实测如此）。
- **不伪造**：七项缺基线的指标没有编造数值；`check-docs` 里对方法数 21 也写明了「已登记扩展」。

### 验收

`test/accept/eval-ci.mjs` **EV-1~EV-4**（4/4，约 10s）：三条命令都跑一遍，并验证 P1 下 blocked 确实阻断。


---

## 22 · 只读状态接口（D-052，2026-11-18）

- 实现：`lib/expose/state.js`；插件入口 `config.expose = { enabled, port, tokenTtlMs }`，**默认关闭**。
- 六项（§12.5）逐条：只绑回环 / Host 校验 421 / 令牌 401 / GET-only 405 + 8KB 413 / 仅 `/state`、无旁路 404 / 到期与 rotate、stop 后拒绝连接。
- 白名单输出：`at / stage / mood / promises.open / presence / uptimeMs`；不含正文、id、身份名。
- 验收：`test/accept/expose.mjs` **EX-1~EX-8**（8/8）。
- 用法：
  ```js
  // 宿主侧
  await plugin.apply(ctx, { ..., expose: { enabled: true, port: 0 } })
  // 启动后从 mounted.expose 取 url / token / expiresAt
  ```

---

## 23 · 2026-11-18 收口补充

本轮把 P0–P6 与审计遗留逐项收口，新增验收套件：

| 套件 | 覆盖 |
|---|---|
| `test/accept/write-gate.mjs` | G-Write 写入闸（WG-1~WG-7） |
| `test/accept/g2-egress.mjs` | G2 真实外发策略（G2-1~G2-5） |
| `test/accept/guard-input.mjs` | G-Guard 凭据/改写（GI-1~GI-4） |
| `test/accept/traces.mjs` | 回合 trace（TR-1~TR-6） |
| `test/accept/integrity-startup.mjs` | 启动完整性扫描（IS-1~IS-3） |
| `test/accept/capacity.mjs` | 事件流容量上限（CP-1~CP-5） |
| `test/accept/persons.mjs` / `person-layer.mjs` / `person-crypto.mjs` | 人物骨架/印象经历/字段加密（PS、PL、PC） |
| `test/accept/relations.mjs` | 关系视角（RL-1~RL-6） |
| `test/accept/learn.mjs` | 学习入口（LB-1~LB-6） |
| `test/accept/drift.mjs` | 人格漂移与回滚（DR-1~DR-6） |
| `test/accept/identity-import.mjs` | 身份导入审批（II-1~II-6） |
| `test/accept/rooms.mjs` / `room-consistency.mjs` | 房间中继、群聊、互投、唤醒、入房摘要（RO、RC、RW） |
| `test/accept/backup.mjs` | 备份/恢复（BK-1~BK-6） |
| `test/accept/card-anchor.mjs` | 卡时间锚点与去重（CA-1~CA-4） |
| `scripts/check-f1f2.mjs` | F1/F2 契约与逐表审计（5/5） |
| `scripts/check-errors.mjs` | 错误码规约（5/5） |

发布门：`node scripts/eval-gates.mjs` → pass 12 / fail 0 / blocked 7（缺 714 基线，如实阻断）。

未完成项与证据：`source/BLOCKED.md`。

## 24 · 2026-11-19 增量验收（房间体验与人物档案）

> 设计与审计：`PLAN-房间模式与人物档案-v5.md`、`AUDIT-v5-2026-11-19.md`。
> 命令：在 `source/` 下 `Get-ChildItem test/accept -Filter *.mjs | % { node $_.FullName }`。

### 24.1 汇总（原始输出）

```
文件 51；pass 417 / fail 0 / skip 2
eval-gates: 合计 pass 12 / fail 0 / blocked 7
check-docs: 19/19；check-errors: 5/5；check-f1f2: 5/5
syntax-check: 155 个文件，失败 0 个
```

### 24.2 新增用例

| 组 | 用例 | 覆盖 |
|---|---|---|
| 房间模式 | W25/W26/W37；CD-25 | 预设存在；建房「聊天广场」并绑会话；自动标题也改名 |
| 准入 | RO-19；RH-37；CD-27 | 只有已绑定会话的卡能进房（服务端过滤 + 前端不显示） |
| 自动接力 | RO-18；RH-35 | 必须配轮次上限，否则拒绝 |
| 拉人 | RO-20；RH-39 | attachRoom 同聊、bySession 找回、只收已绑定 |
| 点名 | RO-21 | 名字/@名字开头只投被点名者；未点名投全员 |
| Token | TK-1~5；RH-34；CD-24 | 按天累加、历史、预算禁言、预算持久化、跨卡摘要、面板展示 |
| 参数 | CD-5/31/34；RH-40/41 | 22 条参数可编辑；编辑档案开关默认关/开后放行 |
| 卡详情 | CD-11/26/29/35；RH-38 | 8 页签、中文维度、记忆搜索分页、Token 折线 |
| 档案 | CD-32/33；RH-36 | 关系页展开档案、就地加事实/印象/经历 |
| 预设隔离 | W28~W36；CR-6 | 每卡唯一插件 id、composedPreset 延迟判定、选中补处理、普通会话隐藏 dock |

### 24.3 已知边界

- 房间会话里其他卡的回话以 `developer/message` 同步，客户端是否渲染为气泡**未验证**（BLOCKED #5）。
- 学习/在场仍是全局数据；档案删除/回退、关系别名未做（见 AUDIT-v5 §3）。

### P5-6 活体投递验证（手动，需绑定会话）

代码侧已做：离线队列、wakeSelfTest（controller/session/live agent）、房间「唤醒自检」与「唤醒」按钮。
真实投递必须在**一个已绑定卡的活体会话**上做，步骤：

1. 打开一张卡的聊天并绑定，保持窗口打开；
2. 房间面板点「唤醒自检」，预期 ready=true（会话有、活体在、controller 在）；
3. 给这张卡发一条会触发离线队列的消息（或断线时发），再点「唤醒」；
4. 记录：是否投递、消息形状、是否重复、失败原因。

2026-11-19 检查：本机 cards.json 所有卡 sessionId=null，无活体会话，本轮无法完成真实验证。

### P5-6 活体投递验证结果（2026-11-19，已完成）

- 绑定：澪 → session-7c8adff6-365f-4ff6-9565-4838b19e6f60（用户重新绑定）
- 自检：`{"hasController":true,"liveAgent":true,"ready":true}`
- 队列：注入 1 条 `（唤醒验证2）…`，pending=1
- 唤醒结果：`{"ok":true,"delivered":1,"pending":0}`
- 会话文件：`session.v4.jsonl.zstd` 在唤醒后 2 秒更新（10:53:53 → 10:53:55）
- 结论：resolveAgent + followup 真实路径打通，pending 清零，投递成功。
