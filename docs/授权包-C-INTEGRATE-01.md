# 授权包：C-INTEGRATE-01（`compareWindows` 接入三态判定链路）

级别：**L2**（须批准后实施）。设计依据：C-DESIGN v4.1 + C-IMPLEMENT-01（已关闭）。
本包**不重写设计**，只列文件、调用位置、输入输出映射、验收标准。

---

## 1. 目标

让 `claims.js` 的判定路径使用窗口比较结果，**且在没有时区输入时行为完全不变**。

---

## 2. 现状：时间维度只有"粗粒度"判定

`[源码]` `claims.js` 目前与时间有关的只有 R1-15 的**相对日 token** 拦截：

```js
const pc = periodTokenOf(claimText)   // 昨天/今天/上周…
const pm = periodTokenOf(memText)
if (pc && pm && pc !== pm) return uncertain / TIME_WINDOW_MISMATCH
```

**局限**：只认 8 个相对日词；`三点到四点`、`本周` vs `上周` 等**完全不参与判定**。
`compareWindows` 正好补上这一段。

---

## 3. 唯一插入点（最小侵入）

`core/claims.js` → `evaluateRefRaw()` 内，**紧接在 R1-15 的 `periodTokenOf` 分支之后、`return VALID` 之前**：

```js
// 现状（已存在）
const pc = periodTokenOf(claimText)
const pm = periodTokenOf(memText)
if (pc && pm && pc !== pm) return { ...UNCERTAIN, reason: TIME_WINDOW_MISMATCH }
// ← 【新增】窗口比较分支插在这里
return { status: VALID, ... }
```

**不新增分支点、不重排既有分支**。R1-15 保留为"无时区时的粗粒度兜底"。

---

## 4. 输入输出映射

### 4.1 输入（两侧各自解析）

```js
import { parseWindow } from './timewindow.js'
import { compareWindows } from './compare.js'

const lw = parseWindow(claimText,  { now, timezone: context?.timezone, calendarRule })
const rw = parseWindow(memText,   { now, timezone: context?.timezone, calendarRule })
```

### 4.2 判定映射（**只有一种情况改变结果**）

| `compareWindows` 结果 | 对 `decision_state` 的影响 |
|---|---|
| `windowsComparable === false` | **不改变**（回落到原有 ratio/valid 路径） |
| `intersectionStatus === 'already_empty'`… 即 **`always_empty`** | **不得判 `valid`** → `uncertain` |
| `intersectionStatus === 'always_non_empty'` | **不改变**（时间上不冲突，继续原逻辑） |
| `intersectionStatus === 'candidate_dependent'` | **不改变**（候选间结论不一致，不在本包处理；留给 D） |

**即：本包只做一件事 —— "两侧时间窗确定完全不重叠时，不许判 valid"。**

> 为什么不顺手判 `irrelevant`：那需要规范依据（"时间不符 → 无关"并非已裁决语义），
> 本包**不自行发明**，只做"不得 valid"这一保守动作，与 R1-15 的既有做法一致。

### 4.3 原因码

| 项 | 决定 |
|---|---|
| 使用的 `reason` | **复用既有 `time_window_mismatch`**（R1-15 已引入） |
| 是否新增 `UNCERTAIN_REASON` | **不新增** |
| 比较器局部原因码（`notComparableReasons`） | **不进入** `UNCERTAIN_REASON`；仅在 `__diagnostics` 模式下随 `contract` 输出 |

---

## 5. 为什么既有基线不会被偷偷改变（可证）

`[源码]` `parseWindow` 对 W5/W7/W8 **强制要求 timezone**（A-1 裁决）；缺时区 → `interval_constructible=false`。

| 调用来源 | 是否传 `ctx.timezone` | 解析结果 | `windowsComparable` | 行为 |
|---|---|---|---|---|
| **本仓 4 个判据** | **否** | `timezone_missing` | **false** | **不变** |
| `scripts/` 现有脚本 | 否 | 同上 | false | 不变 |
| 未来宿主传了时区 | 是 | 有候选 | 可能 true | 新逻辑生效 |

**结论**：只要判据不传时区，`rule_layer 43/44`、`reverse-evidence 74/74`、`K1K7 0/8` **在数学上不可能变化**。
这不是"希望不变"，而是"输入条件不满足即短路"。

---

## 6. 文件范围

| 文件 | 变更 |
|---|---|
| `core/claims.js` | **修改**：新增 3 处（import parseWindow/compareWindows；解析两侧；一个 if 分支） |
| `scripts/integrate-timewindow-selftest.mjs` | **新增**：接线专项测试 |

**禁止修改**：`core/compare.js`、`core/timewindow.js`、`core/contract.js`、`core/api.js`、`core/schema.sql`、`test/**`（判据/fixture）、G5/preflight/audit 工具。

---

## 7. 验收标准

### 7.1 必需命令与基线

```powershell
node scripts/integrate-timewindow-selftest.mjs   # 新增，须全绿 exit=0
node scripts/compare-selftest.mjs                # 30/30
node scripts/contract-selftest.mjs               # 16/16
node scripts/i2b-selftest.mjs                    # 13/13
node scripts/i4-compat-selftest.mjs              # 13/13
node scripts/timewindow-selftest.mjs             # 18/18
node scripts/timewindow-week-selftest.mjs        # 14/14
node test/independent/rule-layer-R1R3.test.mjs   # 43 通过 / 1 失败（不变）
node test/independent/reverse-evidence.test.mjs  # 74 通过 / 0 失败（不变）
node test/independent/cross-rule-K1K7.test.mjs   # 0 通过 / 8 失败（不变）
```

### 7.2 新增测试必覆盖（`integrate-timewindow-selftest.mjs`）

| # | 场景 | 期望 |
|---|---|---|
| N1 | **不传 timezone** + 含相对时间文本 | 结果与接线前**逐字一致**（锁定 43/44 的前提） |
| N2 | 传 timezone，两侧窗口**不重叠**（如 `上周` vs `本周`） | `decision_state !== 'valid'` 且 `reason === 'time_window_mismatch'` |
| N3 | 传 timezone，两侧窗口**重叠** | 不因本分支改变原判定 |
| N4 | 传 timezone，一侧解析失败（如 `某月` 未实现） | `windowsComparable=false` → **走原路径**，不报错 |
| N5 | 传 timezone，`candidate_dependent`（多候选有的重叠有的不） | **不改变**判定（不在本包处理） |
| N6 | 非法 timezone | 走原路径（不抛错） |
| N7 | `__diagnostics:true` 时能看到 `notComparableReasons` | 局部原因码**不进入** `reason` 字段 |

---

## 8. 回滚

单提交 `git revert`；因改动仅 `claims.js` 一处 if + 两个 import，回滚风险极低。
**不涉及数据库、schema、持久化结构。**

---

## 9. 不含（明确排除）

- G-C1（provenance / 候选级 `dstFold`）、G-C2（`referenceNowMs`）；
- 切片 D（矛盾判定）、切片 E（`counted` 六条件）；
- 任何 `UNCERTAIN_REASON` 新增；
- 判据 / fixture / 期望值修改；
- 把 `candidate_dependent` 解释成"矛盾"（留 D）。

---

## 10. 风险

| 风险 | 对策 |
|---|---|
| 接线后若宿主传了时区，原本 `valid` 的判定可能变 `uncertain` | 这是**预期行为**（时间确实不重叠）；但需宿主侧知情 —— 建议在包内注明"生产影响需宿主确认" |
| `parseWindow` 对同一段文本每次调用有开销 | 两侧各一次，O(候选数)；不影响正确性 |
| 未来判据补传 timezone → 基线会变 | 那是**新的授权决定**，不属本包 |

---

## 11. 请批准

批准后按 L1 自主实施，交付《开发完成报告》含：命令 + 实际输出 + 退出码、与基线逐项比对、`git show --stat`。
