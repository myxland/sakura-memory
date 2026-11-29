# v41 NapCat 真实联调清单

## 前置

- NapCat 已安装并能登录 QQ
- DSH Web 端口可达（例如 `54202`）
- 一个测试 QQ 号，不要用主号

## 1. 配置 token

推荐环境变量：

```powershell
$env:DSH_MIND_NAPCAT_TOKEN = "随机长字符串"
```

或设置页 QQ 的 `NapCat token`。

## 2. 配置 NapCat 上报

上报地址：

```
http://127.0.0.1:<dsh-web-port>/api/dsh-mind/napcat
```

请求头带：

```
X-Dsh-Token: <同一个 token>
```

如果 NapCat 只能配 URL，不能加 header，则用反向代理注入 header；不要关闭 token 校验。

## 3. 打开通道

设置 → 外部通道 → QQ：

- 开启 QQ
- 保持干跑
- 白名单先填测试会话：`private:<QQ号>`
- 自动回复先关闭

## 4. 入站验证

给测试号发消息，然后：

- 收件箱应出现一条 `new`
- 通道 `health` 正常
- 不应自动外发

## 5. 手动回复验证

调用：

```json
{"op":"inboxReply","id":"in_...","text":"测试回复"}
```

预期：

- 干跑：outbox `dry_run`，inbox `dry_run`
- 关闭干跑：outbox `sent`，inbox `replied`

## 6. 自动回复验证

打开 QQ 自动回复，仍保持干跑：

```json
{"op":"autoReply","limit":1}
```

预期：

- 只处理 `new`
- 生成空字符串不标记已回
- 干跑写 outbox

## 7. 真发前检查

- 白名单只含测试号
- 日额 ≤ 3
- 静默时段合理
- 先手动 `inboxReply` 真发一次
- 再开 `autoReply`

## 8. 风险

- QQ 风控/冻结
- NapCat 掉线
- webhook 重放
- token 泄漏
- 自动回复内容不当

## 未验证

以上步骤没有在真实 QQ/NapCat 上执行过；CI 只验证协议、鉴权、干跑和 outbox。
