# 多平台通道（v37）

## 默认安全边界

- `channels.enabled = false`
- 每通道 `dryRun = true`
- 白名单为空时仍受通道开关限制
- 静默时段默认 `23:30–08:00`
- 日额默认 20
- 相似度 > 0.85 不发
- 不绕过验证码/风控
- 微信 `memoryPolicy = isolated`，不进入人格记忆

## 路由

```
POST /api/dsh-mind/channels
{ "op": "list" }
{ "op": "health" }
{ "op": "config" }
{ "op": "setConfig", "config": { ... } }
{ "op": "send", "channel": "qq", "conversationId": "private:123", "text": "在吗", "idempotencyKey": "..." }
{ "op": "retry", "id": "out_..." }
{ "op": "outbox", "channel": "qq", "limit": 20 }
{ "op": "read", "channel": "bili", "request": { "kind": "comments", "url": "https://www.bilibili.com/video/BV..." } }
{ "op": "read", "channel": "bili", "request": { "kind": "video", "url": "https://www.bilibili.com/video/BV..." } }
{ "op": "read", "channel": "bili", "request": { "kind": "detail", "url": "https://www.bilibili.com/video/BV...", "limit": 8 } }
{ "op": "inbound", "event": { ...OneBot 或通用事件... } }
{ "op": "inbox", "limit": 20 }
{ "op": "inboxMark", "id": "in_...", "status": "handled" }
```

## 入站

### QQ / NapCat OneBot v11

NapCat 配置 HTTP 上报到：

```
http://127.0.0.1:<dsh端口>/api/dsh-mind/channels
```

事件体需带 `op: "inbound"`，或由接收层包装：

```json
{
  "op": "inbound",
  "event": {
    "post_type": "message",
    "message_type": "private",
    "user_id": 123,
    "raw_message": "在吗",
    "sender": { "nickname": "小李" }
  }
}
```

落盘到 `channels_inbox`，状态 `new`，不自动回复。

### 微信

独立进程把消息归一成：

```json
{
  "channel": "wechat",
  "conversationId": "wechat:wxid_xxx",
  "sender": { "id": "wxid_xxx", "name": "小李" },
  "text": "在吗",
  "raw": { "msgId": "..." }
}
```

再调 `op=inbound`。微信记录 `memoryPolicy=isolated`。

### 贴吧 / NGA / 抖音

只读：

- 贴吧：`read {kind:'url',url}`
- NGA：`read {kind:'url',url}`
- 抖音：`read {kind:'url',url}`

不提供发送。

## 出站

所有出站走：

```
policy → outbox → adapter
```

- `dry_run` 只落发件箱，不调用 adapter
- 失败最多重试 2 次（外部调度）
- 重试仍过策略闸门
- 成功才 `sent`

## 失败语义

| 状态 | 含义 |
|---|---|
| `pending` | 已入箱，未发 |
| `dry_run` | 干跑，未真发 |
| `sent` | adapter 成功 |
| `failed` | adapter 失败 |

## 当前 adapter

| id | 读 | 写 | 说明 |
|---|---|---|---|
| bili | ✅ | ❌ | 视频信息/简介/评论（只读） |
| qq | ✅ | ✅ | OneBot v11，需 NapCat |
| wechat | ✅ | ✅ | 需 sendFn/独立进程 |
| tieba | ✅ | ❌ | HTML 只读 |
| nga | ✅ | ❌ | HTML 只读 |
| douyin | ✅ | ❌ | 只读 |

## B站深度读取（v42 D28）

只读 adapter 支持三种 `kind`：

| kind | 返回 |
|---|---|
| `comments` | 顶层评论 + 嵌套回复；保留旧字段 `count` / `text` / `items`（字符串数组） |
| `video` | 视频信息、简介正文（`desc` / `descText` / `descV2`）、UP 主、统计、标签 |
| `detail` | `video` + `comments`；`view` 只请求一次 |

成功和失败都返回同一组键：

```json
{
  "ok": true,
  "kind": "detail",
  "bvid": "BV1xx411c7mD",
  "source": "bilibili",
  "readOnly": true,
  "fetchedAt": "2026-11-30T04:00:00.000Z",
  "video": {
    "bvid": "BV1xx411c7mD",
    "aid": 170001,
    "title": "标题",
    "desc": "简介正文",
    "descText": "简介正文",
    "descV2": [{ "text": "简介正文", "type": 1, "bizId": "0" }],
    "owner": { "mid": "42", "name": "UP主" },
    "stats": { "view": 1000, "danmaku": 10, "reply": 3, "favorite": 4, "coin": 5, "share": 6, "like": 7 },
    "pubdate": 1700000000,
    "duration": 123,
    "tname": "生活",
    "pic": "https://...",
    "tags": ["测试"]
  },
  "comments": {
    "total": 3,
    "count": 2,
    "items": [
      {
        "id": "1001",
        "author": { "mid": "7", "name": "甲" },
        "text": "第一条热评",
        "like": 9,
        "ctime": 1700000100,
        "replyCount": 1,
        "replies": [{ "id": "1002", "author": { "mid": "8", "name": "乙" }, "text": "嵌套回复", "like": 1, "ctime": 1700000200, "replyCount": 0, "replies": [] }]
      }
    ],
    "text": "第一条热评\n嵌套回复"
  },
  "text": "标题\n\n简介正文\n\n第一条热评\n嵌套回复",
  "count": 2,
  "items": ["第一条热评", "第二条"]
}
```

边界：

- 默认 `limit` 8，顶层上限 20；每条顶层评论默认最多保留 3 条子回复（`maxNested` 可调到 0–3，只做 API 预览层，更深回复需额外接口）。
- 只调公开 `x/web-interface/view` 与 `x/v2/reply`（页码）/ `x/v2/reply/main`（游标），不带 Cookie、不带 Authorization，不登录、不绕验证码/风控；收到 `-352` 等风控码只返回错误。
- 所有网络调用走 `createBiliAdapter({ fetchImpl })` 注入；测试只用 fixture，不联网。
- 错误原因稳定：`no_bvid`、`short_link_unsupported`、`av_unsupported`、`unsupported_kind`、`bad_pagination`、`view_http_*`、`reply_http_*`、`view_api_risk_control`、`reply_api_access_denied`、`fetch_failed`、`fetch_timeout`、`no_aid`、`view_bad_payload`、`reply_bad_payload`。
- 标签只取 `view` 响应里已有的 `tags`，不额外请求标签接口。

### 评论翻页（v42 D28 续）

`kind=comments|detail` 支持页码和游标两种翻页；每次 `read` 最多翻 `MAX_COMMENT_PAGES = 10` 页。

```js
// 页码模式：从第 1 页开始，一次翻 3 页，每页最多 2 条
await bili.read({ kind: 'comments', url, limit: 2, page: 1, pages: 3 })

// 增量模式：只读 1 页，拿到 nextPage 后再读下一页
const first = await bili.read({ kind: 'comments', url, page: 1, pages: 1 })
const next = await bili.read({ kind: 'comments', url, page: first.nextPage, pages: 1 })

// 游标模式：传 cursor 自动走 x/v2/reply/main；也可显式 pagination:'cursor'
await bili.read({ kind: 'comments', url, pagination: 'cursor', cursor: 'c1', pages: 1 })
```

参数：

| 参数 | 默认 | 说明 |
|---|---|---|
| `limit` / `pageSize` | 8 | 每页顶层评论数，1–20 |
| `page` | 1 | 页码模式起始页（1 起） |
| `pages` / `maxPages` | 1 | 本次最多翻几页，1–10 |
| `cursor` | `''` | 非空则自动切游标模式；空串表示游标第一页 |
| `pagination` | `auto` | `auto` / `page` / `cursor`；非法值返回 `bad_pagination` |

返回（成功/失败同键，新增字段）：

| 字段 | 说明 |
|---|---|
| `total` | 接口给出的评论总数（未知时为已取条数） |
| `pagesFetched` | 本次成功请求的页数 |
| `hasMore` | 是否还有下一页/下一个游标 |
| `nextPage` | 页码模式下下一页页码；无更多时为 `null` |
| `nextCursor` | 游标模式下下一个游标；无更多时为 `null` |
| `deduped` | 跨页按评论 id 去重掉的条数 |

行为：

- 翻页结果先按页归一化，再 `mergeBiliCommentPages` 合并；顶层评论与嵌套回复共用同一个 id `seen` 集合，重复 id 只保留第一次出现。
- 页码模式的 `hasMore` 优先用接口 `page.count` 判断，缺少总数时用“本页是否满页”兜底；空页立即停止。游标模式优先用 `cursor.is_end`，缺少时用“空页/无 next”兜底。
- 一次 `read` 是**全有或全无**：中途某页失败返回 `ok:false` + `reason`，不返回半截评论（避免调用方误以为已读全）；需要部分读取时用 `pages:1` 逐页取。
- `mergeBiliCommentPages(pages, { limit })` 也作为纯函数导出，测试可离线验证去重与上限。
- 不额外请求用户主页、楼中楼展开接口；不做自动重试/换凭据。

## 多通道身份合并（v42 D29，库层）

文件：`lib/channels/identity-linker.js`。表 `channel_identities` / `channel_identity_conflicts` 懒创建，不需要改 `lib/db/migrations.js`。

```js
import { createIdentityLinker } from './lib/channels/identity-linker.js'

const linker = createIdentityLinker({ db: mind.db })
linker.bind({ personId: 'person_x', channel: 'qq', senderId: '12345', senderName: '小李' })
linker.bindMany({
  personId: 'person_x',
  bindings: ['wechat:wxid_abc', { channel: 'bili', senderId: 'BILI:9', senderName: '小李' }],
})
linker.resolve({ channel: 'qq', senderId: '12345' })
// { ok: true, linked: true, personId: 'person_x', canonicalPersonId: 'person_x', merged: false, ... }

linker.list({ personId: 'person_x' })
// { ok: true, count: 2, total: 2, items: [...], ... }
linker.unlink({ channel: 'bili', senderId: 'BILI:9' })
// { ok: true, removed: true, conflictsClosed: 0, personId: 'person_x', item: {...} }
linker.conflicts({ status: 'open' })
// { ok: true, status: 'open', open: 1, count: 1, total: 1, items: [...] }
```

### 稳定返回结构（路由接入用）

`bind` / `resolve` / `unlink` / `list` / `conflicts` / `resolveConflict` / `bindMany` 全部返回对象，**成功与失败同一组键**，失败统一 `ok:false` + `reason`。路由可以直接：

```js
linker.bind(body)                      // 不需要判断是不是数组
linker.list({ personId: body.personId })
linker.conflicts({ status: body.status ?? 'open' })
linker.bindMany({ personId: body.personId, bindings: body.bindings })
```

| 方法 | 主要字段 |
|---|---|
| `bind` | `ok, reason, action(created/duplicate/conflict/reassigned), created, duplicate, reassigned, nameUpdated, personId, canonicalPersonId, previousPersonId, existingPersonId, channel, senderId, senderName, item, conflict` |
| `bindMany` / `bindBatch` | `ok, reason, personId, canonicalPersonId, total, bound, created, duplicates, reassigned, updated, failed, partial, conflicts, items, results` |
| `resolve` / `resolveInbound` | `ok, reason, linked, channel, senderId, senderName, personId, canonicalPersonId, merged, personMissing, item` |
| `list` / `forPerson` | `ok, reason, personId, channel, limit, count, total, items` |
| `unlink` | `ok, reason, removed, conflictsClosed, personId, channel, senderId, item` |
| `conflicts` | `ok, reason, status, open, count, total, limit, items` |
| `resolveConflict` | `ok, reason, action, status, channel, senderId, personId, conflict` |

注意：`list` 和 `conflicts` 的返回从早期的裸数组改为对象，条目在 `items`，`count` 是本次条数、`total` 是过滤后总数；这是库层刻意的不兼容变更（此前没有路由/客户端使用方）。

### 语义

- `personId` 必须已存在于 `persons` 表；不存在返回 `person_not_found`，已合并返回 `person_merged` + `canonicalPersonId`。
- `(channel, senderId)` 全局唯一，只能指向一个 `personId`；同一绑定重复调用幂等，可更新昵称。
- 改绑到另一个 `personId` 默认返回 `{ ok:false, reason:'already_linked', existingPersonId, conflict }`，**不覆盖**，并写一条 `open` 冲突。
- 批量绑定逐条独立事务，整批**不是原子操作**：某条冲突不影响其他条；`ok=false` + `partial=true` 表示部分成功，`results` 给出逐条原因，`conflicts` 收集本次 `open` 冲突。单批最多 `MAX_BATCH_IDENTITIES = 100` 条。
- `resolveIdentityConflict({ id, action:'reassign' })` 显式改绑；`action:'dismiss'`（`keep` 同义）保留当前绑定并关闭冲突。
- `conflicts({ status: null | 'all' })` 查全部；非法 status 返回 `bad_status`。`open` 是全局 open 数，`total` 是当前过滤总数。
- `mergeChannelIdentities({ fromPersonId, toPersonId })` 只搬运通道绑定，不合并人物档案；人物档案仍用 `lib/self/persons.js#mergePersons`。若 `fromPersonId` 已被合并，只允许搬到它的 `merged_into` 目标。
- `resolveInboundIdentity(db, event)` 可从 `{ channel, sender:{ id } }` 直接查 `personId`。
- 不按昵称自动合并（避免同名误并）；所有测试用假 sender，不写真实 QQ/微信账号。
- 本轮只做库层，尚未接 `/api/dsh-mind/channels` 路由或客户端；接入方需要在 `index.js` 增加 op，并决定入站是否自动解析。

## 通道 token 轮换（v42 D30，库层）

文件：`lib/channels/token-rotation.js`。表 `channel_tokens` / `channel_token_events` 懒创建，不需要改 `lib/db/migrations.js`。

```js
import { createChannelTokenRotator } from './lib/channels/token-rotation.js'

const rotator = createChannelTokenRotator({ db: mind.db })
const r = rotator.rotate({ channel: 'qq', graceMs: 24 * 60 * 60 * 1000 })
// { ok: true, version: 2, token: '...只出现这一次...', graceUntil: '...', retired: [...] }

rotator.verify({ channel: 'qq', token })
// active：{ ok: true, status: 'active', version: 2 }
// 宽限期旧 token：{ ok: true, retired: true, status: 'retired', graceUntil, expiresInMs }
// 过期 / 撤销：{ ok: false, reason: 'token_expired' | 'token_revoked' }
```

语义：

- 表里只存 `sha256:<hex>` 与可展示前缀（`token_prefix`），明文只在 `rotate` 返回值里出现一次；审计事件也只记录动作、版本、前缀。
- `rotateChannelToken` 默认宽限 24 小时（上限 30 天）；旧 active 变 `retired` 并写 `grace_until`。宽限期内旧 token 可用，过期后由 `verify` / `list` 惰性标为 `expired`。
- `revokeChannelToken({ version })` 立即撤销单版本；不传 `version` 撤销该通道全部 `active` / `retired`。
- 首次轮换会读取 `channels.<id>.webhookToken` 明文，把它的 hash 作为 v1 `legacy` 收编，然后清空配置明文字段，只留 `webhookTokenRotated` / `webhookTokenVersion` / `webhookTokenRotatedAt`。
- `redactChannelConfig` 会把 `webhookToken` / `token` / `secret` / `password` / `apiKey` / `accessToken` 移除，只给 `webhookTokenSet` 布尔值；轮换后即使配置明文已清空，`webhookTokenSet` 仍为 `true`。
- `webhook.js` 的鉴权顺序：环境变量 `DSH_MIND_NAPCAT_TOKEN` / `DSH_MIND_WEBHOOK_TOKEN` 最优先；其次只要该通道有轮换记录，就只认 hash 存储（不会回退到配置明文）；没有轮换记录时继续兼容 v41 明文配置。
- 状态：`active`、`retired`、`expired`、`revoked`。
- 本模块不发起网络请求；明文不会写进数据库、审计事件或控制台。
- 本轮只做库层，未在 `lib/index.js` 增加 `rotateToken` 等 HTTP op；路由 / 客户端接入留给主 agent 集成。

## 通道配置导入/导出（v42 D31，库层）

文件：`lib/channels/config-transfer.js`。导出是版本化 JSON，默认脱敏：

```json
{
  "kind": "dsh-mind.channels.config",
  "version": 1,
  "app": "dsh-mind",
  "exportedAt": "2026-11-30T04:00:00.000Z",
  "redacted": true,
  "config": {
    "enabled": false,
    "channels": {
      "qq": {
        "enabled": true,
        "dryRun": true,
        "webhookTokenSet": true,
        "webhookTokenRotated": true,
        "webhookTokenVersion": 2
      }
    }
  }
}
```

```js
import { exportChannelConfig, importChannelConfig, validateChannelConfigDocument } from './lib/channels/config-transfer.js'

const ex = exportChannelConfig({ db: mind.db })
const im = importChannelConfig({
  db: mind.db,
  input: ex.json,
  conflict: 'merge',          // merge | replace | skip | error
  unknownChannels: 'reject',  // reject | ignore
  allowLive: false,           // 默认强制关闭外发 + dryRun
  allowSecrets: false,        // 默认拒绝导入明文 webhookToken
})
```

规则：

- 导出永远不包含明文 token；`exportChannelConfig({ redact: false })` 直接返回 `plaintext_export_disabled`。token 迁移走上面的轮换流程。
- 导入先校验，失败返回 `{ ok:false, reason:'invalid_config', errors:[...], warnings:[...] }`，不写库。校验项：`kind` / `version`（只支持 1）/ `config` / `channels` / 通道名 / 字段类型 / 数值范围（`maxReplyChars` 20–2000、`contextChars` 0–8000、`dailyCap` 1–1000）/ `quiet` 的 `HH:MM` / `allowlist` 字符串数组；未知字段进 `warnings` 后忽略。
- 未知通道：`reject`（默认）整份拒绝并报 `unknown_channel`；`ignore` 跳过该通道并给 `unknown_channel_ignored` warning。
- 安全默认：除非 `allowLive: true`，导入的全局 `enabled` 强制为 `false`，每个导入通道强制 `dryRun: true`，并记录在 `applied.forcedSafety`。导入明文 token 需要 `allowSecrets: true`，否则报 `secret_import_requires_opt_in`。
- 冲突策略：

| 策略 | 行为 |
|---|---|
| `merge`（默认） | 按通道深合并，incoming 覆盖同名字段 |
| `replace` | 全量替换；导出里没有的通道回默认值 |
| `skip` | 有差异的通道整条跳过，保留当前值，记录 `conflicts` / `skippedChannels` |
| `error` | 有任何差异就返回 `config_conflict`，不写库 |

- 脱敏导入不会覆盖已有 token：merge / replace 都会保留当前 `webhookToken` 及轮换元数据（除非导入文档显式带非空 `webhookToken` 且 `allowSecrets: true`）。
- 本模块不发起网络请求；同样只做库层，未接 `lib/index.js` 路由或客户端。

## 真实联调顺序

1. NapCat 只上报，不发
2. 看 `channels_inbox` 去重/白名单
3. 开 `qq.dryRun=true`，走 `send`，看 `outbox` 为 `dry_run`
4. 关干跑，白名单只放一个测试号
5. 观察日额/静默/去重
6. 再开微信/抖音

## 明确不做

- 自动加好友
- 群发
- 绕验证码
- 刷屏
- 未授权读取隐私

## NapCat / OneBot 入站

路由：

```
POST /api/dsh-mind/napcat
```

鉴权 token 来源（按顺序）：

1. `DSH_MIND_NAPCAT_TOKEN`
2. `channels.qq.webhookToken`

请求头：

```
X-Dsh-Token: <token>
```

或：

```
Authorization: Bearer <token>
```

没有配置 token 时直接拒绝，不接收匿名入站。

申请：

- 通道必须 `enabled=true`
- allowlist 非空时，会话号必须在 allowlist 中
- 入站只写 inbox，不自动外发

示例：

```bash
curl -X POST http://127.0.0.1:54202/api/dsh-mind/napcat \
  -H "content-type: application/json" \
  -H "X-Dsh-Token: $DSH_MIND_NAPCAT_TOKEN" \
  -d '{"message_type":"private","user_id":42,"raw_message":"在吗","sender":{"nickname":"A"}}'
```

NapCat 侧把上报地址指到：

```
http://127.0.0.1:<dsh-web-port>/api/dsh-mind/napcat
```

真实 NapCat 实例、QQ 号、登录态仍需外部提供；CI 只测协议与鉴权。

## 出站重试与入站回复

```json
{"op":"retryDue"}
```

重试所有到期的 pending/retry 发件箱条目。

```json
{"op":"inboxReply","id":"in_...","text":"回复内容"}
```

把一条入站消息接到策略闸门与发件箱。默认干跑。
