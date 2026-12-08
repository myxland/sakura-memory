# DSH-MIND 使用与组件手册 v1.0

更新：2026-12-05  
适用：`E:\WorkSpace\PersonalMemory` / DSH 桌面 profile `desktop`

---

## 0. 它是什么

DSH-MIND 是挂在 DeepSeek Harness（DSH）上的**人物聊天与长期记忆插件**。

它提供：

- 人物卡
- 人格与说话方式
- 长期记忆
- 人物/关系
- 房间多人聊天
- 任务回执与交接
- 学习、外出、活动
- 本地向量检索
- 管理 UI
- MCP / OpenAI 兼容接口

它不提供：

- 模型本身
- 外部账号（微信/贴吧等）
- 多设备同步
- 多模态理解

---

## 1. 快速开始

### 1.1 依赖

在仓库根目录：

```sh
npm install
```

可选但推荐：

```sh
npm install onnxruntime-node
```

`onnxruntime-node` 用于本地 embedding；没有它时向量检索降级，不影响基本聊天。

### 1.2 本地 embedding 模型

路径：

```
E:\WorkSpace\PersonalMemory\models\bge-small-zh-onnx\
  onnx\model_quantized.onnx
  vocab.txt
  config.json
  tokenizer.json
```

模型：

```
bge-small-zh-v1.5
512 维
约 24 MB
sha256: 15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc
```

`models/` 在 `.gitignore`，不会随 git 提交。新机器要单独放模型。

检查：

```sh
node scripts/check-embedding.mjs
```

预期：

```
✅ 本地 embedding 模型：... sha=15b717c382bc
```

可用环境变量覆盖模型目录：

```sh
DSH_MIND_MODEL_DIR=E:\path\to\bge-small-zh-onnx
```

### 1.3 DSH profile

`dsh-mind` 必须链接到**仓库根目录**，不是 `source/`：

```
C:\Users\<你>\.dsh\profiles\desktop\package.json
  "dsh-mind": "link:E:/WorkSpace/PersonalMemory"
```

以及：

```
C:\Users\<你>\.dsh\profiles\desktop\node_modules\dsh-mind
  → E:\WorkSpace\PersonalMemory
```

检查：

```sh
node scripts/check-profile.mjs
```

预期 8/8。

### 1.4 重启

改后端代码后必须：

```
完全退出 DSH → 重新启动
```

刷新页面不够。插件后端是进程启动时加载的。

---

## 2. 数据放哪

```
~/.dsh-mind/
  mind.db                     宿主库
  cards.json                  卡注册表
  cards/<id>.md               活动卡本体
  cards/<id>/data/mind.db     每卡独立记忆库
  cards/<id>/relations.json   关系 sidecar
  backups/                    备份
  migration-backups/          迁移前备份
  failures.json               最近失败
```

注意：

```
仓库里的 cards/ 是种子卡，不是活动卡。
活动卡在 ~/.dsh-mind/cards/<id>.md。
```

只改 `cards/小樱.md`，不会改正在用的卡。要改活动卡：

- 用 UI 编辑，或
- 明确把种子覆盖到 `~/.dsh-mind/cards/<id>.md`

---

## 3. 功能清单

### 3.1 人物卡

- 建卡/向导/删除/绑定
- 身份、时间锚点、六维、规则
- 说话方式、例句、喜欢/讨厌
- 关系表
- 目标、恐惧、底线、触发、冲突修复
- 示例对话、反应表
- 世界、作息、知识边界
- 开场白/备选开场
- 卡面/头像
- lint 校对

### 3.2 人格

- 稳定人格前缀
- 动态状态/记忆尾部
- 六维状态
- 八维情绪标签（展示）
- 身体派生状态（展示/语气）
- 人格一致性诊断（T1/T2/T3）
- 漂移、习惯、经历、看法

### 3.3 记忆

- 写入 / 召回 / 编辑 / 合并
- FTS 字面召回
- 本地 embedding 语义召回
- 邻接扩展
- 关键句索引
- 章节/话题
- 记忆温度、隔离、归档
- 备份、恢复、迁移
- 记忆审计/导出

### 3.4 人物与关系

- persons 人物库
- 别名
- 事实、印象、经历、教训
- 卡关系同步
- 角色/阶段
- 角色权限
- 关系人简报
- 指代消解

### 3.5 房间

- 创建房间
- 多卡同聊
- 自动接力
- 轮次/冷却/停用词
- 房间设置

### 3.6 任务

- `task_runs`
- `task_decisions`
- `tool_receipts`
- `resolveTaskContext`
- 交接 UI
- E2E 脚本

### 3.7 学习/外出

- 文章学习
- 兴趣/风格/立场候选
- 贴吧/浏览器外出
- 草稿/发布节流

### 3.8 接口

- MCP JSON-RPC
- OpenAI 兼容非流式接口
- 本地 HTTP API

### 3.9 UI

- 人物卡列表/详情
- 记忆/关系/成长
- 任务交接
- 深搜/回源
- 星图/承诺卡
- 关系阶段/修复
- 八维/身体
- 人格包
- 通知中心
- 定时任务
- 备份/诊断
- 卡片资料/世界/作息

---

## 4. HTTP API

所有接口都在 DSH 页面同源下：

```
/api/dsh-mind/*
```

### 4.1 路由

| 路由 | 用途 |
|---|---|
| `/api/dsh-mind/cards` | 卡、记忆、任务、深搜、星图、卡片资料 |
| `/api/dsh-mind/onboard` | 首启 |
| `/api/dsh-mind/import` | 导入 |
| `/api/dsh-mind/remember` | 写记忆 |
| `/api/dsh-mind/recall` | 召回 |
| `/api/dsh-mind/identity` | 身份包 |
| `/api/dsh-mind/learn` | 学习 |
| `/api/dsh-mind/diagnostics` | 自检、人格、任务、备份、诊断 |
| `/api/dsh-mind/mcp` | MCP JSON-RPC |
| `/api/dsh-mind/openai/v1/chat/completions` | OpenAI 兼容 |
| `/api/dsh-mind/channels` | 通道 |
| `/api/dsh-mind/napcat` | NapCat |
| `/api/dsh-mind/rooms` | 房间 |
| `/api/dsh-mind/growth` | 成长 |
| `/api/dsh-mind/persons` | 人物 |
| `/api/dsh-mind/traces` | 轨迹 |
| `/api/dsh-mind/status` | 状态 |
| `/api/dsh-mind/params` | 参数 |

### 4.2 常用 cards op

```
list
get
create
update
delete
cardContext
cardContextSearch
cardExplain
memoryDetail
memoryTimeline
deepSearch
memoryGraph
promiseCards
settlePromise
taskRun / taskDecision / taskReceipt / taskContext / taskRuns
importDialogue
scheduleTaskAdd / scheduleTaskList / scheduleTaskDue / scheduleTaskDone
```

### 4.3 常用 diagnostics op

```
selfcheck
llmInfo
profiles
complete
evalRound
evalPersona
personaStateGet / personaStateRecord / personaDiagnose
exportBundle / importBundle
backupVerify
diagPack
notices
features
hostCaps
taskRun / taskDecision / taskReceipt / taskContext / taskRuns
```

---

## 5. MCP

端点：

```
POST /api/dsh-mind/mcp
Content-Type: application/json
```

支持：

- `initialize`
- `tools/list`
- `tools/call`
- `ping`

工具：

| 工具 | 作用 |
|---|---|
| `memory_search` | 搜记忆 |
| `memory_remember` | 写记忆 |
| `persona_state` | 读人格状态 |
| `task_context` | 解析任务交接 |

示例：

```json
{"jsonrpc":"2.0","id":1,"method":"initialize"}
```

---

## 6. OpenAI 兼容

端点：

```
POST /api/dsh-mind/openai/v1/chat/completions
```

特点：

- 非流式
- 复用人格/会话模型
- 没有额外鉴权层
- 只适合本机

---

## 7. 本地 embedding

### 7.1 用在哪

- 记忆语义召回
- `cardContextSearch` 的资料向量检索
- 向量覆盖/补算

### 7.2 什么时候不可用

- 模型文件缺失
- `onnxruntime-node` 未安装
- 模型路径错

此时：

```
记忆 sem 分量 = 0
cardContextSearch → lexical 回退
```

不会崩。

### 7.3 怎么确认

```sh
node scripts/check-embedding.mjs
```

或调用：

```
POST /api/dsh-mind/cards
{"op":"cardContextSearch","id":"...","query":"现在几点了"}
```

返回：

```
mode: "vector"
```

如果：

```
mode: "lexical"
```

说明向量不可用，但功能仍可用。

### 7.4 当前状态

本地模型已验证可用。

在线 embedding：

```
当前代码没有配置在线 embedding endpoint/key/model。
```

如果以后要接在线：

- 增加 endpoint/key/model 配置
- 保留本地优先
- 在线失败回落本地/关键词

---

## 8. 人格上下文怎么进

不是整张卡。

### 稳定前缀

- 宪法
- 身份
- 时间锚点
- 一句话性格
- 六维
- 行为规则
- 说话方式
- 例子
- 目标/恐惧/底线/触发
- 与“你”的关系

### 动态尾部

- 当前状态
- 相关记忆
- 提到的人
- 世界/作息（按需）
- 承诺/目标/未了

### 人物

提到某人：

- 关系
- 角色/阶段
- 事实
- 印象
- 经历

没提名字但出现“她/他”：

- 最近人物
- 唯一候选
- 多候选提示追问

---

## 9. 备份与恢复

- 备份不含 KEK
- 恢复只到新目录，不覆盖现有数据
- 恢复前先验证
- `backupVerify` / 数据页 UI

---

## 10. 测试

```sh
node scripts/ci.mjs
node test/accept/person-sync.mjs
node test/accept/person-access.mjs
node test/accept/coref.mjs
node test/accept/card-context.mjs
node test/accept/memory-audience.mjs
node scripts/v58-live-check.mjs
```

当前基线：

```
CI：204 文件
pass 1298 / fail 0 / skip 5
```

---

## 11. 常见问题

### `unknown op`

后端旧了。完全退出 DSH，重新启动。

### embedding 不生效

1. `models/bge-small-zh-onnx` 是否存在
2. `onnxruntime-node` 是否安装
3. `check-embedding.mjs`
4. 重启 DSH

### 改了仓库卡，活动卡没变

正常：

```
cards/ 是种子
~/.dsh-mind/cards/<id>.md 才是活动卡
```

### 卡面板不出现

1. `check-profile.mjs`
2. profile 链接是否指向仓库根目录
3. 重启 DSH

### 模型路径

`DSH_MIND_MODEL_DIR` 可覆盖。

---

## 12. 已知边界

- F44：宿主无 `openSession`，不能真实跳会话
- F71：宿主单 bundle，不能真分包
- 多设备同步：未实现
- 多模态：未实现
- 在线 embedding：未配置
- 外部通道：无账号未联调
- 人格/检索分数会受模型采样影响

---

## 13. 文档索引

- [DSH-MIND-v1.0.md](DSH-MIND-v1.0.md)：状态、评测、自查
- [RC-v1.0.md](RC-v1.0.md)：发布候选
- [PERSONA-ATTRIBUTE-AUDIT.md](PERSONA-ATTRIBUTE-AUDIT.md)：人物属性审计
- [V55-SELF-TEST-REPORT.md](V55-SELF-TEST-REPORT.md)：测试报告
- [V54-BATCH-PLAN.md](V54-BATCH-PLAN.md)：三批交付
- [CHANNELS.md](CHANNELS.md)：通道
- [TEST-PLAN.md](TEST-PLAN.md)：测试计划
- [THREAT-MODEL.md](THREAT-MODEL.md)：威胁模型

### 7.5 运行验证（2026-12-05）

```
cardContextSearch: ok
mode: vector
top: 23:00-07:00 睡觉 / 07:00-08:00 起床 / 18:00-20:00 回家
```

本地 embedding 已在真实 DSH 进程中生效。

### 7.6 在线 embedding（可选）

配置文件：

```
E:\WorkSpace\PersonalMemory\embedding.txt
```

格式：

```
key: <api-key>
openApi兼容url: https://.../v1
模型名称: text-embedding-v2
维度: 1536
```

已被 `.gitignore` 排除，不会提交。

优先级：

```sh
# 默认本地优先
# 想强制在线：
DSH_MIND_EMBEDDING_PREFER=online
```

行为：

```
本地 BGE 优先
在线可用时作为回退
强制 online 时先在线
失败 → 关键词/意图
```

在线维度 1536，只用于 `cardContextSearch` 的即时向量；不写入 512 维记忆向量库。

已验证：

```
model: text-embedding-v2
dim: 1536
embedOne: 1536 维
```

## 14. 人物模式

顶部「人物模式 / 管理模式」按钮：

- 人物模式：隐藏参数、高级页签，只保留人物卡、房间、宿主档案
- 管理模式：恢复全部页签

状态保存在：

```
localStorage: dsh-mind.personaMode
```

默认关闭，避免影响现有管理流程。

这是插件内人物模式；不是独立 DSH profile。

### 7.7 页面内配置

顶部「参数」页 →「Embedding 配置」面板（人物模式下先切回管理模式）：

- URL
- 模型名
- 维度
- API Key（password，留空保留原 key）
- 本地优先 / 在线优先

保存后写入 `embedding.txt`，需重启 DSH 生效。

页面只显示 masked key。

### 1.5 人物聊天专用 profile

生成：

```sh
node scripts/create-persona-profile.mjs --profile=dsh-persona
```

会创建：

```
~/.dsh/profiles/dsh-persona/
```

包含：

- `@deepseek-ai/dsh-base`
- `@deepseek-ai/dsh-web-app`
- `dsh-mind`

并生成所有活动卡的 preset。

检查：

```sh
node scripts/check-profile.mjs "%USERPROFILE%\.dsh\profiles\dsh-persona"
```

启动时选择 `dsh-persona` profile（或 DSH 启动器的 profile 选择）。

如果只想用默认 `desktop` profile，不需要创建这个。

## 14. 上下文与压缩

DSH 自带压缩能力，不需要插件自己重写聊天历史。

- 自动压缩：`dsh-compaction-basic`
- 手动压缩：`/compact`
- 工具结果修剪：`dsh-compaction-tool-result-pruner`

默认策略：

- 约 80% 窗口压力时触发
- 保留最近约 16% 逐字历史
- 老历史由模型摘要替换
- 溢出错误后先压缩再重试

调参示例（profile patch）：

```yaml
- id: compaction-basic
  name: '@deepseek-ai/dsh-compaction-basic'
  config:
    thresholdRatio: 0.75
    retainRatio: 0.16
    headroomTokens: 32768
    maxTokens: 8192
```

插件侧建议：

- 人物前缀保持稳定（利于缓存）
- 记忆只注入 top-k，不把整库塞进去
- 世界/作息按需注入
- 工具输出尽量截断
- 长会话用 `/compact`，不要靠新会话硬切
- 重要事实落记忆，不依赖聊天历史

当前人物卡注入：

```
小樱 brief ≈ 1264 字
知世 brief ≈ 1309 字
新增原作 ≈ 300 字
```

约 1–1.3k tokens，卡本身不是主要压力。

## 15. 记忆索引与预算

新增 `memoryIndexBrief`：

```
【记忆索引】记忆 123 条；人：知世、妈妈；未了：…；目标：…；要细节用 mind_recall("关键词") 查
```

它只给目录，不塞正文。

新增 Config：

```yaml
context:
  memoryK: 8
  recentMemories: 3
  personLimit: 2
  worldLimit: 3
  indexChars: 300
  stateChars: 600
```

`buildInjection` 会读 `config.context`，不再全部硬编码。

测试：

```
node test/accept/memory-index.mjs
MI-1 pass
```
