# Mind Core 首版 · 核验单（第 5 轮）

> **核验单，不是验收结论。申请方不主张验收通过，不请求合并 `main`。**
> 前情：第 4 轮文档核验收口；试用第 1 次（`9896c4f`）被判 P1×1 + P2×2，本轮为修复后的申请。

---

## 0. 本轮要核验的 4 项

| # | 核验点 | 来源 | 本单要求 |
|---|---|---|---|
| X1 | 回退按 `cloud_policy` 过滤（不再用 `sensitivity`） | 试用核验 P2 | 构造"确认档更新更晚"的场景，确认它不占名额、不进 prompt |
| X2 | 试用判据检查**请求体**而非终端回显 | 试用核验 P2 | 确认 `rawPhoneInRequests=false` 由请求体断言得出 |
| X3 | 清理误删的基线文档已恢复，且与功能修复**分开提交** | 试用核验 P1 | 确认 3 份恢复、1 份入索引、提交可分离 |
| X4 | 回归与试用结果可复跑 | 常规 | 逐条核对数字与退出码 |

---

## 1. 核验对象

| 项 | 值 |
|---|---|
| 仓库 | `E:\WorkSpace\PersonalMemory` |
| 分支 | `mindcore-1a-impl-clean` |
| 候选 SHA | 核验开始时用 `git log -1 --format=%H` 固定（本单写作 `b4e38da`） |
| `main` | `341ad4b`（未改动、未合并） |

**相关提交（供分离审阅）**：

```text
b4e38da fix(trial): cloud_policy 过滤 + 试用请求体断言
d57f0a2 restore(v1): 恢复 3 份基线文档 + 基线索引（与功能修复分开）
9896c4f fix(trial): 问句零命中回退最近记忆 + trial 工具
95b8146 chore: 清理 199 个文件（含误删，已由 d57f0a2 恢复）
```

---

## 2. 逐项核验

### X1 · 回退过滤字段

```powershell
node test\mindcore\s12-v1-review-regressions.test.mjs
```

**申请方实测**：

```text
✅ T-2 回退必须按 cloud_policy 排除拦截档（确认档不得占名额挤掉可用记忆）
   rows=[{"p":"confirm","s":"sensitive"},{"p":"allow","s":"normal"}] memories=1 fallback="recent" blockedLeaked=false
合计 73：PASS 73 / FAIL 0
```

**请核验方独立做的事**：不看我的判据，自己插两行（旧的可记忆 + 更新的确认档），把确认档置为
`sensitivity='sensitive', cloud_policy='confirm'`（schema 约束要求两者匹配），然后问一个与两行都无共同关键词的问句，
确认：①只回退 1 条；②确认档文本不在 prompt；③若把 `recentMemories` 的过滤改回 `sensitivity`，该项必须变红。

### X2 · 试用断言检查请求体

```powershell
node scripts\trial-cli.mjs
```

**申请方实测**：`"rawPhoneInRequests": false`，`TRIAL PASS`，退出码 0。

**判定标准**：输出里 `rawPhoneInRequests` 为 `false`，且脚本对每一步单独断言退出码。
**请核验方做的事**：把 `chatOnce` 里的脱敏临时改成"原样发送"（副本里），确认 `rawPhoneInRequests` 变为 `true` 且 `TRIAL FAIL`——
即该断言**能抓住泄漏**，不是装饰。

### X3 · 基线恢复与提交分离

```powershell
git log --oneline -6
git show --stat d57f0a2 | Select-Object -First 8
ls docs | Select-String 'MindCore'
```

**申请方实测**：`d57f0a2` 只含 4 个文件（3 份恢复 + 1 份索引），不含任何 `core/`、`test/`、`scripts/` 变更。

**判定标准**：恢复提交与功能提交可分；3 份文档存在且字节数与索引一致（7003 / 2164 / 8839；v4.1 因加了历史基线横幅较原件多 308 字节）；
第 4 份（`第一批任务书-v3.2`）在索引中给出 `sha256` 与恢复命令。

### X4 · 回归与试用

| 命令 | 期望 | 退出码 |
|---|---|---|
| `node scripts\trial-cli.mjs` | `TRIAL PASS`，`rawPhoneInRequests=false` | 0 |
| `node test\mindcore\s12-v1-review-regressions.test.mjs` | 合计 73：PASS 73 / FAIL 0 | 0 |
| `s2 / s3 / s5 / s7 / s9 / s10 / s11` | 8 / 9 / 12 / 30 / 9 / 11 / 8，全 PASS | 0 |
| `node scripts\system-test.mjs` | 系统测试合计 8：通过 8 / 未通过 0 | 0 |
| `node test\run-all.mjs` | 克隆 5838–5840 / 6 失败 / 5 未统计 | **1** |
| `node test\independent\core-contract.test.mjs` | 384 通过 / 2 失败（既有基线） | **1** |

---

## 3. 不在本单范围

| 项 | 状态 |
|---|---|
| 真实厂商闭环（真实超时/限流/响应形状） | **未验证**（无密钥，全部走本地桩） |
| 回退的相关性判断 | 未做：无关问句也会带入 1–3 条记忆 |
| 检索质量（同义/代词） | 仍是关键词排序，非 FTS5/BM25 |
| `run-all` 6 条失败、cross-rule 107 条断言失败、2 个未统计套件 | 既有基线，未修 |
| `core-contract` 2 条失败 | 既有基线，未修 |
| `audit_logs` 旧库属性、其余 45 张表 | 不覆盖 |
| 并发/长事务/强杀压测 | 未做 |

---

## 4. 结论表（请核验方填写）

| # | 项目 | 结论 | 依据（命令 + 输出 + 退出码） |
|---|---|---|---|
| X1 | 回退按 cloud_policy 过滤 | | |
| X2 | 请求体断言能抓住泄漏 | | |
| X3 | 基线恢复且与功能分离 | | |
| X4 | 回归与试用数字一致 | | |
| X5 | 是否发现**新的功能级**缺陷 | | |

---

## 5. 声明

- 本单只核验上述 4 项；真实厂商、并发与全量基线不在范围内；
- 若发现新功能缺陷，先修再申请，不用改判据代替修复；
- **不主张验收通过、不请求合并 `main`**。

**申请方：Mind Core 首版开发方**
**核验单编号：MC-V1-R5**
**日期：2026-11-16**
**候选 SHA：以 `git log -1 --format=%H` 为准（本单写作 `b4e38da`）**
