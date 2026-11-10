# 列约束自设（人读说明）

> **本文件不含表格**：机器校验以 `next/core/registry.js` 的 `CONSTRAINT_OWN` 为准，
> 且 `schema.sql` 对应列带 `【实现自设·约束】` 标注，两者双向绑定。

当前登记（3 项）：

- `memory_relations.relation` → `NOT NULL`（文档未规定可空性）
- `audit_logs.detail` → `length <= 512`（文档只要求"审计不得成为隐藏正文存储"）
- `memories.half_life_days` → `> 0`（文档未规定下界；H ≤ 0 会让衰减变成增强）

取值、章节与理由见 `registry.js` 的 `CONSTRAINT_OWN`。
