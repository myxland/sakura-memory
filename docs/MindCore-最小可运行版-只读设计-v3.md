# Mind Core MVS 设计 v3（实施基线候选）

状态：**只读设计，零源码改动**。v1 / v2 保留评审历史。
本稿只修订既有契约，**不新增功能模块**。

---

## 0. 本轮修订映射

| # | 评审项 | v3 处理 |
|---|---|---|
| **M1** | `operation_keys` 作用域主键 + 幂等状态机 | §1：联合主键 + 5 态幂等状态机 |
| **M2** | 身份持久化与 `agentId` | §2：`resolveIdentity` 契约 + `state_kv` 命名空间 |
| **M3** | 审计哈希链算法与并发 | §3：`H_i = SHA256(Canonical(A_i) ‖ H_{i-1})` + genesis + 单写者串行 |
| **M4** | 审计失败策略与 A5 一致 | §4：按操作分级 + A5 拆三项指标 |
| S5 | 原始记忆不可变的技术保障 | §5：DAL 层禁改 + `[待核]` 现有接口核查 |
| S6 | `extractionStatus` / `evaluationStatus` 落点 | §6：**实测二者均不存在**，给出最小列方案 |
| S7 | `facts` 修正与版本 | §7：追加式修正 + `supersedes_fact_id` |
| S8 | FTS 归一化与未来时间边界 | §8：`relevance` 归一化 + `Δdays = max(0, …)` |
| S9 | `describe()` 三段分离 | §9：capabilities / runtime / health |
| S10 | M7-B 漏进验收门槛 | §10：A9a–A9d 全部纳入 |
| 范围 | 三种交付状态 | §11：Core 可运行 / Plugin 可加载 / 产品可测试 |

---

## 1. 幂等：作用域主键 + 状态机（M1）

### 1.1 表结构（采纳方案 B：联合主键）

```sql
CREATE TABLE operation_keys (
  scope_type    TEXT NOT NULL,
  scope_id      TEXT NOT NULL,          -- 见 §1.2：NULL 归一，不允许真 NULL
  operation_id  TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending','succeeded','rejected','failed')),
  result_ref    TEXT,                   -- 成功时指向产出记忆 id
  error_code    TEXT,                   -- 失败/拒绝时给原因
  created_at    TEXT NOT NULL,          -- UTC
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (scope_type, scope_id, operation_id)
);
CREATE INDEX idx_operation_keys_status ON operation_keys(status, updated_at);
```

### 1.2 NULL 作用域处理（不依赖 SQLite 复合 UNIQUE 的 NULL 语义）

**规定**：`scope_id` **不得为 NULL**；全局作用域用固定哨兵值 `'__global__'`。
→ 联合主键天然具备作用域隔离，A 域 `op-001` 与 B 域 `op-001` **互不冲突**。

### 1.3 幂等状态机（解决"登记失败 = 事务回滚"矛盾）

```
         ┌──────────── 业务校验失败（事务前） ────────────┐
         │                                              ▼
[新请求] ──► pending ──(事务成功提交)──► succeeded      rejected（终态，不重试）
                │
                ├──(DB 事务失败/审计失败 → 整体回滚)──► 记录不残留，允许安全重试
                │
                └──(提交后确认失败)──► failed（终态，带 error_code）
```

| 阶段 | 处理 | `operation_keys` 是否留痕 |
|---|---|---|
| 业务校验失败（未开事务） | 独立短事务写 `rejected` | ✅ 留痕 |
| DB 事务失败 / 审计失败导致回滚 | **整体回滚** | ❌ **不残留**（与 M4 一致） |
| 已提交后再次请求（同 key + `succeeded`） | 直接返回 `result_ref`，不重复写 | ✅ 读已有 |
| `pending` 未完成时重入 | 拒绝并发（见 §3.4 单写者串行） | ✅ 返回 `pending` 状态 |

**关键**：`result_ref = null` **必须**结合 `status` 解读——`pending`（未完成）≠ `failed`（已失败）。

---

## 2. 身份契约（M2）

### 2.1 `resolveIdentity`

```js
resolveIdentity({ userId, agentId?, workspaceId? }) → {
  userId, agentId, workspaceId, createdAt, providerIndependent: true
}
```

| # | 要求 | 实现 |
|---|---|---|
| 1 | 首次创建并持久化 | 写 `state_kv` |
| 2 | 后续启动**读取已有**，不重建 | 先读后建（幂等） |
| 3 | **Provider 变化不产生新身份** | 身份记录**不含 provider 字段**（结构性保证，非约定） |
| 4 | 会话清空不重置 | 身份存库，与 session 无关 |
| 5 | 唯一性可验证 | 见 §2.2 |

### 2.2 `state_kv` 命名空间与并发

| 键 | 值 | 约束 |
|---|---|---|
| `identity:v1:user:<userId>` | JSON{userId, createdAt} | 主键天然唯一 |
| `identity:v1:agent:<userId>:<agentId>` | JSON{agentId, userId, createdAt, workspaceIds[]} | 同上 |
| `identity:v1:workspace:<workspaceId>` | JSON{workspaceId, ownerUserId, createdAt, visibility:'shared'｜'isolated'} | 同上 |
| `schema_version` | 版本号 | 迁移用 |

- **一个用户多 agent**：`agent:<userId>:<agentId>` 允许多键；
- **agent 恢复**：启动读键，缺失则按首次规则创建；**同一 `(userId, agentId)` 永不生成第二个**；
- **并发**：写身份走同一单写者队列（§3.4），`INSERT OR IGNORE` + 读回校验。

### 2.3 共享 / 隔离

`workspace.visibility`：
- `shared` → 同用户多 agent 共读；
- `isolated` → 仅创建者 agent 可读（DAL 强制附加 agentId 条件）。

---

## 3. 审计哈希链（M3）

### 3.1 哈希契约

```
A_i      = { id, at, action, target_type, target_id, actor, detail }
Canonical(A_i) = JSON 且**键按字典序**、无多余空白、UTF-8、null 显式写出
GENESIS  = '0000000000000000000000000000000000000000000000000000000000000000'
H_i      = SHA256( Canonial(A_i) ‖ H_{i-1} )        // 十六进制小写
第一条：H_1 = SHA256(Canonical(A_1) ‖ GENESIS)
```

`id` 用 `AUTOINCREMENT`（单调）→ 链顺序 = `id` 顺序。

### 3.2 检测能力（明确边界）

| 攻击 | 可检出 |
|---|---|
| 修改某条内容 | ✅ 该条 `hash` 不匹配 |
| 删除中间记录 | ✅ 后继 `prev_hash` 断链 |
| 插入伪造记录 | ✅ 断链 |
| 重排 | ✅ 断链 |
| **重写整条链**（有写权限者） | ❌ **不可检出** |

→ 定位为**可验证的追加式审计链**，**不得**宣称"不可篡改"。

### 3.3 验证接口

```js
verifyAuditChain(db, { fromId = null, toId = null }) → {
  ok: boolean, checked: number, firstBrokenId: number|null, reason: 'hash_mismatch'|'link_broken'|null
}
```
**必须校验整条链**，不是只看最新一条。

### 3.4 并发（与单写者队列共用串行化）

```
读 H_{i-1} → 计算 H_i → INSERT  —— 必须在**同一串行写事务**内
```
禁止：先查末条哈希、事务外计算、再插入（会并发拿到同一前序哈希）。
**审计写入与业务写入共用同一队列**，不得各用一套。

---

## 4. 审计失败策略（M4）

### 4.1 分级（修正 §5.3 与 §5.1/A5 的不一致）

| 操作 | 审计失败策略 | 是否计入审计覆盖率 |
|---|---|---|
| 写入 / 删除 / 身份变更 | **失败关闭**（事务回滚） | 计入（回滚则业务也失败，一致性成立） |
| 敏感记忆检索（`sensitivity='sensitive'`） | **失败关闭** | 计入 |
| 普通检索 | 允许降级，返回 `audit_degraded: true` | **不计入**（分母排除） |
| Provider 结果记录 | 失败必须显式上报 `provider_audit_failed` | 计入 |
| 上下文装配 | 使用与裁剪结果**必须可审计**，否则**不得声称完整审计** | 计入 |

### 4.2 A5 拆为三个指标

| 指标 | 定义 | 门槛 |
|---|---|---|
| **A5a 业务审计覆盖率** | 应审计操作中成功留痕比例（排除允许降级的普通检索） | 100% |
| **A5b 审计链结构完整率** | `verifyAuditChain` 通过比例 | 100% |
| **A5c 审计写入失败率** | 失败次数 / 总写入次数 | 记录并上报，不设门槛（信息项） |

---

## 5. 原始记忆不可变（S5）

| # | 技术保障 |
|---|---|
| I1 | DAL **不导出** `updateMemoryContent` / `updateQuote` 之类接口 |
| I2 | 若底层表被直接 UPDATE `content`/`quote` → DAL 在写入前比对 `content_hash`，不一致则**拒绝** |
| I3 | `memory_sources` 只暴露 `insert` / `select`，**无 update/delete** |
| I4 | 重跑抽取只能写 `facts` 与 `memory_events`，**不得**触碰 `memories.content/quote` |
| I5 | 原始记忆纠错 → **新增修正记录**（`memories.supersedes_memory_id`） |
| I6 | `[待核]` 现有 `memories` 状态变更接口是否会连带改 `content` —— 实施前必须核查 |

---

## 6. 抽取/判定状态的持久化落点（S6）

**实测结论**：`core/schema.sql` 中 **`extraction`、`degraded`、`operation` 均无匹配字段**；只有 `evaluation_runs` 表（跑批评估，不是单条状态）。

→ 接口定义不能引用不存在的列。方案：

| 字段 | 落点 | 说明 |
|---|---|---|
| `extractionStatus` | **新增最小列** `memories.extraction_status TEXT CHECK(...)`，默认 `'pending'` | 若不新增列，则必须用 `memory_events` 的最新事件推导（成本高、易错） |
| `evaluationStatus` | **新增最小列** `memories.evaluation_status TEXT CHECK(...)`，默认 `'skipped'` | 同上 |
| `degradedReasons` | **不落单条记忆**，属 `operation.*`，只进审计 | 与 M4 一致 |

**为何必须持久化**：`pending` 只放内存 → 进程重启后**无法知道哪些原始记忆尚未抽取**，无法补偿。

**替代方案（若禁止加列）**：用 `memory_events.kind='created'` + `payload` 记录状态迁移，读取时推导 —— 但需接受查询成本与一致性风险。**建议加列。**

---

## 7. `facts` 修正与历史（S7）

**禁止**物理覆盖。改为**追加式修正**：

```sql
-- 新增最小列（若 facts 无对应字段）
ALTER TABLE facts ADD COLUMN supersedes_fact_id TEXT;
ALTER TABLE facts ADD COLUMN status TEXT NOT NULL DEFAULT 'current';  -- current | superseded
```

| 规则 | 内容 |
|---|---|
| F1 | 重跑抽取 → **新增** fact 行，`supersedes_fact_id` 指向旧行 |
| F2 | 旧行 `status='superseded'`，**不删除** |
| F3 | 所有 fact 行保留 `memory_id`（来源原始记忆） |
| F4 | "当前有效事实" = `status='current'` |
| F5 | 不做完整版本系统（V1 只保留一跳修正链） |

---

## 8. 检索公式边界（S8）

### 8.1 relevance 归一化（FTS5）

FTS5 的 `bm25()` 返回值**越小越相关**且无上界。归一化：

```
r_raw = bm25(memory_fts)        // <=0 常见
relevance = clamp( 1 / (1 + max(0, -r_raw)), 0, 1 )
无 FTS 命中 → relevance = 0
```
**规定**：归一化公式固定；同参数同查询 → 同 relevance（可复现）。

### 8.2 时间边界

```
Δdays = max(0, (refNow - occurred_at) / 86400000)     // 未来时间 → 0
recency = exp(-λ * Δdays)                             // ∈ (0,1]
```
`occurred_at` 缺失 → **不当作最新**：`recency = 0.5`（中性）+ 计入 `time_unknown` 审计标记，并按 §8.3 降级排序。

### 8.3 排序

```
score = round6( relevance * recency^0.5 * (0.5 + 0.5*importance) )
身份核心（memory_type='identity' 或 pinned=1）：recency = 1（豁免衰减）
排序：score desc → occurred_at desc（缺失排后） → id asc
```

---

## 9. `describe()` 三段分离（S9）

```js
{
  capabilities: {             // 产品**支持**什么（静态，不依赖实时配置）
    storage: {...}, retrieval: {...}, identity: {...}, provider: ['null','openai'], evaluation: {...},
  },
  runtime: {                  // 当前**实际启用**什么
    provider: { id: 'null', model: null, extract: 'unsupported', summarize: 'unsupported', embed: 'unsupported' },
    dbPath, schemaVersion,
  },
  health: {                   // 当前**是否正常**
    ok: true, degraded: true, degradedReasons: ['provider_extract_unsupported'], auditWriteFailRate: 0,
  },
}
```

**解决语义混淆**：只有 `NullProvider` 时——`capabilities.provider` 含 `openai`（产品支持），`runtime.provider.extract='unsupported'`（当前不可用），`health.degraded=true`（真实降级）。

---

## 10. 验收门槛（含 M7-B，S10）

| 编号 | 内容 | 门槛 |
|---|---|---|
| A1a | M1-A 包入口 + `describe()` 三段 | ✅ 必过 |
| A1b | M1-B 宿主加载 | `[待核]`，不阻断 Core 验收 |
| A2 | 写入→检索闭环 | ✅ |
| A3 | 重启身份稳定 | ✅ |
| A4 | 幂等（同 `operationId` 两次） | ✅ |
| A5a/b/c | 审计覆盖率 / 链完整率 / 失败率 | ✅ / ✅ / 记录 |
| A6 | 降级显式 | ✅ |
| A7 | 上下文可复现 | ✅ |
| A8 | 冲突不覆盖 | ✅ |
| **A9a** | M7-A NullProvider 离线闭环 | ✅ |
| **A9b** | **M7-B 至少一个云端 Provider 可用** | ✅ **纳入门槛** |
| **A9c** | M7-C 换 Provider 数据不变 | ✅ |
| **A9d** | M7-D 异常降级可预测 | ✅ |

**最终门槛**：A1a、A2–A8、**A9a–A9d 全部通过**。
→ 修正 v2 遗漏：**不会出现"验收全过但第一版无云端认知能力"**。

---

## 11. 三种交付状态（不得混称）

| 状态 | 含义 | 达成条件 |
|---|---|---|
| **Core 可运行** | 不依赖宿主，独立完成身份/存储/检索/审计 | A1a、A2–A8、A9a |
| **Plugin 可加载** | 目标宿主成功加载 | **A1b**（manifest 规范确认） |
| **产品可测试** | 经真实宿主完成持续对话 + 记忆写入 + 检索 + 重启恢复 | Plugin 可加载 + 端到端用例 |

**规定**：M1-B 未完成时，**只能**声明"Core 可运行"，**不得**声明"产品已进入应用测试"。

---

## 12. 保留的最高优先级约束

1. `audit_logs.detail ≤512` 是**真实 schema 限制**；不足时**暂停报告**，**不得截断审计内容**换取通过；
2. 云端 LLM 负责认知、本地负责身份与治理 —— 架构硬约束不变；
3. 降级必须真实可用，但**不得伪装成完整认知能力**；
4. `[待核]` 项（现有 DAL/审计/身份/生命周期实现、`memories` 状态接口是否改 `content`）必须在实施开始时核查，**不得以设计假设替代**。

---

## 13. 本次未做

未改源码；未建表/加列（§1/§6/§7 的表与列均待授权）；未定 manifest 格式；未选 provider；未做性能与并发压测。
