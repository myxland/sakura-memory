# Mind Core 实施前核查报告 与 实施任务书

状态：**只读核查，零源码改动**。核查基于仓库实际文件（命令与命中位置均记录）。
**未授权实施**；本文件是申请独立授权的依据。

---

## 第一部分：六项核查（实测证据）

### 1. schema 核查

命令：解析 `core/schema.sql`

| 项 | 实测 |
|---|---|
| 表总数 | **48** |
| 触发器 | **4 个**（名字解析失败，`CREATE TRIGGER IF NOT EXISTS` 形态 → `[待核]` 具体名称） |
| 索引 | 17 个 `CREATE INDEX` |
| **`facts` 表** | ✅ **存在**（v2 曾疑不存在，实测存在） |
| 相关表 | `facts`, `self_claims`, `beliefs`, `belief_evidence` |
| `memories` 列数 | **58** |
| `memories` 关键列 | `owner_user_id`, `project_id`, `scope_type`, `scope_id`, `status`, `supersedes_memory_id`, `content_hash`, `fact_key`, `needs_review`, `pinned`, `memory_type`, `sensitivity`, `importance`, `occurred_at`, `valid_from`, `valid_until`, `tz_offset`, `local_date` |
| **缺失列** | `extraction_status`、`evaluation_status`（**确认不存在**） |
| `audit_logs` | `id, at, action, target_type, target_id, actor, detail(CHECK ≤512), prev_hash, hash` |
| `state_kv` | `k PK, v, updated_at` |

### 2. DAL / 写入路径核查

| 发现 | 证据 |
|---|---|
| **无统一 DAL 层** | `core/` 下各模块直接持有 `db` 并 `db.prepare(...)`；无 `dal.js`/repository 抽象 |
| 审计写入点 | `api.js`(3)、`security.js`(2)、`epistemic.js`(1)、`events.js`(1) —— **共 7 处直接 `INSERT INTO audit_logs`** |
| `state_kv` 使用 | `api.js`、`assembly.js`、`dlcm.js`、`emotion.js`、`registry.js` —— **已有基础设施** |

**影响**：设计中的"DAL 强制作用域"需**新建** DAL 层或**改造现有模块**；MVS 第一版建议**新增薄 DAL**，存量模块暂不迁移（避免一次性大改）。

### 3. 审计表变更路径核查

命令：全仓 `(UPDATE|DELETE)\s+(FROM\s+)?audit_logs`

| 结果 | 说明 |
|---|---|
| 生产代码 | ✅ **无 UPDATE/DELETE 命中** |
| 唯一命中 | `test/.../mutation-check.test.mjs:2817` —— 是**测试用字符串**（`replace:` 里的注入样例），非真实执行路径 |

**结论**：审计表追加写入假设**成立**；但**无数据库级保护**（无触发器），需新增触发器或依赖约定。

### 4. `state_kv` 承载能力

| 项 | 实测 |
|---|---|
| 结构 | `k PK, v TEXT, updated_at` —— **单键单值，无命名空间隔离、无并发控制** |
| 现状用途 | 5 个模块已在用（`api/assembly/dlcm/emotion/registry`） |
| 承载身份 | ✅ 可行（键名前缀 `identity:v1:*`） |
| 承载进程锁 | ✅ 可行（键 `core:writer_lock`） |
| 并发 | ❌ **无 CAS/行锁**；须靠 SQLite 事务 + 应用层唯一约束 |

**风险**：既有 5 个模块共用 `state_kv`，加身份/锁键需**避免键冲突**（前缀隔离已覆盖）。

### 5. 宿主 manifest 与入口

| 项 | 实测 |
|---|---|
| `package.json` `main` | `index.js` |
| **`index.js`** | ❌ **不存在** |
| **任何 `*.manifest.json` / `plugin.json`** | ❌ **不存在** |
| 全仓入口文件 | ❌ 无 |

**结论**：**M1-A 与 M1-B 双双阻断**。宿主契约 `[待核]`（仓内无任何 manifest 样本）。

### 6. Provider / LLM

| 项 | 实测 |
|---|---|
| `openai` / `anthropic` / `LlmProvider` / `providerId` | ❌ **全仓 0 命中** |
| 现有认知能力 | 全部为**本地规则/正则**实现（`claims.js` 等） |
| 云端调用条件 | ❌ **完全不存在**（无 SDK 依赖、无密钥管理、无 HTTP 客户端封装） |

**结论**：M7 需**从零新增** Provider 层；A9b（真实云端调用）**无任何现存基础**。

### 7. 额外发现（影响任务书）

| 发现 | 影响 |
|---|---|
| `dlcm.js`、`assembly.js` **已存在** | DLCM 不是从零开始，需先核查其接口再决定复用/新增 |
| 4 个触发器已存在 | 需确认是否已覆盖 `memories.content/quote` 保护 |
| 无 DAL | 作用域强制需新增薄层 |

---

## 第二部分：实施任务书（第一批）

### A. 新增数据库对象（需授权）

| # | 对象 | 类型 | 用途 |
|---|---|---|---|
| D1 | `operation_keys` | 表 | 幂等（v4.1 §1.2 含 `CHECK`） |
| D2 | `operation_keys(status, updated_at)` | 索引 | 恢复扫描 |
| D3 | `memories.extraction_status` | 列 | `{unknown,pending,done,unsupported,failed}`，默认 `unknown` |
| D4 | `memories.evaluation_status` | 列 | `{unknown,pending,done,skipped,failed}`，默认 `unknown` |
| D5 | `facts.supersedes_fact_id` | 列 | 外键 → `facts(id)` |
| D6 | `facts.status` | 列 | `current`/`superseded`，默认 `current` |
| D7 | `facts(fact_key, scope_type, COALESCE(scope_id,'__global__')) WHERE status='current'` | 部分唯一索引 | 当前事实唯一 |
| D8 | `trg_memories_immutable_content` | 触发器 | `BEFORE UPDATE` 阻止改 `content`/`quote` |
| D9 | `trg_audit_logs_no_update` / `_no_delete` | 触发器 | 阻止改删审计（若现有 4 个触发器未覆盖） |

> D8/D9 需先确认现有 4 个触发器用途；若已覆盖则不新增。

### B. 新增代码（需授权）

| # | 文件 | 内容 |
|---|---|---|
| C1 | `index.js` | 包入口 + `describe()`（capabilities/runtime/health 三段） |
| C2 | `core/mindcore/dal.js` | 薄 DAL：作用域强制、原始记忆只读、审计追加 |
| C3 | `core/mindcore/identity.js` | `resolveIdentity` + `state_kv` 命名空间 |
| C4 | `core/mindcore/lock.js` | 进程锁（v4.2 §2–§5） |
| C5 | `core/mindcore/idempotency.js` | 两阶段 + `recoverPendingOperations` |
| C6 | `core/mindcore/audit.js` | 哈希链计算 + `verifyAuditChain` / `verifyAuditSegment` |
| C7 | `core/mindcore/retrieval.js` | FTS + 排名归一化 + 确定性排序 |
| C8 | `core/mindcore/context.js` | DLCM 最小装配（**先核查 `dlcm.js`/`assembly.js` 再定复用/新增**） |
| C9 | `core/mindcore/llm/provider.js` | Provider 接口 + `NullProvider` |
| C10 | `core/mindcore/llm/cloud.js` | ≥1 真实云端适配器（A9b 前提） |
| C11 | `scripts/mindcore-selftest.mjs` | 专项自测 |

### C. 迁移与兼容

| 项 | 方案 |
|---|---|
| 版本 | `state_kv('schema_version')` 由 `'1'` 起 |
| 加列 | `ALTER TABLE ... ADD COLUMN` + 默认值 `'unknown'`（**不回填 pending**） |
| 回填 | 按 `memory_events.kind ∈ {created,corrected}` 判定 `done`，其余留 `unknown` |
| 失败 | **禁止写入启动**（只读或拒绝启动） |
| 回滚 | 加列不可逆 → 回滚方式 = 恢复库备份；**迁移前自动备份** |

### D. 验收用例（第一批）

| 编号 | 用例 |
|---|---|
| T1 | `index.js` 可导入，`describe()` 三段齐全且无网络调用 |
| T2 | 身份 `resolveIdentity` 幂等；重启后三元组不变；缺省 agentId=`'default'` |
| T3 | 进程锁：双实例拒绝；心跳过期 + 无法确认 → 拒绝启动 |
| T4 | 幂等：同 key 二次 → 记忆数不变；`succeeded` 时 `result_ref` 非空（CHECK 生效） |
| T5 | 崩溃恢复：遗留 pending → 无业务结果标 `failed(crash_recovery)`；有业务结果 → `atomicity_violation` + 人工队列 |
| T6 | 审计链：篡改/删除/插入/重排均可检出；尾部截断**声明不可检出** |
| T7 | A5a/b/c 三指标可计算，分母固定 |
| T8 | 检索：`relevance` 单调（最相关=1、末位=0）；相同 bm25 同分 |
| T9 | 上下文装配：身份记忆直接进入且受预算约束；裁剪可复现 |
| T10 | Provider：`NullProvider` 返回 `unsupported`；云端调用有降级路径；密钥不入审计 |

### E. 禁止修改

`test/**`（判据与 fixture）、既有 `scripts/*-selftest.mjs` 的期望值、时间窗口子系统（冻结中）、`docs/` 中已关闭的设计条款。
**新增能力不得改动既有测试预期来适配实现。**

---

## 第三部分：阻断项与建议

| # | 阻断项 | 建议 |
|---|---|---|
| B1 | **无 `index.js`、无 manifest** | 第一批第一件事：补入口；manifest 需宿主规范（`[待核]`） |
| B2 | **无 Provider 基础** | A9b 需真实云端调用；建议先做 `NullProvider` + 一个适配器骨架 |
| B3 | 无 DAL 层 | 新增薄 DAL，**不迁移存量模块** |
| B4 | 现有 4 个触发器用途未知 | 实施第一步确认，避免重复/冲突 |
| B5 | `dlcm.js` / `assembly.js` 已存在 | 先核查再决定 C8 复用或新增 |
| B6 | `facts` 表列结构未详查 | 实施前补一次列级核查（D5–D7 依赖） |

**结论**：六项核查已完成 5 项有实证，1 项（宿主 manifest）**无法在仓内取证**，必须依赖外部规范。
→ 请求进入**独立实施授权**：先批准 **A+B 中的 C1/C2/C3/C4/C5/C6/C11 + D1–D4** 的最小闭环（入口、DAL、身份、锁、幂等、审计、状态列），Provider 与 DLCM 第二批。
