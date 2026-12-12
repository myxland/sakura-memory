# dsh-mind

[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

**给人物卡以长期记忆、人格状态、关系与房间的 DSH 本地插件。**

`dsh-mind` 不是另一个通用向量数据库，也不是“把聊天记录塞进提示词”的套壳。  
它把长期关系拆成可审计的层：

```text
原话（L0）
  → 片段 / 记忆（L1.5 / L-Sem）
  → 来源可回的心智状态（mental state）
  → 本轮选择（states + episodes）
  → 证据检查
  → 自然回复
  → 可评测的 SMR
```

项目当前是 **DSH 客户端插件**，不是独立应用。  
系统未上线，只维护最新实现，不做旧版本兼容。

---

## 目录

- [为什么做](#为什么做)
- [能力总览](#能力总览)
- [架构](#架构)
- [记忆与状态](#记忆与状态)
- [人物、关系与房间](#人物关系与房间)
- [真实模型评测](#真实模型评测)
- [快速开始](#快速开始)
- [测试](#测试)
- [数据与安全](#数据与安全)
- [研究参考与差异](#研究参考与差异)
- [边界与路线](#边界与路线)
- [文档](#文档)
- [License](#license)

---

## 为什么做

大多数“AI 记忆”系统解决的是：

```text
过去说过什么 → 找出来 → 塞进上下文
```

真实长期陪伴还需要：

```text
她记得的事，是否变成了她此刻的态度？
她现在该靠近，还是该退后？
上次没聊完的事，现在该不该提？
她说的这句话，有没有原话支撑？
```

`dsh-mind` 的核心不是“存更多”，而是：

```text
事件是真源
状态是投影
选择是策略
回复要能回源
评测要看“会不会用”，不只看“记不记得”
```

---

## 能力总览

### 1. 事件溯源式长期记忆

- L0 按月 SQLite 分库，原话可查
- `arc:<ulid>` 门牌，记忆/状态/回复都能回源
- FTS5 关键词检索
- L1.5 片段：同一会话按时间/条数切段，只做定位，不写总结
- L-Sem 语义记忆：事实、偏好、事件、来源
- 删除、撤回、墓碑、容量与健康检查
- 备份/恢复：不复活已删除 shard

### 2. 心智状态投影

12 个通用状态槽：

```text
character.identity / principles / current_state
user.profile / preferences / current_needs / sensitivities
relationship.trust / commitments / conflicts
shared.open_loops / significant_events
```

6 个群体状态槽：

```text
group.roles / shared_events / alliances
group.open_loops / commitments / rules
```

每条状态带：

```text
source_refs
confidence
epistemic: observed | inferred
visibility
valid_from / valid_to
status: active | superseded
```

状态不是第二真源：

```text
原话/事件 → 状态投影
状态可以变，原话不能改
推断必须标 inferred
没有来源的状态不得进入提示词
```

### 3. 回合级状态选择

不是“有记忆就塞”，而是：

```text
场景 + 当前话语 + 关系 + 状态 + 候选原话
→ 最多 2 个状态
→ 最多 2 段原话
→ 字符预算
→ 证据检查
→ dropped 原因
→ trace
```

状态分：

```text
required / supportive / irrelevant
```

### 4. 自动 consolidation

聊天消息进入：

```text
captureAutoFacts
→ consolidateAutoFacts
→ person_facts / person_preferences / person_episodes
→ ensureMentalStates
```

增量规则：

```text
源签名没变 → 不重建
源变了 → 只更新受影响状态
旧状态 → superseded
```

### 5. 记忆合并与关联

- 同内容记忆合并
- 重复条 `archived + superseded`
- `memory_links` 关联
- 现有记忆星图显示关联边
- 不再让同一件事占多个记忆名额

### 6. 人物、关系与表达

- 人物卡：身份、原则、语气、反应、世界、作息
- 人格因果链：特质变化带证据
- 特质候选：准入/提交/回滚
- 关系阶段与 repair
- 场景 register
- 回合计划：说/不说/长度/追问/收尾
- 情绪真实性
- 风格演化
- 生活感与记忆回扣
- BDI 摘要：信念/需要/未完成承诺，标记“未确认”

### 7. 房间与群体

- 多卡同聊
- 点名/投递
- 公开/私密（用户视图 `***`）
- 离线 pending
- 自动接力、冷却、轮次上限
- 房间消息写入 L0
- 群角色/私下互动自动投影
- 群状态按可见性过滤

### 8. 频道与边界

- B 站匿名只读
- 贴吧读吧/读帖/日报；回帖需 BDUSS 与外出开关
- QQ / NapCat OneBot v11：出站、原生入站、HMAC-SHA1、QQ 白名单
- 微信 / 抖音：只读或草稿适配，不假装已全量接入
- 审核、AI 标注、限频

### 9. 能力中心

`高级 → 插件 → 能力中心`：

- 运行时 / SQLite / 数据目录 / KEK
- 本地 BGE / onnxruntime / 在线 embedding
- Playwright / Edge / 贴吧登录
- QQ/NapCat / 白名单 / 微信 / 抖音
- L0 归档 / 容量 / 锚点 / 备份
- 写锁 / 只读 / 启动完整性

只做检测与引导，不静默安装。

### 10. 真实模型 SMR

单轮：

```text
deepseek-flash 生成
deepseek-v4-pro 独立 judge
20/20
```

多轮：

```text
5 个场景 × 2 轮
deepseek-flash 生成
deepseek-v4-pro 独立 judge
5/5
```

评测覆盖：

```text
承诺 / 未完话题 / 信任 / 边界 / 当前需要
```

> SMR 当前是工程验收，不等同于真人盲测或公开 benchmark 复现。

---

## 架构

### 组件总览

```mermaid
flowchart TB
    U["用户 / DSH 会话"] --> H["DSH 宿主"]
    H --> A["dsh-mind 适配层<br/>routes / tools / prompt"]
    A --> C["共享核心"]
    C --> L0["L0 原话事件<br/>月库 + arc 门牌"]
    C --> M["L-Sem 记忆<br/>FTS / 向量 / 片段"]
    C --> P["人格 / 关系 / 场景 / 回合"]
    C --> S["心智状态<br/>12 通用 + 6 群体"]
    L0 --> M
    M --> SEL["回合选择器<br/>2 状态 + 2 原话"]
    S --> SEL
    SEL --> E["证据检查<br/>来源 / 支撑 / 可见性"]
    E --> G["回复生成"]
```

### 一次聊天的装配流程

```mermaid
sequenceDiagram
    participant U as 用户
    participant H as DSH 宿主
    participant M as dsh-mind
    participant L as L0 / arc
    participant S as 状态 / 选择器
    participant G as 模型

    U->>H: 发消息
    H->>M: 会话事件
    M->>L: 写入原话 + arc
    M->>M: 自动事实/偏好/事件抽取
    M->>S: 增量更新心智状态
    M->>S: 选择状态 + 原话
    S-->>M: 选择结果 + trace + 证据
    M->>G: 场景/关系/状态/证据
    G-->>U: 回复
```

### 状态选择与阻断

```mermaid
flowchart LR
    Q["当前话语 + 场景"] --> F["可见性 / 相关性过滤"]
    F --> R["状态排序"]
    R --> B["预算：2 状态 + 2 原话"]
    B --> V["证据检查"]
    V -->|通过| P["进入装配"]
    V -->|不通过| D["丢弃 / 回退"]
```



```text
┌──────────────────────────────────────────────┐
│                  DSH 宿主                     │
│  会话 / 模型 / 工具 / 客户端 Slots / 路由      │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│              dsh-mind 适配层                  │
│  lib/index.js  routes / tools / prompt        │
│  client.js     React 客户端 bundle            │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│                共享核心                       │
│                                              │
│  L0 原话 / arc 门牌 / 月库 / 墓碑             │
│  L1.5 片段 / L-Sem 记忆 / FTS / 向量          │
│  人格 / 关系 / 情绪 / 场景 / 回合             │
│  心智状态投影 / 选择器 / 证据检查              │
│  房间 / 频道 / 审核 / 备份 / 自检             │
└──────────────────────────────────────────────┘
```

### 关键数据流

```text
用户消息
  → 归档 L0（arc）
  → 自动事实/偏好/事件抽取
  → person 层
  → 状态增量投影
  → 选择 2 状态 + 2 原话
  → 证据检查
  → 场景/回合/关系/表达约束
  → 生成
```

### 目录

```text
lib/             后端核心
  archive/       L0 / 片段 / catalog / 墓碑
  sem/           记忆存储、召回、合并、关联
  persona/       人格、状态、选择、场景、回合
  self/          情绪、关系、承诺、修复、日记
  world/         房间、外出
  channels/      频道适配
  cards/         人物卡
  port/          备份、恢复、诊断、迁移工具
client.js        唯一 React 客户端 bundle
cards/           种子人物卡（示例）
test/            验收与回归
scripts/         CI、迁移、盲测包
docs/            当前设计/使用/待办
desktop/         可选 Electron 壳
```

---

## 记忆与状态

### 分层

| 层 | 内容 | 说明 |
|---|---|---|
| L0 | 原话、事件 | 真源，按月分库 |
| L1.5 | 片段 | 定位，不写总结 |
| L-Sem | 事实/偏好/事件/记忆 | 可检索，可回源 |
| L-Self | 情绪/关系/承诺/修复 | 自我与关系状态 |
| L-Persona | 人格卡/原则/语气 | 稳定身份 |
| L-Presence | 在场/主动/提醒 | 生活感 |
| L-Port | 备份/恢复/诊断 | 可迁移 |

### 为什么不是“再来一个记忆库”

```text
原话/事件 = 唯一真源
记忆/片段/状态 = 投影
```

状态可以过期、被替代、被撤销，但原话不能被状态覆盖。

---

## 人物、关系与房间

### 人物卡

一张卡 = 一个长期人格，不是一次性 prompt。

```text
身份 / 原则 / 底线
语气 / 反应 / 对话示例
世界 / 作息
关系距离
```

卡有独立 `dataDir` / `mind.db` / 归档 / 锁，卡之间不共享记忆。

### 关系

- 关系阶段
- 信任与距离
- 承诺
- 冲突与 repair
- 记忆回扣
- 情绪真实性

### 房间

房间只做投递与收回：

```text
每张卡用自己的上下文/记忆
用户看到公开消息
私密消息显示 ***
房间消息进 L0
群状态从公开消息投影
```

---

## 真实模型评测

### 单轮 SMR

```text
op: smrEval
生成: deepseek-official / deepseek-flash
judge: deepseek-official / deepseek-flash
```

当前：

```text
20 / 20
```

### 多轮 SMR

```text
op: smrMultiEval
生成: deepseek-flash
judge: deepseek-v4-pro
```

当前：

```text
5 / 5
```

### 评测诚实边界

```text
SMR 场景是工程构造
judge 是模型判断
尚未做真人盲测
尚未复现公开 benchmark 数据集
```

---

## 快速开始

### 环境

```text
Node >= 22
DSH（客户端插件宿主）
可选：onnxruntime-node / playwright-core
```

运行时依赖：

```json
"dependencies": {}
```

### 作为 DSH bundle

在 profile 的 `dsh.profile.bundles` 中加入 `dsh-mind`，或使用：

```bash
dsh --profile <name> --patch ./cordis.patch.yml
```

`cordis.patch.yml` 会把插件挂到 `mind`。

### 本地检查

```bash
npm run check       # 语法
npm run test:l1     # L1 验收
npm run ci          # 全量 CI
```

### 独立 CLI 自检

```bash
node lib/cli.js status
node lib/cli.js selfcheck
node lib/cli.js backup
```

### 数据目录

```text
~/.dsh-mind/
  mind.db
  cards/<id>/data/mind.db
  archive/YYYY-MM.db
  archive/catalog.db
  memes.db
```

---

## 测试

当前基线：

```text
349 文件
pass 1469 / fail 0 / skip 5
```

覆盖：

```text
L0 月库 / 门牌 / FTS / 墓碑
L1.5 片段
记忆召回 / 合并 / 关联
人物卡 / 房间 / 关系
人格因果链 / 特质候选 / 场景 / 回合
情绪 / 修复 / 承诺 / 日记
心智状态投影 / 选择 / 证据检查
SMR 单轮 / 多轮 / 独立 judge
备份 / 恢复 / 删除 / 容量 / 安全
```

关键测试：

```text
test/accept/mental-state-*.mjs
test/accept/smr-*.mjs
test/accept/room-archive.mjs
test/accept/memory-consolidate.mjs
test/accept/memory-graph.mjs
test/accept/qq-adapter-guard.mjs
test/accept/card-core-audit.mjs
```

---

## 数据与安全

- L0 正文是明文，依赖整盘加密和目录权限
- 备份默认不加密
- L1 外部锚点需显式配置；无锚点恢复默认阻断
- 状态/记忆带可见性，私密消息不进入群体状态
- 删除/撤回有墓碑，不复活
- 敏感字段可用 KEK 加密
- 不在日志/README 中放 token、BDUSS、API key
- `dependencies` 为空；可选能力单独安装

---

## 研究参考与差异

`dsh-mind` 的实现参考了以下工作的问题意识和部分机制。  
**参考不等于复现代码，也不代表使用其数据集或训练权重。**

### 核心参考

- **MindMem / *We Are What We Remember***  
  论文：[arXiv:2611.16223](https://arxiv.org/abs/2611.16223)  
  项目：[jiazhicheng7-ctrl/MindMem](https://github.com/jiazhicheng7-ctrl/MindMem)  
  借鉴：异步状态 consolidation、source-linked states、回合级选择、SMR 评测。  
  差异：没有照搬 40 槽；使用 12+6 槽；没有训练专用 reasoner；状态建立在事件溯源原话上。

- **MemGPT**  
  [arXiv:2310.08560](https://arxiv.org/abs/2310.08560)  
  借鉴：分层内存/工作集思路。  
  差异：没有做模型自编辑内存；保留本地可审计层。

- **Mem0**  
  [arXiv:2504.19413](https://arxiv.org/abs/2504.19413)  
  借鉴：记忆抽取、合并、去重、图关系。  
  差异：不以外部 API/通用记忆服务为中心；保留原话门牌与人物卡。

- **A-Mem**  
  [arXiv:2502.12110](https://arxiv.org/abs/2502.12110)  
  借鉴：记忆之间显式关联。  
  差异：关联只作为投影，不替代事件真源。

- **SimpleMem**  
  [arXiv:2601.02553](https://arxiv.org/abs/2601.02553)  
  借鉴：压缩、多视图、意图检索。  
  差异：原话始终保留，压缩只用于 brief。

- **MemGuide**  
  [AAAI 2026](https://dl.acm.org/doi/abs/10.1609/aaai.v40i36.40313)  
  借鉴：意图对齐、缺失槽。  
  差异：用于关系对话，不是任务型 TOD 槽填充。

- **MapDia**  
  [arXiv:2503.05150](https://arxiv.org/abs/2503.05150)  
  借鉴：历史话题重提时机。  
  差异：只给低优先级提示，不自动刷屏。

- **Self-RAG**  
  [arXiv:2310.11511](https://arxiv.org/abs/2310.11511)  
  借鉴：检索后自检。  
  差异：先做来源/支撑检查，不让模型无限自我循环。

- **DualMem / RoleMemo**  
  [arXiv:2605.25693](https://arxiv.org/abs/2605.25693)  
  借鉴：事实与人格条件化解读分离。  
  差异：用 observed/inferred 和 source_refs 落地。

- **ToMAgent**  
  [arXiv:2501.15355](https://arxiv.org/abs/2501.15355)  
  借鉴：对方心理状态。  
  差异：BDI 只做“未确认”摘要，不冒充诊断。

- **PsyProbe**  
  借鉴：用户状态与信息缺口。  
  差异：只做关系陪伴，不做心理咨询。

### 评测参考

- **MemUse**：[arXiv:2608.24189](https://arxiv.org/abs/2608.24189)  
  直接 QA 与自然对话使用之间的差距。
- **LoCoMo-Plus**：[arXiv:2602.10715](https://arxiv.org/abs/2602.10715)  
  隐含约束与 cue-trigger 断裂。
- **MADial-Bench**：[NAACL 2025](https://aclanthology.org/2025.naacl-long.499.pdf)  
  情绪支持、亲密度、记忆注入。
- **StratMem-Bench**：[arXiv:2604.26243](https://arxiv.org/abs/2604.26243)  
  必需/支持性/无关记忆的策略选择。
- **EverMemBench**：[arXiv:2602.01313](https://arxiv.org/abs/2602.01313)  
  多人群聊长期记忆。

---

## 与同类系统相比

### 和通用记忆系统比

| 维度 | 通用记忆系统 | dsh-mind |
|---|---|---|
| 目标 | 记住事实，回答查询 | 长期人物关系与当下表达 |
| 真源 | 常以摘要/向量为主 | 事件/原话为真源 |
| 状态 | 事实集合 | 带来源、可见性、时效的状态投影 |
| 人物 | 通常无 | 人物卡/原则/语气/关系 |
| 房间 | 通常无 | 多卡投递 + 群体状态 |
| 审计 | 弱 | arc 门牌 + source_refs + trace |
| 评测 | 多为 DQA/召回 | DQA + SMR（知道 vs 会用） |

### 核心差异

```text
1. 不是“记忆更多”，而是“状态可执行、可回源”
2. 不是“相似就注入”，而是“选择 + 证据检查 + 预算”
3. 不是“通用 API”，而是人物卡/关系/房间优先
4. 不是“只测召回”，还测多轮 SMR
```

### 诚实限制

```text
不是公开 benchmark 第一名
没有复现 MemReal-Bench 数据集
没有真人盲测
没有部署真实 L2
真实频道依赖外部凭据
```

---

## 边界与路线

### 已实现

```text
L0 / L1.5 / L-Sem / L-Self / L-Persona / L-Presence
事件溯源、门牌、墓碑、备份恢复
心智状态 12+6、选择器、证据检查
自动 consolidation、记忆合并/关联
人物卡、关系、场景、回合、修复、日记
房间、群状态、频道适配
单轮/多轮 SMR
```

### 未完成/外部

```text
真人盲测
QQ 群授权
QQ 官方 Bot（AppID/AppSecret + adapter）
抖音真实账号
真实通道联调
L2 在线协调服务
```

### 未来方向

- 独立宿主（不依赖 DSH）
- 多轮/长期群聊 benchmark
- 独立 judge 与人工校准
- 更完整的跨设备/加密同步
- 人物卡素材的 IP 替换与发布模板

---

## 文档

- [使用手册](docs/使用手册.md)
- [总体设计 v4.0](docs/心智系统-总体设计-v4.0.md)
- [心智状态与记忆选择实施计划](docs/心智状态与记忆选择-实施计划.md)
- [频道](docs/频道.md)
- [上下文策略](docs/上下文策略.md)
- [记忆纪律](docs/记忆纪律.md)
- [威胁模型](docs/威胁模型.md)
- [测试计划](docs/测试计划.md)
- [唯一待办](docs/待办.md)

---

## License

MIT。见 [LICENSE](LICENSE)。

`cards/` 中的示例人物卡仅用于演示。公开发布/商用前请确认角色素材的版权与授权；如不需要示例角色，可替换为自己的原创人物卡。
