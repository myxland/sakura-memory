> **历史基线文档（2026-11 归档）**：本文件是第一批实施时的设计基线原件，逐字保留以备追溯。
> 其中关于是否满足要求**的结论**属于当时的判断，**未经本仓库现行判据复核对**；
> 现行状态见 `docs/mindcore-v1-总报告.md`。

# Mind Core MVS v4.1（实施基线候选 · 有限订正）

状态：**只读设计，零源码改动**。v4 保留。
本稿只关闭 3 个 P0 + 顺手订正非阻断项。**不新增模块、不重开已关闭方向。**

---

## P0-1：幂等状态机（终态语义 + 恢复判定）

### 1.1 终态与重试（消除"终态又可重试"的矛盾）

| 状态 | 终态 | 同 `operationId` 重入 | 需要重新执行时 |
|---|---|---|---|
| `succeeded` | 是 | 返回原 `result_ref` | 用**新** `operationId` |
| `rejected` | 是 | 返回原拒绝 + `error_code` | 用**新** `operationId` |
| `failed` | 是 | 返回原失败 + `error_code` | 用**新** `operationId` |
| `pending` | 否 | 按 §1.3 处理 | — |

**规则一句话**：**一个 `operationId` 只对应一次执行结论，永不改写。**
→ 删除 v4 中"failed 允许同 key 重试"的错误表述。

### 1.2 `succeeded` 的 `result_ref` 用真实 SQL 约束

```sql
CREATE TABLE operation_keys (
  scope_type   TEXT NOT NULL,
  scope_id     TEXT NOT NULL,                 -- 全局作用域用 '__global__'，禁止真 NULL
  operation_id TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('pending','succeeded','rejected','failed')),
  result_ref   TEXT,
  error_code   TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (scope_type, scope_id, operation_id),
  CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0))
);
```

### 1.3 恢复判定（**删除 v4 的 R2/R3 推断**）

v4 用"`result_ref` 存在 / 有 `memory.write` 审计"来补判 `succeeded` —— **您的反驳成立**：
三者同处一个业务事务，提交则三者同时生效、回滚则同时回滚，**不可能出现 pending 与已提交业务并存**。
用单条审计反推成功，等于绕过原子性。

**正确的恢复流程**：

```
Core 启动
  ↓
① 确认上一实例已退出（进程锁 state_kv('core:writer_lock') 无持有者）
  ↓
② 取 status='pending' 且超窗口（默认 30s）的记录
  ↓
③ 检查业务原子性：该 operationId 对应的业务结果是否存在
   （通过 operation_keys.scope + 业务侧幂等写入键比对，**不靠审计反推**）
  ├─ 无业务结果  → 事务未提交 → 标 failed(error_code='crash_recovery')
  └─ 有业务结果  → **原子性异常**
                   → 标 'failed'(error_code='atomicity_violation')
                   → 写 audit_logs(action='integrity.anomaly')
                   → **进入人工核查队列**（不自动认定成功）
```

**关键**：发现"pending + 已提交业务"并存时，**不自动修复**，因为它意味着事务边界被破坏，需要人判断。

### 1.4 进程锁（恢复前提）

`state_kv('core:writer_lock') = { pid, bootedAt, heartbeatAt }`；启动时若锁存在且心跳新鲜 → **拒绝启动**（避免双实例恢复）。

---

## P0-2：A5 指标口径（固定分母）

| 指标 | 口径 | 门槛 |
|---|---|---|
| **A5a** 业务审计覆盖率 | **已成功提交**的应审计业务操作中，存在对应审计记录的比例 | **100%** |
| **A5b** 链结构完整率 | `verifyAuditChain().ok` | **100%** |
| **A5c** 审计写入失败率 | 失败次数 / **所有审计写入尝试** | 记录并上报 |

### 2.1 业务回滚的操作

| 项 | 处理 |
|---|---|
| 是否进 A5a 分母 | **否**（事务回滚，审计与业务同时消失，本就无记录） |
| 是否进 A5c | **是**（记入尝试与失败） |
| 运行时错误统计 | **是** |

### 2.2 禁止项

**不得**通过排除"审计失败但业务成功"的操作来美化 A5a —— 那类操作**恰恰是 A5a 的失败样本**（业务已提交却无审计）。

---

## P0-3：审计链检测边界（补尾部截断）

| 攻击 | 可检出 |
|---|---|
| 修改某条记录 | ✅ |
| 删除**中间**记录 | ✅（后继 `prev_hash` 断链） |
| 插入伪造记录 | ✅ |
| 重排记录 | ✅ |
| **删除最后若干条记录** | **❌ 不保证**（无后继可暴露断链） |
| **重写整条链** | ❌ |

**声明**：MVS 提供**可验证的追加式审计链**；**尾部截断检测需外部可信检查点/锚定，不在 MVS 范围。**

---

## 非阻断订正（一并写入）

| # | 位置 | 订正 |
|---|---|---|
| N1 | §5 relevance | **相同 bm25 → 相同 relevance**；再按 `id` 升序打破排序平局 |
| N2 | §5 末位 0 分 | 明确为**查询内相对排名分**；不作为绝对相关性对外解释 |
| N3 | §7 回填 | 仅当 `memory_events.kind ∈ {'created','corrected'}` 且 `payload` 含抽取完成标记 → 回填 `done`；否则 `unknown` |
| N4 | §7 迁移 | `extraction_status` 与 `evaluation_status` **各自独立**迁移表（不共用） |
| N5 | §8 唯一索引 | `CREATE UNIQUE INDEX ... ON facts(fact_key, scope_type, COALESCE(scope_id,'__global__')) WHERE status='current'` —— **部分唯一索引 + COALESCE 处理 NULL** |
| N6 | §8 外键 | 每个连接必须 `PRAGMA foreign_keys = ON`（SQLite 默认关闭，非全局） |
| N7 | §9 身份装配 | 身份/`pinned` 记忆**直接装配**，但仍受**上下文预算**约束，裁剪走同一**确定性**规则并记审计 |
| N8 | §9 `refNow:last` | 写入时机 = 每次成功装配后；来源 = 调用方显式 `refNow`；值随 `context.assemble` 审计一同持久化 |
| N9 | §11 A9b 第 5 条 | 订正为：**原有审计记录不可修改**；换 Provider 后**允许并应当追加**新的 `provider.call` 审计 |

---

## 已关闭（不再讨论）

三态交付（Core/Plugin/产品测试） · 云端认知+本地治理 · Provider 不参与身份生成 · 原始记忆与 facts 分离 · NullProvider 显式 `unsupported` · 完整/局部验证分离 · 不宣称不可篡改 · 不可变三层边界 · FTS 查询内排名归一化 · 身份记忆独立装配 · A9a–A9d 入门槛 · A9b 真实认知任务验收。

（关闭 = 方向不再争论，**不代表已经实现，也不代表测试结果**。）

---

## 下一步（两个关口）

| 关口 | 内容 | 交付物 |
|---|---|---|
| **一** | 本稿（v4.1）评审 | 实施基线候选 |
| **二** | 实施前核查 + 独立授权 | **实施任务书**：新增表/列/索引/触发器清单、文件范围、验收用例、回滚方式 |

核查六项（全部要实际证据，不得以设计假设替代）：

1. 对照 `schema.sql` 核实表/列/约束/索引
2. 实际 DAL 的原始记忆、审计、身份写入路径
3. `audit_logs` 是否存在 UPDATE/DELETE 路径
4. `state_kv` 能否承载身份命名空间 + 进程锁
5. 宿主 manifest 契约
6. 云端 Provider 接口与真实调用条件
