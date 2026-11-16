# Mind Core 首版 · 交付说明与风险清单

**候选**：分支 `mindcore-1a-impl-clean`，HEAD 见 `git rev-parse HEAD`（本文不写死 SHA，避免与后续提交不一致；核验时以报告里写明的 SHA 为准）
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
| ⑧ | 文档与注册测试 | 本文 + `docs/mindcore-v1-使用说明.md`；`run-all` 自动纳入 `test/mindcore/**` | 全仓 `run-all` 的实际数字见 §2.1（当前为仓库根 5833 通过 / 6 失败，含既有基线；Mind Core 11 个套件全绿） |

## 2. 可复跑的验证命令与结果

> **本节的数字以实测为准**（docs/mindcore-v1-验收证据.md 只在生成时点有效，当前落后于 HEAD，不能当作现状依据）（该文件由 scripts/collect-evidence.mjs 在同一次执行中原样记录命令、输出与退出码，并写明生成时刻的 SHA）。
> 手工转写的结果容易与实测不符，因此本节不再内嵌硬编码的通过/失败数字。

### 2.1 全仓回归的**真实**状态（必读，勿据 mindcore 套件全绿推断全仓绿）

| 命令 | 实测结果 | 退出码 | 归因 |
|---|---|---|---|
| `node test/run-all.mjs` | 仓库根 **5833** 通过 / 6 失败 / 5 未统计；同 SHA 克隆约少 2（batch5-assembly 需 models/）（差 2 来自 batch5-assembly 需要 models/ 等目录） | **1** | 见下 |
| `node test/independent/core-contract.test.mjs` | 384 通过 / 2 失败 | **1** | 既有 |
| `node test/mindcore/s12-v1-review-regressions.test.mjs` | 64 通过 / 0 失败 | 0 | 本批改动 |

失败明细（均为**本批改动之前**就存在的项，独立核验在 `4cb9874` 上复跑同样红、失败项逐条一致）：

- `core-contract`：`[防编造枚举] operation_keys.status 无【实现自设】标注`、`[静态哨兵] STRUCT-NO-DEAD-IMPORT claims.js:normalizeContract`
- `batch4-traits` 230/1、`batch6-tristate` 113/2、`rule-layer-R1R3` 43/1
- 未统计 5 个：`batch9-locks`（exit 0 但无标准结果行）、`cross-rule-K1K7` / `X1X8` / `X9X12`（exit 1、无标准结果行）、`mutation-check`（超时 >180s）

这些套件对 `core/mindcore/**` 的引用数为 0，且 `git diff --stat` 显示本批只改动 mindcore 与其测试/工具。
**结论：全仓回归仍为红，Mind Core 的 11 个套件为绿。** 交付时应以此口径陈述，不得写成"验证全绿"。

### 2.2 结构校验的**契约**（唯一的接受判据）

**威胁模型（先定义，再谈强度）**：本校验**只防"程序自己写错/迁移写歪"**，不承诺防"有人手工改写 `sqlite_master` 或提供恶意 DDL 的攻击者"。
在此模型内，`operation_keys` 的关键约束**不再用文本正则判断**——正则总能被"等价但不同"的写法绕开（把 CHECK 写进注释/标识符/生成列/字符串、或用 `OR`/`CASE` 放行）。

现行判据是**与 `core/schema.sql` 的规范建表语句逐字比对**（`normalizeDdl` 去注释、仅对字面量之外折叠大小写、移除全部空白），**并且**用多哨兵探针确认约束真的在拦截。因此：

| 情形 | 结果 |
|---|---|
| 建表语句与 `schema.sql` 一致（注释/大小写/空白差异不算） | 接受 |
| 枚举顺序不同、`length(...) >= 1`、`"status"` 加引号、`NOT (status = 'succeeded')` 等**等价改写** | **拒绝**（fail-closed，这是有意的严格） |
| 把 CHECK 藏进注释 / 引号标识符 / 生成列 / 字符串字面量 | 拒绝 |
| 用 `OR ...`、`CASE WHEN`、`length(status) >= 0` 等放宽条件 | 拒绝 |
| 探针发现某个非法值真的能写入 | 拒绝（即使 DDL 一致） |

**要迁移一个结构不同的库**：改写它的 DDL 使其与 `schema.sql` 完全一致，或用 `prepareDatabase` 的迁移路径重建。上表之外没有任何"等价写法白名单"。

**同源判定的范围（如实）**：

| 表 | 判定方式 | 说明 |
|---|---|---|
| `operation_keys` | 建表语句逐字比对 **+** 多哨兵行为探针 | 两者都通过才算存在 |
| `state_kv` | 建表语句逐字比对（抽不出规范语句时同样 fail-closed） | 该表从不被 `ALTER`，所以可以严格比对；**若将来通过 `ALTER TABLE state_kv ADD COLUMN` 改结构，现存 v1 库会直接 `E_SCHEMA_INVALID`，v0 升级路径给的是 `E_MIGRATION_FAILED`（两者都已实测），必须先改 `schema.sql` 再提供迁移路径** |
| `memories` | 仅列/非空存在性 | 旧库通过 `ALTER` 增列，无法逐字比对 |
| `audit_logs` | 仅列/非空存在性（validator 层） | 同上。**新建库**的 `AUTOINCREMENT` 与 `detail` 的 512 字符 CHECK 由判据 M-11（文本）与 M-13（行为：删行后 rowid 不复用）覆盖；**旧库**这两项属性没有判据。这是已知缺口，未声称已修复 |

**重复定义守卫的覆盖范围（如实）**：只覆盖**四张必备表**（memories / operation_keys / state_kv / audit_logs），其余表的重复定义不拦（validator 也只看这四张）；两条路径（fresh 与升级）都会执行这份自检：`canonicalTableDdl` 对"同一张表定义两次"返回 `null`，两处会因此阻断：
① `applySchema` 的 fresh 分支（对**四张表**逐一自检，见 `assertNoDuplicateDefinitions`）；
② 升级分支按表取规范语句时。
两条路径都已由 **M-9**（四张表 × fresh/upgrade，且断言诱饵本身语法合法、不留带诱饵列的残库）覆盖。
其中 `state_kv` 与 `operation_keys` 另有 validator 的逐字比对兜底，删除守卫仍会失败——这两张表上的守卫属**冗余防御**；`memories` 与 `audit_logs` 没有逐字比对，守卫是唯一防线（M-9 只对这两张表断言"失败必须来自守卫文案"）。
守卫扫描会跳过注释与字符串，避免"注释里提到同名建表"被当成重复定义——由 **M-12** 覆盖。

**库名限定**：`CREATE TABLE main.memories (...)`、`"main"."memories"`、`[main].[memories]`、`main . memories` 均被接受；规范化时会剥掉库名限定，因为 `sqlite_master` 会丢掉未加引号的 `main.`。

**表名大小写**：`sqlite_master` 查询与 DDL 比对均为大小写敏感（BINARY）。表名/列名写成 `State_Kv`、`Gist` 这类大小写不同的形态会被判为不合规——这是**有意保持一致**的口径，避免"存在性不敏感、比对敏感"造成误导性错误信息。

### 2.2.1 验收口径（本项目实际使用的判定规则）

一条能力算"已验收"，必须同时满足：

1. **有命令、有原始输出、有退出码**（R1）；
2. **删掉该实现后，至少一条判据变红**——否则它要么不可观测（必须删除或写进"已知限制"），要么缺判据；
3. **判据本身不许只看源码文本**：文本断言必须配行为断言，否则会被注释/字符串/改名绕过；
4. **文档里写下的数字必须是当场实测**，且注明环境差异（仓库根 vs 克隆）。

### 2.3 门禁工具的实际约束力（如实）

`node scripts/agent-guard.mjs` 在**干净工作树**上只输出“无改动文件”并 PASS——它校验的是“本次改动是否越界”，不是全仓合规。`--all` 模式会报出 42 条历史违规（与本批改动无关）。
因此：**不要把它当成“仓库合规”的证明**，它只能证明“这批改动没越界”。`run-all` 与 `core-contract` 的红见 §2.1，两者都是既有基线。

### 2.4 更正记录

- 提交 `070d68d` 的说明里写"旧过滤器把 null 在未超时的情况下排除"，**极性写反了**：旧代码 `(x.printedCount === null ? !x.timedOut : …)` 实际是"null 且未超时 → 计入"，漏掉的是**超时截断**那一支。代码行为结论不变（新版两态都计入），此处更正叙述。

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
| 检索排序（v4.1 BM25 查询内 relevance） | 分词命中数 DESC → `updated_at` DESC → `id` ASC | **简化（设计偏离）**：关键词命中数排序，**不是 FTS5/BM25**；平局可重复 |
| 锁自动心跳（v4.2 周期续期） | 运行时**自带后台心跳**：`HEARTBEAT_INTERVAL_MS = 5000`，`startCore` 内 `setInterval` 续期（`unref`，`close()` 清理）；另有 `heartbeat()` 供手动续期、`heartbeatInfo()` 供诊断 | **已对齐 v4.2**（第 3 轮审批后修正；此前无后台定时器） |
| 锁 key 名（v4.2 `core:writer_lock`） | `LOCK_KEY = 'core:writer_lock'`；TTL = 3 × 心跳 = 15000ms | **已对齐 v4.2**（第 3 轮审批后修正；此前为 `mc:lock:writer`） |
| OS 级 PID 复用探测 | 用 `process.kill(pid,0)` + boot id；PID 存活但实例不匹配时**保守拒绝** | **简化**：不做 PID 复用判别，只做保守拒绝 |
| 非 Linux boot id | `os.uptime()` 反推、**秒级**取整，返回 `verifiable:false`；**仅当 `verifiable:true`（Linux kernel `boot_id`）时**，boot id 差异才作为接管证据 | **受限**：非 Linux 上无法证明"换了启动周期"，只能保守拒绝接管并报原因 |
| 敏感档审批闸（v4.1 `confirm` 需审批） | **首版无审批闸**：`sensitive`（→`confirm`）与 `restricted`（→`deny`）一律**不外发**（不进 prompt、不进 recall 输出） | **简化**：以"不外发"替代"待审批"，宁可不用也不外泄 |


> **锁写入语义（第 3 轮审批后补）**：`acquire` / `takeoverIfExpired` 均为**显式 CAS**——
> `UPDATE state_kv SET v=? WHERE k=? AND v=<读到的旧原文>`，`changes !== 1` 即 `cas_conflict`，
> 不会覆盖他人刚写入的持有者。仅靠 `BEGIN IMMEDIATE` 串行化不再作为正确性依据。


> **统一入口不放全绿**：`node test\run-all.mjs` 的具体数字以 `docs/mindcore-v1-验收证据.md` 当次记录为准（实测形态：6 条失败、5 个套件无标准结果行，退出码 1）。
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
| F-6 | 中低 | `validateSchema` 覆盖 4 张表共 30 列（memories 10 / operation_keys 8 / audit_logs 9 / state_kv 3），且自身无判据 | 删 `memory_fts` 等仍能启动 |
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
