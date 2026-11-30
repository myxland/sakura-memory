# v41 NapCat / OneBot 接入

## 已完成

- 路由：`POST /api/dsh-mind/napcat`
- 原始 OneBot v11 事件直接归一
- token 校验
- 通道开关校验
- allowlist 校验
- 入站去重
- 只写 inbox，不自动外发

## 鉴权

token 来源：

1. `DSH_MIND_NAPCAT_TOKEN`
2. `channels.qq.webhookToken`

没有 token → 拒绝，不接受匿名入站。

## 默认安全

- 通道默认 `enabled=false`
- 外发默认 `dryRun=true`
- 入站不触发回复
- 出站仍走 policy / outbox

## 测试

`channel-napcat-webhook.mjs`：

- NC-1 token 未配置拒绝
- NC-2 token 校验 + OneBot 归一 + 去重

## 验证

```
CI：155 文件 / pass 956 / fail 0
```

## 外部依赖（未验证）

- 真实 NapCat 实例
- QQ 号
- NapCat 登录态
- 公网/内网 webhook 可达
- QQ 风控

这些需要真实环境，不在 CI 中执行。

## 出站重试

channels_outbox 新增：

- max_attempts 默认 3
- next_retry_at
- status=retry

失败后退避：30s → 60s → 最后 failed。

dueOutbox 只取 pending/retry 且到期的条目。

路由：

```
POST /api/dsh-mind/channels {op:'retryDue'}
```

## 入站 → 回复

路由：

```
POST /api/dsh-mind/channels {op:'inboxReply', id, text}
```

流程：

inbox → policy 闸门 → outbox → 干跑/真实发送 → 更新 inbox 状态

- 默认 dryRun → outbox=dry_run，inbox=dry_run
- 真实发送成功 → inbox=replied
- 失败 → inbox=reply_failed
- idempotencyKey = reply:<inboxId>

## 测试

NC-3 覆盖：

- 第一次失败 → retry
- 第二次失败 → retry
- 第三次失败 → failed
- 到期判定

RH-73 覆盖：

- 入站写入 inbox
- inboxReply 走策略闸门
- 默认干跑写入 outbox
- inbox 状态变 dry_run

## 路由包装修复

发现 `lib/index.js` 的统一包装只调用 `route.fetch`，而 channels 路由使用 `handler`。

结果：

- 真实 HTTP 下 `/api/dsh-mind/channels` 报 `route.fetch is not a function`
- RH-73 第一次失败

修复：

- 包装器同时支持 `fetch` 与 `handler`
- handler 分支读取 body 后调用

RH-73 现在通过。

## 自动回复骨架

`lib/channels/auto-reply.js`：

- `replyToInbox`：单条入站回复，走 policy/outbox
- `autoReplyInbox`：只处理 `status=new`
- 生成器可注入
- 生成空字符串不标记已回，留人工
- 默认 dryRun

路由：

```json
{"op":"autoReply","limit":3}
```

前置条件：

```js
channels.qq.autoReply === true
```

默认 false；UI 已有开关。

## 入站自动触发

NapCat webhook 在以下条件同时满足时，后台触发一次 autoReply：

- `channels.qq.autoReply === true`
- 通道 enabled
- allowlist 通过
- 入站不是 duplicate

回复仍走 policy/outbox，默认 dry_run；生成失败不影响入站落盘。

自动回复去重会把：

- sent
- dry_run
- retry
- pending

都算进最近文本，避免干跑阶段连续生成同一句。

## 长度与并发

- `channels.qq.maxReplyChars` 默认 500，范围 20–2000
- 超过上限返回 `text_too_long`
- `autoReply limit` 默认 3；剩余 `new` 留到下轮
- 多会话不会因为一次 autoReply 全部处理完
- `channels.qq.contextChars` 默认 1200，控制历史总字符预算

## 多轮上下文

`autoReplyInbox` 在生成前读取同一会话最近记录：

- inbox 文本
- outbox `sent` / `dry_run`

最多 6 条，单条截 300 字符，按时间排序后传给生成器。

这样第二条自动回复能看到第一条，不会每句都从零开始。

## 掉线降级

QQ 适配器记录：

- `lastError`
- `lastErrorAt`
- `lastOkAt`
- `degraded`

失败后 60 秒内 `health().ok=false`；成功发送后恢复。

`read({kind:'status'})` 返回同一份健康状态。

`retryDue` 遇到 `health().ok === false` 的通道会跳过：

```json
{"ok":false,"skipped":true,"error":"adapter_degraded"}
```

避免 NapCat 掉线时反复打接口。

## 自动补发

`channels.autoDrain` 默认 false。

设为 true 时，插件每 60 秒：

- 查到期 pending/retry
- 跳过降级适配器
- 过 policy 闸门
- 干跑或真实发送

手动入口仍是 `retryDue`。

`config.channelDrainMs` 可调间隔，默认 60000，最小 50（测试用）。

单个通道发送抛错只影响该条：

- 该条 `failed/retry`
- 其他通道继续处理
- drain 不会整体中断

## 外发清洗

`lib/channels/sanitize.js`

去掉回复开头的舞台动作：

- `（微微皱眉）`
- `*叹气*`

只处理开头，不删正文；手动 `inboxReply` 和自动回复都走清洗。

## 编造检测

`lib/channels/fabrication.js`

标记：

- 括号动作
- 星号动作
- 动作动词（微微/皱眉/叹气等）

自动回复结果会带：

```json
{"fabrication":{"risk":true,"reasons":["bracket_action"]}}
```

只标记，不自动改写。

可选拦截：

```js
channels.qq.blockFabrication = true
```

风险命中时：

- 不发送
- inbox 标记 `fabrication_blocked`
- 返回 `fabrication_risk`

默认 false。

UI：设置 → 外部通道 → QQ 增加“编造风险拦截”开关。

## 质量检查

`lib/channels/quality.js`

检查：

- 太短
- 太长
- 舞台动作
- 问句超过 2 个
- 助手腔（“作为一个 AI”）

自动回复结果带 `quality`。

可选闸门：

```js
channels.qq.qualityGate = true
```

命中时：

- 不发送
- inbox 标记 `quality_blocked`
- 返回 `quality_blocked` + issues

UI：设置 → 外部通道 → QQ 增加“质量闸门”开关。

## 边界

- 不使用真实 QQ 时只测骨架
- 自动回复仍受 allowlist/日额/静默/相似度限制
- 真实模型生成失败不会自动重试
- 自动回复内容会进 outbox，默认 dry_run

## 失败回执

`channels_outbox` 新增：

- `last_result_json`

真实发送失败时保存：

- 适配器返回
- HTTP 状态
- 错误文本

用于排查 NapCat 返回 500 / 403 / 超时。

测试：

- NC-6 失败回执保存
- NC-7 入站重放去重（同一 message_id 5 次只留 1 条）
- NC-8 100 次重放压力（只留 1 条）
- NC-9 自动回复重复内容拦截（dry_run 也计入去重）
- NC-10 多会话并发限流（20 条只处理前 3 条）
- NC-11 单条长度上限（默认 500，可配 20–2000）
- NC-12 自动回复带会话历史（同一会话第二条能看到第一条）
- NC-13 上下文预算（超出预算只保留最近几条）
- NC-14 跨重启历史（关闭后重开仍能读到）
- NC-15 真实失败回执整链路（发送失败 → inbox reply_failed → outbox retry + last_result_json）
- QQH-1 QQ 适配器失败降级 / 成功恢复
- QQH-2 status 返回健康
- QQH-3 registry 健康查询
- NC-16 drain 到期干跑
- NC-17 drain 降级跳过
- NC-18 定时器运行时（50ms 测试间隔）
- NC-19 双通道故障隔离（QQ 抛错不影响微信 dry_run）
- NC-20 外发清洗舞台动作（去掉开头括号/星号动作）
- NC-21 编造/舞台动作检测
- NC-22 编造风险拦截（blockFabrication=true）
- NC-23 质量检查/质量闸门
- RH-74 真实 HTTP autoReply 干跑
- RH-75 webhook 入站自动触发 autoReply（干跑）

## UI

设置 → 外部通道：

- QQ 增加 `NapCat token` 输入框
- 输入框是 password 类型
- 可用环境变量 `DSH_MIND_NAPCAT_TOKEN` 覆盖
- 新增“重试到期”按钮
- 刷新通道后显示发件箱/收件箱
- QQ 增加“自动回复”开关（默认关）
