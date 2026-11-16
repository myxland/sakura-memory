# Mind Core 受控 CLI 试用记录（第 1 次）

> 试用目的：按第四轮核验建议，围绕**真实对话 → 记忆写入 → 重启后回忆**跑通闭环并找出实际功能问题。
> **不是验收**，也不覆盖真实厂商模型。

---

## 1. 试用方式

| 项 | 值 |
|---|---|
| 候选 | 本轮修复后的分支 HEAD（`git log -1 --format=%H`） |
| 模型 | **本地 OpenAI 兼容桩**（无外部密钥；桩把收到的 messages 记下来，用于验证"记忆确实进了 prompt"） |
| 数据库 | 临时目录下独立库（每条命令独立进程，仅通过库文件通信） |
| 脚本 | `scripts/trial-cli.mjs`（可复跑，`--keep` 可保留临时库） |

命令：

```powershell
node scripts\trial-cli.mjs
```

---

## 2. 第一次试用：抓到一个真实功能问题

| 步骤 | 命令 | 结果 |
|---|---|---|
| 初始化 | `… init` | exit 0，`schemaVersion:1` |
| 写入 | `… chat 我喜欢喝龙井茶` | `stored=succeeded` |
| 重启后检索 | `… recall 龙井` | **命中 1 条** |
| 重启后提问 | `… chat 我平时喝什么茶？` | **`memories:0`** ← 记忆没进 prompt |
| 重复陈述 | `… chat 我喜欢喝龙井茶` | `stored=skipped_duplicate`，`memories:1` |
| 敏感输入 | `… chat 我的手机号是 13800138000` | prompt 中为 `［已脱敏］`，`stored=succeeded` |

**问题**：问句"我平时喝什么茶？"与记忆"我喜欢喝龙井茶"**没有共同关键词**，关键词检索必然 0 命中，
于是"重启后能回忆"在自然提问下**不成立**——这是首版检索偏离（非 BM25）带来的**可用性阻断**，此前文档只写了"排序简化"，没写这个后果。

---

## 3. 修复：问句零命中时做**有界回退**

- 新增 `recentMemories(db, { limit, excludeBlocked })`：按 `updated_at DESC` 取最近 N 条可用记忆，**仍排除 confirm/deny 档**；
- `chatOnce`：仅当**本次输入是问句**且检索 **0 命中**时，回退取最近 `limit`(默认 3) 条，并在 meta 里标记 `retrievalFallback:"recent"`；
- 非问句零命中**不回退**（避免把无关记忆塞进每次对话）。

判据 `T-1`（s12）：

```text
✅ T-1 问句在关键词零命中时必须回退最近记忆（否则重启后"回忆"失效）
   questionMemories=1 questionFallback="recent" statementMemories=0 statementFallback=null
```

---

## 4. 第二次试用（修复后）

```text
chat 我平时喝什么茶？  → reply: 据我记忆，你喜欢喝龙井茶。
                          meta {"memories":1,"retrievalFallback":"recent","stored":"skipped_question"}
TRIAL PASS
```

六步全部符合预期：写入 → 重启检索命中 → 重启提问用上记忆 → 重复判重 → 敏感脱敏。

---

## 5. 本轮实测汇总

| 命令 | 结果 | 退出码 |
|---|---|---|
| `node scripts\trial-cli.mjs` | TRIAL PASS | 0 |
| `node test\mindcore\s12-v1-review-regressions.test.mjs` | 72：PASS 72 / FAIL 0 | 0 |
| `s2 / s3 / s5 / s7 / s9 / s10 / s11` | 8 / 9 / 12 / 30 / 9 / 11 / 8 | 0 |
| `node scripts\system-test.mjs` | 系统测试合计 8：通过 8 / 未通过 0 | 0 |

---

## 6. 试用发现但**未修**的项

| 项 | 说明 |
|---|---|
| 无关问句也会带回最近记忆 | 回退是"有界但不做相关性判断"，问句与记忆无关时会带入 1–3 条无关记忆；属首版简化 |
| 真实厂商闭环 | 无密钥，**未验证**（真实超时/限流/响应形状） |
| 检索质量 | 仍是关键词命中数排序，**不是 FTS5/BM25**；同义表达、代词指代无法命中 |
| 全量基线 | `run-all` 6 条失败 + 3 个 cross-rule 套件 107 条断言失败 + 2 个未统计套件，均未修 |

---

## 7. 声明

- 本轮为**受控试用**，用的是本地桩，不是真实模型；结论只覆盖"流程能跑通"；
- 修复有判据（T-1）且复跑记录在案；
- **不主张验收通过、不请求合并 `main`**。

---

## 8. 试用第 2 次：核验指出两处问题后的修复

### 8.1 P2 · 回退过滤字段错误（已修）

`recentMemories()` 原先用 `sensitivity` 去比 `confirm`/`deny`，但这两个值是 `cloud_policy` 的取值；
`sensitivity` 只有 `normal/personal/sensitive/restricted`。该子句**永远不命中**，于是确认档记忆先占名额、
随后被上下文层丢弃，旧的可记忆仍进不了 prompt——**回忆照样失效，只是更隐蔽**。

改为按 `cloud_policy` 过滤（`NOT IN ('confirm','deny')`）。注意 schema 约束：`sensitivity='sensitive' ⇔ cloud_policy='confirm'`，
构造该状态的判据必须同时设两列，否则触发 CHECK 失败。

判据 `T-2`（s12）：

```text
✅ T-2 回退必须按 cloud_policy 排除拦截档（确认档不得占名额挤掉可用记忆）
   rows=[{"p":"confirm","s":"sensitive"},{"p":"allow","s":"normal"}] memories=1 fallback="recent" blockedLeaked=false
```

### 8.2 P2 · 试用判据不够严（已补强）

此前只检查终端输出是否脱敏，没有检查**桩实际收到了什么**。现补：

- 逐步断言**每一步的退出码**（缺密钥场景除外）；
- 断言 `13800138000` **不出现在任何**发给模型的请求体里；
- 输出 `rawPhoneInRequests` 字段，让结论可见而不是靠推断。

实测：`"rawPhoneInRequests": false`，`TRIAL PASS`。

> 为什么这条重要：脱敏发生在发送前，终端回显永远看不出泄漏；只有检查请求体才能证明"没发出去"。

### 8.3 P1 · 清理提交误删基线（已恢复，单独提交）

清理脚本的保留清单漏写 `docs/` 前缀，导致 v4.1 只读设计、v4.2 锁补充、v3.2 任务书、实施前核查报告被删。
已单独提交恢复 3 份（第 4 份因含 js 代码块触发 `agent-guard` R2，记入 `docs/mindcore-v1-基线文档索引.md` 并给出恢复命令）。

### 8.4 第 2 次试用结果

```text
trial-cli        TRIAL PASS（rawPhoneInRequests=false）
s12              73：PASS 73 / FAIL 0
s2/3/5/7/9/10/11 8/9/12/30/9/11/8
system-test      系统测试合计 8：通过 8 / 未通过 0
```
