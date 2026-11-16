# Mind Core 首版 · 独立核验申请报告

> 本文件是**核验申请**，不是验收结论。
> **申请方不主张验收通过，不请求合并 `main`。**

---

## 0. 申请事项

请对以下**固定候选**做一次**范围受控**的独立核验：确认第三轮审批提出的 4 项问题（2×P1、2×P2）是否真正闭环，并核对报告所述数字与实测是否一致。

**不申请**对本版本做设计合规验收，**不申请**合并 `main`。

---

## 1. 核验对象

| 项 | 值 |
|---|---|
| 仓库 | `E:\WorkSpace\PersonalMemory` |
| 分支 | `mindcore-1a-impl-clean` |
| 候选 SHA | 申请时写作 `f0613cf390378621c7931554c8808bbe5c64d57d`；**权威取值**：`git log -1 --format=%H`（此后若只有文档提交，源码不变，见下"文档-only 提交"） |
| `main` | `341ad4b`（未改动、未合并） |
| 工作树 | 干净（申请方侧 `git status --short` 为空） |

**候选 SHA 之后的本批提交（供判断证据归属）**：

```
f0613cf docs: 修正本报告里的 SHA 指向（仅文档）
e5e2a24 docs: 核验申请报告（仅文档）
8aa79d4 docs: 更新数字与未跟踪目录说明（仅文档）
e7f0f1b docs: 证据包重新采集（仅 docs/mindcore-v1-验收证据.md 与系统测试记录）
b322826 fix: CAS + hashVersion 3 + 检索偏离说明（代码）
e2fbb71 fix: P2-01 启动标识可验证性（代码）
ff3f9da fix: P1-01..P1-04（代码）
```

> 证据包 `docs/mindcore-v1-验收证据.md` 标注的 SHA 是 `b322826`，其后两次提交**只改文档**。若核验方要求"证据 SHA 必须等于候选 SHA"，请告知，我会在候选上再采一次并把候选推进一个 docs-only 提交。

---

## 2. 申请核验的 4 项（仅此 4 项 + 回归基线）

### 2.1 P1-CAS：锁接管必须是显式 CAS

| 项 | 内容 |
|---|---|
| 代码位置 | `core/mindcore/lock.js` → `casWriteHolder`、`acquire`、`takeoverIfExpired` |
| 修法 | 写入以"读到的旧原文"为条件：`UPDATE state_kv SET v=? WHERE k=? AND v=?`；首次获取用 `INSERT ... ON CONFLICT DO NOTHING`；`changes !== 1` → `{ acquired:false, reason:'cas_conflict' }`，不覆盖他人新写入 |
| 期望 | 用**当前**原文做 CAS → 成功；用**已被改过**的原文 → 失败且行内仍是赢家 |
| 现有判据 | `test/mindcore/s12-…` → `P1-CAS`（实测 `okCurrent=true okStale=false finalOwner="B"`） |
| 请核验方独立做的事 | 不看我的判据，自己在 `state_kv` 上构造"读后被改"的时序（可用两次 CAS 调用模拟），确认旧原文写入被拒、库内仍是新持有者 |

### 2.2 P2-01：启动标识的"可验证"边界

| 项 | 内容 |
|---|---|
| 代码位置 | `core/mindcore/runtime.js` → `bootIdentity()`；`core/mindcore/lock.js` → `takeoverIfExpired({ hostBootVerifiable })` |
| 修法 | Linux 读 `/proc/sys/kernel/random/boot_id` → `source='kernel-boot-id'`、`verifiable:true`；其他平台用 uptime **秒级**推算 → `verifiable:false`；读不到 → `unavailable`。仅当 `hostBootVerifiable === true` 时，`hostBootId` 不同才作为接管证据 |
| 期望 | 本机（Windows）`source='uptime-second'`、`verifiable=false`；不可验证的 boot 差异**不接管**（返回 `liveness_unknown` / 相应拒绝原因）；显式传 `hostBootVerifiable:true` 时才走 `boot_id_changed` |
| 现有判据 | `s12` → `P2-01`（实测 `verifiable=false`、`unverifiableTakeover=false`、`verifiableTakeover=true`） |
| 请核验方独立做的事 | 在 Linux 上验证 `source='kernel-boot-id'` 且重启后 id 变化；在 Windows 上验证"重启后无法证明时**拒绝接管**并给出可判别原因"，并确认这正是设计要求的行为（保守拒绝），而不是静默接管 |

### 2.3 P2-HV：审计哈希版本必须自报 v3

| 项 | 内容 |
|---|---|
| 代码位置 | `core/mindcore/audit.js` → `append()` 返回值 |
| 修法 | `hashVersion` 由 `2` 改为 `3`（v3 哈希已包含 `target_type/target_id/actor`） |
| 期望 | `append()` 返回 `hashVersion: 3`；改 `actor` 或 `target_id` 后 `verify()` 返回 `self_hash_mismatch` |
| 现有判据 | `s12` → `P2-HV`、`P1-02` |
| 请核验方独立做的事 | 自己造一行带元数据的审计，改三列中的任一列，确认 `verify()` 失败；并确认**历史行**（元数据全 NULL）仍可通过（v2/v1 回退只在全 NULL 时生效） |

### 2.4 P2-RET：检索偏离已声明

| 项 | 内容 |
|---|---|
| 现状 | `searchMemories` 按关键词命中数排序，**不是** FTS5/BM25 |
| 处理 | 作为首版简化写进 `docs/mindcore-v1-交付说明与风险.md` §3.5 与 `总报告` §3.7，不再表述为"完整实现" |
| 请核验方独立做的事 | 确认文档表述与代码一致（不是要求实现 BM25） |

---

## 3. 回归基线（请一并核对，不作通过条件）

在**干净工作树**上实测：

| 命令 | 期望输出 | 退出码 |
|---|---|---|
| `node test/mindcore/s12-v1-review-regressions.test.mjs` | 合计 71：PASS 71 / FAIL 0 | 0 |
| `node test/mindcore/s2/3/5/7/9/10/11` | 8/9/12/30/9/11/8，全 PASS | 0 |
| `node scripts/system-test.mjs` | 系统测试合计 8：通过 8 / 未通过 0 | 0 |
| `node test/run-all.mjs` | **仓库根 5840** 通过 / 6 失败 / 5 未统计；**同 SHA 克隆 5838**（`models/` 未跟踪，`batch5-assembly` 少 2 条） | **1** |
| `node test/independent/core-contract.test.mjs` | 384 通过 / 2 失败 | **1** |

**三条注意事项**：

1. **必须在干净工作树上采集**：若存在未跟踪目录（如 `.audit-*/`、`.learnings/`），`batch5-assembly` 的路径守卫会把其中文件判为越界，凭空多出失败条目（上一轮审批实测 5832/9 即此情形）；
2. **仓库根与克隆数字差 2**：`models/` 未被 git 跟踪，克隆里 `batch5-assembly` 会有 1 块 skip；
3. `run-all` 的 6 条失败与 5 个未统计套件为**既有基线**；按审批意见，报告已把统计拆成三类（标准计数 6 / 无结果行套件 ✗109 / 未统计 2 个套件）。

---

## 4. 明确不在本次申请范围内（不要据此判通过）

| 项 | 状态 |
|---|---|
| `audit_logs` 旧库的 `AUTOINCREMENT` 与 detail 512 CHECK | 无判据（旧库经 ALTER 增列，逐字比对会误拒） |
| schema.sql 其余 45 张表的重复定义与结构偏离 | 不覆盖（有意收缩，已声明） |
| 真实厂商模型 | 未验证（环境无密钥，`system-test` 仅桩） |
| 非 Windows 平台 | 仅 Linux 启动标识的代码路径，未实测 |
| 长事务 / 强杀 / 并发迁移压测 | 未做 |
| `mutation-check` 超时 | 未追因 |

---

## 5. 申请方已提交的证据（可自行复跑）

| 证据 | 位置 |
|---|---|
| 判据清单与实现 | `test/mindcore/s12-v1-review-regressions.test.mjs`（71 条，含 `P1-CAS`、`P2-01`、`P2-HV`） |
| 变异自检 | `scripts/judge-mutation.mjs`（每个变异必须让**具名判据**变红） |
| 证据包 | `docs/mindcore-v1-验收证据.md`（命令原文 + 原始输出 + 退出码，SHA `b322826`） |
| 系统测试记录 | `docs/mindcore-v1-系统测试记录.md`（每次运行覆盖） |
| 状态与未修项 | `docs/mindcore-v1-总报告.md`、`docs/mindcore-v1-未收敛说明.md` |

---

## 6. 请核验方填写的结论表

| # | 核验项 | 结论（通过 / 不通过 / 部分） | 依据（命令 + 输出 + 退出码） |
|---|---|---|---|
| 1 | P1-CAS 旧原文写入被拒、行内仍是赢家 | | |
| 2 | P2-01 不可验证启动标识不接管、可验证时才接管 | | |
| 3 | P2-HV `hashVersion=3` 且元数据被改即失败、历史行仍可验 | | |
| 4 | P2-RET 检索偏离已如实声明 | | |
| 5 | 回归基线数字与文档一致（干净工作树） | | |
| 6 | 是否发现**新的功能级**缺陷 | | |

---

---

## 7. 声明

- 本次申请**只求定向核验**，不申请验收、不申请合并；
- 若核验方发现新的功能级缺陷，我会修完再申请下一轮，**不会用修改判据或口径代替修复**；
- 本版本已知未修与未验证项见 §4，任何采用决定都应以该清单为前提。

**申请方：Mind Core 首版开发方**
**申请日期：2026-11-16**
**候选 SHA：`f0613cf390378621c7931554c8808bbe5c64d57d`（权威取值：`git log -1 --format=%H`；其后若仅文档提交，代码不变）**

## 8. 本轮核验结果（核验方填写后由申请方回填，2026-11-16）

**核验对象**：`858d67b3a3d7ed9b84cd56cfc1e9a7097dd2f704`（`b322826..858d67b` 仅 4 个文档文件变更，无源码/测试变更）

| 项目 | 结论 |
|---|---|
| P1-CAS | **通过**（`okCurrent=true okStale=false finalOwner="B"`，exit 0） |
| P2-01 启动标识 | **部分通过**（Windows 实测 `verifiable=false`、不可验证差异不接管；Linux `kernel-boot-id` 仅源码核对，未实测） |
| P2-HV 审计哈希 | **通过**（改 `actor`/`target_type`/`target_id` 均 `self_hash_mismatch`；v1/v2 全 NULL 历史行可验） |
| P2-RET 检索偏离 | **通过**（代码为关键词排序，文档已声明非 BM25） |

**核验方指出的遗留项与申请方处置**：

| # | 遗留项 | 处置 |
|---|---|---|
| 1 | P2：申请报告全量数字（5840）与核验实测（5838）不一致 | **口径差异**：5840 为仓库根、5838 为同 SHA 克隆（`models/` 未跟踪）。本报告已改为两列并列 |
| 2 | P2：`交付说明与风险` 仍写旧锁 key 与"无后台心跳" | **已修**：该文档 §3.5 三条（检索/心跳/锁 key）与 boot id 限制已同步到当前代码，并补 CAS 语义说明 |
| 3 | P3：`core-contract` 仍 384/2（`operation_keys.status` 枚举缺登记、`claims.js` 死 import） | **既有基线，本批未修**；不宣称契约基线全绿 |
| 4 | 未验证：Linux 重启后 `kernel-boot-id` 变化、真实并发迁移压测、长事务/强杀、`mutation-check` 超时原因 | **仍未验证**，保留在 §4 |

**核验方审批意见**：定向核验通过；申请报告修正后方可归档；可继续系统级功能测试，但**不得宣布全量测试通过、不得据此批准整体验收、不建议合并 `main`**。
