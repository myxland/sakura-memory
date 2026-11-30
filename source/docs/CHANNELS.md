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
- 只调公开 `x/web-interface/view` 与 `x/v2/reply`，不带 Cookie、不带 Authorization，不登录、不绕验证码/风控；收到 `-352` 等风控码只返回错误。
- 所有网络调用走 `createBiliAdapter({ fetchImpl })` 注入；测试只用 fixture，不联网。
- 错误原因稳定：`no_bvid`、`short_link_unsupported`、`av_unsupported`、`unsupported_kind`、`view_http_*`、`reply_http_*`、`view_api_risk_control`、`reply_api_access_denied`、`fetch_failed`、`fetch_timeout`、`no_aid`、`view_bad_payload`、`reply_bad_payload`。
- 标签只取 `view` 响应里已有的 `tags`，不额外请求标签接口。

## 多通道身份合并（v42 D29，库层）

文件：`lib/channels/identity-linker.js`。表 `channel_identities` / `channel_identity_conflicts` 懒创建，不需要改 `lib/db/migrations.js`。

```js
import { createIdentityLinker } from './lib/channels/identity-linker.js'

const linker = createIdentityLinker({ db: mind.db })
linker.bind({ personId: 'person_x', channel: 'qq', senderId: '12345', senderName: '小李' })
linker.bind({ personId: 'person_x', channel: 'wechat', senderId: 'wxid_abc', senderName: '小李' })
linker.resolve({ channel: 'qq', senderId: '12345' })
// { ok: true, personId: 'person_x', canonicalPersonId: 'person_x', merged: false, ... }
```

语义：

- `personId` 必须已存在于 `persons` 表；不存在返回 `person_not_found`，已合并返回 `person_merged` + `canonicalPersonId`。
- `(channel, senderId)` 全局唯一，只能指向一个 `personId`；同一绑定重复调用幂等，可更新昵称。
- 改绑到另一个 `personId` 默认返回 `{ ok:false, reason:'already_linked', existingPersonId, conflict }`，**不覆盖**，并写一条 `open` 冲突。
- `resolveIdentityConflict({ id, action:'reassign' })` 显式改绑；`action:'dismiss'`（`keep` 同义）保留当前绑定并关闭冲突。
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
