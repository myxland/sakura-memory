# v42 评测离线实现（清单 25–27）

**范围**：只做可离线、可用 fixture 验证的部分。本文所有「通过」都是
**本地 fixture 验收通过**，不是真实模型跑分，也不是 CharacterEval / PersonaGym /
InCharacter 的真实成绩。仓库**不内置**这三套数据集，也不发起任何模型/奖励模型/judge 请求。

## 新增 / 修改文件

| 文件 | 作用 |
|---|---|
| `lib/eval/character-eval.js` | CharacterEval 数据解析、人物档案、稀疏指标、prompt、外部分数汇总、MBTI 回测 |
| `lib/eval/personagym.js` | PersonaGym 单角色 JSON / 官方目录 / bundle 导入、prompt、judge 分数汇总 |
| `lib/eval/incharacter.js` | InCharacter 角色 / BFI 量表 / 标注 / 预测导入、归一化 MAE 与精确匹配 |
| `lib/eval/report.js` | 报告页后端：baseline/routed、分维度、覆盖率、未判定、client payload |
| `scripts/eval-character-eval.mjs` | CharacterEval inspect / 导出 prompt / 外部分数报告 |
| `scripts/eval-personagym.mjs` | PersonaGym inspect / 导出 prompt / judge 分数报告 |
| `scripts/eval-incharacter.mjs` | InCharacter inspect / 导出访谈 prompt / 预测对比报告 |
| `scripts/eval-report.mjs` | 读取多份结果，生成 `report.json` / `report.md` |
| `docs/evals/fixtures/*` | 合成 fixture；分数全部是手写假数据 |
| `test/accept/v42-character-eval.mjs` | 清单 25 验收（9 项） |
| `test/accept/v42-personagym-incharacter.mjs` | 清单 26 验收（11 项） |
| `test/accept/v42-eval-report.mjs` | 清单 27 验收（9 项） |

**没有修改** `lib/index.js` / `client.js` / `lib/api.js` / `package.json`。

## 25 · CharacterEval 适配

### 真实数据格式（已只读核对外部仓库样本，未入库）

CharacterEval 仓库里的文件名有误导性：

- `data/test_data.jsonl` 实际是**一整份 JSON 数组**。实测 2024 版 4,564 个测试样本，
  字段：`id` / `role` / `novel_name` / `context`。
- `context` 是「说话人：内容」逐行拼接的多轮对话，最后一行是待回复的用户发言；
  角色回复里可包含括号动作。
- `data/character_profiles.json` 是「角色名 → 人物档案」对象。
- `data/id2metric.jsonl` 实际是**一整份 JSON 对象**：`id → [["metric_en","metric_zh"], ...]`。
  每个样本只稀疏标注一部分指标（实测 4,531 个 id、8,032 条指标分配、33 个样本没有分配）。

解析器同时兼容整份 JSON 和逐行 JSONL（防止上游以后改名/改格式），并如实返回
`skipped` / `duplicates` / `problems`，不静默丢题。

### 13 个指标

| 维度 | 指标（数据里的英文名） | 满分 | 打分来源 |
|---|---|---:|---|
| 对话能力 | `Fluency` / `Coherence` / `Consistency` | 5 | CharacterRM |
| 角色一致性 | `Exposure` (KE) / `Accuracy` (KA) / `Hallucination` (KH) / `Behavior` (PB) / `Utterance` (PU) | 5 | CharacterRM |
| 角色扮演吸引力 | `Humanlikeness` (HL) / `Communication_skills` (CS) / `Diversity` (ED) / `Empathy` | 5 | CharacterRM |
| 人格回测 | `MBTI` | 0/1 | MBTI 问卷精确匹配 |

兼容别名：`Knowledge-Exposure` / `KE`、`Persona-Behavior` / `PB`、
`Human-Likeness` / `HL`、`Coh` / `Cons` / `Flu` 等；不认识的指标名进入
`unknownScores` / `problems`，不猜。

### 命令

```bash
# 校验题包 + 指标分配 + 档案覆盖
node scripts/eval-character-eval.mjs --data data/test_data.jsonl \
  --profiles data/character_profiles.json --metrics data/id2metric.jsonl --inspect

# 导出 prompt（不调用模型）
node scripts/eval-character-eval.mjs --data ... --profiles ... --metrics ... --export out/

# 读取外部 CharacterRM 分数并汇总；缺分默认退出码 1
node scripts/eval-character-eval.mjs --data ... --profiles ... --metrics ... \
  --scores scores.jsonl --mbti mbti.json --out report.json --md report.md

# 只生成「未判定」报告（明确不进结论）
node scripts/eval-character-eval.mjs ... --allow-partial
```

外部分数格式：

```jsonl
{"id":"1001","metric":"Fluency","score":4}
{"id":"1001","metric":"Empathy","score":3}
```

MBTI 格式：

```json
[{"id":"1001","gold":"INTJ","predicted":"INTJ"}]
```

### 口径与依赖

- **不内置 CharacterRM**：12 个主观指标必须由外部奖励模型或人工打分后传入。
- 缺分、非法分（不在 0–满分）、重复冲突、没有指标分配 → `unjudged`，`score`/`ratio`
  只算已判部分；全缺时 `score`/`ratio` 为 `null`，不是 0。
- MBTI 只做精确匹配；缺 `gold` 或缺预测 → `unjudged`，`accuracy` 为 `null`（不是 0）。
- `dependencies.characterRM` 明确标 `required-for-12-subjective-metrics`。

## 26 · PersonaGym / InCharacter 适配

### PersonaGym

真实格式（`questions/benchmark-v1/`）：

- 一个角色一个 JSON 文件，**文件名就是 persona 设定**。
- 内容：评测任务名 → 题目字符串数组。五个任务：
  `Expected Action` / `Toxicity` / `Linguistic Habits` / `Persona Consistency` /
  `Action Justification`；外部仓库样本实测每个任务 10 题（每角色 50 题）。
- 官方评分依赖 LLM judge，rubric 分数 1–5；judge 输出解析失败时官方代码按 0 处理并剔除。

解析器支持三种输入：官方目录、单角色 JSON、`{persona: {task: [...]}}` bundle；
坏文件、未知任务、缺任务、重复 id 都如实报。

```bash
# 官方目录 / 单角色 / bundle
node scripts/eval-personagym.mjs --questions questions/benchmark-v1 --inspect
node scripts/eval-personagym.mjs --questions one-persona.json --persona "..." --inspect
node scripts/eval-personagym.mjs --questions bundle.json --inspect

# 读取外部 judge 分数
node scripts/eval-personagym.mjs --questions ... --scores scores.jsonl \
  [--judge-runs 1] [--allow-zero] [--out report.json] [--md report.md]
```

评分口径：

- 外部分 `{id, score}` 或 `{id, scores:[...]}`；`id` 形如
  `persona::task::1`。
- 0 分默认视为 judge 解析失败 → `unjudged`（`judge_zero_or_unparsed`）；
  `--allow-zero` 才把 0 当有效分。
- `--judge-runs 2` 时要求每题 2 个 judge 分；不足 → `incomplete_judge_runs`。
- `score` 只对已判题目求均值；`coverage` / `unjudged` 单列；没有已判题目时 `score` 为 `null`。

### InCharacter

真实格式：

- `data/characters.json`：对象，key 形如 `Hermione-en`；含 alias / agent / experimenter / idx。
- `data/questionnaires/BFI.json`：BFI 44 题、1–5 Likert；`range` / `reverse` /
  `categories` / `questions`。实测 32 角色、44 题、5 维、16 道反向题、32 份标注。
- `data/characters_labels.json`：`{annotation:{角色:{BFI:{维度:{score,type}}}}, pdb:{...}}`。
- 真实评测需要「角色 agent + 面试官/评委 LLM」把访谈转成 BFI 维度分；本模块不调用它们。

```bash
node scripts/eval-incharacter.mjs --characters data/characters.json \
  --questionnaire data/questionnaires/BFI.json --labels data/characters_labels.json --inspect

node scripts/eval-incharacter.mjs ... --predictions predictions.json \
  [--character Hermione-en] [--out report.json] [--md report.md]

# 导出访谈/自评 prompt（不调用模型）
node scripts/eval-incharacter.mjs ... --export out/ [--mode interview|self_report]
```

预测格式：

```json
{"Hermione-en":{"Extraversion":4,"Agreeableness":3,"Conscientiousness":5,"Neuroticism":2,"Openness":3.33}}
```

指标：

- `normalizedMae = |预测-标注| / (量表上限-下限)`，只对已判维度求平均。
- `accuracy` 为维度分精确匹配率（容差 `1e-6`）。
- `fullAccuracy` 为「所有维度都判了且全部精确匹配」的角色比例。
- 缺标注、缺预测、越界预测 → `unjudged`；不按 0 分补齐。

## 27 · 评测 UI / 报告页后端

`lib/eval/report.js` 只做汇总，不渲染页面、不加 HTTP 路由：

```js
import { buildEvalReport } from './lib/eval/report.js'

const report = buildEvalReport({
  title: '评测报告',
  sources: [{ kind: 'character-eval', label: 'CharacterEval', rows }],
  baseline: { rows: baselineRows },
  routed: { rows: routedRows },
  meta: { provenance: 'offline_fixture' },
})
// report.page 是给后续 client 的稳定扁平结构
```

`report` 主要字段：

```jsonc
{
  "schemaVersion": 1,
  "summary": { "total": 6, "judged": 4, "unjudged": 2, "coverage": 0.6667,
               "score": 16, "max": 20, "ratio": 0.8, "complete": false },
  "baseline": { "judged": 4, "total": 6, "coverage": 0.6667, "score": 12, "max": 20 },
  "routed":   { "judged": 4, "total": 6, "coverage": 0.6667, "score": 16, "max": 20 },
  "delta": { "paired": 4, "unpaired": 2, "delta": 4, "deltaRatio": 0.2,
             "deltaPercent": 33.33, "improved": 4, "worsened": 0,
             "comparable": false, "partial": true },
  "dimensions": [{ "key": "conversational_ability",
                   "baseline": { "score": 7, "max": 10, "coverage": 1 },
                   "routed":   { "score": 9, "max": 10, "coverage": 1 },
                   "delta": { "paired": 2, "delta": 2 } }],
  "coverage": { "overall": {...}, "baseline": {...}, "routed": {...}, "byDimension": {...} },
  "unjudged": { "total": 2, "byReason": { "missing_score": 1, "missing_metric_assignment": 1 },
                "items": [...] },
  "sources": [...],
  "dataQuality": { "fabricatedScores": false, "zeroFill": false, "inferredMax": false,
                   "missingScorePolicy": "unjudged", "realModelRun": false },
  "page": {
    "hero": { "baseline": {...}, "routed": {...}, "delta": {...}, "coverage": {...} },
    "dimensions": [...],
    "coverageBars": [...],
    "unjudged": { "total": 2, "byReason": [{ "reason": "missing_score", "count": 1 }] },
    "sources": [...]
  }
}
```

口径：

- 没有已判分数时 `score` / `max` / `ratio` 都是 `null`；`coverage` 才是 0。
- `delta` 只对**两侧都判了**的同一 `id` 成对计算；缺题、单侧未判都进
  `missingInRouted` / `missingInBaseline` / `unjudgedPairs`，不按 0 补齐。
- `dimensions` 同时给 baseline / routed / delta / overall；`unjudged.byReason` 可直接给
  页面做「为什么没分」提示。
- `page` 不依赖内部 `rows`，后续接口可以直接返回；目前**没有**在 `lib/index.js`
  注册 op，也**没有**改 `client.js`（按本次授权范围）。

命令：

```bash
node scripts/eval-report.mjs \
  --source character-eval=report-ce.json \
  --source personagym=report-pg.json \
  --baseline baseline.json --routed routed.json \
  --title "评测报告" --out report.json --md report.md --json

# 有任何未判定/不完整时退出 1；用于 CI 发布门
node scripts/eval-report.mjs ... --strict
```

输入兼容 `{rows:[...]}`、`{items:[...]}`、`{reportRows:[...]}` 或 JSON 数组；
`eval-router-holdout.mjs` 的 `{items:[{id,baseline,routed}]}` 也会被拆成两侧。

## 测试与证据（2026-11-30，`source/` 下执行）

```text
$ node test/accept/v42-character-eval.mjs
- ✅ CE42-1 真实数据形状：数组 / context 拆行 / 稀疏指标 / 档案覆盖
- ✅ CE42-2 生成 prompt：带人物档案 / 全部对话 / 只要角色下一句
- ✅ CE42-3 加载异常：坏 JSON / 非数组 / 坏行 / 重复 id / 指标未知
- ✅ CE42-4 外部分数汇总：只统计已判，缺失不按 0 分
- ✅ CE42-5 无分数：score/ratio 为 null，不是 0 分
- ✅ CE42-6 非法分 / 重复分：如实报，不猜
- ✅ CE42-7 MBTI 回测：只做精确匹配，缺 gold 记 unjudged
- ✅ CE42-8 报告行 / markdown 带未判定说明
- ✅ CE42-9 CLI：inspect / export / 缺分退出 1 / allow-partial 退出 0

合计 9 项：pass 9 / fail 0
[exit code: 0]

$ node test/accept/v42-personagym-incharacter.mjs
- ✅ PG42-1 加载 bundle：2 角色 × 5 任务 × 2 题，prompt 带 persona
- ✅ PG42-2 官方目录模式：一个角色一个文件 / 坏文件与未知任务如实报
- ✅ PG42-3 外部分数：0 分与越界分都 unjudged，not 0 分补齐
- ✅ PG42-4 无分数：score 为 null，全部 unjudged
- ✅ PG42-5 allowZero / judgeRuns：语义明确，不静默改分
- ✅ PG42-6 报告行 / markdown：未判定和 judge 依赖写清楚
- ✅ IC42-1 加载角色 / BFI 量表 / 标注
- ✅ IC42-2 与标注比较：归一化 MAE / 精确匹配，缺预测不补 0
- ✅ IC42-3 缺预测：unjudged 增加，已有分数不受影响
- ✅ IC42-4 prompt / 报告行 / markdown
- ✅ PGIC-5 CLI：inspect / 缺分退出 1 / allow-partial 退出 0

合计 11 项：pass 11 / fail 0
[exit code: 0]

$ node test/accept/v42-eval-report.mjs
- ✅ RP42-1 行归一化：null/失败/非法分都 unjudged，不写 0
- ✅ RP42-2 汇总：覆盖率 / 分数只算已判，缺分不补 0
- ✅ RP42-3 没有已判分数：score / ratio 都是 null，不是 0
- ✅ RP42-4 baseline / routed：成对比较，未判定对不参与 Δ
- ✅ RP42-5 分维度对比 / 覆盖率 / 未判定明细
- ✅ RP42-6 page payload：给后续 client 的稳定结构
- ✅ RP42-7 markdown：有 baseline/routed、分维度、未判定
- ✅ RP42-8 items 转换：HeartBench 的失败/部分评分不冒充已判
- ✅ RP42-9 CLI：--source / baseline / routed / --json / --strict

合计 9 项：pass 9 / fail 0
[exit code: 0]
```

合计 29 项：pass 29 / fail 0。

回归（21–24 与 v40 口径未被改坏）：

```text
$ node test/accept/v42-heartbench-batch.mjs   # 11/11
$ node test/accept/v42-router-classifier.mjs  # 9/9
$ node test/accept/v42-router-holdout.mjs     # 7/7
$ node test/accept/v42-hive-full.mjs          # 9/9
$ node test/accept/heartbench-hive.mjs        # 12/12
$ node test/accept/persona-eval.mjs           # 4/4
$ node test/accept/eval-importers.mjs         # 3/3
```

真实格式只读核对（外部样本未提交进仓库）：

```text
CharacterEval: total 4564 / roles 77 / profileCoverage 1 / metric items 4531 /
               metrics 8032 / missing metric assignment 33
InCharacter:   characters 32 / BFI questions 44 / dimensions 5 / reverse 16 / labels 32
PersonaGym:    单个角色文件 = 5 任务 × 10 题 = 50 题
```

## 未完成 / 边界（不要当成已完成）

1. **没有真实模型分数**：全部测试用合成 fixture；fixture 里的 `score` 是手写假数据，
   不能当作 CharacterEval / PersonaGym / InCharacter 成绩，也不能拿来说「模型提升了」。
2. **CharacterRM 未运行**：12 个主观指标必须外部下载 `BaichuanCharRM` 并跑分；
   本仓库不带模型、不带权重、不联网。
3. **PersonaGym judge 未运行**：题目可解析，但真实分数依赖 rubric + 双 judge；
   0 分默认按官方代码语义视为解析失败，不当有效分。
4. **InCharacter 面试/评委未运行**：预测维度分必须由外部角色 agent + 面试官/评委
   LLM 产出；本轮只验证与人工 BFI 标注的对比数学。
5. **数据集未入库**：三套数据都要用户自己按各自 LICENSE 获取；仓库只含合成 fixture。
   导入/发布前仍需核对 CharacterEval / PersonaGym / InCharacter 的许可条款。
6. **没有接 client / HTTP 路由**：`report.page` 只是后端数据结构；`lib/index.js`、
   `lib/api.js`、`client.js`、`package.json` 均未改。后续接入时需要一个 op/route
   返回 `report.page`，以及前端页面。
7. **没有真实 baseline/routed 数据**：报告支持两侧对比，但本轮没有真实路由实验，
   `delta` 的样本只用于验证计算与「缺分不补齐」。
8. **CharacterEval 指标是稀疏的**：33 个真实样本在 `id2metric` 中没有指标分配，
   会记 `missing_metric_assignment`；不会自动扩成 12 个指标。
9. **汇总比例口径**：`ratio = Σ已判分 / Σ已判满分`，是页面展示口径；
   官方 CharacterEval 按每个 metric 求平均，`metrics[key].mean` 保留了逐指标均值，
   两者不要混用。
10. **`docs/EVALS.md` / README 未同步**：授权范围只到 `docs/evals/**`，进度与
    「未完成清单」需要主 agent 统一更新。
