# 进度交接（每轮更新，供下一轮直接读）

> 目的：下一轮不必从长对话里重新推导状态。**先读这份，再动手。**

## 一、当前基线（**v91 / 2026-11-10 06:5x 最新，覆盖下文所有旧数字**）

```
A 级判据：18 份 ｜ 4575 条断言 ｜ 0 失败
B 级自测：      7 份 ｜  506 条断言 ｜ 0 失败（schema 已由作者修好：41/0）
批 1 断言总数 = 489（core-contract 379 + persona-contract 110）
批 6 断言总数 = 872（batch6-api 535 + batch6-safety 337）
变异：440 个 ｜ kill 425 ｜ 存活 15（14 基准 + 1 等价）｜ invalid 0 ｜ 真漏项 0 ｜ 判据侧记账已修（v89：崩溃红 0 行）｜ v91 复跑一致
```

判据哈希（sha256 前 16 位 + 断言条数；v82 FREEZE 用，与 v78 逐字相同）：

```
core-contract      909bb21dee3f1dff   379      batch6-api         6e505788c5f27a60   535
persona-contract   96f35db0de24fc9c   110      batch6-safety      1be8620884ecc1b2   337
batch2-strength    e910a160de0e5913   147      batch7-replay      adff16e094dc0a48   295
batch2-recall      6be47137a3f3b419   171      batch7-metrics     c81a538435ff222c   117
batch3-pipeline    26c68d4e22ac8459   279      batch8-compaction  a884926ba642b9f9   260
batch3-channels    08ad63152ab98410   119      batch8-metrics     3aae90a3f995b802   276
batch4-traits      14dea2329c819443   231      batch9-locks       958379f86352db3b   335
batch4-relations   cdad1aa0e048025d   278      batch9-cog-learn   569d5cef4577ea73   296
batch5-prefix      989d0cce64efaf02   133      schema（B）        6c5199a4645c6f67    41
batch5-assembly    c1efa4e1839036c9   199      mutation-check     c9d28aa91c6d5022（v89）
```

## 二、口径裁决（人类已定）

| 编号 | 裁决 | 执行 |
|---|---|---|
| **H-1** 闭环口径 | **用户能摸到才算**（API 层） | 实现了 `dailyCard`→`memory.consolidate('replay')`、四态→`memory.forget` |
| **H-3** `vacuous` 类别 | **记录，暂不判断** | `recheckRedacted` 记 `vacuous`（`deny` 分支在全遮盖下不可达） |

## 三、`M` 组 11 条状态（全部有结论）

| 条目 | 状态 | 说明 |
|---|---|---|
| `M-01` §2.2 所有权 | ✅ 闭环 | 47 表覆盖 / 越界检测 / append-only（判据 + 靶） |
| `M-02` §5.7 归档分层 | ✅ 4/5 已红 | `archive.js` 8 接口；`V70-02`（迁出模式）刚补夹具待验 |
| `M-03` §9.1 暴露方法 | 部分 | `G-09` 10 条真断言；24 工具→13 方法映射 `[未决]` |
| `M-04` §7.5 重建 10 步 | 部分 | 名字/顺序有，**执行体无** |
| `M-05` §12.3-5 | 登记 `undecidable` | 声明纪律 / 报告流程 / 判据层做法 |
| `M-06` §10.4 引用计数 | ✅ 闭环 | `refcountOf` + 孤儿不删 |
| `M-07` §10.1⑥ 脱敏重检 | 实现，`vacuous` | `deny` 分支不可达 |
| `M-08` §6.6 五道闸 | 部分 | **`wantsGates = meta.gates !== undefined` → 默认路径不跑闸** |
| `M-09` §5.3 行为后果 | ✅ 闭环 | 3 数值 + 1 公式级 |
| `M-10` §6.3 语义边界 | ✅ 闭环 | 结构 3 + 治理②③ 4 条 |
| `M-11` §4.5 必经作业 | ✅ 闭环 | 触发器 + 守卫 + DDL 双向 |

## 四、下一步（按提速后的做法）

1. **并行派活**：一次派 2–4 位作者（按文件不冲突划分），不再排队
2. **批量打靶**：每轮 10–15 条，不再每轮 5 条
3. 收口 `M-08`（闸默认路径）与 `M-04`（重建执行体）→ 这两条是最后的"部分"
4. **第六轮独立审核重数** —— 覆盖数字只由审核给

## 五、方法论（62 条，见 `gate-summary.md`）

本会话新增：`#44` 崩溃红/断言红分开、`#45` 接线三问、`#47` 期望值要算全约束、`#48` FREEZE 是窗口、
`#51` "已改"= 旧串命中数 0、`#52` 空集让断言通过、`#53` 假红比漏测贵、`#56` 数字不变的两义、
`#57` 收敛提高断言密度、`#58` 扫描器三自证、`#59` 看断言总数判"靶是否真跑到"、`#60` 文本对照用整段相等、
`#61` 清洗会不会洗掉被测对象、`#62` 某个对象只有一半（定义/登记/常量/枚举 四个方向）

## 六、已知未决（需人类裁决）

`pending.js` 现有 18 条 `[未决]`，其中影响覆盖的：
`P6-TOOL-METHOD-MAP`（24 工具映射）、`P2-MEMORY-EVENTS`（`memory_events` 方向）、
`P7-TWO-THRESHOLDS`（两指标门槛）、`P7-HOST-COMPACTION`（宿主压缩边界）、`P6-SCORE-WEIGHTS`（评分权重，已取等权）

## 七、P0 三项 + 裁决执行（2026-11-09 22:0x）

### 裁决已全部执行（详见 `docs/裁决执行记录.md`）
- A 组 15 条、B 组 4 条（不动文档）、C 组 2 条（C-1 交集 / C-2 意图信号）
- P0 三项另存 `docs/v3.2.7-修订建议.md`（**权威设计文档未改**）
- **A-10 的实现形态**：`security.BACKUP_RETENTION{defaultDays:30,policyVersion:1}` + env 覆盖，
  **不放进 `PARAM_DEFAULTS`**（§11 恰 16 键，有 4 处断言双向锁死；加键会红）

### P0 实现与判据
| 项 | impl | 判据 | 变异 |
|---|---|---|---|
| P0-1 衰减基准 | ✅ `decay.decayAnchorMs` 等 | 8 条（core-contract） | `V75-01` **断2** |
| P0-2 重放/模拟 | ✅ `eval.*` | 7 条 | `V75-02`/`V75-03` **绿**（排序无行为断言，作者补中） |
| P0-3 G2 聚合 | ✅ `security.*` | 48 条（batch6-safety） | `V75-04` **断9**、`V75-05` **断3** |

### 方法论 64b（本轮新增）
> `grep` 断言关键词的**计数**要分三档：`0` = 断言不存在；`1~2` = 疑似只引用未断言；`≥5` 且分散在 `eq/ok` 里 = 大概率真有断言。

来源：`sortLifecycleEvents 1` 的那个 1 —— 靶打了两条都绿。

## 八、v77 门禁（最新，覆盖前文数字）

```
判据 20 份 ｜ 4495 条 ｜ 0 失败 ｜ 批 1 = 487 ｜ 批 6 = 872
变异 440 个 ｜ kill 425 ｜ 存活 15（14 基准 + E8-01b 等价）｜ invalid 0 ｜ 真漏项 0
批 1 98.1% ｜ 2 96.6% ｜ 3 95.7% ｜ 4 95.6% ｜ 5 88.0% ｜ 6 97.7% ｜ 7 87.5% ｜ 8 100% ｜ 9 100%
→ 批 1–9 全部满足冻结口径
```

A 组四条裁决的靶全部打红：`V76-01` 断1（A-5 截断）、`V76-02` 断2、`V76-03` **断6**（A-10 空串）、`V76-04` 断3（A-7 内部≠对外）、`V76-05` 断1（A-4 §5.8.5）。

### 方法论 67–68（本轮新增）
- **#67** `Number(env)` 必须先判空串：`Number('')===0` 是"空集通过"最隐蔽的一种（不抛错、非 NaN、类型合法）。
- **#68** "修一行代码"必须配"一组边界断言"；且边界里常混**相反语义**（`'0'` 合法不得回落，其余五种要回落）。

### 待办
- 第六轮独立审核（`final-audit-v6.md`）在跑
- 审核结果出来后：补剩余判据 → 最终报告

## 九、v78–v82 门禁（**最新，覆盖第八节**）

审核 v6「系统真的跑它了吗」那一栏暴露了一批**假绿**：零件有单测、管线上零调用者。本轮只做**接线**，不加判据、不改判据。

### 9.1 改了三处实现

| # | 改什么 | 为什么 | 落点 |
|---|---|---|---|
| 1 | 新增 `compaction.runCompaction` | §7.6 压缩四步（①抽干 ②瘦身 ③摘要 ④重注入）的五个零件**全都没被任何管线调用**——能单测、没串起来，等于四步没实现 | 由 **`api.dlcm.assemble` 每次组装真实调用**，随出参 `compactionRun` 返回 |
| 1b | `api.dlcm.rebuild` 改为真跑 **`dlcm.runRebuild`** | §7.5 的 10 步**执行体**原先零调用者（`dlcm.rebuild` 只把 `REBUILD_STEPS` 常量数组当结果返回 = 有清单没执行） | 出参新增 `rebuild`（10 步逐项 ok/detail + 第 9 步真的写入 `context_snapshots`），已登记 `extraOutput` |
| 1c | `recall.admitCandidates` + `api.memory.recall` 启用准入 | §12.7 的 10 条准入测试**全在测没人调的函数**：`api.memory.recall → rank()` 从不准入 | `rank(..., { admit: true })` 生产启用；实测 §12.7 六种形态（L 单路 0.08 过 / V 单路 0.03 否 / 六路 0.04 否 / 单路 0.20 过）全部符合 |
| 1d | `security.consumeApproval`（**单次使用**）+ `api.memory.forget` 真校验 | §10.1.1「不得被后续请求复用」是硬边界，但原先**没有任何写入点**（`used_at` 只读不写）→ 同一票可无限复用（审核 v7-B 实证）。顺带修掉 `approved:true` 即放行、软删**空操作** | 条件更新 `WHERE status='approved'` 做原子消费（不新增列，复用既有 `status='used'` + `decided_at`）；软删真的写 `status='archived'` |
| 2 | `registry.RESERVED_EXPORTS`（36 条） | 判据侧新增 `ORPHAN-EXPORTS` 零调用者哨兵；宿主侧 API / 库函数 / 报告常量必须显式登记并写理由 | 登记 = **承认当前没人调**，不是"已实现" |
| 3 | `api.dlcm.assemble` 出参 `compactionRun` 写进 `extraOutput` | 出参多余键必须显式声明（batch6-api 的 I-* 规则） | — |

**没有登记的 5 个**（`layerAction` / `externalizeEvidence` / `buildSummary` / `buildReinjection` / `inConsolidationWindow`）：它们原先确实零调用者，但**该接线而不是豁免**，现已串进 `runCompaction`。

### 9.2 `ORPHAN-EXPORTS` 的固有弱点（已回给判据作者，我未改判据）

白名单键名形如 `'registry.js:mayWrite'`，判据扫"其它 core 文件里该标识符出现次数"时**键名本身就算一次命中** → 对已登记项，豁免名单把豁免对象"照"没了。后果有限：**未登记的新导出仍会被抓**；只是"已登记项后来真接上线了"不会自动提示。

### 9.3 本轮数字

```
A 级 18 份 4498/0（core-contract 379、persona-contract 110、其余 16 份全 0 失败）
B 级  7 份  506/0（schema 41/0：作者把 declaredExtra 从硬编码 2 张表改成读 registry.EXTRA_TABLES）
变异 440 个：kill 425 / 存活 15 / invalid 0；批 1 98.1%｜2 96.6%｜3 95.7%｜4 95.6%｜5 88.0%｜6 97.7%｜7 87.5%｜8 100%｜9 100%
沙箱自证：全部变异已复原、重建 0 次、工作区真文件未改动（文档 16603526116c）
日志：docs/mutation-run-v89.log（2212 行；v89 = 判据作者修好结果行解析后的复跑，killed/survived/invalid 与 v88 一致）

## 十、第七轮独立审核（两组合并，详见 `final-audit-v7.md`）

```
A 组 §1–§9   213 条：done 150 / wrong 24 / none 39 ｜ runs 104 / judge-only 64 / none 45
B 组 §10–§17 218 条：done 141 / code-only 21 / partial 20 / wrong 4 / none 29 ｜ runs 44 / judge-only 87
共同结论：impl done 里大量 judge-only（A 47、B 87）——函数写对了，但从 api.js 的 13 个方法出发走不到。
```

本轮按审核已修 19 处：事实取代（传 value）/ quote 入库 / memory.correct 落库 / memory.restore 真改状态 /
memory.query 过滤生效 / 重建 10 步执行体接线 / 压缩四步管线 / §12.7 十条准入接线 / 审批单次使用 /
软删落状态 / PARAM_RANGES 键名（权重范围校验不再空转）/ busy_timeout /
**§5.6.2 融合 ①②③ 进产品路径**（api.recall 现场算 rel_raw/rel_norm/W_max）/
**§6.4 情绪四闸接线**（appraise 过迟滞/破门/安全闸，反向弱事件不再覆盖主导情绪）/
**§4.4 `last_user_accessed_at` 打点接入查询路径**（admin_view 与自动召回都不写，只有用户显式查询写）/ **§5.6.3 三档精度与模糊块接召回出参**（`hits[].tier`/`hits[].text`，模糊每轮 ≤1 条）/ **§9.2 outbox 真发出**（`memory.encode` 用 inTx 包「写记忆 + 写 outbox」同事务，失败整体回滚）/ **§2.3 第1步 · §7.4 第4/7 步「判意图 + 按意图取详情档」**（新增 `classifyIntent` 七类规则；组装出参补 `intent`/`intentChannels`/`tiers`/`steps` 11 步逐项证据）/ **§9.2 事件种类补到 3 类**（`memory.encoded` / `memory.archived` / `persona.committed`，均为真实写入后发出）。

仍未修（下一轮或人裁决，见 `final-audit-v7.md` 第三节）：
1. 衰减与生命周期无运行时入口（缺维护作业入口 → 裁决 H-10）
2. 情绪四闸未接线（`dominantNext` 零调用；需先补"破门优先于迟滞"的行为断言）
3. 融合 ①②③ 不在产品路径（`fuse`/`W_max` 零调用，宿主须先算 relNorm）
4. ~~组装 11 步只做 5 步~~ → **已补**（判意图 + 按意图取详情档 + 11 步逐项证据 `steps`）；**CUT ladder（`applyCuts`）仍未接**
5. 四级映射表 / 24 工具→13 方法映射 / 64 口径无落点（文档 `[未决]`）
6. 归档物理分层零调用（同 H-10）
7. ~~三档精度与模糊块未接召回出参~~ → **已接**（`hits[].tier` / `hits[].text`，模糊每轮 ≤1 条）
8. ~~outbox 永不发出~~ → **已接**（`memory.encode` 内 inTx：写记忆 + 写 outbox 同事务，失败整体回滚；另补 `memory.archived` / `persona.committed` 两类事件）
## 十一、2026-11-10 人类裁决执行（详见 裁决执行记录-2026-11-10.md）

已执行：J-1/J-4（物理删除必须真票，approved:true 作废）、A-5（锚超 120 截断+truncated）、D-3 #3（SEGMENT_LAYERS 按 3.4 重排 + CTX_LAYERS 层表 + 快照明细层账本）、D-3 #19（aggregateEgress 的 requiredIds 降级信号）、J-3（哨兵剥注释后暴露 6 个孤儿，已逐条登记/接线，RESERVED_EXPORTS 现 42 条）。

未执行（按用户 §十 优先级）：H-10 的 memory.maintain(nowMs)（第二优先级）、E-1 的 CUT-P 接入（第三优先级）、A-10 的墓碑重放/保留期阻断、A-7 的公开边界三档、H-6/H-9 的记账拆分。
