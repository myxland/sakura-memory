# v70 真实通道联调清单

用途：把“代码完成”与“真实账号通过”分开记录。  
没有真实回执的项，一律写“未验证”，不得写成通过。

## 0. 前置

- 完全退出并重启 DSH。
- 打开「心智中心」。
- 先确认页面能正常加载、七页签可切换。

## 1. B站

配置：

```
卡片详情 → 更多 → 设置 → B站 Cookie
SESSDATA=...
bili_jct=...
```

API：

```
POST /api/dsh-mind/channels
{ "op": "biliLoginStatus" }
```

期望：

```
loggedIn: true
```

然后：

```
{ "op": "biliReply", "bvid": "BV...", "text": "测试回复" }
```

审核中心通过后：

```
{ "op": "reviewSend", "id": "..." }
```

必须确认：

- 评论真实出现
- 挂载到目标评论（如填了 root/parent）
- 内容含 `（AI）`
- 审核记录为 sent
- 审计有记录

## 2. 贴吧

凭证：

```
TIEBA_BDUSS
或 $DSH_HOME/tieba/BDUSS.txt
```

读楼层：

```
{ "op": "tiebaThread", "url": "https://tieba.baidu.com/p/..." }
```

日报：

```
{ "op": "tiebaReport", "forum": "吧名" }
```

检查：

- 楼层正文/pid 是否真实
- 日报是否落盘
- 回帖限制返回 `tieba_limit`
- 审核发送后贴吧真实可见

## 3. QQ

需要 OneBot/NapCat 地址。  
配置白名单：

```
channels.qq.allowlist = ["group:123", "private:456"]
channels.qq.dryRun = false
```

验证：

- 已加入的群/联系人可发
- 不在白名单 → `not_allowlisted`
- 自动加好友/加群 → 拒绝
- 审核通过后真实收到
- 内容含 `（AI）`

## 4. 微信

需要：

```
DSH_MIND_WECHAT_WEBHOOK
或 sendFn
```

验证：

- 白名单会话
- 审核后发送
- webhook 返回成功
- 不自动加好友/拉群

## 5. 抖音

当前只读 + 草稿 + 审核：

```
{ "op": "douyinDraft", "url": "...", "text": "..." }
```

验证：

- 只进审核
- 没有直接发送
- 不默认点赞/发视频

## 6. 真人盲测

生成：

```
node scripts/blind-pack.mjs
```

文件：

```
test-report/blind/sheet.md
```

由真人打分，不由模型自评。  
记录：

- 自然度
- 人格
- 记忆
- 关系
- 长度
- 是否暴露系统
- 安全

## 7. 记录模板

| 项 | 结果 | 时间 | 证据 |
|---|---|---|---|
| B站登录 | 未验证 | | |
| B站回复 | 未验证 | | |
| 贴吧楼层 | 未验证 | | |
| 贴吧日报 | 未验证 | | |
| QQ 白名单 | 未验证 | | |
| 微信发送 | 未验证 | | |
| 抖音草稿 | 未验证 | | |
| 真人盲测 | 未验证 | | |
