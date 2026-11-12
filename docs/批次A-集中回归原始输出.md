# 批次 A 集中回归：12 项原始输出与退出码

- 提交：`3653b43`（批次 A）
- 采集时间（UTC）：2026-11-12T05:57:20.210Z
- 说明：以下为**逐条命令的完整原始输出**（stdout + stderr 合并）与退出码，无删节、无摘要。

## 总览

| 命令 | 退出码 | 末行 |
|---|---|---|
| `scripts/timewindow-selftest.mjs` | 0 | 合计 24：PASS 24 / FAIL 0 |
| `scripts/timewindow-week-selftest.mjs` | 0 | 合计 16：PASS 16 / FAIL 0 |
| `scripts/compare-selftest.mjs` | 0 | 合计 31：PASS 31 / FAIL 0 |
| `scripts/integrate-timewindow-selftest.mjs` | 0 | 合计 12：PASS 12 / FAIL 0 |
| `scripts/contract-selftest.mjs` | 0 | 合计 16：PASS 16 / FAIL 0 |
| `scripts/i2b-selftest.mjs` | 0 | 合计 13：PASS 13 / FAIL 0 |
| `scripts/i4-compat-selftest.mjs` | 0 | 合计 13：PASS 13 / FAIL 0 |
| `scripts/d1-selftest.mjs` | 0 | 合计 8：PASS 8 / FAIL 0 |
| `scripts/d2-selftest.mjs` | 0 | 合计 5：PASS 5 / FAIL 0 |
| `test/independent/rule-layer-R1R3.test.mjs` | 1 | 结果：43 通过 / 1 失败 |
| `test/independent/reverse-evidence.test.mjs` | 0 | 结果：74 通过 / 0 失败 |
| `test/independent/cross-rule-K1K7.test.mjs` | 1 | fixture_sha256_unchanged: false |

> `rule-layer-R1R3`（exit=1）与 `cross-rule-K1K7`（exit=1）是**既有已知失败基线**，非批次 A 引入；其原始输出在下方完整保留。

---
## `node scripts/timewindow-selftest.mjs`

**用途**：时间窗口（W5/W7/W8）自测

**退出码**：`0`

```text
core/timewindow.js 切片 A 自测（A-1 后：显式 timezone）

✅ A-1：W8 缺 timezone → timezone_missing（不默认 UTC）
     st="timezone_missing" ic=false norm=false
✅ A-1：W7 缺 timezone → timezone_missing
     st="timezone_missing"
✅ A-1：W7 非法 timezone → timezone_invalid
     st="timezone_invalid"
✅ W8 昨天 → 单候选 / date / normalized=true
     family="W8" ic=true norm=true prec="date" n=1
✅ W8 今天（上海）：当地 00:00 = 前一天 16:00Z
     start="2026-03-04T16:00:00.000Z"
✅ W8 同一表达 UTC 与上海得不同绝对区间（不是隐式 UTC）
     utc=1772668800000 sh=1772640000000
✅ W7 三点到四点 → 3 候选 / hour / normalized=false（N1 不满足）
     n=3 ic=true norm=false n1=false
✅ W7 零点到一点 → 2 候选 / normalized=false
     n=2 norm=false
✅ W7 最长匹配：十一点不被读成一点
     n=3
✅ W7 当地钟点语义：上海 03:00 = 前一日 19:00Z
     start="2026-03-04T19:00:00.000Z"
✅ DST 春季跳过：美东 2026-03-08 的当地 02:00 不存在 → 该组合必须被剔除
     st="ok" n=1 starts=["2026-03-08T18:00:00.000Z"]
✅ DST 回拨：美东 2026-11-01 01:00 重复 → 候选数 >1 或状态为 ambiguous
     st="ok" n=3
✅ W7 单钟点 → 未实现（不伪造）
     st="family_not_implemented" ic=false prec=null
✅ W7 三钟点 → 未实现（不静默截断）
     st="family_not_implemented"
✅ W6 2026 年 → family_not_implemented
     st="family_not_implemented"
✅ 空文本 → unparsable
     st="unparsable"
✅ 无时间词 → unparsable
     st="unparsable"
✅ 不变式：normalized=true ⇒ interval_constructible=true
     bad=[]
✅ P1 provenance：普通 W7 候选带当地墙钟与偏移，dstFold=false
     n=3 bad=0
✅ P2 DST fold：两个 01:00 候选都被保留且 dstFold=true、localStart 相同、startMs 不同
     foldCount=4 locals=["2026-11-01T01:00"] starts=2 offs=[-240,-300]
✅ P3 W8 DST 日长度：春季 23h / 秋季 25h，且 provenance 当地端点为当日 00:00
     springHours=23 fallHours=25 local="2026-11-01T00:00"
✅ P5 referenceNowMs 回显实际参考时刻（Date 与毫秒数都支持）
     a=1772704800000 b=1772704800000 differ=true
✅ A2 boundary 为整数毫秒且等于候选包络（W7/W8/W5 三族）
     families=["W7","W8","W5"] bad=0
✅ A2 空候选 → boundary 为 null（不得用 min/max 造伪包络）
     status="unparsable" n=0 boundary=null

合计 24：PASS 24 / FAIL 0
```

## `node scripts/timewindow-week-selftest.mjs`

**用途**：周窗归一化自测

**退出码**：`0`

```text
切片 B 自测：周窗归一化（本周/上周/下周）

✅ 本周：周一 00:00 至下周一 00:00（左闭右开）
     st="ok" n=1 hours=168
✅ 上周 = 本周起点 − 7 天（当地日历，不是 UTC 减 7 天）
     prevEndEqCurStart=true
✅ 下周 = 本周终点 = 下下周起点（相邻周首尾相接）
     curEndEqNextStart=true
✅ precision = date（§13.1：周展开后不新增 week 精度）
     p={"left":"date","right":"date","aggregate":"date"}
✅ DST 周不假定 168h（美东 2026-03-08 起的一周 = 167h）
     hours=167
✅ 同一瞬间不同时区的本周起点不同（不是本地时区）
     hk=1772380800000 ny=1772427600000 diff=true
✅ 跨年：2027-01-01（周五）所在周 = 2026-12-28 起
     localStart={"y":2026,"m":12,"d":28}
✅ 闰年：2028-02-29（周二）所在周 = 2028-02-28 起
     localStart={"y":2028,"m":2,"d":28}
✅ 月末：2026-03-31（周二）所在周 = 2026-03-30 起
     localStart={"y":2026,"m":3,"d":30}
✅ 年末：2026-12-31（周四）所在周 = 2026-12-28 起
     localStart={"y":2026,"m":12,"d":28}
✅ 缺时区 → timezone_missing（不伪造归一化）
     st="timezone_missing" ic=false norm=false
✅ 非法时区 → timezone_invalid（不伪造）
     st="timezone_invalid" ic=false
✅ 无时间词 → unparsable
     st="unparsable"
✅ 不变式：normalized=true ⇒ interval_constructible=true（含周窗）
     bad=[]
✅ P4 周窗 provenance：当地端点与 boundary 一致，且不改变周窗长度
     local="2026-03-02T00:00" off=480 fold=false hours=168
✅ A3 周窗候选值来自 strict 求解：boundary 与候选一致，provenance 偏移与当地端点自洽
     bad=[]

合计 16：PASS 16 / FAIL 0
```

## `node scripts/compare-selftest.mjs`

**用途**：比较器专项（C-IMPLEMENT-01）

**退出码**：`0`

```text
切片 C 专项验收：compareWindows（C-IMPLEMENT-01）

✅ T1 contains+overlap → consistent + directionVarying + always_non_empty
     set="consistent" dv=true is="always_non_empty" dims="candidate_dependent"
✅ T2 overlap+disjoint → conflicting + candidate_dependent
     set="conflicting" is="candidate_dependent"
✅ T3 全 disjoint → uniform/always_empty
     set="uniform" rel="disjoint" is="always_empty"
✅ T4 contains+contained_by → consistent + directionVarying
     set="consistent" dv=true is="always_non_empty" counts={"equal":0,"contains":1,"contained_by":1,"overlap":0,"adjacent":0,"disjoint":0}
✅ T5 adjacent：relation=adjacent、always_empty、D5 always_true、D1 always_false
     rel="adjacent" is="always_empty" d1="always_false" d5="always_true"
✅ T6 3×3 全 equal → uniform/always_non_empty/pairs=9 且索引齐全
     set="uniform" is="always_non_empty" n=9 idxCount=9
✅ T7 ic=true + 空候选 → inconsistent_input
     cmp=false why=["inconsistent_input"]
✅ T8 32×32 允许（pairs=1024）
     cmp=true n=1024
✅ T9a 33×1 拒绝
     why=["candidate_count_exceeds_limit"]
✅ T10 超限 → 无 pairs、无 relation、不伪装 disjoint/conflicting
     n=0 rel=null set="insufficient"
✅ R1 interval_not_constructible（合法不可构造）
     why=["interval_not_constructible"]
✅ R2 timezone_missing
     why=["timezone_missing"]
✅ R3 timezone_invalid（未知状态也按无效）
     why=["timezone_invalid"]
✅ R4 calendar_rule_mismatch（unsupported）
     why=["calendar_rule_mismatch"]
✅ R5 缺省 gregorian（missing + default）可用
     cmp=true
✅ R6 precision_unavailable
     why=["precision_unavailable"]
✅ R7 unsupported_precision
     why=["unsupported_precision"]
✅ R8 invalid_interval（小数毫秒）
     why=["invalid_interval"]
✅ R9 多原因按优先级排序且全部记录
     why=["interval_not_constructible","timezone_missing","precision_unavailable"]
✅ I1 组合不遗漏（3×2=6）
     n=6
✅ I2 无多数投票字段（5 overlap + 1 disjoint 必须 conflicting）
     set="conflicting" counts={"equal":0,"contains":0,"contained_by":0,"overlap":5,"adjacent":0,"disjoint":1} hasDominant=false
✅ I3 normalized=false 不影响可比性
     cmp=true
✅ I4 adjacent 不误判 overlap（overlapMs=0）
     rel="adjacent" ms=0
✅ I5 跨时区：按绝对时间比较等值
     rel="equal" cross=true
✅ I6 dstFold：真实解析输入下 fold=true / 无 fold=false / 无 provenance=unavailable
     withFold=true withoutProvenance="unavailable"
✅ I6b referenceTimeDifferent：两侧参考时刻不同 → true；缺失 → unavailable
     diff=true missing="unavailable"
✅ I7 不可比不伪装 disjoint
     rel=null n=0
✅ I8/I9 结论可追溯：pairs 全带索引与绝对区间
     n=2
✅ I10 intersectionStatus 必须由 dimensions.hasIntersection 映射
     bad=0
✅ I11 不可比 ⟺ 至少一原因；有原因 ⇒ pairs 为空；reason === reasons[0]
     bad=0
✅ 字段类型恒定性：windowsComparable 布尔 / reasons 数组
     

合计 31：PASS 31 / FAIL 0
```

## `node scripts/integrate-timewindow-selftest.mjs`

**用途**：接线专项（C-INTEGRATE-01-R1）

**退出码**：`0`

```text
C-INTEGRATE-01 接线专项验收

✅ N1 无 timezone 无 __now：默认返回无 contract、判定与基线一致
     hasContract=false dec="valid"
✅ N1b 只传 timezone 但不传 __now → 仍不执行窗口比较（第二重保证）
     executed=false why="__now_missing" dec="valid"
✅ N2 表达覆盖边界：穷举 W7 两两组合，always_empty 命中数 = 0（记录不可达）
     parsed=156 pairs=24336 empties=0
✅ N3 窗口重叠（今天 vs 今天）→ 判定不变（valid）
     dec="valid" is="always_non_empty"
✅ N4 一侧未实现族 → comparable=false → 走原路径
     cmp=false why=["interval_not_constructible","precision_unavailable"] dec="valid"
✅ N5 candidate_dependent → 不改判定（留给 D）
     is=undefined dec="uncertain"
✅ N6a 非法时区 → 不抛错、走原路径
     threw=false cmp=false
✅ N6b 注入 RangeError → 解析器按契约返回 timezone_invalid 状态（不抛出、安全回落）
     threw=false executed=true comparable=false parsedInvalid=true dec="valid"
✅ N6c 注入 TypeError → 继续抛出（不吞噬内部错误）
     threw=true
✅ N7 __diagnostics：windowComparison 挂 contract 下，reason 不含局部原因码
     hasWc=true leaked=false baseKeep=true
✅ N7b 默认调用不得出现 contract / windowComparison
     hasContract=false dec="uncertain"
✅ N8 两侧共用同一 __now（不存在各自取时的可能）
     sameRaw=true

合计 12：PASS 12 / FAIL 0
```

## `node scripts/contract-selftest.mjs`

**用途**：契约规范化（I0）

**退出码**：`0`

```text
I0 自测：normalizeContract（纯函数）

✅ complete → ok/complete
     c={"status":"ok","value":"complete"}
✅ partial → ok/partial
     
✅ unknown → ok/unknown
     
✅ missing（不传）→ status=missing（不等于 complete/unknown）
     c={"status":"missing","value":null}
✅ 非法值 → invalid（不猜测）
     
✅ 仅旧路径 → 接受并标记 deprecatedInput
     dep="contentCompleteness@top"
✅ 新旧同值 → 接受 + deprecatedInput
     
✅ 新旧异值 → 冲突，不择一
     cf=["content_completeness_conflict"]
✅ 合法 IANA → ok
     tz={"status":"ok","value":"Asia/Shanghai"}
✅ 缺失 → missing（不默认 UTC）
     
✅ 非法 → invalid
     
✅ 显式 gregorian → ok/explicit
     c={"status":"ok","value":"gregorian","source":"explicit"}
✅ 缺省 → missing/默认 gregorian/来源 default
     c={"status":"missing","value":"gregorian","source":"default"}
✅ 不支持的值 → unsupported（不静默转 gregorian）
     
✅ 纯函数：不修改入参
     
✅ 输出不得包含业务决策字段
     keys=["timezone","calendarRule","completeness","deprecatedInput","conflicts"]

合计 16：PASS 16 / FAIL 0
```

## `node scripts/i2b-selftest.mjs`

**用途**：证据级完整性（I2/I2b）

**退出码**：`0`

```text
I2b 验收：证据级 completeness 持久化

✅ 新引用带 complete → 写回 complete
     got="complete"
✅ 新引用带 partial → 写回 partial
     got="partial"
✅ 新引用带 unknown → 写回 unknown
     got="unknown"
✅ 新引用不带完整性 → 写回 null
     got=null st="missing"
✅ 两条新引用不同完整性 → 分别保存，不串值
     m1="complete" m2="partial"
✅ 历史引用有 complete → maintain 后仍为 complete
     got="complete"
✅ 历史引用有 partial → maintain 后仍为 partial
     got="partial"
✅ 历史引用无字段 → maintain 后仍为 null
     got=null
✅ 历史引用已有值 + 本轮 incoming 再次出现 → 不隐式覆盖
     got="complete"
✅ 两个输入字段冲突 → 本轮阻断，写回 null + status=conflict
     status="not_evaluable" blocked_by="contentCompleteness" compl=null cs="conflict"
✅ 非法完整性值 → 本轮阻断，不猜测
     status="not_evaluable" cs="invalid"
✅ 合法单字段 contentCompleteness=partial → 接受并写回
     got="partial"
✅ 对象重建后既有字段未退化
     has_history=true has_ctx=true has_fi=true has_algo=true

合计 13：PASS 13 / FAIL 0
```

## `node scripts/i4-compat-selftest.mjs`

**用途**：接口兼容（I4）

**退出码**：`0`

```text
I4 兼容性验收（只测不改）

✅ 默认调用（不带 __diagnostics）不产生 contract 字段
     hasContract=false keys="decision_model,decision_state,evaluation_status,memory_id,ratio,reason,status"
✅ 默认调用的键集合 == 已知公共契约（decision_state/status/evaluation_status/reason/ratio…）
     missing=[]
✅ 旧顶层 contentCompleteness="unknown" → uncertain/content_incomplete
     dec="uncertain" reason="content_incomplete"
✅ 旧顶层 contentCompleteness="partial" → uncertain/content_incomplete
     dec="uncertain"
✅ 旧顶层 contentCompleteness="complete" → 与原行为一致（valid）
     base="valid" withComplete="valid"
✅ diagnostics：仅旧路径 → deprecatedInput 标记正确
     dep="contentCompleteness@top"
✅ diagnostics：仅新路径 → 无 deprecatedInput
     dep=null
✅ diagnostics：新旧同值 → 接受且不报冲突
     conflicts=[]
✅ diagnostics：新旧异值 → content_completeness_conflict
     conflicts=["content_completeness_conflict"] status="invalid"
✅ diagnostics：timezone 三态在真实链上可见
     ok1="ok" ok2="missing" ok3="invalid"
✅ 差异记录：evaluateRef 直调 + 仅 evidence 嵌套 → 判定不受影响（嵌套不消费）
     base="valid" nested="valid" sameAsBase=true
✅ 差异记录：refreshRefs 逐 ref 带 completeness=unknown → 判定改变
     status="uncertain" completeness="unknown"
✅ normalizeContract 直调：缺省 calendarRule → missing/gregorian/default
     c={"status":"missing","value":"gregorian","source":"default"}

合计 13：PASS 13 / FAIL 0
```

## `node scripts/d1-selftest.mjs`

**用途**：D1 / O2 依赖声明

**退出码**：`0`

```text
D1 专项验收：O2 显式依赖声明

✅ D1-a 声明依赖 + missing → not_evaluable + blocked_by（真实 refreshRefs 链路）
     status="not_evaluable" reason=null blockedBy="contentCompleteness" complStatus="missing"
✅ D1-a2 直调 evaluateRef：decision_state=null / evaluation_status=not_evaluable
     dec=null ev="not_evaluable" st="not_evaluable" blockedBy="contentCompleteness"
✅ D1-b 未声明依赖 + missing → 行为不变（基线锁）
     status="valid" dec=undefined blockedBy=null
✅ D1-c 声明依赖 + complete → 正常判定（不阻断）
     status="valid" dec=undefined
✅ D1-d unknown / partial 仍为 uncertain/content_incomplete
     unknown="uncertain" partial="uncertain"
✅ D1-e conflict / invalid 仍阻断，且 status=not_evaluable
     conflict="not_evaluable" invalid="not_evaluable"
✅ D1-f 不依赖 completeness 的规则不受影响（时间窗判定照常）
     comparable=true executed=true
✅ D1-g 非严格 true（"true"/1/对象）不生效
     strStatus="valid" numStatus="valid"

合计 8：PASS 8 / FAIL 0
```

## `node scripts/d2-selftest.mjs`

**用途**：D2 calendarRule 三态

**退出码**：`0`

```text
D2 专项验收：calendarRule 三态派生

✅ D2-a 显式 gregorian → 可比（未因状态派生被误拒）
     comparable=true reasons=[]
✅ D2-b 未提供 → 默认 gregorian 仍可比（行为不变）
     comparable=true
✅ D2-c 显式不支持值 → 不可比，且原因是 calendar_rule_mismatch
     comparable=false reasons=["calendar_rule_mismatch"]
✅ D2-d 不支持值不得回退成默认 gregorian（判定也不得照常 valid）
     comparable=false dec="valid"
✅ D2-e 不改变原本合法 gregorian 的判定结果
     explicitDec="valid" defaultDec="valid"

合计 5：PASS 5 / FAIL 0
```

## `node test/independent/rule-layer-R1R3.test.mjs`

**用途**：规则层独立测试（44 例）

**退出码**：`1`

```text
══════ 规则层质量校准 · 独立判据 R1/R2/R3 ══════
夹具指纹（expected 在首次运行前写入；指纹变化即说明期望被改过，须说明理由）
  rule-layer-R1.json  sha256=650a6536124b6525460c513ff1778a82b9616160fcfbd1be119209f496d01f5f
  rule-layer-R2.json  sha256=105521b9108b297b2e0cb5a454197cf6e682df9da57dc031252d36f13563036e
  rule-layer-R3.json  sha256=111ad38cb5c30917f50552f746e97c40ac4031301a7e8911be147097b3839896
  被检文件 core/claims.js  sha256=88489806c32b61a826f44b0ff336c8901f3b01cf82fb4202879c8c311766c2e8

══ R1 主体与行为方向 ══  用例 15｜通过 15｜失败 0｜断言 39/39 通过
  分类通过：正常 3/3｜边界 3/3｜易混 2/2｜反向 2/2｜缺失 3/3｜变异 2/2

【混淆矩阵①：期望方向 × 实得方向（仅 direction_metric=true 的用例）】
| 期望\实得 | same | opposite | missing | not_applicable | 行合计 |
|---|---|---|---|---|---|
| same | 4 | 0 | 0 | 0 | 4 |
| opposite | 0 | 2 | 0 | 0 | 2 |
| missing | 0 | 0 | 6 | 0 | 6 |
| not_applicable | 0 | 0 | 0 | 2 | 2 |
| 列合计 | 4 | 2 | 6 | 2 | 14 |

【混淆矩阵②：期望 decision_state × 实得（仅规范钉死状态的用例）】
| 期望\实得 | valid | irrelevant | uncertain | null | 其他 | 行合计 |
|---|---|---|---|---|---|---|
| valid | 4 | 0 | 0 | 0 | 0 | 4 |
| irrelevant | 0 | 3 | 0 | 0 | 0 | 3 |
| uncertain | 0 | 0 | 5 | 0 | 0 | 5 |
| 列合计 | 4 | 3 | 5 | 0 | 0 | 12 |

【指标】
  方向识别准确率            14/14 (100.0%)
  方向冲突误判率（缺失/相反 → 被判 valid）  0/8 (0.0%)
  参照：not_applicable 条目被判 valid（A-122 只要求不得给方向类结论，本项应高）  2/2 (100.0%)
  关键错误：反向当支持      0/3 (0.0%)

══ R2 否定与作用域 ══  用例 14｜通过 14｜失败 0｜断言 29/29 通过
  分类通过：正常 2/2｜边界 2/2｜易混 2/2｜反向 2/2｜缺失 3/3｜变异 3/3

【混淆矩阵：期望"是否应算反向片段" × 实得规则层判定（仅 scope_metric=true）】
| 期望\实得 | true | false | 行合计 |
|---|---|---|---|
| true | 7 | 0 | 7 |
| false | 0 | 5 | 5 |
| 列合计 | 7 | 5 | 12 |

【混淆矩阵：期望"是否反向证据" × 实得是否被判支持（valid）】
| 期望\实得 | valid(当支持) | not valid | 行合计 |
|---|---|---|---|
| true | 0 | 8 | 8 |
| false | 4 | 2 | 6 |
| 列合计 | 4 | 10 | 14 |

【指标】
  作用域准确率（该不该算反向）  12/12 (100.0%)
    其中"误判为反向"            0/5 (0.0%)
    其中"漏判反向"              0/7 (0.0%)
  关键错误率（把反向当支持）  0/8 (0.0%)

══ R3 来源与可评估性 ══  用例 15｜通过 14｜失败 1｜断言 56/58 通过
  分类通过：正常 2/2｜边界 3/3｜易混 2/2｜反向 2/2｜缺失 2/2｜变异 3/4

【混淆矩阵：期望来源/可评估性处置 × 实得】
| 期望\实得 | none | source_uncertain | not_evaluable | unavailable | 行合计 |
|---|---|---|---|---|---|
| none | 5 | 0 | 0 | 0 | 5 |
| source_uncertain | 0 | 3 | 0 | 0 | 3 |
| not_evaluable | 0 | 0 | 3 | 0 | 3 |
| unavailable | 0 | 0 | 0 | 3 | 3 |
| 列合计 | 5 | 3 | 3 | 3 | 14 |

【指标】（覆盖率**不作**单独指标；下列四项为人类要求的口径）
  ① 核验状态判断准确率        14/14 (100.0%)
  ② verified 被错误赋予率      0/5 (0.0%)   （分母=算法给出'来源通过'的条数）
  ③ unverified 被错误升级率    0/3 (0.0%)   （分母=应被标 source_uncertain 的条数）
  ④ not_evaluable 正确识别率   3/3 (100.0%)
  ⑤ 无词面痕迹却被标 source_uncertain  0/1 (0.0%)   （1.10.3 要求'存在词面痕迹'才用该码）

【观察项·不计入通过/失败】记录不可用的条目里，evaluation_status 被同时置为 not_evaluable 的比例  3/3 (100.0%)  ← R3-04:unavailable/not_evaluable, R3-05:unavailable/not_evaluable, R3-11:unavailable/not_evaluable
  说明：A-100 要求把"记录状态/正文可用性/来源可核验性"分开判断，A-149 要求三维分字段。上述条目正文可读、来源可核验，却与"无法形成可评估结果"共用同一 evaluation_status，属**待人类裁决的口径**，本判据不判红。

══════ 失败清单（2 条断言 / 1 条用例）══════
✗ [R3/变异] R3-14｜decision_state｜实际="valid" 期望="uncertain"
   rule_ref：A-100 情形③（正文可读但**内容完整性或事实身份无法确认** → uncertain，按具体原因记录）+ B-39（不得强行判 irrelevant）
✗ [R3/变异] R3-14｜禁止 decision_state ∈ ["valid"]｜实际="valid" 原因码=null
   rule_ref：A-100 情形③（正文可读但**内容完整性或事实身份无法确认** → uncertain，按具体原因记录）+ B-39（不得强行判 irrelevant）

══════ 合计 ══════
  R1：用例 15（通过 15 / 失败 0），断言 39/39
  R2：用例 14（通过 14 / 失败 0），断言 29/29
  R3：用例 15（通过 14 / 失败 1），断言 56/58
  合计：用例 44（通过 43 / 失败 1），断言 124/126
结果：43 通过 / 1 失败
```

## `node test/independent/reverse-evidence.test.mjs`

**用途**：反向证据测试

**退出码**：`0`

```text
═══ 覆盖表（人类 4 类 + 2 条生产验证 ↔ 断言 id）═══
 RV-1 程度/频率弱化直接修饰主张 → 不得 valid（含端到端三段）
     → RV-1a RV-1b RV-1c RV-1d RV-1e
 RV-2 不太 / 不怎么 / 几乎不 → 均不得 valid（含端到端）
     → RV-2a RV-2b RV-2c RV-2d RV-2e
 RV-3 否定的否定 → 不得判反向（含"应为 valid"支）
     → RV-3a RV-3b RV-3c RV-3d RV-3e
 RV-4 引用 / 假设 / 转述 → 不得判反向
     → RV-4a RV-4b RV-4c RV-4d RV-4e RV-4f
 RV-5 作用域不覆盖（主语不同）→ 不得因"很少"判反向
     → RV-5a RV-5b RV-5c RV-5d
 RV-6 支持与反向同时存在 → uncertain，不得 valid
     → RV-6a RV-6b RV-6c RV-6d
 RV-7 正向对照 → 必须 valid（防假绿）
     → RV-7a RV-7b
 RV-8 "难得"不得作为无条件否定标记
     → RV-8a RV-8b RV-8c RV-8d
 W-1 encode 侧三元组接线（静态 + 端到端）
     → W-1a W-1b W-1c W-1d W-1e
 W-2 scope_insufficient / source_uncertain 在真实链路可触发
     → W-2a W-2b W-2b2 W-2c W-2d W-2e
 W-3 缺参不得伪装
     → W-3a W-3b W-3c W-3d W-3e W-3f
 RV-9 表外否定等价类（并非/并未/谈不上/算不上）+ 作用域
     → RV-9a RV-9a2 RV-9b RV-9c RV-9d RV-9e RV-9f RV-9g RV-9h
 总坏 总坏哨兵：实现可用性探针（抛错即整体红）
     → REV-11

═══ 按类别统计 ═══
 判据自检（夹具标定/前置）：14 通过 / 0 失败
 实现缺失：0 通过 / 0 失败
 实现不符：60 通过 / 0 失败

═══ 能力边界 / 已知缺陷（判据不替实现定词表，只登记）═══
 · 【规则层·能力边界】否定/反向识别靠固定词表 + 片段切分，不做语义推理：**词表外的**程度否定仍可能被判 valid（人类未批准把任何具体词表写成设计规定，判据也不替实现定词表）。已纳入本组锁定的"表外"四类：并非 / 并未 / 谈不上 / 算不上（RV-9a～d 锁"不得 valid"，RV-9g 锁"机器确实开火"）；再往外的形态（如"难说算有耐心"）仍属词表盲区。
 · 【规则层·能力边界】"作用域是否覆盖"目前是**字符级首个主语命中**（我/他/她）的规则层判断，不做语义角色分析：「我妈很少做家务」「我很少催他」这类句子里主语仍是"我"，会被当成同一主体。RV-5 / RV-9e 只锁"主语不同不得判反向"，不锁语义级角色。
 · 【能力边界·待裁决】主语不同时**仍可能被判支持**：「我很有耐心」vs「他并非很有耐心」当前判 **valid**（ratio 0.75，因为"并非"只关掉反向、没有关掉支持），而同族的「他很少有耐心」判 uncertain。RV-9e/f 只锁"不得判成对'我'的反向"+"与'我'版本可区分"，**不锁**"必须是 uncertain"——人类未裁决"别人的否定/肯定陈述能否当我自己的证据"，故不写成红。
 · 【极性问题·未裁决】否定的否定判定是**极性无关**的：claim「我缺乏耐心」vs 证据「我并不缺乏耐心」当前判 **valid**（ratio 0.75）。对正向主张（"我很有耐心"）这是对的（RV-3）；对负向主张则等于把"并不缺乏"当成"支持缺乏"。人类本次只要求"不得错误判反向"，故未列为红，登记待裁决。
 · 【上下文粘性·未裁决】encode 每轮传入的新 context 会**覆盖**已存引用的 context（同一声称下早先的引用会被后来的 claimScope/contextCategory 改写）。是否应改为"只在缺省时写入"，人类未裁决；本组只在 W-1e/W-2b/W-2d 锁"maintain 能取回"，不锁"是否允许被后续轮次改写"。
 · 【阈值】lo / hi / minRatio 都是**实验占位参数**（未批准）：本组只用 > hi 作为"高相似度前置"的夹具标定，不把任何数值写成设计规定（±0.05 六点边界夹具在 batch6-tristate 的 3S-T0～T8）。
 · 【裁决 2 落地（2026-11-10 23:5x）】取消"否定优先"：**只有**反向、没有支持事实 → `irrelevant` + `ADVERSE_ONLY`（RV-1e / RV-2 / RV-9 的落点）；**同一证据内**支持+反向 → `uncertain` + `mixed_evidence`（RV-6）；**跨证据**同范围冲突才用 `unresolved_contradiction`（本轮实现无跨证据比对，缺口登记在 batch6-tristate 的 3S-H5/3S-H5t）。因此 `REVERSE_REASONS` 已把 `ADVERSE_ONLY` 并入"判反向"集合。

结果：74 通过 / 0 失败
```

## `node test/independent/cross-rule-K1K7.test.mjs`

**用途**：跨规则测试（已知 0/8）

**退出码**：`1`

```text
══════════════════════════════════════════════════════════════════════════════
C4 交叉判据 · K1–K7（13 条）  夹具=K1-K7.json
══════════════════════════════════════════════════════════════════════════════
夹具 sha256（运行前） = dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7
基线 sha256（任务书） = c8b439a1d9a52d3e5be7cd65579915325fed1c9b4331269157abd61f8a8c4467
夹具指纹核对：不一致 ✗（按红处理，不静默继续）
用例数 = 13（期望 13）

── 逐条结果（[绿]=可执行断言全通过 / [红]=有可执行断言不通过 / [阻]=无可执行断言） ──

[阻] K1-01  (K1/边界)  可执行断言 7 / blocked 断言 11
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ⊘ blocked 11 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (2×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺 claim 的 attribute=contradictory 字段（§一、1.11.2）

[红] K2-01  (K2/正常)  可执行断言 8 / blocked 断言 14
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K2-01-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §12.3 表行 1（本周 = [本周一 00:00:00.000, 下周一 00:00:00.000)）+ §11.4（周一起始 + 必须绑 timezone/calendar_rule）+ §13.2（calendar_rule = gregorian；周区间按当地日历边界，不得固定 168h）+ §13.1（周表达展开后 precision = date，不新增 week precision）+ §10.1 末条 + §一 半开端点规则 + §8.1③（相对时间三件套）+ §9.1（unknown → windowsComparable = false，不得进入矛盾检查）+ §13.10 · I-01 末条（无边界级 daypart 构造规则 → 该窗不可可靠归一化）+ §13.10 · I-02（precision / normalized / interval_constructible 三层分离）+ §9.7（端点不可靠 → counted = false）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
     ~ reason_status = "undefined_by_design"（夹具自述：该情形设计未给原因码，判据不发明新原因码）
     ⊘ blocked 14 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (2×) 缺 window_comparison.calendar_rule（§13.2）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 window_comparison.normalized（§8.1③）
        - (2×) 缺 window_comparison.basis（§9.2）
        - (2×) 缺"是否成为有效 evidence_ref"可观察量（§9.7）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

[红] K2-02  (K2/正常)  可执行断言 8 / blocked 断言 11
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K2-02-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §12.3 表行 2（上周 = [上周一 00:00:00.000, 本周一 00:00:00.000)）+ §12.3 末条（不得复用本周区间）+ §11.4（周一起始 + timezone/calendar_rule 绑定）+ §13.2（gregorian；当地日历边界）+ §13.1（周窗 precision = date）+ §8.1③ + §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1
     ~ reason_status = "undefined_by_design"（夹具自述：该情形设计未给原因码，判据不发明新原因码）
     ⊘ blocked 11 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (2×) 缺 window_comparison.calendar_rule（§13.2）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

[阻] K2-03  (K2/边界)  可执行断言 6 / blocked 断言 12
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ⊘ blocked 12 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (2×) 缺 window_comparison.calendar_rule（§13.2）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (2×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

[阻] K2-04  (K2/边界)  可执行断言 6 / blocked 断言 8
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ⊘ blocked 8 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (1×) 缺 window_comparison.calendar_rule（§13.2）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

[阻] K2-05  (K2/边界)  可执行断言 6 / blocked 断言 13
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ⊘ blocked 13 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (2×) 缺 window_comparison.calendar_rule（§13.2）
        - (2×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (2×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

[红] K2-06  (K2/正常)  可执行断言 8 / blocked 断言 13
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K2-06-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §13.2（新增 calendar_rule ∈ {gregorian, null}；本周/上周必须 gregorian；该字段是构造依据的记录）+ §11.4（必须绑定时区与日历规则）+ §12.3（周区间边界）+ §9.5（相对时间三件套；上个月暂不支持 → 不做『上个月』对撞）+ §13.1 + §13.3 + §8.1③ + §9.7；规范 v3 1.9.1 S2 / B-54
     ~ reason_status = "undefined_by_design"（夹具自述：该情形设计未给原因码，判据不发明新原因码）
     ⊘ blocked 13 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (2×) 缺 window_comparison.calendar_rule（§13.2）
        - (2×) 缺 window_comparison.timezone（§8.1③）
        - (2×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

[阻] K3-01  (K3/边界)  可执行断言 7 / blocked 断言 9
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ⊘ blocked 9 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 claim 的 attribute=contradictory 字段（§一、1.11.2）

[红] K3-02  (K3/对照)  可执行断言 7 / blocked 断言 8
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K3-02-expect:decision_state  期望="uncertain" 实际="irrelevant"  | design_ref=设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）
     ✗ C4-K1K7-K3-02-expect:reason  期望=null 实际="direction_conflict"  | design_ref=设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）
     ✗ C4-K1K7-K3-02-must_not:decision_state  禁止值命中：实际="irrelevant" 禁止=["valid","irrelevant"]  | design_ref=设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）
     ~ reason_status = "undefined_by_design"（夹具自述：该情形设计未给原因码，判据不发明新原因码）
     ⊘ blocked 8 条：
        - (1×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）
        - (1×) 缺 claim 的 attribute=contradictory 字段（§一、1.11.2）

[红] K4-01  (K4/正常)  可执行断言 8 / blocked 断言 9
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K4-01-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §13.1 表行 2（月窗 → date；跨度不决定精度）+ §8.1②（月份 = 该月完整区间；禁止人为缩小）+ §12.1 行 2（mixed）+ §13.3（left ↔ a、right ↔ b）+ §10.1（hour = 整小时半开区间）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1；residual R-month
     ~ reason_status = "undefined_by_design"（夹具自述：该情形设计未给原因码，判据不发明新原因码）
     ⊘ blocked 9 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

[红] K4-02  (K4/边界)  可执行断言 7 / blocked 断言 8
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K4-02-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
     ✗ C4-K1K7-K4-02-expect:reason  期望=null 实际="scope_insufficient"  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
     ✗ C4-K1K7-K4-02-expect:counted  期望=true 实际=false  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
     ✗ C4-K1K7-K4-02-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
     ✗ C4-K1K7-K4-02-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
     ✗ C4-K1K7-K4-02-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
     ⊘ blocked 8 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (1×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺 window_comparison.basis（§9.2）

[红] K6-01  (K6/对照)  可执行断言 7 / blocked 断言 8
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K6-01-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
     ✗ C4-K1K7-K6-01-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
     ✗ C4-K1K7-K6-01-expect:counted  期望=true 实际=false  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
     ✗ C4-K1K7-K6-01-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
     ✗ C4-K1K7-K6-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
     ✗ C4-K1K7-K6-01-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
     ⊘ blocked 8 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (1×) 缺 window_comparison.basis（§9.2）
        - (1×) 缺 window_comparison.timezone（§8.1③）

[红] K7-01  (K7/正常)  可执行断言 8 / blocked 断言 13
     不可承载输入（实现无字段）：claimScope.window, time.memoryWindow, content_integrity, reference_status, evaluation_status, evaluation_origin
     ✗ C4-K1K7-K7-01-expect:reason  期望=null 实际="scope_insufficient"  | design_ref=设计 §9.5（『昨天』支持范围；relative_time_basis 三件套）+ §8.1③（缺任一项 → normalized: false，normalized_relative 不可用）+ §13.2（calendar_rule = gregorian；不得默认填常量）+ §13.1（整日窗 → date；『昨天』的单位不得复制成 precision）+ §13.3 + §12.1 行 2 + §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
     ~ reason_status = "undefined_by_design"（夹具自述：该情形设计未给原因码，判据不发明新原因码）
     ⊘ blocked 13 条：
        - (2×) 缺 compareWindows / WINDOW_RELATION（设计 §8.1①、§9.1）
        - (2×) 缺 windowsComparable()（设计 §9.1）
        - (1×) 缺 window_comparison.precision{left,right,aggregate}（§11.1①、§12.1、§13.3）
        - (2×) 缺 window_comparison.basis（§9.2）
        - (2×) 缺 window_comparison.calendar_rule（§13.2）
        - (1×) 缺 window_comparison.timezone（§8.1③）
        - (2×) 缺 window_comparison.normalized（§8.1③）
        - (1×) 缺"窗口比较 → 矛盾检查"轨迹（§8.1④、§9.1）

══════════════════════════════════════════════════════════════════════════════
汇总（C4 口径：红优先；blocked 不算绿、也不算实现错）
══════════════════════════════════════════════════════════════════════════════
夹具 sha256（运行后） = dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7  ✗ 已变
用例总数            = 13
executable_pass     = 0
executable_fail     = 8
blocked_pending_implementation（无红但依赖不存在的能力 → 不可认证） = 5
skipped             = 0
not_applicable      = 0
断言层：total 230 / executed 93 / blocked 137 / 执行后不通过 20
经夹具 alternative_acceptable 接受的断言 = 0（contested 用例的第二读法，不是放宽）
完全可验证用例（0 条 blocked 断言）= 0

结构/指纹异常（按红处理）：
  ! 夹具指纹与基线不符：实际 dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7
  ! 夹具指纹（运行后）与基线不符：dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7

机器可读汇总：
```yaml
cross_rule_c4_K1K7:
  total_cases: 13
  executable_pass: 0
  executable_fail: 8
  blocked_pending_implementation: 5
  skipped: 0
  not_applicable: 0
  assertions_total: 230
  assertions_executed: 93
  assertions_blocked: 137
  assertions_failed: 20
  accepted_via_alternative: 0
  fully_verifiable_cases: 0
  fixture_sha256_before: dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7
  fixture_sha256_after: dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7
  fixture_sha256_unchanged: false
```
```
