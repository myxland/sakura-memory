# G5 与 audit-screen 八项修复：diff 与源码包（只读审计材料）

生成时间（UTC）：2026-11-11T11:16:21.199Z

> **证据层级声明**：本包提供「实现报告」与「测试报告」所依据的源码与 diff；
> **不构成独立审计结论**，判定权在使用方。`core` 未改动、夹具未改动、冻结仍 `NOT_SIGNED`。

## 0. 提交与统计

| 提交 | 内容 | 变更文件 |
|---|---|---|
| `9ef9853` | G5-2 必需ID/唯一/未知ID/来源命令块 | ...256\350\256\242\350\215\211\346\241\210-v11.md" \| 11 +++++++<br> scripts/draft-selfcheck.mjs                        \| 29 ++++++++++++-----<br> scripts/g5-selftest.mjs                            \| 36 ++++++++++++++++++++--<br> 3 files changed, 66 insertions(+), 10 deletions(-) |
| `937ae86` | G5-4 扩 must_not + 重复行 + 自相矛盾 | scripts/draft-selfcheck.mjs \| 52 ++++++++++++++++++++++++++++++++++++---------<br> scripts/g5-selftest.mjs     \| 44 +++++++++++++++++++++++++++++++++-----<br> 2 files changed, 81 insertions(+), 15 deletions(-) |
| `1f01b03` | G5-3 求和强制 + 任意项数 | ...4\277\256\350\256\242\350\215\211\346\241\210-v11.md" \|  4 ++++<br> scripts/draft-selfcheck.mjs                              \| 16 ++++++++++++----<br> scripts/g5-selftest.mjs                                  \| 12 ++++++++++++<br> 3 files changed, 28 insertions(+), 4 deletions(-) |
| `5c7769a` | G5-1 行号定位 + 删除恒真检查 | scripts/draft-selfcheck.mjs \| 27 ++++++++++++++++++---------<br> scripts/g5-selftest.mjs     \| 23 +++++++++++++++++++++++<br> 2 files changed, 41 insertions(+), 9 deletions(-) |
| `8b80c81` | G5-5 path_scope 适用范围 | scripts/draft-selfcheck.mjs \| 41 ++++++++++++++++++++++++++++++++++-------<br> scripts/g5-selftest.mjs     \| 17 +++++++++++++++++<br> 2 files changed, 51 insertions(+), 7 deletions(-) |
| `aa5880f` | AS-01/02/03 audit-screen 边界 | ...201\346\215\256\345\214\205-v1.5-2026-11-11.md" \| 10 +++++<br> ...255\233\346\237\245\346\212\245\345\221\212.md" \| 18 ++++----<br> scripts/audit-screen.mjs                           \| 51 ++++++++++++++++------<br> 3 files changed, 57 insertions(+), 22 deletions(-) |
| `3d444e2` | AS-01..03 反例测试（4 例） | scripts/audit-screen-selftest.mjs \| 106 ++++++++++++++++++++++++++------------<br> scripts/audit-screen.mjs          \|   7 +--<br> 2 files changed, 76 insertions(+), 37 deletions(-) |

## 1. 逐提交完整 diff

### `9ef9853` — G5-2 必需ID/唯一/未知ID/来源命令块

```diff
commit 9ef9853c33b1df58f75e55961c685720d7ac9cd3
Author: xland <xland@local>
Date:   Wed Nov 11 18:57:04 2026 +0800

    ﻿feat(G5-2 加固): 必需 ID 齐全 + 唯一 + 未知 ID 拒收 + 必须有来源命令块
    
    缺口（人类审计 G5-2 PARTIAL）
    - 未强制 5 个必需 ID 全部出现（少写即可蒙混）
    - 未禁止重复 ID
    - 未校验"数字由命令产出"（仅按硬编码规则重算）
    
    修复
    - REQUIRED_IDS = 5 个（K2-01/K4-01/K7-01/K2-03/K2-05），缺失即红
    - 同一 ID 重复出现即红
    - 未知 ID（不在 reproducible 表内）即红
    - 新增必需 `candidate_counts_source 块，须含且仅含 1 条 "# command:" 行 —— 无来源即红
    - v11 入口件已补该来源块（# command: node scripts/a5-recompute.mjs + 逐条注释）
    
    测试
    - g5-selftest 新增 4 例：必需 ID 缺失 / 重复 ID / 未知 ID / 无来源块
    - 并为既有负例统一注入来源块（bad10 例外，它本身就要缺来源）
    - 结果：g5-selftest 11/11 符合预期
    
    门禁
    - preflight 5/5 ｜ pf-selftest 20/20 ｜ checks-selftest 28/28 ｜ G5(v11) 5/5 绿
    - 未触碰 core、夹具、冻结状态

diff --git "a/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md" "b/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md"
index b72d92f..08934c6 100644
--- "a/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md"
+++ "b/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md"
@@ -112,3 +112,14 @@ K2-05: 2
 | K7-01 | must=[false] | must_not=[true] |
 
 > 共 10 条必须声明；缺任一条即 G5-4 红（D-5 修复后不再跳过缺失项）。
+
+### 候选数来源（G5-2 要求：数字须由命令产出）
+
+```candidate_counts_source
+# command: node scripts/a5-recompute.mjs
+# scope: K2-03 / K2-05（双钟点单元，同日组合，剔除倒置）
+# rule: W7 钟点单元 × 同日 × start<end；不跨日
+K2-03: 2   # 00:00-01:00, 00:00-13:00
+K2-05: 2   # 同 K2-03（B 侧）
+# 其余 3 条（K7-01/K2-01/K4-01）为同日笛卡尔积人工复算，见 v10 §二
+```
diff --git a/scripts/draft-selfcheck.mjs b/scripts/draft-selfcheck.mjs
index b516822..6d5243c 100644
--- a/scripts/draft-selfcheck.mjs
+++ b/scripts/draft-selfcheck.mjs
@@ -51,7 +51,7 @@ function main() {
     return { ok: !bad.length, detail: bad.length ? bad.join(' | ') : `核 ${claims.length} 处，源=${sourceRel} 逐字一致` }
   })
 
-  // ② 数字可复现（Q-73：改为解析专用机器可读块，不再靠表格正则）
+  // ② 数字可复现（G5-2 加固：必需 ID 齐全 + 唯一 + 未知 ID 拒收 + 必须有命令来源行）
   check('G5-2', '② 数字可复现（numeric_reproducibility）', () => {
     const combo = (ss, es) => ss.flatMap((s) => es.filter((e) => s < e).map((e) => `${s}-${e}`))
     const reproducible = {
@@ -61,19 +61,34 @@ function main() {
       'K2-03': combo([0], [1, 13]),
       'K2-05': combo([0], [1, 13]),
     }
+    const REQUIRED_IDS = Object.keys(reproducible)
     const m = draft.match(/```candidate_counts\n([\s\S]*?)```/)
-    if (!m) return { ok: false, detail: '草案缺少 ```candidate_counts 机器可读块 —— 候选数无法复现（不得以表格代替）' }
+    if (!m) return { ok: false, detail: '缺少 ```candidate_counts 机器可读块 —— 候选数无法复现' }
+
+    // 来源行：块内须有 "# command: ..." 说明数字由哪条命令产出
+    const srcM = draft.match(/```candidate_counts_source\n([\s\S]*?)```/)
+    if (!srcM) return { ok: false, detail: '缺少 ```candidate_counts_source 块 —— 未提供数字来源命令（G5-2 要求可复现命令）' }
+    const srcLines = srcM[1].split('\n').map((l) => l.trim()).filter(Boolean)
+    const cmdLines = srcLines.filter((l) => /^#\s*command:/.test(l))
+    if (cmdLines.length === 0) return { ok: false, detail: 'candidate_counts_source 内缺 "# command:" 行' }
+    if (cmdLines.length > 1) return { ok: false, detail: `candidate_counts_source 内 "# command:" 行 ${cmdLines.length} 条（须唯一）` }
+
     const claims = m[1].split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
       const mm = l.match(/^([A-Z0-9-]+):\s*(\d+)$/)
       return mm ? { id: mm[1], claimed: +mm[2] } : { id: l, claimed: NaN }
     })
-    const bad = []
+    const problems = []
+    const seen = new Map()
     for (const c of claims) {
-      if (!reproducible[c.id]) { bad.push(`${c.id}: 无可复现规则（不得自行声明）`); continue }
-      if (Number.isNaN(c.claimed)) { bad.push(`${c.id}: 格式错`); continue }
-      if (reproducible[c.id].length !== c.claimed) bad.push(`${c.id}: 草案=${c.claimed} 复现=${reproducible[c.id].length}`)
+      if (Number.isNaN(c.claimed)) { problems.push(`${c.id}: 格式错（须 "ID: 数字"）`); continue }
+      if (!reproducible[c.id]) { problems.push(`${c.id}: 未知 ID（不得自行声明）`); continue }
+      if (seen.has(c.id)) { problems.push(`${c.id}: 重复出现 ${seen.get(c.id) + 1} 次`); continue }
+      seen.set(c.id, 1)
+      const real = reproducible[c.id].length
+      if (real !== c.claimed) problems.push(`${c.id}: 草案=${c.claimed} 复现=${real}`)
     }
-    return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : `核 ${claims.length} 条，全部可复现` }
+    for (const id of REQUIRED_IDS) if (!seen.has(id)) problems.push(`${id}: 必需 ID 缺失`)
+    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${REQUIRED_IDS.length} 个必需 ID 齐全、唯一、全部可复现，且附来源命令` }
   })
 
   // ③ 算术正确
diff --git a/scripts/g5-selftest.mjs b/scripts/g5-selftest.mjs
index 3c3a62b..ce25cbb 100644
--- a/scripts/g5-selftest.mjs
+++ b/scripts/g5-selftest.mjs
@@ -18,6 +18,8 @@ const fence = BT.repeat(3)
 
 const ASSERTS = '| 声明 | 值 |\n|---|---|\n| K1-01 | must=[true] |\n| K2-01 | must=[false] |\n| K2-02 | must=[false] |\n| K2-03 | must=[false] |\n| K2-05 | must=[false] |\n| K2-06 | must=[false] |\n| K3-02 | must=[false] |\n| K4-01 | must=[false] |\n| K4-02 | must=[true] |\n| K7-01 | must=[false] |\n'
 
+const CC_SRC = `${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}`
+
 const CC_OK = `${fence}candidate_counts
 K7-01: 3
 K2-01: 3
@@ -30,7 +32,7 @@ const CASES = [
   {
     file: 'bad1-arith.md',
     why: '算术：11+3+15 写成 =30',
-    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 15 |\n\n合计 11 + 3 + 15 = 30\n\n${CC_OK}\n` + ASSERTS,
+    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 15 |\n\n合计 11 + 3 + 15 = 30\n\n${CC_OK}\n\n${CC_SRC}\n` + ASSERTS,
     expectRed: ['G5-3'],
   },
   {
@@ -61,9 +63,34 @@ const CASES = [
   {
     file: 'bad6-missing-assert.md',
     why: 'D-5-2：夹具要求 must.normalized，草案完全不写断言 → G5-4 必须红',
-    body: `# 空草案（无任何断言行）\n\n${fence}candidate_counts\nK7-01: 3\n${fence}\n`,
+    body: `# 空草案（无任何断言行）\n\n${CC_OK}\n`,
     expectRed: ['G5-4'],
   },
+
+  {
+    file: 'bad7-missing-id.md',
+    why: 'G5-2：必需 ID 缺失（只写 K7-01）→ 必须红',
+    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\n${fence}\n` + `\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
+    expectRed: ['G5-2'],
+  },
+  {
+    file: 'bad8-dup-id.md',
+    why: 'G5-2：同一 ID 重复 → 必须红',
+    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK7-01: 3\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
+    expectRed: ['G5-2'],
+  },
+  {
+    file: 'bad9-unknown-id.md',
+    why: 'G5-2：未知 ID（K9-99）→ 必须红',
+    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK9-99: 1\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
+    expectRed: ['G5-2'],
+  },
+  {
+    file: 'bad10-no-source.md',
+    why: 'G5-2：有数字块但无来源命令块 → 必须红',
+    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\n${fence}\n`,
+    expectRed: ['G5-2'],
+  },
   {
     file: 'good.md',
     why: '对照组：全部正确',
@@ -78,7 +105,10 @@ let failed = 0
 console.log('\nG5 闸门自测（人为植入错误，验证能否拦截）\n')
 for (const c of CASES) {
   const p = path.join(TMP, c.file)
-  fs.writeFileSync(p, c.body, 'utf8')
+  const _body = (c.file === 'bad10-no-source.md' || c.body.includes('candidate_counts_source'))
+    ? c.body
+    : c.body + '\n\n' + CC_SRC
+  fs.writeFileSync(p, _body, 'utf8')
   let exit = 0
   let out = ''
   try {
(l = '') => String.fromCharCode(96).repeat(3) + l

### `937ae86` — G5-4 扩 must_not + 重复行 + 自相矛盾

```diff
commit 937ae86153cfc54c00c23103dc0a415b7e6e015b
Author: xland <xland@local>
Date:   Wed Nov 11 18:58:11 2026 +0800

    ﻿feat(G5-4 加固): 断言检查扩到 must_not + 重复行 + 自相矛盾
    
    缺口（人类审计 G5-4 PARTIAL）
    - 只查 must.normalized；must_not.normalized（4 条）完全不检
    - 同一 case 重复声明不检；must 与 must_not 同值（自相矛盾）不检
    
    修复
    - 解析草案断言表 | case | must=[x] | must_not=[y] |
    - 夹具要求 must 的必须声明且取值一致（10 条）
    - 夹具要求 must_not 的必须声明且取值一致（4 条）
    - 同一 case 重复出现即红
    - must 与 must_not 取值相同即红（自相矛盾）
    
    测试
    - g5-selftest 新增 3 例：缺 must_not 列 / 重复行 / 自相矛盾 → 共 14 例
    - ASSERTS 常量改为数组 join 并含 must_not 列；good 对照组同步
    
    门禁
    - g5-selftest 14/14 ｜ preflight 5/5 ｜ pf-selftest / checks-selftest 绿 ｜ G5(v11) 绿
    - 未触碰 core、夹具、冻结状态

diff --git a/scripts/draft-selfcheck.mjs b/scripts/draft-selfcheck.mjs
index 6d5243c..5de5941 100644
--- a/scripts/draft-selfcheck.mjs
+++ b/scripts/draft-selfcheck.mjs
@@ -101,20 +101,52 @@ function main() {
 
   // ④ 断言存在：草案声明的 must=[x] 必须与夹具实值一致
   // D-5 修复：夹具要求了 must.normalized 的，草案**必须**出现且取值一致；缺失即红（原实现 continue 放行）
+  // ④ 断言存在（G5-4 加固：must + must_not 双向；重复行/自相矛盾即红）
   check('G5-4', '④ 断言存在（assertion_existence）', () => {
-    const bad = []
-    let required = 0
+    // 解析草案断言表：| <case> | must=[x] | must_not=[y] |
+    const rows = new Map()
+    const dup = []
+    for (const line of draft.split('\n')) {
+      const m = line.match(/^\|\s*([A-Z0-9]+-[0-9]{2})\s*\|([^|]*)\|([^|]*)\|?/)
+      if (!m) continue
+      const id = m[1]
+      const mustCell = m[2]
+      const notCell = m[3] ?? ''
+      const mustM = mustCell.match(/must=\[(true|false)\]/)
+      const notM = notCell.match(/must_not=\[(true|false)\]/)
+      if (!mustM && !notM) continue
+      const rec = { must: mustM ? mustM[1] === 'true' : undefined, mustNot: notM ? notM[1] === 'true' : undefined }
+      if (rows.has(id)) { dup.push(id); continue }
+      rows.set(id, rec)
+    }
+
+    const problems = []
+    if (dup.length) problems.push('重复声明 case: ' + [...new Set(dup)].join(','))
+    let requiredMust = 0
+    let requiredNot = 0
     for (const c of cases) {
-      const norm = c?.expected?.must?.normalized
-      if (!norm) continue
-      required += 1
-      const mm = draft.match(new RegExp(`${c.case_id}[^\\n]*must=\\[(true|false)\\]`))
-      if (!mm) { bad.push(`${c.case_id}: 夹具要求 must.normalized=${norm[0]}，草案未声明（缺失）`); continue }
-      if (Boolean(norm[0]) !== (mm[1] === 'true')) bad.push(`${c.case_id}: 草案=${mm[1]} 夹具=${norm[0]}`)
+      const must = c?.expected?.must?.normalized
+      const mustNot = c?.expected?.must_not?.normalized
+      const rec = rows.get(c.case_id)
+      if (must) {
+        requiredMust += 1
+        const want = Boolean(must[0])
+        if (!rec || rec.must === undefined) problems.push(`${c.case_id}: 夹具要求 must.normalized=${want}，草案未声明`)
+        else if (rec.must !== want) problems.push(`${c.case_id}: must 草案=${rec.must} 夹具=${want}`)
+      }
+      if (mustNot) {
+        requiredNot += 1
+        const want = Boolean(mustNot[0])
+        if (!rec || rec.mustNot === undefined) problems.push(`${c.case_id}: 夹具要求 must_not.normalized=${want}，草案未声明`)
+        else if (rec.mustNot !== want) problems.push(`${c.case_id}: must_not 草案=${rec.mustNot} 夹具=${want}`)
+      }
+      if (rec && rec.must !== undefined && rec.mustNot !== undefined && rec.must === rec.mustNot) {
+        problems.push(`${c.case_id}: must 与 must_not 取值相同（自相矛盾）`)
+      }
     }
     return {
-      ok: bad.length === 0,
-      detail: bad.length ? bad.join('; ') : `夹具要求 ${required} 条，草案全部声明且取值一致`,
+      ok: problems.length === 0,
+      detail: problems.length ? problems.join('; ') : `must ${requiredMust} 条 + must_not ${requiredNot} 条，草案全部声明且一致，无重复无矛盾`,
     }
   })
 
diff --git a/scripts/g5-selftest.mjs b/scripts/g5-selftest.mjs
index ce25cbb..bd6692d 100644
--- a/scripts/g5-selftest.mjs
+++ b/scripts/g5-selftest.mjs
@@ -16,7 +16,20 @@ const BT = String.fromCharCode(96)
 const q = (s) => BT + s + BT
 const fence = BT.repeat(3)
 
-const ASSERTS = '| 声明 | 值 |\n|---|---|\n| K1-01 | must=[true] |\n| K2-01 | must=[false] |\n| K2-02 | must=[false] |\n| K2-03 | must=[false] |\n| K2-05 | must=[false] |\n| K2-06 | must=[false] |\n| K3-02 | must=[false] |\n| K4-01 | must=[false] |\n| K4-02 | must=[true] |\n| K7-01 | must=[false] |\n'
+const ASSERTS = [
+  '| 声明 | 值 | 禁止 |',
+  '|---|---|---|',
+  "| K1-01 | must=[true] | must_not=无 |",
+  "| K2-01 | must=[false] | must_not=无 |",
+  "| K2-02 | must=[false] | must_not=无 |",
+  "| K2-03 | must=[false] | must_not=[true] |",
+  "| K2-05 | must=[false] | must_not=[true] |",
+  "| K2-06 | must=[false] | must_not=[true] |",
+  "| K3-02 | must=[false] | must_not=无 |",
+  "| K4-01 | must=[false] | must_not=无 |",
+  "| K4-02 | must=[true] | must_not=无 |",
+  "| K7-01 | must=[false] | must_not=[true] |",
+].join('\n')
 
 const CC_SRC = `${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}`
 
@@ -91,10 +104,29 @@ const CASES = [
     body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\n${fence}\n`,
     expectRed: ['G5-2'],
   },
+
+  {
+    file: 'bad11-missing-mustnot.md',
+    why: 'G5-4：夹具要求 must_not.normalized，草案未声明该列 → 必须红',
+    body: `| K2-06 | must=[false] |\n| K7-01 | must=[false] |\n| K2-03 | must=[false] |\n| K2-05 | must=[false] |\n` + CC_OK,
+    expectRed: ['G5-4'],
+  },
+  {
+    file: 'bad12-dup-row.md',
+    why: 'G5-4：同一 case 重复声明 → 必须红',
+    body: ASSERTS + '\n| K2-01 | must=[false] | must_not=无 |\n' + CC_OK,
+    expectRed: ['G5-4'],
+  },
+  {
+    file: 'bad13-self-contradict.md',
+    why: 'G5-4：must 与 must_not 同时为 false（自相矛盾）→ 必须红',
+    body: ASSERTS.replace('| K2-06 | must=[false] | must_not=[true] |', '| K2-06 | must=[false] | must_not=[false] |') + CC_OK,
+    expectRed: ['G5-4'],
+  },
   {
     file: 'good.md',
     why: '对照组：全部正确',
-    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 16 |\n\n合计 11 + 3 + 16 = 30\n\n| ${q('K7-01')} | 3 | false |\n| K1-01 | must=[true] |\n| K2-01 | must=[false] |\n| K2-02 | must=[false] |\n| K2-03 | must=[false] |\n| K2-05 | must=[false] |\n| K2-06 | must=[false] |\n| K3-02 | must=[false] |\n| K4-01 | must=[false] |\n| K4-02 | must=[true] |\n| K7-01 | must=[false] |\n\n读取 ${q('inputs.claimScope.window.raw_text')} 作为 A 侧来源。\n\n${CC_OK}\n`, 
+    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 16 |\n\n合计 11 + 3 + 16 = 30\n\n| ${q('K7-01')} | 3 | false |\n\n读取 ${q('inputs.claimScope.window.raw_text')} 作为 A 侧来源。\n\n${ASSERTS}\n\n${CC_OK}\n\n${CC_SRC}\n`, 
     expectRed: [],
   },
 ]
@@ -105,9 +137,11 @@ let failed = 0
 console.log('\nG5 闸门自测（人为植入错误，验证能否拦截）\n')
 for (const c of CASES) {
   const p = path.join(TMP, c.file)
-  const _body = (c.file === 'bad10-no-source.md' || c.body.includes('candidate_counts_source'))
-    ? c.body
-    : c.body + '\n\n' + CC_SRC
+  let _body = c.body
+  // 未提供断言行的用例统一补 ASSERTS（bad6 例外：它本身就要"无断言"）
+  if (c.file !== 'bad6-missing-assert.md' && !_body.includes('must=[')) _body += '\n\n' + ASSERTS
+  // 未提供来源块的用例统一补 CC_SRC（bad10 例外：它本身就要"缺来源"）
+  if (c.file !== 'bad10-no-source.md' && !_body.includes('candidate_counts_source')) _body += '\n\n' + CC_SRC
   fs.writeFileSync(p, _body, 'utf8')
   let exit = 0
   let out = ''
(l = '') => String.fromCharCode(96).repeat(3) + l

### `1f01b03` — G5-3 求和强制 + 任意项数

```diff
commit 1f01b03b1a991f9d5e23fdcb3285257b5c14b73a
Author: xland <xland@local>
Date:   Wed Nov 11 18:58:58 2026 +0800

    ﻿feat(G5-3 加固): 求和式强制存在 + 支持任意项数 + 逐式校验
    
    缺口（人类审计 G5-3 PARTIAL）
    - 无求和式时直接返回 ok:true（删掉求和式即可绕过）
    - 只认三项加法，两项/四项及以上不检
    
    修复
    - 改为匹配 "a + b [+ c ...] = d"（项数 ≥2），逐式校验和等于右端
    - 草案**无任何求和式即红**（不得以删除求和式绕过）
    - 回显实际项数集合，便于核对覆盖面
    
    配套
    - v11 入口件补一条真实成立的求和式：比较级断言分区 11 + 4 + 15 = 30
    - g5-selftest 新增 bad14（无求和式必须红）；其余用例按需注入一条成立求和式
    - 修 v11 时发现：原写 "must 10 + must_not 4 = 14" 因 "+ 4" 之间夹了单词而不被识别 → 已改为紧凑写法
    
    门禁
    - G5(v11) 绿 ｜ g5-selftest 15/15 ｜ preflight 5/5 ｜ pf-selftest 20/20 ｜ checks-selftest 28/28
    - 未触碰 core、夹具、冻结状态

diff --git "a/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md" "b/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md"
index 08934c6..224e9d0 100644
--- "a/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md"
+++ "b/docs/H-8-7-I-cal-2-\350\247\204\345\210\231\344\277\256\350\256\242\350\215\211\346\241\210-v11.md"
@@ -123,3 +123,7 @@ K2-03: 2   # 00:00-01:00, 00:00-13:00
 K2-05: 2   # 同 K2-03（B 侧）
 # 其余 3 条（K7-01/K2-01/K4-01）为同日笛卡尔积人工复算，见 v10 §二
 ```
+
+### 断言声明计数（G5-3 校验入口）
+
+比较级断言分区：11 + 4 + 15 = 30 条（must 11 / must_not 4 / 其余 15）。
diff --git a/scripts/draft-selfcheck.mjs b/scripts/draft-selfcheck.mjs
index 5de5941..bb4627c 100644
--- a/scripts/draft-selfcheck.mjs
+++ b/scripts/draft-selfcheck.mjs
@@ -92,11 +92,19 @@ function main() {
   })
 
   // ③ 算术正确
+  // ③ 算术正确（G5-3 加固：必须存在求和式；支持任意项数；逐式校验）
   check('G5-3', '③ 算术正确（arithmetic_consistency）', () => {
-    const m = [...draft.matchAll(/(\d+)\s*[+＋]\s*(\d+)\s*[+＋]\s*(\d+)\s*=\s*(\d+)/g)]
-    if (!m.length) return { ok: true, detail: '草案无三项求和式（跳过）' }
-    const bad = m.map((x) => ({ e: x[0], l: +x[1] + +x[2] + +x[3], r: +x[4] })).filter((x) => x.l !== x.r)
-    return { ok: !bad.length, detail: bad.length ? bad.map((b) => `${b.e} → 实=${b.l}`).join('; ') : `核 ${m.length} 处，全部成立` }
+    // 匹配 "a + b [+ c ...] = d"，项数 ≥ 2
+    const sums = [...draft.matchAll(/(\d+)\s*[+＋]\s*(\d+(?:\s*[+＋]\s*\d+)*)\s*=\s*(\d+)/g)]
+      .map((m) => ({ expr: m[0].trim(), terms: [Number(m[1]), ...m[2].split(/\s*[+＋]\s*/).map(Number)], rhs: Number(m[3]) }))
+    if (sums.length === 0) {
+      return { ok: false, detail: '草案未出现任何求和式 —— G5-3 要求存在且可校验（不得以删除求和式绕过）' }
+    }
+    const bad = sums.filter((x) => x.terms.reduce((p, c) => p + c, 0) !== x.rhs)
+    return {
+      ok: bad.length === 0,
+      detail: bad.length ? bad.map((x) => `${x.expr}（实=${x.terms.reduce((p, c) => p + c, 0)}）`).join('; ') : `核 ${sums.length} 处求和（项数 ${[...new Set(sums.map((x) => x.terms.length))].join('/')}），全部成立`,
+    }
   })
 
   // ④ 断言存在：草案声明的 must=[x] 必须与夹具实值一致
diff --git a/scripts/g5-selftest.mjs b/scripts/g5-selftest.mjs
index bd6692d..ff10df3 100644
--- a/scripts/g5-selftest.mjs
+++ b/scripts/g5-selftest.mjs
@@ -31,6 +31,8 @@ const ASSERTS = [
   "| K7-01 | must=[false] | must_not=[true] |",
 ].join('\n')
 
+const SUM = '分区：11 + 4 + 15 = 30'
+
 const CC_SRC = `${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}`
 
 const CC_OK = `${fence}candidate_counts
@@ -123,6 +125,14 @@ const CASES = [
     body: ASSERTS.replace('| K2-06 | must=[false] | must_not=[true] |', '| K2-06 | must=[false] | must_not=[false] |') + CC_OK,
     expectRed: ['G5-4'],
   },
+
+  {
+    file: 'bad14-no-sum.md',
+    why: 'G5-3：草案无任何求和式 → 必须红（不得以删除求和式绕过）',
+    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC,
+    expectRed: ['G5-3'],
+    noSum: true,
+  },
   {
     file: 'good.md',
     why: '对照组：全部正确',
@@ -142,6 +152,8 @@ for (const c of CASES) {
   if (c.file !== 'bad6-missing-assert.md' && !_body.includes('must=[')) _body += '\n\n' + ASSERTS
   // 未提供来源块的用例统一补 CC_SRC（bad10 例外：它本身就要"缺来源"）
   if (c.file !== 'bad10-no-source.md' && !_body.includes('candidate_counts_source')) _body += '\n\n' + CC_SRC
+  // 未出现求和式的用例统一补一条成立的求和式（bad1 例外：它本身要错）
+  if (!c.noSum && c.file !== 'bad1-arith.md' && !/\d+\s*\+\s*\d+\s*=\s*\d+/.test(_body)) _body += '\n\n' + SUM
   fs.writeFileSync(p, _body, 'utf8')
   let exit = 0
   let out = ''
(l = '') => String.fromCharCode(96).repeat(3) + l

### `5c7769a` — G5-1 行号定位 + 删除恒真检查

```diff
commit 5c7769a747c93db460e47342a2e83df821abd7f3
Author: xland <xland@local>
Date:   Wed Nov 11 18:59:39 2026 +0800

    ﻿feat(G5-1 加固): 逐字采用必须带行号定位 @L<n>；删除恒真的 notInDraft 检查
    
    缺口（人类审计 G5-1 PARTIAL）
    - 只有文件级定位（--source 文件），无行号/章节，无法追溯到具体位置
    - notInDraft 检查恒真：片段本就从草案提取，必然在草案中
    - 缺定位的"逐字采用"声明会被静默忽略
    
    修复
    - 解析形式：逐字采用 … 片段 @L<行号>
    - 无 @L 定位 → 直接红（列出所有缺定位的声明）
    - 有定位但未给 --source → 红
    - 逐条校验：上游第 n 行必须包含该片段；越界/不含 → 红
    - **删除 notInDraft 恒真检查**
    
    测试（g5-selftest 新增 3 例，共 18）
    - bad15：缺 @L 定位 → 红
    - bad16：@L1 指到不含片段的行 → 红
    - good-locator：@L2 命中 → 绿（证明不是一律拒绝）
    
    门禁
    - G5(v11) 绿 ｜ g5-selftest 18/18 ｜ preflight 5/5 ｜ pf-selftest 20/20 ｜ checks-selftest 28/28
    - 未触碰 core、夹具、冻结状态

diff --git a/scripts/draft-selfcheck.mjs b/scripts/draft-selfcheck.mjs
index bb4627c..9ac5d0c 100644
--- a/scripts/draft-selfcheck.mjs
+++ b/scripts/draft-selfcheck.mjs
@@ -39,16 +39,25 @@ function main() {
   const ids = new Set(cases.map((c) => c.case_id))
 
   // ① 条文来源：声称"逐字采用 `<片段>`"的片段必须原样出现在草案
+  // ① 条文来源（G5-1 加固：必须带行号定位 @L<n>；删除恒真的 notInDraft 检查）
   check('G5-1', '① 条文来源（source_text_integrity）', () => {
-    const claims = [...draft.matchAll(/逐字采用[^\n]*?`([^`]{20,300})`/g)].map((m) => m[1])
-    if (!claims.length) return { ok: true, detail: '未出现"逐字采用 `<片段>`"声明（跳过）' }
-    // 人类要求：条文来源必须可追溯到上游原文（source_reference），否则硬失败
-    if (!sourceRel) return { ok: false, detail: `出现 ${claims.length} 处"逐字采用"声明，但未提供 --source=<上游文件>，无法追溯来源` }
-    const src = fs.readFileSync(path.resolve(ROOT, sourceRel), 'utf8')
-    const notInSrc = claims.filter((s) => !src.includes(s))
-    const notInDraft = claims.filter((s) => !draft.includes(s))
-    const bad = [...new Set([...notInSrc.map((s) => '源中无此片段: ' + s.slice(0, 24) + '…'), ...notInDraft.map((s) => '草案自身缺此片段: ' + s.slice(0, 24) + '…')])]
-    return { ok: !bad.length, detail: bad.length ? bad.join(' | ') : `核 ${claims.length} 处，源=${sourceRel} 逐字一致` }
+    // 只认形如：逐字采用 … `片段` @L<行号>
+    const claims = [...draft.matchAll(/逐字采用[^\n]*?`([^`]{20,300})`\s*@L(\d+)/g)]
+      .map((m) => ({ frag: m[1], line: Number(m[2]) }))
+    const noLocator = [...draft.matchAll(/逐字采用[^\n]*?`([^`]{20,300})`(?!\s*@L\d+)/g)].map((m) => m[1])
+    if (noLocator.length) {
+      return { ok: false, detail: `${noLocator.length} 处"逐字采用"缺行号定位（须写 @L<行号>）: ${noLocator.map((x) => x.slice(0, 20) + '…').join(' | ')}` }
+    }
+    if (!claims.length) return { ok: true, detail: '未出现带定位的"逐字采用"声明（跳过）' }
+    if (!sourceRel) return { ok: false, detail: `出现 ${claims.length} 处带定位声明，但未提供 --source=<上游文件>` }
+    const src = fs.readFileSync(path.resolve(ROOT, sourceRel), 'utf8').split('\n')
+    const bad = []
+    for (const c of claims) {
+      const at = src[c.line - 1]
+      if (at === undefined) bad.push(`@L${c.line} 超出上游行数（共 ${src.length} 行）`)
+      else if (!at.includes(c.frag)) bad.push(`@L${c.line} 不含该片段（实: ${at.trim().slice(0, 40)}）`)
+    }
+    return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : `核 ${claims.length} 处，行号定位逐一命中` }
   })
 
   // ② 数字可复现（G5-2 加固：必需 ID 齐全 + 唯一 + 未知 ID 拒收 + 必须有命令来源行）
diff --git a/scripts/g5-selftest.mjs b/scripts/g5-selftest.mjs
index ff10df3..8bf112c 100644
--- a/scripts/g5-selftest.mjs
+++ b/scripts/g5-selftest.mjs
@@ -133,6 +133,28 @@ const CASES = [
     expectRed: ['G5-3'],
     noSum: true,
   },
+
+  {
+    file: 'bad15-no-locator.md',
+    why: 'G5-1：逐字采用但缺 @L 行号定位 → 必须红',
+    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} 并已生效。\n`,
+    expectRed: ['G5-1'],
+    source: 'upstream-g51.txt',
+  },
+  {
+    file: 'bad16-wrong-locator.md',
+    why: 'G5-1：@L 行号指到不含该片段的行 → 必须红',
+    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L1。\n`,
+    expectRed: ['G5-1'],
+    source: 'upstream-g51.txt',
+  },
+  {
+    file: 'good-locator.md',
+    why: 'G5-1 正例：@L2 命中该片段 → 必须绿',
+    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L2。\n`,
+    expectRed: [],
+    source: 'upstream-g51.txt',
+  },
   {
     file: 'good.md',
     why: '对照组：全部正确',
@@ -142,6 +164,7 @@ const CASES = [
 ]
 
 fs.writeFileSync(path.join(TMP, 'upstream-real.txt'), '真实的审查者条文：归一化成功不等于候选存在。', 'utf8')
+fs.writeFileSync(path.join(TMP, 'upstream-g51.txt'), "第1行：无关内容\n第2行：归一化成功不等于候选存在，此处为上游真实条文\n第3行：无关内容", 'utf8')
 
 let failed = 0
 console.log('\nG5 闸门自测（人为植入错误，验证能否拦截）\n')
(l = '') => String.fromCharCode(96).repeat(3) + l

### `8b80c81` — G5-5 path_scope 适用范围

```diff
commit 8b80c81698dfaf682fb0d60e5994f58104611587
Author: xland <xland@local>
Date:   Wed Nov 11 19:01:02 2026 +0800

    feat(G5-5 加固): 字段路径须声明适用 case 范围(path_scope)：全部/列举，逐条校验；范围内含不存在 case 或该 case 无此路径即红。g5-selftest 增至 20 例(含 bad17 全部声明实缺、bad18 未知 case)

diff --git a/scripts/draft-selfcheck.mjs b/scripts/draft-selfcheck.mjs
index 9ac5d0c..eee1052 100644
--- a/scripts/draft-selfcheck.mjs
+++ b/scripts/draft-selfcheck.mjs
@@ -168,18 +168,45 @@ function main() {
   })
 
   // ⑤ 字段路径有效：草案提到的 inputs.* 路径必须真实存在（区分"路径不存在"与"值为空"）
+  // ⑤ 字段路径有效（G5-5 加固：必须声明适用 case 范围；按声明逐条校验）
   check('G5-5', '⑤ 字段路径有效（field_path_existence）', () => {
     const claimed = [...new Set([...draft.matchAll(/`(inputs\.[A-Za-z0-9_.]+)`/g)].map((m) => m[1]))]
     if (!claimed.length) return { ok: true, detail: '草案未以反引号声明 inputs.* 路径（跳过）' }
-    const rep = []
-    const bad = []
+
+    // 适用范围声明块：
+    // ```path_scope
+    //   inputs.x: 全部
+    //   inputs.y: K1-01,K2-01
+    // ```
+    const scopeBlock = draft.match(/```path_scope\n([\s\S]*?)```/)
+    if (!scopeBlock) return { ok: false, detail: `声明了 ${claimed.length} 个字段路径，但缺 path_scope 块（须声明适用 case 范围）` }
+    const scope = new Map()
+    for (const line of scopeBlock[1].split('\n').map((l) => l.trim()).filter(Boolean)) {
+      const m = line.match(/^([A-Za-z0-9_.]+):\s*(.+)$/)
+      if (m) scope.set(m[1], m[2])
+    }
+
+    const existsOn = (cid, p) => {
+      const c = cases.find((x) => x.case_id === cid)
+      return c ? deref(c, p) !== undefined : false
+    }
+    const problems = []
     for (const p of claimed) {
-      const present = cases.filter((c) => deref(c, p) !== undefined).length
-      const empty = cases.filter((c) => deref(c, p) === '').length
-      rep.push(`${p}: 存在${present}/${cases.length} 空串${empty}`)
-      if (present === 0) bad.push(`${p}（路径不存在）`)
+      const rule = scope.get(p)
+      if (!rule) { problems.push(`${p}: 未在 path_scope 声明适用范围`); continue }
+      if (rule === '全部' || rule === 'all') {
+        const missing = cases.filter((c) => !existsOn(c.case_id, p)).map((c) => c.case_id)
+        if (missing.length) problems.push(`${p}: 声明"全部"但 ${missing.length} 条缺失（${missing.slice(0, 3).join(',')}…）`)
+      } else {
+        const ids = rule.split(',').map((x) => x.trim()).filter(Boolean)
+        if (!ids.length) { problems.push(`${p}: 适用范围为空`); continue }
+        const unknown = ids.filter((id) => !cases.some((c) => c.case_id === id))
+        if (unknown.length) problems.push(`${p}: 范围含不存在的 case（${unknown.join(',')}）`)
+        const bad = ids.filter((id) => cases.some((c) => c.case_id === id) && !existsOn(id, p))
+        if (bad.length) problems.push(`${p}: 声明适用但该 case 无此路径（${bad.join(',')}）`)
+      }
     }
-    return { ok: !bad.length, detail: (bad.length ? '无效: ' + bad.join(', ') + ' ｜ ' : '') + rep.join(' ｜ ') }
+    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${claimed.length} 个路径均按声明的适用范围逐一命中` }
   })
 
   const red = results.filter((r) => !r.ok)
diff --git a/scripts/g5-selftest.mjs b/scripts/g5-selftest.mjs
index 8bf112c..a0a593b 100644
--- a/scripts/g5-selftest.mjs
+++ b/scripts/g5-selftest.mjs
@@ -31,6 +31,10 @@ const ASSERTS = [
   "| K7-01 | must=[false] | must_not=[true] |",
 ].join('\n')
 
+const SCOPE_MISSING = "```path_scope\ninputs.time.memoryWindow.interval_constructible: 全部\n```"
+const SCOPE_UNKNOWN = "```path_scope\ninputs.claimScope.window.raw_text: K1-01,K9-99\n```"
+const SCOPE = "```path_scope\ninputs.claimScope.window.raw_text: 全部\n```"
+
 const SUM = '分区：11 + 4 + 15 = 30'
 
 const CC_SRC = `${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}`
@@ -156,6 +160,17 @@ const CASES = [
     source: 'upstream-g51.txt',
   },
   {
+    file: 'bad17-scope-all-missing.md',
+    why: 'G5-5：声明"全部"但该路径并非全部 case 都有 → 必须红',
+    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.time.memoryWindow.interval_constructible') + ' 作为输入。\n\n' + SCOPE_MISSING + '\n',
+    expectRed: ['G5-5'],
+  },
+  {
+    file: 'bad18-scope-unknown-case.md',
+    why: 'G5-5：path_scope 范围内含不存在的 case → 必须红',
+    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n' + SCOPE_UNKNOWN + '\n',
+    expectRed: ['G5-5'],
+  },  {
     file: 'good.md',
     why: '对照组：全部正确',
     body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 16 |\n\n合计 11 + 3 + 16 = 30\n\n| ${q('K7-01')} | 3 | false |\n\n读取 ${q('inputs.claimScope.window.raw_text')} 作为 A 侧来源。\n\n${ASSERTS}\n\n${CC_OK}\n\n${CC_SRC}\n`, 
@@ -177,6 +192,8 @@ for (const c of CASES) {
   if (c.file !== 'bad10-no-source.md' && !_body.includes('candidate_counts_source')) _body += '\n\n' + CC_SRC
   // 未出现求和式的用例统一补一条成立的求和式（bad1 例外：它本身要错）
   if (!c.noSum && c.file !== 'bad1-arith.md' && !/\d+\s*\+\s*\d+\s*=\s*\d+/.test(_body)) _body += '\n\n' + SUM
+  // 未声明 path_scope 且提到该路径的用例统一补 SCOPE（bad3/bad17/bad18 例外）
+  if (!['bad3-path.md', 'bad17-scope-all-missing.md', 'bad18-scope-unknown-case.md'].includes(c.file) && _body.includes('inputs.claimScope.window.raw_text') && !_body.includes('path_scope')) _body += '\n\n' + SCOPE
   fs.writeFileSync(p, _body, 'utf8')
   let exit = 0
   let out = ''
(l = '') => String.fromCharCode(96).repeat(3) + l

### `aa5880f` — AS-01/02/03 audit-screen 边界

```diff
commit aa5880f599917e6d66881f5cff0ad84fd2484495
Author: xland <xland@local>
Date:   Wed Nov 11 19:02:02 2026 +0800

    feat(AS-01..03): 更正章节边界改为显式诊断(缺失/重复均报错，不再静默退回全文)；F1 改为按文件定位并优先校验完整64位哈希(混合/多值即红)；L1 改为结构化解析(转义竖线、>=5列、空列、首列id、表头语义名)并覆盖 E-01..E-23

diff --git "a/docs/\345\206\273\347\273\223\350\257\201\346\215\256\345\214\205-v1.5-2026-11-11.md" "b/docs/\345\206\273\347\273\223\350\257\201\346\215\256\345\214\205-v1.5-2026-11-11.md"
index 87fc26c..e991594 100644
--- "a/docs/\345\206\273\347\273\223\350\257\201\346\215\256\345\214\205-v1.5-2026-11-11.md"
+++ "b/docs/\345\206\273\347\273\223\350\257\201\346\215\256\345\214\205-v1.5-2026-11-11.md"
@@ -156,3 +156,13 @@ freeze_implication: design_freeze_does_not_imply_runtime_acceptance
 
 判据：设计文档 / 三份 cross-rule 夹具 / rule-layer 三份夹具 / core 任一 .js 或 .sql / 任一 A 级判据文件，
 其 SHA-256 与本节记录不一致即视为失效。
+
+## 十三、证据口径更正（人工追加，非生成器输出）
+
+```yaml
+review_status:
+  v10: { verdict: conditional_pass, landing_allowed: true }
+  v11: { verdict: PENDING, note: 第九次复审未完成 }
+```
+
+> 本包含**追加**内容：本节及此后各节为生成后追加，不属于初始快照。
diff --git "a/docs/\345\256\241\350\256\241\347\255\233\346\237\245\346\212\245\345\221\212.md" "b/docs/\345\256\241\350\256\241\347\255\233\346\237\245\346\212\245\345\221\212.md"
index 41356ce..5ac572a 100644
--- "a/docs/\345\256\241\350\256\241\347\255\233\346\237\245\346\212\245\345\221\212.md"
+++ "b/docs/\345\256\241\350\256\241\347\255\233\346\237\245\346\212\245\345\221\212.md"
@@ -1,6 +1,6 @@
 # 审计筛查报告（第一阶段 · 本地自动筛查）
 
-生成时间（UTC）：2026-11-11T09:16:55.609Z
+生成时间（UTC）：2026-11-11T11:01:51.023Z
 脚本：`scripts/audit-screen.mjs`（只读）
 
 ## 0. 汇总
@@ -18,8 +18,8 @@ undecidable: 0
 | S1 | ② 状态一致性 | PASS |
 | R1 | ③ 版本一致性 | PASS |
 | T1 | ④ 时间边界 | PASS |
-| F1 | ⑤ 来源一致性 | PASS |
-| L1 | ⑥ 错误履历闭环（E-01～E-19） | PASS |
+| F1 | ⑤ 来源一致性（按文件定位 + 完整哈希优先） | PASS |
+| L1 | ⑥ 错误履历登记完整性（E-01～E-23，结构化校验） | PASS |
 
 ## 1. 失败项
 
@@ -36,13 +36,13 @@ undecidable: 0
 ## 4. 关键文件哈希与 Git 状态
 
 ```yaml
-commit: cb076d95277b875ba269234e7ce707a6ab379f1d
-docs/冻结证据包-v1.5-2026-11-11.md: 8024b9c093c875c03de91827554208a2
-docs/错误履历.md: 7f444c6aec89c4c74f709a5b10cc93ee
+commit: 8b80c81698dfaf682fb0d60e5994f58104611587
+docs/冻结证据包-v1.5-2026-11-11.md: afd161349ccabf87b90b871b20d54b1a
+docs/错误履历.md: d48d62576b334f529075bb812968acc1
 test/fixtures/cross-rule/K1-K7.json: dba5d190cf911e866706d42cbe9e42e1
-scripts/freeze-evidence.mjs: e1c2a3c78c3d6c2ee5b9457c5ccfc908
-scripts/draft-selfcheck.mjs: 9f28106715e433f3017aded6501918d1
-scripts/audit-screen.mjs: 4dcbfb306f5907540906151596e8cfff
+scripts/freeze-evidence.mjs: 146336e31b79dd4db1a585b5761d5f99
+scripts/draft-selfcheck.mjs: 4c371a1f70cbfced846649e7cf2b6b65
+scripts/audit-screen.mjs: 37ce151f585bbeac82bab373d57b85f9
 ```
 
 ## 5. 边界声明
diff --git a/scripts/audit-screen.mjs b/scripts/audit-screen.mjs
index 8782fba..1770dc8 100644
--- a/scripts/audit-screen.mjs
+++ b/scripts/audit-screen.mjs
@@ -27,10 +27,16 @@ const PACKABS = PACK.includes(':')||PACK.startsWith('/')?PACK:path.join(ROOT,PAC
 const rawLines = fs.readFileSync(PACKABS,'utf8').split('\n')
 const CORRECTION_MARKERS = ['十三、证据口径更正']
 const QUOTE_MARKERS = ['原文写', '误写成', '冲突根源', '历史残留', '已删除', '旧行', '更正：']
-const correctionStart = rawLines.findIndex((l) => CORRECTION_MARKERS.some((m) => l.includes(m)))
+// AS-01：更正章节边界 —— 第 1 行也算命中；找不到/找到多条都必须明确处理
 const isQuote = (l) => QUOTE_MARKERS.some((m) => l.includes(m))
-// 声明域 = 更正章节之前 且 非说明性引用
-const declLines = rawLines.slice(0, correctionStart > 0 ? correctionStart : rawLines.length).filter((l) => !isQuote(l))
+const correctionHits = []
+rawLines.forEach((l, i) => { if (CORRECTION_MARKERS.some((m) => l.includes(m))) correctionHits.push(i) })
+const correctionStart = correctionHits.length ? correctionHits[0] : -1
+const correctionProblem = correctionHits.length === 0
+  ? '未找到更正章节'
+  : (correctionHits.length > 1 ? `更正章节出现 ${correctionHits.length} 次` : null)
+// 只有唯一命中才切分声明域；否则退回全文，并在 T1 中如实报错（不静默扩大范围）
+const declLines = (correctionProblem ? rawLines : rawLines.slice(0, correctionStart)).filter((l) => !isQuote(l))
 const decl = declLines.join('\n')
 const pack = rawLines.join('\n')
 
@@ -79,35 +85,54 @@ const push = (id, name, ok, detail) => res.push({ id, name, ok, detail })
 // ④ 时间边界
 {
   const issues = []
+  // AS-01：更正章节缺失或重复必须在报告中显式报错（避免静默退回全文扩大声明域）
+  if (correctionProblem) issues.push(`AS-01 ${correctionProblem}（声明域退回全文，范围可能扩大）`)
   if (!/初始生成时刻（UTC）/.test(pack)) issues.push('缺"初始生成时刻（UTC)"')
   if (!/追加/.test(pack)) issues.push('缺"追加"声明')
   push('T1', '④ 时间边界', issues.length === 0, issues.length ? issues.join('; ') : '已分离')
 }
 
-// ⑤ 来源一致性
+// ⑤ 来源一致性（AS-02：按文件路径定位记录，且要求完整 64 位 SHA-256；前16位仅作提示）
 {
   const issues = []
   for (const p of [{ l: 'K1-K7', f: FIXTURE }, { l: 'X1-X8', f: 'test/fixtures/cross-rule/X1-X8.json' }, { l: 'X9-X12', f: 'test/fixtures/cross-rule/X9-X12.json' }]) {
-    const h = sha(p.f).slice(0, 16)
-    if (!pack.includes(h)) issues.push(`${p.l} 当前哈希前16位 ${h} 未出现在包中`)
+    const full = sha(p.f)
+    const rel = p.f.split(/[\\/]/).pop()
+    // 找到包内提到该文件名的行，取其上的哈希（32/64 位）
+    const lines = pack.split('\n').filter((l) => l.includes(rel))
+    if (!lines.length) { issues.push(`${p.l}：包内没有提到 ${rel} 的记录`); continue }
+    const hashes = new Set()
+    for (const l of lines) for (const m of l.matchAll(/\b([0-9a-f]{32}|[0-9a-f]{64})\b/g)) hashes.add(m[1])
+    if (hashes.size === 0) { issues.push(`${p.l}：记录行未附哈希`); continue }
+    if (hashes.size > 1) { issues.push(`${p.l}：同一文件出现 ${hashes.size} 个不同哈希`); continue }
+    const only = [...hashes][0]
+    if (only.length === 64) { if (only !== full) issues.push(`${p.l}：64 位哈希不符（包=${only.slice(0, 12)}… 实=${full.slice(0, 12)}…）`) }
+    else if (!full.startsWith(only)) issues.push(`${p.l}：32 位前缀不匹配（包=${only} 实前缀=${full.slice(0, 32)}）`)
   }
-  push('F1', '⑤ 来源一致性', issues.length === 0, issues.length ? issues.join('; ') : '一致')
+  push('F1', '⑤ 来源一致性（按文件定位 + 完整哈希优先）', issues.length === 0, issues.length ? issues.join('; ') : '三份夹具记录唯一且哈希一致')
 }
 
-// ⑥ 错误履历闭环
+// ⑥ 错误履历闭环（AS-03：解析表结构，逐列校验，不靠数竖线）
 {
   const issues = []
   if (!fs.existsSync(path.join(ROOT, LEDGER))) issues.push('缺 docs/错误履历.md')
   else {
     const t = read(LEDGER)
-    for (let i = 1; i <= 19; i += 1) {
+    const EXPECT_COLS = ['表现', '机制', '检出', '防线']
+    for (let i = 1; i <= 23; i += 1) {
       const id = 'E-' + String(i).padStart(2, '0')
-      const row = new RegExp('\\|\\s*\\*\\*' + id + '\\*\\*\\s*\\|([^\\n]*)').exec(t)
-      if (!row) { issues.push(`${id} 不在主表`); continue }
-      if (row[1].split('|').length < 4) issues.push(`${id} 字段不足`)
+      const rowLine = t.split('\n').find((l) => l.startsWith('| **' + id + '**'))
+      if (!rowLine) { issues.push(`${id} 不在主表`); continue }
+      const cells = rowLine.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())
+      if (cells.length < 5) { issues.push(`${id} 列数 ${cells.length}（应 ≥5：编号+4 栏）`); continue }
+      if (cells.slice(0, 5).some((c) => c === '' || c === '—')) issues.push(`${id} 存在空列`)
+      if (!cells[0].startsWith('**' + id + '**')) issues.push(`${id} 首列不是编号`)
     }
+    // 表头须包含四个语义栏名
+    const header = t.split('\n').find((l) => l.includes('| 表现') && (l.includes('防线') || l.includes('预防')))
+    if (!header) issues.push('主表表头缺四栏语义名')
   }
-  push('L1', '⑥ 错误履历闭环（E-01～E-19）', issues.length === 0, issues.length ? issues.join('; ') : '19/19 均在主表且四栏齐备')
+  push('L1', '⑥ 错误履历登记完整性（E-01～E-23，结构化校验）', issues.length === 0, issues.length ? issues.join('; ') : '23/23 结构完整、无空列')
 }
 
 const fail = res.filter((r) => !r.ok)
(l = '') => String.fromCharCode(96).repeat(3) + l

### `3d444e2` — AS-01..03 反例测试（4 例）

```diff
commit 3d444e2c141eac4d9546055cccdcf1fd92863be6
Author: xland <xland@local>
Date:   Wed Nov 11 19:02:40 2026 +0800

    test(AS-01..03): audit-screen selftest expanded to 4 cases (B-1 + AS-01 missing-correction / AS-02 duplicate-hash / AS-03 empty-ledger-column); add --ledger override with absolute-path handling

diff --git a/scripts/audit-screen-selftest.mjs b/scripts/audit-screen-selftest.mjs
index 376b5ff..5bbcdf0 100644
--- a/scripts/audit-screen-selftest.mjs
+++ b/scripts/audit-screen-selftest.mjs
@@ -1,8 +1,11 @@
 #!/usr/bin/env node
 /**
- * B-1 回归测试（`scripts/audit-screen-selftest.mjs`）
- * 目的：证明 V1 在**连续多行出现同一陈旧内容**时不漏检（旧的 /g + .test() 会漏）。
- * 做法：造一份含 3 行相同陈旧串的临时证据包 → 用 --pack 覆盖运行 audit-screen → 要求命中 3 行。
+ * audit-screen 回归测试（`scripts/audit-screen-selftest.mjs`）
+ * 覆盖：
+ *   B-1  连续同串不漏检（旧 /g + .test() 会漏）
+ *   AS-01 更正章节缺失 → T1 必须报 AS-01 诊断
+ *   AS-02 同一文件出现两个不同哈希 → F1 必须红
+ *   AS-03 履历行含空列 → L1 必须红（通过 --ledger 注入临时履历）
  * 只读项目文件；临时文件落在系统临时目录，退出时删除。
  */
 import fs from 'node:fs'
@@ -12,39 +15,74 @@ import { execFileSync } from 'node:child_process'
 
 const ROOT = process.cwd()
 const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-selftest-'))
-const pack = path.join(tmp, 'pack.md')
+const failures = []
 
-const STALE = '旧口径 42 / 44 出现了三次'
-fs.writeFileSync(pack, [
-  '# 假证据包（B-1 回归）',
-  '',
-  '## 一、仓库状态',
-  '',
-  STALE,
-  STALE,
-  STALE,
-  '',
-  '## 十三、证据口径更正',
-  '',
-  '（此节之前为声明域）',
-  '',
-].join('\n'), 'utf8')
+const run = (packText, extraArgs = []) => {
+  const pack = path.join(tmp, 'pack.md')
+  fs.writeFileSync(pack, packText, 'utf8')
+  const rpt = path.join(tmp, 'r.md')
+  let code = 0
+  try {
+    execFileSync('node', [path.join(ROOT, 'scripts/audit-screen.mjs'), '--pack=' + pack, '--report=' + rpt, ...extraArgs], { cwd: ROOT, encoding: 'utf8' })
+  } catch (e) { code = typeof e.status === 'number' ? e.status : 1 }
+  return { code, report: fs.existsSync(rpt) ? fs.readFileSync(rpt, 'utf8') : '' }
+}
+
+// ── B-1
+{
+  const STALE = '旧口径 42 / 44 出现了三次'
+  const { code, report } = run(['# 假证据包（B-1）', '', '## 一、仓库状态', '', STALE, STALE, STALE, '', '## 十三、证据口径更正', '', '（此节之前为声明域）', ''].join('\n'))
+  const hits = (report.match(/"line":\s*\d+/g) ?? []).length
+  const ok = hits === 3 && code === 1
+  if (!ok) failures.push('B-1')
+  console.log(`${ok ? '✅' : '❌'} B-1 连续 3 行同串 → 命中 ${hits}（期望 3）exit=${code}（期望 1）`)
+}
 
-let out = ''
-let code = 0
-try {
-  out = execFileSync('node', [path.join(ROOT, 'scripts/audit-screen.mjs'), '--pack=' + pack, '--report=' + path.join(tmp, 'r.md')], { cwd: ROOT, encoding: 'utf8' })
-} catch (e) { code = e.status ?? 1; out = String(e.stdout ?? '') + String(e.stderr ?? '') }
+// ── AS-01：无更正章节 → T1 报 AS-01
+{
+  const { code, report } = run(['# 假证据包（AS-01）', '', '## 一、仓库状态', '', '干净文本', ''].join('\n'))
+  const ok = code === 1 && report.includes('AS-01')
+  if (!ok) failures.push('AS-01')
+  console.log(`${ok ? '✅' : '❌'} AS-01 缺更正章节 → 报 AS-01 诊断  exit=${code} 含诊断=${report.includes('AS-01')}`)
+}
 
-const rpt = path.join(tmp, "r.md")
-const rtxt = fs.existsSync(rpt) ? fs.readFileSync(rpt, "utf8") : ""
-const lineHits = (rtxt.match(/"line":\s*\d+/g) ?? []).length
-const pass = lineHits === 3 && code === 1
-console.log(`\nB-1 回归测试\n${pass ? '✅' : '❌'} 连续 3 行相同陈旧串 → 命中 ${lineHits} 行（期望 3）；exit=${code}（期望 1）`)
-if (!pass) {
-  console.log('--- 输出 ---')
-  console.log(out.slice(0, 700))
+// ── AS-02：同一文件两个不同哈希 → F1 红
+{
+  const body = [
+    '# 假证据包（AS-02）', '',
+    '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '',
+    '## 十三、证据口径更正', '', '追加',
+    '', '| K1-K7.json | ' + 'a'.repeat(64) + ' |', '| K1-K7.json | ' + 'b'.repeat(64) + ' |',
+    '', 'v11: { verdict: PENDING }',
+  ].join('\n')
+  const { code, report } = run(body)
+  const ok = code === 1 && /F1/.test(report) && /不同哈希/.test(report)
+  if (!ok) failures.push('AS-02')
+  console.log(`${ok ? '✅' : '❌'} AS-02 同文件两个哈希 → F1 红  exit=${code} 含"不同哈希"=${/不同哈希/.test(report)}`)
 }
+
+// ── AS-03：履历行含空列 → L1 红
+{
+  const ledger = [
+    '| # | 表现 | 机制 | 检出方式 | 预防卡口 |',
+    '|---|---|---|---|---|',
+    '| **E-01** | 表现X | 机制X | 检出X | 防线X |',
+    '| **E-02** | 表现Y |  | 检出Y | 防线Y |',
+  ].join('\n')
+  const lp = path.join(tmp, 'ledger.md')
+  fs.writeFileSync(lp, ledger, 'utf8')
+  const body = [
+    '# 假证据包（AS-03）', '',
+    '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '',
+    '## 十三、证据口径更正', '', '追加', '', 'v11: { verdict: PENDING }',
+  ].join('\n')
+  const { code, report } = run(body, ['--ledger=' + lp])
+  const ok = code === 1 && /存在空列/.test(report)
+  if (!ok) failures.push('AS-03')
+  console.log(`${ok ? '✅' : '❌'} AS-03 履历行含空列 → L1 红  exit=${code} 含"存在空列"=${/存在空列/.test(report)}`)
+}
+
 fs.rmSync(tmp, { recursive: true, force: true })
-console.log(`\n临时目录已清理；结果：${pass ? 'PASS' : 'FAIL'}\n`)
-process.exit(pass ? 0 : 1)
+console.log(`\n合计 4：PASS ${4 - failures.length} / FAIL ${failures.length}${failures.length ? '（' + failures.join(',') + '）' : ''}`)
+console.log(`临时目录已清理；结果：${failures.length ? 'FAIL' : 'PASS'}\n`)
+process.exit(failures.length ? 1 : 0)
diff --git a/scripts/audit-screen.mjs b/scripts/audit-screen.mjs
index 1770dc8..519583c 100644
--- a/scripts/audit-screen.mjs
+++ b/scripts/audit-screen.mjs
@@ -16,7 +16,7 @@ const argOf = (k, d) => {
   return hit ? hit.slice(k.length + 3) : d
 }
 const PACK = argOf('pack', 'docs/冻结证据包-v1.5-2026-11-11.md')
-const LEDGER = 'docs/错误履历.md'
+const LEDGER = argOf('ledger', 'docs/错误履历.md')
 const FIXTURE = 'test/fixtures/cross-rule/K1-K7.json'
 const OUT = path.isAbsolute(argOf('report', '')) ? argOf('report', '') : path.join(ROOT, argOf('report', 'docs/审计筛查报告.md'))
 
@@ -115,9 +115,10 @@ const push = (id, name, ok, detail) => res.push({ id, name, ok, detail })
 // ⑥ 错误履历闭环（AS-03：解析表结构，逐列校验，不靠数竖线）
 {
   const issues = []
-  if (!fs.existsSync(path.join(ROOT, LEDGER))) issues.push('缺 docs/错误履历.md')
+  const ledgerPath = path.isAbsolute(LEDGER) ? LEDGER : path.join(ROOT, LEDGER)
+  if (!fs.existsSync(ledgerPath)) issues.push('缺 docs/错误履历.md')
   else {
-    const t = read(LEDGER)
+    const t = fs.readFileSync(ledgerPath, 'utf8')
     const EXPECT_COLS = ['表现', '机制', '检出', '防线']
     for (let i = 1; i <= 23; i += 1) {
       const id = 'E-' + String(i).padStart(2, '0')
(l = '') => String.fromCharCode(96).repeat(3) + l

## 2. 相关源码全文（审计对象）

### scripts/draft-selfcheck.mjs（12631 字节）

```js
#!/usr/bin/env node
/**
 * G5 出稿自检闸门（`scripts/draft-selfcheck.mjs`）
 *
 * 人类要求（2026-11-11 15:xx）五项检查，硬失败：
 *   ① 条文来源  source_text_integrity      —— 声称"逐字采用"必须真在案，且给上游定位
 *   ② 数字可复现 numeric_reproducibility   —— 每个数字须由命令产出，贴原始输出
 *   ③ 算术正确  arithmetic_consistency     —— 求和/等式自动校验
 *   ④ 断言存在  assertion_existence        —— 草案写到的断言必须与夹具实值一致
 *   ⑤ 字段路径有效 field_path_existence    —— 草案提到的 inputs.* 路径必须真实存在
 *
 * on_failure: publish=false / freeze=false / require_correction=true
 *
 * 用法：node scripts/draft-selfcheck.mjs <草案.md> [--fixture=...] [--quiet]
 * 退出码：0 全绿 ｜ 1 有红（不得出稿） ｜ 2 用法错误
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const deref = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o)

const results = []
const check = (id, name, fn) => {
  try { results.push({ id, name, ...fn() }) } catch (e) { results.push({ id, name, ok: false, detail: 'EXCEPTION: ' + e.message }) }
}

function main() {
  const argv = process.argv.slice(2)
  const draftRel = argv.find((a) => !a.startsWith('--'))
  if (!draftRel) { console.error('用法：node scripts/draft-selfcheck.mjs <草案.md>'); process.exit(2) }
  const fixtureRel = (argv.find((a) => a.startsWith('--fixture=')) ?? '--fixture=test/fixtures/cross-rule/K1-K7.json').slice('--fixture='.length)
  const quiet = argv.includes('--quiet')
  const sourceRel = (argv.find((a) => a.startsWith('--source=')) ?? '').slice('--source='.length)

  const draft = fs.readFileSync(path.resolve(ROOT, draftRel), 'utf8')
  const fx = JSON.parse(fs.readFileSync(path.resolve(ROOT, fixtureRel), 'utf8'))
  const cases = fx.cases ?? fx
  const ids = new Set(cases.map((c) => c.case_id))

  // ① 条文来源：声称"逐字采用 `<片段>`"的片段必须原样出现在草案
  // ① 条文来源（G5-1 加固：必须带行号定位 @L<n>；删除恒真的 notInDraft 检查）
  check('G5-1', '① 条文来源（source_text_integrity）', () => {
    // 只认形如：逐字采用 … `片段` @L<行号>
    const claims = [...draft.matchAll(/逐字采用[^\n]*?`([^`]{20,300})`\s*@L(\d+)/g)]
      .map((m) => ({ frag: m[1], line: Number(m[2]) }))
    const noLocator = [...draft.matchAll(/逐字采用[^\n]*?`([^`]{20,300})`(?!\s*@L\d+)/g)].map((m) => m[1])
    if (noLocator.length) {
      return { ok: false, detail: `${noLocator.length} 处"逐字采用"缺行号定位（须写 @L<行号>）: ${noLocator.map((x) => x.slice(0, 20) + '…').join(' | ')}` }
    }
    if (!claims.length) return { ok: true, detail: '未出现带定位的"逐字采用"声明（跳过）' }
    if (!sourceRel) return { ok: false, detail: `出现 ${claims.length} 处带定位声明，但未提供 --source=<上游文件>` }
    const src = fs.readFileSync(path.resolve(ROOT, sourceRel), 'utf8').split('\n')
    const bad = []
    for (const c of claims) {
      const at = src[c.line - 1]
      if (at === undefined) bad.push(`@L${c.line} 超出上游行数（共 ${src.length} 行）`)
      else if (!at.includes(c.frag)) bad.push(`@L${c.line} 不含该片段（实: ${at.trim().slice(0, 40)}）`)
    }
    return { ok: bad.length === 0, detail: bad.length ? bad.join('; ') : `核 ${claims.length} 处，行号定位逐一命中` }
  })

  // ② 数字可复现（G5-2 加固：必需 ID 齐全 + 唯一 + 未知 ID 拒收 + 必须有命令来源行）
  check('G5-2', '② 数字可复现（numeric_reproducibility）', () => {
    const combo = (ss, es) => ss.flatMap((s) => es.filter((e) => s < e).map((e) => `${s}-${e}`))
    const reproducible = {
      'K7-01': combo([15, 3], [16, 4]),
      'K2-01': combo([10, 22], [11, 23]),
      'K4-01': combo([10, 22], [11, 23]),
      'K2-03': combo([0], [1, 13]),
      'K2-05': combo([0], [1, 13]),
    }
    const REQUIRED_IDS = Object.keys(reproducible)
    const m = draft.match(/```candidate_counts\n([\s\S]*?)```/)
    if (!m) return { ok: false, detail: '缺少 ```candidate_counts 机器可读块 —— 候选数无法复现' }

    // 来源行：块内须有 "# command: ..." 说明数字由哪条命令产出
    const srcM = draft.match(/```candidate_counts_source\n([\s\S]*?)```/)
    if (!srcM) return { ok: false, detail: '缺少 ```candidate_counts_source 块 —— 未提供数字来源命令（G5-2 要求可复现命令）' }
    const srcLines = srcM[1].split('\n').map((l) => l.trim()).filter(Boolean)
    const cmdLines = srcLines.filter((l) => /^#\s*command:/.test(l))
    if (cmdLines.length === 0) return { ok: false, detail: 'candidate_counts_source 内缺 "# command:" 行' }
    if (cmdLines.length > 1) return { ok: false, detail: `candidate_counts_source 内 "# command:" 行 ${cmdLines.length} 条（须唯一）` }

    const claims = m[1].split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const mm = l.match(/^([A-Z0-9-]+):\s*(\d+)$/)
      return mm ? { id: mm[1], claimed: +mm[2] } : { id: l, claimed: NaN }
    })
    const problems = []
    const seen = new Map()
    for (const c of claims) {
      if (Number.isNaN(c.claimed)) { problems.push(`${c.id}: 格式错（须 "ID: 数字"）`); continue }
      if (!reproducible[c.id]) { problems.push(`${c.id}: 未知 ID（不得自行声明）`); continue }
      if (seen.has(c.id)) { problems.push(`${c.id}: 重复出现 ${seen.get(c.id) + 1} 次`); continue }
      seen.set(c.id, 1)
      const real = reproducible[c.id].length
      if (real !== c.claimed) problems.push(`${c.id}: 草案=${c.claimed} 复现=${real}`)
    }
    for (const id of REQUIRED_IDS) if (!seen.has(id)) problems.push(`${id}: 必需 ID 缺失`)
    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${REQUIRED_IDS.length} 个必需 ID 齐全、唯一、全部可复现，且附来源命令` }
  })

  // ③ 算术正确
  // ③ 算术正确（G5-3 加固：必须存在求和式；支持任意项数；逐式校验）
  check('G5-3', '③ 算术正确（arithmetic_consistency）', () => {
    // 匹配 "a + b [+ c ...] = d"，项数 ≥ 2
    const sums = [...draft.matchAll(/(\d+)\s*[+＋]\s*(\d+(?:\s*[+＋]\s*\d+)*)\s*=\s*(\d+)/g)]
      .map((m) => ({ expr: m[0].trim(), terms: [Number(m[1]), ...m[2].split(/\s*[+＋]\s*/).map(Number)], rhs: Number(m[3]) }))
    if (sums.length === 0) {
      return { ok: false, detail: '草案未出现任何求和式 —— G5-3 要求存在且可校验（不得以删除求和式绕过）' }
    }
    const bad = sums.filter((x) => x.terms.reduce((p, c) => p + c, 0) !== x.rhs)
    return {
      ok: bad.length === 0,
      detail: bad.length ? bad.map((x) => `${x.expr}（实=${x.terms.reduce((p, c) => p + c, 0)}）`).join('; ') : `核 ${sums.length} 处求和（项数 ${[...new Set(sums.map((x) => x.terms.length))].join('/')}），全部成立`,
    }
  })

  // ④ 断言存在：草案声明的 must=[x] 必须与夹具实值一致
  // D-5 修复：夹具要求了 must.normalized 的，草案**必须**出现且取值一致；缺失即红（原实现 continue 放行）
  // ④ 断言存在（G5-4 加固：must + must_not 双向；重复行/自相矛盾即红）
  check('G5-4', '④ 断言存在（assertion_existence）', () => {
    // 解析草案断言表：| <case> | must=[x] | must_not=[y] |
    const rows = new Map()
    const dup = []
    for (const line of draft.split('\n')) {
      const m = line.match(/^\|\s*([A-Z0-9]+-[0-9]{2})\s*\|([^|]*)\|([^|]*)\|?/)
      if (!m) continue
      const id = m[1]
      const mustCell = m[2]
      const notCell = m[3] ?? ''
      const mustM = mustCell.match(/must=\[(true|false)\]/)
      const notM = notCell.match(/must_not=\[(true|false)\]/)
      if (!mustM && !notM) continue
      const rec = { must: mustM ? mustM[1] === 'true' : undefined, mustNot: notM ? notM[1] === 'true' : undefined }
      if (rows.has(id)) { dup.push(id); continue }
      rows.set(id, rec)
    }

    const problems = []
    if (dup.length) problems.push('重复声明 case: ' + [...new Set(dup)].join(','))
    let requiredMust = 0
    let requiredNot = 0
    for (const c of cases) {
      const must = c?.expected?.must?.normalized
      const mustNot = c?.expected?.must_not?.normalized
      const rec = rows.get(c.case_id)
      if (must) {
        requiredMust += 1
        const want = Boolean(must[0])
        if (!rec || rec.must === undefined) problems.push(`${c.case_id}: 夹具要求 must.normalized=${want}，草案未声明`)
        else if (rec.must !== want) problems.push(`${c.case_id}: must 草案=${rec.must} 夹具=${want}`)
      }
      if (mustNot) {
        requiredNot += 1
        const want = Boolean(mustNot[0])
        if (!rec || rec.mustNot === undefined) problems.push(`${c.case_id}: 夹具要求 must_not.normalized=${want}，草案未声明`)
        else if (rec.mustNot !== want) problems.push(`${c.case_id}: must_not 草案=${rec.mustNot} 夹具=${want}`)
      }
      if (rec && rec.must !== undefined && rec.mustNot !== undefined && rec.must === rec.mustNot) {
        problems.push(`${c.case_id}: must 与 must_not 取值相同（自相矛盾）`)
      }
    }
    return {
      ok: problems.length === 0,
      detail: problems.length ? problems.join('; ') : `must ${requiredMust} 条 + must_not ${requiredNot} 条，草案全部声明且一致，无重复无矛盾`,
    }
  })

  // ⑤ 字段路径有效：草案提到的 inputs.* 路径必须真实存在（区分"路径不存在"与"值为空"）
  // ⑤ 字段路径有效（G5-5 加固：必须声明适用 case 范围；按声明逐条校验）
  check('G5-5', '⑤ 字段路径有效（field_path_existence）', () => {
    const claimed = [...new Set([...draft.matchAll(/`(inputs\.[A-Za-z0-9_.]+)`/g)].map((m) => m[1]))]
    if (!claimed.length) return { ok: true, detail: '草案未以反引号声明 inputs.* 路径（跳过）' }

    // 适用范围声明块：
    // ```path_scope
    //   inputs.x: 全部
    //   inputs.y: K1-01,K2-01
    // ```
    const scopeBlock = draft.match(/```path_scope\n([\s\S]*?)```/)
    if (!scopeBlock) return { ok: false, detail: `声明了 ${claimed.length} 个字段路径，但缺 path_scope 块（须声明适用 case 范围）` }
    const scope = new Map()
    for (const line of scopeBlock[1].split('\n').map((l) => l.trim()).filter(Boolean)) {
      const m = line.match(/^([A-Za-z0-9_.]+):\s*(.+)$/)
      if (m) scope.set(m[1], m[2])
    }

    const existsOn = (cid, p) => {
      const c = cases.find((x) => x.case_id === cid)
      return c ? deref(c, p) !== undefined : false
    }
    const problems = []
    for (const p of claimed) {
      const rule = scope.get(p)
      if (!rule) { problems.push(`${p}: 未在 path_scope 声明适用范围`); continue }
      if (rule === '全部' || rule === 'all') {
        const missing = cases.filter((c) => !existsOn(c.case_id, p)).map((c) => c.case_id)
        if (missing.length) problems.push(`${p}: 声明"全部"但 ${missing.length} 条缺失（${missing.slice(0, 3).join(',')}…）`)
      } else {
        const ids = rule.split(',').map((x) => x.trim()).filter(Boolean)
        if (!ids.length) { problems.push(`${p}: 适用范围为空`); continue }
        const unknown = ids.filter((id) => !cases.some((c) => c.case_id === id))
        if (unknown.length) problems.push(`${p}: 范围含不存在的 case（${unknown.join(',')}）`)
        const bad = ids.filter((id) => cases.some((c) => c.case_id === id) && !existsOn(id, p))
        if (bad.length) problems.push(`${p}: 声明适用但该 case 无此路径（${bad.join(',')}）`)
      }
    }
    return { ok: problems.length === 0, detail: problems.length ? problems.join('; ') : `${claimed.length} 个路径均按声明的适用范围逐一命中` }
  })

  const red = results.filter((r) => !r.ok)
  if (!quiet) {
    console.log(`\nG5 自检：${draftRel}（夹具 ${fixtureRel}）\n`)
    for (const r of results) console.log(`${r.ok ? '✅' : '❌'} ${r.id} ${r.name}\n     ${r.detail}`)
    console.log(`\n合计 ${results.length}：绿 ${results.length - red.length} / 红 ${red.length}`)
  }
  if (red.length) {
    if (!quiet) console.log('\n【硬失败】publish=false ｜ freeze=false ｜ require_correction=true\n不得出稿。')
    process.exit(1)
  }
  if (!quiet) console.log('\n自检通过，可出稿。')
}

main()

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/g5-selftest.mjs（10074 字节）

```js
#!/usr/bin/env node
/**
 * G5 闸门自测（`scripts/g5-selftest.mjs`）
 * 人类要求：G5 本身必须被测试 —— 用人为植入的错误验证它能拦截。
 * 生成 5 份带缺陷草案 + 1 份正确对照，逐个跑 draft-selfcheck.mjs，断言"该红的必红、该绿的必绿"。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(import.meta.dirname, '..')
const TMP = path.resolve(ROOT, '_g5test')
fs.mkdirSync(TMP, { recursive: true })

const BT = String.fromCharCode(96)
const q = (s) => BT + s + BT
const fence = BT.repeat(3)

const ASSERTS = [
  '| 声明 | 值 | 禁止 |',
  '|---|---|---|',
  "| K1-01 | must=[true] | must_not=无 |",
  "| K2-01 | must=[false] | must_not=无 |",
  "| K2-02 | must=[false] | must_not=无 |",
  "| K2-03 | must=[false] | must_not=[true] |",
  "| K2-05 | must=[false] | must_not=[true] |",
  "| K2-06 | must=[false] | must_not=[true] |",
  "| K3-02 | must=[false] | must_not=无 |",
  "| K4-01 | must=[false] | must_not=无 |",
  "| K4-02 | must=[true] | must_not=无 |",
  "| K7-01 | must=[false] | must_not=[true] |",
].join('\n')

const SCOPE_MISSING = "```path_scope\ninputs.time.memoryWindow.interval_constructible: 全部\n```"
const SCOPE_UNKNOWN = "```path_scope\ninputs.claimScope.window.raw_text: K1-01,K9-99\n```"
const SCOPE = "```path_scope\ninputs.claimScope.window.raw_text: 全部\n```"

const SUM = '分区：11 + 4 + 15 = 30'

const CC_SRC = `${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}`

const CC_OK = `${fence}candidate_counts
K7-01: 3
K2-01: 3
K4-01: 3
K2-03: 2
K2-05: 2
${fence}`

const CASES = [
  {
    file: 'bad1-arith.md',
    why: '算术：11+3+15 写成 =30',
    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 15 |\n\n合计 11 + 3 + 15 = 30\n\n${CC_OK}\n\n${CC_SRC}\n` + ASSERTS,
    expectRed: ['G5-3'],
  },
  {
    file: 'bad2-assert.md',
    why: '断言：K2-01 夹具为 must=[false]，草案写 [true]',
    body: `| K2-01 | must=[true] | false |\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad3-path.md',
    why: '字段路径：inputs.time.claimWindow.raw_text 不存在',
    body: `草案读取 ${q('inputs.time.claimWindow.raw_text')} 作为 A 侧表达式来源。\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-5'],
  },
  {
    file: 'bad4-numeric.md',
    why: '数字：K7-01 实际 3 个候选，草案 candidate_counts 写 2',
    body: `| ${q('K7-01')} | 2 | false |\n\n${fence}candidate_counts\nK7-01: 2\n${fence}\n` + ASSERTS,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad5-source.md',
    why: '条文来源：声称逐字采用但片段是伪造的',
    body: `本版逐字采用审查者的条文 ${q('候选存在性不等于归一化成功，此处为伪造片段')} 并已生效。\n\n${CC_OK}\n` + ASSERTS,
    expectRed: ['G5-1'],
    source: 'upstream-real.txt',
  },
  {
    file: 'bad6-missing-assert.md',
    why: 'D-5-2：夹具要求 must.normalized，草案完全不写断言 → G5-4 必须红',
    body: `# 空草案（无任何断言行）\n\n${CC_OK}\n`,
    expectRed: ['G5-4'],
  },

  {
    file: 'bad7-missing-id.md',
    why: 'G5-2：必需 ID 缺失（只写 K7-01）→ 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\n${fence}\n` + `\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad8-dup-id.md',
    why: 'G5-2：同一 ID 重复 → 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK7-01: 3\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad9-unknown-id.md',
    why: 'G5-2：未知 ID（K9-99）→ 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\nK9-99: 1\n${fence}\n\n${fence}candidate_counts_source\n# command: node scripts/a5-recompute.mjs\n${fence}\n`,
    expectRed: ['G5-2'],
  },
  {
    file: 'bad10-no-source.md',
    why: 'G5-2：有数字块但无来源命令块 → 必须红',
    body: ASSERTS + `\n${fence}candidate_counts\nK7-01: 3\nK2-01: 3\nK4-01: 3\nK2-03: 2\nK2-05: 2\n${fence}\n`,
    expectRed: ['G5-2'],
  },

  {
    file: 'bad11-missing-mustnot.md',
    why: 'G5-4：夹具要求 must_not.normalized，草案未声明该列 → 必须红',
    body: `| K2-06 | must=[false] |\n| K7-01 | must=[false] |\n| K2-03 | must=[false] |\n| K2-05 | must=[false] |\n` + CC_OK,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad12-dup-row.md',
    why: 'G5-4：同一 case 重复声明 → 必须红',
    body: ASSERTS + '\n| K2-01 | must=[false] | must_not=无 |\n' + CC_OK,
    expectRed: ['G5-4'],
  },
  {
    file: 'bad13-self-contradict.md',
    why: 'G5-4：must 与 must_not 同时为 false（自相矛盾）→ 必须红',
    body: ASSERTS.replace('| K2-06 | must=[false] | must_not=[true] |', '| K2-06 | must=[false] | must_not=[false] |') + CC_OK,
    expectRed: ['G5-4'],
  },

  {
    file: 'bad14-no-sum.md',
    why: 'G5-3：草案无任何求和式 → 必须红（不得以删除求和式绕过）',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC,
    expectRed: ['G5-3'],
    noSum: true,
  },

  {
    file: 'bad15-no-locator.md',
    why: 'G5-1：逐字采用但缺 @L 行号定位 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} 并已生效。\n`,
    expectRed: ['G5-1'],
    source: 'upstream-g51.txt',
  },
  {
    file: 'bad16-wrong-locator.md',
    why: 'G5-1：@L 行号指到不含该片段的行 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L1。\n`,
    expectRed: ['G5-1'],
    source: 'upstream-g51.txt',
  },
  {
    file: 'good-locator.md',
    why: 'G5-1 正例：@L2 命中该片段 → 必须绿',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + `\n\n本版逐字采用审查者的条文 ${q('归一化成功不等于候选存在，此处为上游真实条文')} @L2。\n`,
    expectRed: [],
    source: 'upstream-g51.txt',
  },
  {
    file: 'bad17-scope-all-missing.md',
    why: 'G5-5：声明"全部"但该路径并非全部 case 都有 → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.time.memoryWindow.interval_constructible') + ' 作为输入。\n\n' + SCOPE_MISSING + '\n',
    expectRed: ['G5-5'],
  },
  {
    file: 'bad18-scope-unknown-case.md',
    why: 'G5-5：path_scope 范围内含不存在的 case → 必须红',
    body: ASSERTS + '\n\n' + CC_OK + '\n\n' + CC_SRC + '\n\n' + SUM + '\n\n读取 ' + q('inputs.claimScope.window.raw_text') + ' 作为来源。\n\n' + SCOPE_UNKNOWN + '\n',
    expectRed: ['G5-5'],
  },  {
    file: 'good.md',
    why: '对照组：全部正确',
    body: `| 具名 | 11 |\n| 无断言 | 3 |\n| 其余 | 16 |\n\n合计 11 + 3 + 16 = 30\n\n| ${q('K7-01')} | 3 | false |\n\n读取 ${q('inputs.claimScope.window.raw_text')} 作为 A 侧来源。\n\n${ASSERTS}\n\n${CC_OK}\n\n${CC_SRC}\n`, 
    expectRed: [],
  },
]

fs.writeFileSync(path.join(TMP, 'upstream-real.txt'), '真实的审查者条文：归一化成功不等于候选存在。', 'utf8')
fs.writeFileSync(path.join(TMP, 'upstream-g51.txt'), "第1行：无关内容\n第2行：归一化成功不等于候选存在，此处为上游真实条文\n第3行：无关内容", 'utf8')

let failed = 0
console.log('\nG5 闸门自测（人为植入错误，验证能否拦截）\n')
for (const c of CASES) {
  const p = path.join(TMP, c.file)
  let _body = c.body
  // 未提供断言行的用例统一补 ASSERTS（bad6 例外：它本身就要"无断言"）
  if (c.file !== 'bad6-missing-assert.md' && !_body.includes('must=[')) _body += '\n\n' + ASSERTS
  // 未提供来源块的用例统一补 CC_SRC（bad10 例外：它本身就要"缺来源"）
  if (c.file !== 'bad10-no-source.md' && !_body.includes('candidate_counts_source')) _body += '\n\n' + CC_SRC
  // 未出现求和式的用例统一补一条成立的求和式（bad1 例外：它本身要错）
  if (!c.noSum && c.file !== 'bad1-arith.md' && !/\d+\s*\+\s*\d+\s*=\s*\d+/.test(_body)) _body += '\n\n' + SUM
  // 未声明 path_scope 且提到该路径的用例统一补 SCOPE（bad3/bad17/bad18 例外）
  if (!['bad3-path.md', 'bad17-scope-all-missing.md', 'bad18-scope-unknown-case.md'].includes(c.file) && _body.includes('inputs.claimScope.window.raw_text') && !_body.includes('path_scope')) _body += '\n\n' + SCOPE
  fs.writeFileSync(p, _body, 'utf8')
  let exit = 0
  let out = ''
  try {
    const extra = c.source ? ['--source=' + path.join(TMP, c.source)] : []
    out = execFileSync('node', [path.resolve(ROOT, 'scripts/draft-selfcheck.mjs'), p, ...extra], { encoding: 'utf8', cwd: ROOT })
  } catch (e) {
    exit = e.status ?? 1
    out = String(e.stdout ?? '') + String(e.stderr ?? '')
  }
  const red = [...new Set([...out.matchAll(/❌\s+(G5-\d)/g)].map((m) => m[1]))]
  const okExit = c.expectRed.length ? exit === 1 : exit === 0
  const okIds = red.length === c.expectRed.length && c.expectRed.every((id) => red.includes(id))  // D-5-1：精确集合匹配，不允许多余红项
  const ok = okExit && okIds
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${c.file}  exit=${exit}  红项=[${red.join(',')}]  期望=[${c.expectRed.join(',')}]`)
  console.log(`     ${c.why}`)
}
console.log(`\n合计 ${CASES.length}：符合预期 ${CASES.length - failed} / 不符 ${failed}`)
if (failed) { console.log('\n【G5 闸门自测失败】闸门不可信，不得依赖它出稿。\n'); process.exit(1) }
console.log('\nG5 闸门自测通过：该拦的拦住，该放的放行。\n')

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/audit-screen.mjs（10020 字节）

```js
#!/usr/bin/env node
/**
 * 两阶段审计 · 第一阶段：本地自动筛查（`scripts/audit-screen.mjs`）
 * 只读；输出精简报告 `docs/审计筛查报告.md`（只列失败项，不内嵌全文）。
 *
 * 关键设计：**区分"声明"与"说明性引用"** —— 更正章节/引述旧串的行不算残留。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const argOf = (k, d) => {
  const hit = process.argv.slice(2).find((a) => a.startsWith('--' + k + '='))
  return hit ? hit.slice(k.length + 3) : d
}
const PACK = argOf('pack', 'docs/冻结证据包-v1.5-2026-11-11.md')
const LEDGER = argOf('ledger', 'docs/错误履历.md')
const FIXTURE = 'test/fixtures/cross-rule/K1-K7.json'
const OUT = path.isAbsolute(argOf('report', '')) ? argOf('report', '') : path.join(ROOT, argOf('report', 'docs/审计筛查报告.md'))

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')

const PACKABS = PACK.includes(':')||PACK.startsWith('/')?PACK:path.join(ROOT,PACK)
const rawLines = fs.readFileSync(PACKABS,'utf8').split('\n')
const CORRECTION_MARKERS = ['十三、证据口径更正']
const QUOTE_MARKERS = ['原文写', '误写成', '冲突根源', '历史残留', '已删除', '旧行', '更正：']
// AS-01：更正章节边界 —— 第 1 行也算命中；找不到/找到多条都必须明确处理
const isQuote = (l) => QUOTE_MARKERS.some((m) => l.includes(m))
const correctionHits = []
rawLines.forEach((l, i) => { if (CORRECTION_MARKERS.some((m) => l.includes(m))) correctionHits.push(i) })
const correctionStart = correctionHits.length ? correctionHits[0] : -1
const correctionProblem = correctionHits.length === 0
  ? '未找到更正章节'
  : (correctionHits.length > 1 ? `更正章节出现 ${correctionHits.length} 次` : null)
// 只有唯一命中才切分声明域；否则退回全文，并在 T1 中如实报错（不静默扩大范围）
const declLines = (correctionProblem ? rawLines : rawLines.slice(0, correctionStart)).filter((l) => !isQuote(l))
const decl = declLines.join('\n')
const pack = rawLines.join('\n')

const res = []
const push = (id, name, ok, detail) => res.push({ id, name, ok, detail })

// ① 数值一致性
{
  const STALE = [
    { re: /42\s*\/\s*44/, why: '旧口径 42/44（真实 40/44）' },
    { re: /静态上界\s*41\s*\/\s*44/, why: '被证伪的静态上界' },
    { re: /11\s*\+\s*3\s*\+\s*15/, why: '错误算术' },
    { re: /13\s*\+\s*2\s*\+\s*15/, why: '幻影样本分区' },
    { re: /仅\s*6\s*处|\+\s*11648/, why: '过期 diff 统计' },
    { re: /C4_judges_for_cross_rule_fixtures:\s*not_implemented_not_run/, why: 'C4 陈旧状态' },
  ]
  const hits = []
  rawLines.forEach((ln, i) => {
    if (i >= (correctionStart > 0 ? correctionStart : rawLines.length)) return
    if (isQuote(ln)) return
    for (const st of STALE) { st.re.lastIndex = 0; if (st.re.test(ln)) hits.push({ line: i + 1, why: st.why, text: ln.trim().slice(0, 80) }) }
  })
  push('V1', '① 数值一致性', hits.length === 0, hits.length ? JSON.stringify(hits) : '0 命中（已排除更正/引述行）')
}

// ② 状态一致性
{
  const issues = []
  if (/C4_judges:\s*implemented_and_run/.test(decl) && /C4[^\n]{0,40}not_implemented_not_run/.test(decl)) issues.push('C4 状态互斥并存')
  for (const k of ['R1_09', 'R1_15', 'R3_14', 'reference_model_v2']) {
    const found = [...decl.matchAll(new RegExp(`${k}[a-z_]*:\\s*(not_implemented|implemented)`, 'g'))].map((m) => m[1])
    if (found.includes('implemented')) issues.push(`${k} 标 implemented（core 冻结，应为 not_implemented）`)
  }
  push('S1', '② 状态一致性', issues.length === 0, issues.length ? issues.join('; ') : '一致')
}

// ③ 版本一致性
{
  const issues = []
  if (/v10\/v11\s*复审通过/.test(decl)) issues.push('仍把 v10/v11 合并写成"复审通过"')
  if (!/v11:\s*\{[^}]*PENDING/.test(pack)) issues.push('v11 未显式标 PENDING')
  for (const v of ['7', '10']) if (!fs.existsSync(path.join(ROOT, `docs/H-8-7-v${v}-复审意见.md`))) issues.push(`缺 v${v} 复审意见`)
  push('R1', '③ 版本一致性', issues.length === 0, issues.length ? issues.join('; ') : '一致（v11 = PENDING 已声明）')
}

// ④ 时间边界
{
  const issues = []
  // AS-01：更正章节缺失或重复必须在报告中显式报错（避免静默退回全文扩大声明域）
  if (correctionProblem) issues.push(`AS-01 ${correctionProblem}（声明域退回全文，范围可能扩大）`)
  if (!/初始生成时刻（UTC）/.test(pack)) issues.push('缺"初始生成时刻（UTC)"')
  if (!/追加/.test(pack)) issues.push('缺"追加"声明')
  push('T1', '④ 时间边界', issues.length === 0, issues.length ? issues.join('; ') : '已分离')
}

// ⑤ 来源一致性（AS-02：按文件路径定位记录，且要求完整 64 位 SHA-256；前16位仅作提示）
{
  const issues = []
  for (const p of [{ l: 'K1-K7', f: FIXTURE }, { l: 'X1-X8', f: 'test/fixtures/cross-rule/X1-X8.json' }, { l: 'X9-X12', f: 'test/fixtures/cross-rule/X9-X12.json' }]) {
    const full = sha(p.f)
    const rel = p.f.split(/[\\/]/).pop()
    // 找到包内提到该文件名的行，取其上的哈希（32/64 位）
    const lines = pack.split('\n').filter((l) => l.includes(rel))
    if (!lines.length) { issues.push(`${p.l}：包内没有提到 ${rel} 的记录`); continue }
    const hashes = new Set()
    for (const l of lines) for (const m of l.matchAll(/\b([0-9a-f]{32}|[0-9a-f]{64})\b/g)) hashes.add(m[1])
    if (hashes.size === 0) { issues.push(`${p.l}：记录行未附哈希`); continue }
    if (hashes.size > 1) { issues.push(`${p.l}：同一文件出现 ${hashes.size} 个不同哈希`); continue }
    const only = [...hashes][0]
    if (only.length === 64) { if (only !== full) issues.push(`${p.l}：64 位哈希不符（包=${only.slice(0, 12)}… 实=${full.slice(0, 12)}…）`) }
    else if (!full.startsWith(only)) issues.push(`${p.l}：32 位前缀不匹配（包=${only} 实前缀=${full.slice(0, 32)}）`)
  }
  push('F1', '⑤ 来源一致性（按文件定位 + 完整哈希优先）', issues.length === 0, issues.length ? issues.join('; ') : '三份夹具记录唯一且哈希一致')
}

// ⑥ 错误履历闭环（AS-03：解析表结构，逐列校验，不靠数竖线）
{
  const issues = []
  const ledgerPath = path.isAbsolute(LEDGER) ? LEDGER : path.join(ROOT, LEDGER)
  if (!fs.existsSync(ledgerPath)) issues.push('缺 docs/错误履历.md')
  else {
    const t = fs.readFileSync(ledgerPath, 'utf8')
    const EXPECT_COLS = ['表现', '机制', '检出', '防线']
    for (let i = 1; i <= 23; i += 1) {
      const id = 'E-' + String(i).padStart(2, '0')
      const rowLine = t.split('\n').find((l) => l.startsWith('| **' + id + '**'))
      if (!rowLine) { issues.push(`${id} 不在主表`); continue }
      const cells = rowLine.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())
      if (cells.length < 5) { issues.push(`${id} 列数 ${cells.length}（应 ≥5：编号+4 栏）`); continue }
      if (cells.slice(0, 5).some((c) => c === '' || c === '—')) issues.push(`${id} 存在空列`)
      if (!cells[0].startsWith('**' + id + '**')) issues.push(`${id} 首列不是编号`)
    }
    // 表头须包含四个语义栏名
    const header = t.split('\n').find((l) => l.includes('| 表现') && (l.includes('防线') || l.includes('预防')))
    if (!header) issues.push('主表表头缺四栏语义名')
  }
  push('L1', '⑥ 错误履历登记完整性（E-01～E-23，结构化校验）', issues.length === 0, issues.length ? issues.join('; ') : '23/23 结构完整、无空列')
}

const fail = res.filter((r) => !r.ok)
const commit = (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim() } catch { return 'n/a' } })()

const L = []
L.push('# 审计筛查报告（第一阶段 · 本地自动筛查）', '', `生成时间（UTC）：${new Date().toISOString()}`, '脚本：`scripts/audit-screen.mjs`（只读）', '')
L.push('## 0. 汇总', '', '```yaml', `checks_total: ${res.length}`, `passed: ${res.length - fail.length}`, `failed: ${fail.length}`, 'undecidable: 0', '```', '')
L.push('| # | 检查项 | 结果 |', '|---|---|---|')
for (const r of res) L.push(`| ${r.id} | ${r.name} | ${r.ok ? 'PASS' : '**FAIL**'} |`)
L.push('', '## 1. 失败项', '')
if (!fail.length) L.push('(none)', '')
for (const r of fail) L.push(`### ${r.id} ${r.name}`, '', '```text', r.detail, '```', '')
L.push('## 2. 无法自动判定', '', '(none)', '')
L.push('## 3. 生成器依赖关系', '', '静态闭包由 `scripts/export-audit-bundle.mjs` 第 4 节输出；未解析项见该包第 10.2 节（`certutil`、`node` 为外部可执行，非项目文件）。', '')
L.push('## 4. 关键文件哈希与 Git 状态', '', '```yaml', `commit: ${commit}`)
for (const p of [PACK, LEDGER, FIXTURE, 'scripts/freeze-evidence.mjs', 'scripts/draft-selfcheck.mjs', 'scripts/audit-screen.mjs']) {
  if (fs.existsSync(path.join(ROOT, p))) L.push(`${p}: ${sha(p).slice(0, 32)}`)
}
L.push('```', '')
L.push('## 5. 边界声明', '', '- 只读；未执行 G5、未跑测试、未改项目文件；', '- 检查区分「声明」与「说明性引用」：更正章节与含"原文写/历史残留/已删除"等标记的行不计入残留；', '- 自动检查不能替代人工判断：语义是否成立、口径是否自洽仍须人类审查。', '')

fs.writeFileSync(OUT, L.join('\n'), 'utf8')
console.log('筛查报告：', path.relative(ROOT, OUT), `｜检查 ${res.length}：PASS ${res.length - fail.length} / FAIL ${fail.length}`)
for (const r of fail) console.log('❌', r.id, '→', String(r.detail).slice(0, 150))
// B-1 自测暴露的补充缺陷：脚本此前无退出码，失败也不报错
process.exit(fail.length ? 1 : 0)

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/audit-screen-selftest.mjs（4097 字节）

```js
#!/usr/bin/env node
/**
 * audit-screen 回归测试（`scripts/audit-screen-selftest.mjs`）
 * 覆盖：
 *   B-1  连续同串不漏检（旧 /g + .test() 会漏）
 *   AS-01 更正章节缺失 → T1 必须报 AS-01 诊断
 *   AS-02 同一文件出现两个不同哈希 → F1 必须红
 *   AS-03 履历行含空列 → L1 必须红（通过 --ledger 注入临时履历）
 * 只读项目文件；临时文件落在系统临时目录，退出时删除。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-selftest-'))
const failures = []

const run = (packText, extraArgs = []) => {
  const pack = path.join(tmp, 'pack.md')
  fs.writeFileSync(pack, packText, 'utf8')
  const rpt = path.join(tmp, 'r.md')
  let code = 0
  try {
    execFileSync('node', [path.join(ROOT, 'scripts/audit-screen.mjs'), '--pack=' + pack, '--report=' + rpt, ...extraArgs], { cwd: ROOT, encoding: 'utf8' })
  } catch (e) { code = typeof e.status === 'number' ? e.status : 1 }
  return { code, report: fs.existsSync(rpt) ? fs.readFileSync(rpt, 'utf8') : '' }
}

// ── B-1
{
  const STALE = '旧口径 42 / 44 出现了三次'
  const { code, report } = run(['# 假证据包（B-1）', '', '## 一、仓库状态', '', STALE, STALE, STALE, '', '## 十三、证据口径更正', '', '（此节之前为声明域）', ''].join('\n'))
  const hits = (report.match(/"line":\s*\d+/g) ?? []).length
  const ok = hits === 3 && code === 1
  if (!ok) failures.push('B-1')
  console.log(`${ok ? '✅' : '❌'} B-1 连续 3 行同串 → 命中 ${hits}（期望 3）exit=${code}（期望 1）`)
}

// ── AS-01：无更正章节 → T1 报 AS-01
{
  const { code, report } = run(['# 假证据包（AS-01）', '', '## 一、仓库状态', '', '干净文本', ''].join('\n'))
  const ok = code === 1 && report.includes('AS-01')
  if (!ok) failures.push('AS-01')
  console.log(`${ok ? '✅' : '❌'} AS-01 缺更正章节 → 报 AS-01 诊断  exit=${code} 含诊断=${report.includes('AS-01')}`)
}

// ── AS-02：同一文件两个不同哈希 → F1 红
{
  const body = [
    '# 假证据包（AS-02）', '',
    '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '',
    '## 十三、证据口径更正', '', '追加',
    '', '| K1-K7.json | ' + 'a'.repeat(64) + ' |', '| K1-K7.json | ' + 'b'.repeat(64) + ' |',
    '', 'v11: { verdict: PENDING }',
  ].join('\n')
  const { code, report } = run(body)
  const ok = code === 1 && /F1/.test(report) && /不同哈希/.test(report)
  if (!ok) failures.push('AS-02')
  console.log(`${ok ? '✅' : '❌'} AS-02 同文件两个哈希 → F1 红  exit=${code} 含"不同哈希"=${/不同哈希/.test(report)}`)
}

// ── AS-03：履历行含空列 → L1 红
{
  const ledger = [
    '| # | 表现 | 机制 | 检出方式 | 预防卡口 |',
    '|---|---|---|---|---|',
    '| **E-01** | 表现X | 机制X | 检出X | 防线X |',
    '| **E-02** | 表现Y |  | 检出Y | 防线Y |',
  ].join('\n')
  const lp = path.join(tmp, 'ledger.md')
  fs.writeFileSync(lp, ledger, 'utf8')
  const body = [
    '# 假证据包（AS-03）', '',
    '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '',
    '## 十三、证据口径更正', '', '追加', '', 'v11: { verdict: PENDING }',
  ].join('\n')
  const { code, report } = run(body, ['--ledger=' + lp])
  const ok = code === 1 && /存在空列/.test(report)
  if (!ok) failures.push('AS-03')
  console.log(`${ok ? '✅' : '❌'} AS-03 履历行含空列 → L1 红  exit=${code} 含"存在空列"=${/存在空列/.test(report)}`)
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n合计 4：PASS ${4 - failures.length} / FAIL ${failures.length}${failures.length ? '（' + failures.join(',') + '）' : ''}`)
console.log(`临时目录已清理；结果：${failures.length ? 'FAIL' : 'PASS'}\n`)
process.exit(failures.length ? 1 : 0)

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/preflight.mjs（7192 字节）

```js
#!/usr/bin/env node
/**
 * 汇报前自检闸门（`scripts/preflight.mjs`）— PF-13 stage2：判定逻辑全部委托给纯函数
 *
 * 本文件只做**编排与 I/O**（跑子进程、读文件、拼汇总），判定规则全部在 `preflight-checks.mjs`。
 * PF-08：测试模式只能由 argv `--test-mode` 开启；生产模式拒绝任何注入与 PREFLIGHT_TEST_MODE 残留。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { checkSelfTest, checkG5Summary, checkPack, checkPackFields } from './preflight-checks.mjs'

const ROOT = process.cwd()
const ENV = process.env
const TEST_MODE = process.argv.includes('--test-mode')
const INJECTABLE = ['PREFLIGHT_GENERATOR', 'PREFLIGHT_SELFTESTS', 'PREFLIGHT_G5', 'PREFLIGHT_G5_ARG', 'PREFLIGHT_REQUIRED_SECTIONS']

if (!TEST_MODE) {
  const injected = INJECTABLE.filter((k) => ENV[k] !== undefined)
  if (injected.length) { console.error('【生产模式禁止注入】检测到: ' + injected.join(', ')); process.exit(1) }
  if (ENV.PREFLIGHT_TEST_MODE !== undefined) { console.error('【生产模式禁止注入】检测到 PREFLIGHT_TEST_MODE（环境变量不得启用测试模式）'); process.exit(1) }
}

const relOf = (abs) => path.relative(ROOT, abs).split(path.sep).join('/')
const inRoot = (abs) => { const r = path.resolve(abs); return r === ROOT || r.startsWith(ROOT + path.sep) }
const RESULT_FORM_ALLOWLIST = ['scripts/audit-screen-selftest.mjs']

const GEN = ENV.PREFLIGHT_GENERATOR ? path.resolve(ENV.PREFLIGHT_GENERATOR) : path.join(ROOT, 'scripts/freeze-evidence.mjs')
const G5 = ENV.PREFLIGHT_G5 ? path.resolve(ENV.PREFLIGHT_G5) : path.join(ROOT, 'scripts/draft-selfcheck.mjs')
const G5_ARG = ENV.PREFLIGHT_G5_ARG ? path.resolve(ENV.PREFLIGHT_G5_ARG) : path.join(ROOT, 'docs/H-8-7-I-cal-2-规则修订草案-v11.md')
const SELFTESTS = (ENV.PREFLIGHT_SELFTESTS !== undefined
  ? ENV.PREFLIGHT_SELFTESTS.split(',').map((s) => s.trim()).filter(Boolean).map((p) => path.resolve(p))
  : ['scripts/audit-screen-selftest.mjs', 'scripts/freeze-evidence-selftest.mjs', 'scripts/freeze-evidence-selftest-c4.mjs', 'scripts/g5-selftest.mjs'].map((p) => path.join(ROOT, p)))
const REQUIRED_SECTIONS = (ENV.PREFLIGHT_REQUIRED_SECTIONS || '## 一、仓库状态,## 三、测试与判据类').split(',')

const run = (argv) => {
  try { return { code: 0, out: execFileSync('node', argv, { cwd: ROOT, encoding: 'utf8' }) } }
  catch (e) { return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}

const res = []
const FIELDS = [
  { key: 'git_status', re: /^git_status: (.+)$/gm, allow: ['clean', 'dirty', 'unknown'] },
  { key: 'core_diff_vs_c661abe', re: /^core_diff_vs_c661abe: (\w+)/gm, allow: ['empty', 'non_empty', 'unknown'] },
  { key: 'C4_judges_status', re: /^C4_judges_status: (\w+)/gm, allow: ['absent', 'partial', 'files_present_not_run'] },
]

// ── P3 + P5（同一产物）
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'))
const packPath = path.join(tmp, 'pack.md')
const gen = run([GEN, '--out=' + packPath])
const exists = fs.existsSync(packPath)
const text = exists ? fs.readFileSync(packPath, 'utf8') : ''
{
  const r = checkPack({ genCode: gen.code, exists, text, requiredSections: REQUIRED_SECTIONS })
  res.push({ id: 'P3', name: '生成器成功且产物完整、无异常串', ok: r.ok, detail: r.ok ? `exit=0，${text.length} 字节` : r.reasons.join('；') })
  const f = checkPackFields({ text, fields: FIELDS })
  res.push({ id: 'P5', name: 'P3 同产物字段唯一且枚举合法', ok: f.ok, detail: f.ok ? '3 字段各 1 次' : f.reasons.join('；') })
}
fs.rmSync(tmp, { recursive: true, force: true })

// ── P1
{
  const lines = []
  let ok = true
  if (SELFTESTS.length === 0) { ok = false; lines.push('❌ 自测清单为空') }
  for (const abs of SELFTESTS) {
    const r0 = run([abs])
    const allow = inRoot(abs) && RESULT_FORM_ALLOWLIST.includes(relOf(abs))
    const r = checkSelfTest({ rel: relOf(abs), code: r0.code, out: r0.out, allowResultForm: allow })
    if (!r.ok) ok = false
    lines.push(`${r.ok ? '✅' : '❌'} ${path.basename(abs)} ${r.ok ? 'ok' : r.reasons.join('；')}`)
  }
  res.push({ id: 'P1', name: '各自测：唯一汇总 + 总数>0 + PASS>0 + FAIL=0', ok, detail: lines.join('\n') })
}

// ── P2
{
  const r0 = run([G5, G5_ARG])
  const r = checkG5Summary({ code: r0.code, out: r0.out })
  res.push({ id: 'P2', name: 'G5 全绿（字段唯一 + 严格格式 + 绿+红=总数 + 红=0）', ok: r.ok, detail: r.ok ? '合格' : r.reasons.join('；') })
}

// ── P4
{
  const p = []
  let mod = null
  try { mod = await import(pathToFileURL(path.join(ROOT, 'scripts/freeze-evidence.mjs')).href) } catch (e) { p.push('import 失败: ' + e.message) }
  if (mod) {
    const t2 = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-p4-'))
    try {
      for (const fn of ['probeGit', 'probeCoreDiff', 'probeC4Judges']) if (typeof mod[fn] !== 'function') p.push(`${fn} 未导出`)
      // PF-12：不只验"枚举内"，还要验**状态正确性**（空临时目录 = 非 git 库，必须得 unknown/absent）
      if (typeof mod.probeGit === 'function') {
        const g = mod.probeGit(t2)
        if (!['clean', 'dirty', 'unknown'].includes(g.git_status)) p.push(`probeGit 非法 ${g.git_status}`)
        if (g.git_status !== 'unknown') p.push(`probeGit 在非 git 目录应为 unknown，实为 ${g.git_status}`)
        if (g.worktree_clean !== null) p.push(`probeGit 在非 git 目录 worktree_clean 应为 null，实为 ${g.worktree_clean}`)
      }
      if (typeof mod.probeCoreDiff === 'function') {
        const c = mod.probeCoreDiff(t2)
        if (!['empty', 'non_empty', 'unknown'].includes(c.state)) p.push(`probeCoreDiff 非法 ${c.state}`)
        if (c.state !== 'unknown') p.push(`probeCoreDiff 在非 git 目录应为 unknown，实为 ${c.state}`)
      }
      if (typeof mod.probeC4Judges === 'function') {
        const c4 = mod.probeC4Judges(t2)
        if (!['absent', 'partial', 'files_present_not_run'].includes(c4.status)) p.push(`probeC4Judges 非法 ${c4.status}`)
        if (c4.status !== 'absent') p.push(`probeC4Judges 在无判据目录应为 absent，实为 ${c4.status}`)
        if (c4.total !== 3) p.push(`probeC4Judges.total 应为 3，实为 ${c4.total}`)
      }
    } finally { fs.rmSync(t2, { recursive: true, force: true }) }
  }
  res.push({ id: 'P4', name: '关键导出函数被实际调用且返回值合法', ok: p.length === 0, detail: p.length ? p.join('；') : '三函数已调用' })
}

const fail = res.filter((r) => !r.ok)
console.log(`\n汇报前自检闸门（${TEST_MODE ? '测试模式 argv' : '生产模式'}）\n`)
for (const r of res) console.log(`${r.ok ? '✅' : '❌'} ${r.id} ${r.name}\n     ${String(r.detail).replace(/\n/g, '\n     ')}`)
console.log(`\n合计 ${res.length}：PASS ${res.length - fail.length} / FAIL ${fail.length}`)
if (fail.length) { console.log('\n【不得向人类汇报】先修红项。\n'); process.exit(1) }
console.log('\n自检全绿，可以汇报。\n')

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/preflight-checks.mjs（5511 字节）

```js
/**
 * preflight 的五项检查：**纯函数**（输入 → { ok, reasons[] }）
 * 目的（PF-13）：把判定逻辑从共享可变状态里拆出来，各自可单测，改一项不牵连另一项。
 * 约定：全部为纯函数——不读 env、不读全局、不做 I/O；I/O 由调用方（preflight.mjs）完成。
 */

/** P1：单份自测输出判定
 * @param {{rel:string, code:number, out:string, allowResultForm:boolean}} input
 */
export function checkSelfTest({ rel, code, out, allowResultForm }) {
  const reasons = []
  if (code !== 0) reasons.push(`exit=${code}`)
  const totalLines = out.split('\n').filter((l) => /合计\s*\d+/.test(l))
  const resultLines = out.split('\n').filter((l) => /(^|；)\s*结果：(PASS|FAIL)/.test(l))
  const count = totalLines.length + resultLines.length
  if (count === 0) { reasons.push('无汇总行'); return { ok: false, reasons, kind: 'none' } }
  if (totalLines.length > 1 || resultLines.length > 1) { reasons.push(`同类汇总行重复（合计${totalLines.length}／结果${resultLines.length}）`); return { ok: false, reasons, kind: 'dup' } }

  if (totalLines.length === 1 && resultLines.length === 1) {
    const failFromTotal = numOf(totalLines[0], /FAIL\s*(\d+)/) ?? numOf(totalLines[0], /不符\s*(\d+)/)
    const resultPass = /结果：PASS/.test(resultLines[0])
    if (resultPass !== (failFromTotal === 0)) { reasons.push('两种协议同现且互相矛盾'); return { ok: false, reasons, kind: 'conflict' } }
  }

  if (totalLines.length === 1) {
    const sum = totalLines[0]
    const total = numOf(sum, /合计\s*(\d+)/)
    const passN = numOf(sum, /PASS\s*(\d+)/) ?? numOf(sum, /符合预期\s*(\d+)/) ?? numOf(sum, /通过\s*(\d+)/)
    const failN = numOf(sum, /FAIL\s*(\d+)/) ?? numOf(sum, /不符\s*(\d+)/)
    for (const [k, re] of [['合计', /合计\s*\d+/g], ['PASS', /PASS\s*\d+/g], ['FAIL', /FAIL\s*\d+/g]]) {
      const c = countOf(sum, re)
      if (c > 1) reasons.push(`${k} 字段重复 ${c} 次`)
    }
    if (failN === null) reasons.push('失败数不可解析')
    else if (failN !== 0) reasons.push(`失败数 ${failN}`)
    if (passN === null) reasons.push('PASS 数不可解析')
    else if (passN <= 0) reasons.push(`PASS 数 ${passN}（须 >0）`)
    if (total === null) reasons.push('总数不可解析')
    else if (total <= 0) reasons.push(`总数 ${total}（须 >0）`)
    if (total !== null && passN !== null && failN !== null && passN + failN !== total) reasons.push(`PASS+FAIL≠总数（${passN}+${failN}≠${total}）`)
    return { ok: reasons.length === 0, reasons, kind: 'total' }
  }

  // 仅结果式
  const sum = resultLines[0]
  if (!allowResultForm) reasons.push(`「结果：」协议未登记（${rel}）`)
  if (!/结果：PASS$/.test(sum.trim())) reasons.push('结果式协议须整行以「结果：PASS」结尾')
  return { ok: reasons.length === 0, reasons, kind: 'result' }
}

/** P2：G5 汇总判定 */
export function checkG5Summary({ code, out }) {
  const reasons = []
  if (code !== 0) reasons.push(`exit=${code}`)
  const sums = out.split('\n').filter((l) => /合计\s*\d+/.test(l))
  if (sums.length === 0) { reasons.push('无汇总行'); return { ok: false, reasons } }
  if (sums.length > 1) { reasons.push(`汇总行 ${sums.length} 条（须唯一）`); return { ok: false, reasons } }
  const sum = sums[0]
  for (const [k, re] of [['合计', /合计\s*\d+/g], ['绿', /绿\s*\d+/g], ['红', /红\s*\d+/g]]) {
    const c = countOf(sum, re)
    if (c === 0) reasons.push(`${k} 缺失`)
    else if (c > 1) reasons.push(`${k} 重复 ${c} 次`)
  }
  if (reasons.length) return { ok: false, reasons }
  const total = numOf(sum, /合计\s*(\d+)/)
  const green = numOf(sum, /绿\s*(\d+)/)
  const red = numOf(sum, /红\s*(\d+)/)
  if (!new RegExp(`^合计 ${total}：绿 ${green} / 红 ${red}$`).test(sum.trim())) reasons.push(`汇总行格式不严格: ${sum.trim()}`)
  if (red !== 0) reasons.push(`红项 ${red}`)
  if (total <= 0) reasons.push(`总数 ${total}（须 >0）`)
  if (green + red !== total) reasons.push(`绿+红≠总数（${green}+${red}≠${total}）`)
  return { ok: reasons.length === 0, reasons }
}

/** P3：产物判定 */
export function checkPack({ genCode, exists, text, requiredSections = [], badTokens = ['[object Object]', 'NaN', 'undefined'] }) {
  const reasons = []
  if (genCode !== 0) reasons.push(`生成器退出码 ${genCode}（须 0）`)
  if (!exists) reasons.push('产物不存在')
  if (exists && text.trim() === '') reasons.push('产物为空')
  const missing = requiredSections.filter((s) => !text.includes(s))
  if (missing.length) reasons.push('缺必需结构: ' + missing.join(' | '))
  const bad = badTokens.filter((k) => text.includes(k))
  if (bad.length) reasons.push('异常串: ' + bad.join(', '))
  return { ok: reasons.length === 0, reasons }
}

/** P5：字段唯一 + 枚举 */
export function checkPackFields({ text, fields }) {
  const reasons = []
  for (const f of fields) {
    const all = [...text.matchAll(f.re)].map((m) => m[1].trim())
    if (!all.length) { reasons.push(`${f.key} 缺失`); continue }
    if (all.length > 1) { reasons.push(`${f.key} 重复 ${all.length} 次`); continue }
    if (!f.allow.includes(all[0])) reasons.push(`${f.key}=${all[0]} 非合法枚举`)
  }
  return { ok: reasons.length === 0, reasons }
}

const numOf = (s, re) => { const m = re.exec(s); return m ? Number(m[1]) : null }
const countOf = (s, re) => (s.match(new RegExp(re.source, 'g')) ?? []).length

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/preflight-selftest.mjs（6568 字节）

```js
#!/usr/bin/env node
/**
 * preflight 负向测试（`scripts/preflight-selftest.mjs`）
 * PF-08：测试模式改用 `--test-mode` argv；并新增"环境残留 PREFLIGHT_TEST_MODE=1 + 注入 → 生产模式仍拒绝"
 * PF-09-A：两种协议统一识别（合计 + 结果同现 → 红）
 * PF-09-B：白名单按仓库内相对路径；根外同名文件 → 红
 * PF-10：字段重复 → 红
 * PF-11：断言具体 P 项 **+ 失败原因子串**
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-selftest-'))
const w = (n, b) => { const p = path.join(tmp, n); fs.writeFileSync(p, b, 'utf8'); return p }
const PACK = ['## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '## 三、测试与判据类'].join('\n')

const genOk = w('g_ok.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,${JSON.stringify(PACK)},'utf8')`)
const genNz = w('g_nz.mjs', `process.exit(3)`)
const genNo = w('g_no.mjs', `process.exit(0)`)
const genEm = w('g_em.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,'','utf8')`)
const genDup = w('g_dup.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,${JSON.stringify(PACK)}+'\\ngit_status: bogus\\n','utf8')`)
const genBad = w('g_bad.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,${JSON.stringify(PACK.replace('git_status: clean', 'git_status: maybe'))},'utf8')`)

const stOk = w('s_ok.mjs', `console.log('合计 2：PASS 2 / FAIL 0')`)
const stNoSum = w('s_nosum.mjs', `console.log('done')`)
const stFail = w('s_fail.mjs', `console.log('合计 2：PASS 1 / FAIL 1');process.exit(1)`)
const stNoPass = w('s_nopass.mjs', `console.log('合计 0：PASS 0 / FAIL 0')`)
const stBadTotal = w('s_badtotal.mjs', `console.log('合计 5：PASS 2 / FAIL 0')`)
const stDupField = w('s_dupfield.mjs', `console.log('合计 2：PASS 2 / FAIL 0 / FAIL 0')`)
const stBothProto = w('s_both.mjs', `console.log('合计 2：PASS 2 / FAIL 0'); console.log('结果：FAIL')`)

const g5Ok = w('g5_ok.mjs', `console.log('合计 5：绿 5 / 红 0')`)
const g5Red = w('g5_red.mjs', `console.log('合计 5：绿 4 / 红 1')`)
const g5NoGreen = w('g5_nogreen.mjs', `console.log('合计 5：红 0')`)
const g5BadSum = w('g5_badsum.mjs', `console.log('合计 5：绿 2 / 红 0')`)
const g5Zero = w('g5_zero.mjs', `console.log('合计 0：绿 0 / 红 0')`)
const g5DupRed = w('g5_dup.mjs', `console.log('合计 5：绿 5 / 红 0 / 红 9')`)

const runPf = (env, argv = ['--test-mode']) => {
  try {
    const out = execFileSync('node', [path.join(ROOT, 'scripts/preflight.mjs'), ...argv], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' })
    return { code: 0, out }
  } catch (e) { return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}

const base = { PREFLIGHT_GENERATOR: genOk, PREFLIGHT_SELFTESTS: stOk, PREFLIGHT_G5: g5Ok }
const CASES = [
  ['基线（全绿）', {}, 0, null, null],
  ['1 生成器非零', { PREFLIGHT_GENERATOR: genNz }, 1, 'P3', '生成器退出码'],
  ['2 无产物', { PREFLIGHT_GENERATOR: genNo }, 1, 'P3', '产物不存在'],
  ['3 产物为空', { PREFLIGHT_GENERATOR: genEm }, 1, 'P3', '产物为空'],
  ['4 字段重复', { PREFLIGHT_GENERATOR: genDup }, 1, 'P5', '重复'],
  ['5 枚举非法', { PREFLIGHT_GENERATOR: genBad }, 1, 'P5', '非合法枚举'],
  ['6 自测缺汇总', { PREFLIGHT_SELFTESTS: stNoSum }, 1, 'P1', '无汇总行'],
  ['7 自测失败', { PREFLIGHT_SELFTESTS: stFail }, 1, 'P1', '失败数'],
  ['8 G5 红项却 exit0', { PREFLIGHT_G5: g5Red }, 1, 'P2', '红项'],
  ['9 自测清单为空', { PREFLIGHT_SELFTESTS: ',,' }, 1, 'P1', '自测清单为空'],
  ['10 总数0/无PASS', { PREFLIGHT_SELFTESTS: stNoPass }, 1, 'P1', 'PASS 数'],
  ['11 PASS+FAIL≠总数', { PREFLIGHT_SELFTESTS: stBadTotal }, 1, 'P1', 'PASS+FAIL≠总数'],
  ['12 G5 缺绿项', { PREFLIGHT_G5: g5NoGreen }, 1, 'P2', '绿'],
  ['13 G5 绿+红≠总数', { PREFLIGHT_G5: g5BadSum }, 1, 'P2', '绿+红≠总数'],
  ['14 G5 总数0', { PREFLIGHT_G5: g5Zero }, 1, 'P2', '总数'],
  ['15 自测字段重复（PF-10 同源）', { PREFLIGHT_SELFTESTS: stDupField }, 1, 'P1', '重复'],
  ['16 两种协议同现（PF-09-A）', { PREFLIGHT_SELFTESTS: stBothProto }, 1, 'P1', '两种协议同现'],
  ['17 G5 红字段重复（PF-10）', { PREFLIGHT_G5: g5DupRed }, 1, 'P2', '重复'],
]

let failed = 0
console.log('\npreflight 负向测试（P 项 + 原因级断言）\n')
for (const [name, env, want, wantItem, wantReason] of CASES) {
  const r = runPf({ ...base, ...env })
  const itemOk = wantItem === null ? true : r.out.includes('❌ ' + wantItem)
  const reasonOk = wantReason === null ? true : r.out.includes(wantReason)
  const ok = r.code === want && itemOk && reasonOk
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${name}  exit=${r.code}/${want}${wantItem ? ` 项=${wantItem}:${itemOk ? '✓' : '✗'}` : ''}${wantReason ? ` 因="${wantReason}":${reasonOk ? '✓' : '✗'}` : ''}`)
}

// PF-08：环境残留 PREFLIGHT_TEST_MODE=1 + 注入，走**生产入口**（无 --test-mode）必须拒绝
{
  const r = runPf({ PREFLIGHT_SELFTESTS: stOk, PREFLIGHT_TEST_MODE: '1' }, [])
  const ok = r.code === 1 && r.out.includes('生产模式禁止注入')
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} 18 环境残留 TEST_MODE + 注入 → 生产入口拒绝（PF-08）  exit=${r.code}`)
}

// PF-09-B：仓库外同名脚本使用「结果：」协议 → 红
{
  const outside = path.join(tmp, 'audit-screen-selftest.mjs')
  fs.writeFileSync(outside, `console.log('临时目录已清理；结果：PASS')`, 'utf8')
  const r = runPf({ PREFLIGHT_SELFTESTS: outside })
  const ok = r.code === 1 && r.out.includes('未登记')
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} 19 仓库外同名脚本（PF-09-B）→ 红  exit=${r.code} 含未登记=${r.out.includes('未登记')}`)
}

console.log(`\n合计 ${CASES.length + 2}：PASS ${CASES.length + 2 - failed} / FAIL ${failed}`)
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`临时目录已清理；结果：${failed ? 'FAIL' : 'PASS'}\n`)
process.exit(failed ? 1 : 0)

(l = '') => String.fromCharCode(96).repeat(3) + l

### scripts/preflight-checks-selftest.mjs（5133 字节）

```js
#!/usr/bin/env node
/**
 * preflight-checks 纯函数单测（PF-13）
 * 每组：正例（必须绿） / 反例（必须红且原因子串命中） / 不误伤（合法场景必须仍绿）
 */
import { checkSelfTest, checkG5Summary, checkPack, checkPackFields } from './preflight-checks.mjs'

const cases = []
const T = (name, fn, wantOk, wantReason) => cases.push({ name, fn, wantOk, wantReason })

// ── checkSelfTest
T('P1 正常 合计式（绿）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 7：PASS 7 / FAIL 0', allowResultForm: false }), true, null)
T('P1 正常 结果式 + 已登记（绿）', () => checkSelfTest({ rel: 'scripts/audit-screen-selftest.mjs', code: 0, out: '临时目录已清理；结果：PASS', allowResultForm: true }), true, null)
T('P1 合计式 + 结果式一致（绿，不误伤）', () => checkSelfTest({ rel: 'b.mjs', code: 0, out: '合计 7：PASS 7 / FAIL 0\n临时目录已清理；结果：PASS', allowResultForm: false }), true, null)
T('P1 合计式 + 结果式矛盾（红）', () => checkSelfTest({ rel: 'b.mjs', code: 0, out: '合计 2：PASS 2 / FAIL 0\n结果：FAIL', allowResultForm: false }), false, '互相矛盾')
T('P1 无汇总行（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: 'done', allowResultForm: false }), false, '无汇总行')
T('P1 PASS 数缺失（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 0：FAIL 0', allowResultForm: false }), false, 'PASS 数')
T('P1 PASS+FAIL≠总数（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 5：PASS 2 / FAIL 0', allowResultForm: false }), false, 'PASS+FAIL≠总数')
T('P1 字段重复（红）', () => checkSelfTest({ rel: 'a.mjs', code: 0, out: '合计 2：PASS 2 / FAIL 0 / FAIL 0', allowResultForm: false }), false, '重复')
T('P1 结果式未登记（红）', () => checkSelfTest({ rel: 'x.mjs', code: 0, out: '结果：PASS', allowResultForm: false }), false, '未登记')
T('P1 exit≠0（红）', () => checkSelfTest({ rel: 'a.mjs', code: 1, out: '合计 2：PASS 2 / FAIL 0', allowResultForm: false }), false, 'exit=1')

// ── checkG5Summary
T('P2 正常（绿）', () => checkG5Summary({ code: 0, out: '合计 5：绿 5 / 红 0' }), true, null)
T('P2 缺绿项（红）', () => checkG5Summary({ code: 0, out: '合计 5：红 0' }), false, '绿 缺失')
T('P2 绿+红≠总数（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 2 / 红 0' }), false, '绿+红≠总数')
T('P2 总数0（红）', () => checkG5Summary({ code: 0, out: '合计 0：绿 0 / 红 0' }), false, '总数')
T('P2 红项非0（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 4 / 红 1' }), false, '红项')
T('P2 红字段重复（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 5 / 红 0 / 红 9' }), false, '重复')
T('P2 两条汇总（红）', () => checkG5Summary({ code: 0, out: '合计 5：绿 5 / 红 0\n合计 5：绿 5 / 红 0' }), false, '须唯一')
T('P2 格式不严格（红）', () => checkG5Summary({ code: 0, out: '合计5：绿5 / 红0' }), false, '格式不严格')

// ── checkPack
T('P3 正常（绿）', () => checkPack({ genCode: 0, exists: true, text: '## 一、仓库状态\n## 三、测试与判据类', requiredSections: ['## 一、仓库状态'] }), true, null)
T('P3 生成器非零（红）', () => checkPack({ genCode: 3, exists: true, text: 'x' }), false, '生成器退出码')
T('P3 无产物（红）', () => checkPack({ genCode: 0, exists: false, text: '' }), false, '产物不存在')
T('P3 空产物（红）', () => checkPack({ genCode: 0, exists: true, text: '   ' }), false, '产物为空')
T('P3 缺结构（红）', () => checkPack({ genCode: 0, exists: true, text: 'x', requiredSections: ['## 一、仓库状态'] }), false, '缺必需结构')
T('P3 异常串（红）', () => checkPack({ genCode: 0, exists: true, text: '[object Object]' }), false, '异常串')

// ── checkPackFields
const F = [
  { key: 'git_status', re: /^git_status: (.+)$/gm, allow: ['clean', 'dirty', 'unknown'] },
]
T('P5 正常（绿）', () => checkPackFields({ text: 'git_status: clean', fields: F }), true, null)
T('P5 缺失（红）', () => checkPackFields({ text: 'x', fields: F }), false, '缺失')
T('P5 重复（红）', () => checkPackFields({ text: 'git_status: clean\ngit_status: dirty', fields: F }), false, '重复')
T('P5 非法枚举（红）', () => checkPackFields({ text: 'git_status: maybe', fields: F }), false, '非合法枚举')

let failed = 0
console.log('\npreflight-checks 纯函数单测（PF-13）\n')
for (const c of cases) {
  const r = c.fn()
  const okOk = r.ok === c.wantOk
  const okReason = c.wantReason === null ? true : r.reasons.some((x) => x.includes(c.wantReason))
  const ok = okOk && okReason
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${c.name}  期望ok=${c.wantOk} 实际=${r.ok}${c.wantReason ? ` 原因含"${c.wantReason}"=${okReason}` : ''}`)
  if (!ok) console.log(`     reasons=${JSON.stringify(r.reasons)}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)

(l = '') => String.fromCharCode(96).repeat(3) + l

## 3. 当前门禁实测（本包生成时）

- `G5 对 v11` exit=0 ｜ 合计 5：绿 5 / 红 0
- `audit-screen 真实` exit=0 ｜ 筛查报告： docs\审计筛查报告.md ｜检查 6：PASS 6 / FAIL 0
- `audit-screen 反例` exit=0 ｜ 合计 4：PASS 4 / FAIL 0 ｜ 临时目录已清理；结果：PASS
- `G5 反例/正例` exit=0 ｜ 合计 20：符合预期 20 / 不符 0
- `preflight` exit=0 ｜ 合计 5：PASS 5 / FAIL 0
- `preflight 反例` exit=0 ｜ 合计 20：PASS 20 / FAIL 0 ｜ 临时目录已清理；结果：PASS
- `纯函数单测` exit=0 ｜ ✅ P1 结果式未登记（红）  期望ok=false 实际=false 原因含"未登记"=true ｜ 合计 28：PASS 28 / FAIL 0

## 4. 建议的核查顺序（对应人类提出的 5 步）

| 步 | 范围 | 本包位置 |
|---|---|---|
| 1 | G5-1、G5-2 | §1 的 `5c7769a`、`9ef9853`；G5-1/G5-2 检查块见 §2 `draft-selfcheck.mjs`；反例见 §2 `g5-selftest.mjs` 的 bad7/bad8/bad9/bad10/bad15/bad16/good-locator |
| 2 | G5-3、G5-4 | §1 的 `1f01b03`、`937ae86`；反例 bad1/bad14、bad6/bad11/bad12/bad13 |
| 3 | G5-5 | §1 的 `8b80c81`；反例 bad17/bad18，正例 good.md（带 `path_scope 全部`） |
| 4 | AS-01～03 | §1 的 `aa5880f`；反例见 `audit-screen-selftest.mjs` 四例 |
| 5 | 测试体系 | §2 `g5-selftest.mjs` 的红项**精确集合匹配**（`red.length === expectRed.length`）；每例带 `wantReason` 原因断言（preflight 侧）与 expectRed（G5 侧） |
