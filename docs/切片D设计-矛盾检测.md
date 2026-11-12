# 切片 D 设计：记忆矛盾检测（只读设计，未授权实施）

状态：**设计稿，零源码改动**。授权：只读设计。
前置：`compareWindows`（已冻结）、`claims.js` 三态链路、G-C1/G-C2（provenance / referenceNowMs）。

---

## 1. 矛盾的定义

> **两条记忆对同一主体、同一属性、同一有效时间区间，给出了互不相容的值/状态。**

四个必要条件**全部**成立才算矛盾（缺一即不成立）：

| # | 条件 | 说明 |
|---|---|---|
| C1 | **同主体** | 指向同一实体（人/物/事件） |
| C2 | **同属性** | 同一谓词（如"居住城市"、"是否婚"） |
| C3 | **时间重叠** | 两方有效区间**存在非空交集**（用 `compareWindows`，`always_empty` 即不重叠） |
| C4 | **值互斥** | 两方取值**不能同时为真** |

**判定表**：

| C1 | C2 | C3 | C4 | 结论 |
|---|---|---|---|---|
| ✅ | ✅ | ✅ | ✅ | **contradiction** |
| ✅ | ✅ | ❌ | — | `superseded`（时间演进，非矛盾） |
| ✅ | ✅ | ✅ | ❌ | `compatible`（可共存） |
| 任一 ❌ | | | | `not_applicable`（不可比，不判） |
| 信息不足 | | | | `indeterminate` |

---

## 2. 比较对象

不是"两条原文"，而是**归一化命题**：

```
proposition = {
  subjectId,        // 主体（实体标识）
  predicate,        // 属性名
  value,            // 值（字符串/枚举/数量）
  valueType,        // string | enum | number | boolean
  polarity,         // + | -   （是否定命题则为 -）
  window,           // 有效时间窗（来自切片 A/B 的 parseWindow 输出）
  memoryId,         // 来源记忆
  evidenceRefs,     // 证据引用（可追溯）
}
```

**为什么不比原文**：原文相似度高但语义可能一致；原文相似度低但语义可能矛盾。必须比**命题**。

---

## 3. 检测流程（五步，每步可单独测试）

```
① 候选对生成   同 subjectId + 同 predicate → 候选对（避免 O(n²) 全表）
② 时间判定     compareWindows(a.window, b.window)
                 always_empty        → superseded（不进矛盾判定）
                 candidate_dependent → 标记 time_uncertain，置信度降级
③ 极性判定     polarity 不同 → 需再比值：
                 值相同 + 极性相反 → contradiction（"是 X" vs "不是 X"）
                 值不同 → 继续 ④
④ 值互斥判定   valueType 决定比较器：
                 enum  → 集合不相交即互斥
                 boolean → 相反即互斥
                 number → 超出容差即互斥（容差可配）
                 string → 归一化后不等即互斥（**保守：默认不判矛盾，需谓词声明**）
⑤ 结论合成     输出 status + 置信度 + 依据链
```

**关键**：第 ④ 步对 `string` 类型**默认不给矛盾**（除非谓词声明"唯一值"语义）——
字符串不等不等于事实互斥（"北京" vs "北京市"）。

---

## 4. 时间变化 vs 事实变化 vs 真正矛盾

| 类型 | 判据 | 输出 | 处理 |
|---|---|---|---|
| **时间演进** | C3 不成立（窗口不重叠） | `superseded` | **不是矛盾**；旧值自动失效，不告警 |
| **事实变化** | 时间重叠但**有一方是"变化事件"**（如"搬家了"） | `evolved` | 记录演进，不告警 |
| **真正矛盾** | C1–C4 全成立 | `contradiction` | **产出矛盾记录**，进入三态判定 |

**"事实变化"的识别**：命题携带 `isChangeEvent` 标记（由写入侧给出，不由模型推断）——
这是把"矛盾"与"更新"分开的**唯一可靠信号**，禁止用时间远近猜测。

---

## 5. 参数（可配置，须显式记录在结论里）

| 参数 | 默认 | 作用 |
|---|---|---|
| `NUMBER_TOLERANCE` | 0 | 数值容差；`0` 表示严格相等才算兼容 |
| `ALLOW_STRING_MUTEX` | `false` | 是否允许字符串不等即矛盾（默认**否**） |
| `MIN_CONFIDENCE` | 0.6 | 低于此值输出 `indeterminate` 而非 `contradiction` |
| `REQUIRE_BOTH_COUNTED` | `true` | 是否要求双方都 `counted`（见切片 E） |
| `TIME_UNCERTAIN_PENALTY` | 0.3 | `candidate_dependent` 时的置信度扣减 |

**参数必须随结论一起返回**，否则结论不可复现。

---

## 6. 置信度

```
confidence = base
           × sourceReliability(a) × sourceReliability(b)
           × completenessFactor(a) × completenessFactor(b)
           × timeFactor                    // always_non_empty=1.0，candidate_dependent=1-0.3
           × polarityFactor                // 显式否定=1.0，推断否定=0.7
```

`base` 按值互斥强度：boolean/enum 互斥 = 1.0；number 超容差 = 0.9；string = 不参与（默认不判）。

**不设"多数投票"**：多个证据支持不等于结论更强，只体现在 `evidenceRefs` 数量上。

---

## 7. 输出契约（拟）

```js
{
  status: 'contradiction' | 'superseded' | 'evolved' | 'compatible' | 'not_applicable' | 'indeterminate',
  confidence: 0..1,
  subjectId, predicate,
  left:  { memoryId, value, window, evidenceRefs },
  right: { memoryId, value, window, evidenceRefs },
  basis: {
    conditions: { sameeSubject: bool, samePredicate: bool, timeOverlap: bool, valueMutex: bool },
    windowComparison: { intersectionStatus, setRelation, notComparableReasons },   // 来自 compareWindows
    valueComparator: 'boolean' | 'enum' | 'number' | 'string-none',
  },
  parameters: { ... },          // §5 全部生效参数
  trace: [ ... ],               // 逐步判定轨迹（可追溯）
}
```

**约束**：
- 不产出 `decision_state`（那是 claims 的事）；
- 不可判定时**必须**给 `status='indeterminate'` + 原因，**不得**伪装成 `compatible`；
- 每条结论必须能回溯到两侧 `evidenceRefs` 与 `windowComparison`。

---

## 8. 误报 / 漏报 / 不可判定

| 情形 | 策略 |
|---|---|
| **误报**（把演进当矛盾） | C3 必须成立；`isChangeEvent` 参与判定；`string` 默认不判 |
| **漏报**（把矛盾当兼容） | 谓词可声明 `unique: true` 启用严格模式；批量审计时可用 `ALLOW_STRING_MUTEX=true` 观察候选 |
| **不可判定** | 输出 `indeterminate` + `insufficientReasons[]`（如缺窗口、缺主体、置信度不足） |
| **数据不足** | 缺 `subjectId`/`predicate` → `not_applicable`，**不猜** |

**底线**：宁可 `indeterminate`，不得伪判。误判为 `compatible` 比误判为 `contradiction` 更危险（前者静默污染记忆）。

---

## 9. 测试样例与量化验收

### 9.1 必测类别（每类 ≥3 例）

| # | 类别 | 期望 |
|---|---|---|
| D-1 | 同主体同属性同窗口不同值（枚举） | `contradiction` |
| D-2 | 同主体同属性**窗口不重叠** | `superseded` |
| D-3 | 同主体同属性同窗口值相同 | `compatible` |
| D-4 | 极性相反、值相同 | `contradiction` |
| D-5 | 数值超容差 / 未超容差 | `contradiction` / `compatible` |
| D-6 | 字符串不等（谓词未声明唯一） | `compatible`（**保守**） |
| D-7 | 一侧 `isChangeEvent` | `evolved` |
| D-8 | 窗口 `candidate_dependent` | `indeterminate` 或降级置信度 |
| D-9 | 缺 `subjectId` | `not_applicable` |
| D-10 | 置信度低于阈值 | `indeterminate` |
| D-11 | 两侧窗口不可比（时区缺失） | `not_applicable` + 原因 |

### 9.2 量化验收标准

| 指标 | 目标 |
|---|---|
| 必测类别覆盖率 | **11/11 类全部有用例** |
| 用例总数 | ≥ 33 |
| 误报率（把演进判成矛盾） | **0**（不允许） |
| 漏报率（把矛盾判成兼容） | ≤ 1/11 类 |
| 所有 `indeterminate` 必须带原因 | **100%** |
| 每条结论可追溯（两侧 evidenceRefs + windowComparison） | **100%** |
| 与 `compareWindows` 交叉验证 | 所有 C3 判定必须与 `intersectionStatus` 一致 |

---

## 10. 依赖与边界

| 依赖 | 状态 |
|---|---|
| `compareWindows` | ✅ 已冻结可用 |
| 候选 provenance / `referenceNowMs` | ✅ G-C1/G-C2 |
| 命题抽取（subject/predicate/value） | ❌ **未实现** —— 见下 |
| `counted` 六条件（切片 E） | ❌ 未实现（`REQUIRE_BOTH_COUNTED` 暂取 `false`） |

### ★ 前置缺口：命题抽取不存在

`[源码]` 当前没有"从记忆文本/证据抽取 subject-predicate-value"的能力。

**这意味着切片 D 的输入不存在。** 两条路：

| 方案 | 说明 | 授权影响 |
|---|---|---|
| **D-A** 由调用方传入命题 | 切片 D 只做**判定**，抽取交给上游（LLM/规则） | 范围小，可先实施 |
| **D-B** 切片 D 自带抽取 | 需 NLU/LLM 依赖 | 范围大，涉及 Mind Core |

**建议 D-A**：先做纯判定器（输入命题、输出结论），抽取能力随 Mind Core 落地。

---

## 11. 本次未做 / 未验证

- 未改任何源码；
- 未实现命题抽取（§10 缺口）；
- `counted` 依赖未就绪 → `REQUIRE_BOTH_COUNTED` 默认关闭；
- 置信度公式未经真实数据校准（`[待核]`）；
- 未定义与切片 E 的联调时序。
