# Mind Core 首版 · 交付报告（含未完成内容与原因）

> 本报告是 **交付说明**，不是验收结论。
> **不主张验收通过、不请求合并 `main`。**

---

## 1. 交付对象

| 项 | 值 |
|---|---|
| 仓库 | `E:\WorkSpace\PersonalMemory` |
| 分支 | `mindcore-1a-impl-clean` |
| 冻结 SHA | `5c9c5e0bb251777a81c28c8d7b44790c21effafe`（本报告所在提交可能更靠后一个，以 `git rev-parse HEAD` 为准） |
| `main` | `341ad4b`，**未改动、未合并** |
| 与 `main` 差异 | 123 个提交 |

---

## 2. 交付了什么

Mind Core 首版运行时，覆盖 L2 裁决的八项：

| # | 能力 | 实现位置 |
|---|---|---|
| ① | 初始化/迁移（版本、备份、失败阻断） | `core/mindcore/runtime.js`（`prepareDatabase`） |
| ② | 启动编排（身份 → 独占锁 → 恢复 → 就绪） | `runtime.js`（`startCore`）、`lock.js`、`identity.js` |
| ③ | 在线 Provider（OpenAI 兼容、超时、错误分型） | `provider.js` |
| ④ | 治理与原子写入（敏感度、云策略、业务行+审计+终态同事务） | `memory.js`、`dal.js`、`audit.js` |
| ⑤ | 确定性检索并进 prompt | `memory.js`（`searchMemories`/`buildContext`） |
| ⑥ | CLI（init/status/recall/chat/quit） | `scripts/mindcore-cli.mjs` |
| ⑦ | 跨进程持久化 | 子进程级测试 `s11` |
| ⑧ | 文档与注册测试 | `docs/mindcore-v1-*.md`、`test/mindcore/**` |

---

## 3. 冻结时的实测证据

命令与退出码（均在 `5c9c5e0` 上跑过）：

| 命令 | 输出 | 退出码 |
|---|---|---|
| `node test/mindcore/s3-dal.test.mjs` | 合计 9：PASS 9 / FAIL 0 | 0 |
| `node test/mindcore/s9-runtime.test.mjs` | 合计 9：PASS 9 / FAIL 0 | 0 |
| `node test/mindcore/s10-provider-memory.test.mjs` | 合计 11：PASS 11 / FAIL 0 | 0 |
| `node test/mindcore/s11-cli.test.mjs` | 合计 8：PASS 8 / FAIL 0 | 0 |
| `node test/mindcore/s12-v1-review-regressions.test.mjs` | 合计 64：PASS 64 / FAIL 0 | 0 |
| `node scripts/system-test.mjs` | 系统测试合计 8：通过 8 / 未通过 0（连跑 3 次一致） | 0 |
| `node test/run-all.mjs` | 5833 通过 / 6 失败 / 5 未统计 | **1** |
| `node test/independent/core-contract.test.mjs` | 384 通过 / 2 失败 | **1** |
| `node scripts/agent-guard.mjs` | PASS（无改动文件） | 0 |
| `node scripts/judge-mutation.mjs` | 全部变异被对应判据捕获（27 个变异 + 1 条基线，无截断） | 0 |

**`run-all` 与 `core-contract` 是红的**：6 条失败（`batch4-traits` 1、`batch6-tristate` 2、`core-contract` 2、`rule-layer-R1R3` 1）与 5 个未统计套件（`batch9-locks`、`cross-rule-K1K7/X1X8/X9X12`、`mutation-check` 超时）均为**本批改动之前就存在**，多轮独立核验在历史 SHA 上复跑确认一致。

---

## 4. 未完成内容（逐条，含原因）

### 4.1 未通过独立核验

| 事实 | 数值 |
|---|---|
| 独立核验轮次 | 19 |
| 其中"零新条目"的轮次 | **0** |
| 最后一轮结论 | **不通过**（2 条阻断级 fail-open） |

最后一轮的两条（`ALTER TABLE main.memories ADD COLUMN ...` 绕过、ALTER 白名单按前缀放行）已在第 20 轮修复并补判据 `M-15`，但**这批修复没有再经过独立核验**。这是交付时最重要的未验证项。

### 4.2 已知未修

| 项 | 原因 |
|---|---|
| `audit_logs` **旧库**的 `AUTOINCREMENT` 与 `detail` 512 CHECK 无判据 | 旧库通过 `ALTER` 增列，逐字比对会误拒既有库；只在**新建库**上有判据（M-11/M-13） |
| schema.sql 其余 **45 张表**的重复定义与结构偏离 | 守卫与逐字比对只覆盖四张必备表（`memories`/`operation_keys`/`state_kv`/`audit_logs`）；这是有意的范围收缩，已在文档声明 |
| `run-all` 6 条失败、5 个未统计套件 | 既有基线，位于 `core/` 旧代码与 A 级套件，与本批改动文件无交集；未修 |
| `mutation-check` 在 `run-all` 内 >180s 超时 | 未追因 |

### 4.3 未验证（外部阻断）

| 项 | 原因 |
|---|---|
| 真实厂商模型（超时/限流/响应形状） | 环境无 `MINDCORE_API_KEY`，`system-test` 只跑本地桩 |
| 非 Windows 平台（句柄释放、`boot_id`、WAL 行为） | 全部实测在 Windows + Node v22.23.4 + 内置 `node:sqlite` |
| 长事务 / 写事务中途强杀 / 并发迁移压测 | 未做 |
| `cross-rule-*` 三套件与 `batch9-locks` 的内部失败原因 | 无标准结果行，未追 |

---

## 5. 为什么没收敛（根因，按权重）

1. **契约写在实现之后**：`schema` 约束校验一项返工 6 轮（文本正则 → 引号标识符 → 子句抽取 → 规范 DDL 比对 → 引号表名 → 注释夹缝）。根本原因是没有先定义"什么算通过、威胁模型是什么"，直到第 14 轮才写进交付说明。
2. **我的报告与代码不符（11 次）**：白名单死代码、`schemaPath` 只改一半、s12 假注释、"删守卫不可区分"的错误论断、文档写"10 列"实为 30 列、数字多次与实际不符。**这不是能力问题，是我把"写报告"当成了"已完成"的证据。**
3. **同类缺陷只补被测到的那一种写法**：守卫看不见诱饵这一类连续三轮被提出（引号限定 → 注释夹缝 → 单引号库名 + ALTER），每次我补的都是具体写法，而不是把词法器整体对齐 SQLite。

---

## 6. 采用前请注意

1. `run-all` 与 `core-contract` 是**红的**（既有基线）；
2. 最后一轮的修复**未经复核**；
3. 四张必备表之外的结构偏离**不会被拦截**；
4. 真实厂商与非 Windows 平台**完全未验证**。

在上述前提下，是否采用由裁决方决定。**我不主张验收通过，也不请求合并 `main`。**

---

## 7. 相关文档

| 文件 | 作用 |
|---|---|
| `docs/mindcore-v1-交付说明与风险.md` | 实现范围、契约（威胁模型 + 验收口径）、回归状态、已知风险 |
| `docs/mindcore-v1-使用说明.md` | 命令与配置 |
| `docs/mindcore-v1-未收敛说明.md` | **失败记录**：19 轮零条目、三类根因、未修项 |
| `docs/mindcore-v1-候选冻结说明.md` | 冻结 SHA、已修/未修清单、未验证范围 |
| `docs/mindcore-v1-系统测试记录.md` | `system-test` 逐条原始记录（每次运行覆盖） |
| 本文件 | 交付报告：做完了什么、没做完什么、为什么 |
