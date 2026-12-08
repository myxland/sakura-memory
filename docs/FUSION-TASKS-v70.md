# v70 功能融合与富 UI 任务表

日期：2026-12-08
状态：进行中
源仓库：`E:\WorkSpace\ForDshSearch\`

## 技术结论

- 用户确认：**React**，不是 Vue。
- 客户端继续用 **React**：DSH 浏览器模块表原生提供 `react`，当前 `client.js` 已经是 React（`React.createElement`）。
- 不引入 Vue：会多一份运行时，绕开宿主 slot/theme/locale，且当前单 bundle 无法自然共存。
- **单入口原则（B 方案）**：把现有“人物卡管理”改造成唯一“心智中心”，不新增第二个侧栏入口。
- **单一实现原则**：同一能力只保留一套数据源、一套 API、一套组件；页面只组合已有视图，不复制逻辑。
- 不引入第三方图表/动画库：雷达图、折线、时间线、关系图用 SVG/CSS 手写，保持零运行时依赖。
- UI 仍是一个宿主 panel，多页签组织，不做 iframe、不替换根节点。

## P0 UI 基础

- [x] U-00 现有 UI 盘点：人物卡/房间/宿主档案/参数/状态/数据/导入/通道的复用映射
- [x] U-01 单入口：侧栏改为“心智中心”，七页签为 人物 / 情绪 / 风格 / 记忆 / 学习 / 频道 / 审核
- [x] U-01b 去掉独立“心智中心”二级入口，避免“人物卡管理”和“心智中心”两套
- [x] U-01c 七页签复用现有视图：人物=cards，学习=import，频道=channel，审核=ChannelReviewPanel；情绪/风格进入同一卡片的设置视图
- [x] U-02 共享组件：Tabs、Card、Stat、Toolbar、Modal、Drawer、Toast、Empty、Skeleton
- [x] U-03 设计 token：间距、字号、圆角、动效、层级统一
- [x] U-04 响应式：窄屏单列、宽屏双列、移动端可操作
- [x] U-05 可访问性：键盘、aria、焦点、Esc/遮罩关闭
- [x] U-06 主题：自动/浅/深色全部覆盖新组件

## P0 完成记录（2026-12-08）

- 七个主视图已统一：人物 / 情绪 / 风格 / 记忆 / 学习 / 频道 / 审核；高级为工具抽屉，不是第八个平行入口。
- 复用现有 `S`/`C`/`EmptyState`/`ChartCard`/`ToastStack`/`ChannelReviewPanel`，没有新增第二套组件或状态。
- 卡片详情记忆页签改名「记忆册」，与顶层「记忆」区分。
- 复用已有响应式 `useNarrow`、主题 `THEME_MODES`、焦点样式与 aria 结构。

- 侧栏唯一入口改为“心智中心”，不再新增第二个入口。
- 主 tab 已统一为：人物 / 情绪 / 风格 / 记忆 / 学习 / 频道 / 审核；高级行放参数/运行状态/体检/数据/插件/房间/首启。
- 情绪、风格只做入口，打开同一张人物卡的设置，不复制状态。
- 审核 tab 复用 `ChannelReviewPanel`。
- 卡片详情里的记忆页签改为「记忆册」，避免与顶层「记忆」同名。
- `client-dataflow` 167/167、`client-runtime` 6/6、`client-bundle` 7/7。

## P1 实现原则（2026-12-08 定）

- **不新建第二套情绪状态。** `lib/persona/state.js` 的六维 × 三层是唯一真源。
- 十类情绪是六维的**投影**（`lib/self/emotion-labels.js`），不是十个独立落盘数值。
- 信任/账本/组合情绪作为关系层另算，但读同一份事件与状态，不复制情绪数值。
- 先做投影、注入、UI；再做信任/账本，避免一次改坏核心状态。

## P1 情绪系统

- [x] E-01 十维情绪模型（好奇/开心/担心/难过/闷/累/吃醋/生气/惊讶/压力）
- [x] E-02 半衰期衰减与上下限
- [x] E-03 亲密度轴
- [x] E-04 信任六档
- [x] E-05 承诺账/边界账/拒绝账/和解账
- [x] E-06 组合情绪 10 组（只影响语气，不给名字）
- [x] E-07 吵架触发与里程碑（触发为提醒，里程碑读关系阶段）
- [x] E-08 fish-mood 的孤独≠抑郁、好感≠讨厌
- [x] E-09 每轮事件 → 情绪更新
- [x] E-10 情绪 brief 注入
- [x] E-11 情绪雷达/账本/时间线 UI（卡片内十类条形 + 关系/账本/内驱/冲突）
- [x] E-12 状态版本/回滚/测试

## P1 进度

- 十类投影与最小注入完成：`emotion-labels.js` + `emotionLabelBrief`。
- `affectBody` 已返回十类与 top3，人物卡面板显示。
- 现有 `advance` 半衰期继续作为唯一衰减实现。
- 测试：EMO-1 pass；client-dataflow 167/167。

## P1 进度（补充）

- 亲密度轴与信任六档完成：`lib/self/trust.js`，从关系强度 + 现有情绪连接投影，不落新状态。
- `affectBody` 返回 trust/trustText，人物卡面板显示。
- 测试：TRUST-1 pass。

## P1 进度（账本/组合）

- 账本：`lib/self/accounts.js` 复用 promises/boundaries/repair，不建新表。
- 组合：`lib/self/emotion-combos.js` 只输出语气，不报组合名。
- `affectBody` 返回 accounts/combos；测试 ACC-1、COMBO-1 pass。

## P1 进度（内驱）

- 孤独/抑郁分离：`lib/self/inner-drive.js`，孤独推主动，抑郁压主动。
- `affectBody` 返回 inner/innerText；prompt 增 `inner_drive` 段。
- 测试：DRIVE-1 pass。

## P1 进度（冲突）

- `lib/self/conflict.js` 只读承诺/边界/和解；冷战、逾期承诺、边界压力出提醒。
- 里程碑读现有关系阶段，不新建里程碑表。
- 测试：CONFLICT-1 pass。

## P1 进度（UI）

- 人物卡「更多 → 设置」的情绪面板改为十类条形，并显示信任/账本/内驱/组合/冲突。
- 仍是同一个 `AffectBodyPanel`，没有复制第二套页面。
- client-dataflow 167/167。

## P1 完成记录（2026-12-08）

- 每轮对话信号 → 六维 delta：`lib/self/emotion-signal.js`，仍只写唯一 emotion state。
- 情绪历史/回滚：`rememberEmotion`/`emotionHistory`/`rollbackEmotion`，只保留最近 20 份。
- 测试：EMO-2、EMO-3 pass；P1 全项完成。

## P2 人格与风格

- [x] S-01 核心层锁定：名字/自称/称呼/底线（快照/比较，风格演化不写卡片）
- [x] S-02 性格旋钮：抽象/毒舌/温柔/话痨/发图
- [x] S-03 声音画像：句长/标点/高频词/语气词/句式/口癖
- [x] S-04 按来源风格库：贴吧吧名/B站分区/QQ群
- [x] S-05 高赞样本入库、过滤水楼/广告
- [x] S-06 风格检索（bigram + 长度 + 赞数）
- [x] S-07 每日最多一次演化、每次最多一个旋钮 ±1
- [x] S-08 版本快照/回滚/漂移报告
- [x] S-09 被删帖/负反馈自动暂停演化
- [x] S-10 风格 brief 稳定注入
- [x] S-11 风格画像/演化时间线/回滚 UI
- [ ] S-12 测试

## P2 进度

- 五个旋钮：`deriveKnobs` + `setStyleKnobs`，存进现有 style_profile JSON，不建第二套。
- 声音画像：`analyzeVoice`，只存统计/高频词/语气词，不存原句。
- 风格库：`lib/self/style-library.js`，按来源最多 40 条，过滤水楼/广告，按 bigram+赞数检索。
- 版本/回滚：沿用 `style_profiles` 历史；修复同毫秒历史 id 冲突。
- UI：StyleProfilePanel 显示旋钮、声音、来源和参考。
- 测试：LIB-1、STY-1 pass。

## P2 进度（演化）

- 每日一次、单旋钮 ±1、1–3 条样本：`lib/self/style-evolution.js`。
- 暂停/恢复/漂移报告；最近 7 天负反馈 ≥3 自动拒绝演化。
- UI 增加旋钮选择、演化、漂移、暂停/恢复。
- 测试：EVO-1 pass。

## P2 完成记录

- 核心层：`lib/cards/core.js` 快照/比较；风格演化只写 style_profiles，不写人物卡。
- 测试：CORE-1 pass；P2 全项完成。

## P3 梗与表情

- [x] M-01 梗词库 SQLite 接入
- [x] M-02 精确/别名/前缀/包含匹配
- [x] M-03 只对“像在问梗”的消息注入
- [x] M-04 串子尺度/安全过滤
- [x] M-05 梗百科 UI：查/增/改/删/反馈
- [x] M-06 40 个语义 emoji key
- [x] M-07 表情包 pack 模型/尺寸/频率
- [x] M-08 表情包管理 UI
- [ ] M-09 测试

## P3 进度

- 梗词库：`data/memes.db`（6792 条，17MB）已落库。
- 查询/别名/前后缀/包含匹配：`lib/learn/memewiki.js`。
- 只对“像在问梗”的消息注入一条；测试 MEME-1 pass。
- 尚未做词条管理 UI 与串子尺度。

## P3 进度（表情/UI）

- 40 个语义 key + 规范 Unicode：`lib/self/emoji.js`。
- 频率/尺寸/pack 设置，默认关闭；开启后注入表情协议。
- 梗百科和表情面板已进设置页；测试 EMOJI-1、MEME-1。
- 尚未做自定义图片包上传与串子尺度。

## P4 进度

- 每日摘要：`lib/self/memory-digest.js`，memories 投影 + 当天缓存 + KEK 解密。
- 注入 `memory_digest`，设置页可读取/重建。
- 测试：DIGEST-1 pass。
- 按人记忆/关系图已有现成实现，后续只补 UI/攒批。

## P3 完成记录

- 自定义 PNG 包：`lib/self/emoji-packs.js`，保存 pack.json + 每个 key 一张 PNG。
- 设置页可上传、切换包、调尺寸/频率。
- 测试：PACK-1 pass；P3 全项完成。

## P4 记忆与关系

- [x] R-01 每日记忆摘要（稳定、可缓存）
- [x] R-02 按人记忆（QQ/微信/贴吧）
- [x] R-03 记忆账本 UI：待确认/忘记/恢复
- [x] R-04 关系图谱 UI
- [x] R-05 对话攒批（等他说完再回）
- [ ] R-06 测试

## P4 完成记录

- 每日摘要：当天缓存 + KEK 解密。
- 按人记忆/关系图/记忆账本复用已有数据层和 UI。
- 对话攒批：`lib/channels/batch.js`，`autoReplyInbox` 支持 `quietMs`；默认 0 保持旧行为。
- 测试：DIGEST-1、BATCH-1 pass。

## P5 频道

- [x] C-01 B站 WBI 签名/缓存/节流/熔断
- [x] C-02 B站登录/扫码/凭证存储
- [x] C-03 B站看视频/留言/字幕
- [ ] C-04 B站评论/动态/私信草稿
- [x] C-05 B站审核后发送/判重/额度
- [ ] C-06 贴吧楼层/楼中楼 protobuf
- [ ] C-07 贴吧读帖/日报/签到/峰谷
- [ ] C-08 贴吧回帖四道限制 + 风格库
- [ ] C-09 QQ 官方 Bot 适配
- [ ] C-10 QQ OneBot 群策略/白名单/配对码
- [x] C-11 微信适配器（sendFn/webhook，仍需审核）
- [x] C-12 抖音只读/草稿/审核
- [ ] C-13 频道 UI：账号/额度/开关/白名单
- [ ] C-14 测试

## P5 进度（B站）

- 请求层：`lib/channels/bili-api.js`，24h 元信息缓存、300ms 节流、412/-352 熔断。
- 登录/Cookie 配置、看视频/留言、审核后发送沿用现有 B站链路。
- BAPI-1、BW-1/BW-2 pass。
- 评论/动态/私信草稿、贴吧/QQ/微信/抖音待做。

## P5 进度（贴吧）

- 已接入贴吧 protobuf 楼层/楼中楼读取：`lib/channels/tieba-read/`。
- API：`tiebaThread`、`tiebaSubReplies`、`tiebaLogin`。
- 需要 `TIEBA_BDUSS` 或 `$DSH_HOME/tieba/BDUSS.txt`；测试 TIEBA-READ-1。

## P5 进度（贴吧日报/UI）

- 日报：`lib/channels/tieba-duty.js`，从列表生成 markdown 并落盘。
- API：`tiebaReport`；设置页贴吧面板可读楼层/生成日报。
- 签到/峰谷排班未做；测试 TIEBA-DUTY-1。

## P5 进度（贴吧限制）

- 四道限制：`lib/channels/tieba-limits.js`，复用 channel_reviews；每轮/每日/间隔/去重。
- `outingPost` 与审核后发送都先过限制。
- 测试：TIEBA-LIMIT-1 pass。

## P5 进度（QQ）

- 硬规则：`lib/channels/qq-guard.js`，自动加好友/加群、拉群、邀请入群一律拒绝。
- 会话必须白名单；空白名单拒绝。
- 测试：QQ-GUARD-1 pass。

## P5 进度（微信）

- 微信支持 `sendFn` 或 `DSH_MIND_WECHAT_WEBHOOK`；发送仍走统一审核/白名单。
- 测试：WECHAT-1 pass。
- 抖音仍为只读适配器，草稿/审核待做。

## P5 进度（抖音）

- 抖音保持只读适配器；草稿统一进 `channel_reviews`，不直接发。
- 设置页抖音面板可填链接/草稿并入审核。
- 测试：DOUYIN-1 pass。

## P6 安全与审计

- [x] A-01 所有外发强制 AI 标注
- [x] A-02 本地审核队列
- [x] A-03 入站文本隔离（auto-reply 已接入）
- [x] A-04 出站过滤（路径/链接/凭证）
- [x] A-05 限频/幂等/额度/审计
- [x] A-06 禁止自动加好友/加群
- [x] A-07 测试

## P6 进度

- 出站过滤：`lib/channels/outbound-guard.js`，审核发送前挡路径/链接/凭证。
- 入站隔离：`lib/channels/inbound-guard.js`，归一化/扫描/边界/fail-closed；已测，尚未强制接入普通聊天。
- AI 标注、审核、幂等、限频、禁自动加人沿用已有实现。
- 测试：GUARD-1 pass。

## P6 完成记录

- 入站隔离已接入 auto-reply：外部消息先 guardInbound，再交给生成器。
- 普通聊天正文不强制包裹，避免破坏自然对话。

## P7 验收

- [ ] V-01 单元/验收测试
- [ ] V-02 客户端 bundle 契约
- [ ] V-03 真实页面截图验收
- [ ] V-04 1000 轮稳定
- [ ] V-05 真人盲测
- [ ] V-06 docs/README/commit/push

## 实施顺序

```
P0 → P1 → P2 → P3 → P4 → P5 → P6 → P7
```

每个任务必须附：

- 改动文件
- 测试命令
- 原始输出
- 退出码
- 截图（UI 项）


## P8 进度

- 顶层已收敛为 4 组 + 系统：人物 / 记忆 / 内心 / 频道 / 系统。
- 高级行默认隐藏，点「高级」展开。
- 仍单入口、单数据源；测试 client-dataflow 167/167。
- 宽屏/窄屏/深浅色截图待补。

## P8 菜单信息架构（P5/P7 完成后）

- [x] U-10 顶层从“七页签 + 高级行”收敛为 4 个分组 + 系统齿轮
  - 人物：人物卡 / 房间 / 宿主档案
  - 内心：情绪 / 风格
  - 记忆：记忆 / 学习 / 关系图
  - 频道：B站 / 贴吧 / QQ / 微信 / 抖音 / 审核
  - 系统齿轮：参数 / 运行状态 / 体检 / 数据 / 插件 / 首启
- [x] U-11 二级导航：组内子页签，不再把所有页签平铺（当前先把高级行默认隐藏）
- [ ] U-12 移动端：分组折叠，只保留当前组
- [x] U-13 保持单入口与单一数据源，不新增重复页面
- [ ] U-14 截图验收：宽屏/窄屏/深浅色
