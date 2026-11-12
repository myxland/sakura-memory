# 批次 A 授权包：时间窗口一致性收尾（含提速方案）

级别：**L2**（须批准后实施）。性质：**一次授权、一次实施、一次集中回归**。
涵盖四项，全部限于时间窗口子系统，不触及三态判定语义。

---

## 0. 先确认您指出的两个问题（均已核实为真）

### 问题 1：W5 provenance 来源与 W7 不同 ✅ 属实

```js
// weekWindow（源码现状）
const startMs = localToUtc(my, mm, md, 0, 0, timezone)        // ← 普通求解
const endMs   = localToUtc(next…, timezone)                    // ← 普通求解
const sStrict = localToUtcStrict(…)                            // ← 只为判断 foldW
const eStrict = localToUtcStrict(…)
const foldW = sStrict.status === 'ambiguous' || eStrict.status === 'ambiguous'
```

- W7：候选**直接**由 `localToUtcStrict` 产出；
- W5：候选由 `localToUtc` 产出，`localToUtcStrict` **只用来打标记**。

**风险**：周边界落在 fold/歧义时间时，`startMs` 由普通求解给出，而 `foldW=true` ——
标记说"这是 fold"，值却不是从 fold 的两个解里选的。**契约（provenance 必须来自实际求解）未被满足。**

### 问题 2：`boundary` 用 ISO 字符串 ✅ 属实

三处全部：

```js
boundary: { left: new Date(x).toISOString(), right: … }
```

而 D-SPEC-01 §2.5 明确要求 `boundary.left/right` **与 `startMs/endMs` 同为整数毫秒**。

**性质**：D-SPEC-01 落地后产生的**实现偏差**，不是 G-C1/G-C2 的功能失败。

---

## 1. 批次 A 范围（四项，一次提交）

| # | 项 | 变更 |
|---|---|---|
| **A1** | **I-D5-1** 钟点单元显式排序键 | `extractHours` 改为按 `{length, position, declarationOrder}` 显式排序；**候选集合必须前后一致** |
| **A2** | **D4** `boundary` 改整数毫秒 | 三处 `boundary` 改 `{ left: ms, right: ms }`；空候选 → `null` |
| **A3** | **W5 provenance 来自真实求解** | 周窗候选**改由 `localToUtcStrict` 的结果构造**；歧义时取首个解并在 `notes` 记录；`foldW` 与所用解一致 |
| **A4** | G-C1/G-C2 最终核对证据 | 不改代码；在本批次回归中附**原始输出与退出码** |

### 1.1 A3 的具体做法（需您确认取舍）

```
if sStrict.status === 'ok'        → startMs = sStrict.msList[0]
if sStrict.status === 'ambiguous' → startMs = sStrict.msList[0]（较早者），foldW = true，notes 记录"取较早解"
if sStrict.status === 'nonexistent' → 该周窗不可构造（interval_constructible=false，status=local_time_nonexistent）
```

**取舍点**：歧义时取**较早解**（而不是两个都出）。理由：周窗是"整周"语义，出两个候选会让每个周边界抖动 1 小时且下游无法分辨；取较早解 + `foldW` 标记是**保守且可审计**的。

**如果您要求"两个解都出"**，那会改变候选数（周窗从 1 变 2）→ 属候选集合变更，需您明示。

---

## 2. 文件范围

| 文件 | 变更 |
|---|---|
| `core/timewindow.js` | A1 / A2 / A3 |
| `scripts/timewindow-selftest.mjs` | A1 排序键断言、A2 ms 断言、A3 周窗 provenance 断言 |
| `scripts/timewindow-week-selftest.mjs` | A2/A3 断言更新 |
| `scripts/compare-selftest.mjs` | A2 后 boundary 相关断言（若有）同步 |

**禁止**：`compare.js`、`claims.js`、`contract.js`、`api.js`、`schema.sql`、`test/**`、G5 工具。

---

## 3. 验收：**必须附原始输出与退出码**（按您的审核机制）

```powershell
node scripts/timewindow-selftest.mjs
node scripts/timewindow-week-selftest.mjs
node scripts/compare-selftest.mjs
node scripts/integrate-timewindow-selftest.mjs
node scripts/contract-selftest.mjs
node scripts/i2b-selftest.mjs
node scripts/i4-compat-selftest.mjs
node scripts/d1-selftest.mjs
node scripts/d2-selftest.mjs
node test/independent/rule-layer-R1R3.test.mjs
node test/independent/reverse-evidence.test.mjs
node test/independent/cross-rule-K1K7.test.mjs
```

**每一项都要给：命令 / 原始输出全文 / 退出码 / 与基线对照**（不再是汇总表）。

### 3.1 行为不变证明（A1 专项）

I-D5-1 是"把隐式确定性显式化"，**不得改变解析结果**。要求：

1. **修复前**先导出当前实现对所有 test 文本的 `candidates` 快照（`scripts/_snapshot-w7.json`，实施时生成、不提交）；
2. **修复后**对同一组文本重新导出并**逐字节比对**；
3. 报告必须附"快照比对结果：N 个表达式、0 处差异（或列出差异项）"。

### 3.2 A2 的兼容影响

`boundary` 从 ISO 字符串改成毫秒是**输出形状变更**。必须核：

- 是否有消费者读 `boundary`？`[源码]` `compare.js` **不读 `boundary`**（它读 `candidates`）；
- `claims.js` **不读 `boundary`**；
- 故影响面 = 自测 + 未来消费者，**不破坏运行时**。

报告须列出 `grep boundary` 的全部命中位置作为证据。

---

## 4. 回滚

四项在同一提交，`git revert` 即全部回滚；因 `compare.js` / `claims.js` 未改，**运行时语义零风险**。

---

## 5. ★ 提速方案（按您要求随包提交）

### 5.1 批次划分（内容变更，不是只改名字）

| 批次 | 交付物 | 产品成果 |
|---|---|---|
| **A**（本包） | 时间窗口一致性收尾 + **子系统冻结** | 时间能力定稿，不再回头 |
| **B** | 切片 D 设计 + D 实现（矛盾检测） | **第一次具备"两条记忆互相冲突"的判断力** |
| **C** | 切片 E + claims 集成 | `counted` 六条件落地，跨规则用例开始转绿 |
| **D** | **Mind Core 最小可运行版** | 能被调用、能写库、能检索（首次"跑起来"） |
| **E** | DLCM / 人格 / 长期记忆接入 | 身份与连续性 |
| **F** | 自主能力与产品验证 | 可演示 |

### 5.2 四条压缩措施

| 现在 | 调整后 |
|---|---|
| 一个小问题一份授权 | **同模块同目标合并成批**（本包即首次实践） |
| 每次重述历史背景 | 授权包**只引用已关闭契约编号** |
| 每个功能各自备回归 | **一次实施、一次集中回归** |
| 底层规则全绿才启动产品 | **Mind Core 与规则收尾并行** |

### 5.3 三条不压缩

1. 新增/改变语义必须设计确认；
2. 完整回归必须留**原始输出与退出码**；
3. 越界必须暂停，不得借提速扩权。

### 5.4 冻结线

**批次 A 完成后，时间窗口子系统冻结**：

- 冻结内容：`timewindow.js` 的族集合、三层字段语义、`compare.js` 输出契约；
- 解冻条件：出现新反例、或扩展表达式族（如 G-C3）。

### 5.5 并行启动 Mind Core

**不等 A/B/C 全完成**：批次 A 验收后即可启动"Mind Core 最小可运行版"的**只读设计**（不实施），
与本批次并行，避免规则链再次成为唯一主线。

---

## 6. 请批准

| # | 需要您定 |
|---|---|
| 1 | A3 歧义周界取**较早解**（候选数不变）还是**两个解都出**（候选数变 2）？ |
| 2 | 批次 A 是否含 A2（`boundary` 改毫秒）——它是**输出形状变更**，虽无运行时消费者 |
| 3 | 提速方案（§5）是否照此执行 |
