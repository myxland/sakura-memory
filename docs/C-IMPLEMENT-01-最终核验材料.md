# C-IMPLEMENT-01 最终核验材料（应答六项核查）

状态：**只读材料 + 一次边界修正的说明**。
边界修正提交：`bf2b99a`（原实现提交 `e77dd5d`）。

---

## 0. 先认一处：导出越界属实

| 项 | 授权包 §3 | 我的实现 | 判定 |
|---|---|---|---|
| 公共导出 | **仅 `compareWindows`** | **5 个常量 + `compareWindows`** | **越界** |
| 完成报告表述 | — | 写成"4 个常量" | **表述也错**（实为 5 个） |

**修正**（`bf2b99a`）：五个常量改为**模块内部常量**，不再导出。

```
=== 当前导出清单 ===
L116: export function compareWindows(left, right) {
```

**全文件只有一处 `export`。**

附带修一处"用实现验证实现"的问题：自测原先 `import NOT_COMPARABLE_REASONS`，
现在改为在测试里**按 v4.1 设计文档写死原因码顺序**，使测试不再依赖实现常量。

---

## 1. 核查项 ①：`core/compare.js` 导出部分

见上。**唯一公共导出：`compareWindows`。**

---

## 2. 核查项 ②：`flags.coarsePrecision`

### 2.1 是否使用设计精度序（非字符串比较）

```js
// L23
const PRECISION_COARSENESS = Object.freeze({ minute: 1, hour: 2, date: 3, month: 4 })

// L163-167
const coarseAggregate = (() => {
  const a = L.precision?.aggregate
  const b = R.precision?.aggregate
  if (!a || !b) return null
  return (PRECISION_COARSENESS[a] ?? 0) >= (PRECISION_COARSENESS[b] ?? 0) ? a : b
})()
```

**用数值序 `PRECISION_COARSENESS`，不是字符串比较**（若用字符串比较，`'hour' > 'date'` 会得出错误结果）。

### 2.2 是否纯标记（不参与计算）

| 用途 | 是否使用 `coarsePrecision` |
|---|---|
| `relationOf` | ❌ 不使用 |
| `overlapMs` | ❌ 不使用 |
| D1–D5 聚合 | ❌ 不使用 |
| `setRelation` 判定 | ❌ 不使用 |
| `notComparableReasons` | ❌ 不使用（精度**可用性**看 `precision.aggregate` 是否在支持集合，与本字段无关） |

它只在最后组装 `flags` 时被赋一次值（L197），**纯输出标记**。

### 2.3 建议的记录方式

建议在 v4.1 增补一行正式定义（可下次文档收口时并入，**不新开设计轮次**）：

> `flags.coarsePrecision` = 两侧 `precision.aggregate` 中**较粗**者（按 `minute<hour<date<month` 序）；
> 任一侧缺失则为 `null`；**仅为结果标记，不参与任何关系判定**。

---

## 3. 核查项 ③④：Git 记录

### `git show --stat --format= HEAD`（`bf2b99a`）

```
 core/compare.js              | 16 ++++++++--------
 scripts/compare-selftest.mjs | 12 ++++++++++--
 2 files changed, 18 insertions(+), 10 deletions(-)
```

### 原实现提交 `e77dd5d` 的 stat

```
 core/compare.js              | 249 +++++++++++++++++++++++++++++++++++++++++++
 scripts/compare-selftest.mjs | 213 ++++++++++++++++++++++++++++++++++++
 2 files changed, 462 insertions(+)
```

**两个提交均为「2 个新增/仅改这两个文件」，零修改既有文件。**

### `git show --format=fuller e77dd5d`（提交信息）

```
commit e77dd5d
Author:     ... 
CommitDate: ...

    feat(C-IMPLEMENT-01): compareWindows implemented per design v4.1 (2 new files, 0 modified)

    core/compare.js (new): six-value relation on half-open intervals; D1-D5 per-pair predicates with unified aggregation
    (always_true/always_false/candidate_dependent/unavailable); intersectionStatus derived by direct map from
    dimensions.hasIntersection (I10); setRelation as non-authoritative total partition
    (insufficient/uniform/conflicting/consistent) + directionVarying; full cartesian product with leftIndex/rightIndex (I1/I9);
    ten notComparableReasons with v4.1 priority order, collected in full and sorted, zero pairs when not comparable (I11);
    timezone whitelist (status==='ok' only, unknown statuses -> timezone_invalid); calendarRule usable when
    status in {ok,missing} and value==='gregorian'; timestamps require Number.isSafeInteger (I4/timestamp contract);
    bounds 32/1024 enforced at input validation.

    Declared capability limits honoured: dstFold === 'unavailable' (G-C1 not implemented) and
    referenceTimeDifferent === 'unavailable' (G-C2 not implemented); never inferred from absolute times.

    scripts/compare-selftest.mjs (new): 30 cases covering T1-T10, R1-R9 reason codes, I1-I11 and type constancy.
    ...
    Two of my own test constructions were wrong at first run (T4 produced a disjoint pair; I2 used containment not overlap);
    both fixed in the test, not by weakening the implementation.
```

---

## 4. 核查项 ⑤：30/30 测试原始输出

**命令**：`node scripts/compare-selftest.mjs`
**退出码**：`0`

```
✅ T1 contains+overlap → consistent + directionVarying + always_non_empty
✅ T2 overlap+disjoint → conflicting + candidate_dependent
✅ T3 全 disjoint → uniform/always_empty
✅ T4 contains+contained_by → consistent + directionVarying
✅ T5 adjacent：relation=adjacent、always_empty、D5 always_true、D1 always_false
✅ T6 3×3 全 equal → uniform/always_non_empty/pairs=9 且索引齐全
✅ T7 ic=true + 空候选 → inconsistent_input
✅ T8 32×32 允许（pairs=1024）
✅ T9a 33×1 拒绝
✅ T10 超限 → 无 pairs、无 relation、不伪装 disjoint/conflicting
✅ R1 interval_not_constructible（合法不可构造）
✅ R2 timezone_missing
✅ R3 timezone_invalid（未知状态也按无效）
✅ R4 calendar_rule_mismatch（unsupported）
✅ R5 缺省 gregorian（missing + default）可用
✅ R6 precision_unavailable
✅ R7 unsupported_precision
✅ R8 invalid_interval（小数毫秒）
✅ R9 多原因按优先级排序且全部记录
✅ I1 组合不遗漏（3×2=6）
✅ I2 无多数投票字段（5 overlap + 1 disjoint 必须 conflicting）
✅ I3 normalized=false 不影响可比性
✅ I4 adjacent 不误判 overlap（overlapMs=0）
✅ I5 跨时区：按绝对时间比较等值
✅ I6 dstFold 未实现 → unavailable（不伪造 false）
✅ I7 不可比不伪装 disjoint
✅ I8/I9 结论可追溯：pairs 全带索引与绝对区间
✅ I10 intersectionStatus 必须由 dimensions.hasIntersection 映射
✅ I11 不可比 ⟺ 至少一原因；有原因 ⇒ pairs 为空；reason === reasons[0]
✅ 字段类型恒定性：windowsComparable 布尔 / reasons 数组

合计 30：PASS 30 / FAIL 0
```

### 4.1 首次失败与修正（按要求保留，不删除）

**第一次运行（`e77dd5d` 提交前）**：

```
❌ T4 contains+contained_by → consistent + directionVarying
❌ I2 无多数投票字段（5 overlap + 1 disjoint 必须 conflicting）
合计 30：PASS 28 / FAIL 2
```

**根因与修正**（**改测试，未改实现**）：

| 用例 | 我构造错在哪 | 修正 |
|---|---|---|
| T4 | 左侧放了 `iv(4,5)`，与右侧 `iv(1,3)` 构成 **disjoint** 对 → `hasIntersection` 变成 dependent → 实际 `conflicting` | 改为 1×2：左 `[0,10]`，右 `[1,3]` 与 `[-1,20]` → 恰好 `contains` + `contained_by` 且都相交 |
| I2 | 用 `[0,5]` vs `[1,2]` 实际是 **contains**（不是 overlap），断言 `overlap===5` 不成立 | 改为 `[0,2]` vs `[1,3]` → 真 `overlap`；另一对远处区间保持 `disjoint` |

**修正后第二次完整运行：30/30（上方输出）。**

---

## 5. 核查项 ⑥：八项既有回归原始输出

**全部在边界修正（`bf2b99a`）之后重新执行**：

| 命令 | 退出码 | 输出 | 基线 | 判定 |
|---|---|---|---|---|
| `node scripts/contract-selftest.mjs` | 0 | `合计 16：PASS 16 / FAIL 0` | 16/16 | ✅ |
| `node scripts/i2b-selftest.mjs` | 0 | `合计 13：PASS 13 / FAIL 0` | 13/13 | ✅ |
| `node scripts/i4-compat-selftest.mjs` | 0 | `合计 13：PASS 13 / FAIL 0` | 13/13 | ✅ |
| `node scripts/timewindow-selftest.mjs` | 0 | `合计 18：PASS 18 / FAIL 0` | 18/18 | ✅ |
| `node scripts/timewindow-week-selftest.mjs` | 0 | `合计 14：PASS 14 / FAIL 0` | 14/14 | ✅ |
| `node test/independent/rule-layer-R1R3.test.mjs` | 1 | `结果：43 通过 / 1 失败` | 43/44 | ✅ 不变 |
| `node test/independent/reverse-evidence.test.mjs` | 0 | `结果：74 通过 / 0 失败` | 74/74 | ✅ 不变 |
| `node test/independent/cross-rule-K1K7.test.mjs` | 1 | `executable_pass = 0` / `executable_fail = 8` | 0/8 | ✅ 不变 |

`rule_layer` 与 `K1K7` 的 **exit=1 是既有失败状态**，非本次引入。

---

## 6. 遗留与待办

| 项 | 状态 |
|---|---|
| `flags.coarsePrecision` 正式定义 | 已核对实现正确；**建议下次文档收口时并入 v4.1**（§2.3 给出建议措辞） |
| G-C1 / G-C2 | 未实现（`dstFold`、`referenceTimeDifferent` 恒 `unavailable`） |
| `claims.js` 接线 | 未做 |
| D / E | 未开始 |
| Q5 `normalized` 语义 | 待规范原文 |

---

## 7. 本次未做

未改任何既有源码、判据、fixture；未推进 G-C1/G-C2/D/E；未新增正式原因码。
