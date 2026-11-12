# 授权包：G-C1 / G-C2（候选 provenance + referenceNowMs）

级别：**L2**（须批准后实施）。不含 D / E。
前置：C-IMPLEMENT-01、C-INTEGRATE-01-R1 均已关闭。

---

## 1. 当前缺口（源码事实）

| 缺口 | `[源码]` 现状 | 后果 |
|---|---|---|
| **G-C1** | `timewindow.js` 的 `candidates` 只有 `{startMs, endMs}`；无 `provenance`、无候选级 `dstFold` | `compareWindows` 的 `dstFold` 恒为 `'unavailable'`；fold 的两种解释**无法被识别**，只能作为两个普通候选参与比较 |
| **G-C2** | `parseWindow` 接收 `now` 但**不回显** | `compareWindows` 的 `referenceTimeDifferent` 恒为 `'unavailable'`；无法判断两侧是否基于不同参考时刻 |

**注**：两者都不影响现有判定正确性，只影响**可解释性/可审计性**。

---

## 2. 拟修改内容

### 2.1 G-C1：候选级 provenance + dstFold

```js
// candidates 元素新增（**可选字段**，不出现时保持旧形状）
{
  startMs, endMs,
  provenance: {
    localStart: 'YYYY-MM-DDTHH:mm',      // 该端点在当地时区的墙钟
    localEnd:   'YYYY-MM-DDTHH:mm',
    startOffsetMinutes: number,           // 该端点 UTC 偏移（分钟）
    endOffsetMinutes: number,
    dstFold: true | false,                // 该候选是否来自 DST fold 的重复时刻
  }
}
```

**产生规则**：
- 每个候选的两端各由 `localToUtcStrict` 求解，其返回值已能区分 `ok` / `ambiguous` / `nonexistent`；
- 若某端为 `ambiguous`（同一墙钟两个偏移）→ 该候选 `dstFold: true`；
- 否则 `false`；
- 端点本地时间与偏移由同一次求解结果回填（**不重新计算、不推断**）。

**约束**：
- `provenance` **内嵌候选**（不采用顶层并行数组，Q9 已裁决）；
- 若某端点信息不可得（理论上不应发生）→ `provenance: null`，**不得伪造**。

### 2.2 G-C2：`referenceNowMs` 回显

```js
// parseWindow 返回体新增
referenceNowMs: number   // = 传入的 now.getTime()；调用方未传 now 时用默认值并将其回显
```

**约束**：只回显**实际用于解析的那个 `now`**，不新增时间源、不读墙钟。

### 2.3 `dstFold` 在比较器侧的行为变化

`compareWindows` **无需改动**（已实现 `provenance?.dstFold` 读取）：

| 情形 | 改前 | 改后 |
|---|---|---|
| 两侧均无 provenance | `'unavailable'` | `'unavailable'`（不变） |
| 任一侧有候选 `dstFold:true` | `'unavailable'` | **`true`** |
| 全部候选明确 `dstFold:false` | `'unavailable'` | **`false`** |

`referenceTimeDifferent` 同理：两侧都有 `referenceNowMs` → `true/false`；否则 `'unavailable'`。

---

## 3. 文件范围

| 文件 | 变更 |
|---|---|
| `core/timewindow.js` | **修改**：候选增加 `provenance`；返回体增加 `referenceNowMs` |
| `scripts/timewindow-selftest.mjs` | **修改**：新增 provenance / referenceNowMs / dstFold 断言 |
| `scripts/timewindow-week-selftest.mjs` | 一般不需改（周窗无 fold）；若断言了候选形状则同步 |
| `scripts/compare-selftest.mjs` | **修改**：I6 由"必须 unavailable"改为"有 provenance 时为 true/false，无 provenance 时为 unavailable" |

**禁止修改**：`core/compare.js`、`core/claims.js`、`core/contract.js`、`core/api.js`、`schema.sql`、`test/**`、G5 工具。

> **注意**：`compare-selftest` 的 I6 断言**必须随能力变化更新**，这不是"为通过而放宽"，
> 而是"断言从记录限制改为记录能力"。会在报告中明确列出该改动。

---

## 4. 验收标准

### 4.1 命令与基线

```powershell
node scripts/timewindow-selftest.mjs          # 原 18 例全绿 + 新增 provenance 用例
node scripts/timewindow-week-selftest.mjs     # 14/14（不变）
node scripts/compare-selftest.mjs             # 30/30（I6 断言更新后）
node scripts/integrate-timewindow-selftest.mjs # 12/12（不变）
node scripts/contract-selftest.mjs            # 16/16
node scripts/i2b-selftest.mjs                 # 13/13
node scripts/i4-compat-selftest.mjs           # 13/13
node test/independent/rule-layer-R1R3.test.mjs # 43/44（不变）
node test/independent/reverse-evidence.test.mjs # 74/74（不变）
node test/independent/cross-rule-K1K7.test.mjs  # 0/8（不变）
```

### 4.2 新增必测用例

| # | 场景 | 期望 |
|---|---|---|
| P1 | 普通 W7 候选（无 fold） | `provenance.dstFold === false`，两端有 local + offset |
| P2 | **DST fold 双候选**（美东 2026-11-01 01:00） | 两个候选都 `dstFold: true`，且 `startMs` 不同、`localStart` 相同 |
| P3 | 普通 W8 相对日 | `provenance` 存在，`dstFold:false`，长度为该地当日实际小时数（DST 日为 23/25） |
| P4 | W5 周窗 | `provenance` 存在且端点与 `boundary` 一致 |
| P5 | `referenceNowMs` | 等于传入的 `now.getTime()`；不同 `now` → 不同值 |
| P6 | 比较器联动 | 两侧有 provenance 时 `dstFold` 为 `true/false`；`referenceTimeDifferent` 两侧 now 不同 → `true` |

### 4.3 不得改变

- W5/W7/W8 的**候选集合与数量**（provenance 是附加信息，不得改变 `candidates.length` 或区间值）；
- `interval_constructible` / `normalized` / `precision` 的任何取值；
- 三态判定链路（`claims.js` 不改，`integrate` 必须仍 12/12）。

---

## 5. 回滚

单提交 `git revert`；provenance 为**附加可选字段**，删除后所有消费者（`compare.js` 读 `provenance?.dstFold`）自动回落到 `'unavailable'`，无需联动回滚。

---

## 6. 风险

| 风险 | 对策 |
|---|---|
| `provenance` 增大候选对象体积（每候选 +4 字段） | 候选上限 32/1024 已存在，规模可控 |
| 若某端求解失败导致 provenance 缺失 | 置 `null` 并在 `notes` 记录，不伪造 |
| `compare-selftest` I6 断言变更被误解为"放宽" | 报告中逐条列出改前/改后断言文本 |

---

## 7. 明确不含

- 切片 D（矛盾判定）、切片 E（`counted` 六条件）；
- 把 `dstFold` 用于**过滤候选**（仍全部参与比较）；
- 修改 `claims.js` / 三态语义；
- 任何判据 / fixture 修改。

---

## 8. 请批准

批准后按 L1 一次实施并交付《开发完成报告》（命令 + 输出 + 退出码 + 逐项基线比对 + `git show --stat`）。
