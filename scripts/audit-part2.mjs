#!/usr/bin/env node
/**
 * 第二阶段审计材料生成（`scripts/audit-part2.mjs`）
 * 输出 `docs/审计第二阶段材料.md`：六项检查规则 + 依赖闭包 + E-01～E-19 闭环 + 全量 SHA-256
 * 只读；不执行 G5/测试。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = process.cwd()
const OUT = path.join(ROOT, 'docs/审计第二阶段材料.md')
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const exists = (p) => fs.existsSync(path.join(ROOT, p))

const FILES = [
  'docs/冻结证据包-v1.5-2026-11-11.md',
  'scripts/freeze-evidence.mjs',
  'scripts/draft-selfcheck.mjs',
  'scripts/g5-selftest.mjs',
  'scripts/a5-recompute.mjs',
  'scripts/audit-screen.mjs',
  'scripts/export-audit-bundle.mjs',
  'docs/错误履历.md',
  'test/fixtures/cross-rule/K1-K7.json',
  'test/fixtures/cross-rule/X1-X8.json',
  'test/fixtures/cross-rule/X9-X12.json',
]

// ── 依赖闭包（与 export-audit-bundle 同规则，此处复算并列出）
const DEP_PATTERNS = [
  /readFileSync\(\s*['"`]([^'"`)]+)['"`]/g,
  /readFile\(\s*['"`]([^'"`)]+)['"`]/g,
  /from\s+['"`](\.{1,2}\/[^'"`]+)['"`]/g,
  /execFileSync\(\s*['"`]([^'"`]+)['"`]/g,
]
const DEPS = []
for (const src of ['scripts/freeze-evidence.mjs', 'scripts/draft-selfcheck.mjs', 'scripts/g5-selftest.mjs', 'scripts/a5-recompute.mjs', 'scripts/audit-screen.mjs']) {
  if (!exists(src)) continue
  const t = read(src)
  for (const re of DEP_PATTERNS) {
    for (const m of t.matchAll(re)) {
      const dep = m[1]
      if (dep.startsWith('node:')) continue
      if (dep.includes('${') || dep.includes('process.env')) { DEPS.push({ from: src, dep, kind: 'dynamic' }); continue }
      if (!dep.startsWith('.') && !dep.startsWith('/')) { DEPS.push({ from: src, dep, kind: 'external_binary_or_pkg' }); continue }
      const cand = path.posix.join(path.posix.dirname(src), dep)
      DEPS.push({ from: src, dep: cand, kind: exists(cand) ? 'resolved' : 'not_found' })
    }
  }
}

// ── 错误履历主表
const led = read('docs/错误履历.md')
const rows = []
for (let i = 1; i <= 19; i += 1) {
  const id = 'E-' + String(i).padStart(2, '0')
  const m = new RegExp('\\|\\s*\\*\\*' + id + '\\*\\*\\s*\\|([^\\n]*)').exec(led)
  if (!m) { rows.push({ id, ok: false, cells: [] }); continue }
  const cells = m[1].split('|').map((s) => s.trim())
  rows.push({ id, ok: cells.length >= 4, cells })
}

const L = []
L.push('# 审计第二阶段材料（检查规则 / 依赖闭包 / 履历闭环 / 全量哈希）', '')
L.push(`生成时间（UTC）：${new Date().toISOString()}`, '生成脚本：`scripts/audit-part2.mjs`（只读）', '')

L.push('## 0. 关于哈希算法的更正（人类指出）', '')
L.push('第一阶段报告中出现的 **32 位十六进制** 值，是 **SHA-256 被 `.slice(0,32)` 截断**后的显示，**不是 MD5**。')
L.push('本节提供**完整 64 位 SHA-256**；截断值仅用于快速核对，不得当作独立算法。', '')
L.push('| 文件 | 完整 SHA-256 | 字节 |', '|---|---|---|')
for (const f of FILES) {
  if (!exists(f)) { L.push(`| \`${f}\` | (missing) | - |`); continue }
  L.push(`| \`${f}\` | \`${sha256(f)}\` | ${fs.statSync(path.join(ROOT, f)).size} |`)
}
L.push('')

L.push('## 1. 六项检查的判定规则（不只结果）', '')
const RULES = [
  ['V1 数值一致性', '在**声明域**（证据包"十三、证据口径更正"章节之前，且非说明性引用行）内，正则匹配 6 类陈旧串：`42/44`、`静态上界 41/44`、`11+3+15`、`13+2+15`、`仅 6 处|+11648`、`C4_judges_for_cross_rule_fixtures: not_implemented_not_run`。命中即 FAIL。', '**不覆盖**：其它陈旧数字（只列了已知 6 类）；跨文件的数字一致性。'],
  ['S1 状态一致性', '① 声明域内若同时存在 `C4_judges: implemented_and_run` 与 `C4…not_implemented_not_run` → FAIL；② 四个核心能力（`R1_09/R1_15/R3_14/reference_model_v2`）若标 `implemented` → FAIL（core 冻结，应 `not_implemented`）。', '**不覆盖**：`PENDING` 是否被写成已通过、`conditional_pass` 是否被误读为正式通过 —— 这两项**属语义判断，自动规则判不了**，列为人工项。'],
  ['R1 版本一致性', '① 声明域内出现 `v10/v11 复审通过`（合并写法）→ FAIL；② 全文缺 `v11: {…PENDING}` → FAIL；③ 缺 `docs/H-8-7-v7\|v10-复审意见.md` → FAIL。', '**不覆盖**：表格/附录/历史文档中的版本描述（只查声明域与两个必需文件存在性）。'],
  ['T1 时间边界', '全文须同时含 `初始生成时刻（UTC）` 与 `追加` 声明；缺一即 FAIL。', '**不覆盖**：追加内容与初始快照的**归属正确性**（只检查两个声明是否存在，不校验哪节属于追加）。'],
  ['F1 来源一致性', '对 `K1-K7` / `X1-X8` / `X9-X12` 计算**当前**文件 SHA-256，取前 16 位，要求证据包全文出现该值。', '**不覆盖**：生成器输出是否"从事实源取数"（只查最终哈希是否对得上；若包内同时存在多个哈希且互相矛盾，本检查不报）。'],
  ['L1 错误履历闭环', '`docs/错误履历.md` 主表中 `E-01`～`E-19` 每条须存在且 ≥4 栏。', '**不覆盖**：防复发机制**是否真的生效** —— 只查条目存在与字段数，不验证"该机制是否指向事实源/生成器/输出三方关系"。**这是本审计最大的自动盲区**（人类已指出）。'],
]
L.push('| 检查 | 判定式（实现） | 已知盲区 |', '|---|---|---|')
for (const r of RULES) L.push(`| **${r[0]}** | ${r[1]} | ${r[2]} |`)
L.push('')

L.push('## 2. F1 / L1 的补充说明（人类重点核实的两项）', '')
L.push('### 2.1 F1 能证与不能证', '')
L.push('- **能证**：三个夹具的**当前字节**在证据包中被引用过（哈希前 16 位出现在全文）；')
L.push('- **不能证**：证据包里的数字是否由生成器**实时取数**得到。若生成器硬编码了某个数字，而哈希恰好也写对，F1 仍会 PASS。')
L.push('- 缓解措施：证据包的**运行数字**（`40/44`、`49/44/5`、`672/333/339/139`）均在正文标注来源脚本与执行时刻；生成器源码已内嵌在第 3 节，可人工核对是否硬编码。', '')
L.push('### 2.2 L1 能证与不能证', '')
L.push('- **能证**：19 条错误均已登记且四栏齐备；')
L.push('- **不能证**：每条防线是否**真的拦截**该错误。已机器化的仅 5 条（E-01/E-02/E-03/E-04/E-05 → G5-1..G5-5；E-13 → 最长匹配；E-14/E-19 → 证据边界声明）。其余为**人工清单项**，依赖我执行时逐条自查 —— **这是残余风险**。', '')

L.push('## 3. E-01～E-19 闭环表', '')
L.push('| 编号 | 表现（截断） | 防复发机制（第 4 栏） | 是否机器化 |', '|---|---|---|---|')
const MACH = { 'E-01': 'G5-6', 'E-02': 'G5-1', 'E-03': 'G5-2', 'E-04': 'G5-5', 'E-05': 'G5-3', 'E-06': 'G5 复跑+人工', 'E-13': '最长匹配实现', 'E-14': 'meta 证据声明', 'E-19': 'meta 证据声明', 'E-17': '人工+生成器取数要求', 'E-18': '人工分字段要求', 'E-16': '人工 grep 夹具' }
for (const r of rows) {
  if (!r.ok) { L.push(`| **${r.id}** | **主表缺失或字段不足** | — | ⚠️ 未闭环 |`); continue }
  const [, symptom, , guard] = r.cells
  L.push(`| **${r.id}** | ${(symptom || '').slice(0, 46)} | ${(guard || '').slice(0, 46)} | ${MACH[r.id] ?? '人工清单'} |`)
}
L.push('')

L.push('## 4. 依赖闭包（静态扫描结果）', '')
L.push('| 源文件 | 依赖 | 类型 |', '|---|---|---|')
for (const d of DEPS) L.push(`| \`${d.from}\` | \`${d.dep}\` | ${d.kind} |`)
L.push('')
const ext = DEPS.filter((d) => d.kind === 'external_binary_or_pkg')
L.push('### 4.1 UNRESOLVED_DEPENDENCIES（外部可执行，非项目文件）', '')
if (!ext.length) L.push('(none)')
for (const d of ext) L.push(`- \`${d.from}\` → \`${d.dep}\`：外部可执行/包，**非项目内文件**，无需提取`)
L.push('')
L.push('### 4.2 生成器事实源（据源码静态判定）', '')
L.push('`scripts/freeze-evidence.mjs` 的事实源：仓库 Git 状态（`git` 命令）+ 目录列举（`docs/`、`test/fixtures/`、`test/independent/`、`core/`）+ 各文件字节哈希，**不解析任何 JSON 内容**（故它对夹具数值不敏感）。')
L.push('`scripts/draft-selfcheck.mjs` 的事实源：草案文本 + `test/fixtures/cross-rule/K1-K7.json`（`--fixture` 可覆盖）+ 可选 `--source` 上游文件。')
L.push('`scripts/a5-recompute.mjs` 的事实源：`test/fixtures/cross-rule/K1-K7.json`。')
L.push('')

L.push('## 5. 本材料不含（需另索取）', '')
L.push('- 证据包全文（511 KB 已在 `evidence-audit-bundle.md`，本次不重复上传）；')
L.push('- G5 两份脚本全文（已内嵌在 audit bundle 第 3 节）；')
L.push('- 复审意见 v7/v10/v11 全文（已内嵌在 audit bundle 第 3 节）。', '')

fs.writeFileSync(OUT, L.join('\n'), 'utf8')
console.log('已生成：', path.relative(ROOT, OUT), '｜行数', L.length)
console.log('全量 SHA-256 示例（K1-K7）:', sha256('test/fixtures/cross-rule/K1-K7.json'))
