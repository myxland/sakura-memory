# 枚举取值自设（人读说明）

> **本文件不含表格**：机器校验以 `next/core/registry.js` 的 `ENUM_OWN` 为准。
>
> 为什么删掉表格：v6 变异检验证明，散文表格会长期漂移——
> 把"UNIQUE"改成"普通索引"、把"可空"改成"NOT NULL"，只要检查器不解析它，就永远发现不了。
> 现在改由 `registry.js` 结构化登记 + `schema.sql` 的 `【实现自设】` 标注双向绑定。

当前登记（5 项）：`deletion_jobs.status`、`approval_requests.status`、`outbox.status`、
`traits.kind`、`persons.stage`。

每项的取值集合、文档已定义的子集、所在章节与理由，见 `registry.js` 的 `ENUM_OWN`。

## 文档外多出的列（清单形式，便于人读与解析；权威仍是 registry.js）

`context_snapshots`（§7.4）：

- `session_id` — 快照与会话关联
- `created_at` — 快照自身时间
- `text` — 组装出的正文（body_hash 是它的哈希）
- `total_budget` — 本次生效的总预算

`memories`（§4.2 / §5.7）：

- `r_strength` — 库内兼容列，与 `memory_strength` 由同表 CHECK 强制相等
- `created_at` — 衰减与生命周期锚点
- `updated_at` — 行修改时间
- `dormant_since` — dormant→archived 的 90 天起点
