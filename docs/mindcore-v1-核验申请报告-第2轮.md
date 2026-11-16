# Mind Core 首版 · 核验申请报告（第 2 轮）

> 本文件是**核验申请**，不是验收结论。
> **申请方不主张验收通过，不请求合并 `main`。**

---

## 0. 申请事项

第 3 轮审批已判定四项定向修复**通过**，同时指出两处**文档不同步**（全量数字、交付风险文档的锁描述）。
本轮申请只核验**这两处是否已修正到位**，以及**自上次批准以来源码是否未变**。

**不申请**验收、**不申请**合并 `main`、**不申请**扩大范围到未验证项。

---

## 1. 核验对象

| 项 | 值 |
|---|---|
| 仓库 | `E:\WorkSpace\PersonalMemory` |
| 分支 | `mindcore-1a-impl-clean` |
| 候选 SHA | **权威取值**：`git log -1 --format=%H`（申请时写作 `e75fbf9`；本文件自身提交使其推进为 `6a60cfe`） |
| 说明 | 文档里写的是**记录时的 SHA**；核验开始时请先固定**实际候选 SHA**（`git log -1`），再检查两者之间的差异（§1.1 的机械规则）。两者可能相差多次提交，也可能相同 |
| `main` | `341ad4b`（未改动、未合并） |
| 工作树 | 提交间状态干净；**跑测试后会脏**：`docs/mindcore-v1-系统测试记录.md` 被本次运行覆盖（见 §3 第 4 条） |

### 1.1 自上次批准（`b322826`）以来的变更——**全部为文档**

实测命令与输出：

```text
$ git diff --stat b322826..HEAD
 docs/mindcore-v1-交付说明与风险.md    |  12 +-
 docs/mindcore-v1-总报告.md            |   6 +-
 docs/mindcore-v1-核验申请报告.md      | 174 +++++++++++++++++++++
 docs/mindcore-v1-系统测试记录.md      |  10 +-
 docs/mindcore-v1-验收证据.md          | 164 ++++++++++++++-----
 5 files changed, 315 insertions(+), 51 deletions(-)

$ git diff --name-only b322826..HEAD | Select-String '^(core|test|scripts)/'
（无输出）
```

**结论（实测）**：自 `b322826` 起**没有任何 `core/**`、`test/**`、`scripts/**` 变更**，因此第 3 轮审批对（核验方实测 tip 为 `6a60cfe`，与本文"权威取值"一致。）
P1-CAS / P2-01 / P2-HV / P2-RET 的判定**同样适用于本候选**。

**但**：`docs/mindcore-v1-验收证据.md` 被重新生成过（因为它记录每次运行的原始输出），所以"证据 SHA"需按 §5 的规则读取。

---

## 2. 申请核验的 3 项

### 2.1 D-1：`交付说明与风险` 的锁描述必须与代码一致

| 项 | 内容 |
|---|---|
| 文件 | `docs/mindcore-v1-交付说明与风险.md` §3.5 |
| 上一轮问题 | 仍写 `mc:lock:writer`、"无后台定时器" |
| 现已改为 | `LOCK_KEY = 'core:writer_lock'`；`HEARTBEAT_INTERVAL_MS = 5000`；`startCore` 内 `setInterval` 自动续期（`unref`、`close()` 清理）；TTL = 3×心跳 = 15000ms；补 `cas_conflict` 语义说明 |
| 请核验方做的事 | 用 grep 直接对照代码常量与文档文字，确认文字与代码一致（见下命令） |

```powershell
node -e "const t=require('fs').readFileSync('core/mindcore/lock.js','utf8'); console.log(/LOCK_KEY = 'core:writer_lock'/.test(t), /HEARTBEAT_INTERVAL_MS = 5000/.test(t), /DEFAULT_TTL_MS = 15000/.test(t))"
node -e "const t=require('fs').readFileSync('docs/mindcore-v1-交付说明与风险.md','utf8'); console.log(t.includes('core:writer_lock'), t.includes('HEARTBEAT_INTERVAL_MS = 5000'), t.includes('cas_conflict'))"
```

**判定标准**：两条命令均输出 `true true true`。

### 2.2 D-2：全量测试数字必须给出两种环境的口径

| 项 | 内容 |
|---|---|
| 上一轮问题 | 申请报告只写 5840，核验实测 5838，看似过期 |
| 现已改为 | 两列并列：**仓库根 5840** / **同 SHA 克隆 5838**，并写明原因（`models/` 未 git 跟踪，`batch5-assembly` 在克隆里少 2 条） |
| 另 | 失败构成三类分列：标准计数 **6**；无标准结果行套件 **断言失败 107**（`cross-rule-K1K7` **20** + `X1X8` **32** + `X9X12` **55**，✗ 行 109，K1K7 另有 2 条非断言标记）；未统计 **2 个套件** |
| 逐套件复跑 | `node test\independent\cross-rule-K1K7.test.mjs 2>&1 \| Select-String "assertions_failed"` → `20`；`cross-rule-X1X8` → `32`；`cross-rule-X9X12` → `55`（三者 exit 1） |
| 请核验方做的事 | 在**干净工作树**上跑一次 `node test\run-all.mjs`，核对你所在环境落在 5840 还是 5838 |

**判定标准**：数字与文档所列两列之一相符，且失败构成与三类分列相符。

### 2.3 D-3：P3 契约基线必须明确"未修"

| 项 | 内容 |
|---|---|
| 现状 | `node test\independent\core-contract.test.mjs` → 断言 386、**384 通过 / 2 失败**、exit 1 |
| 失败项 | `operation_keys.status` 枚举缺"实现自设"登记；`claims.js:normalizeContract` 死 import |
| 现已改为 | 在申请报告与总报告中**明确列为既有基线、本批未修**，不宣称契约基线全绿 |
| 请核验方做的事 | 确认文档如实标注；**不要求**本批修复它 |

---

## 3. 回归基线（请一并核对，不作通过条件）

| 命令 | 期望 | 退出码 |
|---|---|---|
| `node test/mindcore/s12-v1-review-regressions.test.mjs` | 合计 71：PASS 71 / FAIL 0 | 0 |
| `s2 / s3 / s5 / s7 / s9 / s10 / s11` | 8 / 9 / 12 / 30 / 9 / 11 / 8，全 PASS | 0 |
| `node scripts/system-test.mjs` | 系统测试合计 8：通过 8 / 未通过 0 | 0 |
| `node test/run-all.mjs` | 根 5840 / 克隆 5838 通过；6 失败；5 未统计 | **1** |
| `node test/independent/core-contract.test.mjs` | 384 通过 / 2 失败（既有基线） | **1** |

**采集前提（前两轮数字对不上的真实原因）**：

1. **必须是干净工作树**：未跟踪目录（`.audit-*/`、`.learnings/`）会让 `batch5-assembly` 的路径守卫判越界，凭空多出失败；
2. **克隆比仓库根少 2**：`models/` 未被 git 跟踪；
3. `run-all` 的 6 条失败与 5 个未统计套件为**既有基线**，与本批改动无交集；
4. **跑完测试工作树不再干净**：`docs/mindcore-v1-系统测试记录.md` 会被本次运行覆盖（时间戳、随机记忆 ID、并发结果）。
   这是**生成物**，不是判据变更。归档前二选一：提交它，或复原：

```powershell
git checkout -- docs/mindcore-v1-系统测试记录.md
```

   本轮的"工作树干净"指的是**提交间状态**；测试后出现的该文件修改属预期。

---

## 4. 明确不在本次申请范围内

| 项 | 状态 |
|---|---|
| `audit_logs` 旧库 `AUTOINCREMENT` 与 detail 512 CHECK | 无判据（仅新建库有） |
| schema.sql 其余 45 张表 | 不覆盖（有意收缩） |
| `core-contract` 2 条失败 | **既有基线，本批未修**（见 §2.3） |
| Linux 重启后 `kernel-boot-id` 变化 | 未实测（仅源码核对） |
| 真实厂商模型 | 未验证（环境无密钥） |
| 并发迁移压测 / 长事务 / 强杀 | 未做 |
| `mutation-check` 超时 | 未追因 |

---

## 5. 证据读取规则（避免再次出现 SHA 错配）

- `docs/mindcore-v1-验收证据.md` 首部标注的是**采集时的 SHA**，其后若只有文档提交，源码不变；
- 判断"证据是否对应当前候选"的机械方法：

```powershell
git diff --name-only <证据SHA>..HEAD | Select-String '^(core|test|scripts)/'
```

**无输出 = 代码未变，证据仍适用**；有输出 = 需在候选上重采。

---

## 6. 请核验方填写的结论表

| # | 核验项 | 结论（通过 / 不通过 / 部分） | 依据（命令 + 输出 + 退出码） |
|---|---|---|---|
| 1 | D-1 交付说明锁描述与代码一致 | | |
| 2 | D-2 全量数字两环境并列且与实测相符 | | |
| 3 | D-3 P3 契约基线如实标注为未修 | | |
| 4 | §1.1 自 `b322826` 起仅文档变更（代码未变） | | |
| 5 | 回归基线（§3）与文档一致 | | |
| 6 | 是否发现**新的功能级**缺陷 | | |

---

## 7. 声明

- 本轮只申请**文档同步与结论适用范围**的核验，不重复申请已通过的四项功能核验；
- 若发现文档与代码再次不一致，我会修文档（而不是改代码去迁就文档），并在下一轮申请中列明；
- 已知未修与未验证项见 §4，任何采用决定应以该清单为前提。

**申请方：Mind Core 首版开发方**
**申请日期：2026-11-16**
**候选 SHA：`e75fbf9d7e59239ec11700f34202df04f87f2956`（权威取值 `git log -1 --format=%H`）**
