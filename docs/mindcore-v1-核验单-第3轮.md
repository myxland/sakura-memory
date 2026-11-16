# Mind Core 首版 · 核验单（第 3 轮）

> **本文件是核验单，不是验收结论。申请方不主张验收通过，不请求合并 `main`。**
> 依据长期规则：每轮处理完毕后，若仍有待核验项，即生成新的核验单（本系列：第 1 轮 → 第 2 轮 → 本单）。

---

## 0. 本单要核验的 5 项

| # | 核验点 | 上一轮结论 | 本单要求 |
|---|---|---|---|
| V1 | cross-rule 三个套件的失败数可逐条复跑 | **未完整复验**（只核实到 X9X12=55） | 逐套件跑出 `20 / 32 / 55` |
| V2 | 全量数字两环境口径（根 5840 / 克隆 5838） | 部分（只验到 5838） | 说明差异来源，核对一种环境即可 |
| V3 | 107（断言失败）与 109（✗ 行）的区别与成因 | **申请方此前写错**（109 当作断言失败） | 确认 K1K7 多出的 2 条非断言 ✗ 的成因 |
| V4 | 候选 SHA 取值规则 | 部分（申请写 `e75fbf9`，tip 为 `6a60cfe`） | 确认"记录时 SHA + 核验时实际 SHA + 检查差异"的规则 |
| V5 | "工作树干净"的适用条件 | 不成立（跑测试后 `系统测试记录.md` 变脏） | 确认文档已限定为"提交间状态"并给出复原命令 |

---

## 1. 核验对象

| 项 | 值 |
|---|---|
| 仓库 | `E:\WorkSpace\PersonalMemory` |
| 分支 | `mindcore-1a-impl-clean` |
| 候选 SHA | **权威取值** `git log -1 --format=%H`；本单写作 `72b3019`，本单自身提交后 tip 会再前进一次（这是结构性的，见 V4） |
| `main` | `341ad4b`（未改动、未合并） |
| 源码是否变动 | **自 `b322826` 起 `core/`、`test/`、`scripts/` 无变更**（复跑命令见 V4） |

---

## 2. 逐项核验

### V1 · cross-rule 失败数（逐套件复跑）

```powershell
node test\independent\cross-rule-K1K7.test.mjs 2>&1 | Select-String "assertions_failed"
node test\independent\cross-rule-X1X8.test.mjs  2>&1 | Select-String "assertions_failed"
node test\independent\cross-rule-X9X12.test.mjs 2>&1 | Select-String "assertions_failed"
```

**申请方实测**（本候选上）：

```text
cross-rule-K1K7   → assertions_failed: 20   exit 1
cross-rule-X1X8   → assertions_failed: 32   exit 1
cross-rule-X9X12  → assertions_failed: 55   exit 1
```

**判定标准**：三个数字与上表一致，且三者 exit 均为 1。
**注意**：这是**既有基线**，不是本批改动引入；本单只验"数字可复现"，不要求修复。

### V2 · 全量测试两环境口径

```powershell
node test\run-all.mjs
```

**申请方实测**：仓库根 `5840 通过 / 6 失败 / 5 未统计`，exit 1。
**核验方此前实测**：同 SHA 克隆 `5838 通过 / 6 失败 / 5 未统计`，exit 1。

**差异来源（实测）**：`models/` 未被 git 跟踪，克隆里 `batch5-assembly` 有一块 skip（少 2 条）。

**判定标准**：你所在环境落在 5840 或 5838 之一，且 6 条失败 / 5 个未统计一致。
**采集前提**：必须是**干净工作树**；若存在 `.audit-*/`、`.learnings/` 等未跟踪目录，`batch5-assembly` 的路径守卫会判越界，凭空多出失败。

### V3 · 107 与 109 的区别

```powershell
node test\independent\cross-rule-K1K7.test.mjs 2>&1 | Select-String "✗"
```

**申请方实测**：K1K7 的 ✗ 行 = 22，其中 `assertions_failed` = 20；多出的 2 条非断言标记为：

```text
夹具指纹核对：不一致 ✗（按红处理，不静默继续）
夹具 sha256（运行后） = dba5d190… ✗ 已变
```

**关键事实（实测）**：该套件打印 `运行前 = dba5d190…`、`运行后 = dba5d190…`，**两者相同**；不一致的对象是**任务书基线** `c8b439a1…`。
即：**夹具与任务书基线不符（既有偏差），不是本次运行改写了夹具**。申请方上一份文档误写成"运行改写夹具"，已改正。

**判定标准**：确认"运行前后一致、与任务书基线不一致"，且三套件断言失败合计 **107**（✗ 行 109）。

### V4 · 候选 SHA 取值规则

```powershell
git log -1 --format=%H
git diff --name-only b322826..HEAD -- core test scripts
```

**申请方实测**：第二条**无输出**，exit 0（自 `b322826` 起代码/测试/脚本未变）。

**判定标准**：第二条无输出；并确认规则为——**记录采集时 SHA；核验开始时固定实际候选 SHA；再检查两者之间的差异**。两者可能相差多次提交，也可能相同（不做"必然落后一次"的断言）。

### V5 · "工作树干净"的适用条件

```powershell
git status --short
node scripts\system-test.mjs
git status --short
```

**申请方实测**：跑前为空；跑后出现 `M docs/mindcore-v1-系统测试记录.md`（该文件被本次运行覆盖：时间戳、随机记忆 ID、并发结果）。

**判定标准**：确认该文件是**生成物**（不涉及源码与判据），并接受以下二选一：提交它，或 `git checkout -- docs/mindcore-v1-系统测试记录.md`。

---

## 3. 回归基线（一并核对，不作通过条件）

| 命令 | 期望 | 退出码 |
|---|---|---|
| `node test/mindcore/s12-v1-review-regressions.test.mjs` | 合计 71：PASS 71 / FAIL 0 | 0 |
| `s2 / s3 / s5 / s7 / s9 / s10 / s11` | 8 / 9 / 12 / 30 / 9 / 11 / 8，全 PASS | 0 |
| `node scripts/system-test.mjs` | 系统测试合计 8：通过 8 / 未通过 0 | 0 |
| `node test/independent/core-contract.test.mjs` | 384 通过 / 2 失败（既有基线，未修） | **1** |

---

## 4. 不在本单范围（不要据此判通过）

| 项 | 状态 |
|---|---|
| `core-contract` 2 条失败 | 既有基线，本批未修 |
| `run-all` 6 条失败、`cross-rule` 107 条断言失败、2 个未统计套件 | 既有基线，本批未修 |
| `audit_logs` 旧库属性、其余 45 张表 | 不覆盖（已声明） |
| Linux 真机 `kernel-boot-id`、真实厂商、并发/强杀压测、`mutation-check` 超时 | 未验证 |

---

## 5. 结论表（请核验方填写）

| # | 项目 | 结论 | 依据（命令 + 输出 + 退出码） |
|---|---|---|---|
| V1 | 三套件 `20 / 32 / 55` 可复跑 | | |
| V2 | 全量两环境口径（5840 / 5838） | | |
| V3 | 107（断言）vs 109（✗ 行）及夹具成因 | | |
| V4 | SHA 取值规则 + 代码未变 | | |
| V5 | 工作树干净仅指提交间状态 | | |
| V6 | 是否发现**新的功能级**缺陷 | | |

---

## 6. 声明

- 本单只核验上述 5 项，**不重复**已通过的四项功能核验（CAS / 启动标识 / 哈希版本 / 检索偏离）；
- 若发现文档与代码再次不一致，申请方修文档而不是改判据；
- 既有基线与本单范围外事项见 §4，任何采用决定须以该清单为前提。

**申请方：Mind Core 首版开发方**
**核验单编号：MC-V1-R3**
**日期：2026-11-16**
**候选 SHA：以 `git log -1 --format=%H` 为准（本单写作 `72b3019`）**
