# Mind Core 首版 · 交付说明与风险清单

**候选**：分支 `mindcore-1a-impl-clean`，HEAD `e2ca51b5d03cfbd95a9b62e0a81e6cc5ab355af6`
**`main`**：`341ad4b`，未合并、未改动
**性质**：本文件只陈述"实现了什么、怎么验的、还有什么没验"，不宣称验收通过。

---

## 1. 交付范围（对照 L2 裁决八项）

| # | 要求 | 实现 | 证据（可复跑） |
|---|---|---|---|
| ① | 初始化/迁移：版本、备份、失败阻断 | `prepareDatabase()`：`user_version` 判定、迁移前备份、`BEGIN IMMEDIATE` 内迁移、迁移后**形状校验**（4 表 + 必备列）、不齐即回滚并 `E_MIGRATION_FAILED`；版本过新 `E_SCHEMA_TOO_NEW`；已是最新版本也校验，结构不全 `E_SCHEMA_INVALID` | `s9` 9 例、`s12` N-3/N-3b |
| ② | 启动编排：身份 → 独占锁 → 恢复 → 就绪 | `startCore()` 固定顺序；第二实例 `E_LOCK_HELD`；PID 明确死亡可立即接管；启动失败释放锁并关连接 | `s9`、`s12` N-4/N-4b |
| ③ | 在线 Provider | `provider.js`：OpenAI 兼容协议、env 密钥、超时（`Promise.race` 兜底）、错误分型 `NO_KEY/TIMEOUT/NETWORK/HTTP/BAD_RESPONSE`；密钥不出现在任何输出 | `s10` 11 例 |
| ④ | 治理与原子写入 | 本地治理（长度、零宽、凭据）；敏感度分级（`detectSensitivity`）→ 云策略；业务行 + 审计 + 终态同事务；拒绝不写业务行 | `s10`、`s12` D1/D-1/D-7/D-8 |
| ⑤ | 确定性检索并用于回复 | 分词（ASCII 词 + 中文二元组）OR 匹配；`buildContext` 按策略脱敏/剔除；`redactHits` 覆盖 `recall` 与 `chat` 返回值 | `s10`、`s11`、`s12` D1-2b |
| ⑥ | CLI 入口 | `scripts/mindcore-cli.mjs`：`init` / `status` / `recall` / `chat` / `quit` | `s11` 8 例 + 手工实跑记录 |
| ⑦ | 跨进程持久化 | 真实子进程：写入 → 退出 → 新进程 `recall` 命中 → 进下一次 `chat` 的 system prompt | `s11` CLI-5 |
| ⑧ | 文档与注册测试 | 本文 + `docs/mindcore-v1-使用说明.md`；`run-all` 自动纳入 `test/mindcore/**` | `run-all` 648 例 |

## 2. 可复跑的验证命令与结果

```
$ node test\run-all.mjs
合计（含 mindcore）：648 通过 / 0 失败
[exit=0]

$ node test\mindcore\s12-v1-review-regressions.test.mjs
合计 18：PASS 18 / FAIL 0
[exit=0]

$ node test\independent\core-contract.test.mjs
结果：384 通过 / 2 失败
[exit=1]        ← 2 条为既有问题，见 §4

$ node scripts\agent-guard.mjs
agent-guard: PASS（无改动文件）
[exit=0]

$ node scripts\agent-guard.mjs --all
agent-guard: FAIL —— 42 项违规（343 个文件）
[exit=1]        ← 41 条历史 docs + 1 条 --all 结构性触发，非本批引入
```

真实 CLI 实跑（`%TEMP%` 隔离库）：

```
$ node scripts\mindcore-cli.mjs init      → initialised {...schemaVersion:1, identity:<uuid>}  [exit=0]
$ node scripts\mindcore-cli.mjs status    → 同一 identity、lock.acquired=true、keyPresent=false  [exit=0]
$ node scripts\mindcore-cli.mjs chat 在吗 → 模型不可用 E_PROVIDER_NO_KEY                    [exit=3]
$ node scripts\mindcore-cli.mjs quit      → bye                                            [exit=0]
```

## 3. L2 五项验收门槛

| 门槛 | 状态 | 依据 |
|---|---|---|
| 闭环（写入→退出→新进程检索→进 prompt） | 通过 | 真实子进程 + 本地 HTTP 端点抓到 system 内容 |
| 幂等（同操作不产生重复业务结果） | 通过 | 同 `operationId` 第二次 `duplicate`、业务行 1 条 |
| 原子性（任一写入失败不留部分成功） | 通过 | 审计失败 / 业务失败 → 业务行 0、终态 `pending` |
| 锁顺序（未取锁不恢复） | 通过 | 被拒实例不改动 pending；取锁后恢复 |
| 迁移（新建/升级/备份/失败阻断） | 通过 | 新库、v0 升级、畸形库阻断且版本不推进 |

## 3.5 已声明的简化（首版有意偏离 v4.1/v4.2，需裁决方知晓）

| 设计项 | 首版实现 | 差异性质 |
|---|---|---|
| 检索排序（v4.1 BM25 查询内 relevance） | 分词命中数 DESC → `updated_at` DESC → `id` ASC | **简化**：关键词命中数排序，非 BM25；平局可重复 |
| 锁自动心跳（v4.2 周期续期） | 提供 `heartbeat()`，**无后台定时器**；心跳仅在调用时续期 | **简化**：长驻进程需调用方自行续期 |
| 锁 key 名（v4.2 `core:writer_lock`） | `mc:lock:writer` | **命名差异**：语义相同，键名不同 |
| OS 级 PID 复用探测 | 用 `process.kill(pid,0)` + boot id；PID 存活但实例不匹配时**保守拒绝** | **简化**：不做 PID 复用判别，只做保守拒绝 |
| 非 Linux boot id | `os.uptime()` 反推、10 分钟分桶 | **近似**：非内核原生 boot_id |



> **统一入口不放全绿**：`node test\run-all.mjs` 当前为 **5787 通过 / 6 失败 / 5 套件未统计**，退出码 1。
> 失败**用例**标识与基线逐条对照见 [mindcore-v1-失败用例对照.md](mindcore-v1-失败用例对照.md)。
>
> **正确口径（已按证据边界收窄）**：按**已解析的失败标识**对照，当前报告的 112 条失败与基线 `e15ffe8` **同组**，`core-contract` 的两条为基线的**真子集**。
> 该对照脚本只读取子进程输出中的 `✗` 行并另记退出码/超时，**不能**证明整个测试体系无任何新增异常，故**不写作"已独立证明全量无新增失败"**。
> 因此本交付**不能称"全量测试通过"**；准确表述是"Mind Core 专项套件（s9–s12、selftest）全绿；A 级套件存在 112 条按标识与基线同组的失败用例"。

## 4. 已知未解决项（不阻断闭环）

> **本节状态随修复变化，以下为当前真实状态**：F-6 已由 F-04 约束校验部分覆盖；F-10 已修；A 级测试已纳入 `run-all`。

| 编号 | 等级 | 内容 | 影响 |
|---|---|---|---|
| F-5 | 中低 | chat 级治理拒绝不写 `operation_keys`，`writeMemory` 级写 `rejected` | 两条路径语义不一致，不影响数据正确性 |
| F-6 | 中低 | `validateSchema` 只覆盖 4 张表 10 列，且自身无判据 | 删 `memory_fts` 等仍能启动 |
| F-9 | 低 | DDL 默认 `sensitivity='personal'` vs 应用默认 `'normal'` | 直接用 SQL 插入时档位不同 |
| F-10 | 低 | `index.js` 能力声明仍写 `migration`/`provider` 未实现（实际已实现） | 对外描述过期 |
| — | 低 | `test/independent/**`（25 个 A 级文件）不在 `run-all` | 覆盖缺口 |
| — | 低 | `core-contract` 死 import 哨兵把展开语法当属性访问（误报） | 必跑命令常态红 |
| — | 低 | `agent-guard --all` 结构性红灯 | 不能当门禁用 |

## 5. 未验证范围（必须声明）

| 项 | 说明 |
|---|---|
| **真实厂商模型** | **未调用**。环境无 `MINDCORE_API_KEY`/`OPENAI_API_KEY`，且无外网。`chat` 路径仅用**本地 OpenAI 兼容端点**验证过协议与出网 body |
| 真实多进程竞态 | 只验证了持锁互斥与并发 `init`，未做长事务 / WAL 压力 |
| 平台标识 | Windows 无 `/proc/.../boot_id`，回落为 `uptime-bucket-10min` |
| 历史审计链兼容 | 只验证新链 `verify`，未构造旧格式/断链 |
| 2A+ 能力 | 嵌入、FTS、删除七步、审批票等未覆盖 |
| `core/` 旧代码 | 57 个既有文件未审、未跑其出网面 |

## 6. 结论口径

- 八项功能均已实现，且有可复跑判据；
- L2 五项门槛连续多轮独立核验确认通过；
- **不能宣称"首版验收通过"**，因为：
  1. 真实厂商模型从未调用（外部阻断）；
  2. 上表第 4、5 节仍有未解决项与未验证范围。

是否需要验收、以何种条件验收，由裁决方决定；本分支保持未合并状态。
