# 授权包：C-IMPLEMENT-01（`compareWindows` 源码实施）

级别：**L2**（须批准后实施）。依据：C-DESIGN-01…05，**以 v4.1 为准**。
设计状态：已关闭。本包仅列实施边界，不再讨论设计。

---

## 1. 目标

在 `core/` 中新增 `compareWindows`，严格实现 v4.1 契约。
**纯新增，不改任何既有文件。**

---

## 2. 文件清单（全部为**新增**，零修改既有源码）

| 文件 | 性质 | 说明 |
|---|---|---|
| `core/compare.js` | **新增** | `compareWindows(left, right)` 本体 + 常量（`MAX_CANDIDATES_PER_SIDE`/`MAX_PAIRS`/精度序/原因码序） |
| `scripts/compare-selftest.mjs` | **新增** | C 专项验收：六值关系、D1–D5、集合级结论、I1–I11、T1–T10 |

**明确不动**：`core/timewindow.js`、`core/claims.js`、`core/api.js`、`core/contract.js`、`core/schema.sql`、`test/**`、`scripts/g5-*`、`scripts/preflight*`、`scripts/audit-screen*`。

**交付证明**：`git show --stat` 必须显示 **2 个新增文件、0 个修改文件**。

---

## 3. 对外接口（唯一导出）

```js
export function compareWindows(left, right) -> {
  windowsComparable: boolean,
  notComparableReasons: string[],
  notComparableReason: string|null,
  setRelation: 'uniform'|'consistent'|'conflicting'|'insufficient',
  relation: string|null,
  directionVarying: boolean,
  relationCounts: { equal, contains, contained_by, overlap, adjacent, disjoint },
  dimensions: { hasIntersection, leftContainsRight, rightContainsLeft, exactlyEqual, touchesAtEndpoint },
  intersectionStatus: 'always_non_empty'|'always_empty'|'candidate_dependent'|'unavailable',
  precision: { left, right, different },
  referenceTimeDifferent: true|false|'unavailable',
  dstFold: true|false|'unavailable',
  pairs: [{ leftIndex, rightIndex, relation, overlapMs, left:{startMs,endMs}, right:{startMs,endMs} }],
  flags: { crossTimezone, precisionMismatch, coarsePrecision }
}
```

**不导出**：任何触碰 `decision_state` / `reason` / `counted` 的字段。

---

## 4. 实现注释（您在审查中补充的四条，写入代码头注释）

```
1. windowsComparable 始终为布尔值
2. notComparableReasons 始终为数组
3. notComparableReason === (notComparableReasons[0] ?? null)
4. 不可比时 pairs 必须为空数组；可比时必须生成完整笛卡尔积
```

---

## 5. 本包已知的"能力受限"点（**验收预期必须按此设定**）

因不扩展切片 A，以下字段一律为 `unavailable`，**不是缺陷**：

| 字段 | 本轮取值 | 原因 |
|---|---|---|
| `dstFold` | **`'unavailable'`** | `[源码]` 候选无 provenance → **G-C1 未实现** |
| `referenceTimeDifferent` | **`'unavailable'`** | `[源码]` `parseWindow` 不返回 `referenceNowMs` → **G-C2 未实现** |

**验收时不得把这些判为失败**，也不得为了让它们有值而临时从 `startMs` 反推。

---

## 6. 验收命令与阈值（逐条可复现）

```powershell
# ① C 专项（新增）
node scripts/compare-selftest.mjs
# 期望：合计 N：PASS N / FAIL 0，exit=0
# 必须覆盖：T1-T10、I1-I11、六值关系、D1-D5、十项原因码优先序

# ② 既有回归（必须与基线完全一致）
node scripts/contract-selftest.mjs            # 16/16
node scripts/i2b-selftest.mjs                 # 13/13
node scripts/i4-compat-selftest.mjs           # 13/13
node scripts/timewindow-selftest.mjs          # 18/18
node scripts/timewindow-week-selftest.mjs     # 14/14
node test/independent/rule-layer-R1R3.test.mjs      # 43 通过 / 1 失败
node test/independent/reverse-evidence.test.mjs     # 74 通过 / 0 失败
node test/independent/cross-rule-K1K7.test.mjs      # 0 通过 / 8 失败（既有 FAIL，不变）
```

**通过标准**：
- ① 全绿；
- ② **每一项与上面括号内基线完全一致**（不得有任何变化）；
- `git show --stat` 显示 2 新增 / 0 修改。

---

## 7. 回滚方案

| 层 | 方式 |
|---|---|
| 代码 | 删除两个新增文件即完全回滚（**无既有文件被改，故零副作用**） |
| 提交 | 单提交 `git revert <sha>` |
| 数据 | 不涉及（本包不写库、不改 schema） |

---

## 8. 不含（明确排除）

- G-C1（provenance / 候选级 `dstFold`）、G-C2（`referenceNowMs`）—— 属切片 A 扩展，须独立授权包；
- 接线到 `claims.js`（窗口比较接入三态判定）；
- 切片 D（矛盾判定）、切片 E（`counted` 六条件）；
- 任何判据 / fixture / 期望值修改；
- 任何 `UNCERTAIN_REASON` 新增（比较器局部原因码不进正式三态原因码，Q6 已批）。

---

## 9. 风险与对策

| 风险 | 对策 |
|---|---|
| 实现时发现 v4.1 契约自相矛盾 | **停止该处实现**，保留证据，提 L2 修订；不擅自解释 |
| 实现需要 `timewindow.js` 补字段 | **不做** —— 改为在 `compare.js` 内对缺失标 `unavailable` |
| 测试想改判据期望 | **禁止**；只加 C 自己的 `scripts/compare-selftest.mjs` |
| 组合数边界 | 先做输入校验（32/1024），超限**零 pairs** + 原因码 |

---

## 10. 请批准

批准后按 L1 自主实施（不再逐项请示），完成后按《开发完成报告》格式交付：
任务 / 修改范围 / 实现说明 / 测试结果（含命令+输出+退出码）/ 行为变化 / 风险与遗留 / commit。
