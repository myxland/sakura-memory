# v70 功能融合与富 UI · 状态

更新时间：2026-12-08

## 原则

- React，不引 Vue。
- 单入口：侧栏只保留「心智中心」。
- 同一个能力只保留一套实现、一套数据源、一套入口。
- 不新增运行时依赖；Office/图表/关系图用宿主 React + SVG/CSS。

## 已完成

### UI

- 侧栏唯一入口「心智中心」
- 七页签：人物 / 情绪 / 风格 / 记忆 / 学习 / 频道 / 审核
- 高级行：房间 / 参数 / 运行状态 / 体检 / 数据 / 插件 / 首启
- 响应式、主题、键盘/aria 复用现有组件
- 截图：`docs/evals/screenshots/v70-p0-mind.png`、`v70-p6-mind.png`

### 情绪

- 唯一真源：`lib/persona/state.js` 六维 × 三层
- 十类投影：`lib/self/emotion-labels.js`
- 亲密度/信任六档：`lib/self/trust.js`
- 账本：`lib/self/accounts.js`（复用 promises/boundaries/repair）
- 组合情绪：`lib/self/emotion-combos.js`
- 冲突提醒：`lib/self/conflict.js`
- 孤独≠抑郁：`lib/self/inner-drive.js`
- 对话信号→情绪：`lib/self/emotion-signal.js`
- 历史/回滚：`emotionHistory` / `rollbackEmotion`

### 人格/风格

- 核心层快照：`lib/cards/core.js`
- 旋钮/声音画像：`lib/self/style-profile.js`
- 来源风格库：`lib/self/style-library.js`
- 每日演化/暂停/漂移：`lib/self/style-evolution.js`

### 梗/表情

- 6792 条梗词库：`data/memes.db`
- 查询/注入：`lib/learn/memewiki.js`
- 40 个语义 emoji：`lib/self/emoji.js`
- 自定义 PNG 包：`lib/self/emoji-packs.js`

### 记忆/关系

- 每日摘要：`lib/self/memory-digest.js`
- 按人记忆/关系图：复用现有实现
- 对话攒批：`lib/channels/batch.js`

### 频道

- B站：`bili-api.js`（缓存/节流/熔断）、登录、读视频/留言、评论回复 root/parent、审核发送
- 贴吧：`tieba-read/` protobuf 楼层/楼中楼、日报、四道回帖限制
- QQ：OneBot 现有适配器 + `qq-guard.js` 禁自动加人 + 白名单
- 微信：`sendFn` / `DSH_MIND_WECHAT_WEBHOOK`
- 抖音：只读 + 草稿入审核

### 安全

- 入站隔离：`lib/channels/inbound-guard.js`（auto-reply 已接入）
- 出站过滤：`lib/channels/outbound-guard.js`（审核/B站/自动回复已接入）
- 审核、AI 标注、幂等、限频、审计沿用 `review.js`/`policy.js`

## 验证

```
全量 CI：252 文件
pass 1356 / fail 0 / skip 5
1000 轮稳定：18591ms
```

## 已知边界（未完成/未验证）

### 真实账号

- B站真实 Cookie 未提供：无法确认登录/回复真实成功。
- 贴吧真实 BDUSS 未提供：无法确认线上楼层/日报。
- QQ OneBot/NapCat 地址未提供：无法做真实群/私聊联调。
- 微信 webhook 未提供：只做了离线桩。
- 抖音只读/草稿，无真实账号发送。

### QQ 官方 Bot

官方 `@tencent-connect/dsh-qqbot` 是独立插件，需要 `AppID/AppSecret` 与额外连接器依赖。本仓库没有引入运行时依赖，因此未把它塞进核心；如需官方 Bot，按独立 profile 安装，不要和 OneBot 同时接同一会话。

### 真人盲测

盲测包已生成：

```
test-report/blind/pack.json
test-report/blind/sheet.md
```

尚未由真人打分；不能写“通过”。

## 下一步

1. 真实账号联调清单逐项跑
2. 若需要官方 QQ Bot，按独立插件接入
3. 真人盲测
4. 最终 README/发布说明
