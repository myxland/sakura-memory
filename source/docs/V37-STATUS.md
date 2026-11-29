# v37 状态记录

## 已完成（代码/测试/文档）

- 通道内核：registry / policy / outbox / mock
- channels 路由：list / health / config / setConfig / send / retry / outbox / read / inbound / inbox / inboxMark
- 入站收件箱：去重、状态、白名单、通道开关
- 出站：策略闸门、干跑、幂等、日额、静默、相似度、长度
- 状态驱动行为：selectiveRecall、记得但没说、社交电量低约束
- B站只读 adapter
- QQ OneBot v11 adapter
- 贴吧/NGA 只读 adapter
- 微信/抖音隔离 adapter
- 设置页：开关/干跑/白名单/日额/静默/健康/发件箱/收件箱/重试
- 文档：`CHANNELS.md`

## 验证

```
CI：147 文件 / pass 924 / fail 0
client-dataflow：128/128
```

## 外部联调（未完成）

需要真实环境：

- NapCat 实例与 QQ 号
- 微信 PC 端 + 独立进程
- 抖音浏览器登录态
- 贴吧/NGA 登录态

这些不适合在 CI 中自动执行；所有外发默认关闭、干跑默认开。

## git

最新 commit：`50e0a13 docs: channel integration guide and inbox UI`
远端：`origin/mindcore-1a-impl-clean`
