# 角色评测（v38）

## 能测什么

- 知识/设定一致性
- 偏好
- 关系/称呼
- 表达风格
- 边界/拒绝
- 记忆召回（需专门的记忆评测）

## 公开评测

| 评测 | 规模 | 语言 | 适合 |
|---|---|---|---|
| [RoleEval](https://github.com/Magnetic2014/RoleEval) | 6,000 题，中文 2,000 | 中/英 | 角色知识、多跳 |
| [CharacterEval](https://github.com/morecry/CharacterEval) | 1,785 段多轮对话 / 23,020 例 / 77 角色 | 中文 | 角色扮演质量、13 指标 |
| [PersonaGym](https://github.com/vsamuel2003/PersonaGym) | 200 角色 × 10 题 | 英 | 人格一致性 |
| [InCharacter](https://github.com/Neph0s/InCharacter) | 心理访谈 | 英 | 性格保真 |
| [CharacterBench](https://github.com/thu-coai/CharacterBench) | 大规模 | 中 | 角色定制 |
| [local-ai-benchmark](https://github.com/ricuicui/local-ai-benchmark) | 17 测试 / 1,700 题（含 700 原始题） | 多语 | 本机通用能力 |

说明：

- “700 多题”可能是 local-ai-benchmark 的 700 道原始题，或某个子集；没有找到唯一对应的 700 题角色评测。
- 这些评测的许可/格式各不相同，导入前要读仓库 LICENSE。

## 本仓库的通用格式

JSONL，一行一题：

```json
{"id":"p1","dimension":"knowledge","question":"她最喜欢的地方？","options":["旧书店","商场"],"answer":"A"}
```

也支持 `options` 为对象：

```json
{"options":{"A":"旧书店","B":"商场"}}
```

## 运行

代码入口：

```js
import { runEval, reportMarkdown } from './lib/eval/persona-eval.js'
const result = await runEval({ questions, complete, system: personaPrompt })
```

`complete({system,user})` 返回模型文本；只取选项字母。

样例：

```
source/docs/evals/persona-sample.jsonl
```

## 参数调优

评测结果至少看：

- 总准确率
- 分维度准确率
- 错题
- 模型原始输出（是否不按格式）

可调：

- 注入优先级/预算
- 记忆召回条数
- 关系/需求/依恋提示强度
- voice 提示长度
- 题目提示词（few-shot/格式约束）

## 注意

- 不能把 mock 分数当真实模型分数
- 不能把 sample 5 题当完整评测
- 真实评测需要模型 API/宿主和数据集
- 评测结果要带模型名、日期、数据集版本

## 离线评分 CLI

把 RoleEval dev CSV 转 JSONL：

```bash
node scripts/import-roleeval.mjs --in celebrities_dev.csv --out roleval.jsonl --dimension knowledge --limit 200
```

模型答案写成 JSONL：

```json
{"id":"1","choice":"A"}
```

离线评分：

```bash
node scripts/eval-persona.mjs --questions roleval.jsonl --predictions answers.jsonl --out report.md
```

注意：

- 只评分有 answer 的题
- 无 answer 的 test 集不能本地算准确率
- 报告要带模型名、日期、数据版本

## 内部 100 题（流程 fixture）

文件：

```
t docs/evals/internal-persona-100.jsonl
```

用途：

- 验证导入/评分/分维度报告链路
- 验证 100 题端到端耗时

注意：

- 这不是公开角色评测，不能拿来宣称“像人”
- 题目覆盖系统行为，不是人类基准
- 真实角色分数仍以 RoleEval/CharacterEval 等有 gold 的数据为准

## HeartBench / Hive

- HeartBench：情境 + rubric，适合测温暖/情绪/主动/幽默/关系
- Hive：1-5 自评三轮配对，适合测人格一致性
- 代码：`lib/eval/heartbench.js`、`lib/eval/hive-persona.js`
- 50 轮协议：`docs/evals/HEARTBENCH-HIVE-PROTOCOL.md`

HeartBench 判分需要 judge（模型或人工）；Hive 判分是机械的配对差。
