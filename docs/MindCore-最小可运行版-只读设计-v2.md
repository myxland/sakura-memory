# Mind Core MVS 设计 v2（基于实际 schema 核查）

状态：**只读设计，零源码改动**。v1 保留。
核查依据：`core/schema.sql`（**48 张表**，实测）。

---

## 0. v1 五处修正与核查结论

| # | v1 问题 | v2 处理 |
|---|---|---|
| P0-1 | "不新增表"与身份/审计需求冲突 | **实测 schema 后重新映射**：4 类逻辑实体中 3 类已有可靠表，仅**幂等键**需新增 1 张表（§1） |
| P0-2 | M1 阻断项被断言为唯一 | 拆为 **M1-A（Node 入口）/ M1-B（宿主 manifest）**，M1-B 标 `[待核]` |
| P0-3 | 原始/结构化记忆边界不清 | 明确 **原始 = `memories`（content/quote/detail）**，**结构化 = `facts`**，§3 |
| P0-4 | 事务边界与去重规则缺失 | 保守策略 + 事务包含审计 + **`operationId` 幂等**，§4 |
| P0-5 | 审计范围与 append-only 仅口头 | 覆盖 5 类操作；`audit_logs` **已有 hash 链**，§5 |

---

## 1. P0-1：schema 实测与表映射

### 1.1 四类逻辑实体的落点（**已核查**）

| 逻辑实体 | 现有承载 | 结论 |
|---|---|---|
| **Identity** | `memories.owner_user_id`、`project_id`、`scope_type/scope_id`、`state_kv(k,v)` | ✅ **复用**，无需新表 |
| **Audit** | `audit_logs(id, at, action, target_type, target_id, actor, detail≤512, prev_hash, hash)` + `access_log(memory_id, actor, access_source, query, channel, at)` | ✅ **复用**，**已具备哈希链**（技术性防篡改，非口头要求） |
| **Memory lifecycle** | `memories.status`（含 CHECK）、`needs_review`、`quarantine`、`memory_events(kind ∈ created/reinforced/corrected/status/restored/history_complete)` | ✅ **复用** |
| **Provider invocation** | 无专用表；`audit_logs` 可承载（`action='provider.call'`） | ⚠️ **MVS 复用 audit_logs**（紧凑编码），专用表推迟 |
| **幂等键** | **无任何现有字段**（`memories` 58 列无 idempotency） | ❌ **需新增 1 张表** |

### 1.2 唯一新增表（逐项说明）

```sql
CREATE TABLE operation_keys (
  operation_id TEXT PRIMARY KEY,      -- 调用方提供（或由 workspace+turn+序号派生）
  scope_type   TEXT NOT NULL,         -- 与 memories.scope_type 对齐
  scope_id     TEXT,
  created_at   TEXT NOT NULL,         -- UTC ISO
  result_ref   TEXT                   -- 产出记忆 id / 审计 id
);
CREATE INDEX idx_operation_keys_scope ON operation_keys(scope_type, scope_id);
```

| 字段 | 用途 | 约束 |
|---|---|---|
| `operation_id` | 幂等主键 | PK，重复请求返回 `result_ref`，**不重复写记忆** |
| `scope_*` | 作用域校验 | 与 `memories` 一致，防跨域命中 |
| `result_ref` | 重放结果 | 允许 `null`（失败请求也登记，防重试风暴） |

**迁移**：`CREATE TABLE IF NOT EXISTS` + `operation_keys` 版本号写入 `state_kv('schema_version')`。
**不新增其他表**；若实施中发现 `audit_logs.detail ≤512` 不足以记录 provider 元数据，**暂停报告**，不擅自加表。

### 1.3 关键复用的硬前提

- `audit_logs.hash/prev_hash` 已存在 → **审计链必须真正计算并写入**，否则形同虚设（验收项 A5 要求验证链完整性）；
- `[待核]` 现有代码是否存在 UPDATE/DELETE `audit_logs` 的路径 —— 若有，MVS 需在访问层禁止。

---

## 2. P0-2：M1 拆分为两个独立验收

| 编号 | 条件 | 状态 |
|---|---|---|
| **M1-A** | Node.js 包入口可导入，`describe()` 返回完整能力清单 | 可实现（`index.js` 缺失，先补） |
| **M1-B** | 目标宿主识别 manifest 并成功加载 | **`[待核]`** —— manifest 格式未在仓内定义，**不得默认可完成** |

### 2.1 `describe()` 契约（固定、不依赖实时 LLM）

```js
describe() → {
  coreVersion: '1.0.0',
  interfaceVersion: 'mindcore/1',
  capabilities: {
    storage:  { read: true, write: true, fts: true, vector: false },
    retrieval:{ keyword: true, timeWindow: true, vector: false },
    identity: { persistent: true, multiAgent: true },
    provider: { id: 'null', model: null, extract: 'unsupported', summarize: 'unsupported', embed: 'unsupported' },
    evaluation: { threeState: 'optional', contradiction: 'unavailable' },
  },
  degraded: { global: false, reasons: [] },
}
```

**禁止**：`describe()` 内发起网络调用或读实时配置。

---

## 3. P0-3：原始记忆 vs 结构化记忆

| 类型 | 表 | 作用 | 不可变规则 |
|---|---|---|---|
| **原始记忆** | `memories`（`content`/`quote`/`detail`） | 记录"发生过什么" | `quote` **永不改写**；抽取失败也必须写入（`extractionStatus='pending'`） |
| **结构化记忆** | `facts`（既有表）+ `memories.fact_key` | 抽取出的 主体-属性-值 | **可重算**：重新抽取 → 新增/替换 `facts`，**不得改 `memories.content/quote`** |
| 证据 | `memory_sources`（`session_id/turn_id/speaker/quote_ref`） | 溯源 | 只增不改 |
| 演进 | `memories.supersedes_memory_id` | 替代关系 | 只在新记录上写，不改旧记录 |

**原则**：抽取错误 → **重跑抽取**，不修改原始证据。

---

## 4. P0-4：写入事务边界（保守策略）

### 4.1 规则

| # | 规则 |
|---|---|
| W1 | **原始记忆不合并、不覆盖** |
| W2 | 结构化记忆（`facts`）允许近似并存，**各自保留 `memory_id` 来源** |
| W3 | 不确定是否重复 → **保留两条** + `needs_review=1` |
| W4 | 冲突 → **不覆盖旧值**，写 `memory_conflicts` + `memory_conflict_items` |
| W5 | 记忆主体 + 证据引用 + 状态变更 + 审计记录 **同一事务** |
| W6 | 事务失败 → **整体回滚**（不留"有证据无主体"） |
| W7 | 审计写入失败 → **业务失败关闭**（见 §5.3） |
| W8 | 重复 `operationId` → 返回既有 `result_ref`，**不新增记忆** |

### 4.2 去重依据（保守）

```
仅当 以下全部相同 才视为"疑似重复"（仍不自动合并）：
  fact_key 相同 ∧ value 相同 ∧ occurred_at 落在同一 local_date ∧ scope 相同
→ 标记 needs_review=1，两条都保留
```

**第一版不做自动合并**（merge 需人工/后续授权）。

---

## 5. P0-5：审计覆盖与保证

### 5.1 覆盖矩阵（`audit_logs.action`）

| 操作 | action | 关键字段 |
|---|---|---|
| 写入 | `memory.write` | target_id、actor、detail{degraded, extractionStatus} |
| 检索 | `memory.search` | detail{query, filters, hitCount} + `access_log` |
| 删除 | `memory.delete` | detail{mode:'soft', reason} |
| 上下文装配 | `context.assemble`（`outbox.type` 已有 `context.assembled`） | detail{usedIds, trimmedIds, reason} |
| Provider 调用 | `provider.call` | detail{providerId, modelId, operationId, resultStatus, errorCode} |

### 5.2 技术保证

- `audit_logs` 已有 `prev_hash`/`hash` → **必须计算链**，验收校验连续性；
- 访问层**禁止** UPDATE / DELETE `audit_logs`（`[待核]` 现有代码路径）；
- 时间：**UTC 存储**；同时保留 `occurred_at`（事件发生）与 `at`（记录时间）**两个语义**，不可混用。

### 5.3 失败关闭策略

| 场景 | 行为 |
|---|---|
| 审计写失败 + 写入记忆 | **回滚整个事务**（失败关闭） |
| 审计写失败 + 纯读操作 | 允许继续，但在返回中标记 `degraded.reasons=['audit_write_failed']` |

### 5.4 敏感数据

`detail` **禁止**写入 API 密钥、完整请求体、用户敏感原文（只写哈希或引用 id）。

---

## 6. 接口细节四项

### 6.1 `degraded` 三处分离

```js
operation: { degraded: bool, degradedReasons: [] }        // 本次操作
memory:    { extractionStatus: 'done'|'pending'|'unsupported'|'failed',
             evaluationStatus: 'done'|'skipped'|'failed' } // 单条记忆，长期属性
```

**禁止**：用单条记忆的 `degraded` 表示"系统没有 LLM"。

### 6.2 Provider 调用契约

```js
interface LlmProvider {
  id: string          // 'null' | 'openai' | ...
  model: string|null
  extractPropositions(text, { operationId, timeoutMs }) → { status:'ok'|'unsupported'|'error', data, errorCode }
  summarize(items, { operationId, timeoutMs })          → { status:'ok'|'unsupported'|'error', data, errorCode }
  embed(text, { operationId, timeoutMs })               → { status:'ok'|'unsupported'|'error', vector|null, errorCode }
}
```

- `providerId` / `modelId` / `operationId` / `resultStatus` / `errorCode` **全部写审计**；
- **`NullProvider` 必须返回 `status:'unsupported'`**，**不得**伪装成功（如返回空数组冒充"抽取完成"）。

### 6.3 检索评分（可执行）

```
relevance: 0..1（FTS rank 归一化；无 FTS 命中则 0）
recency   = exp(-λ * Δdays)，Δdays = (refNow - occurred_at)/86400000，λ = 0.02（默认，约 35 天半衰）
importance: 0..1（memories.importance，缺省 0.5）
score = round6(relevance^1.0 * recency^0.5 * (0.5 + 0.5*importance))
排序：score desc → occurred_at desc → id asc（**确定性打破平局**）
```

**身份核心豁免**：`memory_type='identity'` 或 `pinned=1` 的记忆**不参与时间衰减**（`recency=1`），
否则长期身份记忆会因久远而永远进不了上下文。

参数（`λ`、权重、`refNow`）**记入审计**；相同输入 + 相同 `refNow` → **相同排序**。

### 6.4 DLCM 最小装配（明确标注）

> **MVS 仅实现 DLCM 的最小装配路径，不代表 L0–L6 七层结构已全部实现。**

装配顺序（固定）：身份核心（必含）→ 当前会话 → 近期记忆 → 长期检索 → 未决矛盾标记。
裁剪：超上限时按 §6.3 排序**从尾部裁**，裁剪项写 `context.assemble` 审计。
中期概览、时间锚点、完整层级更新 → 后续。

---

## 7. 三个提前确认的问题

### 7.1 身份隔离在数据访问层强制

- 所有读写经 `dal.*(scope)`，**DAL 强制拼 `scope_type/scope_id` 条件**；
- 宿主**不得**直接执行无作用域 SQL（MVS 只暴露 DAL，不暴露裸 db）；
- `(owner_user_id, project_id, scope_type, scope_id)` 组合加唯一性/非空约束（具体索引随实施定）；
- 一个用户可多 agent；**换 Provider 不产生新身份**。

### 7.2 迁移、幂等、并发

| 项 | 规定 |
|---|---|
| schema 版本 | `state_kv('schema_version')`，启动时校验 |
| 迁移 | 顺序执行、幂等；**迁移失败 → 禁止写入**（只读启动或直接拒绝启动） |
| 并发 | SQLite `PRAGMA journal_mode=WAL`（已存在）+ `busy_timeout`（已有）+ **单写者队列** |
| 幂等 | `operationId` → `operation_keys`（§1.2） |
| 损坏 | 迁移中断：事务内 DDL 回滚；库损坏：**不自动重建**，报错并保留原文件 |

### 7.3 M7 分层验收

| 层级 | 内容 |
|---|---|
| **M7-A** | `NullProvider` 可运行，全流程离线（保存/检索/装配/身份） |
| **M7-B** | 至少一个云端 Provider 可正常调用 |
| **M7-C** | 换 Provider 后身份、记忆、证据引用、历史审计**全部不变** |
| **M7-D** | Provider 超时/异常 → 降级可预测，**本地已存数据仍可用** |

---

## 8. 第一版范围（交付 vs 暂缓）

| 模块 | 必须交付 | 暂缓 |
|---|---|---|
| 入口与宿主 | 包入口 + manifest | 多宿主兼容 |
| 身份 | 本地持久化 + 作用域隔离 | 多设备同步 |
| 存储 | 原始记忆 / `facts` / 证据引用 | 自动归并 |
| 检索 | 关键词 + 时间窗 + 确定性排序 | 向量优化 |
| Provider | 接口 + NullProvider + ≥1 云端适配器 | 多供应商路由 |
| DLCM | 身份/会话/近期/长期装配 | 完整 L0–L6 |
| 治理 | 权限、软删除、审计链、失败可追溯 | 多级权限 |
| 判定 | 三态**可选**接入 | 切片 D |
| 自主能力 | **不纳入** | 全部 |

**原则**：降级必须真实可用，但**不得伪装成完整认知能力**。

---

## 9. 验收操作化

| 编号 | 验收 | 判据 |
|---|---|---|
| A1a | M1-A 包入口 | `node -e "import('./index.js')"` 成功，`describe()` 字段齐全 |
| A1b | M1-B 宿主加载 | **`[待核]`**，manifest 规范确认后补 |
| A2 | 写入→检索闭环 | 写 3 条 → 检索命中 ≥2，含时间过滤 |
| A3 | 重启身份稳定 | 关库重开，身份三元组不变 |
| A4 | 幂等 | 同 `operationId` 两次 → 记忆数不变，`result_ref` 相同 |
| A5 | 审计链完整 | 连续 `prev_hash` 校验通过；5 类 action 均出现 |
| A6 | 降级显式 | 无 LLM / 无 embed / 判据缺失 → `degraded` 与 `extractionStatus` 正确，**不伪装成功** |
| A7 | 上下文可复现 | 同输入 + 同 `refNow` → 装配结果一致（含裁剪） |
| A8 | 冲突不覆盖 | 冲突写入后旧值仍在，`memory_conflicts` 有记录 |
| A9 | M7-A/C/D | 见 §7.3 |

**门槛**：A1a、A2–A9 全通过；A1b 待核不阻断 MVS 内部验收，但**阻断"宿主可用"声明**。

---

## 10. 风险（更新）

| # | 风险 | 状态 |
|---|---|---|
| R1 | `index.js` 缺失 | **已核实**，M1-A 阻断 |
| R2 | 宿主 manifest 规范未知 | `[待核]`，M1-B 阻断 |
| R3 | `audit_logs.detail ≤512` 可能不足 | 实施时验证，不足则暂停报告 |
| R4 | 现有代码是否有改审计的路径 | `[待核]` |
| R5 | `λ`/权重未校准 | 初值固定并记审计，后续校准 |
| R6 | 会话时区未接入判据 | 影响三态与窗口，MVS 可 `evaluationStatus='skipped'` |
| R7 | 命题抽取不属于 MVS | 切片 D 依赖，接口预留 |

---

## 11. 本次未做

未改源码；未建表（`operation_keys` 待授权）；未定 manifest 格式；未选 provider；未做性能/并发压测。
