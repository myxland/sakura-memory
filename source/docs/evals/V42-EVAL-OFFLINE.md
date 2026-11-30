# v42 评测离线实现（清单 21–24）

**范围**：只做「可离线、可用 fake complete 验证」的部分。本文里的所有「通过」都指
**本地 fake 数据的验收通过**，不是真实模型跑分，也不是 HeartBench / Hive 的真实成绩。

**本仓库不包含数据集**：`question_all.jsonl`（HeartBench 296）与
`K_persona_consistency.json`（Hive 108/180）都不在仓库里。脚本只接受外部路径；
找不到文件就报错退出，不会内置或伪造题目与分数。

## 新增 / 修改文件

| 文件 | 作用 |
|---|---|
| `lib/eval/heartbench-batch.js` | 296 加载 / 窗口 / 分批 / 单次超时 / checkpoint 续跑 / 多批合并；失败题不计分 |
| `lib/eval/heartbench.js` | 新增 `scoreHeartItemDetailed`：judge 缺失或抛错记 `unjudged` 并从满分剔除；原 `scoreHeartItem` 口径不变 |
| `lib/eval/invoke.js` | 给注入的 `complete` 统一加单次超时 + AbortSignal 传递 |
| `lib/eval/model-router.js` | 可注入 `complete` 的路由分类器：`emotion_naming` / `allow_advice` / `normal`，含 prompt、JSON 解析、失败回退、`makePolicyResolver` |
| `lib/eval/holdout.js` | 选中集 precision / recall / 总分变化；缺题或非数值直接失败 |
| `lib/eval/hive-persona.js` | 新增 108/180 加载、分批全量执行、12 维统计、checkpoint、离线回复录制解析；原 `runHive` 口径不变 |
| `lib/eval/io.js` | 脚本共用的 JSON/JSONL 读取、`complete` 适配器加载、CLI 参数 |
| `lib/eval/round.js` | 导出 `HEART_SYSTEM` / `STYLE_RULES`；`stylePolicy` 支持返回 Promise（每题只解析一次） |
| `scripts/eval-heartbench.mjs` | 296 加载 / 导出分批 prompt / 离线判分 / 注入适配器跑窗口 |
| `scripts/eval-hive-full.mjs` | Hive 108/180 加载 / 导出分批 prompt / 离线统计 / 注入适配器跑全量 |
| `scripts/eval-router-holdout.mjs` | 读 baseline + routed，输出 holdout 收益报告 |
| `test/accept/v42-*.mjs` | 4 个验收文件（36 项），全部 fake complete、不联网 |

## 21 · HeartBench 296：加载与分批

### 数据口径

- 文件：JSONL，一行一题，字段同 `parseHeartBenchLine`：`question_id` / `dialogue[]` / `rubric[]`。
- 判分：逐条 rubric，正分命中加分，负分命中扣分（沿用 v40）。
- `loadHeartPack` 同时报告 `skipped`（坏行）、`duplicates`、`total_mismatch`；
  只有全部对得上 `ok` 才为 `true`。

### 命令

```bash
# 只校验题包（默认 --expect 296）
node scripts/eval-heartbench.mjs --pack question_all.jsonl --inspect
```

`--expect` 用于**整包**校验；如果文件本身只是子集，请显式传 `--expect 0`，否则会被判为不完整。

```bash
# 导出分批 prompt：每批一个文件，便于外部按批请求
node scripts/eval-heartbench.mjs --pack question_all.jsonl --export out/ \
  --offset 0 --limit 296 --batch-size 20

# 离线判分：外部答案 + 可选 judge 结果
node scripts/eval-heartbench.mjs --pack question_all.jsonl --responses answers.jsonl \
  [--judge judge.jsonl] [--offset N --limit N] [--out report.json]

# 可注入适配器跑窗口（唯一可能联网的入口，默认不使用）
node scripts/eval-heartbench.mjs --pack question_all.jsonl --complete ./adapter.mjs \
  [--offset N --limit N] [--batch-size 20] [--checkpoint ck.jsonl] [--out report.json]
```

`--offset` / `--limit` 切窗口；`--batch-size` 再切批次；`--timeout-ms` 是**单次**
`complete` 调用的超时（默认 90s）。每个窗口/批次都可以单独跑，配 `--checkpoint`
跨进程续跑，不需要一次请求或一次进程跑完 296。checkpoint 里失败的题会在下次运行时重试。

外部答案 JSONL：`{"id":"...","response":"..."}`（也接受 `text`/`answer`/`content`）。
`--judge` 文件可选，每行 `{"id":"...","rubricIndex":0,"hit":true,"quote":"原文"}`，
或 `{"id":"...","hits":[{"rubricIndex":0,"hit":true,"quote":"原文"}]}`；
没有对应 rubric 的 judge 记录时该条按 `unjudged` 处理。

### 脚本共用的适配器契约（唯一可能联网的入口）

```js
// adapter.mjs —— 由使用方自己写；仓库内不内置任何模型客户端
export default async function complete({ system, user, signal }) {
  // 用 system + user 请求外部模型，返回纯文本；支持时请把 signal 传给 fetch
  // 不支持 signal 也能跑，单次超时由脚本侧 Promise.race 兜底
}
```

不传 `--complete` 时，三个脚本都不会发任何网络请求。

### 不伪造分数

- 单题失败（抛错 / 超时 / 空回复）→ 记录 `{ok:false,error}`，**不写 score**；
  汇总里 `failed` / `coverage` / `partial` 单独列出，`ratio` 只按真正评过的题算。
- judge 缺失或抛出 → 该 rubric 记 `unjudged`，**从满分里剔除**，`notFullyJudged > 0`
  即说明这条题没被完整评分。CLI 在 `failed > 0 || notFullyJudged > 0` 时退出码为 1。
- 多批合并 `mergeHeartReports` 遇到同一 id 分数冲突 → `ok:false, reason:'conflicting_records'`，
  不静默取一个。

## 22 · 模型路由器分类器

- 入口：`classifyRoute({ complete, userText, lastText, persona, timeoutMs })`。
- 输出：`{ ok, source, label, policy, reason, degraded }`，
  `label ∈ {emotion_naming, allow_advice, normal}`，
  `policy` 映射到现有 `STYLE_RULES`：`emotion_naming` / `emotion_naming_allow_advice` / `normal`。
- prompt：只输出 JSON，三标签 + 判据；「是否问办法」只看**最后一条** A 发言。
- 解析：容忍裸 JSON、```json 围栏、纯标签词；坏 JSON / 越界标签都返回 `ok:false` 与
  具体 `reason`（`bad_json` / `invalid_label` / `no_json` …），不猜。
- 回退链：缺 `complete` / 抛错 / 超时 / 解析失败 → `router.js` 关键词路由器；再不行 →
  `normal`（fail-open）。回退结果带 `degraded:true` 与 `fallbackReason`，便于统计回退率。
- 接入：`makePolicyResolver({ complete, persona, onResult })` 返回可传给
  `runRound` / `runHeartBatch` 的 `stylePolicy(item)`；
  `runHeartBatch` 现在会 `await` 策略返回值，因此每题只分类一次。

## 23 · 路由器 holdout 收益

输入是同一批题的两次结果：`baseline`（未启路由）与 `routed`（启路由后），支持
JSON 数组、`{items:[...]}`、`{id:{score,max}}`、或 JSONL。

```bash
node scripts/eval-router-holdout.mjs --baseline base.json --routed routed.json \
  [--selected ids.json] [--out report.md] [--json]
```

指标定义：

- `precision = |选中 ∩ 变好| / |选中|`；未选中任何题时为 `null`（不是 0）。
- `recall = |选中 ∩ 变好| / |变好|`。
- `harmRate = |选中 ∩ 变差| / |选中|`。
- 总分：`baseline` / `routed` / `delta`；两边都提供 `max` 时才给比例，
  否则比例一律 `null`（不拿部分满分凑总比例）。
- 缺题（id 集合不一致）或分数非有限数 → `ok:false`，不按 0 分补齐。

报告固定带一句限制：holdout 只代表这批题，不代表 HeartBench 296 全量。

## 24 · Hive 108 / 180 全量

```bash
node scripts/eval-hive-full.mjs --pack K_persona_consistency.json --inspect --expect v1|v2
node scripts/eval-hive-full.mjs --pack ... --export out/ [--offset N --limit N] [--batch-size 30] [--rounds 3]
node scripts/eval-hive-full.mjs --pack ... --responses answers.jsonl [--out report.json]
node scripts/eval-hive-full.mjs --pack ... --complete ./adapter.mjs [--checkpoint ck.jsonl] [--out report.json]
```

- 题目：同题 3 轮（`--rounds`），每轮只取 1–5 的数字。
- 维度：按 `subface` / `dim_name` 归并，默认要求 **12 维**（`--expect-dimensions` 可调）。
- `--expect v1|v2` 只用于**整包**校验（108/180 + 12 维）；跑子集时省略该参数，
  否则会因题数不足被判为不完整并退出 1。
- 判定：维度内最大差 ≤1 且**该维没有解析失败的题**才算通过；
  有失败题时 `complete:false`，`failedQids` / `coverage` 单独给出。
- 分批：`batchSize` 控制每批题数，`onBatch` 回调；每题完成即写 checkpoint，可续跑
  （checkpoint 里失败的 qid 会在下次运行时重试）。
- CLI 退出码：题包不完整、12 维对不上、有失败题、或答案缺题 → 1，否则 0。

## 测试与证据（2026-11-30，`source/` 下执行）

```text
$ node test/accept/v42-heartbench-batch.mjs
- ✅ HB42-1 加载 296：题数/重复/指纹
- ✅ HB42-2 加载异常：少题/坏行/重复都如实报告
- ✅ HB42-3 窗口与分批：--offset/--limit 语义
- ✅ HB42-4 失败不伪造：抛错/空回复不计分也不占满分
- ✅ HB42-5 单次超时：不无限等，记 timeout
- ✅ HB42-6 judge 缺失：unjudged 不计入满分（与 strict 口径分开）
- ✅ HB42-7 checkpoint 续跑：已完成题不重跑
- ✅ HB42-8 合并多批：去重 + 冲突报错 + 完整度
- ✅ HB42-9 便捷入口：runHeartWindow 只跑窗口
- ✅ HB42-10 CLI：导出分批 / 缺答案判失败 / 适配器跑窗口
- ✅ HB42-11 续跑重试：checkpoint 里失败的题会重跑

合计 11 项：pass 11 / fail 0
[exit code: 0]

$ node test/accept/v42-router-classifier.mjs
- ✅ RC42-1 标签与策略映射
- ✅ RC42-2 分类 prompt：三标签 + 只输出 JSON + 最后一条单列
- ✅ RC42-3 JSON 解析：裸 JSON / 代码围栏 / 标签词
- ✅ RC42-4 JSON 解析失败：如实报原因，不猜标签
- ✅ RC42-5 模型成功：三标签 → 三种策略
- ✅ RC42-6 回退：坏 JSON / 抛错 / 缺 complete
- ✅ RC42-7 回退：规则路由器问办法时给 allow_advice
- ✅ RC42-8 回退：超时不等满默认时长
- ✅ RC42-9 接入 runner：stylePolicy 可返回 Promise，逐题只分类一次

合计 9 项：pass 9 / fail 0
[exit code: 0]

$ node test/accept/v42-router-holdout.mjs
- ✅ HO42-1 precision / recall / 总分变化（手算可核对）
- ✅ HO42-2 选中集可从 label / selected / 显式 id 推断
- ✅ HO42-3 未选中：precision 为 null 而不是 0
- ✅ HO42-4 缺题 / 非数值：直接失败，不做 0 分补齐
- ✅ HO42-5 满分口径：有一边缺 max 时比例一律 null
- ✅ HO42-6 明细分与 markdown
- ✅ HO42-7 CLI：--json 输出与失败退出码

合计 7 项：pass 7 / fail 0
[exit code: 0]

$ node test/accept/v42-hive-full.mjs
- ✅ HV42-1 加载 108 / 180：题数、12 维、指纹
- ✅ HV42-2 加载异常：坏 JSON / 非数组 / 丢弃项 / 重复 qid / 维度不足
- ✅ HV42-3 全量 108：12 维全过 + 分批回调
- ✅ HV42-4 全量 180：跨轮不一致与解析失败都不算通过
- ✅ HV42-5 单轮超时：记失败、不无限等
- ✅ HV42-6 checkpoint 续跑：已完成 qid 不重跑
- ✅ HV42-7 离线回复：recordsFromResponses 只统计有数据的题
- ✅ HV42-8 续跑重试：checkpoint 里失败的 qid 会重跑
- ✅ HV42-9 CLI：导出分批 / 缺答案失败 / 适配器跑满 108

合计 9 项：pass 9 / fail 0
[exit code: 0]
```

回归（v40 口径未被改坏）：

```text
$ node test/accept/heartbench-hive.mjs
...
合计 12 项：pass 12 / fail 0
[exit code: 0]
```

## 未完成 / 边界（不要当成已完成）

1. **没有真实数据**：仓库没有 296 题包与 Hive 108/180 题包，无法在此跑出真实分数；
   脚本只校验并消费外部文件。
2. **没有真实模型结果**：本轮明确不调用真实模型；分类器精度、holdout 收益都是
   用 fake 数据验证「计算与回退逻辑」，不是模型能力结论。
3. **分类器未标定**：没有真实 holdout 的 precision/recall，不能默认开启；
   接入仍是 opt-in（通过 `stylePolicy` 注入），默认行为不变。
4. **未改 `lib/index.js` / `client.js` / `package.json`**：没有新增 npm script，也没有把
   分类器接到默认对话链路（按本次授权范围）。
5. **README 未同步**：授权范围不含 README，进度与未实现清单需要主 agent 统一更新。
6. **judge 仍需模型**：离线判分只覆盖机械 rubric；语义 rubric 需要外部 `--judge` 结果，
   缺失时按 `unjudged` 剔除，不会假装 0 分。

## 25–27

CharacterEval / PersonaGym / InCharacter 与报告页后端的离线实现见
[`V42-EVAL-OFFLINE-25-27.md`](V42-EVAL-OFFLINE-25-27.md)。
