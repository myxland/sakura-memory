# 表级台账（人读说明）

> **本文件不含表格**：机器校验以 `next/core/registry.js` 的 `TABLE_LEDGER` 与 `EXTRA_TABLES` 为准。

口径（数字均可在 `registry.js` 里机器核对）：

- 逻辑目录 **43** 张（§4.3 逐项计数），其中 ★（MVP）**29** 张
- 文档外新增 **2** 张：`memory_events`、`outbox`（`EXTRA_TABLES`，需回写 §4.3）
- 本版 DDL 建表 **45** 张 = 43 + 2
- §4.1 的"实现统计 64"指**旧运行库**真实表数，与本版不同义，已单独标注、尚未对账

列级差异（文档未逐字要求的列）见 `registry.js` 的 `COLUMN_EXTRA_OWN`。
