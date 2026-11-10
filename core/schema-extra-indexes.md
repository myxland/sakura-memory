# 索引选择（人读说明）

> **本文件不含表格**：机器校验以 `next/core/registry.js` 的 `INDEX_OWN` 为准。

当前登记（1 项）：

- `memories.content_hash` → **普通索引（非 UNIQUE）**。文档 §5.2 要求"同 content_hash → 合并"，
  UNIQUE 会让第二条插入直接失败，把合并变成报错。

理由与章节见 `registry.js` 的 `INDEX_OWN`。
