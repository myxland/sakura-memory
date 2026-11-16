# Mind Core 首版 · 核验单（第 6 轮）

> **核验单，不是验收结论。申请方不主张验收通过，不请求合并 `main`。**
> 第 5 轮核定：试用通过，但 T-2 判据无效、清理脚本仍会误删。本轮只申请这两项的定向核验。

---

## 0. 本轮要核验的 2 项

| # | 核验点 | 第 5 轮结论 | 本单要求 |
|---|---|---|---|
| Y1 | T-2 判据能检出"过滤字段错误" | **无效**（改回错误过滤，S12 仍 PASS 73/0） | 精确注入错误过滤后，T-2 必须变红、exit 1 |
| Y2 | 清理脚本不再构成误删风险 | 脚本仍在，重跑会再次删基线 | 确认脚本已删除；再确认基线文档存在 |

---

## 1. 核验对象

| 项 | 值 |
|---|---|
| 分支 | `mindcore-1a-impl-clean` |
| 候选 SHA | 核验开始时 `git log -1 --format=%H`（本单写作 `b520911`） |
| `main` | `341ad4b`（未改动、未合并） |

---

## 2. Y1 · T-2 现在能红

### 2.1 旧判据为什么抓不到

- 旧的 T-2 断言的是 `chatOnce()` **返回数组**的长度，而该数组已过上下文层过滤（`redactHits`），确认档会被二次丢弃；
- 并且用默认 `limit=3`：错行占 1 个名额后仍有空位，旧记忆照样进得去。

所以即使过滤字段写错，旧判据依然为绿——**只有 `limit=1` 时名额被占满才暴露**（这正是核验报告的独立实验）。

### 2.2 新判据断言什么

`s12` 的 `T-2` 现在同时断言三件事：

1. **单元级**：`recentMemories(db,{limit:3})` 自己就不得返回确认档（不依赖下游二次过滤）；
2. **配额级**：`chatOnce(..., {limit:1})` 仍必须带回"龙井"那条，且请求中无手机号；
3. **常规配额**：`limit=3` 同上。

### 2.3 申请方负向验证（关键）

把 `recentMemories` 的 `cloud_policy` 过滤改回 `sensitivity`：

```text
注入行: 235（recentMemories 内）
❌ T-2 回退必须按 cloud_policy 排除拦截档（确认档不得占名额挤掉可用记忆）
合计 73：PASS 72 / FAIL 1
exit code: 1
```

正确过滤下：

```text
✅ T-2 … limit1Memories=1 limit1HasTea=true limit1Leak=false limit3Memories=1 limit3Leak=false
合计 73：PASS 73 / FAIL 0
```

**请核验方独立复跑这条负向验证**（不必看我脚本）：

```powershell
# 1) 定位 recentMemories 内的过滤行（注意同句子在 searchMemories 里也有一处）
Select-String -Path core\mindcore\memory.js -Pattern "NOT IN \('confirm','deny'\)"

# 2) 只改 recentMemories 那一处：cloud_policy → sensitivity
# 3) node test\mindcore\s12-v1-review-regressions.test.mjs   → T-2 必须 ❌，exit 1
# 4) 改回
```

> 申请方第一次做这个负向验证时改错了行（`String.replace` 命中 `searchMemories` 里同名子句），
> 结果 T-2 依旧为绿——**那是一次无效实验**。这条也写进提交说明，避免再犯。

---

## 3. Y2 · 清理脚本已删除

```powershell
Test-Path scripts\_cleanup.mjs           # 期望 False
git log --oneline -3 -- scripts/_cleanup.mjs
```

**申请方实测**：脚本已删除（提交 `b520911`），其删除原因与保留清单的前缀错误记录在
`docs/mindcore-v1-基线文档索引.md`。

**请核验方做的事**：确认脚本不存在；确认 4 份基线仍在（3 份入库 + 1 份在索引中给出恢复命令与 sha256）；
**试用期间不要执行任何清理脚本**。

---

## 4. 回归（不作通过条件）

| 命令 | 期望 | 退出码 |
|---|---|---|
| `node scripts\trial-cli.mjs` | `TRIAL PASS`，`rawPhoneInRequests=false` | 0 |
| `node test\mindcore\s12-v1-review-regressions.test.mjs` | 合计 73：PASS 73 / FAIL 0 | 0 |
| `s2 / s3 / s5 / s7 / s9 / s10 / s11` | 8 / 9 / 12 / 30 / 9 / 11 / 8 | 0 |
| `node scripts\system-test.mjs` | 8/0 | 0 |

---

## 5. 仍未解决 / 未验证（原样保留）

| 项 | 状态 |
|---|---|
| 真实厂商闭环 | **未验证**（无密钥，全部走本地桩） |
| 回退的相关性判断 | 未做（无关问句会带入 1–3 条记忆） |
| 检索质量（同义/代词） | 关键词排序，非 FTS5/BM25 |
| `run-all` 6 条失败 / cross-rule 107 条断言失败 / 2 个未统计套件 | 既有基线，未修 |
| `core-contract` 384/2 | 既有基线，未修 |
| `audit_logs` 旧库属性、其余 45 张表 | 不覆盖 |
| 并发 / 长事务 / 强杀压测 | 未做 |

---

## 6. 结论表（请核验方填写）

| # | 项目 | 结论 | 依据（命令 + 输出 + 退出码） |
|---|---|---|---|
| Y1 | 精确注入错误过滤后 T-2 变红 | | |
| Y2 | `scripts/_cleanup.mjs` 不存在、基线仍在 | | |
| Y3 | 回归数字与文档一致 | | |
| Y4 | 是否发现**新的功能级**缺陷 | | |

---

## 7. 声明

- 本单只核验 Y1、Y2 两项；
- 若发现新功能缺陷，先修再申请，不以改判据代替修复；
- **不主张验收通过、不请求合并 `main`**。

**核验单编号：MC-V1-R6**
**日期：2026-11-16**
**候选 SHA：以 `git log -1 --format=%H` 为准（本单写作 `b520911`）**
