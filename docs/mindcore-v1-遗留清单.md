# Mind Core 首版 · 遗留项清单（含责任人与处置结论）

**基准**：`mindcore-1a-impl-clean`，由 `docs/mindcore-v1-验收证据.md` 记录的固定 SHA 对应。
**性质**：本清单用于裁决方跟踪；每条都给出**影响判定**与**处置结论**，不代替验收结论。

---

## 一、升级判定汇总

| 编号 | 是否影响幂等正确性 | 是否影响默认治理策略 | 是否影响首版验收条件 | 处置 |
|---|---|---|---|---|
| F-5 | 否 | 否 | 否 | 后续迭代修复 |
| F-6 | 否 | 否 | 否 | 后续迭代修复 |
| F-9 | 否 | **是（仅直连 SQL 插入路径）** | 否（应用路径全部显式写档位） | 保留 + 加判据锁定应用行为 |
| F-10 | 否 | 否 | 否 | **本批已修**（见 §二） |
| 测试范围 | 否 | 否 | 否 | 后续迭代纳入 |

---

## 二、F-10（能力声明过期）—— **已修复**

- **问题**：`core/mindcore/index.js` 仍声明 `migration`/`provider` 未实现、`storage`/`retrieval` 全 false，且 `scripts/mindcore-selftest.mjs` 的 T-03/T-04 把这份过期声明钉死。对外读者会得到与实现相反的结论。
- **处置**：capabilities 改为如实声明（`migration`、`storage.read/write`、`retrieval.keyword`、`provider.ids=['openai-compatible']`、`extract/summarize='available'`）；`NOT_IMPLEMENTED` 缩为 `['dlcm']`；`CORE_VERSION` 升至 `0.3.0`。
- **判据未削弱**：T-03 改为"已实现项必须 true/available、未实现项必须 false/unavailable"（逐键，含 `fts`/`vector`/`timeWindow`/`embed`/`evaluation`）；T-04 改为精确等于 `['dlcm']`；T-07 仍验证深冻结与写入拒绝。
- **证据**：`node scripts\mindcore-selftest.mjs` → `合计 29：PASS 29 / FAIL 0`，`[exit code: 0]`（见验收证据包）。
- **责任人**：实施方。**状态**：关闭。

---

## 三、F-9（默认档位不一致）—— 保留，加判据

- **现象**：`core/schema.sql` 中 `sensitivity` 的 DDL 默认是 `'personal'`（→ redact），而应用常量 `DEFAULT_SENSITIVITY='normal'`（→ allow）。
- **影响判定**：应用写入路径**始终显式写入档位**（`writeMemory` 经 `detectSensitivity`/调用方档位赋值），DDL 默认只在**第三方直连 SQL 且省略该列**时生效。因此不改变经由 Mind Core 的任何记忆的默认治理结果。
- **为何不直接改**：修改列默认值在 SQLite 需要重建表；对已存在库属于破坏性迁移，与"不得对真实业务库实施破坏性迁移"冲突。
- **处置结论**：保留现状；后续若要统一，以显式迁移（新建表→复制→改名）方式做，需单独授权。
- **责任人**：实施方；**跟踪**：下一迭代。

## 四、F-5（两条拒绝路径语义不一致）—— 保留

- **现象**：`chat` 级治理拒绝不写 `operation_keys`，`writeMemory` 级拒绝写 `rejected` + `governance_*`。
- **影响判定**：不影响幂等正确性（两种情况下业务行都不写），差异仅在"是否留下拒绝痕迹"，影响可追溯性与统计。
- **处置结论**：后续统一为"任何拒绝都留 `rejected` 终态"。**责任人**：实施方；**跟踪**：下一迭代。

## 五、F-6（`validateSchema` 覆盖窄且无判据）—— 保留

- **现象**：只校验 4 张表与必备列；删除 `memory_fts` 等非核心表仍能启动；该函数本身无独立判据。
- **影响判定**：不影响八项门槛；漏检的表属 2A+ 能力范围。
- **处置结论**：后续把校验清单扩展到首版实际使用到的表，并为其补一条"删除任一所列对象即阻断"的判据。**责任人**：实施方；**跟踪**：2A 起步时。

## 六、测试范围缺口 —— 保留

- **现象**：`test/independent/**`（25 个 A 级文件）不在 `run-all.mjs` 内；`test/README.md` 称 A 级为验收依据。
- **影响判定**：不影响首版八项门槛（本批已单独运行 `core-contract` 并记录基线 384/2）。
- **处置结论**：后续把 A 级纳入统一入口，并同步修正 `run-all` 汇总口径。**责任人**：实施方；**跟踪**：下一迭代首项。

---

## 七、未验证范围（沿用交付说明 §5）

| 项 | 状态 |
|---|---|
| **真实厂商模型调用** | **未执行**（无密钥、无外网）→ 外部阻断 |
| 写事务中途强杀（WAL/回滚日志行为） | 未测 |
| 长事务、写压力、跨机并发 | 未测 |
| Windows PID 复用 | 仅代码阅读 |
| 审计链历史/断链兼容 | 未构造 |
| `core/` 既有 57 个文件（2A+） | 未审 |
| 非 Windows 平台 boot id | 未测 |
