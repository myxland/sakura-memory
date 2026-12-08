# v68 频道互动与外发审核

日期：2026-12-08

## 规则

- 所有外发先草稿
- 本地人工审核通过才发送
- 所有外发强制 AI 标注
- 贴吧/B站/QQ/微信统一走审核层
- QQ/微信只允许用户已加入的群/联系人，禁止自动加群加人

## 已实现

### 通用审核

`lib/channels/review.js`

- `channel_reviews` 表
- `pending → approved/rejected`
- `withAiLabel`
- `reviewList / reviewEnqueue / reviewDecide / reviewSend`

API：

```
POST /api/dsh-mind/channels
{ "op": "reviewEnqueue", "channel": "qq", "conversationId": "...", "text": "..." }
{ "op": "reviewList", "status": "pending" }
{ "op": "reviewDecide", "id": "...", "status": "approved" }
{ "op": "reviewSend", "id": "..." }
```

### AI 标注

所有经 `ChannelRegistry.send` 的外发自动追加：

```
（AI）
```

已有标注不会重复追加。

### 贴吧

新增：

```
outingDecide → approved
outingSendDraft → 真正发送 → sent
```

发送前：

- 检查已审核
- 检查外出/发言开关
- 检查 Cookie/登录
- 检查内容
- AI 标注
- 写回执

## 未完成

- B站回复留言
- QQ/微信白名单 UI
- 审核中心 UI
- 所有频道的统一发送回执 UI
- 风格画像

## 测试

```
REV-1 pass
```

CI：

```
221 文件
pass 1324 / fail 0 / skip 5
```

## v69 B站与 QQ/微信硬规则

- B站登录态：`biliLoginStatus`
- B站回复：`biliReply` 入审核 → `biliSendApproved`
- QQ/微信：非 dry-run 必须白名单，否则 `allowlist_required`
- dry-run 不要求白名单，方便联调
- 未提供加好友/加群 API，代码层不做自动加人

## v69 审核/反馈 UI

卡片详情 → 更多 → 设置：

- 外发审核：待审/已通过，可通过/拒绝/发送
- 风格反馈：太客服 / 短一点 / 别列清单 / 像你

## v69 审核审计

新增 `channel_audit`：

- enqueue
- decide:approved/rejected
- sent/failed

API：`channelAudit`

## 审核幂等

同一 channel + conversation + text 的 pending 只保留一条。

`enqueueReview` 返回 `duplicate: true`。

## B站 Cookie 配置

- 通道设置可填 B站 Cookie
- Cookie 作为 secret 脱敏
- `biliLoginStatus` 优先 body，其次配置，再环境变量
- `biliSendApproved` 用配置 Cookie

## B站页面操作

卡片详情 → 更多 → 设置 → B站：

- 输入视频链接/BV号
- 看视频
- 看留言
- 回复内容 → 入审核
- 审核中心通过后发送

## 自动回复必须先审核

入站自动回复现在：

```
生成 → 质量/编造检查 → checkOutbound
→ 非 dry-run → 入 channel_reviews
→ inbox 状态 pending_review
```

审核发送后：

```
inbox → replied / reply_failed
```
