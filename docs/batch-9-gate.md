# 第 9 批门禁记录（§6.2 五锁 × 四闸 + §8.1 COG + §8.2 LEARN）

日期：2026-11-09
判定依据：独立 A 级判据全绿 + 独立变异检验"**真漏项 = 0**"、`invalid = 0`、判据哈希未变。

状态：**已过门禁**（v46：批 9 **13/13 = 100%**）

## 一、这批补的是什么（上一轮审核的三处成片空白之三）

| 审核缺口 | 补成什么样 |
|---|---|
| §6.2 五锁 × 四闸 **零实现零判据**，且 `locks.kind` 被换成文档外枚举（审核 **G-08 / D-10**） | `next/core/locks.js` + `schema.sql` 的 `CHECK` |
| §8.1 COG / §8.2 LEARN **整节 DDL only**（审核 §8） | `next/core/cog.js` + `next/core/learn.js` |

## 二、实现要点

### §6.2（`locks.js`）
- `LOCK_KINDS` 恰好五种；**文档外一律拒绝**（登记 ≠ 第六种锁语义）
- `LOCK_SPECS` 5 条：`layers` 逐条来自 §3.4；`params` 必须是 §11 真实路径
- `DIM_LOCKS` 19 维：**15 clamp / 2 ratchet / 2 freeze**（与 `LOCK_SPECS.dims` 一一对应）
- `applyLock`：HARD/ANCHOR/freeze **拒绝但 no-op 放行**；clamp **截断后放行**；ratchet 反向拒绝且**方向未登记也拒绝**
- `GATE_ORDER` 唯一顺序 `syntax → consistency → budget → approval`；**首个失败短路**；**缺闸不得兜底**；旗标不得影响执行
- `changeConstitution`：人工（human/user/admin）+ 令牌（`verifyToken` 必须返回 true）+ 非空理由；成功 `constitution` **单行** version+1，`persona_versions` **恰好一行**（`reason` 可检索）；失败零副作用

### §8.1（`cog.js`）
- 无证据信念只能 `hypothesis`；`renderBelief` **带"我猜"**
- `horizonOf(dueAt, nowMs)`：≤1 天 `now` / ≤7 `week` / ≤30 `month` / 更长 `long`
- 目标关闭必须留 `closed_at` + `close_evidence`；**二次关闭不得改写首次结果**
- 同 `plan_scope` 只允许一个 active；归档前检查未完成步骤 → **迁移或告警**，不得静默丢失
- 决策必须记录 `basedOn` 与 `excluded`（缺一即抛）

### §8.2（`learn.js`）
- 8 段管线：`feedback → candidate → conflict_check → sandbox_replay → approval → commit → observe_7d → rollback_if_degraded`
- 20 段分层抽 **8/5/4/3**，同一候选同种子同结果；**池不足必抛**、不得复用凑数
- 退化四判据：`>5pp` / `taboo +1 及以上` / 边界通过数下降 / diff 超阈值（**实现显式声明 0.15**）
- 观察期 **7 天**内触发即回滚；**期内不允许同类变更叠加提交**（抛 `VERSION_CONFLICT`）；第 8 天不再回滚
- 学习层级 6 行逐行取自文档；**核心价值与安全 = 不允许自动修改**（带票也不放行）
- 技能：**≥3 次**踩坑才固化；回滚退到上一版且保留历史行

### DDL 修正（审核 D-10 的验收点）
- `locks.kind TEXT NOT NULL CHECK (kind IN ('HARD','ANCHOR','clamp','ratchet','freeze'))`
- `goals.horizon TEXT NOT NULL CHECK (horizon IN ('now','week','month','long'))`
- `persona_versions` 加 `reason TEXT`
- 新增 §8.2 留痕表：`learnings` / `learning_observations` / `learning_rollbacks` / `stumbles`（均登记进 `TABLE_LEDGER` 的 `logical:false` 与 `EXTRA_TABLES`）

## 三、变异检验（v46）

```
批 9：13/13 = 100%
L9-01 DDL CHECK 删掉 · L9-03 缺闸不再拒绝 · L9-04 去掉"只能人工" · L9-05 去掉令牌校验
L9-06 clamp 失效 · L9-07 ratchet 双向放行 · L9-08 >5pp 改 >=5pp · L9-11 taboo >=1 改 >1
L9-09 days>7 改 >70（第 8 天仍回滚）· L9-10 技能 n<3 改 n<1
G9-01 信念恒 supported · G9-02 永不带"我猜" · G9-03 同 scope 多 active
```

## 四、本批最重要的两条方法论

35. **“崩溃红”不算覆盖**：判据在跑到断言前抛异常 → 只能证明“坏了”，**不能证明“被检查到了”**。
    `L9-01`（删 DDL CHECK → 建表失败 → 整套崩）就是典型；需补**不依赖建表成功**的断言（读 `schema.sql` 文本或 `PRAGMA sql`）。
36. **变异体的 `batch` / `file` 字段与针脚一样重要**：`E8-01a` 因 `batch` 写成 8 → 跑的是不含 `recallAtK` 的判据 → **恒绿**。
    这类错误比漏项更难发现，因为**绿得毫无破绽**。

## 五、已知边界

| 项 | 说明 |
|---|---|
| 4 条“崩溃红”（`L9-01`/`L9-03`/`L9-05`/`G9-03`） | 已要求判据作者补“不依赖建表成功”的断言 |
| `SECTION_OWNERSHIP` 的 §8.1/§8.2 归属批仍写 7 | 事实应为 9；改动需 `core-contract` 把 `MAX_BATCH` 提到 9。**只影响归属列，不影响行为断言** |
| `learn.js` 的 `sample20` 在无池时按候选合成 20 段 | 文档未规定合成规则；判据只要求“20 段、分层、可复现、来自候选自身” |
