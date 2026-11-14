# Mind Core 首版 · 系统级测试记录

**模式**：真实厂商 deepseek-flash
**执行时间**：2026-11-14T05:08:37.732Z

**结果**：8 / 8 通过

## S1 多轮对话：三次独立调用都能拿到答复且逐轮累积记忆 → 通过

- `chat1` = `"(node:61684) ExperimentalWarning: SQLite is an experimental "`
- `chat1Exit` = `0`
- `chat2` = `"(node:17280) ExperimentalWarning: SQLite is an experimental "`
- `chat2Exit` = `0`
- `chat3` = `"(node:66876) ExperimentalWarning: SQLite is an experimental "`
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
- `recallSnippet` = `"recall {\"query\":\"普洱\",\"hits\":[{\"id\":\"mem-58e94fdf-d231-44c1-a371-20497d314c66\",\"gist\":\"用户说：我［已脱敏］，喜欢喝普洱\",\"detail\":\"用户说：我［已脱敏］，喜欢喝普洱\",\"sensitivity\":\"personal\",\"updatedAt\":\"2026-11-14T05:08:35.359Z\",\"hit"`

## S4 失败恢复：逾期 pending 在取得锁后被判 failed(crash_recovery) → 通过

- `statusExit` = `0`
- `opRow` = `"{\"status\":\"failed\",\"error_code\":\"crash_recovery\"}"`

## S5 并发启动（全新库触发并发迁移）：无无法解释的失败，库完好且迁移到 v1 → 通过

- `succeeded` = `5`
- `domainCoded` = `0`
- `rawBusyCode` = `0`
- `unexplained` = `[]`
- `codes` = `[0,0,0,0,0]`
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
