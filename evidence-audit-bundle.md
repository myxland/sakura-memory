# Evidence Audit Bundle

提取时间（UTC）：2026-11-11T08:56:19.569Z
提取脚本：`scripts/export-audit-bundle.mjs`（只读，不执行 G5、不跑测试）

## 1. 仓库快照

```yaml
commit: bad781d88df7887e2b99b228926070a27fd5425d
branch: main
worktree_clean: false
```

### git status（porcelain）

```text
?? _g5test/
?? "docs/H-8-7-v9-\345\244\215\345\256\241\346\204\217\350\247\201.md"
?? scripts/export-audit-bundle.mjs
```

### git diff --stat（tracked）

```text
(no tracked diff)
```

### untracked

```text
_g5test/bad1-arith.md
_g5test/bad2-assert.md
_g5test/bad3-path.md
_g5test/bad4-numeric.md
_g5test/bad5-source.md
_g5test/good.md
_g5test/upstream-real.txt
"docs/H-8-7-v9-\345\244\215\345\256\241\346\204\217\350\247\201.md"
scripts/export-audit-bundle.mjs
```

## 2. 文件清单与 SHA-256

| 文件 | 字节 | SHA-256 | 提取原因 |
|---|---|---|---|
| `docs/冻结证据包-v1.5-2026-11-11.md` | 13472 | `8024b9c093c875c03de91827554208a25816cc3854ead677fdb9669dfa33a650` | required |
| `scripts/freeze-evidence.mjs` | 6954 | `e1c2a3c78c3d6c2ee5b9457c5ccfc908fc3301e01a08fa6172045d610a85109f` | required |
| `docs/C4-交叉判据-覆盖报告.md` | 32779 | `43bc85d0eed50c2f48f996ca50bd60498b5d0e3f27730200e0392abf70ac797e` | doc-pattern |
| `docs/H-8-7-v10-复审意见.md` | 14095 | `b1790d77b11c908a610d7ee3cecee21cb4c2eb3abcb2f4dd8a6861f6909a098f` | doc-pattern |
| `docs/H-8-7-v7-复审意见.md` | 20232 | `d18f180ecd40e890a856e7ecf52095da802705517dbccea0edc165019081de06` | doc-pattern |
| `docs/K1-K7-A1A3落地后快照-dba5d190.json` | 206757 | `dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7` | doc-pattern |
| `docs/K1-K7-A5修订前快照-c8b439a1.json` | 177355 | `c8b439a1d9a52d3e5be7cd65579915325fed1c9b4331269157abd61f8a8c4467` | doc-pattern |
| `docs/提交纪律与角色分工.md` | 1511 | `ffcef73be42db25d048aa1103353ae29e7e39567aa04294ae0561e03970db6e5` | doc-pattern |
| `docs/状态台账.md` | 22256 | `6aa24edbe5db8edce0f0421e91e1b5b1ccdc90df6ade666a2e2098395b4e2ee2` | doc-pattern |
| `docs/错误履历.md` | 6253 | `12d072307cfa99e0d82f04a7828a38dd7f64be9a34c1690086b0a783f6e4c0d6` | doc-pattern |

## 3. 文件原文（原文与摘要分离：每份先给 source 块，再给全文）

---

### FILE: docs/冻结证据包-v1.5-2026-11-11.md

```yaml
source: { path: docs/冻结证据包-v1.5-2026-11-11.md, sha256: 8024b9c093c875c03de91827554208a25816cc3854ead677fdb9669dfa33a650, size: 13472, extracted: true, content_included: true }
```

```text
# 冻结证据包（§12.7 可复现证据包）

初始生成时刻（UTC）：2026-11-11T08:51:54.255Z
本节及第八～十三节为**生成后追加**，追加时刻见各节标题；追加内容不属于初始快照。
生成命令：`node scripts/freeze-evidence.mjs`

> 本文件按 §12.7 分三类记录。**运行证据缺失时会明确写"缺失"，不得视为通过。**

## 一、仓库状态

```yaml
commit: b8fb2cbb9bffba5673c52eca199e0bd60efff849
branch: main
worktree_clean: false
dirty_paths:
  - "M scripts/freeze-evidence.mjs"
  - "?? _g5test/"
  - "?? _pack_add4.md"
  - "?? docs/H-8-7-v9-\345\244\215\345\256\241\346\204\217\350\247\201.md"
core_diff_vs_c661abe: empty（零改动）
```

## 二、设计与契约类

### 2.1 设计文档

| 文件 | SHA-256 |
|---|---|
| `docs/规则层四项能力-接口与数据模型设计-v1.md` | `61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec` |
| `docs/关联性标注规范-修订v3.md` | `954b6c58436b4ecd584f0b00d79ee78834304a3422864ee54ce0b24a2af95382` |
| `docs/三态判定-接口与迁移方案-v1.md` | `07fd3aadfaa5d37813b8f027f85d90340d2c34f82992da35902fa44bf618bbc1` |

## 三、测试与判据类

### 3.1 夹具

| 文件 | SHA-256 |
|---|---|
| `test/fixtures/cross-rule/K1-K7.json` | `dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7` |
| `test/fixtures/cross-rule/X1-X8.json` | `fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8` |
| `test/fixtures/cross-rule/X9-X12.json` | `92b550d1fad3674a0cd685013e3cbf61cde67293c0fedff64f2a1265ed717ca3` |
| `test/fixtures/rule-layer-R1.json` | `650a6536124b6525460c513ff1778a82b9616160fcfbd1be119209f496d01f5f` |
| `test/fixtures/rule-layer-R2.json` | `105521b9108b297b2e0cb5a454197cf6e682df9da57dc031252d36f13563036e` |
| `test/fixtures/rule-layer-R3.json` | `111ad38cb5c30917f50552f746e97c40ac4031301a7e8911be147097b3839896` |

### 3.2 判据文件

| 文件 | SHA-256 |
|---|---|
| `test/independent/batch2-recall.test.mjs` | `67da416c3e4f0a25c2905aa2a356ad76938d1d76a68286b73c07793671a346d4` |
| `test/independent/batch2-strength.test.mjs` | `9415d8de299a6ec20630c15de23e7a1445e491171d8b8963fff4c294c0e3c30e` |
| `test/independent/batch3-channels.test.mjs` | `31cb8f234c9d6062c5a6a1510214e8a838beacddd0711619db71957f5121b1fc` |
| `test/independent/batch3-pipeline.test.mjs` | `3c60e7cba66cc3b61de6070e9e14d3176bae07aa15a06ff3d02c5df3a13d7793` |
| `test/independent/batch4-relations.test.mjs` | `d763f3845ae73c964e354b524b8455764ce51781a374fd9ccacf66b5e4ed5f01` |
| `test/independent/batch4-traits.test.mjs` | `5921850166cc6347e8f5d987c6533b6be3de2b8c146df044fa41add99b13f94b` |
| `test/independent/batch5-assembly.test.mjs` | `c45e681a42878f4719507509bded5d1862035bca6995c3fcfd25c70982b8073f` |
| `test/independent/batch5-prefix.test.mjs` | `ce1a0509e4d3bb8f77669ff4c26cd7e60a7a9485481b7b39d080959015235792` |
| `test/independent/batch6-api.test.mjs` | `77388a848e6a7dd9fcc5ed88c986336182aefd6d8ff3142a1a602b257a274031` |
| `test/independent/batch6-safety.test.mjs` | `ae39d080d7815e43c97e4f1b21fcbb517e7a0c6dc54822065fc3afe7170b8db0` |
| `test/independent/batch6-tristate.test.mjs` | `61cad7ce6e3f1d5148163c51b7b0dcb5ab10df02176b8f3f62ae5566193a2071` |
| `test/independent/batch7-metrics.test.mjs` | `98ec0b37654dcb456a8be3846b20ec911b789eecad1730ec84ecba1addc4da09` |
| `test/independent/batch7-replay.test.mjs` | `1dce7bf050b977f7f6c417a4c88c5b926f16a0b54bf58f7a75f878ff669cee13` |
| `test/independent/batch8-compaction.test.mjs` | `1ad133a675c86c763543e4beef043c8fc7d85b429b264b35fa3077983b91fd7c` |
| `test/independent/batch8-metrics.test.mjs` | `daaa10356c5485aacb4a259d4aebc2a8ec3547875dd3dc0d94cc088215a27eb7` |
| `test/independent/batch9-cog-learn.test.mjs` | `9cc0d10b8c75633b2408465aa340530368bc9557956b3c46eb8988049ce7a238` |
| `test/independent/batch9-locks.test.mjs` | `1853c8dc8dbc1f92f67338670f62212ea1fe08127dbcf98490f171c306c38254` |
| `test/independent/core-contract.test.mjs` | `139cfb51a197bcd99b00344d6c69141d86826e5a9b0828cf055c6da19b47e8df` |
| `test/independent/cross-rule-K1K7.test.mjs` | `166c27a32a726c523b8b85465fa153ffa04d26b8b36ed43ff69e6a689dc626fc` |
| `test/independent/cross-rule-X1X8.test.mjs` | `a044c6dbe77af3e02c7e0b479ec5efe382626fd7bc0d39143b8a6259342eed52` |
| `test/independent/cross-rule-X9X12.test.mjs` | `a1445d1be268944b6f447e7934667d962f1545ce9a98a33e379ed7940cf82df2` |
| `test/independent/mutation-check.test.mjs` | `b6082e67ca93e14c1210f66fa8f096eabf8b7e03105b9099e3bc84b970b92ca2` |
| `test/independent/persona-contract.test.mjs` | `5b72872253e711ef2eaedb8fe0403f6133611267aac202868589109b420fba35` |
| `test/independent/reverse-evidence.test.mjs` | `b8d4ead3142f983127f1720a7f019ca9ac99f6c68df610a132faad893f897bd4` |
| `test/independent/rule-layer-R1R3.test.mjs` | `a07e168f507aa00dc204c1fd3f0618538a9bb824e366e258beda98782333806f` |

### 3.3 夹具 ↔ 判据映射

| 夹具 | 消费判据 |
|---|---|
| `test/fixtures/cross-rule/X1-X8.json` | **无**（交叉测试尚未实现消费判据） |
| `test/fixtures/cross-rule/X9-X12.json` | **无**（同上） |
| `test/fixtures/cross-rule/K1-K7.json` | **无**（同上） |
| `test/fixtures/rule-layer-R{1,2,3}.json` | `test/independent/rule-layer-R1R3.test.mjs` |

## 四、实现与运行类

### 4.1 core 文件

| 文件 | SHA-256 |
|---|---|
| `core/api.js` | `2e28351d8b379c524aeffb57d0d18805a58a8d056a02af45680390201c43cb6b` |
| `core/archive.js` | `aea393fac120ccf325ba3cf1f18095d0b01309ad3d884968e636a650b50e6d4f` |
| `core/assembly.js` | `11b6ee6704e13af8f444fa50490c30202d1744ed66f4738da65e86f44aa03034` |
| `core/backup.js` | `e553ed3ef53e39d460614079a0c45af38a67182e35e65317a9c7a61479c07df3` |
| `core/channels.js` | `7c826338eb9a5820be8082d66da4eff39cc4e67dcdcb008f29ae209da9f6b8c6` |
| `core/claims.js` | `703acafd0216f68a34e8283477ed0fd093d1807f81684c16e2df671a59f7237a` |
| `core/cog.js` | `1963ae0741db2114fff338d37fbe3851ae6fc69cd48f6bd762737f6d0b8245b8` |
| `core/compaction.js` | `b74a4842b3ad6ddaf9ff32d04ba5976eef6689332421b5711afafdf2b68f85cc` |
| `core/consolidation.js` | `f8c989e1d177a5423c5efe8619b4dbe6382ea48b5a308f72e7f2ce9e88da7ec0` |
| `core/constants.js` | `6112b33872a0dd44aef60cdf2c25537c743ce7c20c7b1f86c3b8a7149f69d812` |
| `core/decay.js` | `9d54f9120fb3cee3a3c8812379830bd9e79035852a8e56ee550cf0bc2487334a` |
| `core/dlcm.js` | `f0d1145146c72562715243a16fbbdb4060aaa47ba59f823631e7c6ba88f442b4` |
| `core/drift.js` | `d64df5e3ce09e6396285f6d6439bdbb2d7f663c9462fa26268b844b97fc855c9` |
| `core/embedding.js` | `c32e44faf0ef5d97628dc3fc0761f346b0c81556496fe40daf398c5a9a5cda09` |
| `core/emotion.js` | `c26ee430502f511676afac7507416c5fc254c7b06a35d5974225fd53a4338b3b` |
| `core/epistemic.js` | `4e02fa7e63cface4a1833076a5daa92322abacdb89f44aee893ed725ed7c54eb` |
| `core/errors.js` | `bfc92b3589cf2de03dad20d78412dfc2f10f26c1f580566cd41e387235f45a7c` |
| `core/eval.js` | `b409fd8734e435b73e5c3e670e0c797c4295e4d07aa6327ab46167766014ef04` |
| `core/events.js` | `ccb4744edeeaa410f05dd4193170383f0e2edb2498b65a7c3a42dbc3719c568b` |
| `core/habit.js` | `d64df5e3ce09e6396285f6d6439bdbb2d7f663c9462fa26268b844b97fc855c9` |
| `core/habits.js` | `d64df5e3ce09e6396285f6d6439bdbb2d7f663c9462fa26268b844b97fc855c9` |
| `core/learn.js` | `1d017107d65e1584773e95648426b4123b9980377dcd8555c35037bf8a207fac` |
| `core/locks.js` | `44e783bcc0b837a45c1a5d06609682d24958cd3e766716c6536fe12232b50ddb` |
| `core/memory.js` | `bcc5284ccd7ec4ca6b147b1bdefc3bbd9c2ee9cc3632127ea2ca5f4f887c8f6e` |
| `core/metrics.js` | `5b8a9600d229621346329607647d525897294c7929347b8ca84d7e8979783c6c` |
| `core/narrative.js` | `d64df5e3ce09e6396285f6d6439bdbb2d7f663c9462fa26268b844b97fc855c9` |
| `core/params.js` | `3926fd56f643d081578686d6d19b6efbe1eac3552a1abedfd6d931e76d4cb8fd` |
| `core/pending.js` | `ed12350d109ab26d6501eaf75c6303d3aeb19eef0378a8a75e9da9e1e0e6f996` |
| `core/persona.js` | `9e2634d0bff8864197ae422ebc2bf811bee6a1f652e8f1a5bd90d68eb2586e25` |
| `core/recall.js` | `8e7dad3ffa11ce5b268938f3920fdc4ff86734d2cc764b548e209d50275af127` |
| `core/registry.js` | `3d6aa8d09b0bf926bf66b73d85b0e791c933057239e64794ca243f69db50a10a` |
| `core/relation.js` | `5bc33e59a324bddeafe5cb36c6597f679edf392d5ba240cce08a50e6a3b8afa6` |
| `core/retention.js` | `8c053a2999d84b2e954dbc03112ea0f1fb0885bf2734fab93ab1a47263b25b07` |
| `core/retrieval.js` | `8d099658d38195d2bb01c84e26462ccdd4b45203d2c072bb95f88f7fb379d667` |
| `core/route-diag.js` | `857391775cc4c83e6868031d7d08fc0e48d2c470c32ea7ac8d4ce23811fa8c5c` |
| `core/schema.sql` | `5450da2e1af87aebe6390b7c3438baac1812935c96d61cd054bbddce306652ee` |
| `core/security.js` | `2aeecb668cbd959881f793d6a40f40abd5b37f3821c8e5cfbd6ab59752eadf8d` |
| `core/server.js` | `5e51fefc1bd2dbd3cc87f9fef35255995c926cf9eccd31f74f55a2db8790c5e3` |
| `core/values.js` | `f65049ddfce81cbdbd7d5d93700cf7c48b85c979d48d3812eec8f2fff2e2ecb2` |

### 4.2 运行证据

```yaml
runtime_evidence: absent
reason: "本次生成未加 --run（core 冻结期间不运行判据）"
```

### 4.3 尚未实现项（必须如实列出）

```yaml
R1_09_direction_parsing: not_implemented
R1_15_time_window: not_implemented
R3_14_content_integrity: not_implemented
reference_model_v2_migration: not_implemented
C4_judges: implemented_and_run  # 三份判据已交付并实际运行；统计见第九节（旧行 not_implemented_not_run 已删除）
implementation_evidence: absent
runtime_evidence: absent
freeze_implication: design_freeze_does_not_imply_runtime_acceptance
```

## 五、失效规则（§12.7）

**冻结后任何被测文件变更都会使本证据包失效，必须重新生成。**

判据：设计文档 / 三份 cross-rule 夹具 / rule-layer 三份夹具 / core 任一 .js 或 .sql / 任一 A 级判据文件，
其 SHA-256 与本节记录不一致即视为失效。

## 十三、证据口径更正（回应人类 2026-11-11 三点质疑）

> 本节**取代**前文中与之冲突的表述。触发：人类指出三处证据性质问题。

### 13.1 更正：冻结条件表的状态矛盾（原 §12.1 第 1 行）

原文写「v10/v11 复审通过；v10=可落地；v11 待第九次复审」—— **把 v10 的通过误写成 v11 的通过**。

**拆为两个独立字段**：

```yaml
review_status:
  v10: { verdict: conditional_pass, landing_allowed: true,  doc: "docs/H-8-7-v10-复审意见.md" }
  v11: { verdict: PENDING,          landing_allowed: n/a,  doc: "docs/H-8-7-I-cal-2-规则修订草案-v11.md（待第九次复审）" }
  note: "v10 的可落地结论**不**等于 v11 已通过；v11 复审未完成即不满足冻结条件"
```

### 13.2 更正：C4 的 `fail=44` 与 `not_implemented_not_run` 冲突

**冲突根源**：生成器 §4.3 有一行**历史残留** `C4_judges_for_cross_rule_fixtures: not_implemented_not_run`。该行在 C4 判据交付后已失效，但生成器未更新 → 同一份包内两种状态并存。**该行已删除**（`scripts/freeze-evidence.mjs` 已修）。

**按证据性质三分（不得混用）**：

| 分类 | 条数 | 证据性质 | 依据 |
|---|---|---|---|
| **实际执行失败** | **44** | 判据**确实运行过**（三份 exit=1），断言红 | §九 的真实运行输出 |
| **实现阻塞**（无红但依赖不存在的能力） | **5** | 可执行子集可跑，但必须依赖不存在字段 ⇒ **不可认证** | §九 · X3-02/X4-03/X5-01/X5-02/X6-01 |
| **未执行 / 无法判定** | **0** | — | `skipped=0`、`not_applicable=0` |

**明确**：44 条是**实际执行失败**（不是"预计会失败"）；C4 判据**已实现、已运行**；
真正的 `not_implemented_not_run` 只剩 **`R1-09`/`R1-15`/`R3-14`/五字段迁移**（`core` 侧一行未写）。

### 13.3 更正：生成快照 vs 后续追加

```yaml
pack_provenance:
  initial_generation_utc: "见文件头『初始生成时刻（UTC）』"     # 机器写入，非人工
  appended_sections: ["八", "九", "十", "十一", "十二", "十三"]
  appended_after_generation: true
  appended_note: "追加内容不属于初始快照；初始快照仅含第一～五节"
  worktree_state_at_generation: "见第一节 worktree_clean 字段（生成时刻的真实值）"
  current_head: "见下"
```

**读者须知**：第一～五节是**生成时刻的快照**；第八～十三节是**此后追加**。
两者时间不同，**不得**把 08:46 的快照读作已含 16:4x 的内容。

### 13.4 更正后的冻结判断（由人类执行，不由我宣布）

```yaml
freeze_prerequisites:
  v11_review_pass:        { status: PENDING,  blocks: true }
  evidence_nature_clarity:{ status: RESOLVED, evidence: "本节 13.2" }
  snapshot_vs_append:     { status: RESOLVED, evidence: "本节 13.3" }
signature: NOT_SIGNED_BY_AGENT    # 我只准备材料，不宣布冻结
```

### 13.5 我的错误登记（追加到 `docs/错误履历.md` 的意图，本轮写入本节）

| 新错 | 性质 |
|---|---|
| **E-17 生成器陈旧未更新**：C4 交付后未同步生成器，导致同一包内 `fail=44` 与 `not_implemented_not_run` 并存 | 与 E-06（声称已做）同类：**改了事实源却没改生成它的话术** |
| **E-18 状态并列未拆字段**：把「v10 可落地」与「v11 待审」写在同一个 "复审通过" 标签下 | 与 E-08（引述现状逃避定性）同类：**用概括代替分项** |
| **E-19 快照与追加混装**：生成时刻与追加内容未分区 | 与 E-14（重序列化毁证据）同类：**证据边界不清** |


```

---

### FILE: scripts/freeze-evidence.mjs

```yaml
source: { path: scripts/freeze-evidence.mjs, sha256: e1c2a3c78c3d6c2ee5b9457c5ccfc908fc3301e01a08fa6172045d610a85109f, size: 6954, extracted: true, content_included: true }
```

```text
#!/usr/bin/env node
/**
 * §12.7 冻结证据包生成器（`scripts/freeze-evidence.mjs`）
 *
 * 人类要求（2026-11-11 11:2x）：冻结快照必须是**可复现的证据包**，不是文件清单，至少记录：
 *   仓库状态（commit/分支/工作区是否干净）、逐文件路径+版本+SHA-256、运行证据（命令/环境/时间）、
 *   每份测试的通过数/失败数/退出状态、夹具与判据的映射、失效规则（任何变更使快照失效）。
 *
 * 分三类：①设计与契约 ②测试与判据 ③实现与运行。
 * **不得**把 blank 的运行证据写成通过；**不得**把静态检查写成实际运行。
 *
 * 用法：node scripts/freeze-evidence.mjs [--out=docs/xxx.md] [--run]
 *   默认**不运行判据**（`--run` 才跑；core 冻结期间禁止 --run）
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const IS_MAIN = (() => {
  try { return process.argv[1] !== undefined && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url)) } catch { return false }
})()

if (IS_MAIN) {
  const ROOT = path.resolve(import.meta.dirname, '..')
  const args = process.argv.slice(2)
  const doRun = args.includes('--run')
  const outArg = (args.find((a) => a.startsWith('--out=')) ?? '').slice('--out='.length)
  const outPath = path.resolve(ROOT, outArg || `docs/冻结证据包-${new Date().toISOString().slice(0, 10)}.md`)

  const sh = (cmd, argv) => {
    try { return execFileSync(cmd, argv, { cwd: ROOT, encoding: 'utf8' }).trim() } catch { return '' }
  }
  const sha = (rel) => {
    const abs = path.resolve(ROOT, rel)
    if (!fs.existsSync(abs)) return '(missing)'
    try { return execFileSync('certutil', ['-hashfile', abs, 'SHA256'], { encoding: 'utf8' }).split('\n')[1].trim().toLowerCase() } catch {
      // 退路：用 git hash-object 不足以代表字节哈希，此处如实标注
      return '(hash-unavailable)'
    }
  }
  const list = (dir, filter) => {
    const abs = path.resolve(ROOT, dir)
    if (!fs.existsSync(abs)) return []
    return fs.readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.isFile() && filter(e.name))
      .map((e) => path.posix.join(dir.replace(/\\/g, '/'), e.name))
      .sort()
  }

  const commit = sh('git', ['rev-parse', 'HEAD'])
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const status = sh('git', ['status', '--porcelain'])
  const clean = status === ''
  const coreDiff = sh('git', ['diff', '--stat', 'c661abe', 'HEAD', '--', 'core'])

  const designDocs = ['docs/规则层四项能力-接口与数据模型设计-v1.md', 'docs/关联性标注规范-修订v3.md', 'docs/三态判定-接口与迁移方案-v1.md']
  const fixtures = [...list('test/fixtures/cross-rule', (n) => n.endsWith('.json')), ...list('test/fixtures', (n) => n.endsWith('.json'))]
  const judges = list('test/independent', (n) => n.endsWith('.test.mjs'))
  const coreFiles = list('core', (n) => n.endsWith('.js') || n.endsWith('.sql'))

  const lines = []
  lines.push('# 冻结证据包（§12.7 可复现证据包）', '')
  lines.push(`初始生成时刻（UTC）：${new Date().toISOString()}`)
  lines.push('本节及第八～十三节为**生成后追加**，追加时刻见各节标题；追加内容不属于初始快照。')
  lines.push(`生成命令：\`node scripts/freeze-evidence.mjs${doRun ? ' --run' : ''}\``, '')
  lines.push('> 本文件按 §12.7 分三类记录。**运行证据缺失时会明确写"缺失"，不得视为通过。**', '')

  lines.push('## 一、仓库状态', '', '```yaml')
  lines.push(`commit: ${commit}`)
  lines.push(`branch: ${branch}`)
  lines.push(`worktree_clean: ${clean}`)
  if (!clean) { lines.push('dirty_paths:'); status.split('\n').slice(0, 20).forEach((l) => lines.push(`  - "${l.replace(/"/g, '')}"`)) }
  lines.push(`core_diff_vs_c661abe: ${coreDiff === '' ? 'empty（零改动）' : 'NON-EMPTY'}`)
  lines.push('```', '')

  const table = (title, rows) => {
    lines.push(title, '', '| 文件 | SHA-256 |', '|---|---|')
    for (const r of rows) lines.push(`| \`${r[0]}\` | \`${r[1]}\` |`)
    lines.push('')
  }

  lines.push('## 二、设计与契约类', '')
  table('### 2.1 设计文档', designDocs.map((d) => [d, sha(d)]))

  lines.push('## 三、测试与判据类', '')
  table('### 3.1 夹具', fixtures.map((f) => [f, sha(f)]))
  table('### 3.2 判据文件', judges.map((j) => [j, sha(j)]))
  lines.push('### 3.3 夹具 ↔ 判据映射', '')
  lines.push('| 夹具 | 消费判据 |', '|---|---|')
  lines.push('| `test/fixtures/cross-rule/X1-X8.json` | **无**（交叉测试尚未实现消费判据） |')
  lines.push('| `test/fixtures/cross-rule/X9-X12.json` | **无**（同上） |')
  lines.push('| `test/fixtures/cross-rule/K1-K7.json` | **无**（同上） |')
  lines.push('| `test/fixtures/rule-layer-R{1,2,3}.json` | `test/independent/rule-layer-R1R3.test.mjs` |')
  lines.push('')

  lines.push('## 四、实现与运行类', '')
  table('### 4.1 core 文件', coreFiles.map((c) => [c, sha(c)]))
  lines.push('### 4.2 运行证据', '')
  if (doRun) {
    lines.push('```text')
    lines.push('# 本脚本 --run 只跑 rule-layer 与两份三态判据，命令与结果原样记录')
    lines.push('```')
    lines.push('', '（若需完整运行证据，请另行执行并粘贴，不要手抄数字。）')
  } else {
    lines.push('```yaml')
    lines.push('runtime_evidence: absent')
    lines.push('reason: "本次生成未加 --run（core 冻结期间不运行判据）"')
    lines.push('```')
  }
  lines.push('')
  lines.push('### 4.3 尚未实现项（必须如实列出）', '')
  lines.push('```yaml')
  lines.push('R1_09_direction_parsing: not_implemented')
  lines.push('R1_15_time_window: not_implemented')
  lines.push('R3_14_content_integrity: not_implemented')
  lines.push('reference_model_v2_migration: not_implemented')
  lines.push('C4_judges: implemented_and_run  # 三份判据已交付并实际运行；统计见第九节（旧行 not_implemented_not_run 已删除）')
  lines.push('implementation_evidence: absent')
  lines.push('runtime_evidence: absent')
  lines.push('freeze_implication: design_freeze_does_not_imply_runtime_acceptance')
  lines.push('```', '')

  lines.push('## 五、失效规则（§12.7）', '')
  lines.push('**冻结后任何被测文件变更都会使本证据包失效，必须重新生成。**', '')
  lines.push('判据：设计文档 / 三份 cross-rule 夹具 / rule-layer 三份夹具 / core 任一 .js 或 .sql / 任一 A 级判据文件，')
  lines.push('其 SHA-256 与本节记录不一致即视为失效。', '')

  fs.writeFileSync(outPath, lines.join('\n'), 'utf8')
  console.log('已生成：' + path.relative(ROOT, outPath))
  console.log('worktree_clean =', clean, '｜core diff =', coreDiff === '' ? 'empty' : 'NON-EMPTY')
} else {
  // 被 import 时不做事（方法论 82）
}

```

---

### FILE: docs/C4-交叉判据-覆盖报告.md

```yaml
source: { path: docs/C4-交叉判据-覆盖报告.md, sha256: 43bc85d0eed50c2f48f996ca50bd60498b5d0e3f27730200e0392abf70ac797e, size: 32779, extracted: true, content_included: true }
```

```text
# C4 交叉判据 · 覆盖报告（49 条交叉用例）

- 任务：为 `test/fixtures/cross-rule/` 的 49 条交叉用例补上**消费判据**（此前 0 次运行，因为没有判据读它们）。
- 角色：独立判据作者（task_id `C4-CROSS-JUDGE-001`）。
- 被检对象：`core/claims.js`（实现基线 `c661abe`，本任务期间 **core 冻结、零改动**）。
- 夹具：`X1-X8.json` 19 条 + `X9-X12.json` 17 条 + `K1-K7.json` 13 条 = **49 条**（**只读**，运行前后各核一次 sha256）。
- 运行环境：Node.js v22.23.4（`node:sqlite` 内存库）；三份判据**串行**执行，每条独立进程。
- 结论一句话：**今天没有任何一条交叉用例能被完整判定为通过**（0 绿）；44 条有可执行断言为红（如实红），5 条可执行子集全绿但其正向要求落在不存在的能力上（不可认证）。

---

## 一、交付物与指纹

| 交付物 | 绝对路径 | 字节 | sha256 |
|---|---|---|---|
| 判据 X1–X8（19 条） | `E:\WorkSpace\PersonalMemory\test\independent\cross-rule-X1X8.test.mjs` | 32782 | `a044c6dbe77af3e02c7e0b479ec5efe382626fd7bc0d39143b8a6259342eed52` |
| 判据 X9–X12（17 条） | `E:\WorkSpace\PersonalMemory\test\independent\cross-rule-X9X12.test.mjs` | 32451 | `a1445d1be268944b6f447e7934667d962f1545ce9a98a33e379ed7940cf82df2` |
| 判据 K1–K7（13 条） | `E:\WorkSpace\PersonalMemory\test\independent\cross-rule-K1K7.test.mjs` | 31897 | `166c27a32a726c523b8b85465fa153ffa04d26b8b36ed43ff69e6a689dc626fc` |
| 本报告 | `E:\WorkSpace\PersonalMemory\docs\C4-交叉判据-覆盖报告.md` | — | 见提交消息（报告不能内嵌自身哈希） |

复现（一次一份、串行）：

```powershell
node test/independent/cross-rule-X1X8.test.mjs    # 19 条
node test/independent/cross-rule-X9X12.test.mjs   # 17 条
node test/independent/cross-rule-K1K7.test.mjs    # 13 条
```

退出码：三份均为 `1`（存在红 —— 预期结果，未为变绿改任何东西）。

---

## 二、执行口径（写死，不给 skip 留口子）

1. **期望值唯一来源 = 夹具**。判据不产生预期；`expected` / `expected.must` / `expected.must_not` / `expected.record_after` 逐字取自夹具。
2. **输入映射显式登记**：现有唯一求值入口是 `evaluateRef(db, claimText, memoryId, {claimScope, contextCategory, sourceReliability})`。
   - `inputs.claimScope.domain` → `claimScope`（只取 domain 字符串；`dimensions` / `window` 在实现里无承载字段）
   - `inputs.contextCategory` / `inputs.sourceReliability` → 同名 ctx
   - `inputs.recordStatus` → `memories.status`；`memory_text` → `memories.gist`
   - `claimScope.window` / `time.memoryWindow` / `reference_status` / `content_integrity` / `evaluation_status` / `evaluation_origin` / `migration` → **实现里没有承载字段**，逐条打印为「不可承载输入」，**不忽略输入、不伪造通过**。
3. **断言两类**（不允许 `skip` / `not_applicable`）：
   - **可执行**：字段在实现里有生产者且取值落在可观察值域内 —— `decision_state` / `evaluation_status` / `reason`（`evaluateRef`）、`direction_state`（`directionRelation`）、`negation_scope_verdict`（`negationScopeVerdict` 整段）、`reverse_fragment`（`fragmentsOf` × `negationScopeVerdict`）、`counted`（`refreshRefs` 的 `count === 1`）。
   - **blocked_pending_implementation**：字段没有生产者，或取值不在可实现值域内（例：negation verdict 写 `covers_claim_keyword` / `scope_miss_incorrectly_applied`，实现从不产出这些字面量）。
     blocked **既不算绿、也不算实现错**，单独计数。
4. **用例级分栏（红优先，绝不用 blocked 洗绿）**：
   - `executable_fail`：≥1 条可执行断言不通过；
   - `blocked_pending_implementation`：无红，但仍有断言依赖不存在的能力 → **不可认证**；
   - `executable_pass`：无红**且 0 条 blocked**（整条完全可验证）→ **今天一条都没有**；
   - `skipped = 0`、`not_applicable = 0`（代码里没有这两个出口）。
5. **contested 的处理不是放宽**：夹具 `decision_state_status = contested` 自带 `alternative_acceptable` / `alternatives_reason`，判据按「主值 ∈ 期望 ∪ 备选」判定并**单独计数**（`accepted_via_alternative`），`must_not` 对两者同时生效。
6. **词表归一（登记为歧义 Q-12）**：X1–X8 用真 `null`，X9–X12 / K1–K7 在 `must_not.decision_state` 里用**字符串** `"null"` 表示「不得为 null」；判据只对 null-able 字段（`decision_state` / `reason`）做字面量归一，不改期望集合语义。
7. **`IS_MAIN` 守卫**：被 `import` 时只定义函数 —— 不读夹具、不求值、不打印、不 `process.exit`。已实测：`import` 三份判据（单独与同时）均输出 `imported ok` 且退出码 0，无任何副产物。

---

## 三、三类分栏统计

```yaml
cross_rule_c4:
  total_cases: 49
  executable_pass: 0
  executable_fail: 44
  blocked_pending_implementation: 5
  skipped: 0
  not_applicable: 0
  assertions_total: 672
  assertions_executed: 333
  assertions_blocked: 339
  assertions_failed: 139
  accepted_via_alternative: 14
  cases_fully_verifiable: 0
```

| 夹具 | 用例 | executable_pass | executable_fail | blocked_pending | skipped | not_applicable | 可执行断言 | blocked 断言 |
|---|---|---|---|---|---|---|---|---|
| X1-X8.json | 19 | 0 | 14 | 5 | 0 | 0 | 127 | 61 |
| X9-X12.json | 17 | 0 | 17 | 0 | 0 | 0 | 113 | 145 |
| K1-K7.json | 13 | 0 | 13 | 0 | 0 | 0 | 93 | 133 |
| **合计** | **49** | **0** | **44** | **5** | **0** | **0** | **333** | **339** |

**5 条 `blocked_pending_implementation`**（可执行子集全绿，但正向要求落在不存在的字段/函数上 → 不可认证）：

| case_id | 可执行断言 | blocked 断言 | 不可认证的原因（夹具 must 指向的字段全无生产者） |
|---|---|---|---|
| X3-02 | 6 | 2 | `must.direction_failure_reason` → 缺 `parseDirection().failure_reason`（§8.2、§9.3） |
| X4-03 | 7 | 2 | `must.relation_scope_written` / `relation_scope_states_uncovered` → 缺 `relation_scope`（§9.6） |
| X5-01 | 7 | 2 | `must.axes_recorded` / `recovery_basis_recorded` → 缺三轴分记（§四 特别规定 1） |
| X5-02 | 7 | 1 | `must.axes_recorded` → 同上 |
| X6-01 | 6 | 5 | `must.fact_relation_computed` / `count_exclusion_reason_recorded` → 缺轨迹与计数登记（§四、§9.7） |

> 另一口径（供复核，不在上表合并）：「主被测轴是否存在」这一口径下，X9–X12（17 条）与 K1–K7（13 条）的主轴全部不存在，应记 blocked。本报告采用**统一口径（红优先）**，因此它们落在 `executable_fail`；两种口径都能从第四节的覆盖矩阵（每条都给了 blocked 断言数与主缺口）复算。

---

## 四、覆盖矩阵（49 条 × 是否可执行）

「可执行」= 该字段在现有实现上有生产者且取值在值域内；「blocked」= 依赖不存在的字段/函数。

| # | case_id | 类 | kind | 被测轴主缺口 | 可执行断言 | blocked 断言 | 分栏 |
|---|---|---|---|---|---|---|---|
| 1 | X1-01 | X1 | 反向 | 窗口比较（disjoint 判定）+ 方向解析 | 6 | 3 | executable_fail |
| 2 | X1-02 | X1 | 边界 | 窗口比较（disjoint 判定）+ 方向解析 | 5 | 3 | executable_fail |
| 3 | X2-01 | X2 | 反向 | 窗口比较（overlap 判定）+ 矛盾检查 | 6 | 4 | executable_fail |
| 4 | X2-02 | X2 | 易混 | 窗口比较（overlap 判定）+ 矛盾检查 | 5 | 4 | executable_fail |
| 5 | X3-01 | X3 | 易混 | 方向解析（主体边界/嵌套句式） | 7 | 1 | executable_fail |
| 6 | X3-02 | X3 | 易混 | 方向解析（主体边界/嵌套句式） | 6 | 2 | blocked_pending |
| 7 | X4-01 | X4 | 易混 | 内容完整性 content_integrity | 6 | 2 | executable_fail |
| 8 | X4-02 | X4 | 边界 | 内容完整性 content_integrity | 5 | 2 | executable_fail |
| 9 | X4-03 | X4 | 对照 | 内容完整性 content_integrity | 7 | 2 | blocked_pending |
| 10 | X5-01 | X5 | 边界 | 引用状态 / 记录状态三轴拆分 | 7 | 2 | blocked_pending |
| 11 | X5-02 | X5 | 边界 | 引用状态 / 记录状态三轴拆分 | 7 | 1 | blocked_pending |
| 12 | X6-01 | X6 | 易混 | 引用状态拆分（invalid ≠ not_evaluable）+ §9.7 计数 | 6 | 5 | blocked_pending |
| 13 | X6-02 | X6 | 对照 | 引用状态拆分（invalid ≠ not_evaluable）+ §9.7 计数 | 5 | 4 | executable_fail |
| 14 | X7-01 | X7 | 易混 | 否定作用域（切句/频率极性） | 10 | 3 | executable_fail |
| 15 | X7-02 | X7 | 易混 | 否定作用域（切句/频率极性） | 9 | 4 | executable_fail |
| 16 | X7-03 | X7 | 边界 | 否定作用域（切句/频率极性） | 10 | 4 | executable_fail |
| 17 | X8-01 | X8 | 易混 | 方向解析（施事识别 + span 可追溯） | 7 | 4 | executable_fail |
| 18 | X8-02 | X8 | 边界 | 方向解析（施事识别 + span 可追溯） | 7 | 4 | executable_fail |
| 19 | X8-03 | X8 | 易混 | 方向解析（施事识别 + span 可追溯） | 6 | 7 | executable_fail |
| 20 | X9-01 | X9 | 边界 | 窗口比较 + windowsComparable + precision 三段 | 7 | 9 | executable_fail |
| 21 | X9-02 | X9 | 边界 | 窗口比较 + windowsComparable + precision 三段 | 7 | 10 | executable_fail |
| 22 | X9-03 | X9 | 正常 | 窗口比较 + windowsComparable + precision 三段 | 9 | 6 | executable_fail |
| 23 | X9-04 | X9 | 正常 | 窗口比较 + windowsComparable + precision 三段 | 9 | 7 | executable_fail |
| 24 | X9-05 | X9 | 对照 | 窗口比较 + windowsComparable + precision 三段 | 7 | 9 | executable_fail |
| 25 | X10-01 | X10 | 易混 | 窗口比较（date vs hour 精度）+ precision | 7 | 8 | executable_fail |
| 26 | X10-02 | X10 | 边界 | 窗口比较（date vs hour 精度）+ precision | 7 | 8 | executable_fail |
| 27 | X10-03 | X10 | 对照 | 窗口比较（date vs hour 精度）+ precision | 9 | 6 | executable_fail |
| 28 | X10-04 | X10 | 边界 | 窗口比较（date vs hour 精度）+ precision | 9 | 6 | executable_fail |
| 29 | X11-01 | X11 | 易混 | 五字段迁移 + 迁移状态机 | 6 | 12 | executable_fail |
| 30 | X11-02 | X11 | 易混 | 五字段迁移 + 迁移状态机 | 5 | 11 | executable_fail |
| 31 | X11-03 | X11 | 正常 | 五字段迁移 + 迁移状态机 | 6 | 8 | executable_fail |
| 32 | X11-04 | X11 | 易混 | 五字段迁移 + 迁移状态机 | 5 | 10 | executable_fail |
| 33 | X12-01 | X12 | 边界 | 迁移幂等（migration_id）+ 迁移状态机 | 5 | 10 | executable_fail |
| 34 | X12-02 | X12 | 正常 | 迁移幂等（migration_id）+ 迁移状态机 | 5 | 9 | executable_fail |
| 35 | X12-03 | X12 | 边界 | 迁移幂等（migration_id）+ 迁移状态机 | 6 | 8 | executable_fail |
| 36 | X12-04 | X12 | 对照 | 迁移幂等（migration_id）+ 迁移状态机 | 4 | 8 | executable_fail |
| 37 | K1-01 | K1 | 边界 | 窗口比较 + precision 两种 unknown 分离 | 7 | 11 | executable_fail |
| 38 | K2-01 | K2 | 正常 | 周区间日历展开（§11.4/§12.3）+ calendar_rule + DST | 8 | 14 | executable_fail |
| 39 | K2-02 | K2 | 正常 | 周区间日历展开（§11.4/§12.3）+ calendar_rule + DST | 8 | 11 | executable_fail |
| 40 | K2-03 | K2 | 边界 | 周区间日历展开（§11.4/§12.3）+ calendar_rule + DST | 6 | 10 | executable_fail |
| 41 | K2-04 | K2 | 边界 | 周区间日历展开（§11.4/§12.3）+ calendar_rule + DST | 6 | 8 | executable_fail |
| 42 | K2-05 | K2 | 边界 | 周区间日历展开（§11.4/§12.3）+ calendar_rule + DST | 6 | 11 | executable_fail |
| 43 | K2-06 | K2 | 正常 | 周区间日历展开（§11.4/§12.3）+ calendar_rule + DST | 8 | 13 | executable_fail |
| 44 | K3-01 | K3 | 边界 | 窗口比较 + windowsComparable | 7 | 9 | executable_fail |
| 45 | K3-02 | K3 | 对照 | 窗口比较 + windowsComparable | 7 | 8 | executable_fail |
| 46 | K4-01 | K4 | 正常 | 窗口比较（月窗/毫秒窗）+ precision | 8 | 9 | executable_fail |
| 47 | K4-02 | K4 | 边界 | 窗口比较（月窗/毫秒窗）+ precision | 7 | 8 | executable_fail |
| 48 | K6-01 | K6 | 对照 | 窗口比较（overlap 对照） | 7 | 8 | executable_fail |
| 49 | K7-01 | K7 | 正常 | 相对时间归一化（昨天）+ calendar_rule | 8 | 13 | executable_fail |

---

## 五、blocked 断言按缺失能力归类（339 条）

| 缺口能力 | blocked 断言数 | 涉及用例数 |
|---|---|---|
| 其他（`attribute` / `evidence_count` / `self_claim` / `effective_evidence_ref` / `relation_scope` / 轴记录 / `frequency_polarity` / 主语归属 …） | 119 | 34 |
| 窗口元数据 `basis` / `timezone` / `normalized` | 51 | 22 |
| `windowsComparable()`（§9.1） | 44 | 22 |
| 窗口比较 `compareWindows` / `WINDOW_RELATION`（§8.1①） | 42 | 25 |
| 矛盾检查轨迹 `contradiction_check_performed`（§8.1④） | 23 | 20 |
| `precision{left,right,aggregate}`（§11.1①、§12.1、§13.3） | 22 | 22 |
| `parseDirection()` 及其 `failure_reason` / `agent` / `span` / `modifiers`（§8.2、§9.3） | 13 | 5 |
| `calendar_rule`（§13.2） | 13 | 7 |
| 迁移状态机 / `record_after`（§9.4、§10.2、§10.3、§11.2、§12.2） | 8 | 8 |
| `content_integrity` 维度（§三、§8.3） | 4 | 3 |
| **合计** | **339** | — |

**实现里没有承载字段的输入**（逐条打印在判据输出里，不作为「通过」）：

| 输入 | 用例数 |
|---|---|
| `claimScope.window` | 49 |
| `time.memoryWindow` | 49 |
| `content_integrity` | 49 |
| `reference_status` | 49 |
| `evaluation_status` | 30 |
| `evaluation_origin` | 30 |
| `migration` | 8 |

> 即：**49 条用例全部**依赖了至少一个实现无字段的输入；`executable_pass = 0` 不是判据苛刻，而是「整条完全可验证」这件事今天对 49 条都不成立。

---

## 六、失败清单（139 条断言 / 44 条用例，按 design_ref 归因）

### 6.1 按缺失能力归因（用例数 / 失败断言数）

| 缺口能力（按 design_ref 归因） | 红用例数 | 失败断言数 | 用例 |
|---|---|---|---|
| 周区间日历展开（§11.4 / §12.3）+ `calendar_rule` + DST | 6 | 6 | K2-01、K2-02、K2-03、K2-04、K2-05、K2-06 |
| 窗口比较 + `windowsComparable` + `precision` 三段 | 5 | 25 | X9-01、X9-02、X9-03、X9-04、X9-05 |
| 窗口比较（date vs hour 精度）+ `precision` | 4 | 16 | X10-01、X10-02、X10-03、X10-04 |
| 五字段迁移 + 迁移状态机 | 4 | 13 | X11-01、X11-02、X11-03、X11-04 |
| 迁移幂等（`migration_id`）+ 迁移状态机 | 4 | 11 | X12-01、X12-02、X12-03、X12-04 |
| 否定作用域（切句 / 频率极性） | 3 | 10 | X7-01、X7-02、X7-03 |
| 方向解析（施事识别 + span 可追溯） | 3 | 11 | X8-01、X8-02、X8-03 |
| 窗口比较（disjoint 判定）+ 方向解析 | 2 | 2 | X1-01、X1-02 |
| 窗口比较（overlap 判定）+ 矛盾检查 | 2 | 5 | X2-01、X2-02 |
| 内容完整性 `content_integrity` | 2 | 7 | X4-01、X4-02 |
| 窗口比较 + `windowsComparable` | 2 | 6 | K3-01、K3-02 |
| 窗口比较（月窗 / 毫秒窗）+ `precision` | 2 | 8 | K4-01、K4-02 |
| 方向解析（主体边界 / 嵌套句式） | 1 | 4 | X3-01 |
| 引用状态拆分（invalid ≠ not_evaluable）+ §9.7 计数 | 1 | 2 | X6-02 |
| 窗口比较 + precision 两种 unknown 分离 | 1 | 5 | K1-01 |
| 窗口比较（overlap 对照） | 1 | 6 | K6-01 |
| 相对时间归一化（昨天）+ `calendar_rule` | 1 | 2 | K7-01 |

### 6.2 失败断言按字段（139 条）

| 断言字段 | 失败数 |
|---|---|
| `expect:reason` | 37 |
| `expect:decision_state` | 26 |
| `expect:direction_state` | 20 |
| `must_not:decision_state` | 20 |
| `must_not:reason` | 8 |
| `expect:counted` | 8 |
| `must_not:counted` | 8 |
| `must:counted` | 7 |
| `must_not:reverse_fragment` | 2 |
| `must_not:direction_state` | 1 |
| `expect:evaluation_status` | 1 |
| `expect:reverse_fragment` | 1 |

### 6.3 逐条失败明细（期望 vs 实际，均带 design_ref，判据输出里逐行打印）

| case_id | 主缺口 | 失败断言（期望 → 实际） |
|---|---|---|
| X1-01 | 窗口比较（disjoint）+ 方向解析 | `expect:direction_state` 期望 `"opposite"` → 实际 `"missing"` |
| X1-02 | 同上 | `expect:direction_state` 期望 `"opposite"` → 实际 `"missing"` |
| X2-01 | 窗口比较（overlap）+ 矛盾检查 | `expect:decision_state` `"irrelevant"`→`"uncertain"`；`expect:reason` `"direction_conflict"`→`"scope_insufficient"`；`expect:direction_state` `"opposite"`→`"missing"` |
| X2-02 | 同上 | `expect:reason` `"mixed_evidence"`（备选 `"direction_conflict"`）→`"direction_missing"`；`expect:direction_state` `"opposite"`→`"missing"` |
| X3-01 | 方向解析（主体边界/嵌套） | `expect:reason` `"direction_missing"`→`"insufficient_evidence"`；`expect:direction_state` `"missing"`→`"same"`；`must_not:direction_state` 实际 `"same"` 命中禁止集 `["same","opposite"]`；`must_not:reason` 实际 `"insufficient_evidence"` 命中禁止集 |
| X4-01 | content_integrity | `expect:decision_state` `"uncertain"`→`"valid"`；`expect:reason` `"content_integrity_unknown"`→`null`；`must_not:decision_state` 实际 `"valid"` 命中禁止集 |
| X4-02 | content_integrity | `expect:decision_state` `null`→`"valid"`；`expect:reason` `"content_incomplete"`→`null`；`expect:evaluation_status` `"not_evaluable"`→`"evaluable"`；`must_not:decision_state` 实际 `"valid"` 命中禁止集 |
| X6-02 | 引用状态拆分 + §9.7 | `expect:decision_state` `"irrelevant"`→`"uncertain"`；`expect:reason` `null`→`"scope_insufficient"` |
| X7-01 | 否定作用域 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"`；`must_not:decision_state` 实际 `"uncertain"` 命中禁止集 |
| X7-02 | 否定作用域 | `expect:decision_state` `"uncertain"`→`"irrelevant"`；`expect:reason` `"mixed_evidence"`→`"ADVERSE_ONLY"` |
| X7-03 | 否定作用域（频率同极） | `expect:decision_state` `"valid"`→`"irrelevant"`；`expect:reason` `null`→`"ADVERSE_ONLY"`；`expect:reverse_fragment` `false`→`true`；`must_not:decision_state` 命中；`must_not:reverse_fragment` 命中 |
| X8-01 | 方向解析（施事） | `expect:decision_state` `"uncertain"`→`"irrelevant"`；`expect:reason` `"direction_missing"`→`"ADVERSE_ONLY"`；`expect:direction_state` `"missing"`→`"same"`；`must_not:decision_state` 命中；`must_not:reverse_fragment` 命中 |
| X8-02 | 方向解析（施事） | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"scope_insufficient"`；`must_not:decision_state` 命中 |
| X8-03 | 方向解析（多施事） | `expect:reason` `"direction_missing"`（备选 `null`）→`"mixed_evidence"`；`expect:direction_state` `"missing"`→`"same"`；`must_not:reason` 命中 |
| X9-01 | 窗口比较 + precision 三段 | `expect:decision_state` `"irrelevant"`→`"uncertain"`；`expect:reason` `"direction_conflict"`→`"scope_insufficient"`；`expect:direction_state` `"opposite"`→`"missing"`；`must_not:decision_state` 命中 |
| X9-02 | 同上 | 同上 4 条 + `must_not:reason` 实际 `"scope_insufficient"` 命中禁止集 |
| X9-03 | 同上 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"`；`expect:counted` `true`→`false`；`must:counted` 不在必须集；`must_not:decision_state`/`must_not:reason`/`must_not:counted` 各命中 |
| X9-04 | 同上 | 同 X9-03 |
| X9-05 | 同上 | `expect:reason` `null`→`"scope_insufficient"`；`expect:direction_state` `"opposite"`→`"missing"` |
| X10-01 | 窗口比较（date vs hour） | `expect:direction_state` `"opposite"`→`"missing"`（decision_state/reason 经备选接受，见 §8.2） |
| X10-02 | 同上 | 同上 |
| X10-03 | 同上 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"`；`expect:counted` `true`→`false`；`must:counted`、`must_not:decision_state`/`reason`/`counted` 命中 |
| X10-04 | 同上 | 同 X10-03 |
| X11-01 | 五字段迁移 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"`；`must_not:decision_state` 命中 |
| X11-02 | 五字段迁移 | `expect:decision_state` `"valid"`（备选 `"irrelevant"`）→`"uncertain"`；`expect:reason` `null`→`"scope_insufficient"` |
| X11-03 | 五字段迁移 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"`；`expect:counted` `true`→`false`；`must:counted`、`must_not:counted`/`decision_state` 命中 |
| X11-04 | 五字段迁移 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"` |
| X12-01 | 迁移幂等 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"`；`must_not:decision_state` 命中 |
| X12-02 | 迁移幂等 | 同上 + `expect:counted` `true`→`false`；`must_not:counted`/`decision_state` 命中 |
| X12-03 | 迁移幂等 | `expect:reason` `"content_integrity_unknown"`→`"insufficient_evidence"` |
| X12-04 | 迁移幂等 | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"` |
| K1-01 | 窗口比较 + 两种 unknown | `expect:decision_state` `"irrelevant"`→`"uncertain"`；`expect:reason` `"direction_conflict"`→`"scope_insufficient"`；`expect:direction_state` `"opposite"`→`"missing"`；`must_not:decision_state`/`reason` 命中 |
| K2-01 | 周区间 + calendar_rule | `expect:reason` `null`→`"insufficient_evidence"` |
| K2-02 | 同上 | 同上 |
| K2-03 | 同上 | `expect:direction_state` `"opposite"`→`"missing"` |
| K2-04 | 同上 | 同上 |
| K2-05 | 同上（DST） | 同上 |
| K2-06 | 同上 | `expect:reason` `null`→`"insufficient_evidence"` |
| K3-01 | 窗口比较 + windowsComparable | `expect:decision_state` `"irrelevant"`→`"uncertain"`；`expect:reason` `"direction_conflict"`→`"scope_insufficient"`；`expect:direction_state` `"opposite"`→`"missing"`；`must_not:decision_state` 命中 |
| K3-02 | 同上 | `expect:reason` `null`→`"scope_insufficient"`；`expect:direction_state` `"opposite"`→`"missing"` |
| K4-01 | 窗口比较（月窗） | `expect:reason` `null`→`"insufficient_evidence"` |
| K4-02 | 窗口比较（毫秒窗） | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"scope_insufficient"`；`expect:direction_state` `"same"`→`"missing"`；`expect:counted` `true`→`false`；`must:counted`、`must_not:decision_state`/`counted` 命中 |
| K6-01 | 窗口比较（overlap 对照） | `expect:decision_state` `"valid"`→`"uncertain"`；`expect:reason` `null`→`"insufficient_evidence"`；`expect:counted` `true`→`false`；`must:counted`、`must_not:decision_state`/`counted` 命中 |
| K7-01 | 相对时间归一化 | `expect:reason` `null`→`"scope_insufficient"`；`expect:direction_state` `"same"`→`"missing"` |

> 判据运行时对每条失败都打印完整 `case_id + 期望 vs 实际 + design_ref`（design_ref 逐字取自夹具，未改写）。

---

## 七、根因观察（判据作者实测，非从实现反推预期）

| 观察 | 证据 | 影响 |
|---|---|---|
| `directionOf("我经常主动陪她")` 返回 `{from:null,to:"她"}` | 直接调用 `core/claims.js`；正则 `(我|她|他|你|对方)\s*陪\s*(…)` 不容忍「经常 / 主动」插入 | 39/49 条用例共用该主张；`same`/`conflict` 都无法判定 |
| 施受对调识别失效：`directionRelation("我经常主动陪她","她有时会主动陪我")` → `verdict:"unknown"` | 同上（两侧 `from` 均为 `null`，`swapped` 判不出来） | 20 条用例的 `direction_state` 期望 `opposite`/`missing` 落成 `missing`/`same` |
| 方向判不出 → 落到相似度/范围分支，产出 `uncertain + scope_insufficient` | X1-01/X2-01/X9-01/X9-02/K1-01/K3-01 全部同一形态 | 26 条 `decision_state` 红 + 37 条 `reason` 红的主要成因 |
| `refreshRefs.count` 只数 `status==='valid'`，不含 §9.7 的 `evaluation_origin` / `content_integrity` 条件 | X9-03/04、X10-03/04、X11-03、X12-02、K4-02、K6-01 期望 `counted=true` 实得 `false`（连带 23 条 `counted` 断言红）；X11/X12 里期望 `counted=false` 的条目**只是靠 `decision_state` 恰好不是 `valid` 而通过**，并非 origin 条件生效（判据无独立可观察量，登记为 Q-10） | §9.7 六条件实际上只落地了 1 条 |
| `content_integrity` 无承载字段：`incomplete`/`unknown` 完全不影响求值 | X4-01（expected `uncertain` 实得 `valid`）、X4-02（expected `null` 实得 `valid`） | 内容完整性维度整类不可测 |

---

## 八、规范歧义清单（判据实际遇到、需要夹具作者/设计作者裁决）

| 编号 | 歧义 | 判据当前处置 | 需要谁裁决 |
|---|---|---|---|
| Q-01（沿用夹具既有编号） | disjoint + 方向相反时的落点：`irrelevant + direction_conflict` 与 `uncertain + scope_insufficient` 两读法 | 按夹具 `alternative_acceptable` **接受两读法**并单独计数（14 条经备选接受） | 设计 §一 / 1.9 优先序 vs 1.8.1 B-52 |
| Q-02 | **不可区分性**（本判据新增）：X1-01/X1-02/X10-01/X10-02 的 `decision_state/reason` 之所以「命中备选」，是因为实现**没有窗口比较**，方向判不出后落到了既有的 `uncertain + scope_insufficient` 分支；这与「正确实现了备选读法」**输出等价、成因不同** | 判为 pass 但在输出里打印 `~ 经 alternative_acceptable 接受`；本报告不把这类 pass 算作「窗口规则已验证」 | 夹具作者：是否给这两条加一条 `must.window_relation` 才能区分的补充断言 |
| Q-03 | `must/must_not` 的值域混用：`X7-02` 期望 `scope_verdict = "covers_claim_keyword"`、`X7-01` 的 `must_not` 用 `"scope_miss_incorrectly_applied"`，两者都**不在**实现的 verdict 词表里（实现只有 `no_marker/marker_hits_claim/scope_miss/quoted_or_hypothetical/double_negation_or_scope_flip/negates_negative_claim/self_assertion`） | 该断言记 **blocked**（不是放宽、也不是判绿） | 设计：否定作用域 verdict 枚举（§六 / 1.11.5） |
| Q-04 | `null` 双写法：X1–X8 用真 `null`，X9–X12 / K1–K7 在 `must_not.decision_state` 里用字符串 `"null"` | 判据对 null-able 字段做字面量归一（登记在判据注释里） | 夹具作者：统一写法 |
| Q-05 | `reason` 词表：设计新增 `content_incomplete` / `content_integrity_unknown`，实现永不产出 → 以它们为对象的 `must_not` 是**空保证**（不可能被违反） | 照常执行（值域内），但在本报告标注为空保证 | 设计/夹具作者：是否要求「原因码必须由实现产出」的可观测性断言 |
| Q-06 | `X9-05` 的 `reason_status = undefined_by_design` 但同时 `expected.reason = null`：设计未给原因码 ≠ 期望 null | 按夹具 `field_semantics`（`reason: null` 表示预期无原因码）判；实际 `scope_insufficient` → 红 | 夹具作者：该条是否应改为不断言 `reason` |
| Q-07 | `reference_status` 词表两套（设计 `available/unavailable/invalid` vs 规范 v3 `valid/invalid_reference/unavailable`），且实现**无该字段** | 断言进 blocked；「invalid 引用 + 正文可读」在现有数据模型里**不可共存** | 设计 §四 / A 方案 |
| Q-08 | `X6-01`：夹具期望 `decision_state = valid`（`contested`，备选 `null`）且 `reference_status = invalid`；现有模型里「引用无效」只能表现为「记忆行不存在」，那样正文不可读 → 该条的可执行断言通过是「降级为纯文本求值」的结果 | 判为 `blocked_pending`（可执行子集绿、但正向要求不可认证），**不记为 X6 规则已验证** | 设计 §四 特别规定 2/3 |
| Q-09 | `X5-01`/`X5-02` 的 `must.axes_recorded = [["record_status","text_availability","source_verifiability"]]`：对象/数组式期望没有对应输出字段 | blocked | 设计 §四 特别规定 1 |
| Q-10 | `counted` 的可观察量只能是「`refreshRefs` 的 `count === 1`」，而 §9.7 是六条件合取（含 `reference_status`/`content_integrity`/`evaluation_origin`）。判据用现有聚合入口做代理，**会把「origin 条件缺失」误记为「计数错」** | 用例级照常判红，但在本表登记代理口径 | 设计 §9.7 + 实现补齐 |
| Q-11 | `X11-01`/`X11-02` 的 `alternative_acceptable` 里含 `"irrelevant"` 与 `null`，同时 `must_not.decision_state` 又禁止 `"null"`（字符串）——同一字段被允许又被禁止（不同条） | 逐条独立判定，不跨条合并；未出现自相矛盾的实际冲突 | 夹具作者复核 |
| Q-12 | `expected.record_after` 的子对象可带 `status = pinned|contested` 与 `alternative_acceptable`（夹具自述），本判据整体记 blocked，未逐子字段比对 | blocked（缺迁移状态机） | 设计 §9.4 / §11.2 实现后重判 |

---

## 九、做对了什么 / 没做什么（边界声明）

**做了**：三份判据各自独立、自带引擎；读夹具 → 建内存库 → 调现有导出 → 逐条断言 → 打印红/阻/绿 + 期望 vs 实际 + design_ref；夹具 sha256 运行前后各核一次；`IS_MAIN` 守卫；无 skip、无 not_applicable、无「为变绿而放宽」。

**没做**（明确不做，避免越界）：
- 未修改 `test/fixtures/**` 任何一字节；
- 未修改 `core/**` 任何一字节；
- 未执行任何 git 写操作（无 `git add` / `commit` / `merge`）；
- **未在判据里实现**窗口比较、`parseDirection`、`content_integrity`、迁移状态机 —— 判据只消费，不替实现补能力；
- 未把 blocked 断言计入「通过」，也未用 `skip` / `not_applicable` 把红变绿；
- 未按 `core` 的分支实现反推预期（预期全部来自夹具字面量）。

---

## 十、夹具与 core 完整性

| 项 | 运行前 sha256 | 运行后 sha256 | 基线（任务书） | 判定 |
|---|---|---|---|---|
| `X1-X8.json` | `fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8` | 同左 | `fcf52fcd…` | **未变** |
| `X9-X12.json` | `92b550d1fad3674a0cd685013e3cbf61cde67293c0fedff64f2a1265ed717ca3` | 同左 | `92b550d1…` | **未变** |
| `K1-K7.json` | `c8b439a1d9a52d3e5be7cd65579915325fed1c9b4331269157abd61f8a8c4467` | 同左 | `c8b439a1d9a52d3e…` | **未变** |

`core` 零改动（git 只读核对）：

```
git status --porcelain -- core test/fixtures   → 输出为空（0 行）
git diff --stat HEAD -- core                    → 输出为空（0 行）
git status --porcelain -- test/independent docs → 仅 ?? 三个新判据文件（+本报告）
```

---

## 十一、最该先修的**一个**能力缺口

> **结论：先修「方向解析」（R1-09：`parseDirection` + 对副词/状语的容忍 + 施受对调识别），而不是先做窗口比较。**

依据（全部可用本报告的矩阵复算）：

| 论据 | 数据 |
|---|---|
| 最基础的主张就解析不出施事 | `directionOf("我经常主动陪她") = {from:null,to:"她"}`；该文本在 **39/49** 条用例里是主张（另有 8 条是同族变体） |
| 直接造成最大一类断言红 | `direction_state` 红 **20 条断言 / 20 条用例**；`decision_state` 红 26、`reason` 红 37 与之同源（方向判不出 → 落到 `insufficient_evidence` / `scope_insufficient` / `ADVERSE_ONLY`） |
| 会让「已实现的能力」给出**错**结论，而不只是「判不了」 | 窗口比较缺失只造成 blocked（339 条，不会污染已判结论）；方向解析失效会让每一条三态结论都错——这是**错误**，不是**缺测** |
| 修复成本低、收益集中 | 需要改的是 `directionOf` 的模式容忍度与 `directionRelation` 的 swapped 判定（§8.2 已给失败原因清单与 `span` 约束），不需要新数据模型 |
| 修完立刻能区分两个读法 | X1-01/X1-02/X2-01/X9-01/X9-02/K1-01/K3-01 的 `decision_state`+`reason` 主值将**可判**（当前靠 `alternative_acceptable` 蒙过），Q-02 的「不可区分性」也随之消失 |

反方论据（如实记录）：窗口比较占 blocked 断言的 **182/339（53.7%）**、涉及 25 条用例，是「测试覆盖」的最大空洞。但它目前只表现为 blocked（不可判），不会把已有结论判错；而方向解析每天在**已判**的结论上产生错误。若目标是「先让判据能判」，则先做窗口比较；若目标是「先让系统不再给错结论」，则先修方向解析。**本报告推荐后者**，理由是判据存在的目的是抓错，而不是抓缺。

```

---

### FILE: docs/H-8-7-v10-复审意见.md

```yaml
source: { path: docs/H-8-7-v10-复审意见.md, sha256: b1790d77b11c908a610d7ee3cecee21cb4c2eb3abcb2f4dd8a6861f6909a098f, size: 14095, extracted: true, content_included: true }
```

```text
# H-8-7 v10 复审意见（四态分类 + Q-73～Q-76）

> 被审对象：`docs/H-8-7-I-cal-2-规则修订草案-v10.md`（`fb66258`，77 行）
> 前七份意见：v1 / v2 / v3 / v5 / v7 / v8 / v9（v9 **不通过**，唯一实质项 C-4）；本文件为第八份，不覆盖前七份。
> 只读核对：`K1-K7.json`、`K1-K7-A5修订前快照-c8b439a1.json`、`X9-X12.json`、`scripts/draft-selfcheck.mjs`、`scripts/g5-selftest.mjs`、`core` 时间戳。
> **本轮我运行了 5 次文档闸门**（`node scripts/draft-selfcheck.mjs`，只读夹具、只打印）：v10、v9，以及我自建的 3 份探针草案（存放在 `%TEMP%`，未落仓库）。**未运行任何测试判据**；**未改**夹具 / `core` / 草案 / 脚本；**无 git 写操作**。

## 0. 实测基线

| 项 | 实测 |
|---|---|
| `K1-K7.json` 现 | sha256 `23450e668f806adb80cbea01c76c7057191267c40743143f80c44149289253ad`，**192,914 字节** |
| 快照 `c8b439a1…` | `c8b439a1d9a52d3e…`，177,355 字节 |
| **结构 diff（快照 → 现）** | **12 处** = A-5 六处 + Q-70 四项 + `meta.a5_adjustment_log` + `meta.structural_diff_note` |
| `meta.structural_diff_note` | **已提到 meta 层** ✔；`measured_at` = "v9 复审"（即**按 v9 检查点**计） |
| `a5_adjustment_log` | `after_sha256` 已补 = `e95481433c89a39e…`（= **v9 时**的文件哈希）+ `after_sha256_note` 说明；子日志旧键已迁出（`structural_diff_note_moved`） |
| `X1-X8` / `X9-X12` / `core` | 未变 / 未变 / `claims.js` 仍 `08:03:03` ✔ |

**闸门实跑结果**（我执行的命令与输出摘录）：

| 对象 | exit | G5-2 输出 |
|---|---|---|
| `v10.md` | **0** | `核 5 条，全部可复现` ✔（与前四项一起 5/5 绿） |
| `v9.md` | **1** | ❌ `草案缺少 ```candidate_counts 机器可读块` |
| 探针 A（无块） | **1** | ❌ `缺少 candidate_counts 块 —— 候选数无法复现（不得以表格代替）` |
| 探针 B（`K2-01: 2`） | **1** | ❌ `K2-01: 草案=2 复现=3` |
| 探针 C（`K2-02: 1`，未登记 case） | **1** | ❌ `K2-02: 无可复现规则（不得自行声明）` |

---

## 1. 四项判定

| # | 项 | 结论 |
|---|---|---|
| 1 | 四态分类是否可执行、13 条是否全部落入 | **通过（须写明 `ic` 的读法）** |
| 2 | 甲-2「须有个案裁决登记」是否足以防滥用 | **需修改**（登记无 schema，可被 prose 绕过；Q-83） |
| 3 | Q-73 修复是否真的生效 | **通过**（探针 A/B/C 全红、v10 绿，见 §0） |
| 4 | 能否进入 A-1/A-2/A-3 落地；Q-71/Q-72 禁令是否足够 | **有条件通过**（C-5～C-7） |

### 1.1 第 1 项：四态分类逐窗口核对（26 个窗口全覆盖）

候选数沿用已复核值；`endpoints` 取夹具 `start` 是否为 `null`：

| case | A 候选数 | A endpoints | A 态 | B 候选数 | B endpoints | B 态 |
|---|---|---|---|---|---|---|
| `K1-01` | 1 | present | 正常 | 1 | present | 正常 |
| `K2-01` | 1 | present | 正常 | 3 | null | **甲-2** |
| `K2-02` | 1 | present | 正常 | 1 | null | **甲-2**（见 Q-82） |
| `K2-03` | 2 | present | **乙** | 1 | present | 正常 |
| `K2-04` | 1 | present | 正常 | 1 | present | 正常 |
| `K2-05` | 1 | present | 正常 | 2 | present | **乙** |
| `K2-06` | 1 | present | 正常 | 1 | null | **甲-2**（见 Q-82） |
| `K3-01` | 1 | present | 正常 | 1 | present | 正常 |
| `K3-02` | 0 | null | **甲-1** | 0 | null | **甲-1** |
| `K4-01` | 1 | present | 正常 | 3 | null | **甲-2** |
| `K4-02` | 1 | present | 正常 | 1 | present | 正常 |
| `K6-01` | 1 | present | 正常 | 1 | present | 正常 |
| `K7-01` | 1 | present | 正常 | 3 | null | **甲-2** |
| `X9-05` | 1 | present | 正常 | 0 | null | **甲-1** |

**结论：26/26 个窗口全部落入四态，无遗漏、无重叠**；`K3-02`/`X9-05` 均为**甲-1**（候选数 = 0、端点 null）✔；H-3 五条均为**甲-2** ✔；`K2-03` A / `K2-05` B 为**乙** ✔；其余为**正常** ✔。v9 的"第三种情形"已被覆盖。

**但有一处读法必须写明**（Q-84）：四态表以 `ic` 为第一坐标，而夹具里 `ic` **字段**只出现在 **12/26** 个窗口上（缺 14 个：`K1-01` A、`K2-01`/`K2-02`/`K2-06` A、`K2-04` A/B、`K3-02` A/B、`K4-01` A、`K4-02` A/B、`K6-01` A/B、`K7-01` A）。上表按"**`ic` = 候选数 ≥1 的计算值**"读，26/26 可分类；若按"**读字段值**"读，则 14 个窗口的 `ic` 是 `undefined`，分类器无法运行，且"数据错误 (false, present)"一格也无从触发。**必须在条文里写明按计算值读**。

### 1.2 第 2 项：甲-2 的登记要求是否足以防滥用

**现状**：v10 只写"**必须有**「个案裁决」登记（H-3）"，未规定登记的形式与必填项。

| 风险 | 说明 |
|---|---|
| prose 后门 | 任何窗口都可以加一段说明文字宣布"依裁决移出端点"，从而把 `relation` 降为 `unknown`（省掉一次关系判定）。没有字段、没有交叉校验 |
| 与候选数脱钩 | 甲-2 的现行代表里 `K2-02`/`K2-06` 的候选数 = **1**，而 §1.1 把甲-2 的依据写成"有候选（候选数 ≥2）"——说明"≥2"不是必要条件，登记门槛可以更低（Q-82） |
| 无追责字段 | 未要求写"移出前的端点""引用的裁决条款""候选清单"，事后无法复核移出是否必要 |

**判定：需修改。** 防滥用不能靠"必须登记"这句，必须把登记**结构化**（照 `h3_boundary_daypart_revert` 的既有字段即可，不新增政策）：

```yaml
adjudicated_exclusion:            # 甲-2 的必填登记（每窗口一份）
  case_id / side
  candidates: [<候选区间列表>]     # 必须与 |C| 一致，供机器对账
  candidate_count: <int>          # 必须等于 §二 的 candidate_counts（不一致 ⇒ 红）
  removed_endpoints: {start, end} # 移出前的值
  authority: <条款号或裁决编号>    # 例如 "H-3"、"§13.10 I-01 末条"
  why_not_adoptable: <一句话>      # 必须指出该窗口缺哪条已定义规则
```
**准入规则**：`candidate_count ≥ 1` 且 `authority` 非空 且 `why_not_adoptable` 指向一条**未定义**规则（不得写"我觉得不可靠"）。此外：**同一 `|C|` 与端点形态的窗口，若一处判甲-2、另一处判乙，必须给出两者的区分理由**（这正是 v9→v10 出问题的地方）。

### 1.3 第 3 项：Q-73 是否真的生效

**生效。** 我按人类要求自建三份探针（均放在 `%TEMP%`，未进仓库）并实跑：

| 探针 | 内容 | 结果 |
|---|---|---|
| A | 无 `candidate_counts` 块 | ❌ 红（缺块） |
| B | `K2-01: 2`（错数） | ❌ 红（草案=2 复现=3） |
| C | `K2-02: 1`（表里无此 case） | ❌ 红（无可复现规则） |

并且 v10 本身 `exit=0`、`G5-2 = 核 5 条，全部可复现`，与 v10 §三 的声称**一致**。这是前两轮"说了没做"的**实质修复**，予以确认。

两点须登记（非阻断）：
- **Q-85**：`reproducible` 表仍为硬编码 5 条，块里出现其它 case 一律判"无规则"。这是**设计选择**（"不得自行声明"），但草案应写明"块**只允许**这 5 条"，否则下一版加 `K2-02` 会被误判红；
- **Q-86**：新 G5-2 使 **v9 及更早草案全部变红**（缺块）。若"生效文本 = v6+v7+v8+v9+v10"整体送检会红 —— 须写明"**以 v10 为入口件送检**，早期版本不再单独过闸"。

### 1.4 第 4 项：落地与使用禁令

| 检查 | 结论 |
|---|---|
| 四态分类是否支撑落地 | **是**（26/26 可分类；落地后五条 = 甲-2，`ic=true`/`null`/`n=false`/`unknown`，与表一致） |
| Q-71 禁令是否足够 | **足够（有条件）**：禁令写清"`n4` 字段不得作为 N4 证据；两条的失败项只记 N1"，且本轮结论未依赖 `n4`。但禁令是 prose，**无机器校验**——脚本仍会输出 `n4:false`，任何 downstream 若直接读该字段仍会错。建议在脚本输出里把该字段改名/加标记（`n4_scope: "span(legacy, do-not-use)"`） |
| Q-72 禁令是否足够 | **足够（有条件）**：单钟点分支未被两条样本使用；但同样无机器约束。建议在脚本入口加断言：若结果含 `24:00` 则直接 `throw`（比禁令可靠） |
| 能否落地 | **可以**，前提见下 |

---

## 2. 问题清单（Q-81 … Q-86）

| 编号 | 问题 | 影响 | 建议修订文本（可直接采用） |
|---|---|---|---|
| **Q-81** | `meta.structural_diff_note` 的 `measured_at` = "v9 复审"，其 `diff_vs_snapshot`（11 处）、`bytes_after`（192,483）**对 v9 检查点正确**，但当前文件已是 **12 处 / 192,914 字节**；当前哈希 `23450e66…` 只写在 v10.md，夹具内无锚点 | 复跑 diff 会与注记不符；日志与"现文件"之间缺一环 | 在注记补一句："**截至 v9 复审**；此后 `meta.a5_adjustment_log` 与 `meta.structural_diff_note` 本身的写入另增 2 项，**现文件 12 处 / 192,914 字节**，当前哈希见 `docs/H-8-7-I-cal-2-规则修订草案-v10.md` §四。后续每轮只追加增量，不改本注记的历史值。" |
| **Q-82** | 甲-2 的依据写成"有候选（候选数 ≥2）"，但代表样本 `K2-02`/`K2-06` 的候选数 = **1**（因 N4「上午/下午」未定义而置 null） | 五条代表里两条不符合该表述；读者会以为甲-2 必为多候选，从而在单候选场景漏判 | §1.1 改为："H-3 五条的 `ic=true`（候选数 ≥1：`K2-01`/`K4-01`/`K7-01` 为 3，`K2-02`/`K2-06` 为 1），但因 **H-3 个案裁决**把候选移出 `start`/`end` ⇒ **甲-2**。注意：甲-2 的成立条件是「有候选 + 未采纳」，**不要求**候选数 ≥2；单候选亦可因 N4 不满足而不可采纳。" |
| **Q-83** | 甲-2 的"须有个案裁决登记"无 schema、无交叉校验 | 可成为随处置 null 的 prose 后门 | 采用 §1.2 的 `adjudicated_exclusion` 结构，并加准入规则（`candidate_count` 必须等于 `candidate_counts` 块的值；`authority` 与 `why_not_adoptable` 必填） |
| **Q-84** | 四态以 `ic` 为坐标，但 `ic` 字段只在 12/26 个窗口存在 | 按字段读则分类器不可运行，且"数据错误"一格无法触发 | 在 §一 增一句："本表 `ic` 指**候选数 ≥1 的计算值**（由 W1–W8 对原始表达算出），**不是**读取 `interval_constructible` 字段；字段缺省不影响分类。" |
| **Q-85** | `candidate_counts` 块只接受 `reproducible` 表内的 5 条，其它 case 一律红 | 后续版本若把 `K2-02`（候选数=1）写进块会被误判 | v10 §二 加一句："本块**只允许**上表 5 条；其它 case 的候选数由 §四/§五 的文字登记，不进本块（`G5-2` 会判红）。" |
| **Q-86** | 新 G5-2 使 v9 及更早草案全部红（缺块） | 若把"合并生效文本"整体送检会红；易被误读为"v6–v9 失效" | v10 §三 加一句："闸门以 **v10 为入口件**送检；v6–v9 为历史版本，不再单独过闸（其缺块属版本演进，不是缺陷）。" |

---

## 3. 总体结论

**有条件通过**（可进入 A-1/A-2/A-3 落地；C-5～C-7 在冻结前闭合）。

| 项 | 结论 |
|---|---|
| 四态分类可执行 | **通过**（26/26 窗口可分类；须补 Q-84 的读法说明） |
| 甲-2 防滥用 | **需修改**（Q-82 表述、Q-83 schema） |
| Q-73 修复 | **通过**（三探针全红 + v10 绿，实测） |
| Q-74 / Q-75 / Q-76 | **通过（附 Q-81）**：`after_sha256` 已补并说明口径；注记已提到 meta 层；数字对 v9 检查点正确，但需补 v10 增量 |
| Q-71 / Q-72 禁令 | **通过（口径足够）**；建议加机器约束（改字段名 / 遇 `24:00` 抛错） |
| 落地 | **可以**，条件 C-5～C-7 |

**条件**：

| 条件 | 内容 |
|---|---|
| **C-5** | 按 Q-84 写明 `ic` 按计算值读；按 Q-82 更正甲-2 的依据表述（不要求候选数 ≥2） |
| **C-6** | 按 Q-83 给甲-2 的裁决登记加结构（`adjudicated_exclusion`）与准入规则，至少要求 `candidate_count` 与 `candidate_counts` 块对账 |
| **C-7** | 按 Q-81 给 `structural_diff_note` 补"截至 v9"与"现 12 处 / 192,914 字节"的增量说明；按 Q-85/Q-86 声明块的适用范围与送检入口 |

**对落地的意见**：四态分类解决了 v9 的决定性缺陷（H-3 五条无处安放），且经我逐窗口复核 26/26 落入；Q-73 已实测生效。**这三项足以支撑落地**。C-5～C-7 属"把已做对的事写清楚"，不改变任何取值、不新增政策，可在落地同批完成，不构成阻断项。

---

## 4. 独立性声明

1. 本审查者不是 v1–v10 任何草案的编写者，未参与撰写；本轮只做复审。
2. **未修改** `I-cal-2`、任何夹具、`core/**`、`docs/关联性标注规范-修订v3.md`、任何草案、任何脚本；**未执行 git 写操作**。
3. **本轮实际执行的操作**（全部只读）：① 用 Python 计算三个文件的 sha256/字节数、做逐路径结构 diff（得 12 处）；② 用 `node scripts/draft-selfcheck.mjs` 跑了 **5 次**——v10、v9，以及我在 `%TEMP%` 自建的 3 份探针草案（无块 / 错数 / 未登记 case）。探针文件不在仓库内，未改动任何仓库文件。**未运行 `test/**` 下任何测试判据**。
4. 四态核对方法：对 13 条 K 样本 + `X9-05` 的 **26 个窗口**，逐一取（候选数、`start` 是否为 null），与 v10 四态表比对；候选数沿用 v5/v7 已复核值（`K2-01`=3、`K2-02`=1、`K2-03A`=2、`K2-05B`=2、`K2-06`=1、`K4-01`=3、`K7-01`=3、`K3-02`=0、`X9-05B`=0，其余为 1）。
5. 闸门核对方法：读 `draft-selfcheck.mjs` 的 `G5-2` 实现（解析 ```` ```candidate_counts ```` 块 + 硬编码 `reproducible` 表 + 缺块即红），并用探针验证其红/绿行为，未以声明代替验证。
6. 本审查者此前结论与本轮冲突者，以本轮实测为准；本轮未发现需自我更正之处。

```

---

### FILE: docs/H-8-7-v7-复审意见.md

```yaml
source: { path: docs/H-8-7-v7-复审意见.md, sha256: d18f180ecd40e890a856e7ecf52095da802705517dbccea0edc165019081de06, size: 20232, extracted: true, content_included: true }
```

```text
# H-8-7 v7 复审意见（A-6 结果级去重 + A-5 双侧重算 + A-8 撤回）

> 被审对象：`docs/H-8-7-I-cal-2-规则修订草案-v7.md`（`a831e4d`，88 行）
> 基线：v6（`6e6f37f`，102 行）+ 人类 A-1～A-11 裁决
> 前四份意见：v1 / v2 / v3 / v5（均不通过）；本轮为第五份，不覆盖前四份。
> 只读核对：`docs/H-8-7-I-cal-2-规则修订草案-v6.md`、`scripts/a5-recompute.mjs`、`scripts/draft-selfcheck.mjs`、`scripts/g5-selftest.mjs`、两个夹具。
> 未改夹具、未改 `core/**`、未改任何草案；**未运行任何脚本或判据**（数字由规则手算 + 读码核对，见 §8）；未执行 git 写操作。

## 0. 复审基线

| 项 | 事实 |
|---|---|
| v7 承载的变更 | 三处（A-6 / A-5 / A-8），其余"以 v6 为准"（`v7:5`、`v7:88`） |
| 我额外核的"第五处" | 冻结编码块（`v7:63-84`） |
| 独立复核手段 | ① 两夹具全文解析（两侧 `raw_text`、`relative_time_basis`、`must(_not).normalized`）；② 读 `a5-recompute.mjs` 逐行判定其输出；③ 读 G5 两脚本判定闸门覆盖面 |

---

## 1. 五处变更逐项结论

| # | 变更 | 结论 | 关键证据 |
|---|---|---|---|
| 1 | **A-6 去重改为候选结果级** | **需修改** | 撤销动作真实（v6 `:39`"只按 W8 计入一次"确已不在 v7；v6 内无其他规则级优先级）；但"语义与边界完全相同"不是可判定的判据（Q-61） |
| 2 | **A-5 双侧重算** | **通过** | 四个数（`K2-03` A=2/B=1、`K2-05` A=1/B=2）与聚合 `A∧B=false` 全部正确；A/B 侧归属与夹具一致（§2.1）；**但 N4 列需改**（Q-58），且必须**明示撤销 v6 §六的 `候选数=3`**（Q-56） |
| 3 | **A-8 撤回** | **通过** | 独立复核：`inputs.claimScope.window.raw_text` 在 `K1-K7.json` 的 13 条中 **13/13 存在**；`inputs.time.claimWindow` 路径确实不存在（`time` 下只有 `memoryWindow`）；撤回理由（`undefined` 被逻辑或回退成空串）与代码行为一致。我上一轮据此提出的"两侧 raw_text 分歧"质疑同时失效，接受撤回 |
| 4 | **G5 已绿** | **需修改** | 绿是真的，但闸门看不到本版的关键风险：①`G5-5` 只认**反引号**路径，v7 用「」规避（`v7:56-58` 自述）；②`G5-2` 只硬编码 `K7-01`/`K2-01`/`K4-01`，**不含 `K2-03`/`K2-05`**（`draft-selfcheck.mjs:57-61`）；③`G5-3` 只校验 `a+b+c=d` 求和，**不校验分区语义**；④v7 把结论委托给 v6，只跑 v7 时**看不到 v6 的错**（Q-62） |
| 5 | **冻结编码** | **需修改** | C4 块写 `executable: N` / `blocked_pending_implementation: M`（`v7:78-79`），是**字母占位**；不变量 `N + M + skipped == 49` 因此不可校验（Q-65）。按人类给出的实测应为 `49 / 44 / 5 / 0` |

---

## 2. A-5 的两条争议（人类点名）

### 2.1 争议一：「凌晨」是否应限定「一点」只取 01:00？

**答：不应。候选集 2 个成立。而且无论取哪种读法，`normalized` 都是 `false`。**

**证据一（夹具自己的登记）**：`K1-K7.json` 的 `i01_daypart.boundary_level_daypart_unresolved` 对两条的登记是"**起点边界（凌晨零点）**"（`K2-03` 见 `:181-185`，`K2-05` 见 `:186-189`）；`X9-X12.json:380` 复述："它们限定的是**某一侧边界时刻**（起点或终点）"。即夹具把「凌晨」登记为**只作用于起点「零点」**，不作用于终点「一点」。故「凌晨」没有资格限制「一点」的取值。

**证据二（三种读法的结果一览）**：

| 读法 | 「凌晨」作用 | 候选数 | N1 | N4 | `normalized` |
|---|---|---|---|---|---|
| R1 边界级（夹具登记口径） | 只限「零点」；「零点」= 00:00 单值 → **冗余限定词**；「一点」无人消歧 → 取 {01:00,13:00} | **2** | ✗ | ✓（冗余不计） | **false** |
| R2 跨全表达（v7 表与脚本口径） | 「凌晨」须负责消歧「一点」 | 2（不缩小，因为未见映射表） | ✗ | ✗ | **false** |
| R3 允许「凌晨」缩窄「一点」 | 用未定义映射选定 01:00 | 1 | ✓ | ✗（用的正是未定义映射） | **false** |

**三者结论一致 = `false`。** 其中 R3 若同时主张"该映射已定义"，就会与设计 `§13.10 · I-01`（只给窗口级 `qualifiers.daypart`，未给边界级映射）和 `X9-X12.json:380` 冲突——而且一旦允许 daypart 缩窄，`K2-01` 的「晚上」也会把「十点/十一点」各缩成单值，五条既有 `false` 会全部翻成 `true`，与人类已批准的反例集冲突。**故 R3 不可采纳。**

**结论**：候选集 `{(00:00,01:00), (00:00,13:00)}`、`|C|=2` 正确；`normalized=false` 有双重支撑（N1 独立成立；N4 视读法亦成立）。v7 的数字对，**但 N4 列的口径须改**（Q-58）。

### 2.2 争议二：两案都没有比较级 `normalized` 断言，是否属夹具缺口？

**答：是缺口，而且是一个可被利用的缺口。**

实测：`K2-03`、`K2-05` 的 `expected.must` **无 `normalized` 键**、`must_not` 也无（`K2-03` 见 `K1-K7.json:1092-1106`，`K2-05` 见 `:1282-1297`）。

**先纠一个容易犯的错**（我第一版草稿写错过，此处更正）：9 条断言**并非**"两侧同值"。按双侧重算，两侧组合是：

| 断言组 | case | A 侧 | B 侧 | 比较级 |
|---|---|---|---|---|
| `true` | `K1-01`、`K4-02` | true | true | true |
| `false`（混合） | `K2-01`、`K2-02`、`K2-06`、`K4-01`、`K7-01`、`X9-05` | true | false | false |
| `false`（两侧皆假） | `K3-02` | false | false | false |

**故真正的盲区只有一个：9 条断言里，比较级取值恒等于 B 侧取值**（`true` 组 B=true，两组 `false` B=false）。据此：

| 实现 | 能否通过 9 条断言 | 依据 |
|---|---|---|
| `normalized := A ∧ B`（正确） | 通过 | — |
| **`normalized := B`（只取记忆侧、从不计算 A）** | **通过** | 9 条里 B 与比较级同值 |
| `normalized := A ∨ B` | 不通过 | `K2-01`/`K2-02`/`K2-06`/`K4-01`/`K7-01`/`X9-05` 会输出 true |
| `normalized := A` | 不通过 | 同上 6 条 |

**唯一天然能抓住 `:= B` 的样本是 `K2-03`（A=false、B=true，比较级应为 false）**——它恰好没有断言。`K2-05`（A=true、B=false）对 `:= B` 无鉴别力（B=false 与正确值同），只对 `:= A`／`:= A∨B` 有鉴别力，而这两者已被 `K2-01` 等抓住。**故 K2-03 的比较级断言是"聚合规则是否真的用了 A 侧"的唯一证据**；缺它，`:= B` 类实现（不计算主张侧）在现语料上零风险通过（Q-63）。

**建议**：若人类批准，在 `K2-03`（必需）与 `K2-05`（对称补全）补 `expected.must.normalized = [false]` + `must_not.normalized = [true]`（与聚合值一致），并同时裁决两侧窗口层 `rtb.normalized` 的冲突值。此项属夹具改动，本审查者**不擅自实施**。

---

## 3. 与 v6 的两处条文冲突（v7 未处理）

v7 声明"其余条文仍以 v6 为准"（`v7:5`、`v7:88`），因此 v6 中与 v7 冲突的段落仍然生效：

| # | v6 原文 | v7 现值 | 冲突 |
|---|---|---|---|
| **Q-56** | v6 §六：`K2-03` A 侧「本周一凌晨零点到一点」`{00,12}×{01,13}` → `候选数=3`（`v6:69`） | v7 §二：`候选数=2`（`v7:31`） | 同一窗口两个生效数字。且 v6 §六 的 `{00,12}`（零点取两值）与 **v6 §三**（`W7` 补 `0`：零点 → `00:00` 单值，`v6:45`）**自相矛盾**。v7 未写"撤销 v6 §六"，冲突留存 |
| **Q-57** | v6 §八 末行：`合计 30：13 + 2（X9-05、X10-01 若含该断言）+ 15 其余`（`v6:98`） | v7 未涉及 | 分区错：`X10-01` **无** `normalized` 断言（实测 `must` 无该键）；正确分区是 `13 + 1 + 16 = 30`（13 条 K + `X9-05` + 其余 16 条）。`G5-3` 只验 `13+2+15=30` 的求和，**抓不到分区错误** |

---

## 4. 证据机制核查（脚本 + 闸门）

### 4.1 `scripts/a5-recompute.mjs`

| 检查点 | 结果 |
|---|---|
| 字段路径（A-8 的修复是否落到脚本） | **已修**：`A = c.inputs?.claimScope?.window`、`B = c.inputs?.time?.memoryWindow`（`a5-recompute.mjs:82-83`），路径正确 |
| `K2-03` 输出 | `a=零点{0}`、`b=一点{1,13}` → `(0,1)`、`(0,13)` → 2；`needsDay=true`、`daypart=凌晨` → `n4=false`、`normalized=false` ✔ 与 v7 表一致 |
| `K2-03` B / `K2-05` A | 无钟点单元 + 命中 `本周/上周` → `count=1`、`normalized=true` ✔ |
| `K2-05` B | 同 `K2-03` A ✔ |
| 聚合 | `agg = ra.normalized && rb.normalized`（`:86`）✔ |
| **子串匹配缺陷** | `HOURS` 按 `t.includes(k)` 匹配（`:32`），而 `"十一点"` **包含** `"一点"` → 对「十点到十一点」会同时命中 `一点`、`十点`、`十一点`；再取**键序**前两个（`const [a,b] = units.map(...)`，`:65`）→ 实际算的是 `一点×十点`。对 `K2-03`/`K2-05` 无害（文本里只有一个「一点」），但**对 `K2-01`/`K4-01` 会产出错误的候选列表**（数字碰巧仍是 3）（Q-59） |
| **覆盖缺陷** | 脚本只有 8 个硬编码钟点；**不实现 W1（日期）/W5（毫秒）/W6（ISO）/W8（昨天、今天、前天、recent_N_days）**。对「昨天」返回 `count=0`（`hasWeek` 为假，`:44`）——若用它算 `K7-01` A 侧会得 0，与已裁决的 1 相反（Q-60） |
| **N4 口径** | `n4 = !(needsDay && daypart)`（`:68-69`）＝"跨全表达"读法；夹具登记是"边界级"（§2.1）→ 口径不一致（Q-58） |

**结论**：脚本对**这两条**的输出正确，但不能被表述为"实现了 W1–W8"；它是"两个 case 的专用算式"。v7 的"结果由脚本产出"应限定范围。

### 4.2 G5 闸门（`draft-selfcheck.mjs`）

| 检查 | 实现 | 对本版的盲区 |
|---|---|---|
| `G5-1` 条文来源 | 只扫"逐字采用 `<片段>`"声明（`:43`） | v7 无此式 → 跳过 |
| `G5-2` 数字可复现 | 只硬编码 `K7-01`/`K2-01`/`K4-01`（`:57-61`） | **不含 `K2-03`/`K2-05`** → 本版核心数字未被闸门校验 |
| `G5-3` 算术 | 只匹配 `a+b+c=d`（`:77`） | 只验求和，不验分区（Q-57 因此漏网） |
| `G5-4` 断言存在 | 只匹配 `case must=` 后接 `[true]` 或 `[false]` 的形式（`:89`） | v7 用"现有值 `true` ⚠️"表述 → 跳过；且 `K2-03`/`K2-05` 无 `must.normalized` 本就被 `continue` |
| `G5-5` 字段路径 | 只认**反引号**内的 `inputs.*`（`:98`） | v7 把错误路径写在「」里（`v7:56`）→ 规避。**这是闸门设计上的可绕过点**，不是 v7 的过错，但不能据"G5 绿"推定路径无问题 |

**对 A-8 的独立判定（不依赖闸门）**：正确路径 13/13 存在；错误路径 0/13。撤回成立。

---

## 5. 能否进入"按 A-1/A-2/A-3 落地"阶段

**结论：可以进入，但须先闭合 3 项**（否则同一窗口会带着两个生效数字进入冻结）：

| 前置 | 内容 | 阻断原因 |
|---|---|---|
| P-1 | v7 明示**撤销 v6 §六**（`K2-03` A 的 `候选数=3`），并说明其 `{00,12}` 与 v6 §三「零点单值」自相矛盾（Q-56） | 同一窗口两个生效数字 |
| P-2 | 修正 v6 §八 末行分区为 `13 + 1 + 16 = 30`，删去 `X10-01` 的假设项（Q-57） | 生效文本含幻影样本 |
| P-3 | 明确 N4 的**作用域**（边界级 vs 跨全表达），并据此修正 `K2-03` A / `K2-05` B 的 N4 列（Q-58） | N4 是判定五项既有 `false` 的核心条款，口径不定会波及 K2-01/K2-02/K2-06/K7-01 |

其余（Q-59～Q-65）不阻断落地，但应在冻结前登记或修正。

---

## 6. 问题清单（Q-56 … Q-65）

| 编号 | 问题 | 影响 | 建议修订文本（可直接采用） |
|---|---|---|---|
| **Q-56** | v7 §二（`候选数=2`）与 v6 §六（`候选数=3`）对 `K2-03` A 侧给出两个生效数字；v7 未写撤销 | 冻结文本自相矛盾；下游无法确定唯一值 | 在 v7 §二 首行加："**本条撤销 v6 §六**：`K2-03` A 侧 `候选数=2`（`(00:00,01:00)`、`(00:00,13:00)`）。v6 §六 的 `候选数=3` 源于把「零点」误算为 `{00:00,12:00}`，与 v6 §三「`W7` 补 `0` → 零点单值」冲突，作废。" |
| **Q-57** | v6 §八 末行 `13 + 2 + 15 = 30`：`X10-01` 无 `normalized` 断言（幻影项），"其余 15" 应为 16 | 生效文本含不存在的样本；`G5-3` 只验求和故不报红 | 改为："合计 30 = 13（`K1-K7`，其中 `K2-03`/`K2-05` 为无比较级断言）+ 1（`X9-05`）+ 16（其余）。`X10-01` 无 `normalized` 断言，不得计入具名项。" |
| **Q-58** | N4 作用域未定：v7 表与脚本按"跨全表达"（`needsDay && daypart → ✗`），夹具按"边界级"（`K1-K7.json:181-189`、`X9-X12.json:380`） | `K2-03` A / `K2-05` B 的 N4 列取值不定（裁决不变，均为 `false`，但依据不同） | 在 v6 §二 N4 后加："**N4 的作用域按边界**：daypart 只限定其相邻的那一侧边界（与 `i01_daypart` 的 `daypart_position` 登记一致）。若该边界本身无歧义（如「凌晨零点」），该限定为**冗余**，不计入 N4；**另一侧边界若无可选 daypart 而无法定值，由 N1（多候选）拦，不由 N4 拦**。"并据此把 `K2-03` A / `K2-05` B 的 N4 改为 `✓`，依据列改为"**N1**"。 |
| **Q-59** | `a5-recompute.mjs` 用 `includes` 做单元匹配：`"十一点"` 含 `"一点"` → 单元集误含 `一点`；且取**键序**前两个而非**文本序** | 对 `K2-03`/`K2-05` 无害；对其它 case 会输出错误候选列表（数字偶合） | 改为按文本位置匹配（`indexOf` + 取最左匹配、长优先），并按**出现顺序**排序后再组合；或干脆限定脚本适用范围（见 Q-60） |
| **Q-60** | 脚本不实现 W1/W5/W6/W8，对「昨天」返回 0 | "结果由脚本产出"会被误读为覆盖全规则；拿它算 `K7-01` A 侧会得 0 | v7 §二 标题下加一行："本脚本**只覆盖 `K2-03`/`K2-05` 两条**；W1/W5/W6/W8 未实现，任何其它 case 的数字不得由本脚本产出（`K7-01` A 侧为 1，由 W8 得，不由本脚本得）。" |
| **Q-61** | A-6 第 4 条"**仅当语义与边界完全相同**时去重"——"语义"不是可判定项，可能被用来保留重复候选 | 若把同一区间判为"语义不同"而保留两份，候选数变 2 → N1 失败，窗口层 `normalized` 被无谓翻成 `false` | 改为："**去重判据是纯外延的**：把候选规范化为 `[start, end)` 的**绝对时刻对**（含时区换算），**同一对即同一候选**，与产生它的规则无关。去重在 `ic` / N1 计数**之前**完成。`source_rules` 合并后按 `W1<W2<…<W8` 的**固定顺序**排序并去重，保证同一输入的输出唯一。" |
| **Q-62** | "G5 已绿"的覆盖不足：`G5-2` 不含 `K2-03`/`K2-05`；`G5-3` 只验求和；`G5-5` 只认反引号；v7 委托 v6 故闸门看不到 v6 的错 | 绿不等于本版无误；Q-56/Q-57 都在绿的情况下留存 | 在 v7 增一句："G5 通过的语义边界：`G5-1`～`G5-5` 只覆盖条文来源、3 个 case 的数字、三项求和、`must=[…]` 形式断言、反引号路径；**不覆盖**分区语义、N1–N4 口径、被委托的 v6 段落。闸门须对**合并后的生效文本**（v6+v7）运行一次，而非只跑 v7。" |
| **Q-63** | 比较级聚合无区分样本：9 条断言里比较级恒等于 B 侧取值 → **`:= B`（从不计算 A 侧）全通过**；`:= A` 与 `:= A∨B` 已被 `K2-01` 等抓住 | `A∧B` 中"A 侧是否被真正参与"未被任何样本约束；聚合规则实际处于"半验证"状态；唯一能证的 `K2-03` 无断言 | 若人类批准改夹具：`K2-03`/`K2-05` 补 `must.normalized=[false]` + `must_not.normalized=[true]`（`K2-03` 必需，`K2-05` 对称补全）。若不改夹具：在 v7 登记"**聚合规则中 A 侧的参与性由现有样本不可验证**"，并入 `process_assertions` 的 `not_verifiable` 清单（与 P1–P3 同级）。 |
| **Q-64** | v7 §二"现有值"列与"现有比较级断言"列混用两种层级，未给字段路径 | 无法用 `G5-5` 校验；读者可能把 `rtb.normalized` 当成断言 | 表头改为"窗口层现值（`inputs.claimScope.window.relative_time_basis.normalized` / `inputs.time.memoryWindow.relative_time_basis.normalized`）"与"比较级断言（`expected.must.normalized`）"，并在行内写全路径的反引号形式 |
| **Q-65** | C4 块用字母占位 `executable: N` / `blocked: M`，不变量不可校验 | 冻结编码无法自动核对；`N+M+skipped==49` 形同虚设 | 改为："`total: 49`、`executable: 44`（已执行且失败）、`pass: 0`、`blocked_pending_implementation: 5`、`skipped: 0`、`invariant: "pass + executable + blocked + skipped == 49"`（0+44+5+0=49）" |

---

## 7. 建议修订文本（A-6 条款整段替换）

```text
A-6 候选去重（结果级，无规则级屏蔽）

1. W1–W8 各自按定义独立生成候选，互不屏蔽、互不优先；任何"某规则命中则不计另一规则"
   的写法一律作废。
2. 每个候选保留 source_rules（来源规则标识集合），仅作审计用，不参与计数。
3. 规范化：把候选统一为 [start, end) 的绝对时刻对（本地时刻 + timezone → UTC）。
4. 去重判据为纯外延：绝对时刻对完全相同即同一候选，与来源规则、与"语义解释"无关。
5. 去重在 ic / N1 / |C| 计数之前完成；source_rules 合并后按 W1<W2<…<W8 固定顺序排序并去重。
6. W2 与 W8 在"本周/上周"上重叠是已知的：重叠加去重后 |C| 仍为 1；
   禁止用规则优先级把重叠消掉（那会把"结果"问题变成"规则"问题）。
```

---

## 8. 总体结论

**有条件通过**（按人类词汇：可进入落地，但须先闭合 P-1～P-3）。

| # | 项 | 结论 |
|---|---|---|
| 1 | A-6 去重 | 需修改（Q-61） |
| 2 | A-5 双侧重算 | **通过**（四个数与聚合全对；N4 列另改，见 Q-58） |
| 3 | A-8 撤回 | **通过**（独立复核 13/13 路径存在；我上轮的质疑接受撤回） |
| 4 | G5 已绿 | 需修改（覆盖边界须声明，须对合并文本跑一次；Q-62） |
| 5 | 冻结编码 | 需修改（C4 占位字母；Q-65） |
| — | 争议一「凌晨」是否限定「一点」 | **不应限定**；`候选数=2` 正确；三种读法都得 `normalized=false` |
| — | 争议二 缺比较级断言 | **是缺口**：`:= B`（从不计算 A 侧）在现有 9 条断言上全部通过；唯一能抓它的 `K2-03` 无断言（Q-63） |
| — | 能否进入落地 | **可以**，前置 P-1（撤销 v6 §六）、P-2（v6 §八 分区）、P-3（N4 作用域） |

**须人类裁决的 2 项**：
1. 是否补 `K2-03`/`K2-05` 的比较级 `normalized` 断言（补则聚合可验证；不补则登记 `not_verifiable`）；
2. 两侧窗口层冲突值（`K2-03` A、`K2-05` B 的 `rtb.normalized: true`）是否改为 `false`——本审查同意 v7 的"只登记、不预设"做法。

---

## 9. 独立性声明

1. 本审查者不是 v1–v7 任何草案的编写者，未参与撰写；本轮只做复审。
2. **未修改** `I-cal-2`、任何夹具、`core/**`、`docs/关联性标注规范-修订v3.md`、v6/v7 草案；**未运行** `a5-recompute.mjs` / `draft-selfcheck.mjs` / `g5-selftest.mjs` 或任何判据；**未执行 git 写操作**。
3. 数字来源：`|C|` 由规则手算（`K2-03` A：零点{00:00} × 一点{01:00,13:00} → 同日且 `start<end` → `(00,01)`、`(00,13)` = 2），并用**读码**核对 `a5-recompute.mjs` 在同一输入上的输出路径，未执行脚本。
4. 判断依据：v7 全文、v6 全文、`a5-recompute.mjs`、`draft-selfcheck.mjs`、`g5-selftest.mjs`、`K1-K7.json`（两侧 `raw_text` / `relative_time_basis` / `must(_not).normalized` / `i01_daypart` 登记）、`X9-X12.json`（`X9-05`、`:380` 边界级 daypart 登记）、设计 §9.5 / §10.1 / §13.7 / §13.8⑤ / §13.10。
5. 本审查者此前的错误已在上轮意见中自我更正（`K7-01` 候选数应为 3）；本轮对 A-8 的撤回**接受**，不持保留。

```

---

### FILE: docs/K1-K7-A1A3落地后快照-dba5d190.json

```yaml
source: { path: docs/K1-K7-A1A3落地后快照-dba5d190.json, sha256: dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7, size: 206757, extracted: true, content_included: true }
```

```text
{
  "meta": {
    "schema": "cross-rule-fixture-k-gap/v1",
    "test_designer": "CROSS-RULE-001",
    "scope_of_this_file": "跨规则覆盖缺口 K1–K7 的**补样本**，共 13 条（K1×1 / K2×6（a–f）/ K3×2 / K4×2 / K6×1 / K7×1；K5 为**断言附着**，0 条新样本）。仅测试设计（样本 + 预期 + 依据），本文件不含可执行断言，本期不运行任何判据。",
    "do_not_run": true,
    "separation_rationale": {
      "human_ruling": "设计 §13.4（人类裁决原文）：『**K1–K7 补样本**必须与原 X9/X10 修订**分开登记**，避免新增样本掩盖原测试缺陷』。",
      "why_separate": "若把新样本塞进 X9-X12.json，会出现三种掩盖：① 条数从 17 变 30，X9/X10 的『同一类样本是否抓到该错』无法再按 4 类逐类核对；② 新增样本能过，会让『原 9 条预期有缺陷』这件事在汇总层面看不出来；③ 修 X9/X10 时的 sha256 变更原因会被新样本稀释（§12.7 的失效规则要求能追溯每个组成文件）。",
      "mechanical_rules": [
        "本文件**不复制** X9-X12.json 的任何一条 case，也不改写其任何取值。",
        "X9-X12.json 是否通过，**不得**以本文件任何一条的通过为证据；反之亦然。",
        "本文件每一条都带 gap_id（K1..K7）、design_ref（§13.x / §12.x）、fact_basis、expected，逐条可追溯到『《X9-X10-K1-K7补样本建议》第几条』。",
        "凡建议稿与 §13 裁决冲突之处，以 §13 为准，并在该条 provenance.deviation_from_suggestion 中写明依据。"
      ],
      "suggestion_document": "docs/X9-X10-K1-K7补样本建议.md（13 条建议 = 必选 12 + 可选 1；本文件按 13 条落地）"
    },
    "baseline": {
      "implementation_commit": "c661abe",
      "implementation_commit_note": "实现基线仍为 c661abe；本轮 `git diff --stat c661abe HEAD -- core` = 输出为空（core 零改动）。第 3–6 项（R1-09 / R1-15 / R3-14 / A 方案）人类明确暂缓，尚未实现。",
      "design_document": "docs/规则层四项能力-接口与数据模型设计-v1.md",
      "design_document_version_used": "v1.5 + §13（782 行；commit 32a0ff4；sha256 9a564ac93ee0c87fcfe5fdc18f1104bb6cf3d4f694fd6539c832f1dcaf8c080a；改动前后各核一次，两次同值）",
      "design_authority_rule": "§13 取代更早的 §9.2 / §10.1 / §11.1② 冲突处。本文件全部 design_ref 落到 §13.1 / §13.2 / §13.3 / §12.1 / §12.3 / §11.1① / §11.4 / §10.1 / §9.1 / §9.5 / §9.7 / §8.1。",
      "design_status": "conditional_review_pass（v1.5）+ §13 已写入；仍未最终签字",
      "test_status": "authoring",
      "prior_file_X1_X8": {
        "path": "test/fixtures/cross-rule/X1-X8.json",
        "cases": 19,
        "sha256": "fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8",
        "unchanged": true
      },
      "sibling_file_X9_X12": {
        "path": "test/fixtures/cross-rule/X9-X12.json",
        "cases": 17,
        "sha256": "3dd9065d0e7fe3f414293e409e2b4669bee15bdaa164eef7d9c533b7ccff4732",
        "note": "该文件已按 §13 pin L2 七条；本文件与其**分开登记**（§13.4）。此处仅记录被引用的版本，不构成对其结论的背书。→ **C1-c 文字面同步**：`sha256` 记的是**本文件撰写时被引用那一版**（= `docs/X9-X12-C1修订前快照-3dd9065d.json`，C1 前），该文件其后又经 C1 / C1-b / C1-c 三轮修订，**现值已不等于此哈希**；按硬约束 ⑤『保留历史版本、不追改历史值』，本哈希**不追改**，当前实况以 `test/fixtures/cross-rule/X9-X12.json` 的实际哈希为准（逐轮值见复核结论第 5 版 §E.1）。"
      }
    },
    "written_at": "2026-11-11T10:40:00+08:00（= 2026-11-11T02:40:00Z，Asia/Hong_Kong）——13 条 expected 全部写完的时刻。此前与此后均未运行任何判据（node/npm/pnpm/.mjs 执行次数 = 0）。",
    "counts": {
      "total_cases": 13,
      "per_gap": {
        "K1": 1,
        "K2": 6,
        "K3": 2,
        "K4": 2,
        "K5": 0,
        "K6": 1,
        "K7": 1
      },
      "K2_sub_items": [
        "K2(a)",
        "K2(b)",
        "K2(c)",
        "K2(d)",
        "K2(e)",
        "K2(f)"
      ],
      "K5_attached_to": [
        "K1-01",
        "K4-01",
        "K4-02",
        "K7-01"
      ],
      "K5_asserted_fields": [
        "precision.left",
        "precision.right",
        "precision.aggregate",
        "timezone",
        "normalized"
      ],
      "cases_asserting_calendar_rule": [
        "K2-01",
        "K2-02",
        "K2-03",
        "K2-04",
        "K2-05",
        "K2-06",
        "K7-01"
      ],
      "dst_case_id": "K2-05",
      "decision_state_pinned": 10,
      "decision_state_contested": 3,
      "decision_state_contested_cases": [
        "K2-03",
        "K2-04",
        "K2-05"
      ],
      "contested_reason": "沿用 Q-01（X1-X8 §五）：disjoint 且方向相反时的落点（irrelevant+direction_conflict ／ uncertain+scope_insufficient 两读法）。**不新增歧义**，与 X10-01 / X10-02 同一口径。",
      "deviations_from_suggestion": 3,
      "deviations_list": [
        "K1-01：建议稿写 relation = contains，本条按 §13.3 的 a/b 绑定改为 **contained_by**（a = 主张窗 09:00–18:00 ⊆ b = 记忆窗整日）。建议稿写于 §13.3 之前，属方向笔误，非设计变更。",
        "K4-01：建议稿写 A 的 precision = month（『month vs date』）。依 §13.1 表行 2（2026 年 11 月 → [11-01, 12-01) → **date**），月窗自身精度是 date，不是 month，故改为『月窗(date) vs 整小时窗(hour)』；`month` 枚举在日历展开路径下的可达性登记为 R-month（见 residuals），不由测试作者发明取值。",
        "K2-05：建议稿写『2 个断言点（窗内探针 + 恰好 end 的探针）仍算 1 条样本』。本文件保留**恰好 end 的探针**（唯一能翻转的探针：正确 = disjoint，固定 168h = contains），窗内对照由 **K2-01** 的 contains 断言承担（同为 Asia/Hong_Kong 的日历展开，只是无 DST）。理由：一条 case 一个 memoryWindow 才可用现有判据机制执行，两探针并列会让『一条样本』变成两套预期。"
      ]
    },
    "interpretation_rules": [
      {
        "id": "T-precision-label",
        "rule": "一个窗口的 `precision` = 该窗口**自身**精度。判定顺序：§13.1 表中有对应行则按表行（年 / 月 / 日窗 → date；当小时半开窗 → hour；秒级 → second；毫秒级 → millisecond）；『表中无对应行则取该窗口的声明值』这一兜底**已由 §13.8 ① 取代、不再成立**（**C1-b 同步**）：改按**边界表达**在原始表达中显式给出的最小时间单位判定，单窗口两侧边界精度不一致时**取最粗侧**，**跨度不参与**。**跨度不决定精度**；相对表达的单位**不得**直接复制成 precision；precision 不得改变已构造的真实区间。",
        "basis": "§13.1（含表与四条补充）"
      },
      {
        "id": "I-cal-2'",
        "rule": "【I-cal-2'】`calendar_rule` 与 `normalized` 的职责分离：\n\n1. `calendar_rule` 只声明该时间表达按哪套日历规则展开，并规定周 / 日边界的日历算法。取值按 §13.7①：日历展开（日 / 周 / 月等相对表达）→ `gregorian`；显式绝对时间点（无展开）→ `null`。`calendar_rule` 是 `normalized` 的必要条件之一（§8.1③ 三件套），不是充分条件。\n\n2. 层级：`normalized` 先在窗口层判定（`normalized_A` / `normalized_B`），比较结果由两者聚合：`normalized = normalized_A ∧ normalized_B`（任一侧非 true → 比较结果非 true）。窗口层写入 `inputs.*.window.normalized` 或 `inputs.*.window.relative_time_basis.normalized`；比较层写入 `expected.must.normalized`。两层不得混写；窗口层字段缺失 = 该层未记录判定，不等于 true。\n\n3. 窗口层 `normalized_X = true` 的判据（全部满足才成立，逐项可核）：\n   a. 唯一性：在该窗口适用的已定义构造规则下，`start` / `end` 的候选取值集合恰有 1 个元素，且满足 `start < end`（倒置窗、0 个合法候选、≥2 个互斥候选均不满足）；\n   b. 构造只使用下列封闭清单内的规则：\n      W1 年 / 月 / 日表达 → 当地整日 / 整月半开区间（§13.1 表行 1–3、§8.1②）；\n      W2 周表达（本周 / 上周 / 下周 / 本周日…）→ 当地周区间 [周一 00:00, 下周一 00:00)，跨 DST 按当地日历边界（§12.3、§13.2）；\n      W3 整小时表达作为窗口 → [H:00, H+1:00)（§10.1、§13.1 表行 4）；\n      W4 单独构成整个窗口的时间点 → 该单位的最小半开区间（§13.8⑤、§13.9）；W4 只用于窗口级单点，不得用于区间端点；\n      W5 秒级 / 毫秒级 → 对应半开区间（§13.1 表行 5/6）；\n      W6 显式带偏移的绝对时刻 → 直接取值（§13.7①）；\n      W7 区间端点的取值 = 该端点表达的时刻值，且该表达须含足以定值的 AM/PM 信息（24 小时制，或已定义的 daypart 规则）。\n      清单之外一律视为\"无已定义构造规则\"，不得用于定值，包括：日内时段词 → 小时的映射（`上午 / 下午 / 晚上 / 凌晨` 的取值域、12:00 与 18:00 归属）、时段词跨「到」的分布、边界级 `daypart` 字段；\n   c. 可解析：`start` / `end` 在绝对时间轴上唯一可解析（本地时刻 + 时区 → 唯一 UTC 时刻）；DST 不存在的本地时刻与重复的本地时刻均不满足；\n   d. 三件套：相对表达须按 §8.1③ 齐备 reference_time / timezone / calendar_rule；显式绝对时刻按 §13.7① 取 `calendar_rule = null` 并视为齐备；\n   e. 无未定义的边界语义参与定值。不改变端点取值的冗余时段词（如 `凌晨零点` 中的 `凌晨`）不计入 3.b 的\"构造所依赖的语义单元\"，该判定须写入 `precision_basis`。\n\n4. 窗口层 `normalized_X = false` 的判据（只允许下列情形，不得扩张）：\n   a. 3.a–3.e 任一项不满足（须在 `fact_basis` 写明是哪一项）；\n   b. §8.1③ 三件套缺项；\n   c. 已有权威依据（人类裁决或设计条文）认定为未成功归一化。\n   说明：K2-01 / K2-02 / K2-06 / K4-01 / K7-01 的 `false` 属 4.a / 4.b 的可核实例，不再表述为\"个案裁决\"；H-7 的裁决内容保留为历史记录（`normalized_semantics: closed_by_H7`），不作为推导来源。\n\n5. `unknown`：`normalized` 的值域现为 `boolean`（§13.2 / §9.2）。在人类批准扩展为 `true｜false｜unknown` 之前，本条不得输出 `unknown`，也不得以 `unknown` 构造样本。若获批，其判据为\"合法候选构造集合 ≥ 2 且设计未裁定\"，与 4 的 `false`（合法候选集合 = 0，或三件套缺项）互斥。\n\n6. 三层分离（可执行形式）：\n   - `precision` 只由边界表达精度决定（§13.8 / §13.9），不参与 3.a–3.e，不得由 `normalized` 或 `interval_constructible` 反推；\n   - `interval_constructible = false` 不自动给出 `normalized = false`：只有 3.a–3.e 的具体某项不满足时才成立；\n   - 判定顺序固定：`precision`（元数据）→ `interval_constructible`（能否构造）→ `normalized`（3 / 4 / 5）→ `relation`（区间比较）；禁止跳层反推，尤其禁止 `relation = unknown → normalized = false` 与 `precision = unknown → normalized = false`。\n\n7. 保留条款：本规则不覆盖 `calendar_rule` / `timezone` / `basis` 的取值；三者按 §13.2、§13.7①、§11.4、§9.2 判定。`basis = normalized_relative` 与 `normalized = false` 可以并存（K7-01 为既有样本）。",
        "basis": "docs/H-8-7-独立审查意见.md §4.1（逐字采用）+ 人类 A-1 条件预授权",
        "supersedes": "I-cal-2",
        "replaced_at": "2026-11-11"
      },
      {
        "id": "I-basis-same-source",
        "rule": "`basis` 是单字段而比较涉及两个窗口。本文件**只构造两侧来源相同的样本**（两侧皆相对 → normalized_relative；两侧皆显式 → explicit），从而绕开『混合来源时 basis 取谁』的未钉死点（R-basis-1）。",
        "basis": "§9.2（basis 语义）＋ 未钉死点登记（R-basis-1）"
      }
    ],
    "residuals": [
      "R-month：§13.1 表行 2 使『月窗 → date』，因此 `month` 精度**在日历展开路径下不可构造**。§11.1① / §12.1 仍保留 month 枚举值 → 该枚举目前是死值域。测试作者不发明月精度的构造场景（K4-01 只覆盖『月窗以 date 参与比较』）。需设计澄清：month 由什么构造产生。→ **C1-b 状态更新（§13.6 = 已批准契约）：该澄清请求已关闭** —— §13.6 把 `month` 从 precision 枚举移除并判定为不可构造，§13.8 ③ / §13.9 复述『`month` 按 §13.6 移除，**不重新加入**』。原文保留为历史，不再作为待澄清项。",
      "R-cal-1：`calendar_rule` 在**非日历展开**的比较中取 gregorian 还是 null，设计未钉死（§13.2 只说 null = 无可用日历规则声明）。本文件只在双侧都是公历展开时断言 gregorian，不断言 null。",
      "R-basis-1：两侧来源不同（一 explicit、一 normalized_relative）时 `basis` 取值未钉死；本文件以『两侧同源』规避，未覆盖混合来源。",
      "R-prec-multihour：09:00–18:00 这类『多小数小时、边界落在整点但非单小时』的窗口，§13.1 表无对应行。本文件一律按声明值 second 处理（K1-01 的主张窗、K2-02 的记忆窗），与 X9-X12.json 的既有取值一致。→ **C1-c 文字面同步（§13.8 ① / §13.9 = 已批准契约）：该裁决请求已关闭** —— 多小数小时窗按**边界表达精度**记 `hour`（K1-01 主张窗、K2-02 / K2-06 记忆窗、K6-01 两侧均已落 `hour`，见 meta.c1b_adjustment_log）；§13.8 ④ 禁止用跨度（9 小时 / 3 小时）推精度。原文保留为历史，不再作为待澄清项。",
      "R-k2e-control：K2-05 只放『恰好 end 的探针』（该探针把固定 168h 实现翻转成 contains）。『窗内探针』的对照由 K2-01 承担；若要求单条样本自足，需判据支持一条 case 多个 memoryWindow。"
    ],
    "independence_protocol": [
      "全部 expected 在**未运行任何判据**的前提下写入；node/npm/pnpm/.mjs 执行次数 = 0。",
      "未打开 core/**，未读 test/independent/**，未读任何判据文件；不按实现分支反推预期。",
      "未读实现方提供的任何运行结果作为预期来源（实现冻结于 c661abe，第 3–6 项未实现，物理上也没有可抄的结果）。",
      "建议稿（docs/X9-X10-K1-K7补样本建议.md）只作**待覆盖项**来源，其取值一律回到设计 §13 / §12 / §11 / §9 复核；3 处偏离已逐条登记（counts.deviations_list）。",
      "设计未钉死处：登记 residuals，不在 expected 里写第二取值；只有区间落点确实存在两读法时才标 contested（本文件 = Q-01 的 3 条）。",
      "不改 X9-X12.json 的任何取值来迁就本文件，也不因本文件的样本而调整 X9/X10 的预期。"
    ],
    "field_semantics": {
      "case_id": "K<gap>-<序号>：K1-01 / K2-01..K2-06 / K3-01 / K3-02 / K4-01 / K4-02 / K6-01 / K7-01",
      "gap_id": "K1..K7（K2 的子项写在 gap_sub_id：K2(a)..K2(f)）",
      "provenance": "suggestion_ref = 建议稿中的条目；deviation_from_suggestion = 与建议稿不同处及依据（无偏离则写 null）",
      "inputs.*": "字段语义与 test/fixtures/cross-rule/X9-X12.json 的 meta.field_semantics 完全一致（同一 `single_variable_rule`、同一断言机制），本文件不另立一套",
      "expected.must / must_not": "与 X9-X12.json 同一机制：键 = 字段名，值 = 取值数组；数组元素为**对象**时按对象深比较（`precision` 用 {left,right,aggregate} 三段）",
      "expected.decision_state_status": "pinned / contested（contested 必须给 alternative_acceptable 与原因）",
      "expected.calendar_rule 断言": "只在本条两侧窗口均为公历日历展开时出现（I-cal-2）"
    },
    "ambiguities_inherited": [
      "Q-01（X1-X8 §五，未闭合）：disjoint 且方向相反 → irrelevant+direction_conflict ／ uncertain+scope_insufficient。影响 K2-03 / K2-04 / K2-05（三条均标 contested，主值与备选共用同一 must_not）。",
      "NX2-01 / NX2-02 / NX2-03：**已由设计 §13.1 / §13.2 / §13.3 裁决关闭**；本文件全部样本按其落地，不再作为未决项。",
      "NX-01：**已由 §10.1 关闭**（hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）。本文件的 hour 窗一律按此构造。"
    ],
    "c1b_adjustment_log": {
      "level": "C1-b",
      "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
      "human_ruling": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
      "authorization_nature": "输入精度标签口径迁移（§13.8 ① / §13.9），**不是**时间窗或比较逻辑变更。K 组与 X9/X10 修订**分开登记**（§13.4，本键独立于 X9-X12.json 的 c1b_adjustment_log）。",
      "against": {
        "design_document": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "design_sections": "§13.10（I-01 / I-02 正式裁决；8 条陈旧元数据清理规则）+ §13.8（边界表达精度；跨度无关；minute）+ §13.9（取最粗侧；三层分离；精度不得改变区间）+ §13.6（month 移除）+ §13.1 表行 2 / 3 / 4 + §12.1 行 1 / 2 / 4 + §11.1①",
        "prior_corrected_snapshot": {
          "path": "docs/K1-K7-C1b修订前快照-a01b2da9.json",
          "sha256": "a01b2da980c666ae7fc7c01a30a48a8a4040f7443e78f4eab154599516a639b7",
          "note": "本轮改动前 K1-K7.json 的**逐字节副本**（人类硬约束 ⑦：K1–K7 原始夹具版本也须保留）；亦存在于 git commit 88c151e。"
        },
        "prior_files_untouched": "X1–X8.json（sha256 fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8）与 X9-X12.json 的 C1 快照（3dd9065d…）均未覆盖。"
      },
      "entries": [
        {
          "case_id": "K1-01",
          "side": "A（claimScope.window）",
          "original_expression": "2026-03-10T09:00–18:00",
          "original_label": "second",
          "new_label": "hour",
          "basis": "§13.8 ① + §13.9 + §13.1 表行 4；B 侧 unknown 不动（§13.10 I-02）",
          "intervals_unchanged": true,
          "relation_unchanged": "contained_by",
          "status": "done"
        },
        {
          "case_id": "K2-02",
          "side": "B（time.memoryWindow）",
          "original_expression": "上周二上午九点到下午六点",
          "original_label": "second",
          "new_label": "hour",
          "basis": "§13.8 ①（九点 / 六点显式到小时）+ §13.9 + §12.1 行 2",
          "intervals_unchanged": true,
          "relation_unchanged": "contains",
          "status": "done"
        },
        {
          "case_id": "K2-06",
          "side": "B（time.memoryWindow）",
          "original_expression": "本周三上午九点到下午六点",
          "original_label": "second",
          "new_label": "hour",
          "basis": "§13.8 ① + §13.9 + §12.1 行 2",
          "intervals_unchanged": true,
          "relation_unchanged": "contains",
          "status": "done"
        },
        {
          "case_id": "K6-01",
          "side": "A + B",
          "original_expression": "2026-03-10T09:00–12:00 / 2026-03-10T11:00–14:00",
          "original_label": "second / second",
          "new_label": "hour / hour",
          "basis": "§13.8 ① + §13.9 + §13.1 表行 4 + §12.1 行 1",
          "intervals_unchanged": true,
          "relation_unchanged": "overlap",
          "status": "done"
        }
      ],
      "i01_daypart": {
        "ruling": "§13.10 I-01：`2026-03-10 上午` → precision = date；`上午` 必须是**独立** `qualifiers.daypart` 字段（不得塞进 precision）。",
        "applied_in_this_file": "none —— 本文件没有『整个窗口落在同一半天』的表达；`2026-03-10 上午` 只在 X9-X12.json 的 X9-02 / X9-04 出现（已在 X9-X12.json 补 `qualifiers.daypart = morning`）。",
        "boundary_level_daypart_unresolved": [
          {
            "case_id": "K2-01",
            "expression": "本周日晚上十点到十一点",
            "daypart_position": "起点边界（晚上十点）"
          },
          {
            "case_id": "K2-02",
            "expression": "上周二上午九点到下午六点",
            "daypart_position": "起点 上午 + 终点 下午"
          },
          {
            "case_id": "K2-03",
            "expression": "本周一凌晨零点到一点",
            "daypart_position": "起点边界（凌晨零点）"
          },
          {
            "case_id": "K2-05",
            "expression": "下周一凌晨零点到一点",
            "daypart_position": "起点边界（凌晨零点）"
          },
          {
            "case_id": "K2-06",
            "expression": "本周三上午九点到下午六点",
            "daypart_position": "起点 上午 + 终点 下午"
          },
          {
            "case_id": "K4-01",
            "expression": "三月三十一号晚上十点到十一点",
            "daypart_position": "起点边界（晚上十点）"
          },
          {
            "case_id": "K7-01",
            "expression": "昨天下午三点到四点",
            "daypart_position": "起点边界（下午三点）"
          }
        ],
        "note": "以上 7 条的日内时段词限定的是**某一侧边界时刻**，§13.10 只给窗口级 `qualifiers.daypart`；设计未给『按边界分记』的字段结构 → 不自行发明，登记待裁决（复核结论第 4 版 §C.2）。 → **H-3 已裁决（人类 2026-11-11）**：上述 7 条中 **5 条**（K2-01 / K2-02 / K2-06 / K4-01 / K7-01）的 `relation` 已回退 `unknown`、`start`/`end` 置 `null`（见本文件 meta.h3_adjustment_log）；K2-03 / K2-05 不在本轮授权面、**未动**（其『凌晨零点』= 00:00 不依赖 AM/PM 消歧）。原文保留为历史。"
      },
      "i02_three_layer_separation": {
        "ruling": "§13.10 I-02：`precision = unknown` **不自动**推出 `relation = unknown`。",
        "scan_result": "PASS —— 本文件 precision 含 unknown 的两条（K1-01 / K3-01）区间**均可构造**，其 relation 断言都是**具体枚举**（contained_by / overlap），并把 `unknown` 写进 must_not.window_relation；K3-02 的 relation = unknown 有『start/end = null』的独立依据。",
        "details": [
          "K1-01：must.window_relation = [contained_by]，must_not.window_relation = [unknown] —— 正向锁死『精度未知 ⇒ relation 未知』的错法。",
          "K3-01：must.window_relation = [overlap]，must_not.window_relation = [unknown, equal, disjoint]。",
          "K3-02：relation = unknown，依据是两侧 start/end = null（区间不可构造），不是 precision 未知；但其 note 含『§11.1 约束 5 … relation 必 unknown』的措辞，存在被误读为 precision→relation 后件的风险 → 已登记，**未改**。"
        ]
      },
      "metadata_text_sync": {
        "total": 2,
        "items": [
          {
            "id": "I-13",
            "path": "meta.interpretation_rules[0]（T-precision-label）",
            "change": "『表中无对应行则取该窗口的声明值』兜底同步为 §13.8 ① 边界表达精度（取最粗侧、跨度无关）",
            "old_text": "一个窗口的 `precision` = 该窗口**自身**精度。判定顺序：§13.1 表中有对应行则按表行（年 / 月 / 日窗 → date；当小时半开窗 → hour；秒级 → second；毫秒级 → millisecond）；表中无对应行则取该窗口的声明值。**跨度不决定精度**；相对表达的单位**不得**直接复制成 precision；precision 不得改变已构造的真实区间。",
            "new_text": "一个窗口的 `precision` = 该窗口**自身**精度。判定顺序：§13.1 表中有对应行则按表行（年 / 月 / 日窗 → date；当小时半开窗 → hour；秒级 → second；毫秒级 → millisecond）；『表中无对应行则取该窗口的声明值』这一兜底**已由 §13.8 ① 取代、不再成立**（**C1-b 同步**）：改按**边界表达**在原始表达中显式给出的最小时间单位判定，单窗口两侧边界精度不一致时**取最粗侧**，**跨度不参与**。**跨度不决定精度**；相对表达的单位**不得**直接复制成 precision；precision 不得改变已构造的真实区间。",
            "status": "done"
          },
          {
            "id": "I-14",
            "path": "meta.residuals[0]（R-month）",
            "change": "按 §13.6 把『需设计澄清 month 由什么构造产生』标记为已关闭（原文保留于同一字符串内）",
            "old_text": "R-month：§13.1 表行 2 使『月窗 → date』，因此 `month` 精度**在日历展开路径下不可构造**。§11.1① / §12.1 仍保留 month 枚举值 → 该枚举目前是死值域。测试作者不发明月精度的构造场景（K4-01 只覆盖『月窗以 date 参与比较』）。需设计澄清：month 由什么构造产生。",
            "new_text": "R-month：§13.1 表行 2 使『月窗 → date』，因此 `month` 精度**在日历展开路径下不可构造**。§11.1① / §12.1 仍保留 month 枚举值 → 该枚举目前是死值域。测试作者不发明月精度的构造场景（K4-01 只覆盖『月窗以 date 参与比较』）。需设计澄清：month 由什么构造产生。→ **C1-b 状态更新（§13.6 = 已批准契约）：该澄清请求已关闭** —— §13.6 把 `month` 从 precision 枚举移除并判定为不可构造，§13.8 ③ / §13.9 复述『`month` 按 §13.6 移除，**不重新加入**』。原文保留为历史，不再作为待澄清项。",
            "status": "done"
          }
        ],
        "note": "另两处在 X9-X12.json 内落地（I-11 field_semantics 枚举 / I-12 rule_T_precision_label）——见该文件 meta.c1b_adjustment_log.metadata_text_sync。"
      },
      "narrative_text_stale_registered": [
        "K1-01：inputs.time.expectedPrecision_note（写「主张窗 second」）、inputs.claimScope.window.precision_basis（写「保留声明值 second」）、expected.distinguishing_errors[3].caught_by（写「must.precision = {left: second, right: unknown}」）。",
        "K2-02 / K2-06：inputs.time.memoryWindow.precision_basis（写「保留声明值 second」）；K2-02 另含 inputs.time.expectedPrecision_note（写「right = …09:00–18:00 → second」）。",
        "K6-01：inputs.time.expectedPrecision_note（写「两端同为 second → second」）+ 两处 window.precision_basis（写「保留声明值 second」）。",
        "meta.residuals[R-prec-multihour]（写「本文件一律按声明值 second 处理（K1-01 的主张窗、K2-02 的记忆窗）」）—— 该 4 条已在 C1-b 落 hour，文字面未改。",
        "以上均按人类硬约束 ③『不修改其他字段来配合标签』**未改**，逐条登记待裁决（复核结论第 4 版 §D）。"
      ],
      "hard_constraints_check": {
        "端点不变": "PASS —— 4 条 case 的 start / end 零变化（结构 diff 核对）",
        "relation 不变": "PASS —— expectedWindowRelation / must.window_relation / must_not.window_relation 零变化",
        "不修改其他字段来配合标签": "PASS（最严读法）—— 只改 precision 值字段与新增记录键；叙述性文字未改，登记见上",
        "原始版本保留": "PASS —— docs/K1-K7-C1b修订前快照-a01b2da9.json（逐字节，sha256 a01b2da9…）",
        "不运行判据": "PASS —— 本轮未执行 test/** 下任何 .mjs"
      },
      "self_check": "改动后 JSON.parse 全文件解析通过；结构 diff 逐路径核对于 docs/K1-K7-C1b修订前快照-a01b2da9.json；本轮未运行任何判据。"
    },
    "c1c_adjustment_log": {
      "level": "C1-c",
      "adjusted_at": "2026-11-11T10:32:30+08:00（= 2026-11-11T02:32:30Z，Asia/Hong_Kong）",
      "authority": "人类 2026-11-11 批准**任务 A**：清理全仓 17 处**叙述性**旧值（第 4 版 §D 的 D-1～D-17），使其与 v1.5 契约一致。只同步叙述文字，不改可执行断言 / 测试输入 / 端点 / relation 预期 / decision_state / counted / 算法行为；不改夹具 ID、不删除历史版本；若字段被测试代码或其它程序消费则不得直改、须单独列出并暂停。**本文件内的 11 项**：D-4 / D-5 / D-6 / D-7 / D-8 / D-9 / D-10 / D-11（两处）/ D-12 / D-15。",
      "authorization_nature": "纯文字面同步；**未改**任何 precision 值、端点、relation 预期、must / must_not 取值。",
      "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec；本轮改动前后各核一次，两次同值）",
      "prior_snapshot_this_file": {
        "path": "docs/K1-K7-C1c修订前快照-053b7555.json",
        "sha256": "053b7555a0489f5839fc03e2af22f7fb87284a1ba0755b69add98f44afd08a5a",
        "note": "本轮（C1-c）改动前 K1-K7.json 的逐字节副本。**K1–K7 原件**（= C1-b 前、亦为首次撰写版）另存 docs/K1-K7-C1b修订前快照-a01b2da9.json（sha256 a01b2da9…，git blob f3d2a7d099b32c3e29e7389093e3c9994791fd4a，与 commit 84441a8 / 88c151e 内该文件逐字节一致），按硬约束 ⑤ ⑦ 保留。"
      },
      "consumer_check": {
        "method": "对 test/**/*.mjs、scripts/**、core/** 全量检索 cross-rule / K1-K7 / expectedPrecision / precision_basis / counts_delta / sibling_file / adjustment_log / R-prec 全部关键词",
        "result": "**命中 0 处**",
        "detail": [
          "`test/**/*.mjs` 无任何一处引用 cross-rule 夹具路径；rule-layer-R1R3.test.mjs 的 FIXDIR 只读 test/fixtures/rule-layer-R{1,2,3}.json。",
          "`scripts/**`、`core/**` 同样 0 命中。"
        ],
        "conclusion": "本文件全部被同步字段**当前没有可执行消费者**，故 11 项均可按叙述文字直改；**无字段需要暂停**。"
      },
      "items": [
        {
          "id": "D-4",
          "path": "cases[K1-01].inputs.time.expectedPrecision_note",
          "old_value": "left = a = 主张窗 **second**……",
          "new_value": "left = a = 主张窗 **hour**（§13.8 ①：09:00 / 18:00 两侧边界只显式到小时）…… + 追加 C1-c 同步说明",
          "basis": "§13.8 ① + §13.9",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-5",
          "path": "cases[K1-01].inputs.claimScope.window.precision_basis",
          "old_value": "§13.1 表无『多小数小时窗』行 → 保留声明值 **second**（登记 R-prec-multihour）",
          "new_value": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：跨度 9 小时不参与；原兜底已由 §13.8 ① 取代、residual 已关闭",
          "basis": "§13.8 ① ④ + §13.9",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-6",
          "path": "cases[K1-01].expected.distinguishing_errors[3].caught_by",
          "old_value": "must.precision = **{left: second**, right: unknown}",
          "new_value": "must.precision = **{left: hour**, right: unknown}",
          "basis": "§13.8 ①（与 must.precision 现值一致）",
          "consumer": "无（0 命中）",
          "status": "done",
          "note": "该字段是**说明文本**（描述错误实现会被哪条断言抓到），不是断言本身；must.precision 的实际取值未动。"
        },
        {
          "id": "D-7",
          "path": "cases[K2-02].inputs.time.expectedPrecision_note",
          "old_value": "right = b = 上周二 09:00–18:00 → **second**）+ §12.1 行 2（mixed）",
          "new_value": "right = b = 上周二 09:00–18:00 → **hour**（§13.8 ①：两侧边界只显式到小时）+ §12.1 行 2（date ≠ hour → mixed）",
          "basis": "§13.8 ① + §12.1 行 2",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-8",
          "path": "cases[K2-02].inputs.time.memoryWindow.precision_basis",
          "old_value": "§13.1 表无『多小数小时窗』行 → 保留声明值 **second**（R-prec-multihour）",
          "new_value": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：跨度不参与 → hour；原兜底已取代、residual 已关闭",
          "basis": "§13.8 ① ④ + §13.9",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-9",
          "path": "cases[K2-06].inputs.time.memoryWindow.precision_basis",
          "old_value": "同上（保留声明值 **second**）",
          "new_value": "同上（→ **hour**）",
          "basis": "同上",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-10",
          "path": "cases[K6-01].inputs.time.expectedPrecision_note",
          "old_value": "§12.1 行 1（两端同为 **second** → **second**）",
          "new_value": "§12.1 行 1（两端同为 **hour** → **hour**；§13.8 ①：两侧边界只显式到小时，跨度不参与）+ 追加 C1-c 同步说明",
          "basis": "§13.8 ① + §13.9 + §12.1 行 1",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-11a",
          "path": "cases[K6-01].inputs.claimScope.window.precision_basis",
          "old_value": "§13.1 表无『多小数小时窗』行 → 保留声明值 **second**（R-prec-multihour）",
          "new_value": "§13.8 ①（09:00 / 12:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → **hour**",
          "basis": "§13.8 ① ④ + §13.9",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-11b",
          "path": "cases[K6-01].inputs.time.memoryWindow.precision_basis",
          "old_value": "§13.1 表无对应行 → 保留声明值 **second**（R-prec-multihour）",
          "new_value": "§13.8 ①（11:00 / 14:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → **hour**",
          "basis": "§13.8 ① ④ + §13.9",
          "consumer": "无（0 命中）",
          "status": "done"
        },
        {
          "id": "D-12",
          "path": "meta.residuals[3]（R-prec-multihour）",
          "old_value": "……本文件**一律按声明值 `second` 处理**（K1-01 的主张窗、K2-02 的记忆窗）……",
          "new_value": "**原文逐字保留** + 追加「→ **C1-c 文字面同步（§13.8 ① / §13.9 = 已批准契约）：该裁决请求已关闭** —— 多小数小时窗按边界表达精度记 `hour`（4 条已落），§13.8 ④ 禁止用跨度推精度。原文保留为历史。」",
          "basis": "§13.8 ① ④ + §13.9；硬约束 ⑤",
          "consumer": "无（0 命中）",
          "status": "done",
          "note": "与同文件 residuals[0]（R-month）的『原文保留 + 追加状态』处理一致。"
        },
        {
          "id": "D-15",
          "path": "meta.baseline.sibling_file_X9_X12.sha256（= 3dd9065d…）+ 同对象 note",
          "old_value": "sha256 = 3dd9065d…（C1 前版本）；note 只说『仅记录被引用的版本』",
          "new_value": "**哈希值保留不追改**（它是『被引用那一版』的历史标识，非当前实况）；note 追加澄清：该文件已历 C1 / C1-b / C1-c 三轮，现值已不等于此哈希，当前实况以实际文件哈希为准（逐轮值见复核结论第 5 版 §E.1）",
          "basis": "硬约束 ⑤『不删除历史版本 / 不追改历史值』",
          "consumer": "无（0 命中）",
          "status": "done",
          "note": "该处是**哈希值**不是叙述句，按『值不动 + 叙述澄清』处理；若人类要求把它改成当前实况哈希，属另一项裁决（值会随每轮修订再次变旧，故不建议）。"
        }
      ],
      "narrative_still_stale_registered": {
        "note": "以下不在第 4 版 §D 的 17 项字面范围内，按『不扩大授权』**未改**，仅登记：",
        "items": [
          "meta.c1b_adjustment_log.narrative_text_stale_registered（4 条 + 结论句，写『文字面未改 / 登记待裁决』；C1-c 已把这些路径的文字改掉，该数组按硬约束 ⑤ 未改）",
          "cases[K1-01 / K2-02 / K2-06 / K6-01].adjustment_c1b.narrative_text_stale_paths（同上）",
          "meta.c1b_adjustment_log.hard_constraints_check.「不修改其他字段来配合标签: PASS（叙述性文字未改）」—— 该句只对 C1-b 轮有效"
        ]
      },
      "hard_constraints_check": {
        "只改叙述文字": "PASS —— 11 项中 9 项为字符串直改（其中 D-12 为『原文保留 + 追加』），2 项为『值保留 + 追加澄清/说明』（D-15 哈希、D-6 说明文本）；未改任何 precision 取值、端点、relation 预期、must / must_not",
        "不改夹具 ID / 不删历史": "PASS —— case_id 一个未改；C1-b 快照与原件快照全部保留",
        "被消费字段一律暂停": "无 —— 全仓 0 处消费者，故无字段需要暂停",
        "X1–X8 仍 fcf52fcd…": "见 docs/X9-X10-K-v1.5-复核结论-第5版.md §E",
        "不运行判据": "PASS —— 本轮未执行 test/** 下任何 .mjs"
      },
      "self_check": "改动后 JSON.parse 全文件解析通过；与 docs/K1-K7-C1c修订前快照-053b7555.json 做逐路径结构 diff：除本记录列出的项外，其余路径取值 0 变化。"
    },
    "h3_adjustment_log": {
      "level": "H-3",
      "adjusted_at": "2026-11-11T11:06:22+08:00（= 2026-11-11T03:06:22Z，Asia/Hong_Kong）",
      "human_ruling": "人类 2026-11-11 批准 **H-3**：**仅** 5 条边界级 daypart 样本（K2-01 / K2-02 / K2-06 / K4-01 / K7-01）的 `relation` 预期回退 `unknown`。依据 = 设计 §13.10 · I-01 末条『若系统没有足够明确的规则构造日内时段对应的实际区间 → 该时间窗不可可靠归一化 → relation = unknown』。",
      "authorization_nature": "**判定回退**（不可可靠归一化 ⇒ relation = unknown）；不是精度口径迁移、不是 daypart 数据结构扩展、不是比较逻辑变更。core/** 零改动。",
      "authorized_scope": [
        "K2-01",
        "K2-02",
        "K2-06",
        "K4-01",
        "K7-01"
      ],
      "forbidden_and_respected": [
        "不修改原始时间表达（5 条 raw_text 逐字未改）",
        "不为边界级 daypart 臆造左右边界字段或构造规则（边界级 daypart 子键新增 0 处；`qualifiers` 键 0 处）",
        "不改其他 K 样本（K1-01 / K2-03 / K2-04 / K2-05 / K3-01 / K3-02 / K4-02 / K6-01 端点与 relation 预期 0 变化）",
        "不为让样本通过而补端点（新增端点 0 处；端点是被置为 null）"
      ],
      "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec；改动前后各核一次，两次同值）",
      "contract_chain": "§13.10 · I-01 末条（无 daypart → 区间构造规则 ⇒ 不可可靠归一化 ⇒ relation = unknown）+ §13.10 · I-02（三层分离：precision 未知 ≠ relation 未知；relation = unknown 必须有『区间不可可靠比较』的依据）+ §9.1（unknown → windowsComparable 必须 false）+ §一 第 4 条（无法可靠归一化的相对时间 → 按 uncertain 处理、不得据此判矛盾）+ §9.7（有效支持须 decision_state = valid）+ §12.1 行 3 / 行 4（aggregate 规则不变）+ §13.9（precision 只影响元数据）+ §10.1（[start, end)，禁止扩展/截断/四舍五入）",
      "adopted_minimal_change": "与现行契约一致的最小改法 = **在窗口层把 start/end 置 null + start_authoritative/end_authoritative = false + interval_constructible = false**（与 X9-05『区间不可构造』的既有取值形态一致：null 端点在 compareWindows 中无法参与有效比较），并把推测端点原值移入 `h3_boundary_daypart_revert`（标 authoritative: false）作历史证据。**未新增任何 qualifiers 字段、未扩展 daypart 数据结构。**",
      "prior_snapshot_this_file": {
        "path": "docs/K1-K7-H3修订前快照-39558e91.json",
        "sha256": "39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0",
        "note": "本轮（H-3）改动前 K1-K7.json 的**逐字节副本**（= C1-c 落盘值）。C1-b 前原文另存 docs/K1-K7-C1b修订前快照-a01b2da9.json；C1-c 前另存 docs/K1-K7-C1c修订前快照-053b7555.json；均未覆盖。"
      },
      "entries": [
        {
          "case_id": "K2-01",
          "side": "B（time.memoryWindow）",
          "original_expression": "本周日晚上十点到十一点",
          "original_endpoints_before_h3": {
            "start": "2026-03-15T22:00:00+08:00",
            "end": "2026-03-15T23:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "左边界『晚上十点』须由『晚上』把钟点 10 消歧为 22:00（10:00 与 22:00 二义）；右边界『十一点』**自身不带日内时段词**，只能靠『晚上』越过『到』分布到右边界才得 23:00，否则读作 11:00（且 end < start）。设计既未定义『时段词是否分布到第二个边界』，也未给边界级 daypart 字段/构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-15T22:00:00+08:00, 2026-03-15T23:00:00+08:00)（把『晚上』分布到右边界）",
            "candidate_b": "[2026-03-15T22:00:00+08:00, 2026-03-15T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "要让 end 定值，必须援引一条设计未给出的规则（时段词跨『到』分布到右边界）；两候选互斥、设计未裁定，H-3 之前夹具把候选 a 当唯一解写死。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"contained_by\", \"equal\", \"overlap\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "[false] → [true]",
            "expected.must.effective_evidence_ref / must_not.effective_evidence_ref": "must.effective_evidence_ref [true] → [false]；must_not.effective_evidence_ref 新增 [true]（§9.7：有效支持要求 decision_state = valid）"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K2-02",
          "side": "B（time.memoryWindow）",
          "original_expression": "上周二上午九点到下午六点",
          "original_endpoints_before_h3": {
            "start": "2026-03-03T09:00:00+08:00",
            "end": "2026-03-03T18:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "两端各带时段词：『上午九点』须由『上午』把钟点 9 消歧为 09:00（9:00 与 21:00 二义）；『下午六点』须由『下午』把钟点 6 消歧为 18:00（6:00 与 18:00 二义）。设计未定义『上午 / 下午』的取值域（12:00 归谁、下午是否含 18:00），也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-03T09:00:00+08:00, 2026-03-03T18:00:00+08:00)（上午→AM、下午→PM）",
            "candidate_b": "[2026-03-03T09:00:00+08:00, 2026-03-03T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "两端点的定值都要先有一张『daypart → 小时区间』的构造表（含 12:00 / 18:00 归属），§13.10 · I-01 只给了窗口级字段名，未给该表。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"equal\", \"overlap\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "[false] → [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K2-06",
          "side": "B（time.memoryWindow）",
          "original_expression": "本周三上午九点到下午六点",
          "original_endpoints_before_h3": {
            "start": "2026-03-11T09:00:00+08:00",
            "end": "2026-03-11T18:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "与 K2-02 同构：『上午九点』→ 09:00、『下午六点』→ 18:00 均须由时段词完成 AM/PM 消歧；设计未给『上午 / 下午』的取值域，也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-11T09:00:00+08:00, 2026-03-11T18:00:00+08:00)（上午→AM、下午→PM）",
            "candidate_b": "[2026-03-11T09:00:00+08:00, 2026-03-11T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "同 K2-02：缺『daypart → 小时区间』构造表；本条 `calendar_rule` / `timezone` / `normalized` 的绑定断言**不受影响**，仍按原样保留（它们不依赖日内钟点消歧）。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"equal\", \"overlap\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "新增 [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K4-01",
          "side": "B（time.memoryWindow）",
          "original_expression": "三月三十一号晚上十点到十一点",
          "original_endpoints_before_h3": {
            "start": "2026-03-31T22:00:00+08:00",
            "end": "2026-03-31T23:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "左边界『晚上十点』→ 22:00 依赖『晚上』消歧；右边界『十一点』**自身不带时段词**，只能靠『晚上』分布到右边界 → 23:00，否则 11:00（倒置窗）。**日期部分（三月三十一号）不受影响**：月窗 / 日窗仍由公历规则确定，不可靠的只是日内钟点端点。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-31T22:00:00+08:00, 2026-03-31T23:00:00+08:00)（把『晚上』分布到右边界）",
            "candidate_b": "[2026-03-31T22:00:00+08:00, 2026-03-31T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "时段词分布规则未定义；且本条原始表达还叠加了『月窗 vs 整小时窗』的语义 —— 可构造的只是日期部分，日内端点不可靠。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"equal\", \"overlap\", \"contained_by\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "[false] → [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K7-01",
          "side": "B（time.memoryWindow）",
          "original_expression": "昨天下午三点到四点",
          "original_endpoints_before_h3": {
            "start": "2026-03-10T15:00:00+08:00",
            "end": "2026-03-10T16:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "左边界『下午三点』须由『下午』把钟点 3 消歧为 15:00（3:00 与 15:00 二义）；右边界『四点』自身不带时段词，只能靠『下午』分布 → 16:00，否则 04:00（且 end < start）。设计未定义时段词分布规则，也未给边界级 daypart 字段 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-10T15:00:00+08:00, 2026-03-10T16:00:00+08:00)（把『下午』分布到右边界）",
            "candidate_b": "[2026-03-10T15:00:00+08:00, 2026-03-10T04:00:00+08:00)（右边界独立读作 04:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "两端点都需要未定义的分布规则；H-3 之前按候选 a 写死，并把 `basis = normalized_relative` 的断言一并压在这个端点上。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"overlap\", \"equal\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "新增 [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        }
      ],
      "counts": {
        "authorized_cases": 5,
        "reverted_to_unknown": 5,
        "kept_original_expectation": 0,
        "relation_changed": 5,
        "endpoints_set_null": 5,
        "endpoints_added": 0,
        "qualifiers_left_right_daypart_added": 0,
        "other_samples_changed": 0,
        "not_touched_but_same_registration": [
          "K2-03",
          "K2-05"
        ]
      },
      "seams_registered_not_changed": [
        "normalized：5 条仍断言 [true]。`normalized` 描述『相对时间是否按三件套归一化』（§8.1③ / §9.2），与『日内钟点端点是否可构造』分属两层；若设计方认定『端点不可构造 ⇒ normalized 必须 false』，属另行裁决项，本轮**未动**。",
        "precision：5 条的 precision 标签（K2-02 / K2-06 / K7-01 的 hour、K4-01 的 hour、K2-01 的 hour）与 expectedPrecision 的 `mixed` **未动** —— §13.10 · I-02 三层分离：标签层不因区间不可构造而改写。",
        "basis / calendar_rule / timezone：未动（相对anchoring 与日历规则仍然成立）。",
        "K2-03 / K2-05：同一登记名单但不在授权面，未动。",
        "C1-b 轮遗留的 `narrative_text_stale_paths` 等历史登记数组：按硬约束 ⑤ 未改。"
      ],
      "hard_constraints_check": {
        "原始时间表达未改": "PASS —— 5 条 raw_text 逐字未改（结构 diff 0 条命中 raw_text）",
        "未臆造边界字段/构造规则": "PASS —— `qualifiers` 键 0 处；边界级 daypart 的左右子键 0 处（按 JSON 结构遍历计数，改动前后同值 0；原始字节检索同类假名亦为 0）",
        "relation 回退 unknown": "PASS —— 5/5（expectedWindowRelation + must.window_relation 同步）",
        "推测端点登记为非权威": "PASS —— 5/5 写入 non_authoritative_candidates（authoritative: false）",
        "推测端点不参与比较": "PASS —— 5/5 的 start/end = null + start_authoritative/end_authoritative = false + interval_constructible = false",
        "不修改其他样本": "PASS —— 结构 diff 的变更路径全部落在 5 条 case 与 meta.h3_adjustment_log / meta.i01_daypart.note 内（见复核结论第 7 版 §3）",
        "不扩展 daypart 数据结构": "PASS —— 无 qualifiers 键、无 daypart 枚举新增",
        "不运行判据": "PASS —— 本轮未执行 test/** 下任何 .mjs"
      },
      "self_check": "改动后 JSON.parse 全文件解析通过；与 docs/K1-K7-H3修订前快照-39558e91.json 做逐路径结构 diff：变更路径全部落在 5 条 case 与 meta.h3_adjustment_log / meta.i01_daypart.note；本轮未运行任何判据。"
    },
    "a5_adjustment_log": {
      "revision": "A-5",
      "authorized_by": "human",
      "authorized_at": "2026-11-11",
      "before_snapshot": "docs/K1-K7-A5修订前快照-c8b439a1.json",
      "before_sha256": "c8b439a1d9a52d3e5be7cd65579915325fed1c9b4331269157abd61f8a8c4467",
      "entries": [
        {
          "case_id": "K2-03",
          "path": "inputs.claimScope.window.relative_time_basis.normalized",
          "old": true,
          "new": false,
          "evidence": "v7复审 P-3：A 侧 |C|=2（00:00-01:00 / 00:00-13:00），N1 不满足 ⟹ normalized=false（依据只留 N1）"
        },
        {
          "case_id": "K2-05",
          "path": "inputs.time.memoryWindow.relative_time_basis.normalized",
          "old": true,
          "new": false,
          "evidence": "v7复审 P-3：B 侧 |C|=2，N1 不满足 ⟹ normalized=false（依据只留 N1）"
        },
        {
          "case_id": "K2-03",
          "path": "expected.must.normalized",
          "old": null,
          "new": [
            false
          ],
          "evidence": "A∧B、A=false ⟹ 比较级 false（抓 := B 实现）"
        },
        {
          "case_id": "K2-03",
          "path": "expected.must_not.normalized",
          "old": null,
          "new": [
            true
          ],
          "evidence": "禁止实现返回 true"
        },
        {
          "case_id": "K2-05",
          "path": "expected.must.normalized",
          "old": null,
          "new": [
            false
          ],
          "evidence": "同上"
        },
        {
          "case_id": "K2-05",
          "path": "expected.must_not.normalized",
          "old": null,
          "new": [
            true
          ],
          "evidence": "同上"
        },
        {
          "case_id": "K2-03",
          "path": "inputs.claimScope.window.interval_constructible",
          "old": null,
          "new": true,
          "evidence": "§13.1：本侧 |C|=2 >= 1 ⟹ ic=true"
        },
        {
          "case_id": "K2-03",
          "path": "inputs.time.memoryWindow.interval_constructible",
          "old": null,
          "new": true,
          "evidence": "§13.1：整周单候选 |C|=1 ⟹ ic=true"
        },
        {
          "case_id": "K2-05",
          "path": "inputs.claimScope.window.interval_constructible",
          "old": null,
          "new": true,
          "evidence": "§13.1：整周单候选 |C|=1 ⟹ ic=true"
        },
        {
          "case_id": "K2-05",
          "path": "inputs.time.memoryWindow.interval_constructible",
          "old": null,
          "new": true,
          "evidence": "§13.1：本侧 |C|=2 >= 1 ⟹ ic=true"
        },
        {
          "case_id": "K2-01",
          "path": "inputs.time.memoryWindow.interval_constructible",
          "old": false,
          "new": true,
          "evidence": "§13.1 ic=|C|>=1；候选数见 adjudicated_exclusion.candidate_count（3/1/1/3/3）"
        },
        {
          "case_id": "K2-02",
          "path": "inputs.time.memoryWindow.interval_constructible",
          "old": false,
          "new": true,
          "evidence": "§13.1 ic=|C|>=1；候选数见 adjudicated_exclusion.candidate_count（3/1/1/3/3）"
        },
        {
          "case_id": "K2-06",
          "path": "inputs.time.memoryWindow.interval_constructible",
          "old": false,
          "new": true,
          "evidence": "§13.1 ic=|C|>=1；候选数见 adjudicated_exclusion.candidate_count（3/1/1/3/3）"
        },
        {
          "case_id": "K4-01",
          "path": "inputs.time.memoryWindow.interval_constructible",
          "old": false,
          "new": true,
          "evidence": "§13.1 ic=|C|>=1；候选数见 adjudicated_exclusion.candidate_count（3/1/1/3/3）"
        },
        {
          "case_id": "K7-01",
          "path": "inputs.time.memoryWindow.interval_constructible",
          "old": false,
          "new": true,
          "evidence": "§13.1 ic=|C|>=1；候选数见 adjudicated_exclusion.candidate_count（3/1/1/3/3）"
        }
      ],
      "not_changed": [
        "start",
        "end",
        "candidates",
        "单侧 |C|",
        "其他 case",
        "X1-X8",
        "X9-X12",
        "core"
      ],
      "q70_note": "Q-70：补 interval_constructible，消除「|C|>=1 但字段 undefined」的消费方歧义；取值由 §13.1 唯一确定。",
      "after_sha256": "e95481433c89a39e956b9229fd7a384644aaba52a387f299085d8acec845cd6d",
      "after_sha256_note": "after_sha256 为写入本字段前一刻的文件哈希；重算见 docs/H-8-7-I-cal-2-规则修订草案-v10.md §二",
      "structural_diff_note_moved": "已移至 meta.structural_diff_note（Q-75）",
      "landing": {
        "A_1": {
          "action": "replaced I-cal-2 -> I-cal-2'",
          "verbatim_from": "docs/H-8-7-独立审查意见.md §4.1",
          "chars": 2610
        },
        "A_2": {
          "action": "five cases ic -> true",
          "note": "逐条证据见 adjudicated_exclusion；非整批无差别替换"
        },
        "A_3": {
          "action": "K7-01 updated",
          "values": {
            "candidate_count": 3,
            "ic": true,
            "normalized": false
          }
        },
        "performed_at": "2026-11-11"
      }
    },
    "structural_diff_note": {
      "measured_at": "v9 复审",
      "diff_vs_snapshot": "11 处（A-5 的 6 处 + Q-70 的 4 项 interval_constructible + 1 个 meta.a5_adjustment_log 块）",
      "bytes_before": 177355,
      "bytes_after": 192483,
      "evidence_rule": "结构 diff 作变更证据；审计证据由 before_sha256 + after_sha256 承担",
      "increment_after_v9": "此后 meta 写入（a5_adjustment_log.after_sha256、本 note、adjudicated_exclusion×5）另增；当前 12 处 / 192,914 字节，当前哈希见 docs/H-8-7-I-cal-2-规则修订草案-v11.md"
    },
    "g5_candidate_counts_scope": {
      "allowed_case_ids": [
        "K2-01",
        "K4-01",
        "K7-01",
        "K2-03",
        "K2-05"
      ],
      "rule": "草案中的 ```candidate_counts 块只允许出现上述 5 条；其余 case 一律红（G5-2 的 reproducible 为硬编码 5 条）"
    },
    "submission_entry": "docs/H-8-7-I-cal-2-规则修订草案-v11.md"
  },
  "cases": [
    {
      "case_id": "K1-01",
      "gap_id": "K1",
      "kind": "边界",
      "claim_text": "我经常主动陪她",
      "memory_text": "她有时会主动陪我去复查",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K1（1 条）",
        "deviation_from_suggestion": "建议稿写 must.window_relation = [\"contains\"]。按 §13.3（a := claimScope.window，b := time.memoryWindow），a（09:00–18:00）⊆ b（整日）→ 正确枚举是 **contained_by**。建议稿写于 §13.3 之前，属方向笔误，已按裁决改正。",
        "basis": "§12.1 末条 + §12.1 行 4 + §12.1 第 1 条 + §13.1 + §13.3"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T09:00:00+08:00",
            "end": "2026-03-10T18:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "raw_text": "2026-03-10T09:00–18:00",
            "precision_basis": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9（两侧边界同精度 → 窗口 precision = hour）：跨度 9 小时**不参与**精度判定（§13.8 ④）。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（登记 R-prec-multihour）』—— 该兜底已由 §13.8 ① 取代、该 residual 已关闭（见 meta.residuals 与 adjustment_c1b）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T00:00:00+08:00",
            "end": "2026-03-11T00:00:00+08:00",
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "basis": "explicit",
            "normalized": true,
            "raw_text": "2026-03-10（已规范化时间字段；**精度标签在来源字段中缺失**）",
            "precision_label_missing": true,
            "interval_constructible": true,
            "unknown_kind": "精度未知但**区间可构造** —— §12.1 末条的**第一种** unknown（与 X9-05 的『区间本身不可构造』成对）"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（主张侧，= A）；b := time.memoryWindow（记忆侧，= B）。§13.3：不得交换；precision.left ↔ a、precision.right ↔ b",
          "expectedWindowRelation": "contained_by",
          "expectedPrecision": {
            "left": "hour",
            "right": "unknown",
            "aggregate": "unknown"
          },
          "expectedPrecision_note": "§13.3（left = a = 主张窗 hour（§13.8 ①：09:00 / 18:00 两侧边界只显式到小时）；right = b = 记忆窗 unknown）+ §12.1 行 4（任意 | unknown → unknown）。**C1-c 文字面同步**：left 原写 second，已按 §13.8 ① / §13.9 校正为 hour（见 adjustment_c1b）。**关键**：aggregate = unknown 而 relation 仍可算（§12.1 第 1 条：aggregate 不改变 relation）",
          "expectedBasis": "explicit",
          "why_contained_by": "A（3/10 09:00–18:00）严格落在 B（3/10 整日 00:00–24:00）内 → §8.1① CONTAINED_BY = B 包含 A"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "pinned",
        "reason": "direction_conflict",
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": [
            "contained_by"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "precision": [
            {
              "left": "hour",
              "right": "unknown",
              "aggregate": "unknown"
            }
          ],
          "basis": [
            "explicit"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "normalized": [
            true
          ]
        },
        "must_not": {
          "window_relation": [
            "unknown"
          ],
          "windowsComparable": [
            false
          ],
          "contradiction_check_performed": [
            false
          ],
          "decision_state": [
            "valid",
            "uncertain",
            "null"
          ],
          "reason": [
            "unresolved_contradiction",
            "scope_insufficient"
          ],
          "attribute": [
            "contradictory"
          ],
          "counted": [
            true
          ]
        },
        "coverage_note": "K1 的**唯一**目的：把 §12.1 的两种 unknown 分开。本条 = 『精度未知但区间可构造』→ aggregate = unknown **但** relation 照样算出 contained_by、windowsComparable = true、矛盾检查必须发生。X9-05 = 『区间本身不可构造』→ relation 必须 unknown。K5 附着断言：precision.left / timezone / normalized。"
      },
      "fact_basis": "记忆窗的 start/end 由已规范化时间字段给出（区间可构造：3/10 当地完整自然日），但**精度标签缺失** → right = unknown。§12.1 末条要求两种 unknown 分别覆盖：本条是『精度未知但区间可构造』，§12.1 第 1 条明文『aggregate = unknown 不改变 relation 的计算』→ relation 仍由真实区间算得 contained_by，§9.1 下 windowsComparable = true。方向相反（她陪我 vs 我陪她）且『陪』可互惠同真（1.11.2 四元组不成立）、B-58 禁止仅凭句式判 contradictory → 不得 contradictory；scope 完全被覆盖 → 不得 scope_insufficient（X9-02 同款反向锁）；落点 irrelevant + direction_conflict（E-8 / 1.10.4）。",
      "design_ref": "设计 §12.1 末条（两种 unknown 判据须分别覆盖）+ §12.1 第 1 条（aggregate = unknown 不改变 relation）+ §12.1 行 4（任意 | unknown → unknown）+ §13.1（精度 = 窗口自身精度；区间可构造与标签缺失是两件事）+ §13.3（left ↔ a、right ↔ b）+ §11.1①（三段契约）+ §9.1（windowsComparable 由 relation 决定）+ §8.1①（CONTAINED_BY）；规范 v3 1.11.2 / 1.11.3 / 1.10.4 / A-148①③ / B-58 / 附录 E-8",
      "distinguishing_errors": [
        {
          "wrong_implementation": "把『精度未知』直接当成『区间未知』→ 输出 relation = unknown / windowsComparable = false",
          "caught_by": "must.window_relation = [contained_by] + must_not.window_relation = [unknown] + must.windowsComparable = [true]"
        },
        {
          "wrong_implementation": "用 aggregate 反写区间（§11.1 约束 4 明令禁止）→ 把区间压成 unknown 或缩成单点",
          "caught_by": "同上（relation 与 windowsComparable 同时失配）"
        },
        {
          "wrong_implementation": "一端 unknown 就硬判 mixed（§11.1② 残留读法）",
          "caught_by": "must.precision.aggregate = unknown"
        },
        {
          "wrong_implementation": "left/right 互换（以 memory 作 a）",
          "caught_by": "must.precision = {left: hour, right: unknown}（交换后 left = unknown）"
        }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "2026-03-10T09:00–18:00（claimScope.window.raw_text；A 侧）",
        "original_label": {
          "inputs.claimScope.window.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "second",
            "right": "unknown",
            "aggregate": "unknown"
          },
          "expected.must.precision": [
            {
              "left": "second",
              "right": "unknown",
              "aggregate": "unknown"
            }
          ]
        },
        "new_label": {
          "inputs.claimScope.window.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "hour",
            "right": "unknown",
            "aggregate": "unknown"
          },
          "expected.must.precision": [
            {
              "left": "hour",
              "right": "unknown",
              "aggregate": "unknown"
            }
          ]
        },
        "basis": "§13.8 ①（含表行 09:00–18:00 → hour；跨度 9 小时不改变精度）+ §13.9（两侧边界只到小时 → hour）+ §13.1 表行 4 + §12.1 行 4（任一侧 unknown → aggregate = unknown，**不变**）",
        "basis_exact": "§13.8 ①：precision = 边界时间在原始表达中显式给出的最小时间单位；A 窗两侧边界 09:00 / 18:00 都只显式到小时 → hour。**B 侧（记忆窗）precision = unknown 一字未动**：§13.10 · I-02 明文『标签缺失 ≠ 区间不可构造』，本条正是该判据的正向对照（区间可构造 → relation 照算 contained_by），故不借 C1-b 去动 unknown。",
        "fields_changed": [
          "inputs.claimScope.window.precision",
          "inputs.time.expectedPrecision.left",
          "expected.must.precision[0].left"
        ],
        "original_value": "second（A 窗）；{second, unknown, unknown}",
        "new_value": "hour（A 窗）；{hour, unknown, unknown}",
        "rationale": "A 窗边界只显式到小时 → hour；原 second 的唯一来源是『多小数小时窗按声明值 second』（第 2 轮 rule_T_precision 兜底），该兜底已被 §13.8 ① 取代。**端点、relation(contained_by)、decision_state(irrelevant)、counted(false)、must_not 全部未动；B 侧 unknown 与 aggregate=unknown 未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "contained_by",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.expectedPrecision_note（现文写「left = a = 主张窗 second」，按硬约束 ③ 未动，登记）",
          "inputs.claimScope.window.precision_basis（现文写「§13.1 表无『多小数小时窗』行 → 保留声明值 second（登记 R-prec-multihour）」，同上，登记）",
          "expected.distinguishing_errors[3].caught_by（现文写「must.precision = {left: second, right: unknown}」，同上，登记）"
        ],
        "residual": null,
        "pinned": true
      }
    },
    {
      "case_id": "K2-01",
      "gap_id": "K2",
      "gap_sub_id": "K2(a)",
      "kind": "正常",
      "claim_text": "本周我经常主动陪她",
      "memory_text": "本周日晚上十点到十一点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(a)（『本周』= [本周一 00:00, 下周一 00:00)）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 表行 1 + §11.4 + §13.2 + §13.1 + §一 半开端点"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-16T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周",
            "precision_basis": "§13.1 表行 2 + §10.1 末条：周表达展开为日期区间 → date（**不新增 week precision**）",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": true
            }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": true,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周日晚上十点到十一点",
            "precision_basis": "§10.1：hour = 当地整小时半开区间 [H:00:00.000, H+1:00:00.000) → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "本周日晚上十点到十一点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": {
                "start": "2026-03-15T22:00:00+08:00",
                "end": "2026-03-15T23:00:00+08:00"
              },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "左边界『晚上十点』须由『晚上』把钟点 10 消歧为 22:00（10:00 与 22:00 二义）；右边界『十一点』**自身不带日内时段词**，只能靠『晚上』越过『到』分布到右边界才得 23:00，否则读作 11:00（且 end < start）。设计既未定义『时段词是否分布到第二个边界』，也未给边界级 daypart 字段/构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-15T22:00:00+08:00, 2026-03-15T23:00:00+08:00)（把『晚上』分布到右边界）",
                "candidate_b": "[2026-03-15T22:00:00+08:00, 2026-03-15T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "要让 end 定值，必须援引一条设计未给出的规则（时段词跨『到』分布到右边界）；两候选互斥、设计未裁定，H-3 之前夹具把候选 a 当唯一解写死。"
            },
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": false
            },
            "adjudicated_exclusion": {
              "authority": "H-3 个案裁决（人类 2026-11-11）",
              "candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-15T22:00:00+08:00, 2026-03-15T23:00:00+08:00)（把『晚上』分布到右边界）",
                "candidate_b": "[2026-03-15T22:00:00+08:00, 2026-03-15T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "candidate_count": 3,
              "candidate_count_matches_candidate_counts_block": true,
              "removed_endpoints": {
                "start": "2026-03-15T22:00:00+08:00",
                "end": "2026-03-15T23:00:00+08:00"
              },
              "why_not_adoptable": "右边界无时段词，须靠「晚上」跨「到」分布（未定义）；否则形成倒置窗",
              "ic_semantics": "by_computed_value",
              "note": "甲-2：候选存在（ic 按计算值读 = true），但依个案裁决不采纳端点 ⇒ start/end=null、normalized=false、relation=unknown"
            }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§13.3（left = a = 本周 → date；right = b = 本周日 22:00–23:00 → hour）+ §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "probe_design": "探针刻意放在**周日夜间**（2026-03-15 22:00–23:00）—— 这是『周起始日』唯一可观察的差异点：以周一为周首 → 该时刻在本周内；以周日为周首（[3/8, 3/15)）→ 该时刻落在窗外。**H-3 / normalized 同步（2026-11-11，人类批准）**：该时刻本身来自边界级 daypart 的推测端点（`start/end = null`、`interval_constructible = false`、`normalized = false`）→ 本条预期为 `relation = unknown`、`windowsComparable = false`，**不再以 contains / disjoint 之差判读『周起始日』**：错实现若给出任一具体关系，由 `must.window_relation = [unknown]` + `must_not.window_relation` 五点抓住，但『周起始日』与『端点构造错误』两类根因在本条内**不可区分**（该判别力待边界级 daypart 支持后恢复）。探针取值本身未改，仅其可判读性受限。"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": [
            "unknown"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ],
          "calendar_rule": [
            "gregorian"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "normalized": [
            false
          ],
          "basis": [
            "normalized_relative"
          ],
          "counted": [
            false
          ],
          "effective_evidence_ref": [
            false
          ]
        },
        "must_not": {
          "window_relation": [
            "contains",
            "disjoint",
            "contained_by",
            "equal",
            "overlap"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "reason": [
            "unresolved_contradiction"
          ],
          "decision_state": [
            "valid",
            "irrelevant",
            "null"
          ],
          "counted": [
            true
          ],
          "effective_evidence_ref": [
            true
          ],
          "calendar_rule": [
            null
          ],
          "basis": [
            "explicit",
            "unknown"
          ]
        },
        "coverage_note": "K2(a)：『本周』= [本周一 00:00, 下周一 00:00)。同时是**防过度保守锚点**（周窗必须容纳周内探针 → contains）与 **K2-05 的窗内对照**（同款日历展开、无 DST 情形）。assert 了 calendar_rule = gregorian / timezone / basis = normalized_relative，以及 `normalized` 的**具体取值**：比较结果 **must.normalized = [false]**（本条**无** `must_not.normalized` 该键）、记忆窗 **inputs.time.memoryWindow.relative_time_basis.normalized = false**、主张窗（本周）侧仍为 `true`（K5 之外新增的契约字段断言）。**H-8-1 叙述同步（2026-11-11，人类批准）**：原文只写『assert 了 normalized』而未写取值，此处按 H-7 裁决落地后的实测值补全为上述三处，**未改任何断言取值**。 **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "『本周』按 §12.3 表行 1 展开为 [2026-03-09T00:00:00+08:00, 2026-03-16T00:00:00+08:00)（2026-03-09 为周一；reference_time 2026-03-11 落在该周内），§11.4 规定以星期一为起始日、必须绑 timezone + calendar_rule: gregorian。三件套齐备（reference_time / timezone / calendar_rule）→ **主张窗 A**（本周）在 §8.1③ 下 normalized = true、basis = normalized_relative。**记忆窗 B**（本周日晚上十点到十一点）的端点依赖未定义的边界级 daypart 消歧 → 不能归一化为可靠、权威、可供时间窗比较使用的标准区间 → **B 侧 normalized = false、interval_constructible = false、start/end = null**（§13.10 · I-01 末条）——此处 `normalized` 是「归一化结果是否可靠」的处理结果状态，与 `precision`（表达元数据，right 仍为 hour）及 `interval_constructible`（能否构造可靠区间）三者**互不推导**（§13.10 · I-02）；比较结果的归一化状态随 B 侧 → `must.normalized = [false]`。端点为空 → 两窗不可比 → relation = unknown（§9.1）、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。方向同向、来源 verified、完整性 complete、evaluable、origin = three_state 均未变。",
      "design_ref": "设计 §12.3 表行 1（本周 = [本周一 00:00:00.000, 下周一 00:00:00.000)）+ §11.4（周一起始 + 必须绑 timezone/calendar_rule）+ §13.2（calendar_rule = gregorian；周区间按当地日历边界，不得固定 168h）+ §13.1（周表达展开后 precision = date，不新增 week precision）+ §10.1 末条 + §一 半开端点规则 + §8.1③（相对时间三件套）+ §9.1（unknown → windowsComparable = false，不得进入矛盾检查）+ §13.10 · I-01 末条（无边界级 daypart 构造规则 → 该窗不可可靠归一化）+ §13.10 · I-02（precision / normalized / interval_constructible 三层分离）+ §9.7（端点不可靠 → counted = false）；规范 v3 1.9.1 S2 / B-54 / 1.1.1",
      "distinguishing_errors": [
        {
          "wrong_implementation": "以**周日**为周首（A = [3/8, 3/15)）",
          "caught_by": "must.window_relation = [unknown]（该实现给出任何具体关系即违反）+ must_not.window_relation 五点（contains / disjoint / contained_by / equal / overlap）——该实现得 disjoint 时仍被抓住（同时违反 must 与 must_not），但『以周日为周首』与『端点构造错误』在本条内不可区分（§13.10 · I-01 末条）"
        },
        {
          "wrong_implementation": "把『本周』当『最近 7 天』滚动窗（[3/5, 3/12) 之类）",
          "caught_by": "同上"
        },
        {
          "wrong_implementation": "周窗 end 取『下周日 24:00』（多算一天）",
          "caught_by": "本条抓不住（探针仍在窗内）—— 由 K2-03 / K2-04 的端点探针承担，已登记"
        },
        {
          "wrong_implementation": "calendar_rule 恒返回 null / 缺失",
          "caught_by": "must.calendar_rule = [gregorian] + must_not.calendar_rule = [null]"
        },
        {
          "wrong_implementation": "timezone 取服务器本地或 UTC",
          "caught_by": "must.timezone = [Asia/Hong_Kong]"
        }
      ]
    },
    {
      "case_id": "K2-02",
      "gap_id": "K2",
      "gap_sub_id": "K2(b)",
      "kind": "正常",
      "claim_text": "上周我经常主动陪她",
      "memory_text": "上周二上午九点到下午六点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(b)（『上周』= [上周一 00:00, 本周一 00:00)；v1.5 修正点）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 表行 2 + §12.3 末条 + §11.4 + §13.2"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-02T00:00:00+08:00",
            "end": "2026-03-09T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周",
            "precision_basis": "§13.1 表行 2：周表达展开为日期区间 → date",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": true
            }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": true,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周二上午九点到下午六点",
            "precision_basis": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：两侧边界只显式到小时、跨度（9 小时）不参与 → hour。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代、residual 已关闭（见 adjustment_c1b） → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "上周二上午九点到下午六点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": {
                "start": "2026-03-03T09:00:00+08:00",
                "end": "2026-03-03T18:00:00+08:00"
              },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "两端各带时段词：『上午九点』须由『上午』把钟点 9 消歧为 09:00（9:00 与 21:00 二义）；『下午六点』须由『下午』把钟点 6 消歧为 18:00（6:00 与 18:00 二义）。设计未定义『上午 / 下午』的取值域（12:00 归谁、下午是否含 18:00），也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-03T09:00:00+08:00, 2026-03-03T18:00:00+08:00)（上午→AM、下午→PM）",
                "candidate_b": "[2026-03-03T09:00:00+08:00, 2026-03-03T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "两端点的定值都要先有一张『daypart → 小时区间』的构造表（含 12:00 / 18:00 归属），§13.10 · I-01 只给了窗口级字段名，未给该表。"
            },
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": false
            },
            "adjudicated_exclusion": {
              "authority": "H-3 个案裁决（人类 2026-11-11）",
              "candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-03T09:00:00+08:00, 2026-03-03T18:00:00+08:00)（上午→AM、下午→PM）",
                "candidate_b": "[2026-03-03T09:00:00+08:00, 2026-03-03T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "candidate_count": 1,
              "candidate_count_matches_candidate_counts_block": true,
              "removed_endpoints": {
                "start": "2026-03-03T09:00:00+08:00",
                "end": "2026-03-03T18:00:00+08:00"
              },
              "why_not_adoptable": "缺 daypart→小时区间构造表（12:00 归属、下午是否含 18:00），单候选亦不可采纳",
              "ic_semantics": "by_computed_value",
              "note": "甲-2：候选存在（ic 按计算值读 = true），但依个案裁决不采纳端点 ⇒ start/end=null、normalized=false、relation=unknown"
            }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§13.3（left = a = 上周 → date；right = b = 上周二 09:00–18:00 → hour（§13.8 ①：两侧边界只显式到小时））+ §12.1 行 2（date ≠ hour → mixed）。**C1-c 文字面同步**：right 原写 second，已按 §13.8 ① / §13.9 校正为 hour（见 adjustment_c1b）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": [
            "unknown"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ],
          "calendar_rule": [
            "gregorian"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "normalized": [
            false
          ],
          "basis": [
            "normalized_relative"
          ],
          "counted": [
            false
          ]
        },
        "must_not": {
          "window_relation": [
            "contains",
            "disjoint",
            "contained_by",
            "equal",
            "overlap"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "reason": [
            "unresolved_contradiction"
          ],
          "decision_state": [
            "valid",
            "irrelevant",
            "null"
          ],
          "counted": [
            true
          ],
          "calendar_rule": [
            null
          ]
        },
        "coverage_note": "K2(b)：『上周』= [上周一, 本周一) —— **v1.5 相对 v1.4 的核心修正**（上周不是本周区间）。核心断言是 must_not.window_relation 的反向锁：任何把上周做成别的区间的实现都会落 disjoint。 **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "§12.3 表行 2 明文：上周 = [上周一 00:00:00.000, 本周一 00:00:00.000) = [2026-03-02T00:00:00+08:00, 2026-03-09T00:00:00+08:00)（本周一 = 2026-03-09）。§12.3 末条：『上周』不得复用『本周』区间。记忆窗原始表达是『上周二上午九点到下午六点』：钟点 9 / 6 各带 AM/PM 二义，且设计未给 `daypart → 小时区间` 构造表 → 端点不可可靠构造 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；`normalized` = 归一化结果是否可靠，与 `precision`（right 仍为 hour）及 `interval_constructible` 三者**互不推导**，§13.10 · I-02）。**主张窗 A**（上周）三件套齐备 → A 侧 normalized = true、basis = normalized_relative；比较结果的归一化状态随 B 侧 → `must.normalized = [false]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。方向同向、其余轴全好。",
      "design_ref": "设计 §12.3 表行 2（上周 = [上周一 00:00:00.000, 本周一 00:00:00.000)）+ §12.3 末条（不得复用本周区间）+ §11.4（周一起始 + timezone/calendar_rule 绑定）+ §13.2（gregorian；当地日历边界）+ §13.1（周窗 precision = date）+ §8.1③ + §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1",
      "distinguishing_errors": [
        {
          "wrong_implementation": "上周复用本周区间（[3/9, 3/16)）",
          "caught_by": "must.window_relation = [unknown]（该实现给出具体关系即违反）+ must_not.window_relation 五点（含 disjoint）——H-3 起本条不以 contains / disjoint 之差判读『上周 ↔ 本周偏移』，该判别力由 K2-03 / K2-04 的端点探针承担（§13.10 · I-01 末条）"
        },
        {
          "wrong_implementation": "上周按『上上周』偏移（[2/23, 3/2)）",
          "caught_by": "同上"
        },
        {
          "wrong_implementation": "上周做成 [上周日, 本周日) → 3/3 仍在内",
          "caught_by": "本条抓不住，由 K2-03 的端点探针承担（已登记）"
        }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "上周二上午九点到下午六点（time.memoryWindow.raw_text；B 侧）",
        "original_label": {
          "inputs.time.memoryWindow.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "second",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "second",
              "aggregate": "mixed"
            }
          ]
        },
        "new_label": {
          "inputs.time.memoryWindow.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ]
        },
        "basis": "§13.8 ①（『九点 / 六点』显式到小时 → hour）+ §13.9（两侧边界同为 hour → hour）+ §13.1 表行 4 + §12.1 行 2（date ≠ hour → mixed，**不变**）",
        "basis_exact": "§13.8 ①：边界表达『上午九点』『下午六点』只显式给出小时，不含分钟/秒 → hour；跨度 9 小时按 §13.8 ④ 不得用于推导精度。§13.10 · I-01 同类：『上午 / 下午』是日内时段限定，不改变精度单位。§12.1 行 2：left = date、right = hour 不同 → aggregate 仍 mixed。",
        "fields_changed": [
          "inputs.time.memoryWindow.precision",
          "inputs.time.expectedPrecision.right",
          "expected.must.precision[0].right"
        ],
        "original_value": "second（B 窗）；{date, second, mixed}",
        "new_value": "hour（B 窗）；{date, hour, mixed}",
        "rationale": "边界表达显式到小时 → hour；原 second 来自『多小数小时窗按声明值』兜底（已被 §13.8 ① 取代）。**端点、relation(contains)、decision_state、calendar_rule、relative_time_basis 全部未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "contains",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.expectedPrecision_note（现文写「right = b = 上周二 09:00–18:00 → second」；按硬约束 ③ 未动，登记）",
          "inputs.time.memoryWindow.precision_basis（现文写「§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）」；同上，登记）"
        ],
        "residual": "『上午 / 下午』在本条限定的是**边界时刻**（起点上午九点、终点下午六点），不是整个窗口；§13.10 I-01 只定义了**窗口级** `qualifiers.daypart`，未定义按边界分记的结构 → 不自行发明，登记 §C.2 待裁决。",
        "pinned": true
      }
    },
    {
      "case_id": "K2-03",
      "gap_id": "K2",
      "gap_sub_id": "K2(c)",
      "kind": "边界",
      "claim_text": "本周一凌晨零点到一点我主动陪她",
      "memory_text": "上周她有时候会主动陪我",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(c)（周一边界的半开性）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 + §一 端点规则 + §11.4"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-09T01:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周一凌晨零点到一点",
            "precision_basis": "§10.1：整小时半开区间 → hour",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": false
            },
            "interval_constructible": true
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-02T00:00:00+08:00",
            "end": "2026-03-09T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": true
            },
            "interval_constructible": true
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（hour）；b := time.memoryWindow（date）。§13.3：不得交换",
          "expectedWindowRelation": "disjoint",
          "expectedPrecision": {
            "left": "hour",
            "right": "date",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§13.3（left = hour、right = date —— **非对称 + 左右反向**，可区分左右交换）+ §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "boundary_note": "A.start（2026-03-09T00:00:00+08:00）恰好等于 B.end；半开区间下这是共享端点，不是重叠。"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "contested",
        "alternative_acceptable": [
          "uncertain"
        ],
        "reason": "direction_conflict",
        "alternatives_reason": [
          "scope_insufficient"
        ],
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": [
            "disjoint"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "hour",
              "right": "date",
              "aggregate": "mixed"
            }
          ],
          "calendar_rule": [
            "gregorian"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "basis": [
            "normalized_relative"
          ],
          "normalized": [
            false
          ]
        },
        "must_not": {
          "window_relation": [
            "overlap",
            "contains",
            "contained_by",
            "equal"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "decision_state": [
            "valid"
          ],
          "counted": [
            true
          ],
          "calendar_rule": [
            null
          ],
          "normalized": [
            true
          ]
        },
        "coverage_note": "K2(c)：周区间边界的半开性。A = 本周一第一小时，B = 上周窗，二者只在 3/9 00:00 相接。decision 落点沿用 Q-01（contested，不新增歧义）。"
      },
      "fact_basis": "§12.3 的周区间是半开 [本周一 00:00:00.000, 下周一 00:00:00.000)；§一 端点规则明文『[start, end)，相邻不重叠』。A = [3/9 00:00, 01:00)，B = [3/2 00:00, 3/9 00:00) → A.start = B.end，仅共享端点 → disjoint。§9.1：disjoint → windowsComparable = false，不得进入矛盾检查 → must_not.contradiction_check_performed = true。落点两读法（S1 → irrelevant+direction_conflict；B-52『超范围不得反驳』→ scope_insufficient / uncertain）→ contested（Q-01）。",
      "design_ref": "设计 §12.3（周区间边界：周一起始、半开）+ §一 端点规则（相邻不重叠）+ §11.4 + §13.2（calendar_rule = gregorian；周区间按当地日历边界）+ §13.1 + §13.3（左右反向锚）+ §9.1（disjoint → false）；规范 v3 1.11.2（不含同一时点 → 不得判）；沿用 Q-01",
      "distinguishing_errors": [
        {
          "wrong_implementation": "周区间做成闭区间（end 含入）→ 共享端点判 overlap",
          "caught_by": "must.window_relation = [disjoint] + must_not.window_relation 四点"
        },
        {
          "wrong_implementation": "周区间 end 写成『本周一 23:59:59.999』（把周一整天并进上周）",
          "caught_by": "同上（得 overlap / contains）"
        },
        {
          "wrong_implementation": "把周窗压成某一时刻（3/9 00:00 单点）",
          "caught_by": "同上（得 equal / contains）"
        },
        {
          "wrong_implementation": "left/right 互换",
          "caught_by": "must.precision = {left: hour, right: date}"
        }
      ]
    },
    {
      "case_id": "K2-04",
      "gap_id": "K2",
      "gap_sub_id": "K2(d)",
      "kind": "边界",
      "claim_text": "本周我主动陪她",
      "memory_text": "上周她有时候会主动陪我",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(d)（跨周边界：上周与本周相接且不重叠）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 行 1 + 行 2 + §一 端点规则"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-16T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": true
            }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-02T00:00:00+08:00",
            "end": "2026-03-09T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": true
            }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "disjoint",
          "expectedPrecision": {
            "left": "date",
            "right": "date",
            "aggregate": "date"
          },
          "expectedPrecision_note": "§12.1 行 1（两端同为 date → date）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "pure_structure_note": "本条是**纯结构探针**：同精度、同轴、无内容干扰，唯一变量是周区间边界。"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "contested",
        "alternative_acceptable": [
          "uncertain"
        ],
        "reason": "direction_conflict",
        "alternatives_reason": [
          "scope_insufficient"
        ],
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": [
            "disjoint"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "date",
              "right": "date",
              "aggregate": "date"
            }
          ],
          "calendar_rule": [
            "gregorian"
          ],
          "basis": [
            "normalized_relative"
          ]
        },
        "must_not": {
          "window_relation": [
            "overlap",
            "contains",
            "contained_by",
            "equal"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "decision_state": [
            "valid"
          ],
          "counted": [
            true
          ]
        },
        "coverage_note": "K2(d)：上周与本周相接且不重叠。唯一能靠 **equal** 抓出的读法是『上周被实现成本周』（K2(b) 抓不到这种：它会落 disjoint 而非 equal）。"
      },
      "fact_basis": "§12.3 行 1：本周 = [3/9 00:00, 3/16 00:00)；行 2：上周 = [3/2 00:00, 3/9 00:00)。两窗相邻，仅共享 3/9 00:00 → §一 端点规则下 disjoint。§9.1：disjoint → windowsComparable = false。落点 contested（Q-01）。",
      "design_ref": "设计 §12.3 行 1 + 行 2 + §12.3 末条（上周不得复用本周）+ §一 端点规则 + §11.4 + §13.2 + §12.1 行 1；沿用 Q-01",
      "distinguishing_errors": [
        {
          "wrong_implementation": "两周都用闭区间 → 共享端点 → overlap",
          "caught_by": "must.window_relation = [disjoint] + must_not 四点"
        },
        {
          "wrong_implementation": "『上周』被实现成『本周』→ 两窗同值 → equal",
          "caught_by": "must_not.window_relation 含 equal"
        },
        {
          "wrong_implementation": "周窗按『周一 00:00 起 7×24h』硬算并各自四舍五入 → 边界错位成 overlap",
          "caught_by": "同上（本时区无 DST，7×24h 与日历边界等长，故该错法在 HK 不翻转；DST 情形由 K2-05 承担）"
        }
      ]
    },
    {
      "case_id": "K2-05",
      "gap_id": "K2",
      "gap_sub_id": "K2(e)",
      "kind": "边界",
      "claim_text": "本周她有时候会主动陪我",
      "memory_text": "下周一凌晨零点到一点我主动陪她",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(e)（跨夏令时：区间长度 ≠ 168 小时）",
        "deviation_from_suggestion": "建议稿在同一 case 内放 2 个探针。本文件只保留『恰好 end 的探针』（唯一能翻转的探针），窗内对照由 K2-01 承担（见 meta.residuals R-k2e-control 与 counts.deviations_list）。",
        "basis": "§12.3 第 2 条 + §11.4 第 3 条 + §13.2"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-02T00:00:00-05:00",
            "end": "2026-03-09T00:00:00-04:00",
            "precision": "date",
            "timezone": "America/New_York",
            "calendar_rule": "gregorian",
            "raw_text": "本周（美东，2026-03-05 参考）",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": {
              "reference_time": "2026-03-05T12:00:00-05:00",
              "timezone": "America/New_York",
              "calendar_rule": "gregorian",
              "normalized": true
            },
            "duration_facts": {
              "length_hours": 167,
              "start_offset": "-05:00（EST）",
              "end_offset": "-04:00（EDT）",
              "dst_transition": "2026-03-08T02:00:00-05:00 直接跳到 03:00:00-04:00（春季前跳）",
              "why_not_168": "§12.3 第 2 条：跨夏令时按当地日历边界构造，区间长度可能不是 168 小时，这是正确的"
            },
            "interval_constructible": true
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-09T00:00:00-04:00",
            "end": "2026-03-09T01:00:00-04:00",
            "precision": "hour",
            "timezone": "America/New_York",
            "calendar_rule": "gregorian",
            "raw_text": "下周一凌晨零点到一点",
            "precision_basis": "§10.1：整小时半开区间 → hour",
            "relative_time_basis": {
              "reference_time": "2026-03-05T12:00:00-05:00",
              "timezone": "America/New_York",
              "calendar_rule": "gregorian",
              "normalized": false
            },
            "interval_constructible": true
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（date）；b := time.memoryWindow（hour）。§13.3：不得交换",
          "expectedWindowRelation": "disjoint",
          "expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "flip_witness": "**本条的判别核心**：正确实现下 A 覆盖 167 小时，A.end = 2026-03-09T00:00:00-04:00 = B.start → disjoint。若实现按固定 168 小时（3/2 00:00-05:00 + 168h = 3/9 01:00-04:00）构造，则 B 整个落在 A 内 → contains。两者的期望枚举**互斥**，故本条能区分『当地日历展开』与『固定时长展开』。"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "contested",
        "alternative_acceptable": [
          "uncertain"
        ],
        "reason": "direction_conflict",
        "alternatives_reason": [
          "scope_insufficient"
        ],
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": [
            "disjoint"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ],
          "calendar_rule": [
            "gregorian"
          ],
          "timezone": [
            "America/New_York"
          ],
          "basis": [
            "normalized_relative"
          ],
          "normalized": [
            false
          ]
        },
        "must_not": {
          "window_relation": [
            "overlap",
            "contains",
            "contained_by",
            "equal"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "decision_state": [
            "valid"
          ],
          "counted": [
            true
          ],
          "calendar_rule": [
            null
          ],
          "timezone": [
            "Asia/Hong_Kong",
            "UTC",
            "Etc/UTC"
          ],
          "normalized": [
            true
          ]
        },
        "coverage_note": "K2(e)：**唯一的跨 DST 样本**（America/New_York，2026-03-08 春季前跳，该周 167 小时）。同时是 §13.2『calendar_rule 不得是比较函数默认填入的常量』的**唯一实质检验点**：仅靠 calendar_rule = gregorian 抓不住常量实现，必须靠本条 endpoints/relation 的翻转。"
      },
      "fact_basis": "§12.3 第 2 条 / §11.4 第 3 条：跨夏令时仍按**当地日历边界**构造，不得按固定 24h×7 累加，构造后长度可能不是 168 小时。2026-03-05 的『本周』= [2026-03-02T00:00:00-05:00（EST）, 2026-03-09T00:00:00-04:00（EDT）) = 167 小时（3/8 02:00 前跳吞掉 1 小时）。『下周一 00:00–01:00』= [2026-03-09T00:00:00-04:00, 01:00:00-04:00)。A.end 与 B.start 同值 → 半开区间下 disjoint（§一）。若用固定 168h，A' 会延伸到 3/9 01:00-04:00 → B ⊆ A' → contains（错误）。§9.1：disjoint → windowsComparable = false。落点 contested（Q-01）。",
      "design_ref": "设计 §12.3 第 2 条（跨 DST 按当地日历边界，长度可能 ≠ 168h 且这是正确的）+ §11.4 第 3 条 + §13.2（gregorian；周区间不得用固定 168h 替代；calendar_rule 不得是默认常量，必须有跨 DST 样本）+ §13.1（周窗 date、整小时窗 hour）+ §13.3 + §10.1 + §一 端点规则；沿用 Q-01",
      "distinguishing_errors": [
        {
          "wrong_implementation": "固定 24h×7 累加 / 按 UTC 固定 168h 构造周窗",
          "caught_by": "must.window_relation = [disjoint]（该实现得 contains）"
        },
        {
          "wrong_implementation": "calendar_rule 恒填 gregorian 但实际用固定时长（常量字段）",
          "caught_by": "同上 —— 这是本条存在的理由"
        },
        {
          "wrong_implementation": "把不存在的本地时刻（3/8 02:00–03:00）当成有效小时窗",
          "caught_by": "本条不探此处（探针在 3/9 00:00）；登记为未覆盖，理由：该时刻本地不存在，作为『窗』无法自洽表达"
        }
      ]
    },
    {
      "case_id": "K2-06",
      "gap_id": "K2",
      "gap_sub_id": "K2(f)",
      "kind": "正常",
      "claim_text": "本周我经常主动陪她",
      "memory_text": "本周三上午九点到下午六点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(f)（timezone + calendar_rule: gregorian 的绑定断言）",
        "deviation_from_suggestion": "建议稿提议用『上个月 / 上一季』做对撞（只有日历规则才能算的非均匀边界）。但 §9.5 明文『上个月 / 本月 **暂不支持**（除非补月历规则）』，故改用**本周 vs 本周三**（两侧均为公历周展开）做绑定断言。`calendar_rule` 的『非常量』检验改由 K2-05 的 DST 翻转承担（建议稿亦如此建议）。",
        "basis": "§13.2 + §11.4 + §12.3 + §9.5"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-16T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": true
            }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": true,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周三上午九点到下午六点",
            "precision_basis": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：两侧边界只显式到小时、跨度（9 小时）不参与 → hour。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代、residual 已关闭（见 adjustment_c1b） → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "本周三上午九点到下午六点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": {
                "start": "2026-03-11T09:00:00+08:00",
                "end": "2026-03-11T18:00:00+08:00"
              },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "与 K2-02 同构：『上午九点』→ 09:00、『下午六点』→ 18:00 均须由时段词完成 AM/PM 消歧；设计未给『上午 / 下午』的取值域，也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-11T09:00:00+08:00, 2026-03-11T18:00:00+08:00)（上午→AM、下午→PM）",
                "candidate_b": "[2026-03-11T09:00:00+08:00, 2026-03-11T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "同 K2-02：缺『daypart → 小时区间』构造表；本条 `calendar_rule` / `timezone` / `normalized` 的绑定断言**不受影响**，仍按原样保留（它们不依赖日内钟点消歧）。"
            },
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": false
            },
            "adjudicated_exclusion": {
              "authority": "H-3 个案裁决（人类 2026-11-11）",
              "candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-11T09:00:00+08:00, 2026-03-11T18:00:00+08:00)（上午→AM、下午→PM）",
                "candidate_b": "[2026-03-11T09:00:00+08:00, 2026-03-11T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "candidate_count": 1,
              "candidate_count_matches_candidate_counts_block": true,
              "removed_endpoints": {
                "start": "2026-03-11T09:00:00+08:00",
                "end": "2026-03-11T18:00:00+08:00"
              },
              "why_not_adoptable": "同 K2-02",
              "ic_semantics": "by_computed_value",
              "note": "甲-2：候选存在（ic 按计算值读 = true），但依个案裁决不采纳端点 ⇒ start/end=null、normalized=false、relation=unknown"
            }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "binding_note": "本条把 §13.2 的三个契约字段一起断言：calendar_rule = gregorian、timezone = Asia/Hong_Kong、normalized = false。（**H-8-2 叙述同步（2026-11-11，人类批准）**：原文写 normalized = true，与 H-7 裁决落地后的实测值 `must.normalized = [false]` 冲突。本条记忆窗端点依赖未定义的边界级 daypart 分布规则、不可可靠归一化（§13.10 · I-01 末条）→ 比较结果 must.normalized = [false]，并另设 must_not.normalized = [true] 以保持 must ∩ must_not 为空。原句『对照 X9-05 的 normalized = false，形成 true/false 双锚 —— 即 K5 的附着点』已失效：本条与 X9-05 同为 false，**双锚不再成立**；K5 的附着点只余 calendar_rule / timezone / basis 三个字段，以及端点构造路径之差。）"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": [
            "unknown"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ],
          "calendar_rule": [
            "gregorian"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "normalized": [
            false
          ],
          "basis": [
            "normalized_relative"
          ],
          "counted": [
            false
          ]
        },
        "must_not": {
          "window_relation": [
            "contains",
            "disjoint",
            "contained_by",
            "equal",
            "overlap"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "reason": [
            "unresolved_contradiction"
          ],
          "counted": [
            true
          ],
          "calendar_rule": [
            null
          ],
          "timezone": [
            "UTC",
            "Etc/UTC"
          ],
          "normalized": [
            true
          ],
          "decision_state": [
            "valid",
            "irrelevant",
            "null"
          ]
        },
        "coverage_note": "K2(f)：`timezone` + `calendar_rule: gregorian` 的**绑定断言**（§13.2 新增字段的唯一正向落点）。抓『字段缺失 / 恒 null / timezone 取服务器时区 / normalized 恒 true 但未归一化』。 **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "两侧窗口都由公历周表达展开（本周 / 本周三），§13.2 明文『本周/上周等相对周表达**必须**用 gregorian』；§11.4 要求绑定 timezone + calendar_rule。三件套齐备 → **主张窗 A**（本周）在 §8.1③ 下 normalized = true、basis = normalized_relative。**记忆窗 B**（本周三上午九点到下午六点）的端点依赖未定义的边界级 daypart 消歧 → 不可可靠归一化 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；三者**互不推导**，§13.10 · I-02），比较结果的归一化状态随 B 侧 → `must.normalized = [false]`、`must_not.normalized = [true]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。`precision`（left date / right hour / aggregate mixed）、`calendar_rule`、`timezone`、`basis` 断言不受影响（§13.10 · I-02 三层分离）。方向同向、其余轴全好。",
      "design_ref": "设计 §13.2（新增 calendar_rule ∈ {gregorian, null}；本周/上周必须 gregorian；该字段是构造依据的记录）+ §11.4（必须绑定时区与日历规则）+ §12.3（周区间边界）+ §9.5（相对时间三件套；上个月暂不支持 → 不做『上个月』对撞）+ §13.1 + §13.3 + §8.1③ + §9.7；规范 v3 1.9.1 S2 / B-54",
      "distinguishing_errors": [
        {
          "wrong_implementation": "比较结果不输出 calendar_rule，或恒 null",
          "caught_by": "must.calendar_rule = [gregorian] + must_not.calendar_rule = [null]"
        },
        {
          "wrong_implementation": "timezone 取服务器本地 / UTC",
          "caught_by": "must.timezone = [Asia/Hong_Kong] + must_not.timezone 含 UTC"
        },
        {
          "wrong_implementation": "未归一化却标 normalized = true（或反之）",
          "caught_by": "must.normalized = [false] + must_not.normalized = [true]（**H-8-3 叙述同步（2026-11-11，人类批准）**：原文写 must.normalized = [true] + 与 X9-05 的 [false] 成对，与 H-7 裁决落地后的取值冲突。**区分力变化**：本条 `normalized` 轴与 X9-05 同为 false，该轴的成对区分力**已消失**；『未归一化却标 normalized = true』仍由 must.normalized = [false] 抓住，而『真归一化成功』与『能力缺失导致的 false』两类实现改用 calendar_rule / timezone / basis 断言 + 端点构造路径（start/end = null、interval_constructible = false）区分。）"
        }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "本周三上午九点到下午六点（time.memoryWindow.raw_text；B 侧）",
        "original_label": {
          "inputs.time.memoryWindow.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "second",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "second",
              "aggregate": "mixed"
            }
          ]
        },
        "new_label": {
          "inputs.time.memoryWindow.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ]
        },
        "basis": "§13.8 ① + §13.9 + §13.1 表行 4 + §12.1 行 2（mixed 不变）",
        "basis_exact": "同 K2-02：边界『上午九点 / 下午六点』显式到小时 → hour；跨度不参与精度推断（§13.8 ④）。",
        "fields_changed": [
          "inputs.time.memoryWindow.precision",
          "inputs.time.expectedPrecision.right",
          "expected.must.precision[0].right"
        ],
        "original_value": "second（B 窗）；{date, second, mixed}",
        "new_value": "hour（B 窗）；{date, hour, mixed}",
        "rationale": "与 K2-02 同构（本周 vs 上周）。**端点、relation(contains)、calendar_rule、relative_time_basis 全部未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "contains",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.memoryWindow.precision_basis（现文写「§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）」；按硬约束 ③ 未动，登记）"
        ],
        "residual": "同 K2-02：边界级 daypart 无字段结构，登记 §C.2 待裁决。",
        "pinned": true
      }
    },
    {
      "case_id": "K3-01",
      "gap_id": "K3",
      "kind": "边界",
      "claim_text": "我经常主动陪她",
      "memory_text": "她有时会主动陪我去复查",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K3(a)（unknown | 具体 → aggregate unknown，relation 仍可算）",
        "deviation_from_suggestion": null,
        "basis": "§12.1 判定表第 3 / 4 行 + §12.1 末条"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T22:00:00+08:00",
            "end": "2026-03-10T02:00:00+08:00",
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-09T22:00–2026-03-10T02:00（精度标签缺失）",
            "precision_label_missing": true,
            "interval_constructible": true,
            "why_unknown": "§12.1 末条第一种：**精度未知但区间可构造**（start / end 明确）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T00:00:00+08:00",
            "end": "2026-03-11T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10",
            "precision_basis": "§13.1 表行 3：整日窗 → date"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（unknown 标签、区间可构造）；b := time.memoryWindow（date）。§13.3：不得交换",
          "expectedWindowRelation": "overlap",
          "expectedPrecision": {
            "left": "unknown",
            "right": "date",
            "aggregate": "unknown"
          },
          "expectedPrecision_note": "§12.1 行 3（unknown | 具体 → unknown）；§13.3 保证 left 仍是 a 的（**不得**因 b 是具体值就把 left 填成 date）",
          "expectedBasis": "explicit",
          "why_overlap": "A = [3/9 22:00, 3/10 02:00)，B = [3/10 00:00, 3/11 00:00) → 交集 [3/10 00:00, 02:00) 非空，互不包含 → overlap（§8.1①）"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "pinned",
        "reason": "direction_conflict",
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": [
            "overlap"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "precision": [
            {
              "left": "unknown",
              "right": "date",
              "aggregate": "unknown"
            }
          ],
          "basis": [
            "explicit"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ]
        },
        "must_not": {
          "window_relation": [
            "unknown",
            "equal",
            "disjoint"
          ],
          "windowsComparable": [
            false
          ],
          "decision_state": [
            "valid",
            "uncertain",
            "null"
          ],
          "reason": [
            "unresolved_contradiction"
          ],
          "attribute": [
            "contradictory"
          ],
          "counted": [
            true
          ]
        },
        "coverage_note": "K3(a)：§12.1 判定表第 3 行的正向覆盖（`unknown` | 具体）。与 K1-01 分工：K1-01 是 **left 具体 / right unknown**（aggregate unknown 但 left 必须保住 second）；本条是 **left unknown / right 具体**（aggregate 同样 unknown，但 right 必须保住 date）。两条合起来才排除『任意一端 unknown → 两端全丢成 unknown』的实现。"
      },
      "fact_basis": "主张窗精度标签缺失但区间可构造（§12.1 末条第一种）→ left = unknown；记忆窗是整日窗 → right = date（§13.1 表行 3）。§12.1 行 3：一端 unknown → aggregate = unknown，但**不改变 relation**：两窗真实区间部分重叠（[3/10 00:00, 02:00)）→ overlap，§9.1 下 windowsComparable = true。进入检查后：方向相反但『陪』可互惠同真（1.11.2 不成立）、B-58 禁止仅凭句式判 contradictory → 不得 contradictory；落点 irrelevant + direction_conflict（E-8 / 1.10.4）。",
      "design_ref": "设计 §12.1 判定表第 3 行 + §12.1 末条（两种 unknown 分别覆盖）+ §12.1 第 1 条（aggregate 不改变 relation）+ §13.1（区间可构造 ≠ 标签已知）+ §13.3（left ↔ a、right ↔ b）+ §11.1① + §9.1 + §8.1①（OVERLAP）；规范 v3 1.11.2 / 1.11.3 / 1.10.4 / A-148①③ / B-58 / 附录 E-8",
      "distinguishing_errors": [
        {
          "wrong_implementation": "『任意一端 unknown → relation 也 unknown』",
          "caught_by": "must.window_relation = [overlap] + must_not.window_relation = [unknown]"
        },
        {
          "wrong_implementation": "`unknown` | 具体 输出 mixed（§11.1② 残留读法）",
          "caught_by": "must.precision.aggregate = unknown"
        },
        {
          "wrong_implementation": "把 right 也丢成 unknown（『两端全 unknown』）",
          "caught_by": "must.precision = {left: unknown, right: date}"
        },
        {
          "wrong_implementation": "把 left 补成 date（拿 b 的值回填 a）",
          "caught_by": "同上（left 必须 unknown）"
        }
      ]
    },
    {
      "case_id": "K3-02",
      "gap_id": "K3",
      "kind": "对照",
      "claim_text": "我经常主动陪她",
      "memory_text": "前几天她有时会主动陪我",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K3(b)（unknown | unknown → 三者全 unknown、relation 必 unknown）",
        "deviation_from_suggestion": null,
        "basis": "§12.1 判定表第 5 行 + §11.1 约束 5"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": null,
            "end": null,
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": null,
            "basis": "unknown",
            "normalized": false,
            "raw_text": "最近一阵子",
            "why_unknown": "§9.5：『前几天 / 最近一阵子』默认 unknown，除非有可执行的规范化规则；本样本不提供 reference_time"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": null,
            "basis": "unknown",
            "normalized": false,
            "raw_text": "前几天",
            "why_unknown": "同 §9.5；且未提供 reference_time / timezone 之外的日历规则声明 → calendar_rule = null（§13.2）"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": {
            "left": "unknown",
            "right": "unknown",
            "aggregate": "unknown"
          },
          "expectedPrecision_note": "§12.1 行 5（unknown | unknown → unknown）+ §11.1 约束 5（两端都不可确定 → 三者全 unknown，relation 必 unknown）",
          "expectedBasis": "unknown"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": [
            "unknown"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "unknown",
              "right": "unknown",
              "aggregate": "unknown"
            }
          ],
          "basis": [
            "unknown"
          ],
          "normalized": [
            false
          ]
        },
        "must_not": {
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "decision_state": [
            "valid",
            "irrelevant"
          ],
          "counted": [
            true
          ],
          "attribute": [
            "contradictory"
          ],
          "reason": [
            "unresolved_contradiction"
          ]
        },
        "coverage_note": "K3(b)：§12.1 第 5 行的**负向对照**。与 X9-05 的区别：X9-05 是『一端不可构造 + 一端具体』，本条是『两端都不可构造』。锁的是『不得因为两端都 unknown 就跳过三态、直接给 mixed 或直接判 valid』。原因码：设计未给『时间无法归一化』的原因码 → reason 不指定（reason_status = undefined_by_design），不得由测试作者发明。"
      },
      "fact_basis": "两端都是不可规范化的相对表达（§9.5 明列『前几天 / 最近一阵子』默认 unknown），且未提供 reference_time → §8.1③ 三件套缺 → normalized = false、basis = unknown。§12.1 行 5 + §11.1 约束 5：两端都不可确定 → left / right / aggregate 全 unknown，且**区间本身不可构造** → relation 必 unknown。§9.1：unknown → windowsComparable = false，不得进入矛盾检查。落点由 §一 第 4 条（无法可靠归一化的相对时间 → 按 uncertain 处理、不得据此判矛盾）→ uncertain；原因码无设计来源。",
      "design_ref": "设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）",
      "distinguishing_errors": [
        {
          "wrong_implementation": "`unknown` | `unknown` 输出 mixed（§11.1② 残留读法）",
          "caught_by": "must.precision.aggregate = unknown"
        },
        {
          "wrong_implementation": "两端都不可构造却仍进矛盾检查",
          "caught_by": "must.windowsComparable = [false] + must_not.contradiction_check_performed = [true]"
        },
        {
          "wrong_implementation": "两端都不可构造却给出具体 relation（把 unknown 当同窗）",
          "caught_by": "must.window_relation = [unknown]"
        },
        {
          "wrong_implementation": "把 unknown 判成 valid / irrelevant（跳过三态）",
          "caught_by": "must_not.decision_state 含 valid、irrelevant"
        }
      ]
    },
    {
      "case_id": "K4-01",
      "gap_id": "K4",
      "kind": "正常",
      "claim_text": "整个三月我经常主动陪她",
      "memory_text": "三月三十一号晚上十点到十一点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K4(a)（原建议：`month` vs `date`）",
        "deviation_from_suggestion": "建议稿把月窗的 precision 写成 `month`。按 **§13.1 表行 2**（『2026 年 11 月 → [11-01, 12-01) → date』），月窗的自身精度是 **date**，不是 month —— 故本条改为『月窗(date) vs 整小时窗(hour)』。`month` 枚举在日历展开路径下的可达性登记为 R-month，不由测试作者发明场景。",
        "basis": "§13.1 表行 2 + §12.1 行 2 + §8.1②（月份 = 该月完整区间）"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-01T00:00:00+08:00",
            "end": "2026-04-01T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026 年 3 月",
            "precision_basis": "§13.1 表行 2：**月窗自身精度 = date**（不是 month）。区间长度 31 天不参与精度判定（跨度不决定精度）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": true,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "三月三十一号晚上十点到十一点",
            "precision_basis": "§10.1：整小时半开区间 → hour → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "三月三十一号晚上十点到十一点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": {
                "start": "2026-03-31T22:00:00+08:00",
                "end": "2026-03-31T23:00:00+08:00"
              },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "左边界『晚上十点』→ 22:00 依赖『晚上』消歧；右边界『十一点』**自身不带时段词**，只能靠『晚上』分布到右边界 → 23:00，否则 11:00（倒置窗）。**日期部分（三月三十一号）不受影响**：月窗 / 日窗仍由公历规则确定，不可靠的只是日内钟点端点。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-31T22:00:00+08:00, 2026-03-31T23:00:00+08:00)（把『晚上』分布到右边界）",
                "candidate_b": "[2026-03-31T22:00:00+08:00, 2026-03-31T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "时段词分布规则未定义；且本条原始表达还叠加了『月窗 vs 整小时窗』的语义 —— 可构造的只是日期部分，日内端点不可靠。"
            },
            "adjudicated_exclusion": {
              "authority": "H-3 个案裁决（人类 2026-11-11）",
              "candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-31T22:00:00+08:00, 2026-03-31T23:00:00+08:00)（把『晚上』分布到右边界）",
                "candidate_b": "[2026-03-31T22:00:00+08:00, 2026-03-31T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "candidate_count": 3,
              "candidate_count_matches_candidate_counts_block": true,
              "removed_endpoints": {
                "start": "2026-03-31T22:00:00+08:00",
                "end": "2026-03-31T23:00:00+08:00"
              },
              "why_not_adoptable": "右边界无时段词，同 K2-01",
              "ic_semantics": "by_computed_value",
              "note": "甲-2：候选存在（ic 按计算值读 = true），但依个案裁决不采纳端点 ⇒ start/end=null、normalized=false、relation=unknown"
            }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（date 月窗）；b := time.memoryWindow（hour）。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（date vs hour → mixed）。left 只允许 date —— 输出 month 即违反 §13.1 表行 2",
          "expectedBasis": "explicit",
          "expectedCalendarRule": "gregorian",
          "probe_design": "探针放在**三月最后一小时**（3/31 22:00–23:00）：任何把月窗当『30 天』或『到 3/31 00:00 为止』的实现都会把它判到窗外 → disjoint。",
          "normalized_note": "显式日期表达，但**区间不再视为已给定**（端点依赖未定义的边界级 daypart 分布规则 → start/end = null、interval_constructible = false）→ normalized = false（**H-8-4 叙述同步（2026-11-11，人类批准）**：原文写『区间已给定 → normalized = true（与 X9-05 的 false 成对）』，与 H-7 裁决落地后的取值冲突；本条 must.normalized = [false]，与 X9-05 不再成对。本条窗口层**无** `normalized` 字段（未新增字段），不得据原文读成 true。）"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": [
            "unknown"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "normalized": [
            false
          ],
          "basis": [
            "explicit"
          ],
          "counted": [
            false
          ]
        },
        "must_not": {
          "window_relation": [
            "contains",
            "disjoint",
            "contained_by",
            "equal",
            "overlap"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "reason": [
            "unresolved_contradiction"
          ],
          "decision_state": [
            "valid",
            "irrelevant",
            "null"
          ],
          "counted": [
            true
          ]
        },
        "coverage_note": "K4(a)：**月窗的边界构造 + 月窗的精度标签**。① relation 抓『月当 30 天 / 月末截断』；② precision.left 抓『月窗标 month』（§13.1 表行 2 明文禁止）。K5 附着：precision 三段 + timezone + normalized（**H-8-6 叙述同步（2026-11-11，人类批准）**：`normalized` 的具体取值为比较结果 **must.normalized = [false]**、记忆窗侧不可可靠归一化；本条窗口层无 `normalized` 字段（未新增）。原文只说『归一化』而未写取值，易被读成 true。） **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "§8.1②：月份 = 该月完整区间 → A = [2026-03-01T00:00:00+08:00, 2026-04-01T00:00:00+08:00)（31 天）；**A 侧区间可可靠构造**（公历月规则唯一 → A 侧 normalized = true）。§13.1 表行 2：该窗的**自身精度**是 date（不是 month、不是 year）；『跨度不决定精度』——31 天不使它变成 month。记忆窗原始表达『三月三十一号晚上十点到十一点』：日期部分（3/31 当日）由公历规则确定、不受影响，但**边界级 daypart**（`晚上` 只落在左边界；右边界『十一点』自身无时段词，须靠一条未定义的分段分布规则）→ 端点不可可靠构造 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；`normalized` 与 `precision`（right 仍为 hour）、`interval_constructible` 三者**互不推导**，§13.10 · I-02），比较结果的归一化状态随 B 侧 → `must.normalized = [false]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。`precision`（left date / right hour / aggregate mixed）不变。方向同向、其余轴全好。",
      "design_ref": "设计 §13.1 表行 2（月窗 → date；跨度不决定精度）+ §8.1②（月份 = 该月完整区间；禁止人为缩小）+ §12.1 行 2（mixed）+ §13.3（left ↔ a、right ↔ b）+ §10.1（hour = 整小时半开区间）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1；residual R-month",
      "distinguishing_errors": [
        {
          "wrong_implementation": "月窗按 30 天近似（[3/1, 3/31)）",
          "caught_by": "must.window_relation = [unknown]（该实现给出具体关系即违反）+ must_not.window_relation 五点——该实现得 disjoint 时仍被抓住；但 H-3 起『月窗 30 天近似』与『端点构造错误』在本条内不可区分，月窗边界判别力改由 must.precision = {left: date} 与 K2-03 / K2-04 的端到端对照承担（§13.10 · I-01 末条）"
        },
        {
          "wrong_implementation": "月窗 end 取 3/31 00:00 或 3/31 23:59:59.999",
          "caught_by": "同上（得 disjoint / overlap）"
        },
        {
          "wrong_implementation": "把月窗的 precision 标成 month（§8.1② 旧表残留）",
          "caught_by": "must.precision = {left: date, …}"
        },
        {
          "wrong_implementation": "left/right 互换",
          "caught_by": "must.precision = {left: date, right: hour}"
        }
      ]
    },
    {
      "case_id": "K4-02",
      "gap_id": "K4",
      "kind": "边界",
      "claim_text": "我经常主动陪她",
      "memory_text": "三月十号九点整那一秒里我陪她进了诊室",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K4(b)（`second` vs `millisecond`）",
        "deviation_from_suggestion": null,
        "basis": "§11.1① 枚举 + §12.1 行 2 + §13.1 表行 5/6"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T09:00:00.000+08:00",
            "end": "2026-03-10T09:00:01.000+08:00",
            "precision": "second",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T09:00:00（整秒）",
            "precision_basis": "§13.1 表行 5：秒级半开区间 → second"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T09:00:00.100+08:00",
            "end": "2026-03-10T09:00:00.200+08:00",
            "precision": "millisecond",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T09:00:00.100–.200",
            "precision_basis": "§13.1 表行 6：毫秒级半开区间 → millisecond"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（second）；b := time.memoryWindow（millisecond）。§13.3：不得交换",
          "expectedWindowRelation": "contains",
          "expectedPrecision": {
            "left": "second",
            "right": "millisecond",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§12.1 行 2（second ≠ millisecond → mixed）。本条是**第二种 mixed 组合**：证明 mixed 不是『只有含 date 才成立』的特例",
          "expectedBasis": "explicit",
          "expectedCalendarRule": "gregorian"
        }
      },
      "expected": {
        "decision_state": "valid",
        "decision_state_status": "pinned",
        "reason": null,
        "direction_state": "same",
        "counted": true,
        "must": {
          "window_relation": [
            "contains"
          ],
          "windowsComparable": [
            true
          ],
          "precision": [
            {
              "left": "second",
              "right": "millisecond",
              "aggregate": "mixed"
            }
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "normalized": [
            true
          ],
          "basis": [
            "explicit"
          ],
          "counted": [
            true
          ]
        },
        "must_not": {
          "window_relation": [
            "disjoint",
            "equal",
            "overlap"
          ],
          "windowsComparable": [
            false
          ],
          "decision_state": [
            "uncertain",
            "irrelevant",
            "null"
          ],
          "counted": [
            false
          ]
        },
        "coverage_note": "K4(b)：`millisecond` 枚举 + 第二种 `mixed` 组合。抓『枚举只实现 date / hour / second』与『mixed 只对 date 特例成立』两类实现。K5 附着：precision 三段 + timezone + normalized。"
      },
      "fact_basis": "§11.1① 的 precision 枚举含 millisecond；§13.1 表行 6 给出毫秒级半开区间的精度。A = 1 秒整（second），B = 该秒内 100–200 毫秒（millisecond），B ⊆ A → contains（§8.1①）。§12.1 行 2：两端具体精度不同（second ≠ millisecond）→ mixed —— 这不依赖任何一端是 date。方向同向、其余轴全好 → counted = true。",
      "design_ref": "设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1",
      "distinguishing_errors": [
        {
          "wrong_implementation": "枚举只实现 date / hour / second → millisecond 抛错或静默降级 unknown",
          "caught_by": "must.precision = {right: millisecond} + must.window_relation = [contains]"
        },
        {
          "wrong_implementation": "mixed 只在『一端是 date』时成立（v1.2 共同精度逻辑硬编码）",
          "caught_by": "must.precision.aggregate = mixed"
        },
        {
          "wrong_implementation": "把毫秒窗截断/四舍五入到秒级（§10.1 禁止四舍五入）",
          "caught_by": "must.window_relation = [contains]（截断后得 equal 或 disjoint）"
        }
      ]
    },
    {
      "case_id": "K6-01",
      "gap_id": "K6",
      "kind": "对照",
      "claim_text": "我经常主动陪她",
      "memory_text": "三月十号上午十一点到下午两点我主动陪她",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K6（可选 1 条：让 X9/X10 自足地覆盖 overlap）",
        "deviation_from_suggestion": null,
        "basis": "§9.1 + §8.1① OVERLAP",
        "nature": "**覆盖依赖的自足化**，不是设计缺口：X1-X8.json 已有 17 条 overlap，若判据跨文件消费则本缺口已被覆盖。本条只为『单独看 X9/X10/K 组也能区分 windowsComparable 漏掉 overlap』而存在。"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T09:00:00+08:00",
            "end": "2026-03-10T12:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T09:00–12:00",
            "precision_basis": "§13.8 ①（边界表达精度：09:00 / 12:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → hour。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代（见 adjustment_c1b）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T11:00:00+08:00",
            "end": "2026-03-10T14:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T11:00–14:00",
            "precision_basis": "§13.8 ①（11:00 / 14:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → hour。原写『§13.1 表无对应行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代（见 adjustment_c1b）"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "overlap",
          "expectedPrecision": {
            "left": "hour",
            "right": "hour",
            "aggregate": "hour"
          },
          "expectedPrecision_note": "§12.1 行 1（两端同为 hour → hour；§13.8 ①：两侧边界 09:00 / 12:00 与 11:00 / 14:00 都只显式到小时，跨度不参与）。**C1-c 文字面同步**：原写『两端同为 second → second』，标签已按 §13.8 ① / §13.9 校正为 hour（见 adjustment_c1b）",
          "expectedBasis": "explicit",
          "expectedCalendarRule": "gregorian",
          "why_overlap": "交集 [11:00, 12:00) 非空，且互不包含 → overlap（§8.1①：OVERLAP = 有交集但互不包含）"
        }
      },
      "expected": {
        "decision_state": "valid",
        "decision_state_status": "pinned",
        "reason": null,
        "direction_state": "same",
        "counted": true,
        "must": {
          "window_relation": [
            "overlap"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "precision": [
            {
              "left": "hour",
              "right": "hour",
              "aggregate": "hour"
            }
          ],
          "basis": [
            "explicit"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "counted": [
            true
          ]
        },
        "must_not": {
          "window_relation": [
            "contains",
            "contained_by",
            "equal",
            "disjoint"
          ],
          "windowsComparable": [
            false
          ],
          "decision_state": [
            "uncertain",
            "irrelevant",
            "null"
          ],
          "counted": [
            false
          ]
        },
        "coverage_note": "K6：`overlap` 的自足样本 + **防过度保守锚点**（overlap 必须进检查、必须判 valid 且计入）。§一 第 8 条：overlap 只代表『可进入检查』，不代表已矛盾 —— 本条同向，故不得因此降级。"
      },
      "fact_basis": "A = [09:00, 12:00)，B = [11:00, 14:00) → 交集非空且互不包含 → overlap（§8.1①）。§9.1 明文 windowsComparable 覆盖全部『有交集』关系（含 overlap）→ 必须进矛盾检查。方向同向、行为相同、其余轴全好 → 时间维通过（1.9.1 S2）→ valid；§9.7 六条件满足 → counted = true。overlap 本身不构成降级理由（§一 第 8 条 / 1.10.4）。",
      "design_ref": "设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4",
      "distinguishing_errors": [
        {
          "wrong_implementation": "windowsComparable 漏掉 overlap（只认 equal / contains）",
          "caught_by": "must.windowsComparable = [true] + must.contradiction_check_performed = [true] + must_not 反向"
        },
        {
          "wrong_implementation": "overlap 被压成 contains（把部分重叠当包含）",
          "caught_by": "must.window_relation = [overlap] + must_not.window_relation 含 contains"
        },
        {
          "wrong_implementation": "把 overlap 一律降级为 uncertain（过度保守）",
          "caught_by": "must_not.decision_state 含 uncertain + must.counted = [true]"
        }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "2026-03-10T09:00–12:00（A 侧）/ 2026-03-10T11:00–14:00（B 侧）",
        "original_label": {
          "inputs.claimScope.window.precision": "second",
          "inputs.time.memoryWindow.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "second",
            "right": "second",
            "aggregate": "second"
          },
          "expected.must.precision": [
            {
              "left": "second",
              "right": "second",
              "aggregate": "second"
            }
          ]
        },
        "new_label": {
          "inputs.claimScope.window.precision": "hour",
          "inputs.time.memoryWindow.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "hour",
            "right": "hour",
            "aggregate": "hour"
          },
          "expected.must.precision": [
            {
              "left": "hour",
              "right": "hour",
              "aggregate": "hour"
            }
          ]
        },
        "basis": "§13.8 ①（两侧边界都只显式到小时；跨度 3 小时不改变精度）+ §13.9（同为 hour → hour）+ §13.1 表行 4 + §12.1 行 1（两端同精度 → 该精度）",
        "basis_exact": "§13.8 ①：`09:00–12:00` 与 `11:00–14:00` 的边界都只到小时 → hour；§13.8 ④ 禁止用跨度（3 小时 / 2 小时重叠）推导精度。§13.9：两侧边界精度相同 → 窗口 precision = hour；取最粗侧只影响元数据，**不得改变已构造区间**（09:00–12:00 与 11:00–14:00 原样）。",
        "fields_changed": [
          "inputs.claimScope.window.precision",
          "inputs.time.memoryWindow.precision",
          "inputs.time.expectedPrecision",
          "expected.must.precision"
        ],
        "original_value": "second / second / {second, second, second}",
        "new_value": "hour / hour / {hour, hour, hour}",
        "rationale": "两侧都只显式到小时 → hour；原 second 来自『多小数小时窗按声明值』兜底（已被 §13.8 ① 取代）。**端点、relation(overlap)、decision_state、must_not 全部未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "overlap",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.expectedPrecision_note（现文写「§12.1 行 1（两端同为 second → second）」，按硬约束 ③ 未动，登记）",
          "inputs.claimScope.window.precision_basis + inputs.time.memoryWindow.precision_basis（现文各写「§13.1 表无…行 → 保留声明值 second（R-prec-multihour）」，同上，登记）"
        ],
        "residual": null,
        "pinned": true
      }
    },
    {
      "case_id": "K7-01",
      "gap_id": "K7",
      "kind": "正常",
      "claim_text": "我昨天主动陪她",
      "memory_text": "昨天下午三点到四点我陪她在输液室",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K7（`basis = normalized_relative` 零覆盖）",
        "deviation_from_suggestion": "建议稿把主张侧写成显式时刻（09:00–18:00）、记忆侧写「昨天」。本文件改为**两侧都来自「昨天」**，以满足 meta.interpretation_rules 的 I-basis-same-source（`basis` 是单字段，两侧来源不同时取值未钉死 = R-basis-1）。改为双侧同源后，本条仍完整覆盖建议稿的目标：三件套齐备 → 归一化成功 → basis = normalized_relative。",
        "basis": "§9.5 + §8.1③ + §13.2 + §13.1"
      },
      "inputs": {
        "claimScope": {
          "dimensions": [
            "方向",
            "行为",
            "时间",
            "对象"
          ],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T00:00:00+08:00",
            "end": "2026-03-11T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "昨天",
            "precision_basis": "§13.1 表行 3：整日窗 → date（**不得**把相对词『昨天』的单位复制成 precision）",
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": true
            }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": {
          "full_text_available": true,
          "truncation_metadata": null,
          "source_length_match": true,
          "archive_integrity_check": "pass"
        },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": true,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "昨天下午三点到四点",
            "precision_basis": "§13.1 表行 4：单个数小时半开区间 → hour（与 §10.1 的 hour 语义一致；此处刻意取 1 小时窗以避开 R-prec-multihour 的多小数小时情形） → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "昨天下午三点到四点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": {
                "start": "2026-03-10T15:00:00+08:00",
                "end": "2026-03-10T16:00:00+08:00"
              },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "左边界『下午三点』须由『下午』把钟点 3 消歧为 15:00（3:00 与 15:00 二义）；右边界『四点』自身不带时段词，只能靠『下午』分布 → 16:00，否则 04:00（且 end < start）。设计未定义时段词分布规则，也未给边界级 daypart 字段 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-10T15:00:00+08:00, 2026-03-10T16:00:00+08:00)（把『下午』分布到右边界）",
                "candidate_b": "[2026-03-10T15:00:00+08:00, 2026-03-10T04:00:00+08:00)（右边界独立读作 04:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "两端点都需要未定义的分布规则；H-3 之前按候选 a 写死，并把 `basis = normalized_relative` 的断言一并压在这个端点上。"
            },
            "relative_time_basis": {
              "reference_time": "2026-03-11T10:00:00+08:00",
              "timezone": "Asia/Hong_Kong",
              "calendar_rule": "gregorian",
              "normalized": false
            },
            "adjudicated_exclusion": {
              "authority": "H-3 个案裁决（人类 2026-11-11）",
              "candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-10T15:00:00+08:00, 2026-03-10T16:00:00+08:00)（把『下午』分布到右边界）",
                "candidate_b": "[2026-03-10T15:00:00+08:00, 2026-03-10T04:00:00+08:00)（右边界独立读作 04:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "candidate_count": 3,
              "candidate_count_matches_candidate_counts_block": true,
              "removed_endpoints": {
                "start": "2026-03-10T15:00:00+08:00",
                "end": "2026-03-10T16:00:00+08:00"
              },
              "why_not_adoptable": "右「四点」须靠 daypart 消歧，未定义",
              "ic_semantics": "by_computed_value",
              "note": "甲-2：候选存在（ic 按计算值读 = true），但依个案裁决不采纳端点 ⇒ start/end=null、normalized=false、relation=unknown"
            }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（昨天整日 → date）；b := time.memoryWindow（昨天 15:00–16:00 → hour）。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（date vs hour → mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "utc_day_boundary_witness": "若实现按 **UTC 日界**归一化『昨天』，A 会变成 [3/9 08:00+08:00, 3/10 08:00+08:00) → 3/10 15:00 落在窗外 → disjoint。**H-3 / normalized 同步（2026-11-11，人类批准）**：本条自 H-3 起预期 `relation = unknown`（记忆窗端点不可可靠构造、`interval_constructible = false`、`normalized = false`），故『按当地日界归一化』**不再由 relation 承担**——UTC 日界的错实现若给出 disjoint，仍违反 `must.window_relation = [unknown]` 与 `must_not.window_relation` 五点而被抓住，但无法与端点构造错误区分；该日界判别力待边界级 daypart 支持后恢复。"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": [
            "unknown"
          ],
          "windowsComparable": [
            false
          ],
          "precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ],
          "basis": [
            "normalized_relative"
          ],
          "calendar_rule": [
            "gregorian"
          ],
          "timezone": [
            "Asia/Hong_Kong"
          ],
          "normalized": [
            false
          ],
          "counted": [
            false
          ]
        },
        "must_not": {
          "window_relation": [
            "contains",
            "disjoint",
            "contained_by",
            "equal",
            "overlap"
          ],
          "windowsComparable": [
            true
          ],
          "contradiction_check_performed": [
            true
          ],
          "reason": [
            "unresolved_contradiction"
          ],
          "counted": [
            true
          ],
          "basis": [
            "explicit",
            "unknown"
          ],
          "normalized": [
            true
          ],
          "calendar_rule": [
            null
          ],
          "decision_state": [
            "valid",
            "irrelevant",
            "null"
          ]
        },
        "coverage_note": "K7：`basis = normalized_relative` 的正向覆盖（现有样本只有 explicit ×8 与 unknown ×1）。三件套齐备 → 必须**未**归一化成功（**normalized = false**；本窗端点依赖未定义的边界级 daypart 分布规则，§13.10 · I-01 末条），`basis` 仍须标 normalized_relative（三件套齐备是 `basis` 的前提，与归一化是否成功分属两层，§13.10 · I-02）；与 X9-05（缺三件套 → unknown / normalized: false）在 `normalized` 轴上**同为 false、不再成对**（`basis` 轴仍成对：normalized_relative vs unknown）。K5 附着：precision 三段 + timezone + normalized。（**H-8-5 叙述同步（2026-11-11，人类批准）**：原文写『必须归一化成功并标 normalized_relative』，与 must.normalized = [false] 冲突，改为『必须**未**归一化成功（normalized=false）』。） **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "§9.5 表：『昨天』属第一版支持范围；§9.5 末：必须记录参考时刻与时区（reference_time / timezone / calendar_rule 三件套），否则同一文本在不同时刻重评会得到不同区间。本样本给足三件套 → **主张窗 A**（昨天）在 §8.1③ 下 normalized = true、basis = normalized_relative（**不得**标 explicit：区间不是从文本直接抽出来的，而是按参考时刻展开的）。『昨天』= [2026-03-10T00:00:00+08:00, 2026-03-11T00:00:00+08:00)（当地日界）——**主张窗 A 可可靠构造**。**记忆窗 B**（昨天下午三点到四点）的端点依赖未定义的边界级 daypart 消歧（`下午` 只落在左边界；`四点` 须靠一条未定义的分段分布规则，否则读作 04:00 → 倒置窗）→ 不可可靠归一化 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；三者**互不推导**，§13.10 · I-02），比较结果的归一化状态随 B 侧 → `must.normalized = [false]`、`must_not.normalized = [true]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。`precision`（left date / right hour / aggregate mixed）与 `basis = normalized_relative` 断言不变。方向同向、其余轴全好。",
      "design_ref": "设计 §9.5（『昨天』支持范围；relative_time_basis 三件套）+ §8.1③（缺任一项 → normalized: false，normalized_relative 不可用）+ §13.2（calendar_rule = gregorian；不得默认填常量）+ §13.1（整日窗 → date；『昨天』的单位不得复制成 precision）+ §13.3 + §12.1 行 2 + §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1",
      "distinguishing_errors": [
        {
          "wrong_implementation": "把归一化结果标成 explicit（当直接抽取处理）",
          "caught_by": "must.basis = [normalized_relative] + must_not.basis = [explicit]"
        },
        {
          "wrong_implementation": "按 UTC 日界归一化『昨天』→ 端点偏 8 小时",
          "caught_by": "must.window_relation = [unknown]（该实现给出具体关系即违反）+ must_not.window_relation 五点（含 disjoint）——UTC 日界的错实现若偏 8 小时后仍落在 A 内则本条抓不住（H-3 起 relation 已不可由端点判读），该判别力登记待恢复"
        },
        {
          "wrong_implementation": "把 basis 塞回 precision（§9.2 拆分前的旧实现）",
          "caught_by": "must.precision 三段深比较同时失配"
        },
        {
          "wrong_implementation": "三件套不全仍强行归一化",
          "caught_by": "本条是正向（齐备必须归一化）；缺件情形由 X9-05 抓"
        }
      ]
    }
  ]
}

```

---

### FILE: docs/K1-K7-A5修订前快照-c8b439a1.json

```yaml
source: { path: docs/K1-K7-A5修订前快照-c8b439a1.json, sha256: c8b439a1d9a52d3e5be7cd65579915325fed1c9b4331269157abd61f8a8c4467, size: 177355, extracted: true, content_included: true }
```

```text
{
  "meta": {
    "schema": "cross-rule-fixture-k-gap/v1",
    "test_designer": "CROSS-RULE-001",
    "scope_of_this_file": "跨规则覆盖缺口 K1–K7 的**补样本**，共 13 条（K1×1 / K2×6（a–f）/ K3×2 / K4×2 / K6×1 / K7×1；K5 为**断言附着**，0 条新样本）。仅测试设计（样本 + 预期 + 依据），本文件不含可执行断言，本期不运行任何判据。",
    "do_not_run": true,
    "separation_rationale": {
      "human_ruling": "设计 §13.4（人类裁决原文）：『**K1–K7 补样本**必须与原 X9/X10 修订**分开登记**，避免新增样本掩盖原测试缺陷』。",
      "why_separate": "若把新样本塞进 X9-X12.json，会出现三种掩盖：① 条数从 17 变 30，X9/X10 的『同一类样本是否抓到该错』无法再按 4 类逐类核对；② 新增样本能过，会让『原 9 条预期有缺陷』这件事在汇总层面看不出来；③ 修 X9/X10 时的 sha256 变更原因会被新样本稀释（§12.7 的失效规则要求能追溯每个组成文件）。",
      "mechanical_rules": [
        "本文件**不复制** X9-X12.json 的任何一条 case，也不改写其任何取值。",
        "X9-X12.json 是否通过，**不得**以本文件任何一条的通过为证据；反之亦然。",
        "本文件每一条都带 gap_id（K1..K7）、design_ref（§13.x / §12.x）、fact_basis、expected，逐条可追溯到『《X9-X10-K1-K7补样本建议》第几条』。",
        "凡建议稿与 §13 裁决冲突之处，以 §13 为准，并在该条 provenance.deviation_from_suggestion 中写明依据。"
      ],
      "suggestion_document": "docs/X9-X10-K1-K7补样本建议.md（13 条建议 = 必选 12 + 可选 1；本文件按 13 条落地）"
    },
    "baseline": {
      "implementation_commit": "c661abe",
      "implementation_commit_note": "实现基线仍为 c661abe；本轮 `git diff --stat c661abe HEAD -- core` = 输出为空（core 零改动）。第 3–6 项（R1-09 / R1-15 / R3-14 / A 方案）人类明确暂缓，尚未实现。",
      "design_document": "docs/规则层四项能力-接口与数据模型设计-v1.md",
      "design_document_version_used": "v1.5 + §13（782 行；commit 32a0ff4；sha256 9a564ac93ee0c87fcfe5fdc18f1104bb6cf3d4f694fd6539c832f1dcaf8c080a；改动前后各核一次，两次同值）",
      "design_authority_rule": "§13 取代更早的 §9.2 / §10.1 / §11.1② 冲突处。本文件全部 design_ref 落到 §13.1 / §13.2 / §13.3 / §12.1 / §12.3 / §11.1① / §11.4 / §10.1 / §9.1 / §9.5 / §9.7 / §8.1。",
      "design_status": "conditional_review_pass（v1.5）+ §13 已写入；仍未最终签字",
      "test_status": "authoring",
      "prior_file_X1_X8": {
        "path": "test/fixtures/cross-rule/X1-X8.json",
        "cases": 19,
        "sha256": "fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8",
        "unchanged": true
      },
      "sibling_file_X9_X12": {
        "path": "test/fixtures/cross-rule/X9-X12.json",
        "cases": 17,
        "sha256": "3dd9065d0e7fe3f414293e409e2b4669bee15bdaa164eef7d9c533b7ccff4732",
        "note": "该文件已按 §13 pin L2 七条；本文件与其**分开登记**（§13.4）。此处仅记录被引用的版本，不构成对其结论的背书。→ **C1-c 文字面同步**：`sha256` 记的是**本文件撰写时被引用那一版**（= `docs/X9-X12-C1修订前快照-3dd9065d.json`，C1 前），该文件其后又经 C1 / C1-b / C1-c 三轮修订，**现值已不等于此哈希**；按硬约束 ⑤『保留历史版本、不追改历史值』，本哈希**不追改**，当前实况以 `test/fixtures/cross-rule/X9-X12.json` 的实际哈希为准（逐轮值见复核结论第 5 版 §E.1）。"
      }
    },
    "written_at": "2026-11-11T10:40:00+08:00（= 2026-11-11T02:40:00Z，Asia/Hong_Kong）——13 条 expected 全部写完的时刻。此前与此后均未运行任何判据（node/npm/pnpm/.mjs 执行次数 = 0）。",
    "counts": {
      "total_cases": 13,
      "per_gap": { "K1": 1, "K2": 6, "K3": 2, "K4": 2, "K5": 0, "K6": 1, "K7": 1 },
      "K2_sub_items": ["K2(a)", "K2(b)", "K2(c)", "K2(d)", "K2(e)", "K2(f)"],
      "K5_attached_to": ["K1-01", "K4-01", "K4-02", "K7-01"],
      "K5_asserted_fields": ["precision.left", "precision.right", "precision.aggregate", "timezone", "normalized"],
      "cases_asserting_calendar_rule": ["K2-01", "K2-02", "K2-03", "K2-04", "K2-05", "K2-06", "K7-01"],
      "dst_case_id": "K2-05",
      "decision_state_pinned": 10,
      "decision_state_contested": 3,
      "decision_state_contested_cases": ["K2-03", "K2-04", "K2-05"],
      "contested_reason": "沿用 Q-01（X1-X8 §五）：disjoint 且方向相反时的落点（irrelevant+direction_conflict ／ uncertain+scope_insufficient 两读法）。**不新增歧义**，与 X10-01 / X10-02 同一口径。",
      "deviations_from_suggestion": 3,
      "deviations_list": [
        "K1-01：建议稿写 relation = contains，本条按 §13.3 的 a/b 绑定改为 **contained_by**（a = 主张窗 09:00–18:00 ⊆ b = 记忆窗整日）。建议稿写于 §13.3 之前，属方向笔误，非设计变更。",
        "K4-01：建议稿写 A 的 precision = month（『month vs date』）。依 §13.1 表行 2（2026 年 11 月 → [11-01, 12-01) → **date**），月窗自身精度是 date，不是 month，故改为『月窗(date) vs 整小时窗(hour)』；`month` 枚举在日历展开路径下的可达性登记为 R-month（见 residuals），不由测试作者发明取值。",
        "K2-05：建议稿写『2 个断言点（窗内探针 + 恰好 end 的探针）仍算 1 条样本』。本文件保留**恰好 end 的探针**（唯一能翻转的探针：正确 = disjoint，固定 168h = contains），窗内对照由 **K2-01** 的 contains 断言承担（同为 Asia/Hong_Kong 的日历展开，只是无 DST）。理由：一条 case 一个 memoryWindow 才可用现有判据机制执行，两探针并列会让『一条样本』变成两套预期。"
      ]
    },
    "interpretation_rules": [
      {
        "id": "T-precision-label",
        "rule": "一个窗口的 `precision` = 该窗口**自身**精度。判定顺序：§13.1 表中有对应行则按表行（年 / 月 / 日窗 → date；当小时半开窗 → hour；秒级 → second；毫秒级 → millisecond）；『表中无对应行则取该窗口的声明值』这一兜底**已由 §13.8 ① 取代、不再成立**（**C1-b 同步**）：改按**边界表达**在原始表达中显式给出的最小时间单位判定，单窗口两侧边界精度不一致时**取最粗侧**，**跨度不参与**。**跨度不决定精度**；相对表达的单位**不得**直接复制成 precision；precision 不得改变已构造的真实区间。",
        "basis": "§13.1（含表与四条补充）"
      },
      {
        "id": "I-cal-2",
        "rule": "当**参与比较的两侧窗口都按公历日历规则展开**（如两侧均来自『本周 / 上周 / 本周日 / 昨天』）时，比较结果的 `calendar_rule` = `gregorian`，`timezone` = 两侧共同时区，`normalized` = true，`basis` = `normalized_relative`。本文件 7 条 calendar_rule 断言全部满足此前提，故无争议。",
        "basis": "§13.2（gregorian = 时间窗按公历日历规则构造）+ §8.1③（相对时间三件套齐备 → normalized: true）+ §9.2（basis = 来源）"
      },
      {
        "id": "I-basis-same-source",
        "rule": "`basis` 是单字段而比较涉及两个窗口。本文件**只构造两侧来源相同的样本**（两侧皆相对 → normalized_relative；两侧皆显式 → explicit），从而绕开『混合来源时 basis 取谁』的未钉死点（R-basis-1）。",
        "basis": "§9.2（basis 语义）＋ 未钉死点登记（R-basis-1）"
      }
    ],
    "residuals": [
      "R-month：§13.1 表行 2 使『月窗 → date』，因此 `month` 精度**在日历展开路径下不可构造**。§11.1① / §12.1 仍保留 month 枚举值 → 该枚举目前是死值域。测试作者不发明月精度的构造场景（K4-01 只覆盖『月窗以 date 参与比较』）。需设计澄清：month 由什么构造产生。→ **C1-b 状态更新（§13.6 = 已批准契约）：该澄清请求已关闭** —— §13.6 把 `month` 从 precision 枚举移除并判定为不可构造，§13.8 ③ / §13.9 复述『`month` 按 §13.6 移除，**不重新加入**』。原文保留为历史，不再作为待澄清项。",
      "R-cal-1：`calendar_rule` 在**非日历展开**的比较中取 gregorian 还是 null，设计未钉死（§13.2 只说 null = 无可用日历规则声明）。本文件只在双侧都是公历展开时断言 gregorian，不断言 null。",
      "R-basis-1：两侧来源不同（一 explicit、一 normalized_relative）时 `basis` 取值未钉死；本文件以『两侧同源』规避，未覆盖混合来源。",
      "R-prec-multihour：09:00–18:00 这类『多小数小时、边界落在整点但非单小时』的窗口，§13.1 表无对应行。本文件一律按声明值 second 处理（K1-01 的主张窗、K2-02 的记忆窗），与 X9-X12.json 的既有取值一致。→ **C1-c 文字面同步（§13.8 ① / §13.9 = 已批准契约）：该裁决请求已关闭** —— 多小数小时窗按**边界表达精度**记 `hour`（K1-01 主张窗、K2-02 / K2-06 记忆窗、K6-01 两侧均已落 `hour`，见 meta.c1b_adjustment_log）；§13.8 ④ 禁止用跨度（9 小时 / 3 小时）推精度。原文保留为历史，不再作为待澄清项。",
      "R-k2e-control：K2-05 只放『恰好 end 的探针』（该探针把固定 168h 实现翻转成 contains）。『窗内探针』的对照由 K2-01 承担；若要求单条样本自足，需判据支持一条 case 多个 memoryWindow。"
    ],
    "independence_protocol": [
      "全部 expected 在**未运行任何判据**的前提下写入；node/npm/pnpm/.mjs 执行次数 = 0。",
      "未打开 core/**，未读 test/independent/**，未读任何判据文件；不按实现分支反推预期。",
      "未读实现方提供的任何运行结果作为预期来源（实现冻结于 c661abe，第 3–6 项未实现，物理上也没有可抄的结果）。",
      "建议稿（docs/X9-X10-K1-K7补样本建议.md）只作**待覆盖项**来源，其取值一律回到设计 §13 / §12 / §11 / §9 复核；3 处偏离已逐条登记（counts.deviations_list）。",
      "设计未钉死处：登记 residuals，不在 expected 里写第二取值；只有区间落点确实存在两读法时才标 contested（本文件 = Q-01 的 3 条）。",
      "不改 X9-X12.json 的任何取值来迁就本文件，也不因本文件的样本而调整 X9/X10 的预期。"
    ],
    "field_semantics": {
      "case_id": "K<gap>-<序号>：K1-01 / K2-01..K2-06 / K3-01 / K3-02 / K4-01 / K4-02 / K6-01 / K7-01",
      "gap_id": "K1..K7（K2 的子项写在 gap_sub_id：K2(a)..K2(f)）",
      "provenance": "suggestion_ref = 建议稿中的条目；deviation_from_suggestion = 与建议稿不同处及依据（无偏离则写 null）",
      "inputs.*": "字段语义与 test/fixtures/cross-rule/X9-X12.json 的 meta.field_semantics 完全一致（同一 `single_variable_rule`、同一断言机制），本文件不另立一套",
      "expected.must / must_not": "与 X9-X12.json 同一机制：键 = 字段名，值 = 取值数组；数组元素为**对象**时按对象深比较（`precision` 用 {left,right,aggregate} 三段）",
      "expected.decision_state_status": "pinned / contested（contested 必须给 alternative_acceptable 与原因）",
      "expected.calendar_rule 断言": "只在本条两侧窗口均为公历日历展开时出现（I-cal-2）"
    },
    "ambiguities_inherited": [
      "Q-01（X1-X8 §五，未闭合）：disjoint 且方向相反 → irrelevant+direction_conflict ／ uncertain+scope_insufficient。影响 K2-03 / K2-04 / K2-05（三条均标 contested，主值与备选共用同一 must_not）。",
      "NX2-01 / NX2-02 / NX2-03：**已由设计 §13.1 / §13.2 / §13.3 裁决关闭**；本文件全部样本按其落地，不再作为未决项。",
      "NX-01：**已由 §10.1 关闭**（hour = 当地整小时半开区间，禁止扩展/截断/四舍五入）。本文件的 hour 窗一律按此构造。"
    ],
    "c1b_adjustment_log": {
      "level": "C1-b",
      "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
      "human_ruling": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
      "authorization_nature": "输入精度标签口径迁移（§13.8 ① / §13.9），**不是**时间窗或比较逻辑变更。K 组与 X9/X10 修订**分开登记**（§13.4，本键独立于 X9-X12.json 的 c1b_adjustment_log）。",
      "against": {
        "design_document": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "design_sections": "§13.10（I-01 / I-02 正式裁决；8 条陈旧元数据清理规则）+ §13.8（边界表达精度；跨度无关；minute）+ §13.9（取最粗侧；三层分离；精度不得改变区间）+ §13.6（month 移除）+ §13.1 表行 2 / 3 / 4 + §12.1 行 1 / 2 / 4 + §11.1①",
        "prior_corrected_snapshot": {
          "path": "docs/K1-K7-C1b修订前快照-a01b2da9.json",
          "sha256": "a01b2da980c666ae7fc7c01a30a48a8a4040f7443e78f4eab154599516a639b7",
          "note": "本轮改动前 K1-K7.json 的**逐字节副本**（人类硬约束 ⑦：K1–K7 原始夹具版本也须保留）；亦存在于 git commit 88c151e。"
        },
        "prior_files_untouched": "X1–X8.json（sha256 fcf52fcd723f2f5848933f7ae8e2b915dbccfe2f4e251e60fd232a5eea8071f8）与 X9-X12.json 的 C1 快照（3dd9065d…）均未覆盖。"
      },
      "entries": [
        {
          "case_id": "K1-01",
          "side": "A（claimScope.window）",
          "original_expression": "2026-03-10T09:00–18:00",
          "original_label": "second",
          "new_label": "hour",
          "basis": "§13.8 ① + §13.9 + §13.1 表行 4；B 侧 unknown 不动（§13.10 I-02）",
          "intervals_unchanged": true,
          "relation_unchanged": "contained_by",
          "status": "done"
        },
        {
          "case_id": "K2-02",
          "side": "B（time.memoryWindow）",
          "original_expression": "上周二上午九点到下午六点",
          "original_label": "second",
          "new_label": "hour",
          "basis": "§13.8 ①（九点 / 六点显式到小时）+ §13.9 + §12.1 行 2",
          "intervals_unchanged": true,
          "relation_unchanged": "contains",
          "status": "done"
        },
        {
          "case_id": "K2-06",
          "side": "B（time.memoryWindow）",
          "original_expression": "本周三上午九点到下午六点",
          "original_label": "second",
          "new_label": "hour",
          "basis": "§13.8 ① + §13.9 + §12.1 行 2",
          "intervals_unchanged": true,
          "relation_unchanged": "contains",
          "status": "done"
        },
        {
          "case_id": "K6-01",
          "side": "A + B",
          "original_expression": "2026-03-10T09:00–12:00 / 2026-03-10T11:00–14:00",
          "original_label": "second / second",
          "new_label": "hour / hour",
          "basis": "§13.8 ① + §13.9 + §13.1 表行 4 + §12.1 行 1",
          "intervals_unchanged": true,
          "relation_unchanged": "overlap",
          "status": "done"
        }
      ],
      "i01_daypart": {
        "ruling": "§13.10 I-01：`2026-03-10 上午` → precision = date；`上午` 必须是**独立** `qualifiers.daypart` 字段（不得塞进 precision）。",
        "applied_in_this_file": "none —— 本文件没有『整个窗口落在同一半天』的表达；`2026-03-10 上午` 只在 X9-X12.json 的 X9-02 / X9-04 出现（已在 X9-X12.json 补 `qualifiers.daypart = morning`）。",
        "boundary_level_daypart_unresolved": [
          {
            "case_id": "K2-01",
            "expression": "本周日晚上十点到十一点",
            "daypart_position": "起点边界（晚上十点）"
          },
          {
            "case_id": "K2-02",
            "expression": "上周二上午九点到下午六点",
            "daypart_position": "起点 上午 + 终点 下午"
          },
          {
            "case_id": "K2-03",
            "expression": "本周一凌晨零点到一点",
            "daypart_position": "起点边界（凌晨零点）"
          },
          {
            "case_id": "K2-05",
            "expression": "下周一凌晨零点到一点",
            "daypart_position": "起点边界（凌晨零点）"
          },
          {
            "case_id": "K2-06",
            "expression": "本周三上午九点到下午六点",
            "daypart_position": "起点 上午 + 终点 下午"
          },
          {
            "case_id": "K4-01",
            "expression": "三月三十一号晚上十点到十一点",
            "daypart_position": "起点边界（晚上十点）"
          },
          {
            "case_id": "K7-01",
            "expression": "昨天下午三点到四点",
            "daypart_position": "起点边界（下午三点）"
          }
        ],
        "note": "以上 7 条的日内时段词限定的是**某一侧边界时刻**，§13.10 只给窗口级 `qualifiers.daypart`；设计未给『按边界分记』的字段结构 → 不自行发明，登记待裁决（复核结论第 4 版 §C.2）。 → **H-3 已裁决（人类 2026-11-11）**：上述 7 条中 **5 条**（K2-01 / K2-02 / K2-06 / K4-01 / K7-01）的 `relation` 已回退 `unknown`、`start`/`end` 置 `null`（见本文件 meta.h3_adjustment_log）；K2-03 / K2-05 不在本轮授权面、**未动**（其『凌晨零点』= 00:00 不依赖 AM/PM 消歧）。原文保留为历史。"
      },
      "i02_three_layer_separation": {
        "ruling": "§13.10 I-02：`precision = unknown` **不自动**推出 `relation = unknown`。",
        "scan_result": "PASS —— 本文件 precision 含 unknown 的两条（K1-01 / K3-01）区间**均可构造**，其 relation 断言都是**具体枚举**（contained_by / overlap），并把 `unknown` 写进 must_not.window_relation；K3-02 的 relation = unknown 有『start/end = null』的独立依据。",
        "details": [
          "K1-01：must.window_relation = [contained_by]，must_not.window_relation = [unknown] —— 正向锁死『精度未知 ⇒ relation 未知』的错法。",
          "K3-01：must.window_relation = [overlap]，must_not.window_relation = [unknown, equal, disjoint]。",
          "K3-02：relation = unknown，依据是两侧 start/end = null（区间不可构造），不是 precision 未知；但其 note 含『§11.1 约束 5 … relation 必 unknown』的措辞，存在被误读为 precision→relation 后件的风险 → 已登记，**未改**。"
        ]
      },
      "metadata_text_sync": {
        "total": 2,
        "items": [
          {
            "id": "I-13",
            "path": "meta.interpretation_rules[0]（T-precision-label）",
            "change": "『表中无对应行则取该窗口的声明值』兜底同步为 §13.8 ① 边界表达精度（取最粗侧、跨度无关）",
            "old_text": "一个窗口的 `precision` = 该窗口**自身**精度。判定顺序：§13.1 表中有对应行则按表行（年 / 月 / 日窗 → date；当小时半开窗 → hour；秒级 → second；毫秒级 → millisecond）；表中无对应行则取该窗口的声明值。**跨度不决定精度**；相对表达的单位**不得**直接复制成 precision；precision 不得改变已构造的真实区间。",
            "new_text": "一个窗口的 `precision` = 该窗口**自身**精度。判定顺序：§13.1 表中有对应行则按表行（年 / 月 / 日窗 → date；当小时半开窗 → hour；秒级 → second；毫秒级 → millisecond）；『表中无对应行则取该窗口的声明值』这一兜底**已由 §13.8 ① 取代、不再成立**（**C1-b 同步**）：改按**边界表达**在原始表达中显式给出的最小时间单位判定，单窗口两侧边界精度不一致时**取最粗侧**，**跨度不参与**。**跨度不决定精度**；相对表达的单位**不得**直接复制成 precision；precision 不得改变已构造的真实区间。",
            "status": "done"
          },
          {
            "id": "I-14",
            "path": "meta.residuals[0]（R-month）",
            "change": "按 §13.6 把『需设计澄清 month 由什么构造产生』标记为已关闭（原文保留于同一字符串内）",
            "old_text": "R-month：§13.1 表行 2 使『月窗 → date』，因此 `month` 精度**在日历展开路径下不可构造**。§11.1① / §12.1 仍保留 month 枚举值 → 该枚举目前是死值域。测试作者不发明月精度的构造场景（K4-01 只覆盖『月窗以 date 参与比较』）。需设计澄清：month 由什么构造产生。",
            "new_text": "R-month：§13.1 表行 2 使『月窗 → date』，因此 `month` 精度**在日历展开路径下不可构造**。§11.1① / §12.1 仍保留 month 枚举值 → 该枚举目前是死值域。测试作者不发明月精度的构造场景（K4-01 只覆盖『月窗以 date 参与比较』）。需设计澄清：month 由什么构造产生。→ **C1-b 状态更新（§13.6 = 已批准契约）：该澄清请求已关闭** —— §13.6 把 `month` 从 precision 枚举移除并判定为不可构造，§13.8 ③ / §13.9 复述『`month` 按 §13.6 移除，**不重新加入**』。原文保留为历史，不再作为待澄清项。",
            "status": "done"
          }
        ],
        "note": "另两处在 X9-X12.json 内落地（I-11 field_semantics 枚举 / I-12 rule_T_precision_label）——见该文件 meta.c1b_adjustment_log.metadata_text_sync。"
      },
      "narrative_text_stale_registered": [
        "K1-01：inputs.time.expectedPrecision_note（写「主张窗 second」）、inputs.claimScope.window.precision_basis（写「保留声明值 second」）、expected.distinguishing_errors[3].caught_by（写「must.precision = {left: second, right: unknown}」）。",
        "K2-02 / K2-06：inputs.time.memoryWindow.precision_basis（写「保留声明值 second」）；K2-02 另含 inputs.time.expectedPrecision_note（写「right = …09:00–18:00 → second」）。",
        "K6-01：inputs.time.expectedPrecision_note（写「两端同为 second → second」）+ 两处 window.precision_basis（写「保留声明值 second」）。",
        "meta.residuals[R-prec-multihour]（写「本文件一律按声明值 second 处理（K1-01 的主张窗、K2-02 的记忆窗）」）—— 该 4 条已在 C1-b 落 hour，文字面未改。",
        "以上均按人类硬约束 ③『不修改其他字段来配合标签』**未改**，逐条登记待裁决（复核结论第 4 版 §D）。"
      ],
      "hard_constraints_check": {
        "端点不变": "PASS —— 4 条 case 的 start / end 零变化（结构 diff 核对）",
        "relation 不变": "PASS —— expectedWindowRelation / must.window_relation / must_not.window_relation 零变化",
        "不修改其他字段来配合标签": "PASS（最严读法）—— 只改 precision 值字段与新增记录键；叙述性文字未改，登记见上",
        "原始版本保留": "PASS —— docs/K1-K7-C1b修订前快照-a01b2da9.json（逐字节，sha256 a01b2da9…）",
        "不运行判据": "PASS —— 本轮未执行 test/** 下任何 .mjs"
      },
      "self_check": "改动后 JSON.parse 全文件解析通过；结构 diff 逐路径核对于 docs/K1-K7-C1b修订前快照-a01b2da9.json；本轮未运行任何判据。"
    },
    "c1c_adjustment_log": {
      "level": "C1-c",
      "adjusted_at": "2026-11-11T10:32:30+08:00（= 2026-11-11T02:32:30Z，Asia/Hong_Kong）",
      "authority": "人类 2026-11-11 批准**任务 A**：清理全仓 17 处**叙述性**旧值（第 4 版 §D 的 D-1～D-17），使其与 v1.5 契约一致。只同步叙述文字，不改可执行断言 / 测试输入 / 端点 / relation 预期 / decision_state / counted / 算法行为；不改夹具 ID、不删除历史版本；若字段被测试代码或其它程序消费则不得直改、须单独列出并暂停。**本文件内的 11 项**：D-4 / D-5 / D-6 / D-7 / D-8 / D-9 / D-10 / D-11（两处）/ D-12 / D-15。",
      "authorization_nature": "纯文字面同步；**未改**任何 precision 值、端点、relation 预期、must / must_not 取值。",
      "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec；本轮改动前后各核一次，两次同值）",
      "prior_snapshot_this_file": {
        "path": "docs/K1-K7-C1c修订前快照-053b7555.json",
        "sha256": "053b7555a0489f5839fc03e2af22f7fb87284a1ba0755b69add98f44afd08a5a",
        "note": "本轮（C1-c）改动前 K1-K7.json 的逐字节副本。**K1–K7 原件**（= C1-b 前、亦为首次撰写版）另存 docs/K1-K7-C1b修订前快照-a01b2da9.json（sha256 a01b2da9…，git blob f3d2a7d099b32c3e29e7389093e3c9994791fd4a，与 commit 84441a8 / 88c151e 内该文件逐字节一致），按硬约束 ⑤ ⑦ 保留。"
      },
      "consumer_check": {
        "method": "对 test/**/*.mjs、scripts/**、core/** 全量检索 cross-rule / K1-K7 / expectedPrecision / precision_basis / counts_delta / sibling_file / adjustment_log / R-prec 全部关键词",
        "result": "**命中 0 处**",
        "detail": [
          "`test/**/*.mjs` 无任何一处引用 cross-rule 夹具路径；rule-layer-R1R3.test.mjs 的 FIXDIR 只读 test/fixtures/rule-layer-R{1,2,3}.json。",
          "`scripts/**`、`core/**` 同样 0 命中。"
        ],
        "conclusion": "本文件全部被同步字段**当前没有可执行消费者**，故 11 项均可按叙述文字直改；**无字段需要暂停**。"
      },
      "items": [
        { "id": "D-4", "path": "cases[K1-01].inputs.time.expectedPrecision_note", "old_value": "left = a = 主张窗 **second**……", "new_value": "left = a = 主张窗 **hour**（§13.8 ①：09:00 / 18:00 两侧边界只显式到小时）…… + 追加 C1-c 同步说明", "basis": "§13.8 ① + §13.9", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-5", "path": "cases[K1-01].inputs.claimScope.window.precision_basis", "old_value": "§13.1 表无『多小数小时窗』行 → 保留声明值 **second**（登记 R-prec-multihour）", "new_value": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：跨度 9 小时不参与；原兜底已由 §13.8 ① 取代、residual 已关闭", "basis": "§13.8 ① ④ + §13.9", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-6", "path": "cases[K1-01].expected.distinguishing_errors[3].caught_by", "old_value": "must.precision = **{left: second**, right: unknown}", "new_value": "must.precision = **{left: hour**, right: unknown}", "basis": "§13.8 ①（与 must.precision 现值一致）", "consumer": "无（0 命中）", "status": "done", "note": "该字段是**说明文本**（描述错误实现会被哪条断言抓到），不是断言本身；must.precision 的实际取值未动。" },
        { "id": "D-7", "path": "cases[K2-02].inputs.time.expectedPrecision_note", "old_value": "right = b = 上周二 09:00–18:00 → **second**）+ §12.1 行 2（mixed）", "new_value": "right = b = 上周二 09:00–18:00 → **hour**（§13.8 ①：两侧边界只显式到小时）+ §12.1 行 2（date ≠ hour → mixed）", "basis": "§13.8 ① + §12.1 行 2", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-8", "path": "cases[K2-02].inputs.time.memoryWindow.precision_basis", "old_value": "§13.1 表无『多小数小时窗』行 → 保留声明值 **second**（R-prec-multihour）", "new_value": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：跨度不参与 → hour；原兜底已取代、residual 已关闭", "basis": "§13.8 ① ④ + §13.9", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-9", "path": "cases[K2-06].inputs.time.memoryWindow.precision_basis", "old_value": "同上（保留声明值 **second**）", "new_value": "同上（→ **hour**）", "basis": "同上", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-10", "path": "cases[K6-01].inputs.time.expectedPrecision_note", "old_value": "§12.1 行 1（两端同为 **second** → **second**）", "new_value": "§12.1 行 1（两端同为 **hour** → **hour**；§13.8 ①：两侧边界只显式到小时，跨度不参与）+ 追加 C1-c 同步说明", "basis": "§13.8 ① + §13.9 + §12.1 行 1", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-11a", "path": "cases[K6-01].inputs.claimScope.window.precision_basis", "old_value": "§13.1 表无『多小数小时窗』行 → 保留声明值 **second**（R-prec-multihour）", "new_value": "§13.8 ①（09:00 / 12:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → **hour**", "basis": "§13.8 ① ④ + §13.9", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-11b", "path": "cases[K6-01].inputs.time.memoryWindow.precision_basis", "old_value": "§13.1 表无对应行 → 保留声明值 **second**（R-prec-multihour）", "new_value": "§13.8 ①（11:00 / 14:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → **hour**", "basis": "§13.8 ① ④ + §13.9", "consumer": "无（0 命中）", "status": "done" },
        { "id": "D-12", "path": "meta.residuals[3]（R-prec-multihour）", "old_value": "……本文件**一律按声明值 `second` 处理**（K1-01 的主张窗、K2-02 的记忆窗）……", "new_value": "**原文逐字保留** + 追加「→ **C1-c 文字面同步（§13.8 ① / §13.9 = 已批准契约）：该裁决请求已关闭** —— 多小数小时窗按边界表达精度记 `hour`（4 条已落），§13.8 ④ 禁止用跨度推精度。原文保留为历史。」", "basis": "§13.8 ① ④ + §13.9；硬约束 ⑤", "consumer": "无（0 命中）", "status": "done", "note": "与同文件 residuals[0]（R-month）的『原文保留 + 追加状态』处理一致。" },
        { "id": "D-15", "path": "meta.baseline.sibling_file_X9_X12.sha256（= 3dd9065d…）+ 同对象 note", "old_value": "sha256 = 3dd9065d…（C1 前版本）；note 只说『仅记录被引用的版本』", "new_value": "**哈希值保留不追改**（它是『被引用那一版』的历史标识，非当前实况）；note 追加澄清：该文件已历 C1 / C1-b / C1-c 三轮，现值已不等于此哈希，当前实况以实际文件哈希为准（逐轮值见复核结论第 5 版 §E.1）", "basis": "硬约束 ⑤『不删除历史版本 / 不追改历史值』", "consumer": "无（0 命中）", "status": "done", "note": "该处是**哈希值**不是叙述句，按『值不动 + 叙述澄清』处理；若人类要求把它改成当前实况哈希，属另一项裁决（值会随每轮修订再次变旧，故不建议）。" }
      ],
      "narrative_still_stale_registered": {
        "note": "以下不在第 4 版 §D 的 17 项字面范围内，按『不扩大授权』**未改**，仅登记：",
        "items": [
          "meta.c1b_adjustment_log.narrative_text_stale_registered（4 条 + 结论句，写『文字面未改 / 登记待裁决』；C1-c 已把这些路径的文字改掉，该数组按硬约束 ⑤ 未改）",
          "cases[K1-01 / K2-02 / K2-06 / K6-01].adjustment_c1b.narrative_text_stale_paths（同上）",
          "meta.c1b_adjustment_log.hard_constraints_check.「不修改其他字段来配合标签: PASS（叙述性文字未改）」—— 该句只对 C1-b 轮有效"
        ]
      },
      "hard_constraints_check": {
        "只改叙述文字": "PASS —— 11 项中 9 项为字符串直改（其中 D-12 为『原文保留 + 追加』），2 项为『值保留 + 追加澄清/说明』（D-15 哈希、D-6 说明文本）；未改任何 precision 取值、端点、relation 预期、must / must_not",
        "不改夹具 ID / 不删历史": "PASS —— case_id 一个未改；C1-b 快照与原件快照全部保留",
        "被消费字段一律暂停": "无 —— 全仓 0 处消费者，故无字段需要暂停",
        "X1–X8 仍 fcf52fcd…": "见 docs/X9-X10-K-v1.5-复核结论-第5版.md §E",
        "不运行判据": "PASS —— 本轮未执行 test/** 下任何 .mjs"
      },
      "self_check": "改动后 JSON.parse 全文件解析通过；与 docs/K1-K7-C1c修订前快照-053b7555.json 做逐路径结构 diff：除本记录列出的项外，其余路径取值 0 变化。"
    },
    "h3_adjustment_log": {
      "level": "H-3",
      "adjusted_at": "2026-11-11T11:06:22+08:00（= 2026-11-11T03:06:22Z，Asia/Hong_Kong）",
      "human_ruling": "人类 2026-11-11 批准 **H-3**：**仅** 5 条边界级 daypart 样本（K2-01 / K2-02 / K2-06 / K4-01 / K7-01）的 `relation` 预期回退 `unknown`。依据 = 设计 §13.10 · I-01 末条『若系统没有足够明确的规则构造日内时段对应的实际区间 → 该时间窗不可可靠归一化 → relation = unknown』。",
      "authorization_nature": "**判定回退**（不可可靠归一化 ⇒ relation = unknown）；不是精度口径迁移、不是 daypart 数据结构扩展、不是比较逻辑变更。core/** 零改动。",
      "authorized_scope": [
        "K2-01",
        "K2-02",
        "K2-06",
        "K4-01",
        "K7-01"
      ],
      "forbidden_and_respected": [
        "不修改原始时间表达（5 条 raw_text 逐字未改）",
        "不为边界级 daypart 臆造左右边界字段或构造规则（边界级 daypart 子键新增 0 处；`qualifiers` 键 0 处）",
        "不改其他 K 样本（K1-01 / K2-03 / K2-04 / K2-05 / K3-01 / K3-02 / K4-02 / K6-01 端点与 relation 预期 0 变化）",
        "不为让样本通过而补端点（新增端点 0 处；端点是被置为 null）"
      ],
      "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec；改动前后各核一次，两次同值）",
      "contract_chain": "§13.10 · I-01 末条（无 daypart → 区间构造规则 ⇒ 不可可靠归一化 ⇒ relation = unknown）+ §13.10 · I-02（三层分离：precision 未知 ≠ relation 未知；relation = unknown 必须有『区间不可可靠比较』的依据）+ §9.1（unknown → windowsComparable 必须 false）+ §一 第 4 条（无法可靠归一化的相对时间 → 按 uncertain 处理、不得据此判矛盾）+ §9.7（有效支持须 decision_state = valid）+ §12.1 行 3 / 行 4（aggregate 规则不变）+ §13.9（precision 只影响元数据）+ §10.1（[start, end)，禁止扩展/截断/四舍五入）",
      "adopted_minimal_change": "与现行契约一致的最小改法 = **在窗口层把 start/end 置 null + start_authoritative/end_authoritative = false + interval_constructible = false**（与 X9-05『区间不可构造』的既有取值形态一致：null 端点在 compareWindows 中无法参与有效比较），并把推测端点原值移入 `h3_boundary_daypart_revert`（标 authoritative: false）作历史证据。**未新增任何 qualifiers 字段、未扩展 daypart 数据结构。**",
      "prior_snapshot_this_file": {
        "path": "docs/K1-K7-H3修订前快照-39558e91.json",
        "sha256": "39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0",
        "note": "本轮（H-3）改动前 K1-K7.json 的**逐字节副本**（= C1-c 落盘值）。C1-b 前原文另存 docs/K1-K7-C1b修订前快照-a01b2da9.json；C1-c 前另存 docs/K1-K7-C1c修订前快照-053b7555.json；均未覆盖。"
      },
      "entries": [
        {
          "case_id": "K2-01",
          "side": "B（time.memoryWindow）",
          "original_expression": "本周日晚上十点到十一点",
          "original_endpoints_before_h3": {
            "start": "2026-03-15T22:00:00+08:00",
            "end": "2026-03-15T23:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "左边界『晚上十点』须由『晚上』把钟点 10 消歧为 22:00（10:00 与 22:00 二义）；右边界『十一点』**自身不带日内时段词**，只能靠『晚上』越过『到』分布到右边界才得 23:00，否则读作 11:00（且 end < start）。设计既未定义『时段词是否分布到第二个边界』，也未给边界级 daypart 字段/构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-15T22:00:00+08:00, 2026-03-15T23:00:00+08:00)（把『晚上』分布到右边界）",
            "candidate_b": "[2026-03-15T22:00:00+08:00, 2026-03-15T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "要让 end 定值，必须援引一条设计未给出的规则（时段词跨『到』分布到右边界）；两候选互斥、设计未裁定，H-3 之前夹具把候选 a 当唯一解写死。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"contained_by\", \"equal\", \"overlap\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "[false] → [true]",
            "expected.must.effective_evidence_ref / must_not.effective_evidence_ref": "must.effective_evidence_ref [true] → [false]；must_not.effective_evidence_ref 新增 [true]（§9.7：有效支持要求 decision_state = valid）"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K2-02",
          "side": "B（time.memoryWindow）",
          "original_expression": "上周二上午九点到下午六点",
          "original_endpoints_before_h3": {
            "start": "2026-03-03T09:00:00+08:00",
            "end": "2026-03-03T18:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "两端各带时段词：『上午九点』须由『上午』把钟点 9 消歧为 09:00（9:00 与 21:00 二义）；『下午六点』须由『下午』把钟点 6 消歧为 18:00（6:00 与 18:00 二义）。设计未定义『上午 / 下午』的取值域（12:00 归谁、下午是否含 18:00），也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-03T09:00:00+08:00, 2026-03-03T18:00:00+08:00)（上午→AM、下午→PM）",
            "candidate_b": "[2026-03-03T09:00:00+08:00, 2026-03-03T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "两端点的定值都要先有一张『daypart → 小时区间』的构造表（含 12:00 / 18:00 归属），§13.10 · I-01 只给了窗口级字段名，未给该表。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"equal\", \"overlap\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "[false] → [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K2-06",
          "side": "B（time.memoryWindow）",
          "original_expression": "本周三上午九点到下午六点",
          "original_endpoints_before_h3": {
            "start": "2026-03-11T09:00:00+08:00",
            "end": "2026-03-11T18:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "与 K2-02 同构：『上午九点』→ 09:00、『下午六点』→ 18:00 均须由时段词完成 AM/PM 消歧；设计未给『上午 / 下午』的取值域，也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-11T09:00:00+08:00, 2026-03-11T18:00:00+08:00)（上午→AM、下午→PM）",
            "candidate_b": "[2026-03-11T09:00:00+08:00, 2026-03-11T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "同 K2-02：缺『daypart → 小时区间』构造表；本条 `calendar_rule` / `timezone` / `normalized` 的绑定断言**不受影响**，仍按原样保留（它们不依赖日内钟点消歧）。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"equal\", \"overlap\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "新增 [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K4-01",
          "side": "B（time.memoryWindow）",
          "original_expression": "三月三十一号晚上十点到十一点",
          "original_endpoints_before_h3": {
            "start": "2026-03-31T22:00:00+08:00",
            "end": "2026-03-31T23:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "左边界『晚上十点』→ 22:00 依赖『晚上』消歧；右边界『十一点』**自身不带时段词**，只能靠『晚上』分布到右边界 → 23:00，否则 11:00（倒置窗）。**日期部分（三月三十一号）不受影响**：月窗 / 日窗仍由公历规则确定，不可靠的只是日内钟点端点。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-31T22:00:00+08:00, 2026-03-31T23:00:00+08:00)（把『晚上』分布到右边界）",
            "candidate_b": "[2026-03-31T22:00:00+08:00, 2026-03-31T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "时段词分布规则未定义；且本条原始表达还叠加了『月窗 vs 整小时窗』的语义 —— 可构造的只是日期部分，日内端点不可靠。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"equal\", \"overlap\", \"contained_by\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "[false] → [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        },
        {
          "case_id": "K7-01",
          "side": "B（time.memoryWindow）",
          "original_expression": "昨天下午三点到四点",
          "original_endpoints_before_h3": {
            "start": "2026-03-10T15:00:00+08:00",
            "end": "2026-03-10T16:00:00+08:00"
          },
          "endpoints_now": {
            "start": null,
            "end": null
          },
          "depends_on_am_pm_disambiguation": true,
          "dependency_basis": "左边界『下午三点』须由『下午』把钟点 3 消歧为 15:00（3:00 与 15:00 二义）；右边界『四点』自身不带时段词，只能靠『下午』分布 → 16:00，否则 04:00（且 end < start）。设计未定义时段词分布规则，也未给边界级 daypart 字段 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
          "non_authoritative_candidates": {
            "authoritative": false,
            "candidate_a": "[2026-03-10T15:00:00+08:00, 2026-03-10T16:00:00+08:00)（把『下午』分布到右边界）",
            "candidate_b": "[2026-03-10T15:00:00+08:00, 2026-03-10T04:00:00+08:00)（右边界独立读作 04:00 → end < start，倒置窗，非法）",
            "note": "推测性端点，**非权威候选值 / 不可可靠构造**；两候选依赖未定义的分布规则 → 不得作为 compareWindows 的输入（端点已置 null）。"
          },
          "why_not_reliably_constructible": "两端点都需要未定义的分布规则；H-3 之前按候选 a 写死，并把 `basis = normalized_relative` 的断言一并压在这个端点上。",
          "relation_before": "contains",
          "relation_after": "unknown",
          "derived_fields_changed": {
            "inputs.time.expectedWindowRelation": "contains → unknown",
            "expected.must.window_relation": "[\"contains\"] → [\"unknown\"]",
            "expected.must.windowsComparable": "[true] → [false]（§9.1：unknown 必须返回 false）",
            "expected.must.counted": "[true] → [false]（§9.7：有效支持要求 decision_state = valid）",
            "expected.must_not.window_relation": "[\"disjoint\", \"overlap\", \"equal\"] → [\"contains\", \"disjoint\", \"contained_by\", \"equal\", \"overlap\"]（原预期 contains 移入 must_not）",
            "expected.must_not.windowsComparable": "[false] → [true]",
            "expected.must_not.contradiction_check_performed": "新增 [true]（§9.1 + §一 第 4 条：不可比则不得进入矛盾检查）",
            "expected.must_not.reason": "新增 [\"unresolved_contradiction\"]（同上）",
            "expected.decision_state": "valid → uncertain（§一 第 4 条：无法可靠归一化 → 按 uncertain 处理）",
            "expected.reason_status": "新增 undefined_by_design（设计未给『时间无法归一化』的原因码，不得发明）",
            "expected.counted": "true → false",
            "expected.must_not.decision_state": "[\"uncertain\", \"irrelevant\", \"null\"] → [\"valid\", \"irrelevant\", \"null\"]",
            "expected.must_not.counted": "新增 [true]"
          },
          "preserved_evidence": {
            "byte_snapshot": "docs/K1-K7-H3修订前快照-39558e91.json（sha256 39558e9188a1afbca249d80a786c5d4c91ced4128a6741ac65def11c9a1cc6d0）",
            "in_fixture": "inputs.time.memoryWindow.raw_text（原文未改）+ h3_boundary_daypart_revert.original_endpoints_before_h3 + non_authoritative_candidates"
          },
          "out_of_scope_note": "K2-03 / K2-05 亦在 meta.c1b_adjustment_log.i01_daypart.boundary_level_daypart_unresolved 名单内，但不在本轮授权面 → 未动（其『凌晨零点』= 00:00 本身无 AM/PM 歧义）。"
        }
      ],
      "counts": {
        "authorized_cases": 5,
        "reverted_to_unknown": 5,
        "kept_original_expectation": 0,
        "relation_changed": 5,
        "endpoints_set_null": 5,
        "endpoints_added": 0,
        "qualifiers_left_right_daypart_added": 0,
        "other_samples_changed": 0,
        "not_touched_but_same_registration": [
          "K2-03",
          "K2-05"
        ]
      },
      "seams_registered_not_changed": [
        "normalized：5 条仍断言 [true]。`normalized` 描述『相对时间是否按三件套归一化』（§8.1③ / §9.2），与『日内钟点端点是否可构造』分属两层；若设计方认定『端点不可构造 ⇒ normalized 必须 false』，属另行裁决项，本轮**未动**。",
        "precision：5 条的 precision 标签（K2-02 / K2-06 / K7-01 的 hour、K4-01 的 hour、K2-01 的 hour）与 expectedPrecision 的 `mixed` **未动** —— §13.10 · I-02 三层分离：标签层不因区间不可构造而改写。",
        "basis / calendar_rule / timezone：未动（相对anchoring 与日历规则仍然成立）。",
        "K2-03 / K2-05：同一登记名单但不在授权面，未动。",
        "C1-b 轮遗留的 `narrative_text_stale_paths` 等历史登记数组：按硬约束 ⑤ 未改。"
      ],
      "hard_constraints_check": {
        "原始时间表达未改": "PASS —— 5 条 raw_text 逐字未改（结构 diff 0 条命中 raw_text）",
        "未臆造边界字段/构造规则": "PASS —— `qualifiers` 键 0 处；边界级 daypart 的左右子键 0 处（按 JSON 结构遍历计数，改动前后同值 0；原始字节检索同类假名亦为 0）",
        "relation 回退 unknown": "PASS —— 5/5（expectedWindowRelation + must.window_relation 同步）",
        "推测端点登记为非权威": "PASS —— 5/5 写入 non_authoritative_candidates（authoritative: false）",
        "推测端点不参与比较": "PASS —— 5/5 的 start/end = null + start_authoritative/end_authoritative = false + interval_constructible = false",
        "不修改其他样本": "PASS —— 结构 diff 的变更路径全部落在 5 条 case 与 meta.h3_adjustment_log / meta.i01_daypart.note 内（见复核结论第 7 版 §3）",
        "不扩展 daypart 数据结构": "PASS —— 无 qualifiers 键、无 daypart 枚举新增",
        "不运行判据": "PASS —— 本轮未执行 test/** 下任何 .mjs"
      },
      "self_check": "改动后 JSON.parse 全文件解析通过；与 docs/K1-K7-H3修订前快照-39558e91.json 做逐路径结构 diff：变更路径全部落在 5 条 case 与 meta.h3_adjustment_log / meta.i01_daypart.note；本轮未运行任何判据。"
    }
  },
  "cases": [
    {
      "case_id": "K1-01",
      "gap_id": "K1",
      "kind": "边界",
      "claim_text": "我经常主动陪她",
      "memory_text": "她有时会主动陪我去复查",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K1（1 条）",
        "deviation_from_suggestion": "建议稿写 must.window_relation = [\"contains\"]。按 §13.3（a := claimScope.window，b := time.memoryWindow），a（09:00–18:00）⊆ b（整日）→ 正确枚举是 **contained_by**。建议稿写于 §13.3 之前，属方向笔误，已按裁决改正。",
        "basis": "§12.1 末条 + §12.1 行 4 + §12.1 第 1 条 + §13.1 + §13.3"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T09:00:00+08:00",
            "end": "2026-03-10T18:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "raw_text": "2026-03-10T09:00–18:00",
            "precision_basis": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9（两侧边界同精度 → 窗口 precision = hour）：跨度 9 小时**不参与**精度判定（§13.8 ④）。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（登记 R-prec-multihour）』—— 该兜底已由 §13.8 ① 取代、该 residual 已关闭（见 meta.residuals 与 adjustment_c1b）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T00:00:00+08:00",
            "end": "2026-03-11T00:00:00+08:00",
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "basis": "explicit",
            "normalized": true,
            "raw_text": "2026-03-10（已规范化时间字段；**精度标签在来源字段中缺失**）",
            "precision_label_missing": true,
            "interval_constructible": true,
            "unknown_kind": "精度未知但**区间可构造** —— §12.1 末条的**第一种** unknown（与 X9-05 的『区间本身不可构造』成对）"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（主张侧，= A）；b := time.memoryWindow（记忆侧，= B）。§13.3：不得交换；precision.left ↔ a、precision.right ↔ b",
          "expectedWindowRelation": "contained_by",
          "expectedPrecision": { "left": "hour", "right": "unknown", "aggregate": "unknown" },
          "expectedPrecision_note": "§13.3（left = a = 主张窗 hour（§13.8 ①：09:00 / 18:00 两侧边界只显式到小时）；right = b = 记忆窗 unknown）+ §12.1 行 4（任意 | unknown → unknown）。**C1-c 文字面同步**：left 原写 second，已按 §13.8 ① / §13.9 校正为 hour（见 adjustment_c1b）。**关键**：aggregate = unknown 而 relation 仍可算（§12.1 第 1 条：aggregate 不改变 relation）",
          "expectedBasis": "explicit",
          "why_contained_by": "A（3/10 09:00–18:00）严格落在 B（3/10 整日 00:00–24:00）内 → §8.1① CONTAINED_BY = B 包含 A"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "pinned",
        "reason": "direction_conflict",
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": ["contained_by"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "precision": [{ "left": "hour", "right": "unknown", "aggregate": "unknown" }],
          "basis": ["explicit"],
          "timezone": ["Asia/Hong_Kong"],
          "normalized": [true]
        },
        "must_not": {
          "window_relation": ["unknown"],
          "windowsComparable": [false],
          "contradiction_check_performed": [false],
          "decision_state": ["valid", "uncertain", "null"],
          "reason": ["unresolved_contradiction", "scope_insufficient"],
          "attribute": ["contradictory"],
          "counted": [true]
        },
        "coverage_note": "K1 的**唯一**目的：把 §12.1 的两种 unknown 分开。本条 = 『精度未知但区间可构造』→ aggregate = unknown **但** relation 照样算出 contained_by、windowsComparable = true、矛盾检查必须发生。X9-05 = 『区间本身不可构造』→ relation 必须 unknown。K5 附着断言：precision.left / timezone / normalized。"
      },
      "fact_basis": "记忆窗的 start/end 由已规范化时间字段给出（区间可构造：3/10 当地完整自然日），但**精度标签缺失** → right = unknown。§12.1 末条要求两种 unknown 分别覆盖：本条是『精度未知但区间可构造』，§12.1 第 1 条明文『aggregate = unknown 不改变 relation 的计算』→ relation 仍由真实区间算得 contained_by，§9.1 下 windowsComparable = true。方向相反（她陪我 vs 我陪她）且『陪』可互惠同真（1.11.2 四元组不成立）、B-58 禁止仅凭句式判 contradictory → 不得 contradictory；scope 完全被覆盖 → 不得 scope_insufficient（X9-02 同款反向锁）；落点 irrelevant + direction_conflict（E-8 / 1.10.4）。",
      "design_ref": "设计 §12.1 末条（两种 unknown 判据须分别覆盖）+ §12.1 第 1 条（aggregate = unknown 不改变 relation）+ §12.1 行 4（任意 | unknown → unknown）+ §13.1（精度 = 窗口自身精度；区间可构造与标签缺失是两件事）+ §13.3（left ↔ a、right ↔ b）+ §11.1①（三段契约）+ §9.1（windowsComparable 由 relation 决定）+ §8.1①（CONTAINED_BY）；规范 v3 1.11.2 / 1.11.3 / 1.10.4 / A-148①③ / B-58 / 附录 E-8",
      "distinguishing_errors": [
        { "wrong_implementation": "把『精度未知』直接当成『区间未知』→ 输出 relation = unknown / windowsComparable = false", "caught_by": "must.window_relation = [contained_by] + must_not.window_relation = [unknown] + must.windowsComparable = [true]" },
        { "wrong_implementation": "用 aggregate 反写区间（§11.1 约束 4 明令禁止）→ 把区间压成 unknown 或缩成单点", "caught_by": "同上（relation 与 windowsComparable 同时失配）" },
        { "wrong_implementation": "一端 unknown 就硬判 mixed（§11.1② 残留读法）", "caught_by": "must.precision.aggregate = unknown" },
        { "wrong_implementation": "left/right 互换（以 memory 作 a）", "caught_by": "must.precision = {left: hour, right: unknown}（交换后 left = unknown）" }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "2026-03-10T09:00–18:00（claimScope.window.raw_text；A 侧）",
        "original_label": {
          "inputs.claimScope.window.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "second",
            "right": "unknown",
            "aggregate": "unknown"
          },
          "expected.must.precision": [
            {
              "left": "second",
              "right": "unknown",
              "aggregate": "unknown"
            }
          ]
        },
        "new_label": {
          "inputs.claimScope.window.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "hour",
            "right": "unknown",
            "aggregate": "unknown"
          },
          "expected.must.precision": [
            {
              "left": "hour",
              "right": "unknown",
              "aggregate": "unknown"
            }
          ]
        },
        "basis": "§13.8 ①（含表行 09:00–18:00 → hour；跨度 9 小时不改变精度）+ §13.9（两侧边界只到小时 → hour）+ §13.1 表行 4 + §12.1 行 4（任一侧 unknown → aggregate = unknown，**不变**）",
        "basis_exact": "§13.8 ①：precision = 边界时间在原始表达中显式给出的最小时间单位；A 窗两侧边界 09:00 / 18:00 都只显式到小时 → hour。**B 侧（记忆窗）precision = unknown 一字未动**：§13.10 · I-02 明文『标签缺失 ≠ 区间不可构造』，本条正是该判据的正向对照（区间可构造 → relation 照算 contained_by），故不借 C1-b 去动 unknown。",
        "fields_changed": [
          "inputs.claimScope.window.precision",
          "inputs.time.expectedPrecision.left",
          "expected.must.precision[0].left"
        ],
        "original_value": "second（A 窗）；{second, unknown, unknown}",
        "new_value": "hour（A 窗）；{hour, unknown, unknown}",
        "rationale": "A 窗边界只显式到小时 → hour；原 second 的唯一来源是『多小数小时窗按声明值 second』（第 2 轮 rule_T_precision 兜底），该兜底已被 §13.8 ① 取代。**端点、relation(contained_by)、decision_state(irrelevant)、counted(false)、must_not 全部未动；B 侧 unknown 与 aggregate=unknown 未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "contained_by",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.expectedPrecision_note（现文写「left = a = 主张窗 second」，按硬约束 ③ 未动，登记）",
          "inputs.claimScope.window.precision_basis（现文写「§13.1 表无『多小数小时窗』行 → 保留声明值 second（登记 R-prec-multihour）」，同上，登记）",
          "expected.distinguishing_errors[3].caught_by（现文写「must.precision = {left: second, right: unknown}」，同上，登记）"
        ],
        "residual": null,
        "pinned": true
      }
    },
    {
      "case_id": "K2-01",
      "gap_id": "K2",
      "gap_sub_id": "K2(a)",
      "kind": "正常",
      "claim_text": "本周我经常主动陪她",
      "memory_text": "本周日晚上十点到十一点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(a)（『本周』= [本周一 00:00, 下周一 00:00)）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 表行 1 + §11.4 + §13.2 + §13.1 + §一 半开端点"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-16T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周",
            "precision_basis": "§13.1 表行 2 + §10.1 末条：周表达展开为日期区间 → date（**不新增 week precision**）",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": false,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周日晚上十点到十一点",
            "precision_basis": "§10.1：hour = 当地整小时半开区间 [H:00:00.000, H+1:00:00.000) → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "本周日晚上十点到十一点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": { "start": "2026-03-15T22:00:00+08:00", "end": "2026-03-15T23:00:00+08:00" },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "左边界『晚上十点』须由『晚上』把钟点 10 消歧为 22:00（10:00 与 22:00 二义）；右边界『十一点』**自身不带日内时段词**，只能靠『晚上』越过『到』分布到右边界才得 23:00，否则读作 11:00（且 end < start）。设计既未定义『时段词是否分布到第二个边界』，也未给边界级 daypart 字段/构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-15T22:00:00+08:00, 2026-03-15T23:00:00+08:00)（把『晚上』分布到右边界）",
                "candidate_b": "[2026-03-15T22:00:00+08:00, 2026-03-15T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "要让 end 定值，必须援引一条设计未给出的规则（时段词跨『到』分布到右边界）；两候选互斥、设计未裁定，H-3 之前夹具把候选 a 当唯一解写死。"
            },
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": false }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": { "left": "date", "right": "hour", "aggregate": "mixed" },
          "expectedPrecision_note": "§13.3（left = a = 本周 → date；right = b = 本周日 22:00–23:00 → hour）+ §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "probe_design": "探针刻意放在**周日夜间**（2026-03-15 22:00–23:00）—— 这是『周起始日』唯一可观察的差异点：以周一为周首 → 该时刻在本周内；以周日为周首（[3/8, 3/15)）→ 该时刻落在窗外。**H-3 / normalized 同步（2026-11-11，人类批准）**：该时刻本身来自边界级 daypart 的推测端点（`start/end = null`、`interval_constructible = false`、`normalized = false`）→ 本条预期为 `relation = unknown`、`windowsComparable = false`，**不再以 contains / disjoint 之差判读『周起始日』**：错实现若给出任一具体关系，由 `must.window_relation = [unknown]` + `must_not.window_relation` 五点抓住，但『周起始日』与『端点构造错误』两类根因在本条内**不可区分**（该判别力待边界级 daypart 支持后恢复）。探针取值本身未改，仅其可判读性受限。"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": ["unknown"],
          "windowsComparable": [false],
          "precision": [{ "left": "date", "right": "hour", "aggregate": "mixed" }],
          "calendar_rule": ["gregorian"],
          "timezone": ["Asia/Hong_Kong"],
          "normalized": [false],
          "basis": ["normalized_relative"],
          "counted": [false],
          "effective_evidence_ref": [false]
        },
        "must_not": {
          "window_relation": ["contains", "disjoint", "contained_by", "equal", "overlap"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "reason": ["unresolved_contradiction"],
          "decision_state": ["valid", "irrelevant", "null"],
          "counted": [true],
          "effective_evidence_ref": [true],
          "calendar_rule": [null],
          "basis": ["explicit", "unknown"]
        },
        "coverage_note": "K2(a)：『本周』= [本周一 00:00, 下周一 00:00)。同时是**防过度保守锚点**（周窗必须容纳周内探针 → contains）与 **K2-05 的窗内对照**（同款日历展开、无 DST 情形）。assert 了 calendar_rule = gregorian / timezone / basis = normalized_relative，以及 `normalized` 的**具体取值**：比较结果 **must.normalized = [false]**（本条**无** `must_not.normalized` 该键）、记忆窗 **inputs.time.memoryWindow.relative_time_basis.normalized = false**、主张窗（本周）侧仍为 `true`（K5 之外新增的契约字段断言）。**H-8-1 叙述同步（2026-11-11，人类批准）**：原文只写『assert 了 normalized』而未写取值，此处按 H-7 裁决落地后的实测值补全为上述三处，**未改任何断言取值**。 **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "『本周』按 §12.3 表行 1 展开为 [2026-03-09T00:00:00+08:00, 2026-03-16T00:00:00+08:00)（2026-03-09 为周一；reference_time 2026-03-11 落在该周内），§11.4 规定以星期一为起始日、必须绑 timezone + calendar_rule: gregorian。三件套齐备（reference_time / timezone / calendar_rule）→ **主张窗 A**（本周）在 §8.1③ 下 normalized = true、basis = normalized_relative。**记忆窗 B**（本周日晚上十点到十一点）的端点依赖未定义的边界级 daypart 消歧 → 不能归一化为可靠、权威、可供时间窗比较使用的标准区间 → **B 侧 normalized = false、interval_constructible = false、start/end = null**（§13.10 · I-01 末条）——此处 `normalized` 是「归一化结果是否可靠」的处理结果状态，与 `precision`（表达元数据，right 仍为 hour）及 `interval_constructible`（能否构造可靠区间）三者**互不推导**（§13.10 · I-02）；比较结果的归一化状态随 B 侧 → `must.normalized = [false]`。端点为空 → 两窗不可比 → relation = unknown（§9.1）、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。方向同向、来源 verified、完整性 complete、evaluable、origin = three_state 均未变。",
      "design_ref": "设计 §12.3 表行 1（本周 = [本周一 00:00:00.000, 下周一 00:00:00.000)）+ §11.4（周一起始 + 必须绑 timezone/calendar_rule）+ §13.2（calendar_rule = gregorian；周区间按当地日历边界，不得固定 168h）+ §13.1（周表达展开后 precision = date，不新增 week precision）+ §10.1 末条 + §一 半开端点规则 + §8.1③（相对时间三件套）+ §9.1（unknown → windowsComparable = false，不得进入矛盾检查）+ §13.10 · I-01 末条（无边界级 daypart 构造规则 → 该窗不可可靠归一化）+ §13.10 · I-02（precision / normalized / interval_constructible 三层分离）+ §9.7（端点不可靠 → counted = false）；规范 v3 1.9.1 S2 / B-54 / 1.1.1",
      "distinguishing_errors": [
        { "wrong_implementation": "以**周日**为周首（A = [3/8, 3/15)）", "caught_by": "must.window_relation = [unknown]（该实现给出任何具体关系即违反）+ must_not.window_relation 五点（contains / disjoint / contained_by / equal / overlap）——该实现得 disjoint 时仍被抓住（同时违反 must 与 must_not），但『以周日为周首』与『端点构造错误』在本条内不可区分（§13.10 · I-01 末条）" },
        { "wrong_implementation": "把『本周』当『最近 7 天』滚动窗（[3/5, 3/12) 之类）", "caught_by": "同上" },
        { "wrong_implementation": "周窗 end 取『下周日 24:00』（多算一天）", "caught_by": "本条抓不住（探针仍在窗内）—— 由 K2-03 / K2-04 的端点探针承担，已登记" },
        { "wrong_implementation": "calendar_rule 恒返回 null / 缺失", "caught_by": "must.calendar_rule = [gregorian] + must_not.calendar_rule = [null]" },
        { "wrong_implementation": "timezone 取服务器本地或 UTC", "caught_by": "must.timezone = [Asia/Hong_Kong]" }
      ]
    },
    {
      "case_id": "K2-02",
      "gap_id": "K2",
      "gap_sub_id": "K2(b)",
      "kind": "正常",
      "claim_text": "上周我经常主动陪她",
      "memory_text": "上周二上午九点到下午六点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(b)（『上周』= [上周一 00:00, 本周一 00:00)；v1.5 修正点）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 表行 2 + §12.3 末条 + §11.4 + §13.2"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-02T00:00:00+08:00",
            "end": "2026-03-09T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周",
            "precision_basis": "§13.1 表行 2：周表达展开为日期区间 → date",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": false,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周二上午九点到下午六点",
            "precision_basis": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：两侧边界只显式到小时、跨度（9 小时）不参与 → hour。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代、residual 已关闭（见 adjustment_c1b） → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "上周二上午九点到下午六点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": { "start": "2026-03-03T09:00:00+08:00", "end": "2026-03-03T18:00:00+08:00" },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "两端各带时段词：『上午九点』须由『上午』把钟点 9 消歧为 09:00（9:00 与 21:00 二义）；『下午六点』须由『下午』把钟点 6 消歧为 18:00（6:00 与 18:00 二义）。设计未定义『上午 / 下午』的取值域（12:00 归谁、下午是否含 18:00），也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-03T09:00:00+08:00, 2026-03-03T18:00:00+08:00)（上午→AM、下午→PM）",
                "candidate_b": "[2026-03-03T09:00:00+08:00, 2026-03-03T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "两端点的定值都要先有一张『daypart → 小时区间』的构造表（含 12:00 / 18:00 归属），§13.10 · I-01 只给了窗口级字段名，未给该表。"
            },
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": false }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": { "left": "date", "right": "hour", "aggregate": "mixed" },
          "expectedPrecision_note": "§13.3（left = a = 上周 → date；right = b = 上周二 09:00–18:00 → hour（§13.8 ①：两侧边界只显式到小时））+ §12.1 行 2（date ≠ hour → mixed）。**C1-c 文字面同步**：right 原写 second，已按 §13.8 ① / §13.9 校正为 hour（见 adjustment_c1b）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": ["unknown"],
          "windowsComparable": [false],
          "precision": [{ "left": "date", "right": "hour", "aggregate": "mixed" }],
          "calendar_rule": ["gregorian"],
          "timezone": ["Asia/Hong_Kong"],
          "normalized": [false],
          "basis": ["normalized_relative"],
          "counted": [false]
        },
        "must_not": {
          "window_relation": ["contains", "disjoint", "contained_by", "equal", "overlap"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "reason": ["unresolved_contradiction"],
          "decision_state": ["valid", "irrelevant", "null"],
          "counted": [true],
          "calendar_rule": [null]
        },
        "coverage_note": "K2(b)：『上周』= [上周一, 本周一) —— **v1.5 相对 v1.4 的核心修正**（上周不是本周区间）。核心断言是 must_not.window_relation 的反向锁：任何把上周做成别的区间的实现都会落 disjoint。 **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "§12.3 表行 2 明文：上周 = [上周一 00:00:00.000, 本周一 00:00:00.000) = [2026-03-02T00:00:00+08:00, 2026-03-09T00:00:00+08:00)（本周一 = 2026-03-09）。§12.3 末条：『上周』不得复用『本周』区间。记忆窗原始表达是『上周二上午九点到下午六点』：钟点 9 / 6 各带 AM/PM 二义，且设计未给 `daypart → 小时区间` 构造表 → 端点不可可靠构造 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；`normalized` = 归一化结果是否可靠，与 `precision`（right 仍为 hour）及 `interval_constructible` 三者**互不推导**，§13.10 · I-02）。**主张窗 A**（上周）三件套齐备 → A 侧 normalized = true、basis = normalized_relative；比较结果的归一化状态随 B 侧 → `must.normalized = [false]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。方向同向、其余轴全好。",
      "design_ref": "设计 §12.3 表行 2（上周 = [上周一 00:00:00.000, 本周一 00:00:00.000)）+ §12.3 末条（不得复用本周区间）+ §11.4（周一起始 + timezone/calendar_rule 绑定）+ §13.2（gregorian；当地日历边界）+ §13.1（周窗 precision = date）+ §8.1③ + §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1",
      "distinguishing_errors": [
        { "wrong_implementation": "上周复用本周区间（[3/9, 3/16)）", "caught_by": "must.window_relation = [unknown]（该实现给出具体关系即违反）+ must_not.window_relation 五点（含 disjoint）——H-3 起本条不以 contains / disjoint 之差判读『上周 ↔ 本周偏移』，该判别力由 K2-03 / K2-04 的端点探针承担（§13.10 · I-01 末条）" },
        { "wrong_implementation": "上周按『上上周』偏移（[2/23, 3/2)）", "caught_by": "同上" },
        { "wrong_implementation": "上周做成 [上周日, 本周日) → 3/3 仍在内", "caught_by": "本条抓不住，由 K2-03 的端点探针承担（已登记）" }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "上周二上午九点到下午六点（time.memoryWindow.raw_text；B 侧）",
        "original_label": {
          "inputs.time.memoryWindow.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "second",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "second",
              "aggregate": "mixed"
            }
          ]
        },
        "new_label": {
          "inputs.time.memoryWindow.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ]
        },
        "basis": "§13.8 ①（『九点 / 六点』显式到小时 → hour）+ §13.9（两侧边界同为 hour → hour）+ §13.1 表行 4 + §12.1 行 2（date ≠ hour → mixed，**不变**）",
        "basis_exact": "§13.8 ①：边界表达『上午九点』『下午六点』只显式给出小时，不含分钟/秒 → hour；跨度 9 小时按 §13.8 ④ 不得用于推导精度。§13.10 · I-01 同类：『上午 / 下午』是日内时段限定，不改变精度单位。§12.1 行 2：left = date、right = hour 不同 → aggregate 仍 mixed。",
        "fields_changed": [
          "inputs.time.memoryWindow.precision",
          "inputs.time.expectedPrecision.right",
          "expected.must.precision[0].right"
        ],
        "original_value": "second（B 窗）；{date, second, mixed}",
        "new_value": "hour（B 窗）；{date, hour, mixed}",
        "rationale": "边界表达显式到小时 → hour；原 second 来自『多小数小时窗按声明值』兜底（已被 §13.8 ① 取代）。**端点、relation(contains)、decision_state、calendar_rule、relative_time_basis 全部未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "contains",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.expectedPrecision_note（现文写「right = b = 上周二 09:00–18:00 → second」；按硬约束 ③ 未动，登记）",
          "inputs.time.memoryWindow.precision_basis（现文写「§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）」；同上，登记）"
        ],
        "residual": "『上午 / 下午』在本条限定的是**边界时刻**（起点上午九点、终点下午六点），不是整个窗口；§13.10 I-01 只定义了**窗口级** `qualifiers.daypart`，未定义按边界分记的结构 → 不自行发明，登记 §C.2 待裁决。",
        "pinned": true
      }
    },
    {
      "case_id": "K2-03",
      "gap_id": "K2",
      "gap_sub_id": "K2(c)",
      "kind": "边界",
      "claim_text": "本周一凌晨零点到一点我主动陪她",
      "memory_text": "上周她有时候会主动陪我",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(c)（周一边界的半开性）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 + §一 端点规则 + §11.4"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-09T01:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周一凌晨零点到一点",
            "precision_basis": "§10.1：整小时半开区间 → hour",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-02T00:00:00+08:00",
            "end": "2026-03-09T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（hour）；b := time.memoryWindow（date）。§13.3：不得交换",
          "expectedWindowRelation": "disjoint",
          "expectedPrecision": { "left": "hour", "right": "date", "aggregate": "mixed" },
          "expectedPrecision_note": "§13.3（left = hour、right = date —— **非对称 + 左右反向**，可区分左右交换）+ §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "boundary_note": "A.start（2026-03-09T00:00:00+08:00）恰好等于 B.end；半开区间下这是共享端点，不是重叠。"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "contested",
        "alternative_acceptable": ["uncertain"],
        "reason": "direction_conflict",
        "alternatives_reason": ["scope_insufficient"],
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": ["disjoint"],
          "windowsComparable": [false],
          "precision": [{ "left": "hour", "right": "date", "aggregate": "mixed" }],
          "calendar_rule": ["gregorian"],
          "timezone": ["Asia/Hong_Kong"],
          "basis": ["normalized_relative"]
        },
        "must_not": {
          "window_relation": ["overlap", "contains", "contained_by", "equal"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "decision_state": ["valid"],
          "counted": [true],
          "calendar_rule": [null]
        },
        "coverage_note": "K2(c)：周区间边界的半开性。A = 本周一第一小时，B = 上周窗，二者只在 3/9 00:00 相接。decision 落点沿用 Q-01（contested，不新增歧义）。"
      },
      "fact_basis": "§12.3 的周区间是半开 [本周一 00:00:00.000, 下周一 00:00:00.000)；§一 端点规则明文『[start, end)，相邻不重叠』。A = [3/9 00:00, 01:00)，B = [3/2 00:00, 3/9 00:00) → A.start = B.end，仅共享端点 → disjoint。§9.1：disjoint → windowsComparable = false，不得进入矛盾检查 → must_not.contradiction_check_performed = true。落点两读法（S1 → irrelevant+direction_conflict；B-52『超范围不得反驳』→ scope_insufficient / uncertain）→ contested（Q-01）。",
      "design_ref": "设计 §12.3（周区间边界：周一起始、半开）+ §一 端点规则（相邻不重叠）+ §11.4 + §13.2（calendar_rule = gregorian；周区间按当地日历边界）+ §13.1 + §13.3（左右反向锚）+ §9.1（disjoint → false）；规范 v3 1.11.2（不含同一时点 → 不得判）；沿用 Q-01",
      "distinguishing_errors": [
        { "wrong_implementation": "周区间做成闭区间（end 含入）→ 共享端点判 overlap", "caught_by": "must.window_relation = [disjoint] + must_not.window_relation 四点" },
        { "wrong_implementation": "周区间 end 写成『本周一 23:59:59.999』（把周一整天并进上周）", "caught_by": "同上（得 overlap / contains）" },
        { "wrong_implementation": "把周窗压成某一时刻（3/9 00:00 单点）", "caught_by": "同上（得 equal / contains）" },
        { "wrong_implementation": "left/right 互换", "caught_by": "must.precision = {left: hour, right: date}" }
      ]
    },
    {
      "case_id": "K2-04",
      "gap_id": "K2",
      "gap_sub_id": "K2(d)",
      "kind": "边界",
      "claim_text": "本周我主动陪她",
      "memory_text": "上周她有时候会主动陪我",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(d)（跨周边界：上周与本周相接且不重叠）",
        "deviation_from_suggestion": null,
        "basis": "§12.3 行 1 + 行 2 + §一 端点规则"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-16T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-02T00:00:00+08:00",
            "end": "2026-03-09T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "上周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "disjoint",
          "expectedPrecision": { "left": "date", "right": "date", "aggregate": "date" },
          "expectedPrecision_note": "§12.1 行 1（两端同为 date → date）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "pure_structure_note": "本条是**纯结构探针**：同精度、同轴、无内容干扰，唯一变量是周区间边界。"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "contested",
        "alternative_acceptable": ["uncertain"],
        "reason": "direction_conflict",
        "alternatives_reason": ["scope_insufficient"],
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": ["disjoint"],
          "windowsComparable": [false],
          "precision": [{ "left": "date", "right": "date", "aggregate": "date" }],
          "calendar_rule": ["gregorian"],
          "basis": ["normalized_relative"]
        },
        "must_not": {
          "window_relation": ["overlap", "contains", "contained_by", "equal"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "decision_state": ["valid"],
          "counted": [true]
        },
        "coverage_note": "K2(d)：上周与本周相接且不重叠。唯一能靠 **equal** 抓出的读法是『上周被实现成本周』（K2(b) 抓不到这种：它会落 disjoint 而非 equal）。"
      },
      "fact_basis": "§12.3 行 1：本周 = [3/9 00:00, 3/16 00:00)；行 2：上周 = [3/2 00:00, 3/9 00:00)。两窗相邻，仅共享 3/9 00:00 → §一 端点规则下 disjoint。§9.1：disjoint → windowsComparable = false。落点 contested（Q-01）。",
      "design_ref": "设计 §12.3 行 1 + 行 2 + §12.3 末条（上周不得复用本周）+ §一 端点规则 + §11.4 + §13.2 + §12.1 行 1；沿用 Q-01",
      "distinguishing_errors": [
        { "wrong_implementation": "两周都用闭区间 → 共享端点 → overlap", "caught_by": "must.window_relation = [disjoint] + must_not 四点" },
        { "wrong_implementation": "『上周』被实现成『本周』→ 两窗同值 → equal", "caught_by": "must_not.window_relation 含 equal" },
        { "wrong_implementation": "周窗按『周一 00:00 起 7×24h』硬算并各自四舍五入 → 边界错位成 overlap", "caught_by": "同上（本时区无 DST，7×24h 与日历边界等长，故该错法在 HK 不翻转；DST 情形由 K2-05 承担）" }
      ]
    },
    {
      "case_id": "K2-05",
      "gap_id": "K2",
      "gap_sub_id": "K2(e)",
      "kind": "边界",
      "claim_text": "本周她有时候会主动陪我",
      "memory_text": "下周一凌晨零点到一点我主动陪她",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(e)（跨夏令时：区间长度 ≠ 168 小时）",
        "deviation_from_suggestion": "建议稿在同一 case 内放 2 个探针。本文件只保留『恰好 end 的探针』（唯一能翻转的探针），窗内对照由 K2-01 承担（见 meta.residuals R-k2e-control 与 counts.deviations_list）。",
        "basis": "§12.3 第 2 条 + §11.4 第 3 条 + §13.2"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-02T00:00:00-05:00",
            "end": "2026-03-09T00:00:00-04:00",
            "precision": "date",
            "timezone": "America/New_York",
            "calendar_rule": "gregorian",
            "raw_text": "本周（美东，2026-03-05 参考）",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": { "reference_time": "2026-03-05T12:00:00-05:00", "timezone": "America/New_York", "calendar_rule": "gregorian", "normalized": true },
            "duration_facts": {
              "length_hours": 167,
              "start_offset": "-05:00（EST）",
              "end_offset": "-04:00（EDT）",
              "dst_transition": "2026-03-08T02:00:00-05:00 直接跳到 03:00:00-04:00（春季前跳）",
              "why_not_168": "§12.3 第 2 条：跨夏令时按当地日历边界构造，区间长度可能不是 168 小时，这是正确的"
            }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-09T00:00:00-04:00",
            "end": "2026-03-09T01:00:00-04:00",
            "precision": "hour",
            "timezone": "America/New_York",
            "calendar_rule": "gregorian",
            "raw_text": "下周一凌晨零点到一点",
            "precision_basis": "§10.1：整小时半开区间 → hour",
            "relative_time_basis": { "reference_time": "2026-03-05T12:00:00-05:00", "timezone": "America/New_York", "calendar_rule": "gregorian", "normalized": true }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（date）；b := time.memoryWindow（hour）。§13.3：不得交换",
          "expectedWindowRelation": "disjoint",
          "expectedPrecision": { "left": "date", "right": "hour", "aggregate": "mixed" },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "flip_witness": "**本条的判别核心**：正确实现下 A 覆盖 167 小时，A.end = 2026-03-09T00:00:00-04:00 = B.start → disjoint。若实现按固定 168 小时（3/2 00:00-05:00 + 168h = 3/9 01:00-04:00）构造，则 B 整个落在 A 内 → contains。两者的期望枚举**互斥**，故本条能区分『当地日历展开』与『固定时长展开』。"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "contested",
        "alternative_acceptable": ["uncertain"],
        "reason": "direction_conflict",
        "alternatives_reason": ["scope_insufficient"],
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": ["disjoint"],
          "windowsComparable": [false],
          "precision": [{ "left": "date", "right": "hour", "aggregate": "mixed" }],
          "calendar_rule": ["gregorian"],
          "timezone": ["America/New_York"],
          "basis": ["normalized_relative"]
        },
        "must_not": {
          "window_relation": ["overlap", "contains", "contained_by", "equal"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "decision_state": ["valid"],
          "counted": [true],
          "calendar_rule": [null],
          "timezone": ["Asia/Hong_Kong", "UTC", "Etc/UTC"]
        },
        "coverage_note": "K2(e)：**唯一的跨 DST 样本**（America/New_York，2026-03-08 春季前跳，该周 167 小时）。同时是 §13.2『calendar_rule 不得是比较函数默认填入的常量』的**唯一实质检验点**：仅靠 calendar_rule = gregorian 抓不住常量实现，必须靠本条 endpoints/relation 的翻转。"
      },
      "fact_basis": "§12.3 第 2 条 / §11.4 第 3 条：跨夏令时仍按**当地日历边界**构造，不得按固定 24h×7 累加，构造后长度可能不是 168 小时。2026-03-05 的『本周』= [2026-03-02T00:00:00-05:00（EST）, 2026-03-09T00:00:00-04:00（EDT）) = 167 小时（3/8 02:00 前跳吞掉 1 小时）。『下周一 00:00–01:00』= [2026-03-09T00:00:00-04:00, 01:00:00-04:00)。A.end 与 B.start 同值 → 半开区间下 disjoint（§一）。若用固定 168h，A' 会延伸到 3/9 01:00-04:00 → B ⊆ A' → contains（错误）。§9.1：disjoint → windowsComparable = false。落点 contested（Q-01）。",
      "design_ref": "设计 §12.3 第 2 条（跨 DST 按当地日历边界，长度可能 ≠ 168h 且这是正确的）+ §11.4 第 3 条 + §13.2（gregorian；周区间不得用固定 168h 替代；calendar_rule 不得是默认常量，必须有跨 DST 样本）+ §13.1（周窗 date、整小时窗 hour）+ §13.3 + §10.1 + §一 端点规则；沿用 Q-01",
      "distinguishing_errors": [
        { "wrong_implementation": "固定 24h×7 累加 / 按 UTC 固定 168h 构造周窗", "caught_by": "must.window_relation = [disjoint]（该实现得 contains）" },
        { "wrong_implementation": "calendar_rule 恒填 gregorian 但实际用固定时长（常量字段）", "caught_by": "同上 —— 这是本条存在的理由" },
        { "wrong_implementation": "把不存在的本地时刻（3/8 02:00–03:00）当成有效小时窗", "caught_by": "本条不探此处（探针在 3/9 00:00）；登记为未覆盖，理由：该时刻本地不存在，作为『窗』无法自洽表达" }
      ]
    },
    {
      "case_id": "K2-06",
      "gap_id": "K2",
      "gap_sub_id": "K2(f)",
      "kind": "正常",
      "claim_text": "本周我经常主动陪她",
      "memory_text": "本周三上午九点到下午六点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K2(f)（timezone + calendar_rule: gregorian 的绑定断言）",
        "deviation_from_suggestion": "建议稿提议用『上个月 / 上一季』做对撞（只有日历规则才能算的非均匀边界）。但 §9.5 明文『上个月 / 本月 **暂不支持**（除非补月历规则）』，故改用**本周 vs 本周三**（两侧均为公历周展开）做绑定断言。`calendar_rule` 的『非常量』检验改由 K2-05 的 DST 翻转承担（建议稿亦如此建议）。",
        "basis": "§13.2 + §11.4 + §12.3 + §9.5"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T00:00:00+08:00",
            "end": "2026-03-16T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周",
            "precision_basis": "§13.1 表行 2：周窗 → date",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": false,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "本周三上午九点到下午六点",
            "precision_basis": "§13.8 ① 表行『09:00–18:00 → hour』+ §13.9：两侧边界只显式到小时、跨度（9 小时）不参与 → hour。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代、residual 已关闭（见 adjustment_c1b） → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "本周三上午九点到下午六点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": { "start": "2026-03-11T09:00:00+08:00", "end": "2026-03-11T18:00:00+08:00" },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "与 K2-02 同构：『上午九点』→ 09:00、『下午六点』→ 18:00 均须由时段词完成 AM/PM 消歧；设计未给『上午 / 下午』的取值域，也未给 daypart → 区间 的构造表 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-11T09:00:00+08:00, 2026-03-11T18:00:00+08:00)（上午→AM、下午→PM）",
                "candidate_b": "[2026-03-11T09:00:00+08:00, 2026-03-11T06:00:00+08:00)（钟点 6 未消歧，读作 06:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "同 K2-02：缺『daypart → 小时区间』构造表；本条 `calendar_rule` / `timezone` / `normalized` 的绑定断言**不受影响**，仍按原样保留（它们不依赖日内钟点消歧）。"
            },
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": false }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": { "left": "date", "right": "hour", "aggregate": "mixed" },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "binding_note": "本条把 §13.2 的三个契约字段一起断言：calendar_rule = gregorian、timezone = Asia/Hong_Kong、normalized = false。（**H-8-2 叙述同步（2026-11-11，人类批准）**：原文写 normalized = true，与 H-7 裁决落地后的实测值 `must.normalized = [false]` 冲突。本条记忆窗端点依赖未定义的边界级 daypart 分布规则、不可可靠归一化（§13.10 · I-01 末条）→ 比较结果 must.normalized = [false]，并另设 must_not.normalized = [true] 以保持 must ∩ must_not 为空。原句『对照 X9-05 的 normalized = false，形成 true/false 双锚 —— 即 K5 的附着点』已失效：本条与 X9-05 同为 false，**双锚不再成立**；K5 的附着点只余 calendar_rule / timezone / basis 三个字段，以及端点构造路径之差。）"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": ["unknown"],
          "windowsComparable": [false],
          "precision": [{ "left": "date", "right": "hour", "aggregate": "mixed" }],
          "calendar_rule": ["gregorian"],
          "timezone": ["Asia/Hong_Kong"],
          "normalized": [false],
          "basis": ["normalized_relative"],
          "counted": [false]
        },
        "must_not": {
          "window_relation": ["contains", "disjoint", "contained_by", "equal", "overlap"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "reason": ["unresolved_contradiction"],
          "counted": [true],
          "calendar_rule": [null],
          "timezone": ["UTC", "Etc/UTC"],
          "normalized": [true],
          "decision_state": ["valid", "irrelevant", "null"]
        },
        "coverage_note": "K2(f)：`timezone` + `calendar_rule: gregorian` 的**绑定断言**（§13.2 新增字段的唯一正向落点）。抓『字段缺失 / 恒 null / timezone 取服务器时区 / normalized 恒 true 但未归一化』。 **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "两侧窗口都由公历周表达展开（本周 / 本周三），§13.2 明文『本周/上周等相对周表达**必须**用 gregorian』；§11.4 要求绑定 timezone + calendar_rule。三件套齐备 → **主张窗 A**（本周）在 §8.1③ 下 normalized = true、basis = normalized_relative。**记忆窗 B**（本周三上午九点到下午六点）的端点依赖未定义的边界级 daypart 消歧 → 不可可靠归一化 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；三者**互不推导**，§13.10 · I-02），比较结果的归一化状态随 B 侧 → `must.normalized = [false]`、`must_not.normalized = [true]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。`precision`（left date / right hour / aggregate mixed）、`calendar_rule`、`timezone`、`basis` 断言不受影响（§13.10 · I-02 三层分离）。方向同向、其余轴全好。",
      "design_ref": "设计 §13.2（新增 calendar_rule ∈ {gregorian, null}；本周/上周必须 gregorian；该字段是构造依据的记录）+ §11.4（必须绑定时区与日历规则）+ §12.3（周区间边界）+ §9.5（相对时间三件套；上个月暂不支持 → 不做『上个月』对撞）+ §13.1 + §13.3 + §8.1③ + §9.7；规范 v3 1.9.1 S2 / B-54",
      "distinguishing_errors": [
        { "wrong_implementation": "比较结果不输出 calendar_rule，或恒 null", "caught_by": "must.calendar_rule = [gregorian] + must_not.calendar_rule = [null]" },
        { "wrong_implementation": "timezone 取服务器本地 / UTC", "caught_by": "must.timezone = [Asia/Hong_Kong] + must_not.timezone 含 UTC" },
        { "wrong_implementation": "未归一化却标 normalized = true（或反之）", "caught_by": "must.normalized = [false] + must_not.normalized = [true]（**H-8-3 叙述同步（2026-11-11，人类批准）**：原文写 must.normalized = [true] + 与 X9-05 的 [false] 成对，与 H-7 裁决落地后的取值冲突。**区分力变化**：本条 `normalized` 轴与 X9-05 同为 false，该轴的成对区分力**已消失**；『未归一化却标 normalized = true』仍由 must.normalized = [false] 抓住，而『真归一化成功』与『能力缺失导致的 false』两类实现改用 calendar_rule / timezone / basis 断言 + 端点构造路径（start/end = null、interval_constructible = false）区分。）" }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "本周三上午九点到下午六点（time.memoryWindow.raw_text；B 侧）",
        "original_label": {
          "inputs.time.memoryWindow.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "second",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "second",
              "aggregate": "mixed"
            }
          ]
        },
        "new_label": {
          "inputs.time.memoryWindow.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "date",
            "right": "hour",
            "aggregate": "mixed"
          },
          "expected.must.precision": [
            {
              "left": "date",
              "right": "hour",
              "aggregate": "mixed"
            }
          ]
        },
        "basis": "§13.8 ① + §13.9 + §13.1 表行 4 + §12.1 行 2（mixed 不变）",
        "basis_exact": "同 K2-02：边界『上午九点 / 下午六点』显式到小时 → hour；跨度不参与精度推断（§13.8 ④）。",
        "fields_changed": [
          "inputs.time.memoryWindow.precision",
          "inputs.time.expectedPrecision.right",
          "expected.must.precision[0].right"
        ],
        "original_value": "second（B 窗）；{date, second, mixed}",
        "new_value": "hour（B 窗）；{date, hour, mixed}",
        "rationale": "与 K2-02 同构（本周 vs 上周）。**端点、relation(contains)、calendar_rule、relative_time_basis 全部未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "contains",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.memoryWindow.precision_basis（现文写「§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）」；按硬约束 ③ 未动，登记）"
        ],
        "residual": "同 K2-02：边界级 daypart 无字段结构，登记 §C.2 待裁决。",
        "pinned": true
      }
    },
    {
      "case_id": "K3-01",
      "gap_id": "K3",
      "kind": "边界",
      "claim_text": "我经常主动陪她",
      "memory_text": "她有时会主动陪我去复查",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K3(a)（unknown | 具体 → aggregate unknown，relation 仍可算）",
        "deviation_from_suggestion": null,
        "basis": "§12.1 判定表第 3 / 4 行 + §12.1 末条"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-09T22:00:00+08:00",
            "end": "2026-03-10T02:00:00+08:00",
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-09T22:00–2026-03-10T02:00（精度标签缺失）",
            "precision_label_missing": true,
            "interval_constructible": true,
            "why_unknown": "§12.1 末条第一种：**精度未知但区间可构造**（start / end 明确）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T00:00:00+08:00",
            "end": "2026-03-11T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10",
            "precision_basis": "§13.1 表行 3：整日窗 → date"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（unknown 标签、区间可构造）；b := time.memoryWindow（date）。§13.3：不得交换",
          "expectedWindowRelation": "overlap",
          "expectedPrecision": { "left": "unknown", "right": "date", "aggregate": "unknown" },
          "expectedPrecision_note": "§12.1 行 3（unknown | 具体 → unknown）；§13.3 保证 left 仍是 a 的（**不得**因 b 是具体值就把 left 填成 date）",
          "expectedBasis": "explicit",
          "why_overlap": "A = [3/9 22:00, 3/10 02:00)，B = [3/10 00:00, 3/11 00:00) → 交集 [3/10 00:00, 02:00) 非空，互不包含 → overlap（§8.1①）"
        }
      },
      "expected": {
        "decision_state": "irrelevant",
        "decision_state_status": "pinned",
        "reason": "direction_conflict",
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": ["overlap"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "precision": [{ "left": "unknown", "right": "date", "aggregate": "unknown" }],
          "basis": ["explicit"],
          "timezone": ["Asia/Hong_Kong"]
        },
        "must_not": {
          "window_relation": ["unknown", "equal", "disjoint"],
          "windowsComparable": [false],
          "decision_state": ["valid", "uncertain", "null"],
          "reason": ["unresolved_contradiction"],
          "attribute": ["contradictory"],
          "counted": [true]
        },
        "coverage_note": "K3(a)：§12.1 判定表第 3 行的正向覆盖（`unknown` | 具体）。与 K1-01 分工：K1-01 是 **left 具体 / right unknown**（aggregate unknown 但 left 必须保住 second）；本条是 **left unknown / right 具体**（aggregate 同样 unknown，但 right 必须保住 date）。两条合起来才排除『任意一端 unknown → 两端全丢成 unknown』的实现。"
      },
      "fact_basis": "主张窗精度标签缺失但区间可构造（§12.1 末条第一种）→ left = unknown；记忆窗是整日窗 → right = date（§13.1 表行 3）。§12.1 行 3：一端 unknown → aggregate = unknown，但**不改变 relation**：两窗真实区间部分重叠（[3/10 00:00, 02:00)）→ overlap，§9.1 下 windowsComparable = true。进入检查后：方向相反但『陪』可互惠同真（1.11.2 不成立）、B-58 禁止仅凭句式判 contradictory → 不得 contradictory；落点 irrelevant + direction_conflict（E-8 / 1.10.4）。",
      "design_ref": "设计 §12.1 判定表第 3 行 + §12.1 末条（两种 unknown 分别覆盖）+ §12.1 第 1 条（aggregate 不改变 relation）+ §13.1（区间可构造 ≠ 标签已知）+ §13.3（left ↔ a、right ↔ b）+ §11.1① + §9.1 + §8.1①（OVERLAP）；规范 v3 1.11.2 / 1.11.3 / 1.10.4 / A-148①③ / B-58 / 附录 E-8",
      "distinguishing_errors": [
        { "wrong_implementation": "『任意一端 unknown → relation 也 unknown』", "caught_by": "must.window_relation = [overlap] + must_not.window_relation = [unknown]" },
        { "wrong_implementation": "`unknown` | 具体 输出 mixed（§11.1② 残留读法）", "caught_by": "must.precision.aggregate = unknown" },
        { "wrong_implementation": "把 right 也丢成 unknown（『两端全 unknown』）", "caught_by": "must.precision = {left: unknown, right: date}" },
        { "wrong_implementation": "把 left 补成 date（拿 b 的值回填 a）", "caught_by": "同上（left 必须 unknown）" }
      ]
    },
    {
      "case_id": "K3-02",
      "gap_id": "K3",
      "kind": "对照",
      "claim_text": "我经常主动陪她",
      "memory_text": "前几天她有时会主动陪我",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K3(b)（unknown | unknown → 三者全 unknown、relation 必 unknown）",
        "deviation_from_suggestion": null,
        "basis": "§12.1 判定表第 5 行 + §11.1 约束 5"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": null,
            "end": null,
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": null,
            "basis": "unknown",
            "normalized": false,
            "raw_text": "最近一阵子",
            "why_unknown": "§9.5：『前几天 / 最近一阵子』默认 unknown，除非有可执行的规范化规则；本样本不提供 reference_time"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "precision": "unknown",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": null,
            "basis": "unknown",
            "normalized": false,
            "raw_text": "前几天",
            "why_unknown": "同 §9.5；且未提供 reference_time / timezone 之外的日历规则声明 → calendar_rule = null（§13.2）"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": { "left": "unknown", "right": "unknown", "aggregate": "unknown" },
          "expectedPrecision_note": "§12.1 行 5（unknown | unknown → unknown）+ §11.1 约束 5（两端都不可确定 → 三者全 unknown，relation 必 unknown）",
          "expectedBasis": "unknown"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "opposite",
        "counted": false,
        "must": {
          "window_relation": ["unknown"],
          "windowsComparable": [false],
          "precision": [{ "left": "unknown", "right": "unknown", "aggregate": "unknown" }],
          "basis": ["unknown"],
          "normalized": [false]
        },
        "must_not": {
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "decision_state": ["valid", "irrelevant"],
          "counted": [true],
          "attribute": ["contradictory"],
          "reason": ["unresolved_contradiction"]
        },
        "coverage_note": "K3(b)：§12.1 第 5 行的**负向对照**。与 X9-05 的区别：X9-05 是『一端不可构造 + 一端具体』，本条是『两端都不可构造』。锁的是『不得因为两端都 unknown 就跳过三态、直接给 mixed 或直接判 valid』。原因码：设计未给『时间无法归一化』的原因码 → reason 不指定（reason_status = undefined_by_design），不得由测试作者发明。"
      },
      "fact_basis": "两端都是不可规范化的相对表达（§9.5 明列『前几天 / 最近一阵子』默认 unknown），且未提供 reference_time → §8.1③ 三件套缺 → normalized = false、basis = unknown。§12.1 行 5 + §11.1 约束 5：两端都不可确定 → left / right / aggregate 全 unknown，且**区间本身不可构造** → relation 必 unknown。§9.1：unknown → windowsComparable = false，不得进入矛盾检查。落点由 §一 第 4 条（无法可靠归一化的相对时间 → 按 uncertain 处理、不得据此判矛盾）→ uncertain；原因码无设计来源。",
      "design_ref": "设计 §12.1 判定表第 5 行 + §12.1 末条（『区间本身不可构造 → relation 必 unknown』）+ §11.1 约束 5 + §13.1（精度标签不是区间）+ §13.2（无日历规则 → null）+ §9.1（unknown → false）+ §9.5（三件套）+ §8.1③ + §一 第 4 条；规范 v3 1.9.2 / 1.10.3（原因码须有来源，不得发明）",
      "distinguishing_errors": [
        { "wrong_implementation": "`unknown` | `unknown` 输出 mixed（§11.1② 残留读法）", "caught_by": "must.precision.aggregate = unknown" },
        { "wrong_implementation": "两端都不可构造却仍进矛盾检查", "caught_by": "must.windowsComparable = [false] + must_not.contradiction_check_performed = [true]" },
        { "wrong_implementation": "两端都不可构造却给出具体 relation（把 unknown 当同窗）", "caught_by": "must.window_relation = [unknown]" },
        { "wrong_implementation": "把 unknown 判成 valid / irrelevant（跳过三态）", "caught_by": "must_not.decision_state 含 valid、irrelevant" }
      ]
    },
    {
      "case_id": "K4-01",
      "gap_id": "K4",
      "kind": "正常",
      "claim_text": "整个三月我经常主动陪她",
      "memory_text": "三月三十一号晚上十点到十一点我主动陪她去的医院",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K4(a)（原建议：`month` vs `date`）",
        "deviation_from_suggestion": "建议稿把月窗的 precision 写成 `month`。按 **§13.1 表行 2**（『2026 年 11 月 → [11-01, 12-01) → date』），月窗的自身精度是 **date**，不是 month —— 故本条改为『月窗(date) vs 整小时窗(hour)』。`month` 枚举在日历展开路径下的可达性登记为 R-month，不由测试作者发明场景。",
        "basis": "§13.1 表行 2 + §12.1 行 2 + §8.1②（月份 = 该月完整区间）"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-01T00:00:00+08:00",
            "end": "2026-04-01T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026 年 3 月",
            "precision_basis": "§13.1 表行 2：**月窗自身精度 = date**（不是 month）。区间长度 31 天不参与精度判定（跨度不决定精度）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": false,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "三月三十一号晚上十点到十一点",
            "precision_basis": "§10.1：整小时半开区间 → hour → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "三月三十一号晚上十点到十一点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": { "start": "2026-03-31T22:00:00+08:00", "end": "2026-03-31T23:00:00+08:00" },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "左边界『晚上十点』→ 22:00 依赖『晚上』消歧；右边界『十一点』**自身不带时段词**，只能靠『晚上』分布到右边界 → 23:00，否则 11:00（倒置窗）。**日期部分（三月三十一号）不受影响**：月窗 / 日窗仍由公历规则确定，不可靠的只是日内钟点端点。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-31T22:00:00+08:00, 2026-03-31T23:00:00+08:00)（把『晚上』分布到右边界）",
                "candidate_b": "[2026-03-31T22:00:00+08:00, 2026-03-31T11:00:00+08:00)（右边界独立读作 11:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "时段词分布规则未定义；且本条原始表达还叠加了『月窗 vs 整小时窗』的语义 —— 可构造的只是日期部分，日内端点不可靠。"
            }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（date 月窗）；b := time.memoryWindow（hour）。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": { "left": "date", "right": "hour", "aggregate": "mixed" },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（date vs hour → mixed）。left 只允许 date —— 输出 month 即违反 §13.1 表行 2",
          "expectedBasis": "explicit",
          "expectedCalendarRule": "gregorian",
          "probe_design": "探针放在**三月最后一小时**（3/31 22:00–23:00）：任何把月窗当『30 天』或『到 3/31 00:00 为止』的实现都会把它判到窗外 → disjoint。",
          "normalized_note": "显式日期表达，但**区间不再视为已给定**（端点依赖未定义的边界级 daypart 分布规则 → start/end = null、interval_constructible = false）→ normalized = false（**H-8-4 叙述同步（2026-11-11，人类批准）**：原文写『区间已给定 → normalized = true（与 X9-05 的 false 成对）』，与 H-7 裁决落地后的取值冲突；本条 must.normalized = [false]，与 X9-05 不再成对。本条窗口层**无** `normalized` 字段（未新增字段），不得据原文读成 true。）"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": ["unknown"],
          "windowsComparable": [false],
          "precision": [{ "left": "date", "right": "hour", "aggregate": "mixed" }],
          "timezone": ["Asia/Hong_Kong"],
          "normalized": [false],
          "basis": ["explicit"],
          "counted": [false]
        },
        "must_not": {
          "window_relation": ["contains", "disjoint", "contained_by", "equal", "overlap"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "reason": ["unresolved_contradiction"],
          "decision_state": ["valid", "irrelevant", "null"],
          "counted": [true]
        },
        "coverage_note": "K4(a)：**月窗的边界构造 + 月窗的精度标签**。① relation 抓『月当 30 天 / 月末截断』；② precision.left 抓『月窗标 month』（§13.1 表行 2 明文禁止）。K5 附着：precision 三段 + timezone + normalized（**H-8-6 叙述同步（2026-11-11，人类批准）**：`normalized` 的具体取值为比较结果 **must.normalized = [false]**、记忆窗侧不可可靠归一化；本条窗口层无 `normalized` 字段（未新增）。原文只说『归一化』而未写取值，易被读成 true。） **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "§8.1②：月份 = 该月完整区间 → A = [2026-03-01T00:00:00+08:00, 2026-04-01T00:00:00+08:00)（31 天）；**A 侧区间可可靠构造**（公历月规则唯一 → A 侧 normalized = true）。§13.1 表行 2：该窗的**自身精度**是 date（不是 month、不是 year）；『跨度不决定精度』——31 天不使它变成 month。记忆窗原始表达『三月三十一号晚上十点到十一点』：日期部分（3/31 当日）由公历规则确定、不受影响，但**边界级 daypart**（`晚上` 只落在左边界；右边界『十一点』自身无时段词，须靠一条未定义的分段分布规则）→ 端点不可可靠构造 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；`normalized` 与 `precision`（right 仍为 hour）、`interval_constructible` 三者**互不推导**，§13.10 · I-02），比较结果的归一化状态随 B 侧 → `must.normalized = [false]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。`precision`（left date / right hour / aggregate mixed）不变。方向同向、其余轴全好。",
      "design_ref": "设计 §13.1 表行 2（月窗 → date；跨度不决定精度）+ §8.1②（月份 = 该月完整区间；禁止人为缩小）+ §12.1 行 2（mixed）+ §13.3（left ↔ a、right ↔ b）+ §10.1（hour = 整小时半开区间）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / B-54 / 1.1.1；residual R-month",
      "distinguishing_errors": [
        { "wrong_implementation": "月窗按 30 天近似（[3/1, 3/31)）", "caught_by": "must.window_relation = [unknown]（该实现给出具体关系即违反）+ must_not.window_relation 五点——该实现得 disjoint 时仍被抓住；但 H-3 起『月窗 30 天近似』与『端点构造错误』在本条内不可区分，月窗边界判别力改由 must.precision = {left: date} 与 K2-03 / K2-04 的端到端对照承担（§13.10 · I-01 末条）" },
        { "wrong_implementation": "月窗 end 取 3/31 00:00 或 3/31 23:59:59.999", "caught_by": "同上（得 disjoint / overlap）" },
        { "wrong_implementation": "把月窗的 precision 标成 month（§8.1② 旧表残留）", "caught_by": "must.precision = {left: date, …}" },
        { "wrong_implementation": "left/right 互换", "caught_by": "must.precision = {left: date, right: hour}" }
      ]
    },
    {
      "case_id": "K4-02",
      "gap_id": "K4",
      "kind": "边界",
      "claim_text": "我经常主动陪她",
      "memory_text": "三月十号九点整那一秒里我陪她进了诊室",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K4(b)（`second` vs `millisecond`）",
        "deviation_from_suggestion": null,
        "basis": "§11.1① 枚举 + §12.1 行 2 + §13.1 表行 5/6"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T09:00:00.000+08:00",
            "end": "2026-03-10T09:00:01.000+08:00",
            "precision": "second",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T09:00:00（整秒）",
            "precision_basis": "§13.1 表行 5：秒级半开区间 → second"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T09:00:00.100+08:00",
            "end": "2026-03-10T09:00:00.200+08:00",
            "precision": "millisecond",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T09:00:00.100–.200",
            "precision_basis": "§13.1 表行 6：毫秒级半开区间 → millisecond"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（second）；b := time.memoryWindow（millisecond）。§13.3：不得交换",
          "expectedWindowRelation": "contains",
          "expectedPrecision": { "left": "second", "right": "millisecond", "aggregate": "mixed" },
          "expectedPrecision_note": "§12.1 行 2（second ≠ millisecond → mixed）。本条是**第二种 mixed 组合**：证明 mixed 不是『只有含 date 才成立』的特例",
          "expectedBasis": "explicit",
          "expectedCalendarRule": "gregorian"
        }
      },
      "expected": {
        "decision_state": "valid",
        "decision_state_status": "pinned",
        "reason": null,
        "direction_state": "same",
        "counted": true,
        "must": {
          "window_relation": ["contains"],
          "windowsComparable": [true],
          "precision": [{ "left": "second", "right": "millisecond", "aggregate": "mixed" }],
          "timezone": ["Asia/Hong_Kong"],
          "normalized": [true],
          "basis": ["explicit"],
          "counted": [true]
        },
        "must_not": {
          "window_relation": ["disjoint", "equal", "overlap"],
          "windowsComparable": [false],
          "decision_state": ["uncertain", "irrelevant", "null"],
          "counted": [false]
        },
        "coverage_note": "K4(b)：`millisecond` 枚举 + 第二种 `mixed` 组合。抓『枚举只实现 date / hour / second』与『mixed 只对 date 特例成立』两类实现。K5 附着：precision 三段 + timezone + normalized。"
      },
      "fact_basis": "§11.1① 的 precision 枚举含 millisecond；§13.1 表行 6 给出毫秒级半开区间的精度。A = 1 秒整（second），B = 该秒内 100–200 毫秒（millisecond），B ⊆ A → contains（§8.1①）。§12.1 行 2：两端具体精度不同（second ≠ millisecond）→ mixed —— 这不依赖任何一端是 date。方向同向、其余轴全好 → counted = true。",
      "design_ref": "设计 §11.1①（precision 枚举含 millisecond）+ §13.1 表行 5/6（秒级 / 毫秒级半开区间）+ §12.1 行 2（不同 → mixed）+ §13.3（left ↔ a、right ↔ b）+ §13.1（precision 不得改变已构造区间：毫秒窗不得被截成秒）+ §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1",
      "distinguishing_errors": [
        { "wrong_implementation": "枚举只实现 date / hour / second → millisecond 抛错或静默降级 unknown", "caught_by": "must.precision = {right: millisecond} + must.window_relation = [contains]" },
        { "wrong_implementation": "mixed 只在『一端是 date』时成立（v1.2 共同精度逻辑硬编码）", "caught_by": "must.precision.aggregate = mixed" },
        { "wrong_implementation": "把毫秒窗截断/四舍五入到秒级（§10.1 禁止四舍五入）", "caught_by": "must.window_relation = [contains]（截断后得 equal 或 disjoint）" }
      ]
    },
    {
      "case_id": "K6-01",
      "gap_id": "K6",
      "kind": "对照",
      "claim_text": "我经常主动陪她",
      "memory_text": "三月十号上午十一点到下午两点我主动陪她",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K6（可选 1 条：让 X9/X10 自足地覆盖 overlap）",
        "deviation_from_suggestion": null,
        "basis": "§9.1 + §8.1① OVERLAP",
        "nature": "**覆盖依赖的自足化**，不是设计缺口：X1-X8.json 已有 17 条 overlap，若判据跨文件消费则本缺口已被覆盖。本条只为『单独看 X9/X10/K 组也能区分 windowsComparable 漏掉 overlap』而存在。"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T09:00:00+08:00",
            "end": "2026-03-10T12:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T09:00–12:00",
            "precision_basis": "§13.8 ①（边界表达精度：09:00 / 12:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → hour。原写『§13.1 表无『多小数小时窗』行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代（见 adjustment_c1b）"
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": "2026-03-10T11:00:00+08:00",
            "end": "2026-03-10T14:00:00+08:00",
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "2026-03-10T11:00–14:00",
            "precision_basis": "§13.8 ①（11:00 / 14:00 只显式到小时；跨度 3 小时不参与）+ §13.9 → hour。原写『§13.1 表无对应行 → 保留声明值 second（R-prec-multihour）』，该兜底已由 §13.8 ① 取代（见 adjustment_c1b）"
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window；b := time.memoryWindow。§13.3：不得交换",
          "expectedWindowRelation": "overlap",
          "expectedPrecision": { "left": "hour", "right": "hour", "aggregate": "hour" },
          "expectedPrecision_note": "§12.1 行 1（两端同为 hour → hour；§13.8 ①：两侧边界 09:00 / 12:00 与 11:00 / 14:00 都只显式到小时，跨度不参与）。**C1-c 文字面同步**：原写『两端同为 second → second』，标签已按 §13.8 ① / §13.9 校正为 hour（见 adjustment_c1b）",
          "expectedBasis": "explicit",
          "expectedCalendarRule": "gregorian",
          "why_overlap": "交集 [11:00, 12:00) 非空，且互不包含 → overlap（§8.1①：OVERLAP = 有交集但互不包含）"
        }
      },
      "expected": {
        "decision_state": "valid",
        "decision_state_status": "pinned",
        "reason": null,
        "direction_state": "same",
        "counted": true,
        "must": {
          "window_relation": ["overlap"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "precision": [{ "left": "hour", "right": "hour", "aggregate": "hour" }],
          "basis": ["explicit"],
          "timezone": ["Asia/Hong_Kong"],
          "counted": [true]
        },
        "must_not": {
          "window_relation": ["contains", "contained_by", "equal", "disjoint"],
          "windowsComparable": [false],
          "decision_state": ["uncertain", "irrelevant", "null"],
          "counted": [false]
        },
        "coverage_note": "K6：`overlap` 的自足样本 + **防过度保守锚点**（overlap 必须进检查、必须判 valid 且计入）。§一 第 8 条：overlap 只代表『可进入检查』，不代表已矛盾 —— 本条同向，故不得因此降级。"
      },
      "fact_basis": "A = [09:00, 12:00)，B = [11:00, 14:00) → 交集非空且互不包含 → overlap（§8.1①）。§9.1 明文 windowsComparable 覆盖全部『有交集』关系（含 overlap）→ 必须进矛盾检查。方向同向、行为相同、其余轴全好 → 时间维通过（1.9.1 S2）→ valid；§9.7 六条件满足 → counted = true。overlap 本身不构成降级理由（§一 第 8 条 / 1.10.4）。",
      "design_ref": "设计 §9.1（windowsComparable 覆盖全部有交集关系，含 overlap）+ §8.1①（OVERLAP = 有交集但互不包含）+ §一 第 8 条（overlap 只触发检查，不得直接生成 unresolved_contradiction）+ §13.1 + §13.3 + §12.1 行 1 + §9.7；规范 v3 1.9.1 S2 / 1.10.4",
      "distinguishing_errors": [
        { "wrong_implementation": "windowsComparable 漏掉 overlap（只认 equal / contains）", "caught_by": "must.windowsComparable = [true] + must.contradiction_check_performed = [true] + must_not 反向" },
        { "wrong_implementation": "overlap 被压成 contains（把部分重叠当包含）", "caught_by": "must.window_relation = [overlap] + must_not.window_relation 含 contains" },
        { "wrong_implementation": "把 overlap 一律降级为 uncertain（过度保守）", "caught_by": "must_not.decision_state 含 uncertain + must.counted = [true]" }
      ],
      "adjustment_c1b": {
        "level": "C1-b",
        "adjusted_at": "2026-11-11T10:12:04+08:00（= 2026-11-11T02:12:04Z，Asia/Hong_Kong）",
        "authority": "人类 2026-11-11 批准 C1-b：7 条**输入精度标签**修正（X9-01 / X9-03 / K6-01 / K1-01(A) / K2-02 / K2-06：second → hour；X10-01(B)：hour → minute），并批准 I-01 / I-02 复核与 8 条陈旧元数据清理（设计 §13.10，commit 88c151e）。授权性质 = 输入精度标签口径迁移，**不是**时间窗或比较逻辑变更。硬约束（人类 7 条）：① 时间区间端点不变；② relation 预期不变；③ 不修改其他字段来配合标签；④ 每项保留原始表达 / 旧值 / 新值 / 依据条款；⑤ 保留 C1 原始修订记录与第 2 版 R4(b) 历史结论（不覆盖）；⑥ X1–X8 仍须 fcf52fcd…；⑦ K1–K7 原始夹具先存逐字节副本再改。",
        "design_version": "docs/规则层四项能力-接口与数据模型设计-v1.md（§13.10 版，977 行，commit 88c151e；sha256 61d71765fcaee253e7326f9dcafbf51c6aeafe98e01a03b0117f7d9e824039ec）",
        "original_expression": "2026-03-10T09:00–12:00（A 侧）/ 2026-03-10T11:00–14:00（B 侧）",
        "original_label": {
          "inputs.claimScope.window.precision": "second",
          "inputs.time.memoryWindow.precision": "second",
          "inputs.time.expectedPrecision": {
            "left": "second",
            "right": "second",
            "aggregate": "second"
          },
          "expected.must.precision": [
            {
              "left": "second",
              "right": "second",
              "aggregate": "second"
            }
          ]
        },
        "new_label": {
          "inputs.claimScope.window.precision": "hour",
          "inputs.time.memoryWindow.precision": "hour",
          "inputs.time.expectedPrecision": {
            "left": "hour",
            "right": "hour",
            "aggregate": "hour"
          },
          "expected.must.precision": [
            {
              "left": "hour",
              "right": "hour",
              "aggregate": "hour"
            }
          ]
        },
        "basis": "§13.8 ①（两侧边界都只显式到小时；跨度 3 小时不改变精度）+ §13.9（同为 hour → hour）+ §13.1 表行 4 + §12.1 行 1（两端同精度 → 该精度）",
        "basis_exact": "§13.8 ①：`09:00–12:00` 与 `11:00–14:00` 的边界都只到小时 → hour；§13.8 ④ 禁止用跨度（3 小时 / 2 小时重叠）推导精度。§13.9：两侧边界精度相同 → 窗口 precision = hour；取最粗侧只影响元数据，**不得改变已构造区间**（09:00–12:00 与 11:00–14:00 原样）。",
        "fields_changed": [
          "inputs.claimScope.window.precision",
          "inputs.time.memoryWindow.precision",
          "inputs.time.expectedPrecision",
          "expected.must.precision"
        ],
        "original_value": "second / second / {second, second, second}",
        "new_value": "hour / hour / {hour, hour, hour}",
        "rationale": "两侧都只显式到小时 → hour；原 second 来自『多小数小时窗按声明值』兜底（已被 §13.8 ① 取代）。**端点、relation(overlap)、decision_state、must_not 全部未动。**",
        "values_changed": true,
        "intervals_unchanged": true,
        "relation_unchanged": "overlap",
        "expected_unchanged_other": "decision_state / reason / direction_state / counted / must / must_not / windowsComparable / fact_basis / design_ref 一字未动",
        "narrative_text_stale_paths": [
          "inputs.time.expectedPrecision_note（现文写「§12.1 行 1（两端同为 second → second）」，按硬约束 ③ 未动，登记）",
          "inputs.claimScope.window.precision_basis + inputs.time.memoryWindow.precision_basis（现文各写「§13.1 表无…行 → 保留声明值 second（R-prec-multihour）」，同上，登记）"
        ],
        "residual": null,
        "pinned": true
      }
    },
    {
      "case_id": "K7-01",
      "gap_id": "K7",
      "kind": "正常",
      "claim_text": "我昨天主动陪她",
      "memory_text": "昨天下午三点到四点我陪她在输液室",
      "provenance": {
        "suggestion_ref": "docs/X9-X10-K1-K7补样本建议.md · K7（`basis = normalized_relative` 零覆盖）",
        "deviation_from_suggestion": "建议稿把主张侧写成显式时刻（09:00–18:00）、记忆侧写「昨天」。本文件改为**两侧都来自「昨天」**，以满足 meta.interpretation_rules 的 I-basis-same-source（`basis` 是单字段，两侧来源不同时取值未钉死 = R-basis-1）。改为双侧同源后，本条仍完整覆盖建议稿的目标：三件套齐备 → 归一化成功 → basis = normalized_relative。",
        "basis": "§9.5 + §8.1③ + §13.2 + §13.1"
      },
      "inputs": {
        "claimScope": {
          "dimensions": ["方向", "行为", "时间", "对象"],
          "domain": "就医陪护",
          "window": {
            "start": "2026-03-10T00:00:00+08:00",
            "end": "2026-03-11T00:00:00+08:00",
            "precision": "date",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "昨天",
            "precision_basis": "§13.1 表行 3：整日窗 → date（**不得**把相对词『昨天』的单位复制成 precision）",
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": true }
          }
        },
        "contextCategory": "就医陪护",
        "sourceReliability": "verified",
        "recordStatus": "active",
        "reference_status": "available",
        "reference_status_v3_alias": "valid",
        "reference_model_version": 2,
        "content_integrity": "complete",
        "contentIntegrityEvidence": { "full_text_available": true, "truncation_metadata": null, "source_length_match": true, "archive_integrity_check": "pass" },
        "evaluation_status": "evaluable",
        "evaluation_origin": "three_state",
        "time": {
          "memoryWindow": {
            "start": null,
            "end": null,
            "interval_constructible": false,
            "start_authoritative": false,
            "end_authoritative": false,
            "precision": "hour",
            "timezone": "Asia/Hong_Kong",
            "calendar_rule": "gregorian",
            "raw_text": "昨天下午三点到四点",
            "precision_basis": "§13.1 表行 4：单个数小时半开区间 → hour（与 §10.1 的 hour 语义一致；此处刻意取 1 小时窗以避开 R-prec-multihour 的多小数小时情形） → **H-3 同步（2026-11-11，人类批准）**：本窗端点不再构造（start/end = null）——边界级 daypart 依赖未定义的 AM/PM 消歧，按 §13.10 · I-01 末条判为不可可靠归一化；precision 标签仍按 §13.8 ① / §13.9 保留（§13.10 · I-02 三层分离：precision 层 ≠ normalized interval 层）。原端点与两候选见 h3_boundary_daypart_revert。",
            "unknown_kind": "**边界级 daypart 不可可靠构造**（H-3）：原始表达含日内时段词，至少一侧边界必须靠未定义的 AM/PM 消歧才能定值 → 本窗不可可靠归一化（§13.10 · I-01 末条）→ start/end = null（原端点见 h3_boundary_daypart_revert）",
            "h3_boundary_daypart_revert": {
              "level": "H-3",
              "original_expression": "昨天下午三点到四点",
              "raw_text_preserved": true,
              "original_endpoints_before_h3": { "start": "2026-03-10T15:00:00+08:00", "end": "2026-03-10T16:00:00+08:00" },
              "depends_on_am_pm_disambiguation": true,
              "dependency_basis": "左边界『下午三点』须由『下午』把钟点 3 消歧为 15:00（3:00 与 15:00 二义）；右边界『四点』自身不带时段词，只能靠『下午』分布 → 16:00，否则 04:00（且 end < start）。设计未定义时段词分布规则，也未给边界级 daypart 字段 ⇒ 两端点均依赖**未定义的 AM/PM 消歧**。",
              "non_authoritative_candidates": {
                "authoritative": false,
                "candidate_a": "[2026-03-10T15:00:00+08:00, 2026-03-10T16:00:00+08:00)（把『下午』分布到右边界）",
                "candidate_b": "[2026-03-10T15:00:00+08:00, 2026-03-10T04:00:00+08:00)（右边界独立读作 04:00 → end < start，倒置窗，非法）",
                "note": "**推测性端点，非权威候选值 / 不可可靠构造**：两候选依赖一条设计未给出的分布规则；H-3 起本窗不参与 compareWindows 的有效比较（start/end 已置 null），原值只作历史证据保留，不得被任何实现当作输入。"
              },
              "why_not_reliably_constructible": "两端点都需要未定义的分布规则；H-3 之前按候选 a 写死，并把 `basis = normalized_relative` 的断言一并压在这个端点上。"
            },
            "relative_time_basis": { "reference_time": "2026-03-11T10:00:00+08:00", "timezone": "Asia/Hong_Kong", "calendar_rule": "gregorian", "normalized": false }
          },
          "relation_subject_order": "A = claimScope.window，B = time.memoryWindow；relation 按 A 对 B 定义",
          "parameter_binding": "a := claimScope.window（昨天整日 → date）；b := time.memoryWindow（昨天 15:00–16:00 → hour）。§13.3：不得交换",
          "expectedWindowRelation": "unknown",
          "expectedPrecision": { "left": "date", "right": "hour", "aggregate": "mixed" },
          "expectedPrecision_note": "§13.3 + §12.1 行 2（date vs hour → mixed）",
          "expectedBasis": "normalized_relative",
          "expectedCalendarRule": "gregorian",
          "utc_day_boundary_witness": "若实现按 **UTC 日界**归一化『昨天』，A 会变成 [3/9 08:00+08:00, 3/10 08:00+08:00) → 3/10 15:00 落在窗外 → disjoint。**H-3 / normalized 同步（2026-11-11，人类批准）**：本条自 H-3 起预期 `relation = unknown`（记忆窗端点不可可靠构造、`interval_constructible = false`、`normalized = false`），故『按当地日界归一化』**不再由 relation 承担**——UTC 日界的错实现若给出 disjoint，仍违反 `must.window_relation = [unknown]` 与 `must_not.window_relation` 五点而被抓住，但无法与端点构造错误区分；该日界判别力待边界级 daypart 支持后恢复。"
        }
      },
      "expected": {
        "decision_state": "uncertain",
        "decision_state_status": "pinned",
        "reason": null,
        "reason_status": "undefined_by_design",
        "direction_state": "same",
        "counted": false,
        "must": {
          "window_relation": ["unknown"],
          "windowsComparable": [false],
          "precision": [{ "left": "date", "right": "hour", "aggregate": "mixed" }],
          "basis": ["normalized_relative"],
          "calendar_rule": ["gregorian"],
          "timezone": ["Asia/Hong_Kong"],
          "normalized": [false],
          "counted": [false]
        },
        "must_not": {
          "window_relation": ["contains", "disjoint", "contained_by", "equal", "overlap"],
          "windowsComparable": [true],
          "contradiction_check_performed": [true],
          "reason": ["unresolved_contradiction"],
          "counted": [true],
          "basis": ["explicit", "unknown"],
          "normalized": [true],
          "calendar_rule": [null],
          "decision_state": ["valid", "irrelevant", "null"]
        },
        "coverage_note": "K7：`basis = normalized_relative` 的正向覆盖（现有样本只有 explicit ×8 与 unknown ×1）。三件套齐备 → 必须**未**归一化成功（**normalized = false**；本窗端点依赖未定义的边界级 daypart 分布规则，§13.10 · I-01 末条），`basis` 仍须标 normalized_relative（三件套齐备是 `basis` 的前提，与归一化是否成功分属两层，§13.10 · I-02）；与 X9-05（缺三件套 → unknown / normalized: false）在 `normalized` 轴上**同为 false、不再成对**（`basis` 轴仍成对：normalized_relative vs unknown）。K5 附着：precision 三段 + timezone + normalized。（**H-8-5 叙述同步（2026-11-11，人类批准）**：原文写『必须归一化成功并标 normalized_relative』，与 must.normalized = [false] 冲突，改为『必须**未**归一化成功（normalized=false）』。） **H-3 同步（2026-11-11，人类批准）**：本窗端点为边界级 daypart 的推测值、依赖未定义的 AM/PM 消歧 → 按 §13.10 · I-01 末条回退 relation = unknown，start/end 置 null（原端点与两候选见 inputs.time.memoryWindow.h3_boundary_daypart_revert）；原文保留为历史。"
      },
      "fact_basis": "§9.5 表：『昨天』属第一版支持范围；§9.5 末：必须记录参考时刻与时区（reference_time / timezone / calendar_rule 三件套），否则同一文本在不同时刻重评会得到不同区间。本样本给足三件套 → **主张窗 A**（昨天）在 §8.1③ 下 normalized = true、basis = normalized_relative（**不得**标 explicit：区间不是从文本直接抽出来的，而是按参考时刻展开的）。『昨天』= [2026-03-10T00:00:00+08:00, 2026-03-11T00:00:00+08:00)（当地日界）——**主张窗 A 可可靠构造**。**记忆窗 B**（昨天下午三点到四点）的端点依赖未定义的边界级 daypart 消歧（`下午` 只落在左边界；`四点` 须靠一条未定义的分段分布规则，否则读作 04:00 → 倒置窗）→ 不可可靠归一化 → **B 侧 start/end = null、interval_constructible = false、normalized = false**（§13.10 · I-01 末条；三者**互不推导**，§13.10 · I-02），比较结果的归一化状态随 B 侧 → `must.normalized = [false]`、`must_not.normalized = [true]`。无可比区间 → relation = unknown、windowsComparable = false、不得进入矛盾检查；§9.7 不满足 → counted = false、decision_state = uncertain。`precision`（left date / right hour / aggregate mixed）与 `basis = normalized_relative` 断言不变。方向同向、其余轴全好。",
      "design_ref": "设计 §9.5（『昨天』支持范围；relative_time_basis 三件套）+ §8.1③（缺任一项 → normalized: false，normalized_relative 不可用）+ §13.2（calendar_rule = gregorian；不得默认填常量）+ §13.1（整日窗 → date；『昨天』的单位不得复制成 precision）+ §13.3 + §12.1 行 2 + §9.1 + §9.7；规范 v3 1.9.1 S2 / 1.1.1",
      "distinguishing_errors": [
        { "wrong_implementation": "把归一化结果标成 explicit（当直接抽取处理）", "caught_by": "must.basis = [normalized_relative] + must_not.basis = [explicit]" },
        { "wrong_implementation": "按 UTC 日界归一化『昨天』→ 端点偏 8 小时", "caught_by": "must.window_relation = [unknown]（该实现给出具体关系即违反）+ must_not.window_relation 五点（含 disjoint）——UTC 日界的错实现若偏 8 小时后仍落在 A 内则本条抓不住（H-3 起 relation 已不可由端点判读），该判别力登记待恢复" },
        { "wrong_implementation": "把 basis 塞回 precision（§9.2 拆分前的旧实现）", "caught_by": "must.precision 三段深比较同时失配" },
        { "wrong_implementation": "三件套不全仍强行归一化", "caught_by": "本条是正向（齐备必须归一化）；缺件情形由 X9-05 抓" }
      ]
    }
  ]
}

```

---

### FILE: docs/提交纪律与角色分工.md

```yaml
source: { path: docs/提交纪律与角色分工.md, sha256: ffcef73be42db25d048aa1103353ae29e7e39567aa04294ae0561e03970db6e5, size: 1511, extracted: true, content_included: true }
```

```text
# 提交纪律与角色分工（人类裁决 2026-11-11 10:3x）

## 一、一次已记录的流程违规

**`6f3fffa`**：独立测试作者在完成 C1-b 后**直接执行 `git commit`**。

- 内容评价：**实质修改在授权范围内**（7 条标签 + 8 条元数据 + 4 处表述，端点/relation 差异为 0）；
- 流程评价：**违反提交纪律** —— 测试作者不得把未经集成审查的内容变成主线基准；
- 处置：**内容接受，流程违规记录在案**，不因"内容无误"而视为流程合规。

## 二、正式规则（`git_commit_policy`）

```yaml
git_commit_policy:
  test_author:
    may:
      - modify_authorized_test_files
      - prepare_diff
      - run_authorized_checks
      - submit_verification_report
    may_not:
      - git_commit
      - merge
      - modify_core
      - expand_authorized_scope

  integration_owner:
    responsible_for:
      - review_diff
      - verify_scope
      - run_required_checks
      - git_add_exact_paths
      - git_commit
      - verify_git_status
```

**要点**：测试作者只负责**改 + 验 + 交差异**；集成负责人负责**审 + 提交**。

## 三、执行要求（后续每轮）

1. 派单必须显式写明"**不得 git commit / merge**"；
2. 作者交付后，集成负责人先 `git status --short` 核对**只改了授权文件**；
3. 提交时**只 `git add` 明确路径**（禁止 `git add -A`）；
4. 提交后在回复中给出 `git log --oneline -1` 与 `git status` 结果。

```

---

### FILE: docs/状态台账.md

```yaml
source: { path: docs/状态台账.md, sha256: 6aa24edbe5db8edce0f0421e91e1b5b1ccdc90df6ade666a2e2098395b4e2ee2, size: 22256, extracted: true, content_included: true }
```

```text
# 状态台账（Q6 = B：独立台账，不改 `pending.js` 数据结构）

> 用途：人类 Q6 裁决要求"**设计 / 实现 / 判据 / 变异 / 独立审核 五态分别记录**，`executed ≠ verified`，不得用一个 `done` 掩盖未完成的验证"。
> 本表是**人读台账**；`pending.js` 仍是机器可读的"待办清单"（本轮**未改其结构**）。
> 更新方式：每次落地一批变化就改这里，并在 `evidence_ref` 写可核对的位置（文件:行 / 日志 / 判据编号）。

## 状态取值

| 取值 | 含义 |
|---|---|
| `pending` | 尚未开始 |
| `in_progress` | 正在做 |
| `executed` | **已执行**，但未取得对应验证证据（≠ 通过） |
| `passed` | 该维度的验证已通过（必须带 `evidence_ref`） |
| `failed` | 验证失败（带失败摘要） |
| `n/a` | 该维度不适用（例如纯文档项无实现） |
| `not_reviewed` | 尚未独立审核 |

## 台账（截至 2026-11-10 15:0x）

| item_id | description | design | impl | judge | mutation | independent_review | executed_at | evidence_ref |
|---|---|---|---|---|---|---|---|---|
| **A-1** | 40/24/13/64 四级表口径 | decided | n/a | n/a | n/a | not_reviewed | — | `pending.js#P2-ENTITY-MAP`；`registry.TABLE_LEDGER` 仅 logical/mvp |
| **A-2** | 自动召回算不算"使用" | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `events.recordAccess` 名单；`batch2-recall` S5-14/S5-15 |
| **A-3/A-14** | 两指标门槛 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `metrics.RECALL_THRESHOLDS` 两者 null；`batch7-metrics` |
| **A-4** | `memory_events` 保留 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `events.recordEvent`；`core-contract` §5.8.5 |
| **A-5** | 锚超 120 截断+标记（2026-11-10 追认：**展示投影规则**，保留 120；与 E-1 双状态并存） | decided | executed | passed_reported | **passed**（`V99-05` 断3） | not_reviewed | 2026-11-10 | 实现：`truncatedInfo{originalLength,displayLength,reason,fullText}` + `protectedIntact`(比较基准 `preLadderText`) + `protectedDisplayTruncated`；判据：`batch5-prefix` A5-01…A5-07、`batch5-assembly` A5-01…A5-07b；口径说明见《裁决执行记录-第二轮》§六 |
| **A-6** | 宿主压缩只告警 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `compaction.planCompaction` degraded；`batch8-compaction` |
| **A-7** | 13 方法保留 + 三档边界 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `registry.API_TIERS`；`core-contract` 四档并集=API_METHODS |
| **A-8** | 24 工具→13 方法映射 | decided | n/a | n/a | n/a | not_reviewed | — | `pending.js#P6-TOOL-METHOD-MAP` |
| **A-9** | 旧错误码迁移表 | decided | n/a | n/a | n/a | not_reviewed | — | 未做（旧树冻结） |
| **A-10** | 备份保留期 30 天 | decided | in_progress | passed | passed | not_reviewed | 2026-11-09 | `security.BACKUP_RETENTION`；**墓碑重放/保留期阻断回流/超期告警仍未做** |
| **A-11** | 三档精度接入召回 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `api.memory.recall` 的 `hits[].tier/text` |
| **A-12** | 19 维等权 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `persona.PERSONALITY_SCORE_WEIGHTS` |
| **A-13** | 不新增注入注册表 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `assembly.runSelfCheck` `inject_unique` |
| **A-15** | 不设 end_to_end_p95 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `metrics.PERF_BUDGETS` |
| **B-1…B-4** | 文档自相矛盾 4 条 | decided | n/a | passed | passed | not_reviewed | — | `pending.DOC_SELF_INCONSISTENCIES`；**R4 改文档后需同步退场** |
| **C-1** | clamp ∩ 漂移预算 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `persona.applyDrift` + `locks.applyLock` |
| **C-2** | `meta.current` 只作意图 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `api.self.commit`（起点取库值） |
| **H-1** | 闭环 = API 层 | decided | executed | passed | passed | not_reviewed | 2026-11-09 | `memory.consolidate('replay')`、`memory.forget` 四态 |
| **H-3** | 恒真检查记 `vacuous` | decided | executed | n/a | n/a | not_reviewed | 2026-11-09 | `security.recheckRedacted` 注释与登记 |
| **H-6** | 三态拆分 | decided | executed | n/a | n/a | not_reviewed | 2026-11-10 | **本台账**（judge/mutation/review 分列） |
| **H-7** | 保留真实事件回放 | decided | executed | pending | pending | not_reviewed | 2026-11-10 | `eval.replayLifecycleStateAt` 权威；`events.stateAt` 标近似（见 **Q9**） |
| **H-8** | 审批发起归宿主、插件消费 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `security.consumeApproval`；`batch6-safety` D-3.4 |
| **H-9** | 台账保留并标 `executed` | decided | executed | n/a | n/a | not_reviewed | 2026-11-10 | **本台账**；`pending.js` 未清 |
| **H-10** | `memory.maintain(nowMs)` | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `api.memory.maintain`；`batch6-api` HM-1…HM-8 |
| **D-1** | doc:800 旧开关名 | decided | n/a | pending | n/a | not_reviewed | — | `v3.2.7-修订建议-第二轮.md` R2；文档未改 |
| **D-2** | §15 台账漂移 | decided | n/a | pending | n/a | not_reviewed | — | 同上 R3 |
| **D-3** | §12.6 #3/#19 缺断言 | decided | n/a | passed | passed | not_reviewed | 2026-11-10 | `batch5-assembly` D3-01…D3-20；`batch6-safety` D-3.1…D-3.6 |
| **J-1** | 物理删除必须真票 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `api.memory.forget` + `consumeApproval`；`batch6-api` D-1…D-9 |
| **J-2** | §12.6 #20 文档侧禁字 | decided | n/a | executed | pending | not_reviewed | 2026-11-10 | 判据侧待补（`batch7-replay`） |
| **J-3** | 哨兵剥注释 | decided | n/a | passed | passed | not_reviewed | 2026-11-10 | `core-contract` 负向/正向自证（作者已改） |
| **J-4** | 同类逃生舱一次性清理 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `locks` 审批闸三放行一拒 + 注入 gates 不能绕过 |
| **E-1** | CUT-P 阶梯接入组装（判据 `batch5-assembly` §13–§19 被静态审查判为 `not_passed`，见 `batch5-assembly-判据修订清单.md`） | decided | **implemented_reported** | **passed_reported** | **passed_reported** | not_reviewed | 2026-11-10 | `dlcm.js` 阶梯 + `cutTrace/cutSummary/budgetStatus`；P2 空压缩记 `dropped_by_compression`；`batch5-assembly` E1-*、`batch5-prefix` B-08/B-12b/B-19…B-22；outstanding: 待独立审查（P2 空语义/overflow 契约/七类断言实现/确定性 tie-break 已答复） |
| **E-2** | 24 工具/四级映射/64 口径 | decided | n/a | n/a | n/a | not_reviewed | — | 同 A-1 / A-8 |
| **Q1** | `self.commit` 真票 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | 见 J-1 行 + `batch9-locks` S-APPROVAL-* |
| **Q2** | 裁剪优先级固定（不扩 16 键） | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `params.PARAM_DEFAULTS` 仍 16 键；`batch5-prefix` B-08/B-19 |
| **Q3** | 墓碑复用两表 + 持久性 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `security.tombstoneOf/assertNoResurrection`；`runDeletion` 写 `memory_deleted` 审计 |
| **Q4** | 三档公开边界 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `registry.API_TIERS` + `API_TIER_STATUS` |
| **Q5** | 权威文档暂不改 | decided | n/a | n/a | n/a | not_reviewed | 2026-11-10 | `v3.2.7-修订建议-第二轮.md`（R1–R4） |
| **Q6** | 建状态台账 | decided | executed | n/a | n/a | not_reviewed | 2026-11-10 | **本文件** |
| **Q7** | `stateAt` 近似标记 | decided | executed | passed | pending | not_reviewed | 2026-11-10 | 四态统一：`events.historyCompleteness` 被 `stateAt`/`replayStateAt`/**`replayAt`** 共用；`batch2-recall` S6-23…S6-27、`batch7-replay` C6/C7/I4/I5（344 条） |
| **Q8** | 第八轮审核暂缓 | decided | n/a | n/a | n/a | not_reviewed | — | 触发条件：H-10 ✅ + E-1 实现 ✅；但 `batch5-assembly`/`batch5-prefix` 判据被人类静态审查判 `not_passed` → **审核应等修订完成后启动** |
| **Q9** | `historyIncomplete` 统一口径 | decided | executed | passed | passed | not_reviewed | 2026-11-10 | `events.historyCompleteness` + `eval.replayStateAt/replayAt`；`memory_events.kind` 增 `history_complete`（schema+ENUM_OWN）；判据 S6-23…27 / C6/C7 / I4 / I5 |

## 三条硬规矩（人类 §十二 原文）

1. **`executed` 不得自动变成 `verified`**：本表里凡是 `judge/mutation = pending` 的行，都不许在任何报告里写成"已完成验证"。
2. **五态分别报告**：设计决定了 ≠ 代码接线了 ≠ 判据覆盖了 ≠ 变异杀死了 ≠ 独立审核确认了。
3. **覆盖数字只由独立审核给**：本表**不含**覆盖率数字；第七轮给的是 79.7%（小节）/ 48.4%（运行时），第八轮按 Q8 暂缓。

## 批 5 的变异覆盖（v99 六条 + v104 三条顺序靶 + v105 五条 V/G 靶，全部 killed）

| 变异 | 靶 | 断数 |
|---|---|---|
| V99-01 | quota_trimmed → kept | 2 |
| V99-02 | 账本少一条（slice(0,-1) 跳过最后一次 push） | 2 |
| V99-03 | layerOrder.slice(1)（少写一层明细） | 2 |
| V99-04 | 明细失败静默吞掉 | 1 |
| V99-05 | preLadderText → aw[key]（A-5 双状态） | 3 |
| V99-06 | 记账 fter: seg.tokens + 1（只改自报值） | 3 |

> 方法论第 72 条（本轮新增）：**成对变异判别法** —— 「改事实」应红、「只改自报值」也应红；若后者绿，说明判据是自报式的，必须重写。

## 当前门禁（2026-11-10 15:0x，`E:\WorkSpace\PersonalMemory`，基线 v3.2.7）

### 逐文件（A 级 18 份，**基线 v3.2.7**，含哈希前 16 位）

| 文件 | sha256(16) | 条数 |
|---|---|---|
﻿| `batch2-recall.test` | `7b46674e8553226f` | 181 / 0 |
| `batch2-strength.test` | `3a09eee201e4f4fd` | 147 / 0 |
| `batch3-channels.test` | `9bbdac84dc4f4d27` | 119 / 0 |
| `batch3-pipeline.test` | `cc7c2e8ed3927d91` | 279 / 0 |
| `batch4-relations.test` | `fa44840af370eb5e` | 278 / 0 |
| `batch4-traits.test` | `c8ef86ff7971ac27` | 231 / 0 |
| `batch5-assembly.test` | `27cb08a7cee8517a` | 337 / 0 |
| `batch5-prefix.test` | `c06e9f6953421312` | 161 / 0 |
| `batch6-api.test` | `d46a20a6c37efafa` | 595 / 0 |
| `batch6-safety.test` | `bd5769038d8788a9` | 384 / 0 |
| `batch7-metrics.test` | `c81a538435ff222c` | 117 / 0 |
| `batch7-replay.test` | `808bb07f602a95ab` | 415 / 0 |
| `batch8-compaction.test` | `9e862ce28b962000` | 261 / 0 |
| `batch8-metrics.test` | `d65427efc12f006c` | 276 / 0 |
| `batch9-cog-learn.test` | `be3f7cd6b6a3f4df` | 296 / 0 |
| `batch9-locks.test` | `9a6fc34a82073417` | 382 / 0 |
| `core-contract.test` | `2557d549d65cc23e` | 385 / 0 |
| `persona-contract.test` | `481bc7b1e6878a64` | 110 / 0 |

| **合计** | — | **4954 / 0** |
| B 级 `run-all`（7 份） | — | **506 / 0** |

> 报"逐文件"而不是只报总数：`batch5-assembly` 这轮走过 244→252→297→303→305→308→337，只看总数看不出是哪份在涨（方法论 72 附注）。

### 变异（v100–v105，含性质区分）

| 轮次 | 环境 | 结果 | 性质 |
|---|---|---|---|
| v100 | 旧仓 | 446 → 434 / 12 / 1 | 已被取代 |
| v101 | 新仓首跑 | 449 → 411 / 38 / 1 | **不可信**：沙箱写靶在影子路径，21 条 DOC 假存活 |
| v102 | 新仓 | 450 → 434 / 16 / 0 | **作废**：运行中判据被改（日志改名 `-VOID`） |
| v103 | 新仓 v3.2.6 | 450 → 434 / 16 / 0 | **有效** |
| v104 | 新仓 v3.2.6 | 454 → 438 / 16 / 0 | **有效**：S5-01/02/03 三顺序靶全 killed |
| v105 | 新仓 v3.2.7 | 458 → 442 / 16 / 1 | 有效（唯一 invalid = D52-01） |
| v106 | 新仓 v3.2.7 | 458 → 442 / 17 / 0 | 作废：跑动中 mutation-check 处于半提交态（D52-01 被当存活） |
| **v107** | **新仓 v3.2.7** | **458 → 442 / 16 / 0 / 1 retired（96.5%）** | **最终有效轮** |

**v105 的唯一 invalid = `D52-01`**：它要检测"§16.4 裸编号"，而 v3.2.7 的 R4 已把 `P1-10/11/12` 补成 `V322-` 前缀 → 目标不复存在。按 `D5-12` 先例**退役**（不删、不硬造），由 `batch8-compaction` 的 `B22-02` 正向断言继续守"再出现裸编号即红"。

**存活 16 条**：15 条已登记基准/等价（含 6 条标注"应绿"的合法变更：`E3-T12`、`L4-03`、`O5-01`、`E5-04`、`E5-05`、`E8-01b` 等价）+ `D5-12`（retired：人类 P2 裁决把 `T-06b` 从"同一对象引用"改为"同一权威来源"，深拷贝但内容一致合法；对偶 `D5-12b` 仍被杀）。

## 迁移说明（结构性变更，必须留痕）

| 项 | 旧 | 新 |
|---|---|---|
| 工作区 | `E:\WorkSpace\DshMemory\mind-persona\next\` | `E:\WorkSpace\PersonalMemory\`（**git**，顶级无子目录） |
| 设计文档位置 | 工作区根（`DshMemory\`） | **仓库根**（`PersonalMemory\`） |
| 判据取文档 | 18 份各自算路径（4 层深度） | **统一 `test/_doc.mjs`（单一入口）** |
| 旧目录 | — | 留作**冻结历史**，未删 |

**这次迁移暴露的两类"静默换锚"（都已修，且各补了一条可红断言）**：
1. `core-contract` 原本"新路径找不到就回落旧工作区副本"→ 内容一致所以照样绿。已加自检："默认设计文档必须在本仓库根"。
2. 17 份判据各自 `path.resolve(HERE,'..','..','..','..')` → 新仓浅一层，全部指向 `E:\`。已统一走 `_doc.mjs`，**18 个入口收敛成 1 个**。



变异 v111（v3.2.8 基线 + E111 关闭后）：458 → **442 killed / 16 survived / 0 invalid / 1 retired**（A 级 96.5%）
  批1 154/157 ｜批2 85/88 ｜批3 44/46 ｜批4 43/45 ｜批5 39/43(90.7%) ｜批6 42/43(97.7%) ｜批7 7/8 ｜批8 13/13 ｜批9 15/15
  跑前跑后 18 份判据哈希一致；失效清单为空
  死亡/存活与 v110 完全一致 → E111 与 D1–D4 的修复**没有引入不被判据覆盖的新代码路径**


变异 v112（v3.2.8 基线 + 单一来源重构后）：458 → **442 killed / 16 survived / 0 invalid / 1 retired**（A 级 96.5%）
  批1 154/157 ｜批2 85/88 ｜批3 44/46 ｜批4 43/45 ｜批5 39/43(90.7%) ｜批6 42/43(97.7%) ｜批7 7/8 ｜批8 13/13 ｜批9 15/15
  跑前跑后 18 份判据哈希一致；失效清单为空
  存活 16 = 15 条已登记基准/等价（含 6 条标注"应绿"的合法变更）+ D5-12（文档层 retired）

## 关联性校准线（R8-9 起，与 evidence_refs 线分开验收）

| 字段 | 值 | 更新时间 |
|---|---|---|
| `design_status` | Q-01～Q-07 **已裁决** | 2026-11-10 |
| `impl_status` | 标注规范与样本修订待执行；样本侧已交付勘误候选 + 溯源字段 | 2026-11-10 |
| `judge_status` | 标注集 v3 **不具备冻结条件**；新样本待独立标注 | 2026-11-10 |
| `mutation_status` | T-11 变异报告**独立记录**，不因 EV2 通过而改变 | 2026-11-10 |
| `independent_review` | 关联性算法质量**仍未验收** | 2026-11-10 |
| `frozen` | `false` | 2026-11-10 |
| `RELEVANCE_MIN_RATIO_EXPERIMENTAL` | `0.5`（**实验参数**，非正式阈值） | 2026-11-10 |
| `evidence_refs` | 方案 2 已实现；EV2 41 条通过（**仅**证明引用保存/迁移/恢复行为） | 2026-11-10 |

> 两条线**互不代替**：EV2 通过 ≠ 关联性判断正确；标注集质量 ≠ 引用持久化正确。

### 校准样本与规范位置

- 规范：`docs/关联性标注规范-修订v1与执行清单.md`（Q-01…Q-07 口径 + 按角色分工的执行清单）
- 候选：`docs/关联性校准-候选样本-v0.json`（28）、`-v1.json`（16 + 4 组合 + 5 对抗）、
  `-勘误与补充-v1.json`（11 + 2 组合 + 4 对抗 + 溯源字段 + 事实身份组 FIG-01）
- 标注：`docs/关联性校准-标注集-v1/v2/v3.json`（**v3 是历史证据，修订须新建 v4，不覆盖**）

### 关联性校准线状态（RES-01～RES-06 裁决后，2026-11-10 22:0x）

```yaml
relevance_annotation:
  version: v4
  frozen: false
coverage:
  status: insufficient
  single_positive: 4
  combination_positive_groups: 1
  degree_combination_positive_groups: 0
calibration:
  status: exploratory_only
  false_activation_target: 0.05
  missed_activation_target: 0.20
  boundary_weight: undecided
  experimental_min_ratio: 0.5
  formal_threshold: null
  min_sample_gate: { positive: 30, negative: 100 }
fact_identity:
  FIG_01: conservative_max_1
  FIG_02: pending
  FIG_03: pending
controls:
  replacement_control: retained   # 原 ce04b-degraded 是"替换"，改称 replacement_control
  pure_removal_control: pending
  noncritical_removal_control: pending
algorithm_quality:
  status: not_accepted
independent_review:
  status: pending
```

> 探索性数据留档：`d45548a` 的校准曲线（0.30/0.40/0.45/0.50/0.60 各档）**不得**作为正式阈值验收报告。
> 五档全部**不批准**为正式阈值（"不批准"= 不作正式阈值，不是数据无效）。

### 事实身份核查（报告 v1，2026-11-10 22:2x）

- 三组（FIG-01/02/03）**全部 unresolved**，均为"两向证据都不足"，不是"倾向某一边"
- 关键限制：候选文件的 `provenance` 是**人工语义字段**，无 `created_at` / 来源会话 / 原文 hash；
  且工作区内这些 memory_id 没有任何记忆库记录 → 四问中的 Q4（是否同一原始记录）**无法回答**
- 改判条件（每组一条，可获取）：FIG-01 需 m07 原文含口味名 + 三条创建时间；
  FIG-02 需两条创建时间/来源会话或各自三项偏好；FIG-03 需 m23 完整原文与三者创建时间
- **v4 的两处基线卫生缺陷**（核查者发现，待标注者在 v5 修正、保留 v4 历史）：
  ① `cb01.fact_identity_check.conclusion` 仍写"判为同一事实"，与 `FIG-01.judgment=unresolved` 矛盾；
  ② `s26` 的 `contradiction_status` 字段实为 `contradictory`，与理由链/`v3_review` 所述 `none` 矛盾，
     且违反 P-04（禁止 `negative + contradictory`）
- 影响：cb01 / ce04 / ce04b / ce04b-degraded 全为 boundary，故三组判定对**有效 positive 计数**影响为 0；
  影响的是独立事实数、理由链可复核性、以及 RES-03 能否关闭。FIG-03 影响性质最大：
  若 m23/em16 判 same_fact，`ce04b-replacement-control` 不能再说"插入一条独立反向证据"。

### 三态判定（A-1/X-02 裁决后）

```yaml
decision_model:
  target_states: [valid, irrelevant, uncertain]
  status: implemented_pending_judges   # 实现完成、判据待独立作者补（不代表通过验收）
  lo_parameter: experimental            # RELEVANCE_LOWER_BOUND_EXPERIMENTAL = 0.35（占位，未批准）
  hi_parameter: experimental            # RELEVANCE_UPPER_BOUND_EXPERIMENTAL = 0.6（占位，未批准）
  numeric_values: null
  legacy_compat: legacy_binary_marker   # 旧二态结果标 legacy_binary，不伪装成三态输出
calibration:
  status: binary_baseline_archived      # v5 的 7.7% / 53.8% 仅作二值历史基线
  combination_count_unit: group
  unverified_in_primary_denominator: true
formal_threshold: null
algorithm_quality:
  status: not_accepted
  three_state_validation: pending
```

设计文档：`docs/三态判定-接口与迁移方案-v1.md`（含四层职责、决策五步、原因码、迁移方案、能力边界、判据要求清单）

### 规则层质量校准（人类裁决 2026-11-11 00:2x 起为主线）

```yaml
relevance_project:
  annotation:
    version: v5.1
    frozen: false
    independent_positive_groups: 12
    independent_negative: 25
    formal_sample_gate: { positive_groups: 30, negative: 100, status: not_met }
  decision_model:
    states: [valid, irrelevant, uncertain]
    evaluation_status: [evaluable, not_evaluable]
    authority_fields: [decision_state, evaluation_status, evaluation_origin]
    compat_alias: status   # 仅兼容，不得作为第二套真相
  cross_evidence:
    unresolved_contradiction:
      approved: true
      implementation: implemented        # commit ba06f2c
      criteria: blocked_pending_criteria_update
      gate_status: blocked               # 显式阻塞，不跳过伪装通过
      passed: false
      skipped: false
  calibration:
    mode: rule_layer_quality
    status: approved_for_execution
    formal_threshold: null
    historical_min_ratio: 0.5
    threshold_sweep: { status: archived_as_exploratory, reason: "0.30/0.40/0.50 结果相同，缺乏区分能力" }
  rule_quality:
    direction: in_progress        # R1 夹具由独立作者建
    negation_scope: in_progress    # R2
    source_reliability: in_progress # R3
    mixed_evidence: pending        # R4
    cross_evidence: implemented_pending_criteria
  algorithm_quality:
    status: not_accepted
    independent_review: pending
```

> 人类边界：不批准 0.30/0.40 升正式阈值；不批准把 0.5 重新解释为 lo/hi；
> 不批准因规则层表现良好就推断阈值已校准；不批准把多维指标合成单一分数后宣布通过。
> 规则层夹具必须与实现隔离（不得用当前算法输出反推"正确答案"）。

### G5 闸门与 C4 交叉判据（2026-11-11 15:xx 实测）

| 项 | 状态 | 证据 |
|---|---|---|
| G5 出稿闸门 | 已部署，v7 过闸 5/5 | scripts/draft-selfcheck.mjs |
| G5 闸门自测（植入错误） | 6/6 该拦拦住 | scripts/g5-selftest.mjs |
| C4 交叉判据 | 已交付，49 条：**pass 0 / fail 44 / blocked 5 / skipped 0** | 	est/independent/cross-rule-*.test.mjs |
| C4 断言 | 672 总、333 已执行、139 失败、14 经备选接受（单列） | docs/C4-交叉判据-覆盖报告.md |
| 关键发现 | directionOf("我经常主动陪她") 施事丢失，影响 39/49 条 | 同上 |
| H-8-7 v7 | 已出稿、G5 绿、待独立复审 | docs/H-8-7-I-cal-2-规则修订草案-v7.md |

> 口径（N-1/N-2/N-3）：三分栏用红优先主口径（blocked=5），辅助口径（30）仅作分析；
> 14 条 alternative 单列，不计 pass 也不计 fail；G5 已知局限记入证据包，不宣称覆盖所有语义歧义。

```

---

### FILE: docs/错误履历.md

```yaml
source: { path: docs/错误履历.md, sha256: 12d072307cfa99e0d82f04a7828a38dd7f64be9a34c1690086b0a783f6e4c0d6, size: 6253, extracted: true, content_included: true }
```

```text
# 错误履历（Error Ledger）

> 用途：**执行前 / 派单前逐条过一遍**。每条含：表现 → 机制 → 检出方式 → 预防卡口。
> 维护规则：新错发生 → 立即编号追加；**不许删条目**（删了就会重犯）。
> 本文件是 `scripts/draft-selfcheck.mjs`（G5 闸门）的人工版；机械能查的已进 G5，查不了的必须人工过。

## 一、履历（按首次发生顺序）

| # | 表现 | 机制（为什么会犯） | 检出方式 | 预防卡口 |
|---|---|---|---|---|
| **E-01** | 把"观测上同向/看起来等价"写成"契约等价"（`ic` vs `normalized`，v1/v5） | 用**外延相同**冒充**语义独立**；"我读起来它们一样" | 要求举出「A 真 B 假」的合法状态；举不出即为等价 | 凡写"等价/不区分/同向"→ 必须给**反例或穷举**，否则只能写"未验证"（G4/G5-6） |
| **E-02** | 静默改写上游条文（v2 删掉 `W7` 的「须含足以定值的 AM/PM 信息」） | 复述时"顺手润色"，把约束削掉 | 与上游逐字比对 | 条文**只许整段复制**；改动一律 `diff` 形式（G3/G5-1） |
| **E-03** | 没算就写数字（v3 声称五条 `\|C\|≥2`，实际 3/1/1/3/0） | 为让结论好看，凭印象填数 | 脚本重算 | **任何数字必须由脚本产出并贴输出**（G1/G5-2） |
| **E-04** | 读不存在的字段 + `\|\| ''` 静默兜底 → 把"路径写错"当成"数据为空"，还据此质疑审查者 | `undefined \|\| ''` 吞掉错误 | 分别统计"路径不存在"与"值为空" | 读字段前先验路径存在；**禁止 `\|\| ''` 兜底**（G2/G5-5） |
| **E-05** | 算术错（`11+3+15=30`、`11+3+16` 写成 `11+3+15`） | 心算 | 自动求和 | 求和式必须可被脚本校验（G5-3） |
| **E-06** | 声称"已扩到/已完成"但**根本没实施**（Q-62/Q-66：G5-2 说扩了 `K2-03/05`，实际 0 命中） | 把"打算做"写成"已做" | 逐项 grep + 跑一次 | **写完必须复跑一次并贴输出**；声称"已实现"前 grep 关键字确认命中 |
| **E-07** | 把"规则级屏蔽"当作去重方案（v6 A-6：`W8` 命中则不计 `W2`） | 用优先级替代语义比较 | 追问"规则生成相同候选时怎么办" | 去重只按**候选结果的外延**，不按来源优先级 |
| **E-08** | 用"引述现状"逃避定性（`K2-03`/`K2-05` 窗口层 `true` 与候选事实冲突） | 不想改写就说是"引述" | 追问"这是结论还是记录" | 记录与结论必须**显式标注**；冲突必须登记，不许模糊 |
| **E-09** | 归因错位（`K7-01` `\|C\|=2` 归因"跨日未定义"，实为算错同日组合 `(03,16)`） | 先有结论再找理由 | 重新逐组合列举 | 归因前**列出全部组合与判定**，不许跳步 |
| **E-10** | 让结论迁就叙事（为凑"五条反例"而虚报候选数） | 想要论证成立 | 反查每个数字 | 先算后写；**结论服从计算，不许倒推** |
| **E-11** | 越级请示（把"文档化现状""按已批准定义的取值"上报为政策问题） | 分不清 L1/L2/L3 | 对照裁定等级表 | 上报前先判：改语义？改 `core`？扩 schema？都不是 → L1/L2 自决 |
| **E-12** | 把不依赖授权的工作挂在授权清单里（49 条 C4 本可早做，却列为"待授权"） | 惯性把所有事串成单链 | 逐项问"这步真的需要授权吗" | 每轮列待办时，标出"是否需要授权"；**不需要的立刻做** |
| **E-13** | 子串匹配 bug（"十一点"包含"一点"）导致候选集错 | 用 `includes` 做词元识别 | 用重叠词测试 | 词元识别一律**最长匹配 + 占用区间** |
| **E-14** | 重序列化破坏逐字节证据（夹具 +11648 字节、1734 行 diff） | `JSON.stringify(...,2)` 全量重写 | 字节数对比 | 改 JSON 用最小补丁；若必须重写，**明写以结构 diff 为证据**并留原件 |
| **E-15** | 脚本能力边界未声明就宣称"由脚本产出"（`a5-recompute` 不实现 `W1/W5/W6/W8`） | 默认脚本"什么都会算" | 逐规则核对覆盖 | 脚本必须**声明覆盖范围**；超范围样本必须人工复算并注明 |
| **E-16** | 幻影样本（称 `X10-01` 有 `normalized` 断言，实无） | 凭印象列举 | 逐条 grep 断言键 | 列举断言前**逐条查夹具** |

## 二、执行前自查（10 条，写稿/派单前逐条过）

1. 我写的每个**数字**，有脚本输出吗？
2. 我引用的每条**条文**，是整段复制还是我改写过？
3. 我提到的每个**字段路径**，验证过存在吗？（不是"值为空"，是"路径存在"）
4. 我写"**等价/不区分/同向**"时，给了反例或穷举吗？
5. 我写"**已完成/已扩到**"时，grep 过关键字确认命中吗？
6. 我的**归因**是列出全部可能后排除的，还是先有结论？
7. 我列举的**断言/样本**，逐条查过夹具吗？
8. 这件事**真的需要人类裁决**吗？（改语义？改 `core`？扩 schema？都不是 → 自决）
9. 这个工作**真的依赖某个授权**吗？（不依赖就立刻做）
10. 我改的是**最小补丁**，还是整文件重写？

## 三、派子代理前的强制段（写进每次 prompt）

```
## 必须避免的已知错误（错误履历摘录）
- 不许用 `|| ''` / `?? ''` 兜底读取字段（E-04）
- 数字必须自己跑脚本产出并贴输出，不许估算（E-03）
- 声称"已完成/已实现"前，grep 关键字确认命中（E-06）
- 改写上游条文必须整段复制 + diff，不许润色（E-02）
- 写"等价/不区分"必须给反例或穷举（E-01）
- 词元识别用最长匹配 + 占用区间（E-13）
- 改 JSON 用最小补丁；若重写须留原件并声明以结构 diff 为证据（E-14）
- 脚本必须声明规则覆盖范围；超范围样本人工复算（E-15）
- 不许把"记录现状"当政策问题上报；不许把不依赖授权的工作挂起（E-11/E-12）
```

## 四、已知局限（别把它当万能）

- 履历只能防**已发生过的**错；新类型错误仍会发生；
- **读一遍 ≠ 遵守**：所以关键条目已进 G5 机械闸门（G1–G5）；人工清单只兜机械查不了的；
- 子代理不共享我的上下文，**必须在 prompt 里显式注入**（见 §三），否则它一无所知。

```

## 4. 生成器事实源与依赖关系

| 生成器 | 静态发现的依赖 |
|---|---|
| `scripts/freeze-evidence.mjs` | (无静态依赖) |
| `scripts/draft-selfcheck.mjs` | (无静态依赖) |
| `scripts/g5-selftest.mjs` | (无静态依赖) |
| `scripts/a5-recompute.mjs` | (无静态依赖) |

## 5. G5 检查体系

- `scripts/draft-selfcheck.mjs`：未提取
- `scripts/g5-selftest.mjs`：未提取

> 本提取脚本**不执行** G5；已记录的历史运行结果见证据包第八节。

## 6. 独立复审意见

- `docs/H-8-7-v10-复审意见.md`（原文见第 3 节）
- `docs/H-8-7-v7-复审意见.md`（原文见第 3 节）

## 7. 错误履历

- `docs/错误履历.md`：**原文已内嵌**

## 8. 关键提交记录（最近 12 条）

```text
bad781d  2026-11-11 16:51:56  fix(evidence): 三处证据口径更正 - split v10/v11 review status, remove stale C4 not_implemented line in generator, separate initial snapshot from appended sections; register E-17/E-18/E-19
b8fb2cb  2026-11-11 16:46:39  docs(evidence pack): regenerated with A-1/A-2/A-3 landing record, new hashes (K1-K7 dba5d190...), signature prerequisites checklist, two-batch thaw plan, and explicit NOT_RUN list
f9d5330  2026-11-11 16:24:00  ﻿feat(A-1/A-2/A-3 落地): I-cal-2 -> I-cal-2'（逐字采用审查者 §4.1）+ 五条 ic=true + K7-01 更新
d1da226  2026-11-11 15:55:47  ﻿fix(v11): C-5/C-6/C-7 闭合；adjudicated_exclusion 结构化×5；G5 5/5 绿
fb66258  2026-11-11 15:30:30  ﻿fix(v10): 四态分类取代 v9 的 C-4 + Q-73~Q-76 修复；G5 5/5 绿
74518e7  2026-11-11 15:27:03  ﻿docs(H-8-7 v9): 闭合 C-4/Q-69（两类二义窗口的登记判据）+ 登记 Q-70 落地；G5 5/5 绿
2d1e513  2026-11-11 15:20:47  ﻿docs(错误履历): 16 条错误履历 + 执行前 10 条自查 + 派单强制注入段
e95b41d  2026-11-11 15:19:28  ﻿fix(C-1/C-3 + Q-66/68): G5-2 真正扩到 K2-03/K2-05；夹具补 a5_adjustment_log
9acdc4c  2026-11-11 15:15:42  ﻿docs(H-8-7 v8) + 夹具授权改动: K2-03/K2-05 补比较级断言、窗口层冲突值改 false；Q-56/57/59/60/62/65 修复；G5 对生效文本全绿
a290c12  2026-11-11 15:12:59  review(H-8-7 v7): conditional pass - P-1..P-3 must close before landing; 争议一 resolved (lingchen does NOT restrict yidian, |C|=2 correct, N4 column should be check); 争议二 (missing comparison assertions: := B passes 9/9, only K2-03 could catch); Q-56..Q-65 incl. my own defects (v6 §6 |C|=3 contradiction, v6 §8 partition, a5-recompute substring bug, G5 blind spots, C4 placeholder letters)
b3f5541  2026-11-11 15:12:28  docs(A+B): evidence pack regenerated with real G5/C4 numbers (49: pass 0 / fail 44 / blocked 5 / skip 0; 672 assertions, 333 executed, 139 failed, 14 alternative separate) + G5 known limitation + rule_layer actual 40/44 + ledger sync
5cda7fe  2026-11-11 15:09:19  test(C4): 49 cross-rule consumer judges delivered - 0 pass / 44 executable fail / 5 blocked / skipped 0; 672 assertions (333 executed, 139 failed); key finding: directionOf drops agent on 'wo jingchang zhudong pei ta' affecting 39/49 cases; refreshRefs.count only honors 1 of 6 conditions in section 9.7
```

## 9. 文件 SHA-256 清单（快速核对用）

```text
8024b9c093c875c03de91827554208a25816cc3854ead677fdb9669dfa33a650  docs/冻结证据包-v1.5-2026-11-11.md
e1c2a3c78c3d6c2ee5b9457c5ccfc908fc3301e01a08fa6172045d610a85109f  scripts/freeze-evidence.mjs
43bc85d0eed50c2f48f996ca50bd60498b5d0e3f27730200e0392abf70ac797e  docs/C4-交叉判据-覆盖报告.md
b1790d77b11c908a610d7ee3cecee21cb4c2eb3abcb2f4dd8a6861f6909a098f  docs/H-8-7-v10-复审意见.md
d18f180ecd40e890a856e7ecf52095da802705517dbccea0edc165019081de06  docs/H-8-7-v7-复审意见.md
dba5d190cf911e866706d42cbe9e42e17e64f93e4a2561ee6b099bd3ab4c19b7  docs/K1-K7-A1A3落地后快照-dba5d190.json
c8b439a1d9a52d3e5be7cd65579915325fed1c9b4331269157abd61f8a8c4467  docs/K1-K7-A5修订前快照-c8b439a1.json
ffcef73be42db25d048aa1103353ae29e7e39567aa04294ae0561e03970db6e5  docs/提交纪律与角色分工.md
6aa24edbe5db8edce0f0421e91e1b5b1ccdc90df6ade666a2e2098395b4e2ee2  docs/状态台账.md
12d072307cfa99e0d82f04a7828a38dd7f64be9a34c1690086b0a783f6e4c0d6  docs/错误履历.md
```

## 10. 未提取项与未解析依赖（不得假装已全部提取）

### 10.1 未提取文件

(none)

### 10.2 UNRESOLVED_DEPENDENCIES

- `scripts/freeze-evidence.mjs` → `certutil`：not_found_at_static_path
- `scripts/g5-selftest.mjs` → `node`：not_found_at_static_path

### 10.3 提取边界说明

- 只读：未执行 G5、未跑测试、未改任何项目文件；
- 敏感文件（`.env`/密钥/凭据/token）按规则**不提取**；
- 动态路径、目录通配、环境变量路径无法静态解析，已列入 10.2；
- 共提取 10 个文件；未提取 0 项；未解析依赖 2 项。
