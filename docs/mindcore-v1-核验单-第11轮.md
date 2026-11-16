# Mind Core 首版 · 核验单（第 11 轮）

> **核验单，不是验收结论。申请方不主张验收通过，不请求合并 `main`。**
> 第 10 轮：保存提示修复通过、认可"先存后答"；**新增 P2**——模型失败后记忆已保存，但 CLI 只报模型错误。

---

## 0. 本单要核验的 1 项

| # | 核验点 | 本单要求 |
|---|---|---|
| X1 | 模型调用失败时，CLI 必须**同时**报告本轮记忆结果 | 端到端：死端口 + 真实 CLI，确认打印两行且库里确有该条 |

---

## 1. 核验对象

| 项 | 值 |
|---|---|
| 分支 | `mindcore-1a-impl-clean` |
| 候选 SHA | 核验开始时 `git log -1 --format=%H` |
| `main` | `341ad4b`（未改动、未合并） |

---

## 2. X1 · 失败时报告记忆结果

### 2.1 端到端复跑（建议核验方照此做）

```powershell
$d = Join-Path $env:TEMP ("mc-fail-" + (Get-Random)); New-Item -ItemType Directory -Force $d | Out-Null
$env:MINDCORE_DB = Join-Path $d 'trial.db'
$env:MINDCORE_API_KEY='dummy'
$env:MINDCORE_BASE_URL='http://127.0.0.1:9/v1'
node scripts\mindcore-cli.mjs init
node scripts\mindcore-cli.mjs chat "我喜欢喝龙井茶"
```

**申请方实测**：

```text
chatExit: 3
chat: 模型不可用 E_PROVIDER_NETWORK 模型调用网络失败：fetch failed
chat: 本轮记忆 已保存到本地记忆
```

并且库里确实有该条（`rowsInDb: 1`，`用户说：我喜欢喝龙井茶`）。

**判定标准**：两行都出现；退出码 3；库中确有该条。若只出现模型错误、或库中无该条，均判不通过。

### 2.2 判据

```text
✅ T-4 模型调用失败时必须一并报告记忆结果（不能只报模型错误）
   threw=true code="E_PROVIDER_NETWORK" storedStatus="succeeded" summary="已保存到本地记忆" rowsInDb=1
✅ T-4b 记忆结果表述：五种状态各有明确说法，不得含糊
```

**T-4b 的五种状态**（同一函数 `describeStoreOutcome` 供 CLI 与错误路径共用）：

| 状态 | 表述 |
|---|---|
| `succeeded` | 已保存到本地记忆 |
| `skipped_duplicate` | 此前已保存过，本轮未重复保存 |
| `rejected` | 未保存（治理规则拒绝） |
| `skipped_question` | 未保存（问句不当事实） |
| `storeError` | 保存失败（错误码） |

---

## 3. 回归

| 命令 | 申请方实测 | 退出码 |
|---|---|---|
| `node scripts\trial-cli.mjs` | `TRIAL PASS` | 0 |
| `node test\mindcore\s12-v1-review-regressions.test.mjs` | 合计 76：PASS 76 / FAIL 0 | 0 |
| `s2 / s3 / s5 / s7 / s9 / s10 / s11` | 8 / 9 / 12 / 30 / 9 / 11 / 8 | 0 |
| `node scripts\system-test.mjs` | 8/0 | 0 |

---

## 4. 明确不承诺的事项

| 项 | 说明 |
|---|---|
| 提示词**彻底消除**"之后可以直接告诉我号码"这类引导 | **不承诺**。核验方在真实模型上仍观察到该引导；本轮只降低概率，已在试用记录 §8.5 写明 |
| 真实 429 / 超时 / 并发 / 强杀 | 未验证 |
| `run-all` 6 失败 / cross-rule 107 / `core-contract` 384-2 | 既有基线，未修 |

---

## 5. 结论表（请核验方填写）

| # | 项目 | 结论 | 依据（命令 + 输出 + 退出码） |
|---|---|---|---|
| X1 | 失败时两行输出 + 库内确有该条 | | |
| X2 | 是否发现**新的功能级**缺陷 | | |

---

## 6. 声明

- 本单只核验 X1；
- **不主张验收通过、不请求合并 `main`**。

**核验单编号：MC-V1-R11**
**日期：2026-11-16**
