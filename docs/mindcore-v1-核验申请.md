# Mind Core 首版 · 独立核验申请

**申请人**：实施方　**申请时间**：2026-11-14（采集时刻见证据文件）
**候选**：分支 `mindcore-1a-impl-clean`，HEAD `d124e33b89bbfc32269abaf6dfdf9bda9483233f`（已推送）
**`main`**：`341ad4bc4ff7e638c3f4de82f72ebd02e8a80040`，**未改动、未合并**
**本申请不主张验收通过**，仅请求对下列结果做独立复验。

---

## 一、请求核验的事项

| # | 事项 | 申请人给出的结果 | 请求核验方式 |
|---|---|---|---|
| 1 | 八项功能是否真实存在并可运行 | 见 §二 | 用 `node scripts/mindcore-cli.mjs` 实跑，勿只读代码 |
| 2 | 真实在线模型是否真的打通 | 3 次 deepseek-flash 调用成功 | 用自备密钥或本地兼容端点，自行抓请求体 |
| 3 | 崩溃恢复与锁顺序是否成立 | s9/s12 全绿 | 自行构造 pending、并发启动、SIGKILL |
| 4 | 敏感信息是否真的不外泄 | 片段脱敏 + 凭据拒绝 | 自备用例集，勿复用申请人的样本 |
| 5 | 判据是否有鉴别力 | 声称有 | **做反向变异**，确认对应判据会红 |
| 6 | 统一入口的真实总数 | 5788 通过 / 6 失败 / 5 未统计 | 原样复跑 `node test\run-all.mjs` |

---

## 二、本次实测结果（命令 / 原始输出 / 退出码）

以下数字全部来自同一次执行产生的 `docs/mindcore-v1-验收证据.md`（采集器 `scripts/collect-evidence.mjs` 直接执行并原样落盘），以及同批执行的 `scripts/system-test.mjs`。

| 命令 | 结果行 | 退出码 |
|---|---|---|
| `node test\run-all.mjs` | `合计（全部已执行套件）：5788 通过 / 6 失败 ｜ 未统计：batch9-locks(exit=0), cross-rule-K1K7(exit=1), cross-rule-X1X8(exit=1), cross-rule-X9X12(exit=1), mutation-check(超时>180000ms) ｜ 崩溃：无` | **1** |
| `node test\mindcore\s9-runtime.test.mjs` | `合计 9：PASS 9 / FAIL 0` | 0 |
| `node test\mindcore\s10-provider-memory.test.mjs` | `合计 11：PASS 11 / FAIL 0` | 0 |
| `node test\mindcore\s11-cli.test.mjs` | `合计 8：PASS 8 / FAIL 0` | 0 |
| `node test\mindcore\s12-v1-review-regressions.test.mjs` | `合计 19：PASS 19 / FAIL 0` | 0 |
| `node scripts\mindcore-selftest.mjs` | `合计 29：PASS 29 / FAIL 0` | 0 |
| `node test\independent\core-contract.test.mjs` | `结果：384 通过 / 2 失败` | **1** |
| `node scripts\agent-guard.mjs` | `agent-guard: PASS（无改动文件）` | 0 |

CLI 实跑（隔离库，`MINDCORE_DB` 指向 `%TEMP%`）：

| 命令 | 退出码 | 备注 |
|---|---|---|
| `init` | 0 | `initialised {... schemaVersion:1, identity:<uuid>}` |
| `status` | 0 | 同一 identity、`lock.acquired=true` |
| `chat`（无密钥） | **3** | `E_PROVIDER_NO_KEY` |
| `chat`（占位密钥） | **1** | `E_PROVIDER_HTTP 模型服务返回 401`（真实触网） |
| `recall` | 0 | — |
| `quit` | 0 | — |

真实厂商（`deepseek-flash`，端点 `https://api.deepseek.com/v1`）：

| 步骤 | 退出码 | 输出要点 |
|---|---|---|
| chat#1（写入） | 0 | `stored=succeeded`，`memories=0` |
| chat#2（新进程） | 0 | `memories=1`，答复引用上一轮写入的内容 |
| recall（第三个进程） | 0 | 检索到该记忆，`redacted=true` |

系统测试 `node scripts\system-test.mjs`（真实 deepseek-flash）：

| 场景 | 结果 |
|---|---|
| S1 多轮对话 | 通过 |
| S2 重启后检索 | 通过 |
| S3 敏感信息（拒绝 + 片段脱敏） | 通过 |
| S4 失败恢复（逾期 pending → crash_recovery） | 通过 |
| S5 并发启动（5 进程，`integrity_check=ok`，identity 唯一） | 通过 |
| 合计 | `系统测试合计 5：通过 5 / 未通过 0` |

---

## 三、已知失败（不隐藏，供核验方对照）

统一入口的 6 条失败与 5 个"未统计"套件：

- `cross-rule-K1K7`（20 条）/ `cross-rule-X1X8`（32 条）/ `cross-rule-X9X12`（55 条）/ `batch6-tristate`（2 条）/ `rule-layer-R1R3`（1 条）/ `core-contract`（2 条）—— 合计 **112 条失败用例**（标识级对照见 `docs/mindcore-v1-失败用例对照.md`）。
- 其中 5 个套件的失败标识与基线 `e15ffe8` **一致**；`core-contract` 的 2 条为基线 4 条的**真子集**。
- **口径限制**：该对照只解析 `✗` 行并另记退出码/超时，**不能**证明整个测试体系无任何新增异常。
- `mutation-check.test.mjs` 超时（>180s），记为未完成，**不计入通过**。

---

## 四、未验证范围（不得视为已通过）

1. 长期并发**写入者**（S5 只覆盖启动/迁移竞争；两进程各写 N 条的丢写/双写未测）；
2. 写事务执行中 **SIGKILL** 的 WAL 回滚行为；
3. 审计链**历史/断链**兼容（只验证新链 `verify`）；
4. 非 Windows 平台的 `bootIdentity`（本机为 uptime 桶回落）；
5. `core/` 既有 57 个文件（2A+ 能力）的出网面与行为；
6. 脱敏仅覆盖已知格式；敏感度识别为启发式，存在漏判与过度脱敏；
7. **F-5**（chat 级拒绝不写幂等行）、**F-6**（`validateSchema` 覆盖窄）、**F-13**（并发下偶发裸 `ERR_SQLITE_ERROR: database is locked`）**均未修复**。

---

## 五、请核验方重点检查（申请人自认最可能有问题的地方）

1. **S5 的并发结论**：是否真的"无数据损坏"，还是被 `integrity_check` 的粒度掩盖；`rawBusyCode` 偶发 1 是否意味着存在未处理的竞争窗口。
2. **片段脱敏的边界**：自备 15 种以上隐私形态（护照、车牌、SSN、英文地址、base64、拼音等），确认是否仍有未遮盖即出网；同时确认**未过度脱敏**（普通文本不应被判 personal）。
3. **真实厂商链路**：自行抓取请求体，确认 system prompt 里的记忆形态与申请人描述一致，且 `deepseek-flash` 之外未使用其它模型。
4. **判据鉴别力**：对 `detectSensitivity`、`businessResultProbe`、`redactHits`、迁移重试各做一次反向变异，确认对应判据会红。
5. **证据一致性**：`docs/mindcore-v1-验收证据.md` 记录的 SHA 与本次 HEAD 是否一致（本文件提交后 HEAD 会前进一个文档提交，届时差异应仅为文档）。

---

## 六、申请人声明

- 本申请中的每个数字均来自同一次执行的原始输出，未做手工改写；
- 申请人此前曾出现"结论先于输出"的错误（提交 `e7e4ebc` 声称 5/5 而记录为 4/5），已在 `d124e33` 更正并记录；
- 申请人**不主张**首版验收通过，**不请求**合并 `main`；
- 密钥仅经环境变量传入，未写入仓库或文档；建议在供应商侧轮换。
