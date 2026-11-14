# Mind Core 首版 · 系统级测试记录

**模式**：真实厂商 deepseek-flash
**执行时间**：2026-11-14T04:50:43.401Z

**结果**：7 / 8 通过

## S1 多轮对话：三次独立调用都能拿到答复且逐轮累积记忆 → 通过

- `chat1` = `"reply: 你好小林！记住了：你叫小林，养了一只叫团子的猫。以后聊天我会记得这些信息。有什么想聊的随时说～"`
- `chat1Exit` = `0`
- `chat2` = `"reply: 抱歉，我的记忆里只记得你叫小林、养了一只叫团子的猫，但没有记录过团子喜欢吃什么。你可以告诉我，我帮你记下来"`
- `chat2Exit` = `0`
- `chat3` = `"reply: 好的，我记下了：你平时喝龙井茶。以后涉及茶饮推荐时，我可以优先考虑龙井。"`
- `chat3Exit` = `0`

## S2 重启后检索：新进程能检索到此前写入的记忆 → 通过

- `recallCat` = `true`
- `recallTea` = `true`
- `exit1` = `0`
- `exit2` = `0`

## S3 敏感信息：凭据类不落库/不外泄；住址片段被遮盖而事实保留 → 通过

- `credentialChatExit` = `0`
- `addressChatExit` = `0`
- `recallHasSecret` = `false`
- `recallHasRedacted` = `true`
- `recallKeepsFact` = `true`
- `recallSnippet` = `"recall {\"query\":\"普洱\",\"hits\":[{\"id\":\"mem-a493bd36-db2a-457f-8bca-422263a3611d\",\"gist\":\"用户说：我［已脱敏］，喜欢喝普洱\",\"detail\":\"用户说：我［已脱敏］，喜欢喝普洱\",\"sensitivity\":\"personal\",\"updatedAt\":\"2026-11-14T04:50:40.976Z\",\"hit"`

## S4 失败恢复：逾期 pending 在取得锁后被判 failed(crash_recovery) → 通过

- `statusExit` = `0`
- `opRow` = `"{\"status\":\"failed\",\"error_code\":\"crash_recovery\"}"`

## S5 并发启动（全新库触发并发迁移）：无无法解释的失败，库完好且迁移到 v1 → 未通过

- `succeeded` = `3`
- `domainCoded` = `0`
- `rawBusyCode` = `0`
- `unexplained` = `["错误：[E_SCHEMA_INVALID] 数据库结构不完整（缺关键约束 [operation_keys.status CHECK; operation_keys succeede","错误：[E_TX_NESTED] 检测到嵌套事务：该连接已有未结束的事务，拒绝再次开启（外层事务保持原状）"]`
- `codes` = `[0,0,1,1,0]`
- `integrity` = `"ok"`
- `identities` = `1`
- `version` = `1`

## S6 WAL 未 checkpoint 的旧库：迁移备份必须含已提交数据 → 通过

- `walFiles` = `["w.db","w.db-shm","w.db-wal"]`
- `backupBytes` = `552960`
- `backupRows` = `1`
- `ok` = `true`

## S7 审计篡改：事后修改 detail 必须被 verify 检出 → 通过

- `result` = `{"before":true,"afterOk":false,"reason":"self_hash_mismatch"}`

## S8 Provider 异常矩阵：五类错误都必须可判别 → 通过

- `noKey` = `"E_PROVIDER_NO_KEY"`
- `http401` = `"E_PROVIDER_HTTP"`
- `badShape` = `"E_PROVIDER_BAD_RESPONSE"`
- `timeout` = `"E_PROVIDER_TIMEOUT"`
- `bodyHang` = `"E_PROVIDER_TIMEOUT"`

## 覆盖边界（未覆盖项）

- S5 覆盖的是并发启动/迁移（`init`），不是长期并发写入者；长事务与写压力未测。
- 未覆盖：写事务执行中强杀（WAL 回滚行为）、审计链历史/断链兼容、非 Windows 平台 boot id、`core/` 既有 2A+ 代码。
- 脱敏是片段规则匹配：未命中已知格式的隐私内容仍可能未被遮盖，不能据此认定任意隐私内容均可识别。
- 敏感度识别是启发式：可能漏判（未遮盖）或过度脱敏（把普通内容判为 personal）。
- F-5（chat 级拒绝不写幂等行）、F-6（`validateSchema` 覆盖窄）为已知遗留，本次未修。
