# Mind Core MVS 设计 v4（实施基线候选 · 有限修订）

状态：**只读设计，零源码改动**。v1–v3 保留。
本稿只修订既有契约，**不新增功能模块、不扩大 MVS 范围**。

---

## 0. 修订映射

| 编号 | 评审项 | 位置 |
|---|---|---|
| **M1** | 幂等状态数、pending 崩溃恢复、提交结果不确定 | §1 |
| **M2** | 审计链完整验证 vs 局部验证 | §2 |
| **M3** | A5a/A5c 分母与统计来源 | §3 |
| **M4** | 原始记忆不可变的层级边界 | §4 |
| **M5** | FTS5 relevance 方向错误 | §5 |
| S1 | 默认 agentId、workspace 创建者 | §6 |
| S2 | 旧记录状态迁移 | §7 |
| S3 | facts 逻辑状态语义 | §8 |
| S4 | 身份记忆独立装配、缺失时间规则 | §9 |
| S5 | capabilities 准入标准 | §10 |
| S6 | A9b 最低验收标准 | §11 |

---

## 1. M1：幂等（**四态** + 两阶段 + 崩溃恢复）

### 1.1 订正：状态是 **4 个**，不是 5 个

v3 标题写"五态"属笔误。最终状态集：

```sql
status TEXT NOT NULL CHECK (status IN ('pending','succeeded','rejected','failed'))
```

| 状态 | 含义 | 终态 |
|---|---|---|
| `pending` | 已登记，业务事务未确认 | 否（可由恢复流程推进） |
| `succeeded` | 业务事务**已提交**，`result_ref` 有效 | 是 |
| `rejected` | 业务校验失败，未开业务事务 | 是 |
| `failed` | **业务事务已回滚**（确定失败） | 是 |

### 1.2 两阶段（解决 pending 可见性与崩溃残留）

| 阶段 | 内容 | 事务 |
|---|---|---|
| **阶段一** | 原子登记 `pending`（`INSERT OR IGNORE`） | **独立短事务，立即提交** |
| **阶段二** | 写记忆 + 证据 + 审计，并 `UPDATE status='succeeded'` | **一个业务事务** |

**关键语义**：

- 阶段一提交后，其他连接**能看到** `pending` → 重入可识别；
- 阶段二提交时，**记忆写入与 `succeeded` 原子同时生效** → 不存在"记忆已写但 key 仍 pending"的持久状态；
- 阶段二失败 → 回滚业务事务；`pending` 记录按 §1.4 恢复规则处理。

### 1.3 提交结果不确定（最重要的一条）

> **若阶段二已提交但调用方未收到响应，绝不可判为 `failed` 并重写。**

规则：

| 重入时观察到的状态 | 处理 |
|---|---|
| `succeeded` | **直接返回** `result_ref`，不写任何东西 |
| `rejected` / `failed` | 返回该终态与 `error_code`，不重试 |
| `pending` 且 `updated_at` 在**超时窗口内**（默认 30s） | 返回 `in_progress`，不重复执行 |
| `pending` 且**已超时** | 进入 §1.4 恢复判定 |

`failed` 的判定依据**只能是**：业务事务明确回滚（异常或审计失败），且事务已确认未提交。
**禁止**用"没收到响应"推断失败。

### 1.4 崩溃恢复

```js
recoverPendingOperations(db, { olderThanMs = 30000 }) → {
  resumed: n, markedFailed: n, stillPending: n
}
```

| 步骤 | 判定 |
|---|---|
| R1 | 取 `status='pending'` 且 `updated_at < now - olderThanMs` |
| R2 | **检查 `result_ref` 是否已存在且可指向真实记忆** → 存在则补写 `succeeded`（事务其实已提交） |
| R3 | 否则检查该 `operation_id` 的审计是否存在 `memory.write` 记录 → 存在则补 `succeeded` |
| R4 | 两者都不存在 → 标 `failed(error_code='crash_recovery')`，**允许调用方用同 key 重试** |

**启动时执行**（仅 Core 启动路径），结果写审计。

### 1.5 `result_ref` 语义

`result_ref = null` 只允许出现在 `pending` / `rejected` / `failed`；`succeeded` 时**必须非空**（约束 + 校验）。

---

## 2. M2：审计链验证接口拆分

### 2.1 完整验证（唯一可用于"链完整"声明）

```js
verifyAuditChain(db) → {
  ok: boolean, checked: number, firstBrokenId: number|null,
  reason: 'hash_mismatch' | 'link_broken' | null
}
```

**必须从 genesis 开始**，逐条重算 `H_i = SHA256(Canonical(A_i) ‖ H_{i-1})`。
**无 `fromId`/`toId` 参数** —— 完整验证不接受局部范围。

### 2.2 局部验证（单独接口，不得用于完整性结论）

```js
verifyAuditSegment(db, { fromId, toId, expectedPreviousHash }) → { ok, checked, firstBrokenId, reason }
```

- **`expectedPreviousHash` 必填**：调用方须提供可信锚点（通常是片段前一条的 `hash`）；
- 不提供锚点 → 只能证明"片段内部连续"，**不得**据此声称属于真实完整链。

### 2.3 链顺序与时间

| 项 | 规定 |
|---|---|
| 链顺序 | **以 `id`（AUTOINCREMENT）为准** |
| `at` | 业务审计时间，**不参与**链顺序 |
| 同一 `at` 多条 | 不影响链正确性 |
| 写入 | 全部经同一串行写事务（与业务写入共用） |

（v3 的 `Canonial` 拼写错误已更正为 `Canonical`。）

### 2.4 多进程约束（补充）

> **进程内单写者队列 ≠ 数据库层单写者。**

| 部署形态 | 保障 |
|---|---|
| 单进程 | 进程内队列足够 |
| **多进程 / 多实例** | 必须依赖：`BEGIN IMMEDIATE` 事务锁 + 唯一约束 + `busy_timeout`；**队列无法跨进程互斥** |

**MVS 明确只支持单写者进程**；多进程支持属后续范围，若强行多进程则**审计链可能断链**（已在风险中登记）。

---

## 3. M3：A5 统计口径（拆开数据来源）

| 指标 | 定义 | 数据来源 | 门槛 |
|---|---|---|---|
| **A5a 业务审计覆盖率** | 应审计且业务成功的操作中，有对应审计记录的比例 | **业务结果表**（`memories`/`deletion_jobs`/身份键）**对照** `audit_logs` | 100% |
| **A5b 链结构完整率** | `verifyAuditChain().ok` 为真 | 完整验证接口 | 100% |
| **A5c 审计写入失败率** | 失败次数 / 尝试次数 | **运行时计数器**（不是查 `audit_logs` —— 审计失败时它写不进去） | 记录并上报 |

### 3.1 A5a 分母固定（防"排除失败操作"作弊）

```
应审计操作集合 = {写入, 删除, 身份变更, 敏感检索, Provider 结果, 上下文装配}
排除项 = {普通检索允许降级者}
```

- 业务失败且已回滚的操作：**计入分母**，若同时有审计记录则计入分子；回滚导致无审计 → **该次不计入 a 分子**，但**计入 c 失败率**；
- **禁止**在计算时排除"审计失败的操作"来维持 100%。

### 3.2 上下文装配的最小可追溯

必须记录：**使用的记忆 id 列表**、**裁剪的 id 列表**、裁剪原因、`refNow`、参数（λ/权重）。
**禁止**把敏感原文写入 `detail`。

---

## 4. M4：原始记忆不可变的层级边界

| 层 | 措施 | 能力边界 |
|---|---|---|
| **接口层** | DAL **不导出** `updateContent` / `updateQuote` | 防误用 |
| **应用层** | 写入前比对 `content_hash`；不一致拒绝 | 只防**经 DAL** 的路径 |
| **数据库层** | 若允许 → `BEFORE UPDATE` 触发器阻止改 `content`/`quote` | 才能真正防直接 SQL |

### 4.1 诚实声明（必须写进文档与交付说明）

> **原始记忆不可变是"应用访问层约束"，若未启用数据库触发器，则不具备抵御直接数据库写入的能力。**

（与审计链"可验证追加式、非不可篡改"的表述保持一致。）

### 4.2 `[待核]` 项

- `content_hash` **是否已存在**：实测 `memories` 有 `content_hash` 列 ✅（v3 已核）；
- 但**是否被正确维护**（写入时计算、比对）→ `[待核]`，实施前核查；
- 触发器是否允许新增 → 纳入迁移授权。

---

## 5. M5：FTS5 relevance（**v3 公式方向错误，已订正**）

### 5.1 错误确认

v3：`relevance = 1/(1+max(0,-bm25))` → bm25 越小（越相关）得分越低。**方向反了。**

### 5.2 v1 采用**查询内排名归一化**（确定性、可复现）

```
按 bm25(memory_fts) 升序排列（FTS5 默认：越小越相关）
N = 命中数，rank 从 1 起（最相关 = 1）

N = 0 → relevance = 0
N = 1 → relevance = 1
N > 1 → relevance = 1 - (rank - 1) / (N - 1)
```

| 性质 | 说明 |
|---|---|
| 最相关 = 1，末位 = 0 | ✅ |
| 确定性 | 同查询 + 同库内容 + 同参数 → 同排序与同分数 |
| **不可跨查询比较** | 仅是**查询内相对排序分**，不得解释为概率或绝对相关性 |
| 保序 | 与 bm25 升序严格一致 |

若要使用数值型单调映射，需另行定义**经测试的单调递减函数**（不在本版）。

---

## 6. S1：身份补充契约

### 6.1 默认 `agentId`

```
resolveIdentity({ userId, agentId?, workspaceId? })
  agentId 缺省 → 'default'
```

| 规则 | 内容 |
|---|---|
| 缺省值 | `'default'`（**不是**随机 UUID） |
| 再调用 | 同 `(userId,'default')` → **同一身份**恢复，不新建 |
| 显式创建新 agent | 调用方必须显式传 `agentId` |
| 重启恢复 | 读 `identity:v1:agent:<userId>:<agentId>`，缺失才创建 |

### 6.2 workspace 记录补创建者

```json
{
  "workspaceId": "...",
  "ownerUserId": "...",
  "creatorAgentId": "...",
  "visibility": "shared" | "isolated",
  "createdAt": "..."
}
```

`isolated` 的读取判定：`scope.creatorAgentId === 当前 agentId`（**不能只比对 user**）。

### 6.3 单一权威来源

| 数据 | 权威 | 派生 |
|---|---|---|
| `identity:v1:workspace:<id>` | ✅ **权威** | — |
| `agent.workspaceIds[]` | ❌ | 可重建索引；不一致时**以 workspace 记录为准**并重建 |

---

## 7. S2：旧记录状态迁移

| 项 | 规定 |
|---|---|
| 新增列默认值 | `extraction_status` 默认 `'unknown'`（**不是** `'pending'`） |
| `evaluation_status` 默认 | `'unknown'` |
| 回填策略 | **一次性迁移**：按 `memory_events` 是否已有抽取事件回填 `done`，否则 `unknown` |
| 为何不用 `pending` | 全量置 `pending` 会在升级后触发**大规模重复抽取** |

### 7.1 枚举与迁移

```
extraction_status ∈ {unknown, pending, done, unsupported, failed}
evaluation_status ∈ {unknown, pending, done, skipped, failed}

合法迁移：
  unknown   → pending | done | unsupported
  pending   → done | failed
  done      →（不变；重抽取新建 fact，不改此列）
  failed    → pending（重试）
```

---

## 8. S3：`facts` 语义订正（**追加新事实 + 旧事实逻辑失效**）

### 8.1 订正 v3 表述

v3 说"追加式修正，禁止物理覆盖"，却又 `UPDATE status='superseded'` —— 自相矛盾。

**正确定义**：

> **新事实追加写入；旧事实仅允许"逻辑状态"变更（`status: current → superseded`），其内容字段（value/unit/…）永不修改。**

采纳您的**方案 A**（逻辑状态更新），不采用纯追加式。

### 8.2 约束

| 项 | 规定 |
|---|---|
| `supersedes_fact_id` | 外键指向 `facts(id)`；可为 NULL |
| 一个旧 fact 被多个新 fact 替代 | **允许**（多源抽取），但 `current` 只能有一个（由 `fact_key + scope` 唯一索引保证） |
| 新旧 `fact_key` / scope | **必须相同**，否则拒绝（防跨属性替代） |
| 修正失败 | 新旧同事务；失败整体回滚，不留半链 |
| 内容字段 | **只读**（DAL 无 update value 接口） |

---

## 9. S4：身份记忆装配与缺失时间

### 9.1 身份记忆**独立装配**（不依赖关键词命中）

```
DLCM 装配顺序（固定）：
  ① 身份核心：memory_type='identity' 或 pinned=1 → **直接进入，不经关键词检索**
  ② 当前会话
  ③ 近期记忆（recency 排序）
  ④ 长期检索（relevance 排序）
  ⑤ 未决矛盾标记
```

**订正 v3**：`recency=1` 只解决衰减，**不解决 relevance=0** —— 所以身份核心必须**绕过检索**直接装配。

### 9.2 缺失 `occurred_at`

| 问题 | 规定 |
|---|---|
| 是否参与时间窗硬过滤 | **不参与**（窗口过滤只作用于有时间的记忆）；但装配时**排在最后** |
| `recency` | 固定 `0.5`（中性） |
| 统计标记 | `time_unknown` 作为**本次 operation 的聚合标记**（计数+id 列表进审计），**不对每条记忆重复写审计** |

### 9.3 `refNow`

**必须由调用方传入并固定**；缺失则**使用库内 `state_kv('refNow:last')`**，仍缺失 → 报错拒绝装配（**禁止隐式用系统当前时间**，否则测试不可复现）。

---

## 10. S5：`capabilities` 准入标准

> **`capabilities` 只列"当前安装版本代码已实现且通过接口测试"的能力。**

| 情形 | capabilities | runtime |
|---|---|---|
| 有 OpenAI 适配器代码 | 列 `'openai'` | 看是否配置密钥 |
| 只有接口设计、无实现 | **不列** | — |
| 已实现但未配密钥 | 列 | `enabled: false` |
| 调用失败 | 不改变 | `health.degraded=true` |

**Provider 调用失败不得从 capabilities 中移除能力**（那是运行状态，不是产品能力）。

---

## 11. S6：A9b 最低验收标准

A9b 通过须**同时**满足：

| # | 标准 |
|---|---|
| 1 | 真实调用至少一个云端 LLM（非 mock） |
| 2 | 完成至少一种**认知任务**（命题抽取或摘要），**结果经本地结构校验** |
| 3 | 超时 / 限流 / 无效响应 → 进入**明确降级路径**（`status='error'` + `error_code`） |
| 4 | **API Key 不进入审计明文**（只记 providerId/modelId/operationId） |
| 5 | 切换 Provider 后：身份、原始记忆、facts、证据、审计记录**全部不变** |
| 6 | 审计中可见 providerId / modelId / resultStatus |

**不通过判据**：仅"HTTP 200"、返回未校验、无降级路径、密钥入审计。

---

## 12. 直接保留（不再讨论）

Core/Plugin/产品测试三态分离 · 云端认知+本地治理 · Provider 不参与身份生成 · 原始记忆与 facts 分离 · NullProvider 返回 `unsupported` · 审计链不宣称不可篡改 · 敏感检索失败关闭 · 普通检索可降级 · `extractionStatus` 持久化 · A9a–A9d 入门槛 · `detail ≤512` 暂停报告 · 不自动重建损坏库 · WAL + 单写者队列（**多进程限制见 §2.4**）。

---

## 13. 本次未做

未改源码；未建表/加列/加触发器（均待授权）；未定 manifest；未选 provider；未做压测。
**v4 通过仅代表可申请实施授权，不代表已授权实施。**
