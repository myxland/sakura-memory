# v42 清单 28–29 实施报告

> 后续更新（2026-11-30）：B站评论翻页与身份合并路由库层（稳定返回结构 / 批量绑定 / 冲突列表）见 `V42-D28-D29-ROUTE-READY.md`。本文件保留首版快照，其中“未做翻页”“list 返回数组”等描述已被后续实现取代。

- 日期：2026-11-30
- 分支：`mindcore-1a-impl-clean`
- 写作用域：`source/lib/channels/**`、`source/test/accept/**`、`source/docs/**`
- 未修改：`source/lib/index.js`、`source/client.js`
- 未 commit / 未 push

## 1. 清单 28：B站正文/简介/评论深度读取

### 文件

| 文件 | 变更 |
|---|---|
| `source/lib/channels/bili.js` | 扩展只读 adapter；新增视频/简介/评论归一化与稳定返回结构 |
| `source/test/accept/channel-bili.mjs` | 8 个 fixture 用例，全部注入 fake fetch，不联网 |
| `source/docs/CHANNELS.md` | 补 B站深度读取与错误码说明 |

### 实现要点

- `kind` 支持：
  - `comments`：顶层评论 + 嵌套回复；保留旧字段 `count` / `text` / `items`（字符串数组）。
  - `video`：视频信息 + 简介/正文（`desc`、`descText`、`descV2`）、UP 主、统计、标签。
  - `detail`：`video` + `comments`，`view` 只请求一次。
- 成功/失败返回同一组键：`{ ok, kind, bvid, source, readOnly, fetchedAt, video, comments, text, count, items }`。
- 评论项含 `id` / `author` / `text` / `like` / `ctime` / `replyCount` / `replies`；嵌套默认最多 3 条，顶层最多 20 条。
- 文本清理：`<br>` 保留换行，其余标签去掉，HTML 实体解码；`<b>` 等内联标签不引入空格。
- URL：支持完整 `bilibili.com/video/BV...`、裸 `BV...`；`av` 号与 `b23.tv` 短链明确返回不支持，不发额外请求。
- 网络全部可注入：`createBiliAdapter({ fetchImpl, timeoutMs, maxNested, now })`；测试用 fixture，不访问外网。
- 安全边界：只请求公开 `x/web-interface/view` 与 `x/v2/reply`；不带 Cookie / Authorization，不登录、不绕验证码/风控。`-352` 等风控码只报错，不重试、不换凭据。
- 错误原因：`no_bvid`、`short_link_unsupported`、`av_unsupported`、`unsupported_kind`、`view_http_*`、`reply_http_*`、`view_api_risk_control`、`reply_api_access_denied`、`fetch_failed`、`fetch_timeout`、`no_aid`、`view_bad_payload`、`reply_bad_payload`。
- 原有 `channelRegistry` 已注册 `createBiliAdapter()`，所以现有 `POST /api/dsh-mind/channels` 的 `op=read` 不需要改 `index.js` 就能用 `kind=video|detail`。

### 测试用例

`node test/accept/channel-bili.mjs`：8/8 pass。

| 用例 | 覆盖 |
|---|---|
| BILI-1 | 评论稳定结构、作者/点赞、嵌套回复、`limit` 进 `ps`、固定 `fetchedAt` |
| BILI-2 | 视频信息/简介正文/`descV2`/统计/标签；不请求评论 |
| BILI-3 | `detail` 视频 + 评论；`view` 只请求一次 |
| BILI-4 | 裸 BV、`av`、`b23.tv`、无 bvid、未知 kind |
| BILI-5 | 风控 `-352` / 评论 `-403` 只报错；无 Cookie/Authorization；不伪造评论 |
| BILI-6 | 412/500/网络失败/超时/评论 HTTP 失败/无 aid |
| BILI-7 | registry read 可用，send 明确 `send_not_supported`，health 标记 `loginBypass:false` |
| BILI-8 | `normalizeBiliVideo` / `normalizeBiliComments` 纯函数、HTML 清理、空评论 |

## 2. 清单 29：多通道身份合并

### 文件

| 文件 | 变更 |
|---|---|
| `source/lib/channels/identity-linker.js` | 新增库层 identity linker（表懒创建） |
| `source/test/accept/channel-identity.mjs` | 13 个用例，只用测试人物/假 sender |
| `source/docs/CHANNELS.md` | 补 API、冲突语义、边界 |

### 数据表

`channel_identities`：

```sql
channel TEXT NOT NULL,
sender_id TEXT NOT NULL,
person_id TEXT NOT NULL,
sender_name TEXT,
source TEXT NOT NULL DEFAULT 'explicit',
created_at TEXT NOT NULL,
updated_at TEXT NOT NULL,
PRIMARY KEY(channel, sender_id)
```

`channel_identity_conflicts`：冲突 id、channel/sender、`existing_person_id`、`requested_person_id`、`status`（`open` / `resolved` / `dismissed`）、`resolution`、时间。

两张表按现有 `channels_inbox` / `channels_outbox` 的做法懒创建，不需要改 `lib/db/migrations.js`。

### API

```js
import { createIdentityLinker } from './lib/channels/identity-linker.js'

const linker = createIdentityLinker({ db: mind.db, now: () => Date.now() })

linker.bind({ personId, channel, senderId, senderName })
linker.resolve({ channel, senderId })
linker.resolveInbound({ channel, sender: { id } })
linker.list({ personId, channel, limit })
linker.forPerson(personId)
linker.unlink({ channel, senderId })
linker.conflicts({ status })
linker.resolveConflict({ id, action: 'reassign' | 'dismiss' })
linker.merge({ fromPersonId, toPersonId })
```

也导出同名纯函数：`bindChannelIdentity`、`resolveChannelIdentity`、`resolveInboundIdentity`、`listChannelIdentities`、`unlinkChannelIdentity`、`listIdentityConflicts`、`resolveIdentityConflict`、`mergeChannelIdentities`。

### 冲突处理语义

- `personId` 必须是 `persons` 表里已存在且未合并的人物；不存在返回 `person_not_found`，已合并返回 `person_merged` + `canonicalPersonId`。
- `(channel, senderId)` 唯一；同一绑定重复调用幂等，可更新昵称。
- 改绑到另一个 `personId` 默认返回 `{ ok:false, reason:'already_linked', existingPersonId, conflict }`，**不覆盖**，并写 `open` 冲突。
- `resolveConflict({ action:'reassign' })` 显式改绑；`action:'dismiss'`（`keep` 同义）保留当前绑定并关闭冲突。
- `mergeChannelIdentities` 只搬运通道绑定；人物档案仍由 `lib/self/persons.js#mergePersons` 合并。若 `fromPersonId` 已合并，只允许搬到它的 `merged_into` 目标。
- `resolveChannelIdentity` 返回绑定值 `personId`，同时给 `canonicalPersonId` / `merged`，用于人物已合并的情况。
- 不按昵称自动合并（避免同名误并）；所有测试用假 sender，不写真实 QQ/微信账号。

### 测试用例

`node test/accept/channel-identity.mjs`：13/13 pass。

| 用例 | 覆盖 |
|---|---|
| ID-1 | 显式绑定 + 查询 + channel 规范化/trim |
| ID-2 | 同一 person 绑定 qq/wechat 两个 sender |
| ID-3 | 重复绑定幂等、昵称更新 |
| ID-4 | 改绑冲突不覆盖、冲突记录 |
| ID-5 | 冲突 reassign |
| ID-6 | 冲突 dismiss、关闭后不可再解决 |
| ID-7 | 参数/人物校验 |
| ID-8 | 入站事件解析到 personId |
| ID-9 | 解绑与幂等解绑 |
| ID-10 | `mergeChannelIdentities` 搬运绑定、同人拒绝 |
| ID-11 | `mergePersons` 后搬绑定；旧 personId 拒绝新绑定并给 canonical |
| ID-12 | 人物合并时冲突自动收敛为 `person_merged` |
| ID-13 | 解绑同时关闭该 sender 的 open 冲突（`resolution=unlinked`） |

## 3. 验证

本域：

```text
node test/accept/channel-bili.mjs       -> 8 项：pass 8 / fail 0
node test/accept/channel-identity.mjs   -> 13 项：pass 13 / fail 0
node scripts/syntax-check.mjs           -> 441 文件，失败 0
node scripts/check-test-inventory.mjs   -> 1 项：pass 1 / fail 0
node scripts/check-docs.mjs             -> 19 项：pass 19 / fail 0
node scripts/check-errors.mjs           -> 5 项：pass 5 / fail 0
node scripts/check-contract.mjs         -> 8 项：pass 8 / fail 0
```

全量 CI：`node scripts/ci.mjs`（结果见 §5）。

## 4. 未完成 / 边界

1. **identity linker 尚未接路由/UI**。本轮按“库层 identity linker”实现；`lib/index.js` 未改，因此没有 `/api/dsh-mind/channels` 的 `identityBind` / `identityResolve` 等 op，也没有客户端入口。接入方需要在 `index.js` 增加 op，并决定入站是否自动解析/是否自动绑定。
2. **B站没有真实联网验证**。测试全部用 fixture；真实 B站响应、风控、登录墙未在 CI 验证。代码不绕过登录/验证码，遇到风控只报错。
3. **B站分页/更深嵌套未做**。顶层评论最多 20，嵌套默认 3 条，未做翻页；标签只取 view 响应自带的 `tags`，不额外请求标签接口。
4. **人物合并与通道绑定未自动联动**。`mergePersons` 不会自动调用 `mergeChannelIdentities`；集成方合并人物后需要显式搬运绑定。
5. **冲突表未做保留/清理策略**。冲突记录目前只增不减，后续可加保留期或归档。
6. **现有 HTTP 路由使用默认全局 fetch**。`createBiliAdapter()` 在 `index.js` 中未注入 `fetchImpl`，走 `globalThis.fetch`；库层/测试可注入，路由层如需完全可注入需改 `index.js`（本轮禁止）。

## 5. 全量 CI

`node scripts/ci.mjs`（2026-11-30 快照，日志 `source/.cache/v42-ci-d28-d29.log`）：

```text
160/160 个文件
pass 1030 / fail 1 / skip 0
结论：失败 1 项
```

唯一失败：

```text
❌ routes-http.mjs
| RH-76 | 真实 HTTP：记忆 md 审计快照 | ❌ fail | {"ok":false,"error":"card_db_missing"} |
```

该用例属于并行工作流的“记忆 md 审计快照”（`lib/index.js` 新增 `exportMemoryMd`、`lib/memory/audit-export.js`），不在本清单的 `lib/channels/**` 写作用域内。D28–D29 的两个测试文件单独运行均为全 pass；本次未修改该失败链路，也没有把它算作通过。

注：上述全量快照早于本清单最后两条测试用例的微调；D28–D29 最终单独运行结果为 `8/8` + `13/13`。

