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
