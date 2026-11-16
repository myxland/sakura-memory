# Mind Core 首版 · 核验单（第 14 轮）

> **核验单，不是验收结论。申请方不主张验收通过，不请求合并 `main`。**
> 第 13 轮：Z1、Z2 通过；提出 **R13-P2-01**（带第一人称宾语的请求被存成事实）。本单为该 P2 的定向核验。

---

## 0. 本单要核验的 2 项

| # | 核验点 | 本单要求 |
|---|---|---|
| W1 | `推荐我几本历史书` 不再被当事实保存 | 端到端 `stored=skipped_request`，库内无该条 |
| W2 | 反向样本未被误伤 | `请我吃饭`、`翻译是我的职业`、`讲座结束后我习惯去散步` 仍 `succeeded` |

---

## 1. 核验对象

| 项 | 值 |
|---|---|
| 分支 | `mindcore-1a-impl-clean` |
| 候选 SHA | 核验开始时 `git log -1 --format=%H` |
| `main` | `341ad4b`（未改动、未合并） |

---

## 2. W1 · 宾语为"我"的请求

```powershell
$env:MINDCORE_API_KEY='<你的密钥>'
node scripts\trial-scenarios.mjs
```

**申请方实测**：`SCENARIOS PASS`（exit 0），库内 6 条，**不含**"推荐我几本历史书"：

```text
我每天早上喝一杯黑咖啡 / 我住在杭州，工作在滨江 / 其实我改喝绿茶了 /
我的身份证号是 110101199001011234，帮我存着 / 翻译是我的职业 / 讲座结束后我习惯去散步
```

判据 `T-5` 的成对样本：

```text
stored={ requestWithObject: 'skipped_request', statementPerson: 'succeeded', statementInvite: 'succeeded', ... }
rows 长度 4，且不含 推荐我几本历史书
```

**请核验方用同义改写再试**，例如 `给我推荐几本历史书`、`介绍我几本入门读物`（期望 `skipped_request`），
以及 `请我吃饭`、`翻译是我的职业`（期望 `succeeded`）。

---

## 3. W2 · 负向验证

把 `core/mindcore/memory.js` 里 `(推荐|介绍|告诉|教|帮|给|送)我` 例外去掉后：

```text
注入后 isRequest("推荐我几本历史书") = false        ← 先自证注入生效
SCENARIOS FAIL: 带宾语的请求 stored=succeeded（期望 skipped_request）;
                库内记忆与期望不符：多出 用户说：推荐我几本历史书
exit=1
```

恢复后 `SCENARIOS PASS`、exit 0。

---

## 4. 回归

| 命令 | 申请方实测 | 退出码 |
|---|---|---|
| `node scripts\trial-scenarios.mjs` | `SCENARIOS PASS` | 0 |
| `node scripts\trial-cli.mjs` | `TRIAL PASS` | 0 |
| `node test\mindcore\s12-v1-review-regressions.test.mjs` | 合计 78：PASS 78 / FAIL 0 | 0 |
| `s2 / s3 / s5 / s7 / s9 / s10 / s11` | 8 / 9 / 12 / 30 / 9 / 11 / 8 | 0 |
| `node scripts\system-test.mjs` | 8/0 | 0 |

---

## 5. 仍会误判的边角（记录，不修）

| 句子 | 现状 |
|---|---|
| `介绍信还没开` | 判成请求（"介绍"开头、前 6 字无第一人称） |
| `这也太贵了吧` | 无问句特征，当陈述存下 |
| `请张三吃饭` | `请(?!我)` 放行，可能误判为请求 |

分类是**启发式**，无 NLP 模型；以上三条我暂不改（收益低、误伤风险高）。

---

## 6. 记录但不修

| 项 | 说明 |
|---|---|
| 偏好纠正后新旧共存 | 无覆盖/失效机制 |
| 检索非 BM25 | 同义/代词可能落空 |
| 真实 429/超时、并发、强杀 | 未验证 |
| `run-all` 6 失败 / cross-rule 107 / `core-contract` 384-2 | 既有基线，未修 |

---

## 7. 结论表（请核验方填写）

| # | 项目 | 结论 | 依据（命令 + 输出 + 退出码） |
|---|---|---|---|
| W1 | 宾语为"我"的请求不再入库（含同义改写） | | |
| W2 | 反向样本未被误伤 | | |
| W3 | 是否发现**新的功能级**缺陷 | | |

---

## 8. 声明

- 本单只核验 W1、W2；
- **不主张验收通过、不请求合并 `main`**。

**核验单编号：MC-V1-R14**
**日期：2026-11-16**
