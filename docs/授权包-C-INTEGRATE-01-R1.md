# C-INTEGRATE-01-R1 补丁：三项接口细节补齐

状态：**补丁草案，未改源码**。补 C-INTEGRATE-01（`a972d79`）的 §4.1 / N6 / N7。
不新开设计轮次。

---

## 0. 核对结论先行：有一处**现有接线实际上是空转**

`[源码]` 事实：

```js
// refreshRefs 内（claims.js）
const now = evaluateRef(db, claimText, mid, { ...ctx, contentCompleteness: complValue, context: context ?? undefined })

// evaluateRefRaw 形参（claims.js）
function evaluateRefRaw(db, claimText, memoryId, {
  lo, hi, claimScope, contextCategory, sourceReliability, contentCompleteness,
} = {}) { ... }
```

**`evaluateRefRaw` 的解构里没有 `context`** —— 也就是说 **I3 传下来的 `context` 目前被静默丢弃**，没有任何消费者。

这与之前 R3-14 的"形参存在但无人传"是同一类问题，只是方向相反（**有人传、无人收**）。**本补丁必须显式修掉它**，否则窗口比较拿不到时区。

---

## 1. `now / timezone / calendarRule` 的真实来源与类型

### 1.1 结论表（全部经源码核对）

| 值 | 真实来源 | 类型 | 现状 |
|---|---|---|---|
| **`now`** | **`evaluateRefRaw` 里当前不可得** —— 它没有 `now` 形参；`refreshRefs` 有 `nowAt` 但**不往下传** | `number`(ms) 或 ISO 字符串 | **缺口，需新增内部传递** |
| **`timezone`** | `opts.context.timezone`，由 `buildContractOpts(ctx)` 产出 | **原始 IANA 字符串**（不是 I0 的状态对象） | 已传但**未被解构** |
| **`calendarRule`** | `opts.context.calendarRule`，同上 | **原始字符串**（`'gregorian'` 或 `undefined`） | 同上 |

### 1.2 由此确定的三条传递规则

| 规则 | 内容 |
|---|---|
| **R-1** | `now` 由 `refreshRefs` 的既有 `nowAt` 通过**内部字段 `__now`** 传给 `evaluateRef` → `evaluateRefRaw`；**不读墙钟、不新建时间源** |
| **R-2** | `timezone` 直接传 `parseWindow` 的 `timezone` 参数（原始字符串）；**不传 I0 对象** |
| **R-3** | `calendarRule` 直接传字符串；缺省交给 `parseWindow` 的默认（`'gregorian'`） |

### 1.3 两侧必须同源（硬约束）

```js
const wOpts = { now: nowMs, timezone: tz, calendarRule: cal }   // ← 只构造一次
const lw = parseWindow(claimText, wOpts)
const rw = parseWindow(memText,  wOpts)                        // ← 同一个对象，同一个 now
```

**禁止**两侧各自 `new Date()`。**禁止**两侧分别读 `context`。

### 1.4 `now` 缺失时怎么办（决定基线安全）

| 情况 | 行为 |
|---|---|
| `refreshRefs` 调用（有 `nowAt`） | 传 `__now` → 可比较 |
| **直接 `evaluateRef` 调用（判据、脚本）** | **无 `__now` → 跳过窗口比较，走原路径** |

**这正是基线不变的第二重保证**（第一重是"判据不传 timezone"）：
**即使将来判据传了 timezone，只要没有 `__now`，仍不会触发本分支。**

### 1.5 因此 `evaluateRefRaw` 的改动清单（比原包多 1 项）

```js
function evaluateRefRaw(db, claimText, memoryId, {
  lo, hi, claimScope, contextCategory, sourceReliability, contentCompleteness,
  context = null,      // ← 新增（否则时区到不了）
  __now = null,        // ← 新增（内部字段，不属公共契约）
} = {}) {
```

`refreshRefs` 侧只需在既有调用里加一行 `__now: nowAt`。

---

## 2. 解析异常的**安全回退**规则（N6 扩充）

### 2.1 `[源码]` 现状：`parseWindow` **当前不会因非法时区抛错**

`timewindow.js` 的 W5/W7/W8 分支都先做 `tzOk()` / `tzValid()` 检查，不合法即**返回状态**（`timezone_invalid` / `timezone_missing`），不抛异常。

但**不能依赖这一点**做设计（未来实现可能变）。因此规定：

### 2.2 三条规则

| 情况 | 处理 |
|---|---|
| 解析器**返回**不可构造结果（任意 `status !== 'ok'`） | 正常走"不可比 → 原路径"，**不抛错** |
| 解析器**抛出**可预期的输入类异常（如 `Intl` 对非法时区抛 `RangeError`） | **捕获 → 走原路径**，并在 diagnostics 里记 `parseErrors[]` |
| 解析器抛出**非预期内部错误**（`TypeError`、代码缺陷等） | **不得吞噬** → 继续抛出（保留可诊断性） |

### 2.3 绝对禁止

- ❌ 把解析异常转成 `always_empty`（那会凭空阻止 `valid`）；
- ❌ 用 `catch {}` 空吞所有异常；
- ❌ 把异常当作"窗口不重叠"的证据。

### 2.4 N6 测试扩充（原 N6 + 3 条）

| # | 场景 | 期望 |
|---|---|---|
| N6a | 非法时区（`'Mars/Olympus'`） | 走原路径，**不抛错**，判定与接线前一致 |
| N6b | 人为构造解析器抛 `RangeError`（测试内注入桩，不改源码） | 走原路径 + `parseErrors` 记录，判定不变 |
| N6c | 人为构造解析器抛 `TypeError`（内部错误） | **异常继续抛出**（不被吞噬） |

> N6b/N6c 通过测试内**替换 import 后的本地包装函数**实现（例如测试里直接调用一个 `safeParse` 包装的等价逻辑），
> 或直接对 `claims.js` 导出的行为做黑盒断言。**不为测试在源码里加注入开关。**

---

## 3. `__diagnostics` 下比较结果的**输出位置**

### 3.1 现状

```js
// claims.js（已存在，I1 引入）
if (opts && opts.__diagnostics === true) out.contract = normalizeContract(opts)
```

**`contract` 已经存在**，只是目前只有 `normalizeContract` 的四个字段。

### 3.2 提议结构（挂在既有 `contract` 下，不新增顶层字段）

```js
out.contract = {
  ...normalizeContract(opts),        // 既有四字段保持不变
  windowComparison: {                // ← 仅 __diagnostics 时出现
    comparable: boolean,
    notComparableReasons: string[],  // 比较器局部原因码（不进 reason）
    intersectionStatus: string,
    setRelation: string,
    dstFold: 'unavailable' | boolean,
    referenceTimeDifferent: 'unavailable' | boolean,
    parsed: {
      left:  { status, family, candidateCount },
      right: { status, family, candidateCount },
    },
    parseErrors: string[],           // 可预期输入异常（见 §2）
  },
}
```

### 3.3 四条约束（按您要求写明）

| # | 约束 |
|---|---|
| 1 | **仅 `__diagnostics === true` 时**出现；默认调用**不产生** `windowComparison` |
| 2 | 默认公共返回形状**完全不变**（顶层仍无 `contract`；有 diagnostics 时才多一个键） |
| 3 | `notComparableReasons` **只进诊断**，**不进入 `reason`**，不改 `decision_state` |
| 4 | **不修改** `core/contract.js`、`core/api.js`（`contract` 对象在 `claims.js` 内组装） |

### 3.4 如果现有 `contract` 容不下

`[源码]` `contract` 是 `normalizeContract()` 的**返回值直接赋值**（非 `Object.freeze`），
追加键**不会**破坏既有消费方（I4 测试只读既有四字段）。

**因此不需要扩文件范围。** 若实施中发现该对象被冻结，**立即暂停并报告**，不擅自改 `contract.js`。

---

## 4. 分支优先级（您特别强调，已固化）

```
① fragmentRelation / direction / scope / sourceReliability 等既有分支
② R1-15 periodTokenOf 分支（**必须在新增分支之前**）
③ 【新增】窗口比较分支
④ ratio 三区判定 → VALID
```

**R1-15 保留在前**：即使有合法时区，既有相对日 token 冲突的判定**不得**被窗口比较结果改写。

---

## 5. 补丁后的文件清单（与 C-INTEGRATE-01 相比只多一个内部字段）

| 文件 | 变更 |
|---|---|
| `core/claims.js` | `evaluateRefRaw` 增加 `context = null` 与 `__now = null` 两个解构项；R1-15 之后增加一个窗口比较分支；`__diagnostics` 块内追加 `windowComparison` |
| `core/claims.js` | `refreshRefs` 调用处增加 `__now: nowAt`（一行） |
| `scripts/integrate-timewindow-selftest.mjs` | 新增（含 N1、N2–N5、N6a/b/c、N7） |

**仍然零修改**：`compare.js`、`timewindow.js`、`contract.js`、`api.js`、`schema.sql`、`test/**`、G5 工具。

---

## 6. 请批准

补齐的三项已明确：

1. `now` 由 `refreshRefs.nowAt` → `__now` 内部传递；`timezone`/`calendarRule` 传**原始字符串**；两侧同源。
2. 解析异常三分法（返回不可构造 / 可预期输入异常 / 非预期内部错误），**禁止转 `always_empty`**。
3. `windowComparison` 挂在既有 `contract` 下，**仅 diagnostics**，公共形状不变，不碰 `contract.js`/`api.js`。

批准后按 L1 一次实施并交付《开发完成报告》。
