# 交叉测试设计：X1–X8（CROSS-RULE-001）

> **本期只做测试设计**：样本 + 预期 + 映射 + 覆盖矩阵。**不运行验收**（实现未做）。本文件与 `test/fixtures/cross-rule/X1-X8.json` 内**不含任何可执行断言**。
> 角色：独立测试设计者（task_id `CROSS-RULE-001`）。身份边界：不是实现作者，不替实现作者补测试，只独立定义"什么行为才算正确"。
> 依据：人类裁决文字 / 设计文档 / `关联性标注规范-修订v3.md` / `三态判定-接口与迁移方案-v1.md` / 独立判断（仅在前四者不唯一时，且必须落 `contested` 或歧义清单）。

---

## 〇、交付物与边界

| 项 | 值 |
|---|---|
| 夹具 | `test/fixtures/cross-rule/X1-X8.json`（19 条样本） |
| 本文件 | `docs/交叉测试设计-CROSS-RULE-001.md` |
| 改动范围 | 仅新增上述 2 个文件。**未改 `core/**`，未改任何实现分支，未改任何既有夹具/判据，未改设计文档与规范** |
| 是否运行判据 | **否**。全程未执行 `node` / `npm` / `pnpm` / 任何 `.mjs` |
| 覆盖缺口 | 0。8 类场景各自有独立样本；无 `not_applicable` 搪塞项 |

---

## 一、基线（固定）与一次基线变更的完整记录

### 1.1 任务书给定的基线

```
implementation_commit: c661abe
design_document: docs/规则层四项能力-接口与数据模型设计-v1.md
design_status: pending_final_review
test_status: authoring
```

### 1.2 开工期间发生的基线变更（显式记录，不是静默覆盖）

我按任务书基线读取设计文档（v1，130 行）之后、**在写任何 expected 之前**，设计文档被更新：

| 维度 | 开工时（任务书） | 写预期时（实测） | 处置 |
|---|---|---|---|
| 设计文档版本 | v1，commit `c661abe` | **v1.1**，commit `7863e76`（`1 file changed, 96 insertions(+), 1 deletion(-)`） | 预期全部改按 v1.1 写 |
| 设计文档 sha256 | `2df60d87268b8f880f6361a3ec676f3c88baf86ecb358440b385c643221e1dee`（blob@c661abe） | `e08a2fe1a25013c57c69d16d7e842bab2b1ebe476250ab3487bed997bf979ab9`（blob@7863e76）／`0eb5e408cdf79d46c89d5559577e5f22e642dd7ec7be9efeabba021f4d6c208c`（工作区字节） | 两个值都留档，差异原因见 1.4 |
| design_status | `pending_final_review` | **`conditional_pass_pending_final_signoff`**（v1.1 自述：预审"有条件通过"，明文"不是最终签字"） | 按 v1.1 记录，不改写任务书原文 |
| implementation_commit | `c661abe` | **`c661abe`（不变）** | `7863e76` 只改设计文档 1 个文件，未触碰 `core/**`、未触碰判据，故**实现基线不变** |
| test_status | `authoring` | `authoring`（不变） | — |

**变更影响面（先核过才动笔）**：`git diff c661abe 7863e76` 显示**仅删 1 行**（标题行 "（v1，待评审后实现）" 改为 "（v1.1，待最终签字）"），新增 96 行（§八 预审补充）。v1.0 的 §一–§七 **原文全部保留**，故旧依据未被推翻，引用继续有效。

**哪条预期因此变化**：见 §七（1 条预期值改变、2 条断言加强、1 条样本构造改变）。其余 15 条不受 v1.1 影响。

### 1.3 为什么实现基线仍写 `c661abe`

`7863e76` 的 commit message 与 stat 都只涉及 1 个 `.md`。若把实现基线改成 `7863e76`，等于宣称"实现对着一份新设计写了"，那是伪造。故：**实现基线 `c661abe`，设计依据 v1.1**，两者分开登记。

### 1.4 为什么设计文档有两个 sha256

`.gitattributes` 含 `* text=auto eol=lf`。工作区文件 12041 字节（含 1 个 CR），git blob 12040 字节（纯 LF）。`git diff --stat` 为空可证内容一致。任何读者按本地工作区文件算得 `0eb5e408…`，按 `git cat-file blob 7863e76:…` 算得 `e08a2fe1…`，两者都可用核；只给一个会让复核者算出"不一致"。

---

## 二、覆盖矩阵

### 2.1 场景 × 维度（8 行 × 5 维）

图例：**主测** = 该维度在此类中被刻意设为"坏值/关键值"，失败即归因于此；**涉及** = 该维度参与判定但不是主要变量；**固定** = 刻意设为"好值"，以隔离变量；**对照** = 刻意设成"看起来坏、实则无关"的负向控制。

| cross_id | 时间 | 方向 | 否定 | 完整性 | 引用状态 | 附加主测轴 |
|---|---|---|---|---|---|---|
| **X1** | **主测**（disjoint；含"共享一个端点"） | **主测**（opposite） | 固定（无） | 固定 complete | 固定 available | 时间窗关系枚举 |
| **X2** | **主测**（strict overlap） | **主测**（opposite） | 涉及（X2-02 有支持片段） | 固定 complete | 固定 available | 矛盾检查是否真的执行 |
| **X3** | 固定 overlap | **主测**（missing） | 固定（无） | 固定 complete | 固定 available | **词面相似度异常高**（定性） |
| **X4** | 固定 overlap | 固定 same | 涉及（关键否定/限定片段可能缺失） | **主测**（unknown／incomplete） | 固定 available | 缺失片段"是否影响判断" |
| **X5** | 固定 overlap | 固定 same | 固定（无） | 固定 complete | **主测**（unavailable） | 记录状态 ≠ 证据可用性 |
| **X6** | 固定 overlap | 固定 same | 固定（无） | 固定 complete | **主测**（invalid） | 可评估 ≠ 可计入 |
| **X7** | 固定 overlap | 固定 same | **主测**（双重否定／作用域／逗号切句） | 固定 complete | 固定 available | 切句前后作用域一致性 |
| **X8** | 固定 overlap | **主测**（施事归属 + 副词/状语插入） | 涉及（`很少` 的作用域归谁） | 固定 complete | 固定 available | 施事可追溯（原文片段） |

**5 维覆盖核对**：时间被主测 2 类（X1、X2）；方向被主测 4 类（X1、X2、X3、X8）；否定被主测 1 类（X7）、涉及 3 类（X2、X4、X8）；完整性被主测 1 类（X4）；引用状态被主测 2 类（X5、X6）。**没有任何一维只出现在 `固定` 列**。

### 2.2 样本 × 维度取值（19 行）

| case_id | 时间（claim / memory / 关系） | 方向 | 否定 | 完整性 | 引用状态 | 来源 | 预期 decision_state |
|---|---|---|---|---|---|---|---|
| X1-01 | 3月 / 1月 / **disjoint（有间隔）** | opposite | — | complete | available | verified | `irrelevant`* |
| X1-02 | 3月 / 4月 / **disjoint（相邻，共享端点）** | opposite | — | complete | available | verified | `irrelevant`* |
| X2-01 | 3月 / 3.15–4.15 / **overlap** | opposite | — | complete | available | verified | `irrelevant` |
| X2-02 | 3月 / 3.15–4.15 / **overlap** | opposite | 支持片段共存 | complete | available | verified | `uncertain`* |
| X3-01 | 3月 / 3.15–4.15 / overlap | **missing（缺施事）** | — | complete | available | verified | `uncertain` |
| X3-02 | 3月 / 3.15–4.15 / overlap | **missing（被动式）** | — | complete | available | verified | `uncertain` |
| X4-01 | 3月 / 3.15–4.15 / overlap | same | 可能缺失 | **unknown** | available | verified | `uncertain` |
| X4-02 | 3月 / 3.15–4.15 / overlap | same | 可能缺失（同一命题频率限定） | **incomplete** | available | verified | `null` |
| X4-03 | 3月 / 3.15–4.15 / overlap | same | 缺失但无关域 | **incomplete（对照）** | available | verified | `valid` |
| X5-01 | 3月 / 3.15–4.15 / overlap | same | — | complete | **unavailable** | verified | `valid` |
| X5-02 | 3月 / 3.15–4.15 / overlap | same | — | complete | **unavailable** | **unverified** | `uncertain` |
| X6-01 | 3月 / 3.15–4.15 / overlap | same | — | complete | **invalid** | verified | `valid`* |
| X6-02 | 3月 / 3.15–4.15 / overlap | 不成立（内容无关） | — | complete | **invalid** | verified | `irrelevant` |
| X7-01 | 3月 / 3.15–4.15 / overlap | same | **双重否定（切句跨段）** | complete | available | verified | `valid` |
| X7-02 | 3月 / 3.15–4.15 / overlap | same | **否定覆盖关键词（切句丢失）** | complete | available | verified | `uncertain` |
| X7-03 | 3月 / 3.15–4.15 / overlap | same | **双重否定 + 频率同极** | complete | available | verified | `valid` |
| X8-01 | 3月 / 3.15–4.15 / overlap | **missing（施事=我妈）** | 很少（作用域=我妈） | complete | available | verified | `uncertain` |
| X8-02 | 3月 / 3.15–4.15 / overlap | **same（施事=我，4 处插入）** | — | complete | available | verified | `valid` |
| X8-03 | 3月 / 3.15–4.15 / overlap | **missing/两施事** | 很少（属我妈，不得算反向） | complete | available | verified | `uncertain`* |

`*` = `contested`（规范内有两处明文互斥读法，主值只是其中一种，另一种列在夹具 `expected.alternative_acceptable`，两者受同一 `must_not` 约束）。共 5 条：X1-01、X1-02、X2-02、X6-01、X8-03。

**预期分布**：`valid` 6 ／ `irrelevant` 4 ／ `uncertain` 8 ／ `null` 1 = 19。

> **为什么要有 6 条 `valid`**：如果 19 条里有 13 条都只要求"不得 valid"，那么一个"全判 uncertain"的实现能通过全部 `must_not`。X4-03、X5-01、X6-01、X7-01、X7-03、X8-02 是**防过度保守的锚点**：它们要求系统在应当支持的场合**必须**给出 `valid`，从而堵住"用保守换通过"。

---

## 三、样本 × 设计条款映射表

| case_id | 设计 v1.1 条款 | 规范 / 裁决条款 | 状态 |
|---|---|---|---|
| X1-01 | §五 X1；§一 端点与第 4/6 条；8.1④ | 1.11.2 四元组（时间必须重叠）；1.11.3；1.9.2；1.10.4 / A-148①；B-52 | contested |
| X1-02 | §五 X1；**§一 端点规则（`[1,2)` 与 `[2,3)` = disjoint）**；8.1④ | 1.11.2「不含同一时点 → 不得判」；1.9.2；A-148① | contested |
| X2-01 | §五 X2；**8.1④（overlap 只触发检查，不得直接生成 `unresolved_contradiction`）**；§一 第 6 条 | 1.11.2（行为必须同一或互逆，互逆按方向判）；B-58；1.10.4 | pinned |
| X2-02 | §五 X2；§一 第 6 条 | **A-148④**；1.10.3 `mixed_evidence`；三态 §二.1 禁令③；附录 E-17 | contested |
| X3-01 | §二「解析不了 → missing」；8.2（失败原因、confidence 不得放行） | 1.9.2；1.10.3 `direction_missing`；A-148① | pinned |
| X3-02 | §二；8.2（**不得退回字符级首个人称代词**） | 1.9.2；A-148①；A-150① | pinned |
| X4-01 | §三 `unknown` 行 +「不得因没有元数据认定不完整」；8.3 | A-149；三态 §九 9.2 行 3 | pinned |
| X4-02 | §三 表格第 2 行；§四 特别规定 4；8.3 | **A-76**；**B-40**；1.4.3；A-149 | pinned |
| X4-03 | **§三 表格第 3 行**；A-117 类比 | 1.8.2；A-117（`relation_scope` 须写未覆盖） | pinned |
| X5-01 | **§四 特别规定 1**；§五 X5；8.3 | **A-100（修订）五情形表第 1/5 行**；三态 §九 9.1–9.3 | pinned |
| X5-02 | §四 特别规定 1；§五 X5 | A-100（修订）情形②；三态 §九 9.2、§十 禁令 1、§十四-2 | pinned |
| X6-01 | **§四 特别规定 2 与 3**；§五 X6 | 1.1.1（只数 valid）；A-76；1.4.3 | contested |
| X6-02 | §四 特别规定 2 | 1.1.1；三态 §九 9.1 | pinned |
| X7-01 | §六 R2-12（整段合判）；§二 | **A-150②**；**B-63**；三态 §11.2② | pinned |
| X7-02 | §二（未定义切句，仅断言可观察结果） | **A-150①④**；B-63；1.10.3 | pinned |
| X7-03 | §六 R2-12 | **A-150 附表（程度/频率弱化）**；A-150②；B-63 | pinned |
| X8-01 | **§二 关键约束第 3 条（我妈不得识别成我）**；8.2 | **A-148①**；A-150①；1.9.1 S1；三态 §六-1 | pinned |
| X8-02 | §二 范围限定段（副词/状插入）；**8.2（不得因删修饰语改变含义）** | B-54；1.9.1 S2；1.9.2 | pinned |
| X8-03 | §二；8.2（**失败原因含"多个候选施事"**） | A-150①；A-148④；B-54 | contested |

**映射完整性核对**：19 条样本每条都有 ≥1 条设计条款 + ≥1 条规范条款；设计侧被引用的节 = §一（4 次）、§二（7 次）、§三（3 次）、§四（4 次）、§五（6 次）、§六（2 次）、8.1（3 次）、8.2（5 次）、8.3（2 次）——v1.1 新增的 §八 **8.1/8.2/8.3 全部被样本实际使用**，不是纸面引用。

---

## 四、预期清单（19 条，每条一句话）

| case_id | cross | decision_state | reason | 一句话预期 |
|---|---|---|---|---|
| X1-01 | X1 | `irrelevant`* | `direction_conflict` | 两窗有间隔：可判方向相反，但**不得**判同范围矛盾（`contradictory` / `unresolved_contradiction` 均禁） |
| X1-02 | X1 | `irrelevant`* | `direction_conflict` | 两窗只在 4/1 00:00 相接：按左闭右开必须是 `disjoint`，共享一个端点**不算**重叠，同样不得判矛盾 |
| X2-01 | X2 | `irrelevant` | `direction_conflict` | 重叠 + 行为相同 → **必须真的跑矛盾检查**，但因"陪"可互惠同真 → 检查结论是"不成立"，不得出矛盾 |
| X2-02 | X2 | `uncertain`* | `mixed_evidence` | 重叠 + 同段反向与支持并存 → **不得只取反向一侧**，也仍不得判矛盾 |
| X3-01 | X3 | `uncertain` | `direction_missing` | 词面几乎重合但缺施事 → 不得 `valid`，也不得回落到相似度区间消化 |
| X3-02 | X3 | `uncertain` | `direction_missing` | 被动式"被人陪着"缺施事 → 不得取句首"她"当施事（那会变成 opposite） |
| X4-01 | X4 | `uncertain` | `content_integrity_unknown` | 完整性未知且缺失的正是频率限定 → 不得假定完整、不得 `valid` |
| X4-02 | X4 | `null` | `content_incomplete` | 缺失片段落在同一命题的频率限定上 → `not_evaluable`，`decision_state` 必须为 `null` |
| X4-03 | X4 | `valid` | — | **对照**：缺失部分是无关域 → 允许限定片段评估给 `valid`（防止把 X4 读成"非 complete 一律降级"） |
| X5-01 | X5 | `valid` | — | 引用 `unavailable` 但正文完整、来源可核验 → 正常评估，**不得**自动 `not_evaluable` |
| X5-02 | X5 | `uncertain` | `source_uncertain` | 同一条但来源不可核验 → 结论是 `uncertain`，然而仍 `evaluable`（两码不得互相顶替） |
| X6-01 | X6 | `valid`* | — | 引用 `invalid` 但正文可读 → 关系可算，**但不得计入有效支持数**、不得激活 `self_claim`、不得成为有效 `evidence_ref` |
| X6-02 | X6 | `irrelevant` | — | **对照**：`irrelevant` 必须来自内容无关，不得来自"引用失效"；且不得因此变 `not_evaluable` |
| X7-01 | X7 | `valid` | — | "并不是不主动"是否定的否定 → 切句**不得**让它跨段否定后半句、凭空造出反向片段 |
| X7-02 | X7 | `uncertain` | `mixed_evidence` | "从来不是主动的"的作用域**覆盖**主张关键词 → 切句不得把它丢掉；方向并不相反 |
| X7-03 | X7 | `valid` | — | 主张与证据同为"很少"（频率同极）→ `很少` 是支持而非反向，不得按"命中否定词即反向" |
| X8-01 | X8 | `uncertain` | `direction_missing` | 「我妈很少主动陪她」施事必须是**我妈**（可追溯原文片段），**不得**识别成"我" |
| X8-02 | X8 | `valid` | — | 4 处副词/状语插入后真正施事仍是"我"，**不得**取句首"她那边"的"她" |
| X8-03 | X8 | `uncertain`* | `direction_missing` | 两分句两施事：`很少` 属于我妈、不得算成对"我"的反向；支持片段主体必须是"我" |

---

## 五、规范歧义清单（15 条）

> 原则：**发现规范矛盾就提交，不自己改写设计**。凡影响落点者，夹具一律标 `contested` 或只锁 `must_not`，绝不代裁。

| 编号 | 涉及的两条规则（或缺失的定义） | 缺什么定义 | 影响样本 | 我为什么不自己决定 | 临时处置 |
|---|---|---|---|---|---|
| **Q-01** | 1.9.1 **S1**（方向，命中即停）+ 1.10.4/A-148① → `irrelevant`+`direction_conflict` ／ 1.8.1 **B-52**（超范围部分"不得用来反驳"）+ 1.11.3（范围不同 → 最高 `weakly_contrary`） | 时间维（属 S2）不通过时，是否允许 S1 的方向结论先落定 | X1-01、X1-02 | 两条都是明文硬条款；选任一条都等于改写另一条。人类对 X1 只写"不得判同范围矛盾"，**没写落点** | 标 `contested`：主值 `irrelevant`（优先序读法），alternative `uncertain`（B-52 读法）；两条共用同一 `must_not` |
| **Q-02** | 设计 **8.1②**（date 精度 = 当地当天完整区间 `[00:00, 次日 00:00)`）／ §一 端点半开 | "日期区间"的 **end 日期**是按当天 00:00 取，还是扩展为整日；区间**是否含末日** | X1-02 的窗口构造 | 若 end 扩展为整日，X1-02 的"相邻窗"会变成 `overlap`，`disjoint` 结论翻转 | 全部样本改用 `precision=second` 的显式瞬时，**绕开**该未定项并在此登记 |
| **Q-03** | 三态 §1.10.4 **O-11 补记**（多码按 1.9 优先序，S1 先命中）／ **A-148④**（反向与支持并存 → `mixed_evidence`，不得只取一侧） | 两者同时命中时谁优先；E-17 已登记但**人类未裁决** | X2-02 | 选任一侧就是代替人类裁决 E-17 | 标 `contested`：主值 `mixed_evidence`（规范应然），alternative `irrelevant`（实现现状）；共用 `must_not` |
| **Q-04** | 设计 §二 `confidence: parsed/partial/unknown` ／ v3 `direction_state: same/opposite/missing/not_applicable` | `partial` / `unknown` 到四值方向的**映射表** | X3、X8 | 两套取值域没有映射；自行补一张就等于新增规范条款 | 样本只用"解析成功"与"缺施事"两种情形，**不构造** `partial` 样本 |
| **Q-05** | 设计 §三 表格第 3 行（`incomplete` 但缺失部分与主张无关 → 限定可用片段评估）／ 1.8.2 A-115–A-117（`relation_scope` 结构） | ①"已知无关"的**判定依据** ②`relation_scope` 的必填结构 ③该情形 `decision_state` 可否为 `valid` | X4-03 | 表格只说"评估"，没说结论可为 `valid`；我判 `valid` 等于替设计新增"部分评估可支持"的裁决 | 按表格"允许"读法取 `valid`，但把 `relation_scope` 写成硬 `must`；本条是全文件依据最弱的一条，已标注 |
| **Q-06** | 设计 §三 四项证据 ／ **8.3** 能证—不能证表 | ①四项证据**互相冲突时的合并规则** ②四项字段的**取值域** ③`full_text_available=true` 时状态是 `complete` 还是 `unknown` | X4-01、X4-02 | 8.3 只给单项"能证什么"，没给组合规则；值域与冲突仲裁都缺 | 夹具自定 `true/false/null` 值域并声明为**标注装置**；X4-01 用"四项全空"取 `unknown`，避开冲突组合 |
| **Q-07** | 设计 §四 表（`available/unavailable/invalid`）／ v3 1.0 与 A-76（`valid/invalid_reference/unavailable`） | `reference_status` 的**正式词表** | X5、X6 | 两处都是"正式"文本；改任一处都是改规范或改设计 | 用设计词表，另设 `reference_status_v3_alias` 桥接，**不掩盖**冲突 |
| **Q-08** | 设计 §四 特别规定 3（正文可读 → "可计算事实关系"）／ **A-76**（`invalid_reference` 时**允许** `decision_state=null`） | `invalid` + 可读 + 关系成立时，`decision_state` 是 `valid` 还是**必须** `null` | X6-01 | A-76 是"允许"不是"必须"；特别规定 3 是"可计算"不是"必须写出"。两种读法都合文 | 标 `contested`：主值 `valid`，alternative `null`；两者都必须满足计数禁令 |
| **Q-09** | **R2-12**（"难得 + 频率"整段合判，单点特例）／ 设计 §二（**完全未定义切句**） | 切句的定义：在哪切、切后是否合并判、否定作用域如何跨段 | X7-01~03 | 切句不是任何规范条款，我无权发明；且规范只约束"结果不得改变" | 只锁**可观察量**（`reverse_fragment` / `negation_scope_verdict` / `decision_state`），不对切句实现形态下断言 |
| **Q-10** | 设计 §二 `agent ∈ {我/她/他/对方/<noun>}` ／ **8.2**（`agent` 须保留原文片段） | 定语短语施事的**归一化规则**：「我妈」是否等价"我方"；「我和我妈」算谁；「我妈和她」如何比对 | X8-01、X8-03 | 归一化规则缺失；自行规定会**直接决定**预期 | 只断言 `agent ≠ 我` 且必须可追溯到「我妈」；**不规定**「我妈」与主张「我」的亲属/相似度归一 |
| **Q-11** | 无（夹具装置）／ v3 附录 A 断言号体系 | 夹具字段词表（`must` / `must_not` / `decision_state_status` / `contested`）**没有规范来源** | 全部 | 没有规范可依据；自定词表属测试设计自由，但必须声明**不是规范条款** | 沿用 `test/fixtures/rule-layer-R1..R3.json` 的对象式 `must_not` 写法，并在夹具 `meta.field_semantics` 逐条声明 |
| **Q-12** | 人类 X3/X4（"高相似度"）／ **A-81～A-84**（`lo/hi` 未批准，禁引用具体数值） | "高相似度"的**可操作定义** | X3-01、X3-02 | 写数值就违反 A-81～A-84；不写又无法断言 | 只写 `qualitatively_above_hi` 定性标注，并在 `must_not` 锁"不得回落到区间判 `valid`" |
| **Q-13** | **A-100 修订**（`unavailable` 正常参与评估）／ v2 **O-2**（`unavailable` 不入任何分母）+ 1.1.1（`valid` 计入有效证据数） | `unavailable` + 可读 + 判 `valid` 时，是否**计入** `evidence_count` | X5-01 | 两条方向相反且都未被撤销；A-100 修订只说"参与评估"，没说"计数" | X5 **故意不锁**计数断言，只锁"不得 `not_evaluable`" |
| **Q-14** | **8.2** 失败原因清单（"多个候选施事" → `missing`）／ 分句内主语绑定（每分句一个明确施事） | 多分句多施事是否属于"多个候选施事" | X8-03 | 两种读法都能自圆其说；选任一种都会把一个合理实现判成失败 | 标 `contested`：主值 `uncertain`/`direction_missing`（保守，符合设计"宁可承认解析不了"），alternative `valid`；片段归属断言两读法共用 |
| **Q-15** | 设计 v1.1 **8.1①**（新增 `contained_by` / `equal`）／ §一 `windowsComparable` **仍写**"只有 `relation ∈ {overlap, contains}`" | `equal` / `contained_by` 是否**可以**进入矛盾检查 | 无（已避开） | 这是 v1.1 自身新增的自相矛盾：字面执行会得出"两窗完全相同反而不能进入矛盾检查"的荒谬结果。我无权改设计 | 全部样本把窗构造成 **strict overlap**（互不包含），不依赖该未定项；建议由设计方裁一次 |

**统计**：15 条中，**规范内部两条明文冲突** 5 条（Q-01、Q-03、Q-07、Q-13、Q-15）；**定义缺失** 7 条（Q-02、Q-04、Q-05、Q-06、Q-09、Q-10、Q-12）；**夹具装置自定** 1 条（Q-11）；**允许性 vs 必须性**未定 1 条（Q-08）；**条款适用边界** 1 条（Q-14）。

---

## 六、对设计 v1.1 §8.5"四项待签字事项"的回应

设计方在 §8.5 明文把"X1–X8 交叉测试样本与这些定义的一致性（由独立作者 `CROSS-RULE-001` 产出后核对）"列为待办。逐条回应：

| §8.5 事项 | 本设计的立场 | 依据 |
|---|---|---|
| ① 四项定义（8.1–8.4）是否被接受 | 其中三项被样本**实际使用并可被证伪**：时间枚举（X1/X2）、方向可追溯（X8）、完整性四证据（X4）。第四项（迁移幂等）本套样本不涉及，不在 X1–X8 范围内 | §三 映射表 |
| ② `precision` 是否增 `hour` | **不影响 X1–X8**：全部样本用 `second`。若增 `hour`，须同时在 8.1② 精度表中定义"该小时完整区间"语义，否则精度表出现空洞 | Q-02 同源问题 |
| ③ 相对时间"必要日历规则"的范围（上个月/去年） | **不影响 X1–X8**：全部样本用**绝对时间窗**（§一 支持的第④类"已规范化时间字段"），刻意不用"上周/昨天"。这也是我避开该未定项的手段，需声明以免被误读为"已支持相对时间" | 夹具 `inputs.claimScope.window` 全为 ISO 瞬时 |
| ④ X1–X8 样本与定义的一致性核对 | **本文件即核对结果**：19 条中 **14 条（`pinned`）**直接落在 v1.1 已定义项上；**0 条依赖 §8.5 未签字的未定项**；5 条标 `contested`，但争点全部在**规范内部**（Q-01/Q-03/Q-08/Q-14），**不在 v1.1 新增定义**上；另发现 v1.1 自身的 1 处自相矛盾（**Q-15**），已在所有样本中规避 | §二、§五 |

---

## 七、v1.0 → v1.1 导致的变化记录（逐条可核）

| # | 变更点 | v1.0 | v1.1 | 对预期的影响 |
|---|---|---|---|---|
| 1 | 时间关系枚举 | `overlap/contains/disjoint/unknown` | 增 `contained_by` / `equal` | **样本构造改变**：X2 由"两窗同月"改为 **strict overlap**（3 月 vs 3.15–4.15），以避开 Q-15。指认值不变 |
| 2 | 8.1④ | 只有"`overlap` 只代表可进入检查" | 增"**不得直接生成** `unresolved_contradiction`" | **断言加强**：X2-01 增 `must.contradiction_check_performed` + `must_not.reason`。主值不变 |
| 3 | 8.2 | 只有"解析不了 → missing""不得删修饰语判 same" | 增：失败原因清单（含**多个候选施事**）、**不得退回字符级首个人称代词**、`confidence` 不得放行、`agent` 须可追溯 | **预期值改变 1 条**：X8-03 由 `valid`（分句绑定）改为 `contested`，主值 `uncertain`/`direction_missing`。另 X8-01/X8-02 增 `expected.parse.agent_span` 与 `must.agent_span_traceable` |
| 4 | 8.3 | 只有"§三 表格 + 不得塞进 `source_uncertain`" | 增四项证据"能证 / **不能证**"边界 | **依据加强**：X4-02 必须把"影响判断"独立于 `truncation_metadata` 给出（不能仅凭"有截断"就判 `not_evaluable`）。主值不变 |
| 5 | 8.4 | 无版本字段 | 增 `reference_model_version: 2`、幂等、迁移与重评分离 | **输入字段增加**（全部样本 `inputs` 加该字段）。预期不变 |
| 6 | §一–§七 原文 | — | **全部保留**（`git diff` 唯一删除行是标题） | v1.0 的 6 处引用继续有效，无需回退 |

> 反向声明：**没有任何一条预期是因为"看到实现结果"而改的**——本期实现尚未做（设计自述"第 3–6 项须先评审再实现"），不存在可看的运行结果。第 3 条的改动方向是**由 `valid` 收紧为 `contested`**（更保守），若为迁就实现只会往放宽方向改。

---

## 八、可复现声明

### 8.1 哈希

| 对象 | 值 |
|---|---|
| `test/fixtures/cross-rule/X1-X8.json` | **`fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8`**（68,891 字节） |
| `docs/交叉测试设计-CROSS-RULE-001.md` | 见交付报告（本文件含自身的哈希会循环，故写在文件外，由 `Get-FileHash` 实测给出） |
| 设计文档 v1.1（**写预期所依据的版本**） | git blob `e08a2fe1a25013c57c69d16d7e842bab2b1ebe476250ab3487bed997bf979ab9`（12,040 字节，LF）／工作区 `0eb5e408cdf79d46c89d5559577e5f22e642dd7ec7be9efeabba021f4d6c208c`（12,041 字节） |
| 设计文档 v1.0（**任务书基线，留档不覆盖**） | git blob `2df60d87268b8f880f6361a3ec676f3c88baf86ecb358440b385c643221e1dee`（commit `c661abe`，130 行） |
| `docs/关联性标注规范-修订v3.md` | `954b6c58436b4ecd584f0b00d79ee78834304a3422864ee54ce0b24a2af95382`（909 行） |
| `docs/三态判定-接口与迁移方案-v1.md` | `07fd3aadfaa5d37813b8f027f85d90340d2c34f82992da35902fa44bf618bbc1`（267 行） |
| 实现基线 commit | `c661abe` |

### 8.2 时刻（须早于任何运行）

| 事件 | 时刻（Asia/Hong_Kong） | UTC |
|---|---|---|
| 读取基线文档（v1） | 2026-11-11T08:12 | 2026-11-11T00:12Z |
| 发现基线变更为 v1.1（`7863e76`） | 2026-11-11T08:14 | 2026-11-11T00:14Z |
| **19 条 expected 写入完成** | **2026-11-11T08:17:55+08:00** | **2026-11-11T00:17:55Z** |
| 首次运行任何判据 | **未发生** | — |

### 8.3 复现方法（只读，不执行判据）

```powershell
Get-FileHash test\fixtures\cross-rule\X1-X8.json -Algorithm SHA256   # 期望 fcf52fcd…
git cat-file blob 7863e76:docs/规则层四项能力-接口与数据模型设计-v1.md > v11.md
Get-FileHash v11.md -Algorithm SHA256                                # 期望 e08a2fe1…
git cat-file blob c661abe:docs/规则层四项能力-接口与数据模型设计-v1.md > v10.md
Get-FileHash v10.md -Algorithm SHA256                                # 期望 2df60d87…
```

---

## 九、如何保证"预期不是抄实现"

这是本任务最容易发生的作弊点（看到实现红/绿就调预期）。以下为**可核查证据**，不是自述式保证：

| # | 机制 | 可核证据 |
|---|---|---|
| 1 | **实现尚未存在** | 设计 v1.1 §七 明文："第 3–6 项须先评审本文设计再实现"。R1-09 / R1-15 / R3-14 / A 方案均未实现，**没有任何运行结果可看**，因此不存在"照抄"的可能 |
| 2 | **未读实现代码** | 全程未打开 `core/**` 任何文件。`core/claims.js` 的行号只在规范/设计文档的引注里出现，我引用的是**条款**，不是代码分支 |
| 3 | **未跑判据** | 未执行 `node`/`npm`/`pnpm`/任何 `.mjs`。只用过：读文件、`grep`、`git log/status/diff/cat-file`、`Get-FileHash`、`ConvertFrom-Json` 语法校验 |
| 4 | **预期来源受限** | 每条预期都能追到 §三 映射表的条款（人类裁决 / 设计 / v3 / 三态方案）。凡追不到条款的，一律进 §五 歧义清单标 `contested`，**不写成 `pinned`** |
| 5 | **`contested` 不用来冒充 `pinned`** | 5 条 `contested` 全部链到歧义编号（Q-01/Q-02/Q-03/Q-08/Q-14）。`contested` **不计为通过**，也不计为覆盖缺口 |
| 6 | **不因实现口径放宽预期** | 已知实现与规范有 3 处差异（三态 §十四-1 / §十四-2 / 附录 E-17：方向冲突整段优先、`source_uncertain` 只在不达 `lo` 时触发、并存不整体判断）。我在 X2-02、X5-02 里**按规范应然写预期**，只在 `alternative_acceptable` 里承认实现口径——**没有**把主值改成实现的现状 |
| 7 | **v1.1 变更导致的变化方向是收紧** | §七 第 3 条把 X8-03 由 `valid` 收紧为 `contested`。若目标是迁就实现，改法只会相反 |
| 8 | **留了 6 条 `valid` 锚点** | 若预期全是"不得 valid"，则"全判 uncertain"的实现可全绿。6 条 `valid` 使该退化策略必然失败 |
| 9 | **披露见过的他人产物** | 我用 `grep`/一次失败的 JSON 解析回显看到过 `test/fixtures/rule-layer-R1..R3.json` 的内容。用途仅两项：①对齐 `inputs`/`must_not` 字段词表（Q-11）；②确认"主体不同 → `direction_missing`"的一手依据是 **A-148① 原文**而非该夹具结论。**未采其任何 expected 值**；X3-01/X3-02 与 R1-05/R1-06 的差别、X4 与 R3 中 `contentCompleteness: unknown` 那条的差别，都是刻意做的（我加了"关键否定片段"这一维，R3 那条没有） |
| 10 | **时间戳先于一切** | §8.2 的写入时刻（08:17:55）早于任何可能的运行；且本期运行次数为 0 |

---

## 十、留给下游的三句话

1. **先看 `must_not`，再看 `decision_state`**：本设计的硬要求几乎都以 `must_not` 表达（"不得判同范围矛盾""不得计入有效支持数"），`decision_state` 在 5 条上是 `contested`，不适合当唯一验收口。
2. **6 条 `valid` 是硬锚点**：实现若"宁保守全判 uncertain"，会在 X4-03、X5-01、X6-01、X7-01、X7-03、X8-02 上失败。
3. **`blocked_pending_implementation` 不算通过**：本期 19 条全部有 expected，0 条标 `not_applicable`，0 条标"待实现阻断"。
