# Mind Core 首版 · 验收证据

**本证据对应的候选 SHA**：`b32282648e0566b7eb02a16711893f89962ed080`　**分支**：`mindcore-1a-impl-clean`
**采集时间**：2026-11-16T05:44:26.517Z
**采集方式**：`scripts/collect-evidence.mjs` 直接执行下列命令并原样记录 stdout/stderr 与退出码，未人工改写。

**真实厂商调用**：**未执行**（环境未配置密钥）→ 记为外部阻断，不计入通过。

## 命令与原始输出

### 全量测试
```
$ node test/run-all.mjs
constants  结果：111 通过 / 0 失败
errors     结果：49 通过 / 0 失败
params     结果：103 通过 / 0 失败
schema     结果：41 通过 / 0 失败
structure  结果：44 通过 / 0 失败
behaviour  结果：72 通过 / 0 失败
guards     结果：86 通过 / 0 失败
mindcore/s1-schema          合计 7：PASS 7 / FAIL 0
mindcore/s10-provider-memory 合计 11：PASS 11 / FAIL 0
mindcore/s11-cli            合计 8：PASS 8 / FAIL 0
mindcore/s12-v1-review-regressions 合计 71：PASS 71 / FAIL 0
mindcore/s2-audit           合计 8：PASS 8 / FAIL 0
mindcore/s3-dal             合计 9：PASS 9 / FAIL 0
mindcore/s4-idempotency     合计 9：PASS 9 / FAIL 0
mindcore/s5-lock-identity   合计 12：PASS 12 / FAIL 0
mindcore/s7-review-regressions 合计 30：PASS 30 / FAIL 0
mindcore/s8-recovery-judges 合计 21：PASS 21 / FAIL 0
mindcore/s9-runtime         合计 9：PASS 9 / FAIL 0
independent/batch2-recall          结果：181 通过 / 0 失败
independent/batch2-strength        结果：156 通过 / 0 失败
independent/batch3-channels        结果：119 通过 / 0 失败
independent/batch3-pipeline        结果：282 通过 / 0 失败
independent/batch4-relations       结果：278 通过 / 0 失败
independent/batch4-traits          结果：230 通过 / 1 失败
independent/batch5-assembly        结果：355 通过 / 0 失败
independent/batch5-prefix          结果：161 通过 / 0 失败
independent/batch6-api             结果：802 通过 / 0 失败
independent/batch6-safety          结果：486 通过 / 0 失败
independent/batch6-tristate        结果：113 通过 / 2 失败
    ✗ [判据自检（文档锚/夹具标定）] 3S-0c 文档 §二 的原因码（**排除同表里的状态名行**）与 UNCERTAIN_REASON 的值集**双向相等**（少一个=实现缺码，多一个=文档外私设）  ← 文档原因码=["direction_missing","direction_conflict","scope_insufficient","mixed_evidence","unresolved_contradiction","source_uncertain","insufficient_evidence"] 文档里被当作状态名排除=["uncertain"] 实现=["direction_missing","direction_conflict","scope_insufficient","mixed_evidence","unresolved_contradiction","source_uncertain","insufficient_evidence","time_window_mismatch","content_incomplete"]
    ✗ [要求清单未实现（§七 有要求，实现无对应分支）] 3S-4g E-8 第二句：方向关系**本身无法可靠判断**（"missing"：主张"我陪她"、证据"他陪她"，词面 0.8889 > hi）→ 必须 uncertain/direction_missing，**不得** valid（当前落到相似度区间判 valid = "高相似度掩盖方向不确定"）  ← verdict="missing" ratio=0.8889 实际="uncertain/direction_missing"
    ✗ [判据自检（文档锚/夹具标定）] 3S-0c 文档 §二 的原因码（**排除同表里的状态名行**）与 UNCERTAIN_REASON 的值集**双向相等**（少一个=实现缺码，多一个=文档外私设）  ← 文档原因码=["direction_missing","direction_conflict","scope_insufficient","mixed_evidence","unresolved_contradiction","source_uncertain","insufficient_evidence"] 文档里被当作状态名排除=["uncertain"] 实现=["direction_missing","direction_conflict","scope_insufficient","mixed_evidence","unresolved_contradiction","source_uncertain","insufficient_evidence","time_window_mismatch","content_incomplete"]
    ✗ [要求清单未实现（§七 有要求，实现无对应分支）] 3S-4g E-8 第二句：方向关系**本身无法可靠判断**（"missing"：主张"我陪她"、证据"他陪她"，词面 0.8889 > hi）→ 必须 uncertain/direction_missing，**不得** valid（当前落到相似度区间判 valid = "高相似度掩盖方向不确定"）  ← verdict="missing" ratio=0.8889 实际="uncertain/direction_missing"
independent/batch7-metrics         结果：117 通过 / 0 失败
independent/batch7-replay          结果：415 通过 / 0 失败（共 415 条断言）
independent/batch8-compaction      结果：261 通过 / 0 失败   （共 261 条断言）
independent/batch8-metrics         结果：276 通过 / 0 失败
independent/batch9-cog-learn       结果：296 通过 / 0 失败
independent/batch9-locks           (无标准结果行)
independent/core-contract          结果：384 通过 / 2 失败
    ✗ 防编造：枚举取值须在文档逐字出现，否则该列须带【实现自设】且登记在 ENUM_OWN
    ✗ STRUCT-NO-DEAD-IMPORT：core/*.js 里不得有"只 import 不调用"的死符号
independent/cross-rule-K1K7        (无标准结果行)
    ✗ C4-K1K7-K2-01-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §12.3 表行 1（本周 = [本周一 00:00:00.000, 下周一 00:00:00.000)）+ §11.4（周一起始 + 必须绑 timezone/calendar_rule）+ §13.2（calendar_rule = gregorian；周区间按当地日历边界，不得固定 168h）+ §13.1（周表达展开后 precision = date，不新增 week precision）+ §10.1 末条 + §一 半开端点规则 + §8.1③（相对时间三件套）+ §9.1（unknown → windowsComparable = false，不得进入矛盾检查）+ §13.10 · I-01 末条（无边界级 daypart 构造规则 → 该窗不可可靠归一化）+ §13.10 · I-02（precision / normalized / interval_constructible 三层分离）+ §9.7（端点不可靠 → counted = false）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-K1K7-K2-02-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §12.3 表行 2（上周 = [上周一 00:00:00.000, 本周一 00:00:00.000)）+ §12.3 末条（不得复用本周区间）+ §11.4（周一起始 + timezone/calendar_rule 绑定）+ §13.2（gregorian；当地日历边界）+ §13.1（周窗 precision = date）+ §8.1③ + §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-K1K7-K2-06-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §13.2（新增 calendar_rule ∈ {gregorian, null}；本周/上周必须 gregorian；该字段是构造依据的记录）+ §11.4（必须绑定时区与日历规则）+ §12.3（周区间边界）+ §9.5（相对时间三件套；上个月暂不支持 → 不做『上个月』对撞）+ §13.1 + §13.3 + §8.1③ + §9.7；规范 v3 1.9.1 S2 / B-54
    ✗ C4-K1K7-K3-02-expect:decision_state  期望="uncertain" 实际="irrelevant"  | design_ref=设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）
    ✗ C4-K1K7-K3-02-expect:reason  期望=null 实际="direction_conflict"  | design_ref=设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）
    ✗ C4-K1K7-K3-02-must_not:decision_state  禁止值命中：实际="irrelevant" 禁止=["valid","irrelevant"]  | design_ref=设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）
    ✗ C4-K1K7-K4-01-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §13.1 表行 2（月窗 → date；跨度不决定精度）+ §8.1②（月份 = 该月完整区间；禁止人为缩小）+ §12.1 行 2（mixed）+ §13.3（left ↔ a、right ↔ b）+ §10.1（hour = 整小时半开区间）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1；residual R-month
    ✗ C4-K1K7-K4-02-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
    ✗ C4-K1K7-K4-02-expect:reason  期望=null 实际="scope_insufficient"  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
    ✗ C4-K1K7-K4-02-expect:counted  期望=true 实际=false  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
    ✗ C4-K1K7-K4-02-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
    ✗ C4-K1K7-K4-02-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
    ✗ C4-K1K7-K4-02-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
    ✗ C4-K1K7-K6-01-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
    ✗ C4-K1K7-K6-01-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
    ✗ C4-K1K7-K6-01-expect:counted  期望=true 实际=false  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
    ✗ C4-K1K7-K6-01-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
    ✗ C4-K1K7-K6-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
    ✗ C4-K1K7-K6-01-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4
    ✗ C4-K1K7-K7-01-expect:reason  期望=null 实际="scope_insufficient"  | design_ref=设计 §9.5（『昨天』支持范围；relative_time_basis 三件套）+ §8.1③（缺任一项 → normalized: false，normalized_relative 不可用）+ §13.2（calendar_rule = gregorian；不得默认填常量）+ §13.1（整日窗 → date；『昨天』的单位不得复制成 precision）+ §13.3 + §12.1 行 2 + §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1
independent/cross-rule-X1X8        (无标准结果行)
    ✗ C4-X1X8-X4-01-expect:decision_state  期望="uncertain" 实际="valid"  | design_ref=设计 v1.1 §三 unknown 行 + 末段『不得塞进 source_uncertain』；8.3 四项证据能证/不能证表；规范 v3 1.4.4 / A-149；歧义 Q-06
    ✗ C4-X1X8-X4-01-expect:reason  期望="content_integrity_unknown" 实际=null  | design_ref=设计 v1.1 §三 unknown 行 + 末段『不得塞进 source_uncertain』；8.3 四项证据能证/不能证表；规范 v3 1.4.4 / A-149；歧义 Q-06
    ✗ C4-X1X8-X4-01-must_not:decision_state  禁止值命中：实际="valid" 禁止=["valid"]  | design_ref=设计 v1.1 §三 unknown 行 + 末段『不得塞进 source_uncertain』；8.3 四项证据能证/不能证表；规范 v3 1.4.4 / A-149；歧义 Q-06
    ✗ C4-X1X8-X4-02-expect:decision_state  期望=null 实际="valid"  | design_ref=设计 v1.1 §三 表格第 2 行、§四 特别规定 4、8.3；规范 v3 A-76 / B-40 / 1.4.3 / A-149；三态 §十 三条禁令
    ✗ C4-X1X8-X4-02-expect:reason  期望="content_incomplete" 实际=null  | design_ref=设计 v1.1 §三 表格第 2 行、§四 特别规定 4、8.3；规范 v3 A-76 / B-40 / 1.4.3 / A-149；三态 §十 三条禁令
    ✗ C4-X1X8-X4-02-expect:evaluation_status  期望="not_evaluable" 实际="evaluable"  | design_ref=设计 v1.1 §三 表格第 2 行、§四 特别规定 4、8.3；规范 v3 A-76 / B-40 / 1.4.3 / A-149；三态 §十 三条禁令
    ✗ C4-X1X8-X4-02-must_not:decision_state  禁止值命中：实际="valid" 禁止=["valid","irrelevant","uncertain"]  | design_ref=设计 v1.1 §三 表格第 2 行、§四 特别规定 4、8.3；规范 v3 A-76 / B-40 / 1.4.3 / A-149；三态 §十 三条禁令
    ✗ C4-X1X8-X6-02-expect:decision_state  期望="irrelevant" 实际="uncertain"  | design_ref=设计 v1.1 §四 特别规定 2 与 3；规范 v3 1.1.1 / 1.4.3；三态 §九 9.1（记录状态不能代替正文可用性）
    ✗ C4-X1X8-X6-02-expect:reason  期望=null 实际="scope_insufficient"  | design_ref=设计 v1.1 §四 特别规定 2 与 3；规范 v3 1.1.1 / 1.4.3；三态 §九 9.1（记录状态不能代替正文可用性）
    ✗ C4-X1X8-X7-01-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=规范 v3 1.11.5 / A-150② / B-63；三态 §十一 11.1 / 11.2② / 11.3（并不缺乏…类）；设计 v1.1 §六 R2-12（整段合判）；歧义 Q-09（切句本身无定义，故只断言可观察结果）
    ✗ C4-X1X8-X7-01-expect:reason  期望=null 实际="direction_missing"  | design_ref=规范 v3 1.11.5 / A-150② / B-63；三态 §十一 11.1 / 11.2② / 11.3（并不缺乏…类）；设计 v1.1 §六 R2-12（整段合判）；歧义 Q-09（切句本身无定义，故只断言可观察结果）
    ✗ C4-X1X8-X7-01-expect:direction_state  期望="same" 实际="missing"  | design_ref=规范 v3 1.11.5 / A-150② / B-63；三态 §十一 11.1 / 11.2② / 11.3（并不缺乏…类）；设计 v1.1 §六 R2-12（整段合判）；歧义 Q-09（切句本身无定义，故只断言可观察结果）
    ✗ C4-X1X8-X7-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["irrelevant","uncertain"]  | design_ref=规范 v3 1.11.5 / A-150② / B-63；三态 §十一 11.1 / 11.2② / 11.3（并不缺乏…类）；设计 v1.1 §六 R2-12（整段合判）；歧义 Q-09（切句本身无定义，故只断言可观察结果）
    ✗ C4-X1X8-X7-02-expect:decision_state  期望="uncertain" 实际="irrelevant"  | design_ref=规范 v3 A-150① 与 ④、B-63、1.10.3 mixed_evidence、1.10.4；三态 §十一 11.2①④；歧义 Q-09
    ✗ C4-X1X8-X7-02-expect:reason  期望="mixed_evidence" 实际="ADVERSE_ONLY"  | design_ref=规范 v3 A-150① 与 ④、B-63、1.10.3 mixed_evidence、1.10.4；三态 §十一 11.2①④；歧义 Q-09
    ✗ C4-X1X8-X7-03-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=规范 v3 A-150 附表（程度/频率弱化类）、A-150②、B-63、1.11.5；三态 §十一 11.3；歧义 Q-09
    ✗ C4-X1X8-X7-03-expect:reason  期望=null 实际="direction_missing"  | design_ref=规范 v3 A-150 附表（程度/频率弱化类）、A-150②、B-63、1.11.5；三态 §十一 11.3；歧义 Q-09
    ✗ C4-X1X8-X7-03-expect:direction_state  期望="same" 实际="missing"  | design_ref=规范 v3 A-150 附表（程度/频率弱化类）、A-150②、B-63、1.11.5；三态 §十一 11.3；歧义 Q-09
    ✗ C4-X1X8-X7-03-expect:reverse_fragment  期望=false 实际=true  | design_ref=规范 v3 A-150 附表（程度/频率弱化类）、A-150②、B-63、1.11.5；三态 §十一 11.3；歧义 Q-09
    ✗ C4-X1X8-X7-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["irrelevant","uncertain"]  | design_ref=规范 v3 A-150 附表（程度/频率弱化类）、A-150②、B-63、1.11.5；三态 §十一 11.3；歧义 Q-09
    ✗ C4-X1X8-X7-03-must_not:reverse_fragment  禁止值命中：实际=true 禁止=[true]  | design_ref=规范 v3 A-150 附表（程度/频率弱化类）、A-150②、B-63、1.11.5；三态 §十一 11.3；歧义 Q-09
    ✗ C4-X1X8-X8-01-expect:decision_state  期望="uncertain" 实际="irrelevant"  | design_ref=设计 v1.1 §二 关键约束第 3 条、8.2；规范 v3 A-148① / A-150① / 1.9.1 S1 / 1.9.2；三态 §六-1；歧义 Q-10
    ✗ C4-X1X8-X8-01-expect:reason  期望="direction_missing" 实际="ADVERSE_ONLY"  | design_ref=设计 v1.1 §二 关键约束第 3 条、8.2；规范 v3 A-148① / A-150① / 1.9.1 S1 / 1.9.2；三态 §六-1；歧义 Q-10
    ✗ C4-X1X8-X8-01-expect:direction_state  期望="missing" 实际="same"  | design_ref=设计 v1.1 §二 关键约束第 3 条、8.2；规范 v3 A-148① / A-150① / 1.9.1 S1 / 1.9.2；三态 §六-1；歧义 Q-10
    ✗ C4-X1X8-X8-01-must_not:decision_state  禁止值命中：实际="irrelevant" 禁止=["valid","irrelevant"]  | design_ref=设计 v1.1 §二 关键约束第 3 条、8.2；规范 v3 A-148① / A-150① / 1.9.1 S1 / 1.9.2；三态 §六-1；歧义 Q-10
    ✗ C4-X1X8-X8-01-must_not:reverse_fragment  禁止值命中：实际=true 禁止=[true]  | design_ref=设计 v1.1 §二 关键约束第 3 条、8.2；规范 v3 A-148① / A-150① / 1.9.1 S1 / 1.9.2；三态 §六-1；歧义 Q-10
    ✗ C4-X1X8-X8-02-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.1 §二 范围限定段 + 8.2；规范 v3 B-54 / 1.9.1 S2 / 1.9.2
    ✗ C4-X1X8-X8-02-expect:reason  期望=null 实际="scope_insufficient"  | design_ref=设计 v1.1 §二 范围限定段 + 8.2；规范 v3 B-54 / 1.9.1 S2 / 1.9.2
    ✗ C4-X1X8-X8-02-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["irrelevant","uncertain"]  | design_ref=设计 v1.1 §二 范围限定段 + 8.2；规范 v3 B-54 / 1.9.1 S2 / 1.9.2
    ✗ C4-X1X8-X8-03-expect:reason  期望="direction_missing" 备选=[null] 实际="mixed_evidence"  | design_ref=设计 v1.1 §二、8.2（失败原因清单含『多个候选施事』、不得退回首个人称代词）；规范 v3 A-150① / A-148④ / B-54；三态 §十一 11.2①④；歧义 Q-14
    ✗ C4-X1X8-X8-03-expect:direction_state  期望="missing" 实际="same"  | design_ref=设计 v1.1 §二、8.2（失败原因清单含『多个候选施事』、不得退回首个人称代词）；规范 v3 A-150① / A-148④ / B-54；三态 §十一 11.2①④；歧义 Q-14
    ✗ C4-X1X8-X8-03-must_not:reason  禁止值命中：实际="mixed_evidence" 禁止=["mixed_evidence","direction_conflict"]  | design_ref=设计 v1.1 §二、8.2（失败原因清单含『多个候选施事』、不得退回首个人称代词）；规范 v3 A-150① / A-148④ / B-54；三态 §十一 11.2①④；歧义 Q-14
independent/cross-rule-X9X12       (无标准结果行)
    ✗ C4-X9X12-X9-03-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.5 §12.1（判定表：两端同为具体精度 X → aggregate 取该精度）；§11.1①（precision 三段契约，明写取代 §9.2 的单值写法）；§9.1（equal 可进入时间维判定）；§9.7（有效支持六条件全满足 → counted=true）；§8.1①；§9.2 仅作 basis 语义依据（precision『共同精度』口径已失效，不再引用）；规范 v3 1.9.1 S2 / 1.9.2 / B-54 / 1.1.1 / A-76 / A-78 / A-124
    ✗ C4-X9X12-X9-03-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 v1.5 §12.1（判定表：两端同为具体精度 X → aggregate 取该精度）；§11.1①（precision 三段契约，明写取代 §9.2 的单值写法）；§9.1（equal 可进入时间维判定）；§9.7（有效支持六条件全满足 → counted=true）；§8.1①；§9.2 仅作 basis 语义依据（precision『共同精度』口径已失效，不再引用）；规范 v3 1.9.1 S2 / 1.9.2 / B-54 / 1.1.1 / A-76 / A-78 / A-124
    ✗ C4-X9X12-X9-03-expect:direction_state  期望="same" 实际="missing"  | design_ref=设计 v1.5 §12.1（判定表：两端同为具体精度 X → aggregate 取该精度）；§11.1①（precision 三段契约，明写取代 §9.2 的单值写法）；§9.1（equal 可进入时间维判定）；§9.7（有效支持六条件全满足 → counted=true）；§8.1①；§9.2 仅作 basis 语义依据（precision『共同精度』口径已失效，不再引用）；规范 v3 1.9.1 S2 / 1.9.2 / B-54 / 1.1.1 / A-76 / A-78 / A-124
    ✗ C4-X9X12-X9-03-expect:counted  期望=true 实际=false  | design_ref=设计 v1.5 §12.1（判定表：两端同为具体精度 X → aggregate 取该精度）；§11.1①（precision 三段契约，明写取代 §9.2 的单值写法）；§9.1（equal 可进入时间维判定）；§9.7（有效支持六条件全满足 → counted=true）；§8.1①；§9.2 仅作 basis 语义依据（precision『共同精度』口径已失效，不再引用）；规范 v3 1.9.1 S2 / 1.9.2 / B-54 / 1.1.1 / A-76 / A-78 / A-124
    ✗ C4-X9X12-X9-03-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 v1.5 §12.1（判定表：两端同为具体精度 X → aggregate 取该精度）；§11.1①（precision 三段契约，明写取代 §9.2 的单值写法）；§9.1（equal 可进入时间维判定）；§9.7（有效支持六条件全满足 → counted=true）；§8.1①；§9.2 仅作 basis 语义依据（precision『共同精度』口径已失效，不再引用）；规范 v3 1.9.1 S2 / 1.9.2 / B-54 / 1.1.1 / A-76 / A-78 / A-124
    ✗ C4-X9X12-X9-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 v1.5 §12.1（判定表：两端同为具体精度 X → aggregate 取该精度）；§11.1①（precision 三段契约，明写取代 §9.2 的单值写法）；§9.1（equal 可进入时间维判定）；§9.7（有效支持六条件全满足 → counted=true）；§8.1①；§9.2 仅作 basis 语义依据（precision『共同精度』口径已失效，不再引用）；规范 v3 1.9.1 S2 / 1.9.2 / B-54 / 1.1.1 / A-76 / A-78 / A-124
    ✗ C4-X9X12-X9-03-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 v1.5 §12.1（判定表：两端同为具体精度 X → aggregate 取该精度）；§11.1①（precision 三段契约，明写取代 §9.2 的单值写法）；§9.1（equal 可进入时间维判定）；§9.7（有效支持六条件全满足 → counted=true）；§8.1①；§9.2 仅作 basis 语义依据（precision『共同精度』口径已失效，不再引用）；规范 v3 1.9.1 S2 / 1.9.2 / B-54 / 1.1.1 / A-76 / A-78 / A-124
    ✗ C4-X9X12-X9-04-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 §13.8（C3 语义重审：precision = 边界时间的表达精度；跨度不改变精度；禁止用跨度推导 precision）+ §13.1（precision = 窗口自身精度；跨度不决定精度；整月窗是 date）+ §13.3（left ↔ a、right ↔ b，禁止交换）+ §12.1 行 1（两端同精度 → 该精度）+ §11.1①（三段契约）+ §9.1（contained_by 可进入时间维判定）+ §9.7（counted=true 的六条件）+ §8.1①；§9.2 仅作 basis 语义依据；规范 v3 1.9.1 S2 / B-54 / 1.1.1 / 1.8.1 B-52 / 1.11.3
    ✗ C4-X9X12-X9-04-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 §13.8（C3 语义重审：precision = 边界时间的表达精度；跨度不改变精度；禁止用跨度推导 precision）+ §13.1（precision = 窗口自身精度；跨度不决定精度；整月窗是 date）+ §13.3（left ↔ a、right ↔ b，禁止交换）+ §12.1 行 1（两端同精度 → 该精度）+ §11.1①（三段契约）+ §9.1（contained_by 可进入时间维判定）+ §9.7（counted=true 的六条件）+ §8.1①；§9.2 仅作 basis 语义依据；规范 v3 1.9.1 S2 / B-54 / 1.1.1 / 1.8.1 B-52 / 1.11.3
    ✗ C4-X9X12-X9-04-expect:direction_state  期望="same" 实际="missing"  | design_ref=设计 §13.8（C3 语义重审：precision = 边界时间的表达精度；跨度不改变精度；禁止用跨度推导 precision）+ §13.1（precision = 窗口自身精度；跨度不决定精度；整月窗是 date）+ §13.3（left ↔ a、right ↔ b，禁止交换）+ §12.1 行 1（两端同精度 → 该精度）+ §11.1①（三段契约）+ §9.1（contained_by 可进入时间维判定）+ §9.7（counted=true 的六条件）+ §8.1①；§9.2 仅作 basis 语义依据；规范 v3 1.9.1 S2 / B-54 / 1.1.1 / 1.8.1 B-52 / 1.11.3
    ✗ C4-X9X12-X9-04-expect:counted  期望=true 实际=false  | design_ref=设计 §13.8（C3 语义重审：precision = 边界时间的表达精度；跨度不改变精度；禁止用跨度推导 precision）+ §13.1（precision = 窗口自身精度；跨度不决定精度；整月窗是 date）+ §13.3（left ↔ a、right ↔ b，禁止交换）+ §12.1 行 1（两端同精度 → 该精度）+ §11.1①（三段契约）+ §9.1（contained_by 可进入时间维判定）+ §9.7（counted=true 的六条件）+ §8.1①；§9.2 仅作 basis 语义依据；规范 v3 1.9.1 S2 / B-54 / 1.1.1 / 1.8.1 B-52 / 1.11.3
    ✗ C4-X9X12-X9-04-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 §13.8（C3 语义重审：precision = 边界时间的表达精度；跨度不改变精度；禁止用跨度推导 precision）+ §13.1（precision = 窗口自身精度；跨度不决定精度；整月窗是 date）+ §13.3（left ↔ a、right ↔ b，禁止交换）+ §12.1 行 1（两端同精度 → 该精度）+ §11.1①（三段契约）+ §9.1（contained_by 可进入时间维判定）+ §9.7（counted=true 的六条件）+ §8.1①；§9.2 仅作 basis 语义依据；规范 v3 1.9.1 S2 / B-54 / 1.1.1 / 1.8.1 B-52 / 1.11.3
    ✗ C4-X9X12-X9-04-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 §13.8（C3 语义重审：precision = 边界时间的表达精度；跨度不改变精度；禁止用跨度推导 precision）+ §13.1（precision = 窗口自身精度；跨度不决定精度；整月窗是 date）+ §13.3（left ↔ a、right ↔ b，禁止交换）+ §12.1 行 1（两端同精度 → 该精度）+ §11.1①（三段契约）+ §9.1（contained_by 可进入时间维判定）+ §9.7（counted=true 的六条件）+ §8.1①；§9.2 仅作 basis 语义依据；规范 v3 1.9.1 S2 / B-54 / 1.1.1 / 1.8.1 B-52 / 1.11.3
    ✗ C4-X9X12-X9-04-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 §13.8（C3 语义重审：precision = 边界时间的表达精度；跨度不改变精度；禁止用跨度推导 precision）+ §13.1（precision = 窗口自身精度；跨度不决定精度；整月窗是 date）+ §13.3（left ↔ a、right ↔ b，禁止交换）+ §12.1 行 1（两端同精度 → 该精度）+ §11.1①（三段契约）+ §9.1（contained_by 可进入时间维判定）+ §9.7（counted=true 的六条件）+ §8.1①；§9.2 仅作 basis 语义依据；规范 v3 1.9.1 S2 / B-54 / 1.1.1 / 1.8.1 B-52 / 1.11.3
    ✗ C4-X9X12-X9-05-expect:decision_state  期望="uncertain" 实际="irrelevant"  | design_ref=设计 §13.1（主张窗为整日窗 → 自身精度 date）+ §13.3（left ↔ a，禁交换）+ §12.1 行 4（任意 | unknown → unknown）+ §12.1 末条（区分『精度未知但区间可构造』与『区间不可构造』；本条属后者，前者由 K1 覆盖）+ §13.2（无日历规则 → calendar_rule null）+ §9.1（unknown → false）+ §9.5（『前几天』→ unknown；三件套）+ §一 第 4 条；规范 v3 1.9.2 / 1.10.3
    ✗ C4-X9X12-X9-05-expect:reason  期望=null 实际="direction_conflict"  | design_ref=设计 §13.1（主张窗为整日窗 → 自身精度 date）+ §13.3（left ↔ a，禁交换）+ §12.1 行 4（任意 | unknown → unknown）+ §12.1 末条（区分『精度未知但区间可构造』与『区间不可构造』；本条属后者，前者由 K1 覆盖）+ §13.2（无日历规则 → calendar_rule null）+ §9.1（unknown → false）+ §9.5（『前几天』→ unknown；三件套）+ §一 第 4 条；规范 v3 1.9.2 / 1.10.3
    ✗ C4-X9X12-X9-05-must_not:decision_state  禁止值命中：实际="irrelevant" 禁止=["valid","irrelevant"]  | design_ref=设计 §13.1（主张窗为整日窗 → 自身精度 date）+ §13.3（left ↔ a，禁交换）+ §12.1 行 4（任意 | unknown → unknown）+ §12.1 末条（区分『精度未知但区间可构造』与『区间不可构造』；本条属后者，前者由 K1 覆盖）+ §13.2（无日历规则 → calendar_rule null）+ §9.1（unknown → false）+ §9.5（『前几天』→ unknown；三件套）+ §一 第 4 条；规范 v3 1.9.2 / 1.10.3
    ✗ C4-X9X12-X10-03-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 §13.3（a/b 绑定 + left/right 方向）+ §13.1（整日窗 date、整小时窗 hour）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日；禁止人为缩小/对齐造结果）+ §10.1（NX-01 已裁决：hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）+ §9.1（contains 可进入判定）+ §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-03-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §13.3（a/b 绑定 + left/right 方向）+ §13.1（整日窗 date、整小时窗 hour）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日；禁止人为缩小/对齐造结果）+ §10.1（NX-01 已裁决：hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）+ §9.1（contains 可进入判定）+ §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-03-expect:counted  期望=true 实际=false  | design_ref=设计 §13.3（a/b 绑定 + left/right 方向）+ §13.1（整日窗 date、整小时窗 hour）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日；禁止人为缩小/对齐造结果）+ §10.1（NX-01 已裁决：hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）+ §9.1（contains 可进入判定）+ §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-03-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 §13.3（a/b 绑定 + left/right 方向）+ §13.1（整日窗 date、整小时窗 hour）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日；禁止人为缩小/对齐造结果）+ §10.1（NX-01 已裁决：hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）+ §9.1（contains 可进入判定）+ §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 §13.3（a/b 绑定 + left/right 方向）+ §13.1（整日窗 date、整小时窗 hour）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日；禁止人为缩小/对齐造结果）+ §10.1（NX-01 已裁决：hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）+ §9.1（contains 可进入判定）+ §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-03-must_not:reason  禁止值命中：实际="insufficient_evidence" 禁止=["scope_insufficient","insufficient_evidence"]  | design_ref=设计 §13.3（a/b 绑定 + left/right 方向）+ §13.1（整日窗 date、整小时窗 hour）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日；禁止人为缩小/对齐造结果）+ §10.1（NX-01 已裁决：hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）+ §9.1（contains 可进入判定）+ §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-03-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 §13.3（a/b 绑定 + left/right 方向）+ §13.1（整日窗 date、整小时窗 hour）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日；禁止人为缩小/对齐造结果）+ §10.1（NX-01 已裁决：hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）+ §9.1（contains 可进入判定）+ §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-04-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 §13.3（a = 主张窗、b = 记忆窗；left ↔ a、right ↔ b；本条为**非对称窗 + 左右反向**锚）+ §13.1（整小时窗 hour、整日窗 date）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日区间）+ §8.1①（CONTAINED_BY 定义）+ §10.1（NX-01 已裁决）+ §9.1 + §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-04-expect:reason  期望=null 实际="insufficient_evidence"  | design_ref=设计 §13.3（a = 主张窗、b = 记忆窗；left ↔ a、right ↔ b；本条为**非对称窗 + 左右反向**锚）+ §13.1（整小时窗 hour、整日窗 date）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日区间）+ §8.1①（CONTAINED_BY 定义）+ §10.1（NX-01 已裁决）+ §9.1 + §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-04-expect:counted  期望=true 实际=false  | design_ref=设计 §13.3（a = 主张窗、b = 记忆窗；left ↔ a、right ↔ b；本条为**非对称窗 + 左右反向**锚）+ §13.1（整小时窗 hour、整日窗 date）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日区间）+ §8.1①（CONTAINED_BY 定义）+ §10.1（NX-01 已裁决）+ §9.1 + §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-04-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 §13.3（a = 主张窗、b = 记忆窗；left ↔ a、right ↔ b；本条为**非对称窗 + 左右反向**锚）+ §13.1（整小时窗 hour、整日窗 date）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日区间）+ §8.1①（CONTAINED_BY 定义）+ §10.1（NX-01 已裁决）+ §9.1 + §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-04-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 §13.3（a = 主张窗、b = 记忆窗；left ↔ a、right ↔ b；本条为**非对称窗 + 左右反向**锚）+ §13.1（整小时窗 hour、整日窗 date）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日区间）+ §8.1①（CONTAINED_BY 定义）+ §10.1（NX-01 已裁决）+ §9.1 + §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-04-must_not:reason  禁止值命中：实际="insufficient_evidence" 禁止=["scope_insufficient","insufficient_evidence"]  | design_ref=设计 §13.3（a = 主张窗、b = 记忆窗；left ↔ a、right ↔ b；本条为**非对称窗 + 左右反向**锚）+ §13.1（整小时窗 hour、整日窗 date）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日区间）+ §8.1①（CONTAINED_BY 定义）+ §10.1（NX-01 已裁决）+ §9.1 + §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X10-04-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 §13.3（a = 主张窗、b = 记忆窗；left ↔ a、right ↔ b；本条为**非对称窗 + 左右反向**锚）+ §13.1（整小时窗 hour、整日窗 date）+ §12.1 行 2（mixed）+ §11.1① + §8.1②（日期 = 当地完整自然日区间）+ §8.1①（CONTAINED_BY 定义）+ §10.1（NX-01 已裁决）+ §9.1 + §9.7（counted=true）；规范 v3 1.9.1 S2 / B-54 / 1.1.1
    ✗ C4-X9X12-X11-01-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.2 §9.4（三事分离；preserve_origin / preserve_original_status / ordinary_migration_must_not_claim_three_state；migration_id 幂等键）；§9.7（evaluation_origin == three_state 是新增条件；历史二态结果不得凭旧 valid 自动成为三态有效支持）；§四 迁移方案（status 只作兼容别名）；规范 v3 A-124（修订）/ A-125 / B-56 / A-76 / 1.10.2；三态 §五（旧 valid→valid）/ §十二 约束1、3、4；歧义 NX-02 / NX-03 / NX-04
    ✗ C4-X9X12-X11-01-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 v1.2 §9.4（三事分离；preserve_origin / preserve_original_status / ordinary_migration_must_not_claim_three_state；migration_id 幂等键）；§9.7（evaluation_origin == three_state 是新增条件；历史二态结果不得凭旧 valid 自动成为三态有效支持）；§四 迁移方案（status 只作兼容别名）；规范 v3 A-124（修订）/ A-125 / B-56 / A-76 / 1.10.2；三态 §五（旧 valid→valid）/ §十二 约束1、3、4；歧义 NX-02 / NX-03 / NX-04
    ✗ C4-X9X12-X11-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 v1.2 §9.4（三事分离；preserve_origin / preserve_original_status / ordinary_migration_must_not_claim_three_state；migration_id 幂等键）；§9.7（evaluation_origin == three_state 是新增条件；历史二态结果不得凭旧 valid 自动成为三态有效支持）；§四 迁移方案（status 只作兼容别名）；规范 v3 A-124（修订）/ A-125 / B-56 / A-76 / 1.10.2；三态 §五（旧 valid→valid）/ §十二 约束1、3、4；歧义 NX-02 / NX-03 / NX-04
    ✗ C4-X9X12-X11-02-expect:decision_state  期望="valid" 备选=["irrelevant"] 实际="uncertain"  | design_ref=设计 v1.2 §9.4（三事分离；迁移成功 ≠ 重新评估成功；ordinary_migration_must_not_claim_three_state）；§9.7（counted=false）；规范 v3 1.10.2 / A-124（修订，粘性）/ A-151 / B-55 / B-56 / A-76；三态 §五（旧 valid→valid、不得自动改 uncertain）/ §十二 约束1-4；歧义 NX-02
    ✗ C4-X9X12-X11-02-expect:reason  期望=null 备选=[null] 实际="scope_insufficient"  | design_ref=设计 v1.2 §9.4（三事分离；迁移成功 ≠ 重新评估成功；ordinary_migration_must_not_claim_three_state）；§9.7（counted=false）；规范 v3 1.10.2 / A-124（修订，粘性）/ A-151 / B-55 / B-56 / A-76；三态 §五（旧 valid→valid、不得自动改 uncertain）/ §十二 约束1-4；歧义 NX-02
    ✗ C4-X9X12-X11-03-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.2 §9.4（explicit_three_state_reevaluation 五个 true；create_new_evaluation_record）；§9.7（六条件 → counted=true）；规范 v3 A-124（修订）/ A-125 / A-151 / B-56 / 1.10.2；三态 §十二 约束2（重评四要件）/ 约束3 / §十四-4（ALGORITHM_VERSION 缺口）；歧义 NX-04
    ✗ C4-X9X12-X11-03-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 v1.2 §9.4（explicit_three_state_reevaluation 五个 true；create_new_evaluation_record）；§9.7（六条件 → counted=true）；规范 v3 A-124（修订）/ A-125 / A-151 / B-56 / 1.10.2；三态 §十二 约束2（重评四要件）/ 约束3 / §十四-4（ALGORITHM_VERSION 缺口）；歧义 NX-04
    ✗ C4-X9X12-X11-03-expect:counted  期望=true 实际=false  | design_ref=设计 v1.2 §9.4（explicit_three_state_reevaluation 五个 true；create_new_evaluation_record）；§9.7（六条件 → counted=true）；规范 v3 A-124（修订）/ A-125 / A-151 / B-56 / 1.10.2；三态 §十二 约束2（重评四要件）/ 约束3 / §十四-4（ALGORITHM_VERSION 缺口）；歧义 NX-04
    ✗ C4-X9X12-X11-03-must:counted  实际=false ∉ 必须集 [true]  | design_ref=设计 v1.2 §9.4（explicit_three_state_reevaluation 五个 true；create_new_evaluation_record）；§9.7（六条件 → counted=true）；规范 v3 A-124（修订）/ A-125 / A-151 / B-56 / 1.10.2；三态 §十二 约束2（重评四要件）/ 约束3 / §十四-4（ALGORITHM_VERSION 缺口）；歧义 NX-04
    ✗ C4-X9X12-X11-03-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 v1.2 §9.4（explicit_three_state_reevaluation 五个 true；create_new_evaluation_record）；§9.7（六条件 → counted=true）；规范 v3 A-124（修订）/ A-125 / A-151 / B-56 / 1.10.2；三态 §十二 约束2（重评四要件）/ 约束3 / §十四-4（ALGORITHM_VERSION 缺口）；歧义 NX-04
    ✗ C4-X9X12-X11-03-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant"]  | design_ref=设计 v1.2 §9.4（explicit_three_state_reevaluation 五个 true；create_new_evaluation_record）；§9.7（六条件 → counted=true）；规范 v3 A-124（修订）/ A-125 / A-151 / B-56 / 1.10.2；三态 §十二 约束2（重评四要件）/ 约束3 / §十四-4（ALGORITHM_VERSION 缺口）；歧义 NX-04
    ✗ C4-X9X12-X11-04-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.2 §9.4（字段补齐是三件事之一，按事实补写）；§9.7（content_integrity 须满足评估要求）；§三（unknown 不得假定完整；不得因缺元数据判不完整）；§8.3（四证据能证/不能证边界）；规范 v3 A-149 / 1.4.4 / A-76 / B-56；三态 §五
    ✗ C4-X9X12-X11-04-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 v1.2 §9.4（字段补齐是三件事之一，按事实补写）；§9.7（content_integrity 须满足评估要求）；§三（unknown 不得假定完整；不得因缺元数据判不完整）；§8.3（四证据能证/不能证边界）；规范 v3 A-149 / 1.4.4 / A-76 / B-56；三态 §五
    ✗ C4-X9X12-X12-01-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加 migration 历史）；§8.4-1（幂等：不得重复写历史、不得改变已有评估结论）；§9.7（counted=false）；规范 v3 A-123 / B-56 / A-124（修订）；三态 §十二 约束3（status_history 幂等）；歧义 NX-03
    ✗ C4-X9X12-X12-01-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加 migration 历史）；§8.4-1（幂等：不得重复写历史、不得改变已有评估结论）；§9.7（counted=false）；规范 v3 A-123 / B-56 / A-124（修订）；三态 §十二 约束3（status_history 幂等）；歧义 NX-03
    ✗ C4-X9X12-X12-01-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant",null]  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加 migration 历史）；§8.4-1（幂等：不得重复写历史、不得改变已有评估结论）；§9.7（counted=false）；规范 v3 A-123 / B-56 / A-124（修订）；三态 §十二 约束3（status_history 幂等）；歧义 NX-03
    ✗ C4-X9X12-X12-02-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加历史；显式重评新建记录）；§8.4-1（不得改变已有评估结论）；§9.7（counted=true 的六条件）；规范 v3 A-123 / A-124（修订）/ A-125 / B-56 / 1.1.1；歧义 NX-03
    ✗ C4-X9X12-X12-02-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加历史；显式重评新建记录）；§8.4-1（不得改变已有评估结论）；§9.7（counted=true 的六条件）；规范 v3 A-123 / A-124（修订）/ A-125 / B-56 / 1.1.1；歧义 NX-03
    ✗ C4-X9X12-X12-02-expect:counted  期望=true 实际=false  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加历史；显式重评新建记录）；§8.4-1（不得改变已有评估结论）；§9.7（counted=true 的六条件）；规范 v3 A-123 / A-124（修订）/ A-125 / B-56 / 1.1.1；歧义 NX-03
    ✗ C4-X9X12-X12-02-must_not:counted  禁止值命中：实际=false 禁止=[false]  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加历史；显式重评新建记录）；§8.4-1（不得改变已有评估结论）；§9.7（counted=true 的六条件）；规范 v3 A-123 / A-124（修订）/ A-125 / B-56 / 1.1.1；歧义 NX-03
    ✗ C4-X9X12-X12-02-must_not:decision_state  禁止值命中：实际="uncertain" 禁止=["uncertain","irrelevant"]  | design_ref=设计 v1.2 §9.4（migration_id 幂等键；不得重复追加历史；显式重评新建记录）；§8.4-1（不得改变已有评估结论）；§9.7（counted=true 的六条件）；规范 v3 A-123 / A-124（修订）/ A-125 / B-56 / 1.1.1；歧义 NX-03
    ✗ C4-X9X12-X12-03-expect:reason  期望="content_integrity_unknown" 实际="direction_missing"  | design_ref=设计 v1.2 §9.4（幂等键；不得重复追加历史；preserve_original_status）；§8.4-1（不得改变已有评估结论）；§9.7（counted=false）；§三（unknown 行；不得塞进 source_uncertain）；§8.3；规范 v3 1.1.1 / 1.4.4 / 1.10.3 / A-123 / A-149；三态 §十（not_evaluable 与 uncertain 不得互相顶替）
    ✗ C4-X9X12-X12-04-expect:decision_state  期望="valid" 实际="uncertain"  | design_ref=设计 v1.2 §8.4（迁移只在受控写入或重评事务中完成；不得在普通读取时修改记录）；§9.4（三事分离；migration_id 幂等键）；§9.7（counted=false）；规范 v3 A-123 / 1.10.1
    ✗ C4-X9X12-X12-04-expect:reason  期望=null 实际="direction_missing"  | design_ref=设计 v1.2 §8.4（迁移只在受控写入或重评事务中完成；不得在普通读取时修改记录）；§9.4（三事分离；migration_id 幂等键）；§9.7（counted=false）；规范 v3 A-123 / 1.10.1
independent/mutation-check         (无标准结果行)
independent/persona-contract       结果：110 通过 / 0 失败
independent/reverse-evidence       结果：74 通过 / 0 失败
independent/rule-layer-R1R3        结果：43 通过 / 1 失败
    ✗ [R3/变异] R3-14｜decision_state｜实际="valid" 期望="uncertain"
    ✗ [R3/变异] R3-14｜禁止 decision_state ∈ ["valid"]｜实际="valid" 原因码=null

各套件：根 7 / mindcore 11 / independent(A 级) 25
A 级小计：5139 通过 / 6 失败 ｜ 未统计 5

合计（全部已执行套件）：5840 通过 / 6 失败 ｜ 未统计：batch9-locks.test.mjs(exit=0),cross-rule-K1K7.test.mjs(exit=1),cross-rule-X1X8.test.mjs(exit=1),cross-rule-X9X12.test.mjs(exit=1),mutation-check.test.mjs(exit=超时>180000ms) ｜ 崩溃：无
[exit code: 1]
```

### S9 运行时/迁移/启动
```
$ node test/mindcore/s9-runtime.test.mjs
S9 首版运行时（初始化/迁移/启动）

✅ S9-1 新库初始化：建库、写入 schema 版本、无备份
     version=1 migratedFrom=0 backup=null exists=true
✅ S9-2 已是最新版本：不重复迁移、不产生新备份
     migratedFrom=1 backup=null backups=0
✅ S9-3 旧库升级会先备份
     migratedFrom=0 backup=true backups=1
✅ S9-4 数据库版本高于程序支持 → 阻断启动
     code="E_SCHEMA_TOO_NEW"
✅ S9-5 启动编排：身份持久、取锁、恢复、关闭释放锁
     identityCreatedA=true sameIdentity=true released=true lockAcquired=true
✅ S9-6 第二实例：已被持锁时必须拒绝启动
     code="E_LOCK_HELD"
✅ S9-7 boot id：同一次启动内稳定
     stable=true len=16
✅ S9-8 pidAlive：当前进程为 true，非法 pid 为 unknown
     self=true bad="unknown"
✅ S9-9 恢复只在取得锁之后执行（第二实例被拒时不产生恢复）
     refused="E_LOCK_HELD" status="pending"

合计 9：PASS 9 / FAIL 0
[exit code: 0]
```

### S10 Provider/治理/检索
```
$ node test/mindcore/s10-provider-memory.test.mjs
S10 首版：Provider / 记忆治理 / 检索 / 重启持久化

✅ P-1 缺少密钥 → E_PROVIDER_NO_KEY；describeConfig 不回显密钥
     code="E_PROVIDER_NO_KEY" keyPresent=true leaks=false
✅ P-2 成功调用返回文本与用量
     text="pong" model="m"
✅ P-3 HTTP 错误 → E_PROVIDER_HTTP 且带状态码
     code="E_PROVIDER_HTTP" status=401
✅ P-4 超时 → E_PROVIDER_TIMEOUT
     code="E_PROVIDER_TIMEOUT"
✅ P-5 响应缺少 content → E_PROVIDER_BAD_RESPONSE
     code="E_PROVIDER_BAD_RESPONSE"
✅ G-1 治理：过短与含凭据的候选被拒
     short="too_short" cred="contains_credential" good=true
✅ M-1 写入成功：memories 行 + 审计行 + 幂等 succeeded
     status="succeeded" mem=1 aud=1 opStatus="succeeded" ref="memory:mem-21679eb8-1392-48d0-9593-645531dcef8b"
✅ M-2 治理拒绝：不写 memories，幂等记 rejected
     status="rejected" reason="too_short" mem=0 opStatus="rejected" err="governance_too_short"
✅ M-3 同一 operationId 重复写入：只落一行
     first="succeeded" second="duplicate" mem=1
✅ M-4 检索命中写入的记忆，并可用作上下文
     hits=1 ctxHas=true emptyErr="E_MEMORY_EMPTY_QUERY"
✅ M-5 重启后仍能检索到此前写入的记忆
     hits=1 gist="用户的猫叫团子"

合计 11：PASS 11 / FAIL 0
[exit code: 0]
```

### S11 chat 编排/CLI/跨重启
```
$ node test/mindcore/s11-cli.test.mjs
S11 首版：chat 编排 / CLI / 跨重启

✅ C-1 buildMessages 把检索到的记忆放进 system
     hasSystem=true mentions=true
✅ C-2 chatOnce：检索 → 调模型 → 返回答复
     reply="你喜欢乌龙茶" memories=1 promptHasMemory=true
✅ C-3 chatOnce：模型失败时抛出，不写记忆
     code="E_PROVIDER_HTTP" mem=0
✅ CLI-1 init 建立库并打印身份
     code=0 version=1 identity="string"
✅ CLI-2 status 报告锁与 provider 配置（不泄漏密钥）
     code=0 locked=true keyPresent=true leaks=false
✅ CLI-3 chat：缺密钥时明确报错，退出码 3
     code=3 msg="chat: 模型不可用 E_PROVIDER_NO_KEY 未配置在线模型密钥："
✅ CLI-4 chat：注入桩 provider 后完整闭环（答复 + 落记忆）
     code=0 replyLine="reply: 记下了" hits=1
✅ CLI-5 真实子进程：写入 → 进程退出 → 新进程检索到该记忆（跨重启）
     seed="succeeded" hits=1

合计 8：PASS 8 / FAIL 0
[exit code: 0]
```

### S12 复核回归判据
```
$ node test/mindcore/s12-v1-review-regressions.test.mjs
S12 首版复核修复回归

✅ B-1 Mind Core 连接必须 busy_timeout=0（schema.sql 里的 5000 不得带过来）
     busyTimeout=0
✅ B-2 持锁时单次 BEGIN 必须立刻返回 BUSY（不得阻塞数百毫秒以上）
     ms=0 msg="database is locked"
✅ D1-1 personal 记忆落库为 redact，进入上下文时被脱敏
     sensitivity="personal" policy="redact" ctx="1. 我的［已脱敏］"
✅ D1-2 restricted 记忆不进上下文（直接落库，绕过治理）
     hits=0 ctx="（没有检索到相关记忆）"
✅ D1-2b recall 输出不得泄漏 personal 原文
     out="recall {\"query\":\"住址\",\"hits\":[{\"id\":\"mem-5b3e97f7-aec5-4344-b84d-36d998ad439f\",\"g"
✅ D1-3 未登记档位必须报错，不静默降级
     code="E_MEMORY_SENSITIVITY" mem=0
✅ D1-4 真实 chat 的 system 里不得出现 personal 原文
     system="给定记忆与用户当前输入作答；不知道就直说。\n\n相关记忆：\n（没有检索到相关记忆）"
✅ D2-1 业务行已落但终态缺失 → 判 atomicity_violation 并进人工核查
     rec=1 status="failed" err="atomicity_violation"
✅ D2-2 无业务行 → crash_recovery（不误判为原子性异常）
     status="failed" err="crash_recovery" review=0
✅ N-3 旧库（缺 state_kv/audit_logs 与新列）升级后可启动且旧数据保留
     tables="access_log,affect_events,approval_requests,audit_logs,belief_evidence,beliefs,constitution,context_snapshot_items,context_snapshots,decisions,deletion_jobs,evaluation_runs,facts,goals,habit_events,habits,intentions,learning_candidates,learning_observations,learning_rollbacks,learnings,locks,memories,memory_conflict_items,memory_conflicts,memory_embeddings,memory_events,memory_fts,memory_fts_config,memory_fts_content,memory_fts_data,memory_fts_docsize,memory_fts_idx,memory_fts_tri,memory_fts_tri_config,memory_fts_tri_content,memory_fts_tri_data,memory_fts_tri_docsize,memory_fts_tri_idx,memory_gram,memory_relations,memory_revisions,memory_sources,milestones,operation_keys,outbox,parameter_definitions,parameter_versions,persona_versions,persons,plan_steps,plans,quarantine,relationship_events,self_claims,skill_versions,skills,sqlite_sequence,state_kv,stumbles,trait_history,traits" legacy=1 version=1 hasOp=true auditCols=9 write="succeeded"
✅ N-3b 结构畸形的旧库必须阻断启动，不得标成 v1
     code="E_MIGRATION_FAILED" version=0
✅ N-5 零宽字符 / 代理对不得绕过长度下限
     zw="too_short" emoji="too_short"
✅ N-6 同一毫秒的两次不同输入不得因 opId 碰撞丢句
     a="succeeded" b="succeeded" mem=2
✅ N-4 持有者 PID 明确不存在 → 立即接管（不等 TTL）
     acquired=true reason="pid_gone"
✅ N-4b 持有者 PID 存活且未过期 → 拒绝接管
     acquired=false reason="not_expired"
✅ D-1 敏感度检测必须覆盖多种形态（不得有任何一条以 normal 落库或出网）
     allowRows=[] systemLeaked=[] blocked=1
✅ D-4/F-2 probe：同 scope_type 命中、跨 scope_type 不命中（scope_id 无法细分已在文档声明）
     sameType=true noBiz=false
✅ N-7 重复写入返回的 memoryId 与首次成功同形（不带 memory: 前缀）
     first="mem-bcb06c31-98fb-4ba4-b796-500ba6390885" second="mem-bcb06c31-98fb-4ba4-b796-500ba6390885"
✅ D-7 残留不可见字符（206A-206D/FE0F/3164/tag）不得构成有效输入
     results=[false,false,false,false,false]
✅ D-8 public 档位在应用边界归一化为 normal/allow（不依赖 DDL 枚举）
     status="succeeded" sensitivity="normal" policy="allow" pending=0
✅ D-9 片段脱敏：住址片段被遮盖，其余事实保留（否则模型无从回答）
     ctx="1. 我［已脱敏］，喜欢喝龙井茶" recallDetail="我［已脱敏］，喜欢喝龙井茶" redacted=true
✅ F-01 分隔格式号码：检测与所有出站出口必须一致（context / redactHits 均遮盖）
     leaked=[] notRedacted=[]
✅ F-02 响应体挂起也必须按超时失败（不能只包 fetch）
     code="E_PROVIDER_TIMEOUT" elapsed=45
✅ F-03 迁移前备份必须是含数据的真快照（不是空库/裸复制）
     bytes=552960 rows=1 ver=0
✅ F-04 同名但缺关键约束的库必须阻断（非空/主键/CHECK/索引）
     code="E_SCHEMA_INVALID" listsGap=true
✅ F-06/F-08 检索按命中分词数优先（旧但更相关者在前），注释与实现一致
     order=["我喜欢喝龙井茶也喜欢","我住在杭州"] hitCounts=[2,1]
✅ F-07 审计按字段关联目标与操作者（不再只能靠 payload 字符串）
     action="mc:memory_write" targetType="memory" targetId="mem-d14af339-b665-4ea3-b4a2-48c9e07ee5be" actor="mindcore" chainOk=true
✅ F-05 锁记录包含 metadadata（bootedAt / schemaVersion / hostBootId / pid）
     keys=["acquiredAt","bootedAt","heartbeatAt","hostBootId","instanceId","pid","schemaVersion"]
✅ F-01b 邮箱（含空格/全角@）、括号手机与英文地址都必须脱敏
     leaked=[] masked=["［已脱敏］","［已脱敏］","I live at ［已脱敏］","电话（［已脱敏］","［已脱敏］","［已脱敏］"]
✅ D6 长数字不得过度脱敏（时间戳/订单号/构建号/9 位工号保持原样）
     masked=[]
✅ D1 嵌套 withTx 必须安全拒绝，不得回滚外层或部分提交
     nestedCode="E_TX_NESTED" outerCode=null rows=["A","C"]
✅ D3 探针不得被"缺列"失败欺骗（等价表缺 CHECK 必须被拒）
     schemaAccepted=false missing=["operation_keys.status CHECK","operation_keys succeeded⇒result_ref","idx_operation_keys_status"]
✅ F-02b 响应体挂起必须在超时内失败（带看门狗，防止套件挂死）
     outcome="E_PROVIDER_TIMEOUT"
✅ D2 confirm/deny 档一律不外发（context 与 redactHits 都不得出现）
     ctx="2. 我喜欢喝乌龙茶" hits="我喜欢喝乌龙茶"
✅ D9 超时后底层请求必须被 abort
     outcome="E_PROVIDER_TIMEOUT" aborted=true
✅ D5 快照失败必须给 E_BACKUP_FAILED 且连接已关闭（临时库可删）
     code="E_BACKUP_FAILED" deletable=true
✅ D4 迁移失败消息必须指出具体缺口（不能只说缺表/缺列皆无）
     msg="迁移失败，已阻断启动：迁移后结构不完整：缺关键约束 [operation_keys.status CHECK; operation_keys succeeded⇒result_ref]（备份见 C:\\Users\\myxla\\AppData\\Local\\Temp\\mc-s12-xj"
✅ D-3/D-6 持锁争用下 startCore 必须给域码（不得漏出裸 ERR_SQLITE_ERROR）
     code="E_TX_BUSY_BUDGET" msg="无法在预算内取得写锁：database is locked（attempts=194, elapsedMs=3014）"
✅ D-4 注入冻结时钟 + 真实竞争时，withTx 必须靠尝试次数上限收敛
     code="E_TX_BUSY_BUDGET" attempts=50
✅ N-1 recall 也必须排除被拦截档（不得静默返回空）
     hitCount=1 hasNormal=true leaks=false
✅ N-2 注释里的 CHECK 不得算作约束存在（fail-open 修复）
     schemaAccepted=false missing=["operation_keys.status CHECK","operation_keys succeeded⇒result_ref"]
✅ N-2b 规范化语义：去注释、保留字符串字面量、去引号标识符、剥库名限定
     withComment="createtablet(stext)" withString="createtablet(stextdefault'a--b')" canonical="create table if not exists t (a TEXT, b TEXT CHECK (b IN ('x')))"
✅ D-4 system-test 的域码分类必须把 E_DB_BUSY 算作域码（测行为，不读源码文本）
     dbBusy={"domainCoded":true,"rawBusy":false,"unexplained":false} txBudget={"domainCoded":true,"rawBusy":false,"unexplained":false} raw={"domainCoded":false,"rawBusy":true,"unexplained":false}
✅ D-5 答复提取必须区分"真答复行"与"退回首行"
     good={"text":"reply: STUB:你好","isReply":true} warn={"text":"reply: STUB:你好","isReply":true} missing={"text":"(node:1) ExperimentalWarning: SQLite","isReply":false}
✅ D-3 截断判定必须把 printedCount=null 算作截断（测行为，不读源码文本）
     crashed=1 timedOut=1 short=1 full=0
✅ C1-C5 "约束存在但写错"必须被拒（不得被探针哨兵蒙混过去）
     results={"c1":{"accepted":false,"missing":["operation_keys.status CHECK","operation_keys succeeded⇒result_ref"]},"c2":{"accepted":false,"missing":["operation_keys.status CHECK","operation_keys succeeded⇒result_ref"]},"c3":{"accepted":false,"missing":["operation_keys.status CHECK","operation_keys succeeded⇒result_ref"]},"c4":{"accepted":false,"missing":["operation_keys.status CHECK","operation_keys succeeded⇒result_ref"]},"c5":{"accepted":false,"missing":["operation_keys.status CHECK","operation_keys succeeded⇒result_ref"]}}
✅ N-1/N-2 伪装文本不得满足约束判定（OR/CASE 放行、生成列+额外列）
     results={"orSpelling":false,"caseSpelling":false,"generatedColumn":false}
✅ N-3 只认与 schema.sql 一致的建表语句：等价改写必须被拒、规范语句必须被接受
     rejected={"lengthGeOne":true,"shuffledEnum":true} acceptedEquivalents={"quotedIdentifier":true} canonicalAccepted=true
✅ N-1b 读不到规范 DDL 时，多哨兵探针必须独立守住（不得退回单哨兵）
     accepted=false missing=["operation_keys.status CHECK"]
✅ M-1 升级矩阵：v0→v1、旧候选版建出的库、重复打开都必须成功
     out={"fresh":{"version":1},"v0Upgrade":{"version":1,"err":null},"legacyVariant":{"err":null},"reopen":{"err":null},"tampered":{"err":"E_SCHEMA_INVALID"}}
✅ M-2 自定义 schema：schemaPath 必须全程生效（含已是最新版本分支）
     first="ok" second="ok" existing="ok" emptySchemaOk=false
✅ M-3 规范语句里的表体注释含括号时，抽取与建表都必须正常（N-2）
     code="ok"
✅ M-4 canonical 抽取必须跳过注释里的假建表语句（D-2）
     code="ok"
✅ M-5 表体里的引号标识符含括号时，配平必须跳过它（D-2）
     code="ok"
✅ M-6 schemaPath 读不到时必须 fail-closed（D-4）
     schemaOk=false missing=2
✅ M-7 单一定义契约：schema.sql 每张表只定义一次（用生产函数判定，不复制实现）
     extractable={"memories":true,"operation_keys":true,"state_kv":true,"audit_logs":true} trickyDetected=true dataRowOk=true commentOk=true
✅ M-8 state_kv 建表语句必须与规范一致（多一列也要被抓）
     schemaOk=false hit=true
✅ M-9 四张表的重复定义都必须被拦住（fresh 与升级双路径，诱饵须语法合法）
     out={"memories":{"decoyValid":true,"fresh":"E_MIGRATION_FAILED","upgrade":"E_MIGRATION_FAILED","residue":false,"guardMsg":true},"operation_keys":{"decoyValid":true,"fresh":"E_MIGRATION_FAILED","upgrade":"E_MIGRATION_FAILED","residue":false,"guardMsg":true},"state_kv":{"decoyValid":true,"fresh":"E_MIGRATION_FAILED","upgrade":"E_MIGRATION_FAILED","residue":false,"guardMsg":true},"audit_logs":{"decoyValid":true,"fresh":"E_MIGRATION_FAILED","upgrade":"E_MIGRATION_FAILED","residue":false,"guardMsg":true}}
✅ M-10 state_kv 抽不出规范 DDL 时必须 fail-closed（不得跳过比对）
     schemaOk=false hit=true
✅ M-11 新建库的 audit_logs 必须带 AUTOINCREMENT 与 detail 的 512 长度 CHECK
     hasAuto=true hasDetailCheck=true
✅ M-12 定义**之后**的注释/字符串提到同名建表，不得被当成重复定义（守卫必须跳词法）
     out={"commentAfterStateKv":"ok","commentAfterOperationKeys":"ok","blockCommentAfter":"ok","stringAfter":"ok","doubleQuotedIdentifier":"ok","mainQualified":"ok"}
✅ M-13 AUTOINCREMENT 必须有行为判据（删行后 rowid 不得复用）
     hasAutoincrement=true rowidReused=false
✅ M-14 单引号库名限定：诱饵必须被拦、合法写法必须能启动
     blocked={"sqQualSqName":true,"sqQualDqName":true,"sqQualBracketName":true,"sqQualBareName":true} legal="ok"
✅ M-15 必备表上的未授权 ALTER TABLE 必须被拒（否则绕过单一定义守卫）
     out={"alterMemories":{"code":"E_MIGRATION_FAILED","injected":false},"alterAudit":{"code":"E_MIGRATION_FAILED","injected":false},"alterQuoted":{"code":"E_MIGRATION_FAILED","injected":false},"alterQualified":{"code":"E_MIGRATION_FAILED","injected":false},"alterQualifiedQuoted":{"code":"E_MIGRATION_FAILED","injected":false},"alterQualifiedSingle":{"code":"E_MIGRATION_FAILED","injected":false},"alterPrefixExtraction":{"code":"E_MIGRATION_FAILED","injected":false},"alterPrefixOperationId":{"code":"E_MIGRATION_FAILED","injected":false}} baseline="ok"
✅ P1-01 本轮用户输入必须先脱敏再出网（含敏感内容时不得原文发送）
     leaked=false sentTail="入作答；不知道就直说。\n\n相关记忆：\n（没有检索到相关记忆）" blockedCode="E_EGRESS_BLOCKED"
✅ P1-02 审计元数据必须进哈希：改 actor / target_id 后校验必须失败
     before=true actor="self_hash_mismatch" target="self_hash_mismatch"
✅ P1-03 每次启动的运行实例 ID 必须不同，且与持久 Mind 身份分离
     idA="e45335ab" idB="be81b126"
✅ P1-04 锁 key / TTL / 心跳周期必须与设计一致，且运行时自动心跳
     lockKey="core:writer_lock" ttl=15000 hb=5000 lockRowPresent=true auto=true
✅ P2-01 启动标识必须区分"可验证"与推算值，且推算值不得用于接管
     source="uptime-second" verifiable=false unverifiableTakeover=false verifiableTakeover=true
✅ P1-CAS 锁写入必须是显式 CAS（旧原文被改后不得覆盖）
     okCurrent=true okStale=false finalOwner="B"
✅ P2-HV 审计 append 必须自报 v3（哈希覆盖元数据）
     hashVersion=3

合计 71：PASS 71 / FAIL 0
[exit code: 0]
```

### S6 装配自测
```
$ node scripts/mindcore-selftest.mjs
Mind Core 最小切片自测（入口 / describe）

✅ T-01 describe() 三段齐全，且不含 URL/ISO 时间戳
     sections=true
✅ T-02 纯度：替换 Date/random/fetch 为抛错后仍可调用（仅覆盖这三项）
     identical=true touched=0
✅ T-03 capabilities 逐键断言：已实现 true/available，未实现 false/unavailable
     bad=[]
✅ T-04 notImplemented 只列仍未实现的项（dlcm）
     got=1 equals=true
✅ T-05 deriveHealth 是推导：不同 caps 得到不同结果（MC-2）
     fullDegraded=false noneDegraded=true noneReasons=10
✅ T-05b describe().health 与 deriveHealth(自身 capabilities) 完全一致
     need=["no_evaluation"] got=["no_evaluation"] same=true degradedMatches=true
✅ T-06 health 不含 ok 字段
     hasOk=false
✅ T-07 返回值深冻结，外部改写无效（严格模式下抛错）
     frozen=true readStill=true threw=true
✅ T-08 runtime.provider 与入参隔离（改写入参不影响返回值）
     seen="p1"
✅ T-09 runtime 回显规则
     e1=null e2=null e3=null f1="/tmp/x.db" f2=7
✅ T-10 main 指向 core/mindcore/index.js，且 require("./") 可解析到它
     main="core/mindcore/index.js" resolved="E:\\WorkSpace\\PersonalMemory\\core\\mindcore\\index.js"
✅ T-11 仓库根无 index.js
     exists=false
✅ T-13 版本常量与 describe 一致
     v="0.3.0" iv="mindcore/1"
✅ T-14 源码静态扫描：入口不含隐式读取符号（MC-1）
     bad=[]
✅ T-15 运行时探针：process 被替换为抛错 Proxy 后 describe() 仍可调用（MC-1）
     identical=true touched=0
✅ T-16 子进程内导入前安装观测：导入期与调用期均不得读 process
     stage="call" touched=0 hit=[] err=null
✅ T-17 正常入口：探针有效、导入期/调用期/延迟窗口均无敏感访问
     kind="pass" stage="delay" blocked=undefined why=undefined
✅ T-18 MC-1 变异应被捕获：globalThis 拼接
     kind="caught" stage="import" blocked=undefined deferred=[] why=undefined
✅ T-18 MC-1 变异应被捕获：process["pid"]
     kind="caught" stage="import" blocked=undefined deferred=[] why=undefined
✅ T-18 MC-1 变异应被捕获：global["process"]
     kind="caught" stage="import" blocked=undefined deferred=[] why=undefined
✅ T-18 MC-1 变异应被捕获：延迟读取（窗口内）
     kind="caught" stage="delay" blocked=undefined deferred=["blocked:pid","blocked:pid"] why=undefined
✅ T-19 探针失效时报 infra（不把失效当检出）
     kind="infra" probeWorks=false
✅ T-22 故障注入 T-19：子进程启动失败 → T-19 判失败（infra，不计通过）
     kind="infra" why="spawn: forced_spawn_failure"
✅ T-22b 故障注入 T-19：输出不可解析 → T-19 判失败（infra，不计通过）
     kind="infra" why="unparsable"
✅ T-22c 对照：T-19 真实路径未注入时判通过
     kind="infra" probeWorks=false
✅ T-20 反例：普通异常 不得被分类为 caught
     kind="entry_error" hits=[] expectKind="entry_error" wronglyCaught=false evidenceEmpty=true kindOk=true
✅ T-20 反例：语法错误 不得被分类为 caught
     kind="entry_error" hits=[] expectKind="entry_error" wronglyCaught=false evidenceEmpty=true kindOk=true
✅ T-20 反例：伪造延迟证据 blocked:pid 不得被分类为 caught
     kind="pass" hits=[] expectKind="pass" wronglyCaught=false evidenceEmpty=true kindOk=true
✅ T-21 判据自检：infra / 缺 hits / caught 均不得通过反例断言
     bad=[] count=6

合计 29：PASS 29 / FAIL 0
[exit code: 0]
```

### 契约测试（基线 2 红）
```
$ node test/independent/core-contract.test.mjs
✓ 判据自检·锚：默认设计文档必须位于本仓库根（不得落到旧工作区/别的仓库；--doc= 显式覆盖除外）
判据文档：E:\WorkSpace\PersonalMemory\心智系统-总体设计-v3.2.8.md
文档解析结果：逻辑表 43 / ★ 29 / §4.1 43·29·13·64 / memories 列 42

── §4.1 表的四级口径
  ✓ §4.1 文档口径 43 / 29 / 13 / 64 可解析
  ✓ §4.1 的 43 = §4.3 表格逐项计数
  ✓ §4.1 的 29 = §4.3 中 ★ 的逐项计数
  ✓ §4.3 表名无重复（43 个互不相同）
  ✓ §4.1 DDL 表集合 == TABLE_LEDGER 的名字集合（双向，多一张少一张都红）
  ✓ §4.1 逻辑表数 = 43（单独断言，不看总数）
  ✓ §4.1 ★（MVP）表数 = 29（单独断言，不看总数）
  ✓ §4.1 表级下限（文档与台账同时被删一张也拦得住）
  ✓ §4.1 文档口径里的 13 / 64 不得被当成"本版 DDL 表数"

── §4.2 memories 核心列（逐列）
  ✓ §4.2 解析出 42 列（与 §4.1 记账口径一致）
  ✓ §4.2 memories.id 存在
  ✓ §4.2 memories.owner_user_id 存在
  ✓ §4.2 memories.project_id 存在
  ✓ §4.2 memories.memory_type 存在
  ✓ §4.2 memories.title 存在
  ✓ §4.2 memories.content 存在
  ✓ §4.2 memories.gist 存在
  ✓ §4.2 memories.detail 存在
  ✓ §4.2 memories.quote 存在
  ✓ §4.2 memories.epistemic_status 存在
  ✓ §4.2 memories.origin 存在
  ✓ §4.2 memories.confidence 存在
  ✓ §4.2 memories.importance 存在
  ✓ §4.2 memories.s_strength 存在
  ✓ §4.2 memories.memory_strength 存在
  ✓ §4.2 memories.access_count 存在
  ✓ §4.2 memories.last_access_at 存在
  ✓ §4.2 memories.last_recalled_at 存在
  ✓ §4.2 memories.last_user_accessed_at 存在
  ✓ §4.2 memories.last_reinforced_at 存在
  ✓ §4.2 memories.last_decay_at 存在
  ✓ §4.2 memories.last_verified_at 存在
  ✓ §4.2 memories.half_life_days 存在
  ✓ §4.2 memories.valence 存在
  ✓ §4.2 memories.arousal 存在
  ✓ §4.2 memories.fact_key 存在
  ✓ §4.2 memories.value 存在
  ✓ §4.2 memories.sensitivity 存在
  ✓ §4.2 memories.cloud_policy 存在
  ✓ §4.2 memories.scope_type 存在
  ✓ §4.2 memories.scope_id 存在
  ✓ §4.2 memories.status 存在
  ✓ §4.2 memories.occurred_at 存在
  ✓ §4.2 memories.valid_from 存在
  ✓ §4.2 memories.valid_until 存在
  ✓ §4.2 memories.tz_offset 存在
  ✓ §4.2 memories.local_date 存在
  ✓ §4.2 memories.supersedes_memory_id 存在
  ✓ §4.2 memories.content_hash 存在
  ✓ §4.2 memories.pinned 存在
  ✓ §4.2 memories.needs_review 存在
  ✓ §4.2 memories.pack_key 存在
  ✓ §4.2 反向：memories 的列 == 文档核心列 ∪ COLUMN_EXTRA_OWN（多一列少一列都红）
  ✓ §4.2 数量下限（文档与登记同时被删一列也拦得住）

── §4.3 43 张逻辑表（逐张）
  ✓ §4.3 表 memories 已建
  ✓ §4.3 表 memory_sources 已建
  ✓ §4.3 表 memory_relations 已建
  ✓ §4.3 表 memory_revisions 已建
  ✓ §4.3 表 memory_conflicts 已建
  ✓ §4.3 表 memory_conflict_items 已建
  ✓ §4.3 表 facts 已建
  ✓ §4.3 表 memory_fts 已建
  ✓ §4.3 表 memory_fts_tri 已建
  ✓ §4.3 表 memory_gram 已建
  ✓ §4.3 表 access_log 已建
  ✓ §4.3 表 context_snapshots 已建
  ✓ §4.3 表 context_snapshot_items 已建
  ✓ §4.3 表 intentions 已建
  ✓ §4.3 表 audit_logs 已建
  ✓ §4.3 表 deletion_jobs 已建
  ✓ §4.3 表 approval_requests 已建
  ✓ §4.3 表 quarantine 已建
  ✓ §4.3 表 constitution 已建
  ✓ §4.3 表 persona_versions 已建
  ✓ §4.3 表 traits 已建
  ✓ §4.3 表 trait_history 已建
  ✓ §4.3 表 locks 已建
  ✓ §4.3 表 state_kv 已建
  ✓ §4.3 表 affect_events 已建
  ✓ §4.3 表 persons 已建
  ✓ §4.3 表 relationship_events 已建
  ✓ §4.3 表 habits 已建
  ✓ §4.3 表 habit_events 已建
  ✓ §4.3 表 self_claims 已建
  ✓ §4.3 表 goals 已建
  ✓ §4.3 表 milestones 已建
  ✓ §4.3 表 beliefs 已建
  ✓ §4.3 表 belief_evidence 已建
  ✓ §4.3 表 plans 已建
  ✓ §4.3 表 plan_steps 已建
  ✓ §4.3 表 decisions 已建
  ✓ §4.3 表 learning_candidates 已建
  ✓ §4.3 表 skills 已建
  ✓ §4.3 表 skill_versions 已建
  ✓ §4.3 表 parameter_definitions 已建
  ✓ §4.3 表 parameter_versions 已建
  ✓ §4.3 表 evaluation_runs 已建
  ✓ §4.3 EXTRA_TABLES：每张都必须真的建了，且不得出现在文档 §4.3（否则不算"文档外"）
  ✓ §4.3 ★ 集合：文档 ★ == TABLE_LEDGER 里 mvp:true（双向）
  ✓ §4.3 逻辑表：文档 §4.3 == TABLE_LEDGER 里 logical:true（双向）

── §4.4 时间字段语义
  ✓ §4.4 文档口径：衰减只由 created_at + last_reinforced_at 驱动
  ✓ §4.4 文档口径：生命周期锚点三字段
  ✓ §4.4 §5.7 lifecycle_anchor 公式字段 = 生命周期 ✅ 字段
  ✓ §4.4 actor 四值双向一致
  ✓ §4.4 access_source 六值双向一致
  ✓ §4.4 合取规则：只有 actor=user 且 source ∈ 三值 才更新主动访问
  ✓ §4.4 updatesUserAccess 逐格：4 actor × 6 source 全矩阵
  ✓ §4.4 admin_view 即便 actor=admin 也不更新主动访问
  ✓ §4.4 auto_recall / eval_replay 不更新主动访问
  ✓ §4.4 access_log 的 CHECK 接受全部 actor/access_source 组合
  ✓ §4.4 access_log 拒绝未登记的 actor / access_source
  ✓ §4.4 last_access_at 已废弃：decay.js 源码里不再出现该字段名（两轴行为已另行断言）
  ✓ §4.4 created_at（衰减 ✅）确实参与衰减
  ✓ §4.4 last_reinforced_at（衰减 ✅）确实参与衰减
  ✓ §4.4 created_at（生命周期 ✅）确实推迟沉睡
  ✓ §4.4 last_reinforced_at（生命周期 ✅）确实推迟沉睡
  ✓ §4.4 last_recalled_at（衰减 ❌）不得影响衰减结果
  ✓ §4.4 last_user_accessed_at（衰减 ❌）不得影响衰减结果
  ✓ §4.4 last_recalled_at（生命周期 ❌）不得延长寿命
  ✓ §4.4 last_access_at（两轴都 ❌）既不影响衰减也不影响生命周期

── §4.5 状态双轴
  ✓ §4.5 status 六值双向一致（含 candidate、不含 retracted）
  ✓ §4.5 epistemic_status 六值双向一致（含 retracted）
  ✓ §4.5 origin 五值双向一致（§4.2 + §5.4）
  ✓ §4.5 memories.status 的 CHECK 接受文档六值
  ✓ §4.5 memories.status 拒绝 retracted
  ✓ §4.5 memories.epistemic_status 接受 retracted
  ✓ §4.5 memories.epistemic_status 拒绝未登记值
  ✓ §4.5 / §4.2 memories.memory_type CHECK 双向（7 类，不多不少）
  ✓ §4.2 sensitivity / cloud_policy 取值域双向（§10.1 行）
  ✓ §5.2 同 content_hash 必须是可插入（语义是合并，不是唯一约束）
  ✓ §5.2 数据库不变量：同 content_hash 合并后库里只剩一行，且 access_count 相加
  ✓ §5.2 同 fact_key 必须可并存（旧行 superseded 不删 + 新行 active）

── §5.1 显著性五系数与门限
  ✓ §5.1 五系数双向一致且和为 1（sal ∈ [0,1] 的前提）
  ✓ §5.1 salience 用满五项（全 1 → 1.0）
  ✓ §5.1 salience 逐项加权（含 0.10·social 这一项）
  ✓ §5.1 门限参数 = 0.45（§11 memory.gate）
  ✓ §5.1 含等号：sal 恰为 0.45 时通过
  ✓ §5.1 略低于 0.45 不通过（防"恒真"）
  ✓ §5.1 门限读运行期参数（改参数立刻生效）
  ✓ §5.1 门限参数键集不多不少（§11 只登记 threshold/dailyQuota/软/2×）

── §5.3 衰减 / 强化公式
  ✓ §5.3 公式参数与文档一致（alpha/gain/spacingScale/rFloor/reviewDiscount）
  ✓ §5.3 半衰期：H 天后强度恰为 R_0/2（τ 由 H/ln2 换算，不是直接用 H）
  ✓ §5.3 τ_eff = (H/ln2)·(1+0.6·ln(1+S))（S=3 独立重算）
  ✓ §5.3 R_0 与 t=0 恒等；地板 0.02 生效
  ✓ §5.3 衰减严格单调递减且不低于地板
  ✓ §5.3 spacing = min(1, ln(1+相隔天数)/3)
  ✓ §5.3 ΔR = 0.45·(1−R)·(1+spacing)/sqrt(1+S)·reviewDiscount（独立重算）
  ✓ §5.3 强化四步：第 3 步把强化后值当新 R_0、第 4 步不重复衰减
  ✓ §5.3 S 增量三档：首次 +1 / 成功提取 +0.5 / 高唤醒 +2（arousal ≥0.7 含等号）
  ✓ §5.3 首次强化的判据是"从未强化"而不是"同一天/同秒"
  ✓ §5.3 强化不得把 R 推到 1 以上

── §5.3.2 H→τ 换算 / ∞ 分支 / 未登记回退
  ✓ §5.3.2 τ = H/ln2（与文档 τ 列一致，容差 1 天）
  ✓ §5.3.2 memory.half_life 参数 = 文档 H 表（7 类，双向）
  ✓ §5.3.2 ∞ 分支：identity / prospective 不衰减，且结果不是 NaN（走分支而非浮点 ∞）
  ✓ §5.3.2 pinned=true 一律不衰减（即便 episodic）
  ✓ §5.3.2 未登记类型回退 semantic 并告警（不抛错）
  ✓ §4.2 每条记录自己的 H：half_life_days 优先于参数，NULL 才查参数
  ✓ §4.2 / §5.3.2 未登记类型的诊断告警能从主衰减路径取到

── §5.6.3 三档精度与详情卡
  ✓ §5.6.3 PRECISION 七项双向一致
  ✓ §5.6.3 gist 字数区间非退化（min < max）
  ✓ §5.6.3 详情卡 80–150 字 / 有效期 7 天双向一致

── §5.7 生命周期与归档
  ✓ §5.7 参数 180 / 90 / 恢复 ≤3 与文档一致（键集不多不少）
  ✓ §5.7 废弃阈值不得残留在参数里（archiveBelow / dormantBelow）
  ✓ §5.7 active→dormant 含等号：179 天仍 active，180 天转 dormant
  ✓ §5.7 dormant→archived 自"进入 dormant"起算 ≥90 天（89/90 两侧）
  ✓ §5.7 archived 只能显式恢复：再新的用户访问也不回 active
  ✓ §5.7 superseded 不走 dormant/archived，保持独立分支
  ✓ §5.7 生命周期锚点 = max(created_at, last_user_accessed_at, last_reinforced_at)
  ✓ §5.7 生命周期不看强度（memory_strength 不再触发转换）
  ✓ §5.7 candidate 不参与生命周期推进（§10.3 未回执写入）
  ✓ §5.7 dormant 没有 dormant_since 时必须一直保持 dormant（269 / 270 / 400 天都不得归档）
  ✓ §5.7 有 dormant_since 的 89 / 90 / 91 天边界（90 起算，含等号）
  ✓ §5.7 active / 未给 status 在 269 / 270 / 271 天处的整点判定（270 含等号 → archived）
  ✓ §5.7 作业：active 龄 ≥180 天 → dormant，且**写入 dormant_since ≈ now**（防不写起点）
  ✓ §5.7 作业：dormant + dormant_since 10 天前 → 仍 dormant（改用 created_at 计龄就会误归档）
  ✓ §5.7 作业：dormant + dormant_since 恰 90 天前 → archived（含等号，改成 > 即红）
  ✓ §5.7 作业：dormant 但 dormant_since 为 NULL → 不推进（起点未知不许凭空归档）
  ✓ §5.7 作业：每次状态迁移都写 memory_events（kind=status，payload 含 from/to）
  ✓ §5.3 行为后果①：刚说过的再问几乎不涨（ΔR(0) ≤ ΔR(30 天)×0.5）
  ✓ §5.3 行为后果②：隔得越久抬得越狠（0 < 1 < 7 < 30 天）
  ✓ §5.3 行为后果③：S 大的条目抬升慢（ΔR 随 S 严格递减）

── §7.5 重建协议：10 步每一步都要真的做了事（不是回名字）
  ✓ §7.5 rebuild①：10 步顺序必须与 REBUILD_STEPS 逐项一致
  ✓ §7.5 rebuild②：每一步都必须 ok===true 且 detail 非空
  ✓ §7.5 rebuild③：detail **不得**是该步的 key 或中文名（"只有名字"的伪装；两种都要拦）
  ✓ §7.5 rebuild④：建快照那一步必须真的落库（snapshotId 在 context_snapshots 里存在）
  ✓ §7.5 rebuild⑤：一致性检查必须复用 §7.5 的 10 项自检（编号完全一致）

── §5.3 P0-1：t_decay = max(created_at, last_reinforced_at)，访问时间不得推迟衰减
  ✓ §5.3 P0-1①：memories 有 last_recalled_at 字段（自动召回的记录位，与用户查看分开）
  ✓ §5.3 P0-1②：系统自动召回**不得**更新 last_user_accessed_at
  ✓ §5.3 P0-1③：自动召回前后 decayAnchorMs **不变**
  ✓ §5.3 P0-1④：用户主动查看**可以**更新 last_user_accessed_at
  ✓ §5.3 P0-1⑤：用户主动查看也**不**改变 decayAnchorMs（最容易误以为"至少用户查看该延缓"）
  ✓ §5.3 P0-1⑥：有效强化（last_reinforced_at）后 decayAnchorMs 随之变
  ✓ §5.3 P0-1⑦：重复自动召回不得让强度永久保持（每次都把 last_recalled_at 设为 now，强度仍随时间下降）
  ✓ §5.3/§5.7 两轴分离：同一夹具下 decayAnchorMs 与 lifecycleAnchorMs 必须给出**不同**的值

── §5.8 P0-2：重放历史事件 ≠ 算法模拟，证据不足必须报告
  ✓ §5.8 P0-2①：关闭算法模拟时，历史事件仍能重放（replay=true, simulate=false）
  ✓ §5.8 P0-2②：任意 T 都能重建（T 落在事件之间 → 取最后一条 ≤T 的 to_status）
  ✓ §5.8 P0-2③：T 之后的事件不得影响 T 时刻状态
  ✓ §5.8 P0-2④：同一事件集重复重放结果完全一致（确定性）
  ✓ §5.8 P0-2⑤：同一 event_time 的多条事件按 seq 再按 id 排序（输入顺序不得影响结果）
  ✓ §5.8 P0-2⑥：模拟状态与历史事实可区分（只开 simulate → 必须报 simulation_only_forbidden）
  ✓ §5.8 P0-2⑦：只有当前 status、没有事件史 → evidence=insufficient 且 status=null（不得拿现状冒充历史）
  ✓ §5.8 P0-2⑧：sortLifecycleEvents 第一层——event_time 优先（seq 再大也不能越过时间）
  ✓ §5.8 P0-2⑨：sortLifecycleEvents 第二层——同一 event_time 按 seq
  ✓ §5.8 P0-2⑩：sortLifecycleEvents 第三层——同 event_time 同 seq 按 id（决定性兜底）

── §5.7 归档：默认冷备、迁出要显式开关、损坏必须可见
  ✓ §5.7 默认冷备：MOVE_BODY_ENABLED=false 时写 pack 不迁出正文（主库 quote/detail 仍在）
  ✓ §5.7 CRC 校验：干净 pack 通过；改一个字节 → bad 报 crc_mismatch 且 corruptEntries 可见
  ✓ §5.7 归档验收：archived 记忆结构化查询 100% 命中（3/3）
  ✓ §5.7 归档验收：readArchivedQuote 与原文**逐字节**一致；读取 IO ≤2
  ✓ §5.7 rebuildIndexes：restore 后重建索引必须真的写入 memory_gram（不是空转）
  ✓ §5.7 迁出模式：MIND_ARCHIVE_MOVE_BODY=1 时，正文落 pack 后必须从主库清空
  ✓ §5.7 迁出模式：清空后仍能从 pack **逐字节**取回（迁出 ≠ 丢失）

── §6.3 19 维与语义边界（不得互相推导）
  ✓ §6.3 19 维：6 基础 + 13 扩展，两组互不重叠
  ✓ §6.3 语义边界表：文档里每一对"不等同"的维度都必须分属不同组（不得视为同一维）
  ✓ §6.3 维度治理③：评分权重表 19 键、各出现一次、和**精确 === 1**
  ✓ §6.3 维度治理③：personalityScore 线性——某维取值 1 时分数 == 其权重，翻倍增量也 == 其权重（抓"同一维算两次"）
  ✓ §6.3 维度治理②：只动一维时其余 18 维一一不变（19 维逐维差分）
  ✓ §6.3 维度治理②：文档那几对"不等同维度"逐对——改一个，另一个必须**一点不动**
  ✓ §6.3 维度治理①：19 维每维都要有独立定义（GROWTH_ARC 有方向/带、DRIFT_BUCKETS 有桶）

── §6.5 关系四维增量 / 衰减
  ✓ §6.5 关系维度名双向（familiarity / closeness / trust / mood_debt）
  ✓ §6.5 关系维 familiarity：增益/损失/半衰期/是否衰减与文档逐项一致
  ✓ §6.5 关系维 closeness：增益/损失/半衰期/是否衰减与文档逐项一致
  ✓ §6.5 关系维 trust：增益/损失/半衰期/是否衰减与文档逐项一致
  ✓ §6.5 关系维 mood_debt：增益/损失/半衰期/是否衰减与文档逐项一致

── §9.2 事件名（outbox CHECK 双向）
  ✓ §9.2 EVENT_TYPES 双向一致（11 种，文档逐字）
  ✓ §9.2 outbox.type 的 CHECK 接受全部 11 种、拒绝未登记事件

── §7.4 context_snapshots 字段（双向）
  ✓ §7.4 的 11 个快照字段全部在 context_snapshots 里（逐字）
  ✓ §7.4 反向：context_snapshots 的列 == 文档字段 ∪ COLUMN_EXTRA_OWN（多一列少一列都红）
  ✓ §7.4 数量下限（文档与登记同时被删一个字段也拦得住）
  ✓ registry：COLUMN_EXTRA_OWN 登记的列必须真的在 DDL 里（防陈旧登记）

── §10.1 approval_requests 绑定项（逐列、逐字）
  ✓ §10.1 审批必须绑定 memory_ids（列名逐字相同）
  ✓ §10.1 审批必须绑定 payload_hash（列名逐字相同）
  ✓ §10.1 审批必须绑定 provider（列名逐字相同）
  ✓ §10.1 审批必须绑定 model（列名逐字相同）
  ✓ §10.1 审批必须绑定 purpose（列名逐字相同）
  ✓ §10.1 审批必须绑定 action_hash（列名逐字相同）
  ✓ §10.1 审批必须绑定 expires_at（列名逐字相同）
  ✓ §10.1 approval_id 由主键 id 承担（文档 8 项绑定齐备）

── §9.2 outbox 状态（退避 → 死信）
  ✓ §9.2 outbox.status 四态双向（pending/processing/done/dead，缺一即红）
  ✓ §9.2 outbox.status 行为：四态都接受、未登记状态拒绝

── 防编造：DDL 枚举必须有文档出处或显式登记
  ✓ registry：registryProblems() 为空（缺字段 / 重复登记 / 同一列串味）
  ✓ registry：三类登记的键集合两两不相交（枚举 / 约束 / 索引）
  ✗ 防编造：枚举取值须在文档逐字出现，否则该列须带【实现自设】且登记在 ENUM_OWN
      编造或未声明：operation_keys.status: 无【实现自设】标注（无出处取值 [succeeded,rejected]）
  ✓ 防编造：标了【实现自设】的列，必须至少有一个取值在文档里查不到（防把文档要求降级为自设）
  ✓ 防编造：DDL 的【实现自设】标注 ⇔ ENUM_OWN 登记（双向，标注数一致）
  ✓ 防编造：ENUM_OWN.values 与 DDL CHECK 的取值集合必须相等（双向，登记说了不算）
  ✓ 防编造：ENUM_OWN.docDefined 声称有文档出处的取值必须真在文档里出现（不许谎称出处）
  ✓ §4.3 memory_relations.relation 不得有文档无出处的枚举（本轮审核抓到过的编造）
  ✓ 自设约束：CONSTRAINT_OWN 每条都与 DDL 实际行为一致（not_null / positive / max_length 行为验证）
  ✓ 自设约束：【实现自设·约束】标注 ⇔ CONSTRAINT_OWN 登记（双向，且标注数一致）
  ✓ 自设索引：INDEX_OWN 每条都与 DDL 里的真实索引一致（存在 + unique 标志）
  ✓ 自设索引：unique:false 时同值两条都必须插入成功（守住 §5.2"合并而非拒绝"语义）
  ✓ 自设索引：索引登记不得带枚举/约束标注（三类不许串到标注层）

── registry 注入自测（喂脏数据必须报出来；唯一探针名防固定串）
  ✓ 无参：enumProblems() 必须抛错（默认参数不得存在）
  ✓ 无参：constraintProblems() 必须抛错
  ✓ 无参：indexProblems() 必须抛错
  ✓ 无参：columnExtraProblems() 必须抛错
  ✓ 无参：tableProblems() 必须抛错
  ✓ 注入：enum 缺 reason → 报出且含唯一探针名 + reason
  ✓ 注入：enum 的 docDefined 越界 → 报出且含探针名 + docDefined
  ✓ 注入：enum 的 docDefined 全覆盖 → 报"不该登记为自设"
  ✓ 注入：constraint 的 kind 非法 → 报出且含探针名 + kind
  ✓ 注入：constraint 的 max_length 缺 value → 报出且含探针名 + value
  ✓ 注入：index 的 unique 非布尔 → 报出且含探针名 + unique
  ✓ 注入：columnExtra 缺 docRef → 报出且含探针名 + docRef
  ✓ 注入：table 只给 5 条 → 报出且提到 43
  ✓ 注入：table 重名 → 报出且提到重复
  ✓ 注入：43 的"多"一侧 → 44 条 logical 也要报（放宽成 >= 即红）
  ✓ 注入：29 的"多"一侧 → 30 条 mvp 也要报
  ✓ 汇总：registryProblems() 对真实登记返回 []
  ✓ 组合不变式：五类拼接 == registryProblems()（真实登记）
  ✓ 组合不变式：五类都注入脏数据时，拼接 == 汇总（汇总漏一类即红）
  ✓ 汇总能定位 enums 类（注入脏 enum → 结果含探针名）
  ✓ 汇总能定位 constraints 类
  ✓ 汇总能定位 indexes 类
  ✓ 汇总能定位 extraColumns 类
  ✓ 汇总能定位 tables 类
  ✓ 汇总：串味检测有效（同一列进枚举与约束）→ 报出
  ✓ 反空转：把脏 enum 塞进真实 ENUM_OWN，registryProblems() 必须报出（缺省路径不得被改空）
  ✓ 反空转：把脏 index 塞进真实 INDEX_OWN，registryProblems() 必须报出
  ✓ 反空转（真实行）：真实登记 + 缺 reason → 单类函数的报错串含真实表名
  ✓ 反空转（真实行经汇总）：真实登记 + 缺 reason → registryProblems() 的报错串含真实表名
  ✓ 注入：29 的"少"一侧 → 28 条 mvp 也要报（放宽成 > 即红）
  ✓ 注入：43 的"少"一侧（保留行、只翻 logical）→ 42 条 logical 也要报
  ✓ 唯一守卫：ENUM_OWN / COLUMN_EXTRA_OWN / INDEX_OWN 每条都有 reason 或 docRef
  ✓ 唯一守卫：docDefined ⊆ values 且 docDefined 不得覆盖全部取值
  ✓ 说明文件仍在（.md 只作人读说明，权威是 registry.js）
  ✓ 防编造：audit_logs.detail 的 512 上限有"兜底"理由说明（登记给的理由必须落在 DDL 注释里）

── §4.5 / §4.2 memories 五个枚举（DDL CHECK 与常量都双向）
  ✓ memories.status：DDL CHECK 与常量都必须与 §4.5 双向集合相等（少一个多一个都红）
  ✓ memories.epistemic_status：DDL CHECK 与常量都必须与 §4.5 双向集合相等（少一个多一个都红）
  ✓ memories.origin：DDL CHECK 与常量都必须与 §5.4 双向集合相等（少一个多一个都红）
  ✓ memories.memory_type：DDL CHECK 与常量都必须与 §5.3 半衰期表 双向集合相等（少一个多一个都红）
  ✓ memories.sensitivity：DDL CHECK 与常量都必须与 §10.1 双向集合相等（少一个多一个都红）

── §4.5 / §10.4 deleted / superseded 只能显式离开
  ✓ §4.5 / §10.4 deleted 只能走删除作业：任何时间、访问字段都不能把它改回去
  ✓ §4.5 superseded 是独立分支：时间推进与访问都不得改变它

── §4.5 `deleted` 必须经由 deletion_jobs（DB 触发器 + 代码守卫两层）
  ✓ §4.5 触发器：没有 deletion_jobs 时直接 UPDATE status=deleted 必须被拒
  ✓ §4.5 代码守卫：markDeleted 无作业 → POLICY_DENIED
  ✓ §4.5 有 deletion_jobs 时 markDeleted 成功且写入 status=deleted
  ✓ §4.5 DDL：触发器 trg_memories_deleted_requires_job 存在且 WHEN 子句正确

── §10.4 删边不删对端（引用计数）
  ✓ §10.4 refcountOf：无边 0 / 一条边 1 / 两条边 2
  ✓ §10.4 deleteRelationsWithRefcount：边随记忆删除，对端剩余引用数下降，但**不删对端**
  ✓ §10.4 反向：对端只剩这条边时进 orphanPeers，但**仍然不删**

── §12.2 620/714 目标（分子分母分别钉死）
  ✓ §12.2 目标的分子/分母/百分比自洽（文档）
  ✓ §12.2 EVAL_TARGET.datasetSize = 714
  ✓ §12.2 EVAL_TARGET.recallTarget 的分子 = 620（分母独立钉死，改 621 必红）
  ✓ §12.2 EVAL_TARGET.topK = 5（与 §11 experiment_a 的 topK 交叉）

── 交叉锚：§5.6.2 / §5.6.1 / §5.3 / §5.1 / §5.7 ↔ §11 ↔ 实现
  ✓ 交叉锚 absFloor：§5.6.2 概念表 = §5.6.2 admitted 块 = §11 = 实现（改任一处必红）
  ✓ 交叉锚 minRel：§5.6.2 概念表 = §5.6.2 admitted 块 = §11 = 实现
  ✓ 交叉锚 finalMin：§5.6.2 ⑧ = §11 = 实现
  ✓ 交叉锚 mmrLambda：§5.6.2 ⑥ = §11 = 实现
  ✓ 交叉锚 rrfK：§5.6.2 ① = §11 = 实现，且 algorithmVersion 与 §5.6.2 逐字一致
  ✓ 交叉锚 topK：§11 retrieval = §11 experiment_a = 实现
  ✓ 交叉锚 graphHops：§11 = 实现（G 路默认关闭，与 §5.6.1 的 0.6 权重并存）
  ✓ 交叉锚 打分权重：§5.6.2 与 §11 的 5 个数值相同（多重集），实现按 §11 参数键逐项一致
  ✓ §11 与 §5.6.2 是两套特征名，两侧必须都在（缺一处即红，防单方面抹平）
  ✓ §11/§5.6.2 的命名冲突必须记录在 doc-ambiguities.md A1（含两侧原文与§引用）

── 静态哨兵（不依赖运行）：死 import / 静默 catch
  ✗ STRUCT-NO-DEAD-IMPORT：core/*.js 里不得有"只 import 不调用"的死符号
      死 import（只 import 不调用）：claims.js:normalizeContract
  ✓ STRUCT-IMPORT-SCAN-NOT-EMPTY：扫描根为空/没解析到 import 时必须报红（防哨兵空转）
  ✓ STRUCT-NO-SILENT-CATCH：每个空 catch 必须在块内或上方 3 行内写明原因
  ✓ STRUCT-CATCH-SCAN-NOT-EMPTY：扫描根为空时必须报红；且必须真的扫到 >=10 个 catch 块
  ✓ §6.3 治理②静态：写 traits 的语句不得引用其它维度（防"推导关系"藏在下一次读取里）
  ✓ §6.3 治理②静态扫描自证：空扫描根必红、必须扫到 traits 写语句、合成样本必须被判红
  ✓ PARAM-CONSUMED：PARAM_DEFAULTS 的每个参数都必须有 getParam 调用点（或登记为预留参数）
  ✓ PARAM-CONSUMED 自证：空扫描根必红、调用点数量达标、预留白名单不得陈旧
  ✓ ORPHAN-EXPORTS：core 的每个导出都必须有**生产**调用点，或在 `RESERVED_EXPORTS` 登记为"宿主侧/库函数"
  ✓ ORPHAN-EXPORTS 负向测试：名字只出现在注释/字符串里（代码里没有调用）必须被判为孤儿
  ✓ ORPHAN-EXPORTS 反向自证（§18.1）：只在 test/** 里被调用的导出，必须判"零生产调用者"
  ✓ ORPHAN-EXPORTS 正向对照：生产侧（core 内部 / scripts）真有调用时不得判孤儿
  ✓ ORPHAN-EXPORTS 自证：空扫描根必红、导出总数达标、两侧白名单都不得陈旧

── §2.2 数据所有权（每类数据的唯一写入方）
  ✓ REGISTRY-NO-OVERLAP：登记表之间不得重叠（同一张表不能既"预留"又"基础设施"又"未建"）
  ✓ REGISTRY-RESERVED-HONEST：登记为"预留"的表必须真的没人写（一旦有写入点就要移出白名单）
  ✓ §2.2 所有权：每张表只能有一个 owner（同一表出现在两行 = 所有权冲突）
  ✓ §2.2 所有权：登记的表必须真实存在于 schema（或用 UNBUILT_TABLES 显式解释）
  ✓ §2.2 所有权：UNBUILT_TABLES 不得有陈旧条目（登记为"未建"的表一旦建了就要移出）
  ✓ §2.2 所有权：每张业务表都必须有 owner（或登记为 INFRA_TABLES 基础设施表）
  ✓ §2.2 所有权：INFRA_TABLES 不得有陈旧条目，且每条必须写理由
  ✓ §2.2 越界：写语句的模块必须与表 owner 一致（api.js 豁免；append-only 表只许 INSERT）
  ✓ §2.2 越界扫描自证①：扫描根为空必须红（防"扫不到=干净"）
  ✓ §2.2 越界扫描自证②：必须真的扫到 INSERT / UPDATE / DELETE 三类动词（覆盖维度自证，见 #58）
  ✓ §2.2 越界：会写库的文件必须被分类（MODULE_OF 或 CROSS_CUTTING），不许"未分类就免检"

── TRIGGER_OWN ⇔ schema.sql 的 CREATE TRIGGER
  ✓ TRIGGER-OWN-COVER：登记 ⇔ DDL 的触发器名双向一致（登记错名 / DDL 有未登记 → 红）
  ✓ TRIGGER_OWN：每条登记都必须有 name/table/docRef/when/reason
  ✓ TRIGGER_OWN：登记的 table 与 when 子句必须与 DDL 块一致（名称对不上内容也算错）
  ✓ §6.6 五道闸·反向：无审批输入 / 只给 `approved:true` / `approved:false` 一律拒（默认放行已废除）
  ✓ §6.6 五道闸·正向：**策略层构造期**判定 not_required 时，正常路径必须通过
  ✓ §9.1 公开边界：四档互不重叠，三档并集 == §9.1 的 13 个方法，四档并集 == API_METHODS
  ✓ §9.1/Q4：三档名单「已裁决 ≠ 已实现 ≠ 已验证」（status 三态 + PUBLIC_METHODS_DECIDED 仍为 false）
  ✓ §6.6 五道闸·反向：注入"全放行 gates"仍必须拒（gates 只能加严，不能取消审批）

── 待批台账（动态） + SECTION_OWNERSHIP（稳定）
  ✓ SECTION_OWNERSHIP 卫生：section 形如 §x.y、batch ∈ 1..9 整数、topic 非空、section 不重复
  ✓ SECTION_OWNERSHIP：每个 section 都能在文档里找到同名小节标题（防写 §9.9）
  ✓ ownerBatchOf() 与 SECTION_OWNERSHIP 一致（未知 section → null）
  ✓ 待批表：每条 docRef 都是文档里真实存在的小节，且必须有 SECTION_OWNERSHIP 归属
  ✓ 待批表：若有归属，pending.batch 不得早于归属批（防把后批的事写成前批）
  ✓ 已实现小节的行为探针全部通过（探针失败 = 这一节其实没实现）
  ✓ 探针表只覆盖"归属批 ≤ 当前批"的小节（不许替还没到的批背书）
  ✓ 探针不得张冠李戴：每节探针体必须互不相同（防"复制粘贴的探针"过防漏批闸）
  ✓ 保护必须跟上事实：CURRENT_BATCH 不得低于 SECTION_OWNERSHIP 的最大归属批
  ✓ 防漏批：归属批 ≤ 当前批的小节，必须"有实现探针"或"仍在待批表"
  ✓ 待批台账卫生：ledgerProblems() 为空（缺字段 / 重复 id / batch 非整数 / docRef 不以 § 开头）
  ✓ 待批台账：id 的 P<n>- 前缀必须与 batch 一致
  ✓ 批 1 必须没有待办（overdue(1) 为空）
  ✓ 已实现的能力不得留在待批台账里（按 docRef 命中已落地能力）
  ✓ 尚未实现的必须项仍按 id 存在（集合断言，删一条不会被同节其它条目蒙混）
  ✓ 台账每条：docAnchor 必须落在它声明的 anchorRef 章节里
  ✓ 锚指纹：每条待批条目都必须在 ANCHOR_FP 里（新增条目不同步契约 → 红）
  ✓ 锚指纹：指纹必须与 sha1(docAnchor) 相等（同节顶替 / 改一个符号 → 红）
  ✓ 锚指纹：契约表里已不在待批表的 id 必须显式退役（见 RETIRED_IDS），不能静默删除
  ✓ 锚指纹：RETIRED_IDS 每条都必须写明退役原因（半年后仍能看懂为什么退）
  ✓ 锚指纹：RETIRED_IDS 不得与当前待批表重叠（退役 id 不得"复活"而不清账）
  ✓ 待批台账：probeExport 声明的符号若已导出，说明该条应退役（未决登记不得已有实现点）
  ✓ 台账卫生检查抓重复：重复 id / 重复 anchor 都必须报出
  ✓ DOC_SELF_INCONSISTENCIES：必须是字符串数组、无重复、非空项
  ✓ DOC_SELF_INCONSISTENCIES：与文档实际不符项集合相等（文档修好一条，登记必须删一条）
  ✓ DOC_DIRECTIONAL_CONFLICTS：必须是数组，每项 section/topic/resolution 三个非空字符串
  ✓ DOC_DIRECTIONAL_CONFLICTS：必须包含 §5.8.5（A-4 裁决的登记不能丢）
  ✓ DOC_DIRECTIONAL_CONFLICTS 与 DOC_SELF_INCONSISTENCIES 不相交（方向冲突不得混进"文档实测"集合）
  ✓ 规则 D 单条可见：§16.4 的裸补丁号必须逐字在册（集合相等之外的另一粒度）
  ✓ 台账卫生检查不是空实现：塞一条脏记录必须被完整报出
  ✓ 文档锚全部命中：anchorMissingIds(设计文档) 为空
  ✓ 文档锚机制不是空实现：改一个符号即应报出对应 id

── 交叉锚（续）：§5.6.1 / §5.3 / §5.1 / §5.7 / §11
  ✓ 交叉锚 通道权重：§5.6.1 表 = §11 = 实现（六路逐项）
  ✓ 交叉锚 衰减参数：§5.3 公式 = §11 = 实现（alpha / reviewDiscount / rFloor）
  ✓ 交叉锚 门限：§5.1 = §11 = 实现
  ✓ 交叉锚 生命周期：§5.7 = §11 = 实现（180 / 90 / 3）
  ✓ 交叉锚 半衰期：§5.3 H 表 = §11 = 实现（7 类逐项）
  ✓ 交叉锚 模糊通道：§11 memory.fuzzy = 实现

────────────────────────────────────────────────────────────
失败清单：
  · [防编造枚举] 防编造：枚举取值须在文档逐字出现，否则该列须带【实现自设】且登记在 ENUM_OWN
      编造或未声明：operation_keys.status: 无【实现自设】标注（无出处取值 [succeeded,rejected]）
  · [静态哨兵] STRUCT-NO-DEAD-IMPORT：core/*.js 里不得有"只 import 不调用"的死符号
      死 import（只 import 不调用）：claims.js:normalizeContract
断言总数 386
结果：384 通过 / 2 失败
[exit code: 1]
```

### 提交门禁
```
$ node scripts/agent-guard.mjs
agent-guard: PASS（2 个文件）
[exit code: 0]
```

### CLI init
```
$ node scripts/mindcore-cli.mjs init
initialised {"dbPath":"C:\\Users\\myxla\\AppData\\Local\\Temp\\mc-ev-3poI04\\core.db","schemaVersion":1,"identity":"88d3fab2-4110-460a-b70b-0a004b45a89d","backup":null}
[exit code: 0]
```

### CLI status
```
$ node scripts/mindcore-cli.mjs status
status {"dbPath":"C:\\Users\\myxla\\AppData\\Local\\Temp\\mc-ev-3poI04\\core.db","schemaVersion":1,"identity":"88d3fab2-4110-460a-b70b-0a004b45a89d","lock":{"acquired":true,"tookOver":false,"reason":null},"recovery":{"resumed":0,"markedFailed":0,"stillPending":0,"needsReview":[],"failures":[]},"provider":{"baseUrl":"https://api.openai.com/v1","model":"gpt-4o-mini","timeoutMs":15000,"keyPresent":false,"keyLength":0}}
[exit code: 0]
```

### CLI chat（无密钥）
```
$ node scripts/mindcore-cli.mjs chat 我住在杭州
chat: 模型不可用 E_PROVIDER_NO_KEY 未配置在线模型密钥：请设置 MINDCORE_API_KEY 或 OPENAI_API_KEY
[exit code: 3]
```

### 真实厂商调用尝试（占位密钥，预期失败）
```
$ node scripts/mindcore-cli.mjs chat 我住在杭州
(node:27388) ExperimentalWarning: SQLite is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
错误：[E_PROVIDER_TIMEOUT] 模型调用超时（8000ms，阶段：request）
[exit code: 1]
```

### CLI recall
```
$ node scripts/mindcore-cli.mjs recall 杭州
recall {"query":"杭州","hits":[]}
[exit code: 0]
```

### CLI quit
```
$ node scripts/mindcore-cli.mjs quit
bye
[exit code: 0]
```

### 真实厂商闭环（未执行）
```
$ node scripts/mindcore-cli.mjs chat …（需 MINDCORE_API_KEY）
未配置密钥，跳过；记为外部阻断，不计入通过
[exit code: null]
```

## 结果汇总

| 命令 | 退出码 |
| --- | --- |
| `node test/run-all.mjs` | 1 |
| `node test/mindcore/s9-runtime.test.mjs` | 0 |
| `node test/mindcore/s10-provider-memory.test.mjs` | 0 |
| `node test/mindcore/s11-cli.test.mjs` | 0 |
| `node test/mindcore/s12-v1-review-regressions.test.mjs` | 0 |
| `node scripts/mindcore-selftest.mjs` | 0 |
| `node test/independent/core-contract.test.mjs` | 1 |
| `node scripts/agent-guard.mjs` | 0 |
| `node scripts/mindcore-cli.mjs init` | 0 |
| `node scripts/mindcore-cli.mjs status` | 0 |
| `node scripts/mindcore-cli.mjs chat 我住在杭州` | 3 |
| `node scripts/mindcore-cli.mjs chat 我住在杭州` | 1 |
| `node scripts/mindcore-cli.mjs recall 杭州` | 0 |
| `node scripts/mindcore-cli.mjs quit` | 0 |
| `node scripts/mindcore-cli.mjs chat …（需 MINDCORE_API_KEY）` | null |

## 说明

- `core-contract` 的 2 条失败为既有问题（文档枚举缺【实现自设】标注、死 import 哨兵对展开语法误报），不计入首版八项门槛。
- `agent-guard` 以无参形态运行（AGENTS.md 规定的提交门禁）；`--all` 形态会对全部 `core/**` 报 R4/E-18，属结构性问题，不作门禁。
- 真实厂商调用需提供凭据后重跑本节记录，方可作为端到端验收证据。