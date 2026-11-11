# H-8-7 v8：生效文本（v6 + v7 合并，Q-56/57/59/60/62/65 已修，P-1～P-3 已闭合）

> 状态：`draft_v8_pending_g5_then_review`。
> **本文件是"生效文本"的入口**：未被本文件撤销或修改的条款仍以 v6 + v7 为准；
> 凡本文件写明"撤销/更正"者，以本文件为准。
> 夹具已按人类授权改动（K2-03 A 侧 / K2-05 B 侧 + 两条比较级断言）；`core` 仍冻结。

## 一、P-1：**撤销 v6 §六**（同一窗口两个生效数字）

v6 §六 曾写 `K2-03` A 侧 `|C|=3`（用「零点→{00,12}」）。这与 v6 §三（`W7` 补 `0` 后「零点」为单值 `00:00`）**自相矛盾**。

- **v6 §六 整节作废**；`K2-03` A 侧 `|C|` 以 **2** 为准（候选 `00:00-01:00`、`00:00-13:00`）；
- 该结论与 v7 §二 一致，并由 `scripts/a5-recompute.mjs` 复现。

## 二、P-2：更正 v6 §八 的 30 条分区（幻影样本 `X10-01`）

v6 §八 末行写「13 + 2（`X9-05`、`X10-01` 若含该断言）+ 15 其余」。**`X10-01` 没有 `normalized` 断言**（幻影样本）。

**更正为**：`13（K1–K7）+ 1（X9-05）+ 16（其余）= 30`。
（`G5-3` 只校验求和，故此前未报红。）

## 三、P-3：`N4` 的作用域（**边界级 vs 跨表达**）

`N4`（无未定义边界语义参与定值）**按边界级适用**：

- `daypart` 词若只限定**某一侧边界时刻**，则**只**对该侧边界生效；
- 夹具已把「凌晨」登记为**起点边界**限定（`K1-K7.json` 的 `boundary_level_daypart_unresolved`）；
  ⇒ 它**无权**限制终点「一点」的取值域；
- **禁止**把 `daypart` 当作可缩窄取值域的通用映射：若允许，「晚上」会把「十点/十一点」缩成单值，
  五条已批准 `false` 会全部翻 `true`（v7 复审给出的反证）。

**据此更正 A-5 的 `false` 依据**：`K2-03` A、`K2-05` B 的 `normalized=false` **只由 N1 支撑**（`|C|=2`），**N4 列记为 ✓**（不满足项仅 N1）。

## 四、Q-65：冻结编码写死实际数字（撤销字母占位）

```yaml
C4:
  total: 49
  executable_pass: 0
  executable_fail: 44
  blocked_pending_implementation: 5
  skipped: 0
  not_applicable: 0
  invariant: "0 + 44 + 5 + 0 + 0 == 49"
  secondary_blocked_definition: main_test_axis_absent
  secondary_blocked_count: 30        # 仅分析，不参与三分栏
  alternative_acceptable: { count: 14, count_as_pass: false, count_as_fail: false, reporting: separate_category }
  assertions_total: 672
  assertions_executed: 333
  assertions_blocked: 339
  assertions_failed: 139
  design_freeze_blocking: false
  execution_acceptance: false
```

## 五、Q-59 / Q-60：`a5-recompute.mjs` 的两处限制

- **Q-59 已修**：改为**最长匹配优先 + 占用区间**。实测「本周日晚上十点到十一点」识别为 `["十点","十一点"]`，**不再**误拆出「一点」；
- **Q-60 已声明**：脚本仅覆盖 **`W7`（钟点单元）+ 整窗回退**；`W1/W5/W6/W8` **未实现** ⇒
  **不得**用于 `K3-01`/`K4-02`/`K6-01`/`K7-01` 等依赖 `W1/W5/W6/W8` 的样本；
  `K7-01` 必须用 `W8` 规则 + 独立证据（其 `|C|=3` 由同日笛卡尔积人工复算，非本脚本产出）。

## 六、Q-62：G5 的适用范围（不得宣称覆盖全部语义错误）

- G5 对**合并后的生效文本**执行（本次对 v6、v7、v8 三份均跑），不只看委托文件；
- `G5-2` 的候选数对账**已扩到** `K2-03`/`K2-05`（原仅 3 条）；
- `G5-3` 只验 `a+b+c=d`，`G5-5` 只认反引号路径 —— **已知局限**保留在证据包与使用说明中；
- **不得**因为 G5 绿就声称"语义错误已被覆盖"。

## 七、夹具改动（人类授权范围内，逐项留痕）

| 夹具 | 字段路径 | 原值 | 新值 | 依据 |
|---|---|---|---|---|
| `K1-K7.json` | `K2-03.inputs.claimScope.window.relative_time_basis.normalized` | `true` | **`false`** | v7 复审：A 侧 `\|C\|=2`、N1 不满足 |
| `K1-K7.json` | `K2-05.inputs.time.memoryWindow.relative_time_basis.normalized` | `true` | **`false`** | v7 复审：B 侧 `\|C\|=2`、N1 不满足 |
| `K1-K7.json` | `K2-03.expected.must.normalized` | 无 | **`[false]`** | ①：`A∧B`、A=false ⇒ 比较级 false |
| `K1-K7.json` | `K2-03.expected.must_not.normalized` | 无 | **`[true]`** | ①：禁止实现返回 true |
| `K1-K7.json` | `K2-05.expected.must.normalized` | 无 | **`[false]`** | ①：同上 |
| `K1-K7.json` | `K2-05.expected.must_not.normalized` | 无 | **`[true]`** | ①：同上 |

- 修订前逐字节快照：`docs/K1-K7-A5修订前快照-c8b439a1.json`（原 sha256 `c8b439a1…`）；
- 改后 `K1-K7.json` sha256 = **`c22a950b230a6a38…`**；
- `X1-X8` 仍 `fcf52fcd…`、`X9-X12` 仍 `92b550d1…`；`core` **零改动**；
- **未改动**：两侧原始窗口、候选集合、单侧 `\|C\|`、其他夹具、`core`。

**边界声明**：这两条比较级断言只补足当前已知的 `:= B` 检测缺口，**不得**宣称已证明所有实现都计算了 A/B 两侧。

## 八、`:= B` 缺口与修复后的覆盖

| 错误实现 | 修复前 | 修复后 |
|---|---|---|
| `:= A`、`:= A∨B` | 被 `K2-01` 等抓住 | 不变 |
| **`:= B`（从不计算主张侧）** | **9/9 通过（盲区）** | **被 `K2-03` 抓住**（`A=false`、`B=true` ⇒ 比较级应为 `false`） |

## 九、未变部分

`I-cal-2'` 七条、`W7` 数字域含 `0`、`W8` 定义、`N1/N2/N3`、D-1 六项（6a 值断言 / 6b 过程断言 P1–P3）、三角"不得作为赋值来源"表述、A-6 候选结果级去重 —— **均以 v6 + v7 为准**。

## 十、不动

❌ `core`（冻结）❌ 其他夹具 ❌ `docs/关联性标注规范-修订v3.md` ❌ 过程断言的实现（仅设计）。
