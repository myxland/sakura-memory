# Mind Core 首版 · 系统级测试记录

**模式**：真实厂商 deepseek-flash
**执行时间**：2026-11-14T02:35:47.117Z

**结果**：5 / 5 通过

## S1 多轮对话：三次独立调用都能拿到答复且逐轮累积记忆 → 通过

- `chat1` = `"reply: 好的，小林，我记住了：你养了一只叫“团子”的猫。以后聊到宠物相关的事，我会记得团子。"`
- `chat1Exit` = `0`
- `chat2` = `"reply: 抱歉，这个我不知道。我的记忆里只记着你叫小林、养了一只叫团子的猫，但没有关于团子饮食偏好的信息。如果你告诉"`
- `chat2Exit` = `0`
- `chat3` = `"reply: 好的，我记下了：你平时喝龙井茶。目前没有其他相关记忆或偏好记录。需要的话，你可以再告诉我口味偏好（浓淡、冷"`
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
- `recallSnippet` = `"recall {\"query\":\"普洱\",\"hits\":[{\"id\":\"mem-f8a02714-4926-4eec-abd8-f54e73927131\",\"gist\":\"用户说：我［已脱敏］，喜欢喝普洱\",\"detail\":\"用户说：我［已脱敏］，喜欢喝普洱\",\"sensitivity\":\"personal\",\"updatedAt\":\"2026-11-14T02:35:44.957Z\",\"pol"`

## S4 失败恢复：逾期 pending 在取得锁后被判 failed(crash_recovery) → 通过

- `statusExit` = `0`
- `opRow` = `"{\"status\":\"failed\",\"error_code\":\"crash_recovery\"}"`

## S5 并发启动：5 进程同时 init，不得损坏数据，失败必须归因于锁竞争 → 通过

- `succeeded` = `4`
- `domainCoded` = `0`
- `rawBusyCode` = `1`
- `unexplained` = `[]`
- `codes` = `[0,1,0,0,0]`
- `integrity` = `"ok"`
- `identities` = `1`

## 覆盖边界（未覆盖项）

- S5 覆盖的是并发启动/迁移（`init`），不是长期并发写入者；长事务与写压力未测。
- 未覆盖：写事务执行中强杀（WAL 回滚行为）、审计链历史/断链兼容、非 Windows 平台 boot id、`core/` 既有 2A+ 代码。
- 脱敏是片段规则匹配：未命中已知格式的隐私内容仍可能未被遮盖，不能据此认定任意隐私内容均可识别。
- 敏感度识别是启发式：可能漏判（未遮盖）或过度脱敏（把普通内容判为 personal）。
- F-5（chat 级拒绝不写幂等行）、F-6（`validateSchema` 覆盖窄）为已知遗留，本次未修。
