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
| bili | ✅ | ❌ | 视频评论 |
| qq | ✅ | ✅ | OneBot v11，需 NapCat |
| wechat | ✅ | ✅ | 需 sendFn/独立进程 |
| tieba | ✅ | ❌ | HTML 只读 |
| nga | ✅ | ❌ | HTML 只读 |
| douyin | ✅ | ❌ | 只读 |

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
