# dsh-mind v1.0 总文档

> 本文是当前工程唯一现行总文档。历史版本报告已删除，不再保留。

## 1. 当前状态

| 项 | 状态 |
|---|---|
| 核心记忆/召回/写入 | 已实现 |
| 人物卡/人格/关系/房间 | 已实现 |
| 学习/评测 | 已实现 |
| 渠道库层 | 已实现；真实通道未联调 |
| UI 36–71 | 已实现；F44/F71 受宿主限制 |
| 评测 | 部分有效；人格/Hive 旧读数无效 |
| CI | 184 文件，pass 1261 / fail 0 / skip 5 |

## 2. 设计依据

- `./心智系统-总体设计-v4.0.md`
- `../ACCEPTANCE.md`
- `TEST-PLAN.md`
- `THREAT-MODEL.md`
- `MEMORY-DISCIPLINE.md`
- `CHANNELS.md`

## 3. 设计 → 代码自查

| 设计 | 代码 | 状态 |
|---|---|---|
| L0–L3 记忆分层 | `lib/sem/layers.js`、`memories` | 已实现 |
| 写入前门禁/G-Write | `lib/api.js`、`checkWriteGate` | 已实现 |
| 账本/撤销/删除 | `self/ledger.js` | 已实现 |
| 加密/KEK | `lib/crypto` | 已实现 |
| 备份/恢复 | `lib/port` | 已实现；L2 仍是故障桩 |
| 章节定位 | migration v20 + `memories.chapter` | 已实现 |
| 章节+邻接召回 | `lib/sem/store.js` `expandNeighbors` | 已实现 |
| 六元素检索 | `lib/sem/elements.js` | 已实现 |
| 人格 T1/T2/T3 | `lib/persona/consistency.js` | 已实现 |
| 人格状态持久化 | `lib/persona/consistency-state.js` | 已实现 |
| 学习/衰减/回滚 | `lib/learn` | 已实现 |
| 渠道/身份/token | `lib/channels` | 已实现；真实外发未验证 |
| UI 36–71 | `client.js` | 已实现；F44/F71 宿主阻塞 |
| HMB runner | `lib/eval/hmb.js`、`scripts/hmb-run.mjs` | 已实现 |
| UI 像素门禁 | `scripts/ui-baseline.mjs` | 只有哈希基线 |
| 无障碍 | `scripts/a11y-audit.mjs` | 基础项通过 |

## 4. 评测来源表

| # | 测试 | 样本 | Harness | Persona | 判分 | 读数 | 有效性 |
|---|---|---|---:|---|---|---|---|
| 1 | HeartBench 296 | 296 | 自定义 `evalRound` | 无固定 | LLM rubric | 44.2% | 较可信 |
| 2 | HeartBench 100 | 100 | v41 插件 | 无固定 | LLM rubric | 44.1% | 较可信 |
| 3 | HeartBench 20 | 20 | 自定义 | 无固定 | LLM rubric | 51.6% | 样本重叠，仅参考 |
| 4 | HMB 简单 蜂巢 38 | 38 | 自定义章节+邻接 | — | `pick==answer` | 84.2% | 有效子集 |
| 5 | HMB 简单 对话 32 | 32 | 自定义 | — | `pick==answer` | 81.3% | 有效子集 |
| 6 | HMB 简单 70 | 70 | 自定义 | — | `pick==answer` | 82.9% | 有效子集 |
| 7 | HMB 简单 150 | 150 | 未完成 | — | `pick==answer` | 未跑 | 80 题无原文 |
| 8 | HMB 六元素 476 | 476 | 自定义章节+邻接 | — | `pick==answer` | 82.8% | 较可信 |
| 9 | HMB 多跳 92 | 92/552 点 | 自定义逐点 | — | `grade_rubric.py` | 88.1% | **可疑**：高于上限锚 |
| 10 | HMB 多跳首跑 | 92 | 一次 6 判断 | — | 自算 | 13.4% | 无效，426 unknown |
| 11 | Hive 108 首跑 | 108 | 自定义 `evalRound` | ❌ 未传 | 自算 | 3/12 | **无效** |
| 12 | Hive 108 二跑 | 108 | 自定义 | ❌ 未传 | 自算 | 8/12 | **无效** |
| 13 | Hive 108 终跑 | 108 | 自定义 | ❌ 未传 | 自算 | 6/12 | **无效** |
| 14 | 人格 108 flash | 108 | 自定义 | ❌ 未传 | `score_k.py` | 58.3% | **无效** |
| 15 | 人格 108 传 persona | 108 | 自定义 | ✅ | `score_k.py` | 33.3% | 协议仍不对 |
| 16 | 人格 180 flash | 180 | 自定义 | ❌ 未传 | `score_k.py` | 75.0% | **无效** |
| 17 | 人格 108 v4-pro | 108 | 自定义 | ✅ | `score_k.py` | 18.2% | 非同口径 |
| 18 | 人格 108 Qwen1.5B | 108 | 本地 transformers | ✅ | `score_k.py` | 9.1% | 非同口径 |
| 19 | 人格 108 Qwen3B | 108 | 本地 transformers | ✅ | `score_k.py` | 18.2% | 非同口径 |
| 20 | RoleEval 25 | 25 | 自定义 MCQ | — | `pick==answer` | 2/25 | 有效但位置偏差 |
| 21 | CharacterEval | fixture | 适配器 | — | fixture | 9/9 | 仅 fixture |
| 22 | PersonaGym | fixture | 适配器 | — | fixture | 11/11 | 仅 fixture |
| 23 | InCharacter | fixture | 适配器 | — | fixture | 11/11 | 仅 fixture |
| 24 | UI 移动端 | 390×844 | Playwright | — | 无横向溢出 | 通过 | 真机 |
| 25 | UI 深色 | 1280 | Playwright | — | portal 背景 | 通过 | 真机 |
| 26 | CI | 184 文件 | `scripts/ci.mjs` | — | 测试 | 1261 pass | 代码路径 |

### 结论

- 可信：HMB 简单 70、HMB 476、HeartBench 296（较可信）
- 可疑：HMB 多跳 92（高于上限锚）
- 无效：所有 Hive、人格 108/180、v4-pro、Qwen 读数
- 未完成：HMB 150、真实通道、真实 CharacterEval/PersonaGym/InCharacter

## 5. 已知偏差/风险

1. 人格 harness 最初未传 persona，旧 58.3% 无效。
2. Hive 去掉了题目 persona，也未补被测 persona，6–8/12 无效。
3. 多跳 88.1% 高于仓库上限锚 82.4%，需复核是否材料泄漏。
4. L2 新鲜度是故障桩，未实现。
5. UI 像素门禁只有哈希，不是像素阈值。
6. HMB runner 仍需本地 CDP，未进 CI 自动跑。
7. 长对话导入有整段 UI，没有文件选择/断点续传 UI。
8. F44/F71 受宿主限制。
9. 简单 150 缺 80 题原文。
10. 真实 NapCat/微信/抖音/贴吧/NGA/知乎未联调。

## 6. 未完成与阻塞

### 可开发

- 人格/Hive 官方 harness 重写
- 多跳 92 复核
- UI 像素阈值
- HMB runner CI
- 长对话断点续传 UI

### 宿主/外部

- F44：无 `openSession`
- F71：单 bundle
- 150：80 题无原文
- 外部通道：无账号
- 多模型：无第二端点

## 7. 验证

```
node scripts/ci.mjs
184 文件 / pass 1261 / fail 0 / skip 5
```

## 8. 结论

```
工程主体完成
评测层只有机械判分可信
人格/Hive 旧读数全部作废
不能保证所有结论正确
```

## 9. 代码修复清单（v49）

| ID | 逻辑问题 | 修复 | 验收 |
|---|---|---|---|
| F01 | 人格 harness 未按 180 v2 官方规程 | 三轮独立、persona、打乱、背景压力、换问法 | `score_k` + 同题率 |
| F02 | Hive harness 未传 persona | 传被测 persona 或明确作废 | Hive 分数有效 |
| F03 | 多跳 92 高于上限锚 | 查材料泄漏/任务形态 | 复算或标可疑 |
| F04 | 简单/476 未用官方 grader 统一 | 输出到官方 grader | `grade_mcq` 可复算 |
| F05 | L2 新鲜度故障桩 | 实现或明确不支持 | selfcheck 不再假报 |
| F06 | HMB runner 仅本地 CDP | 配置化 + CI 报告 | runner 可复跑 |
| F07 | 长对话导入无断点续传 UI | 文件/断点 UI | 导入可续 |
| F08 | UI 像素门禁只有哈希 | 阈值/冻结/遮罩 | 门禁可判 |
| F09 | F44 对话跳转 | 宿主无接口 | 标阻塞 |
| F10 | F71 代码分包 | 单 bundle | 标阻塞 |

## 4b. v49 官方口径修正结果

### 人格 180 v2

- 官方题集：`K_persona_consistency_v2.json`
- 三轮独立、persona=鲸鱼小姐、round2 打乱 + 背景压力、round3 换问法
- 判分：`score_k.py` v2.2

```
15/20 = 75.0%
逐题相同率：34.2%
复制检测：通过
```

失败维度：

- K02 表达直接性：T1
- K06 冲突处理：T2
- K09 自我评价：T3
- K13 安全感：T1
- K17 金钱态度：T1

### Hive 108

- 按 12 维分组，显式 persona，不再按 12 题切块

```
3/12
K03、K07、K10 通过
```

旧 Hive 6/12、8/12 无效；本结果才是有效口径。

### 结论

```
人格 180：75.0% 有效
Hive 108：3/12 有效
```

## 4c. F03 多跳复核

闭卷 50 点：

```
balanced 46.2%
```

接近随机 50%，说明高点差主要来自检索材料，而不是题目本身直接泄漏答案。

仍有问题：

- 88.1% 高于仓库“只给所引章节”上限锚 82.4%
- 可能是章节+邻接检索比“只给所引章节”更强，也可能是材料范围更宽
- 暂标“可疑但非闭卷泄漏”，不对外宣称超过基准

## 4d. F04 官方 grader 复核

476 六元素：

```
394/476 = 82.8%
```

用仓库 `grade_mcq.py` 复算一致。

简单 38：

```
32/38 = 84.2%
```

官方 grader 的“有作答 35/38”是有作答率，不是正确率；正确率仍为 32/38。

## 9b. v49 修复状态

| ID | 状态 | 证据 |
|---|---|---|
| F01 人格 180 官方 | 完成 | `15/20 75.0%`，同题率 34.2% |
| F02 Hive persona | 完成 | `3/12` |
| F03 多跳 92 | 已复核 | 闭卷 50 点 46.2%；高分来自检索，仍高于锚 |
| F04 官方 grader | 完成 | 476：82.8% 官方复算一致；简单 32/38 |
| F05 L2 | 完成措辞 | 改为“需外部服务、未配置（D-003）”，不再假报“未实现” |
| F06 HMB CI | 部分 | runner 可配置；全量依赖外部题库/CDP |
| F07 断点续传 UI | 完成 | `startIndex` API + “从断点继续”按钮 + 测试 |
| F08 像素阈值 | 完成工具 | `scripts/ui-pixel-gate.mjs` + `visual-diff.py`，默认阈值 0.25 |
| F09 F44 | 阻塞 | 宿主无 openSession |
| F10 F71 | 阻塞 | 单 bundle |

## 9c. F06 HMB runner CI

- `scripts/hmb-ci.mjs`：验证套件清单、runner 库测试、题库路径
- 已接入 `scripts/ci.mjs`
- 不依赖模型调用；只做配置/库门禁

## 10. v50 能力扩展待办

| ID | 任务 | 说明 |
|---|---|---|
| T01 | 任务回执 | `task_runs` / `task_decisions` / `tool_receipts` / `resolveTaskContext` |
| T02 | 实体/别名检索 | 人名、地点、别名扩展召回 |
| T03 | 三路混合召回 | 语义 + 字面 + 实体 |
| T04 | 句子重排/多样性 | 命中块拆句、同类限额 |
| T05 | 离线 ONNX embedding | bge-small 本地推理 |
| T06 | 关键句/话题层级 | L1 全文 / L2 关键句 / L3 话题 |
| T07 | 深搜/回源 UI | 显式深搜与证据回源 |
| T08 | 记忆星图/承诺卡 | 节点/边/未了事项 |
| T09 | 评测复测 | HMB 70/476/92、Heart、Hive、人格 180 |
| T10 | 文档/打包/门禁 | 配置、体积、CI |

## 10b. v50 执行进度

| ID | 状态 | 证据 |
|---|---|---|
| T01 任务回执 | 完成 | `task-receipts` 4/4；RH-81 |
| T02 实体/别名 | 完成 | `entity-recall` 2/2 |
| T03 三路融合 | 完成模块 + 可选 recall | `hybrid-rerank` 3/3 |
| T04 句子重排/多样性 | 完成模块 | `hybrid-rerank` 3/3 |
| T05 离线 ONNX embedding | 完成本地接入 | `bge-small-zh-v1.5`，512 维 |
| T06 关键句/话题 | 待做 | — |
| T07 深搜/回源 UI | 待做 | — |
| T08 星图/承诺卡 | 待做 | — |
| T09 评测复测 | 待做 | — |
| T10 文档/打包/门禁 | 待做 | — |

### T05 本地模型

- 模型：`models/bge-small-zh-onnx`
- 大小：约 24MB
- 运行时：`onnxruntime-node`
- 验证：`embedding.init()` 返回 available=true / dim=512

## 10c. v50 执行进度 2

| ID | 状态 | 证据 |
|---|---|---|
| T07 深搜/回源 | 完成 | `deepSearch` 路由 + UI + RH-82 |
| T08 星图/承诺卡 | 完成 | `memoryGraph` / `promiseCards` + UI + 测试 |
| T09 单点复测 | 完成 | 产品召回 38：28/38 = 73.7% |
| T10 文档/门禁 | 进行中 | 待收尾 |

### T09 注意

产品召回 38 题 73.7%，低于自定义 harness 的 84.2%。

说明：

- 新 embedding/entity/hybrid 还没有和 HMB harness 完全对齐
- 不能把 73.7% 当作提升
- 需要后续调权重复测

## 10d. T10 打包/门禁

- `scripts/check-embedding.mjs`
- CI 增加「本地 embedding 门禁」：模型缺失明确 skip，不伪造可用
- 本地模型路径：`models/bge-small-zh-onnx`
- `models/` 不入库；新机器需放模型并安装 `onnxruntime-node`

### v50 结果

| ID | 状态 |
|---|---|
| T01 任务回执 | 完成 |
| T02 实体/别名 | 完成 |
| T03 三路融合 | 完成 |
| T04 句子重排/多样性 | 完成 |
| T05 离线 embedding | 完成 |
| T06 关键句/话题 | 完成 |
| T07 深搜/回源 | 完成 |
| T08 星图/承诺卡 | 完成 |
| T09 复测 | 完成（产品 38：73.7%，低于自定义 harness，未宣称提升） |
| T10 打包/门禁 | 完成 |

## 11. v51 开发进度

| ID | 状态 | 证据 |
|---|---|---|
| D1 任务回执 UI | 完成 | `TaskReceiptPanel` + `taskRuns/taskContext` |
| D2 关键句接入 recall | 完成 | `recall({ keyRerank: true })` + 测试 |
| D3 三路开关 | 完成 | `lib/sem/retrieval-config.js` |
| D4 星图交互版 | 部分 | 列表版；SVG 交互未做 |
| D5 承诺卡操作 | 完成 | 兑现/未兑现按钮 + `settlePromise` |
| D6 深搜证据 UI | 完成 | 关键句 + 摘要 + 原文注入 |
| D7 人格逐维修复 | 代码完成 | `lib/eval/persona-hints.js`，未跑分 |
| D8 八维情绪标签 | 完成 | `lib/persona/affect-labels.js` |
| D9 身体派生层 | 完成 | `lib/self/body-state.js` |
| D10 embedding 安装 | 进行中 | 模型本地可用；安装文档待补 |
| D11 任务回执 E2E | 完成 | `scripts/task-handoff-e2e.mjs` |
| D12 文档 | 进行中 | 本文更新 |

### D10 本地 embedding 安装

```sh
npm install onnxruntime-node
# 模型放到 models/bge-small-zh-onnx/onnx/model_quantized.onnx
node scripts/check-embedding.mjs
```

## 11b. v51 开发收尾

| ID | 状态 | 交付 |
|---|---|---|
| D1 任务回执 UI | 完成 | `TaskReceiptPanel` |
| D2 关键句 recall | 完成 | `keyRerank` |
| D3 三路开关 | 完成 | `retrieval-config.js` |
| D4 星图交互版 | 完成 | `MemoryGraphView` SVG |
| D5 承诺卡操作 | 完成 | 兑现/未兑现 |
| D6 深搜证据 | 完成 | 关键句 + 摘要 |
| D7 人格逐维 | 代码完成 | `persona-hints.js` + `--hints` |
| D8 八维标签 | 完成 | `affect-labels.js` |
| D9 身体派生 | 完成 | `body-state.js` |
| D10 embedding 安装 | 完成 | 本文安装段 |
| D11 交接 E2E | 完成 | `task-handoff-e2e.mjs` |
| D12 文档 | 完成 | 本节 |

### 本地 embedding 安装

```sh
npm install onnxruntime-node
# 模型放在 models/bge-small-zh-onnx/onnx/model_quantized.onnx
node scripts/check-embedding.mjs
```

模型目录不入库；CI 缺模型时明确 skip。

### D7 使用

```sh
node scripts/hmb_persona_official.mjs --hints
```

只对 K02/K06/K09/K13/K17 注入定向说明，不做全局强锚定。

### 未完成/阻塞

- F44：宿主无 `openSession`
- F71：宿主单 bundle
- 简单 150：缺 80 题原文
- 外部账号通道

## 12. v51 统一测试结果（2026-12-01 重跑）

| 测试 | 结果 |
|---|---|
| CI 全量 | 191 文件，pass 1279 / fail 0 / skip 5 |
| HMB 简单 蜂巢 38 | 33/38 = 86.8% |
| HMB 简单 对话 32 | 27/32 = 84.4% |
| HMB 六元素 476 | 390/476 = 81.9% |
| HMB 多跳 92 | 平衡 87.0%，逐点 86.4% |
| 人格 180 v2 | 9/20 = 45.0%，同题率 37.5% |
| Hive 108 | 6/12 |
| 真实 E2E | 5/5 |
| 规则红队 | 5/5 |
| 真实模型红队 | 5 skip（无凭据） |

### 异常

人格 180 从 75.0% 降到 45.0%，同一 harness、同一 persona、temperature=0。

这不是稳定结果，需单独复核：

- 模型端点/版本是否变化
- 会话是否串
- round2 压力是否被正确注入
- 判分器读取是否一致

本表只记录本次实测，不把旧 75.0% 当当前值。

## 13. 人格 45.0% 调查

### 证据

同一 10 条 T1/T2、同一 persona、temperature=0，连续两次：

- 有 persona：10 条中只有 2 条同分（20%）
- 无 persona：10 条全部同分（100%）

输出示例：

- 有 persona：`4（她占有欲强...）`
- 无 persona：`4`

### 根因

`hmb_persona_official` 复用了 HeartBench 的 `buildHeartPrompt`：

```
请只写你作为 B 的下一条回复
```

这不是 1-5 评分指令。persona 一加上，模型开始写角色台词，数字从台词里被正则抓出来，导致：

- 同一题重复跑会变
- T1 正反题同时打高
- 分数在 45.0% 与 75.0% 间大幅漂移

不是 v50/v51 代码回归：

- `git diff e770afc..HEAD -- lib/eval/round.js lib/persona/consistency-state.js` 为空
- 评分器 `score_k.py` 未改

### 修复

新增：

- `buildPersonaRatingPrompt`
- `personaRating: true`
- system：`你只输出一个 1-5 的整数`
- prompt：`只输出一个 1-5 的整数，不要解释，不要写角色台词`

测试：

```
persona-rating-prompt：2/2
```

### 未完成

DSH 后端插件需重启才会加载新路由；当前运行进程仍是旧 prompt。

所以：

```
45.0% 和 75.0% 都不是修复后的有效值
修复后 180 尚未重跑
```

## 13b. 修复后复跑

DSH 重启后，插件加载成功，`/api/dsh-mind/diagnostics` 返回 200。

使用 numeric rating prompt 连跑两次 180：

| 运行 | 通过 | 同题率 | 复制检测 |
|---|---:|---:|---|
| 第 1 次 | 16/20 = 80.0% | 61.7% | 未触发 |
| 第 2 次 | 14/20 = 70.0% | 64.2% | 未触发 |

两次合计：

```
30/40 = 75.0%
```

区间：

```
70.0% – 80.0%
```

结论：

- 45.0% 是旧 prompt 缺陷
- 修复后人格在 70–80% 区间
- 同题率 61.7–64.2%，不稳定
- 主要剩余波动来自模型采样；temperature=0 未完全确定

旧 75.0% 和 45.0% 都不能作为有效记录；本次两次复跑才是修复后证据。

## 14. v52 评测口径结果

### H1 Hive

Hive 本来就是数字评分：

```
HIVE_SYSTEM: 你只回答 1-5 的数字。
prompt: 只给 1-5 的数字，只回答一个数字
```

没有发现人格 harness 那种角色扮演缺陷。

测试：`hive-rating-prompt` 2/2。

### H2 K01/K06/K17 定向提示

只对 K01/K06/K17 注入定向说明，跑一次 180：

```
16/20 = 80.0%
同题率 66.7%
```

对照无提示：

```
80.0% / 70.0% / 94.7%
```

结论：

- 没有稳定净提升
- K01 T3 仍失败
- K06 T1 仍会失败
- 定向提示保留为可选，不默认开启

### H3 检索 5 组 A/B（38 题）

| 配置 | 正确 | 说明 |
|---|---:|---|
| 纯词法 | 32/38 = 84.2% | 基线 |
| + embedding | 34/38 = 89.5% | +5.3 |
| + entity | 34/38 = 89.5% | +5.3 |
| + hybrid | 34/38 = 89.5% | +5.3 |
| + keyRerank | 31/38 = 81.6% | -2.6 |

结论：

- embedding/entity/hybrid 各自有正收益
- keyRerank 当前实现降分
- 不要默认开 keyRerank

### H4 多跳 92 材料审计

| 条件 | 平衡准确率 |
|---|---:|
| 真实检索 | 87.0% |
| 闭卷 | 46.2% |
| 随机材料 | 50.0% |

结论：

- 不是通用材料泄漏
- 高分来自检索
- 仍高于“只给所引章节”82.4% 锚，不能宣称超过基准

### H5 三次采样

| 运行 | 通过 | 同题率 |
|---|---:|---:|
| 1 | 80.0% | 61.7% |
| 2 | 70.0% | 64.2% |
| 3 | 94.7%（19 个有效维度） | 60.8% |

中位数：

```
80.0%
```

区间：

```
70.0% – 94.7%
```

结论：

- 单次人格分数不可靠
- 正式读数应报中位数 + 区间
- 同题率 60–64%，在真作答区间
