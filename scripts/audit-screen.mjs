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
// AS-01：说明性引用只在**行首结构位置**排除（避免"真实声明里顺带写了'更正：'"被整行误排）
const QUOTE_MARKERS = ['原文写', '误写成', '冲突根源', '历史残留', '已删除', '旧行', '更正：']
const isQuote = (l) => {
  const s = String(l).trim()
  // 仅当标记出现在行首（可带列表/引用/表格前缀或加粗）时视为说明性引用
  return QUOTE_MARKERS.some((m) => new RegExp('^(?:[-*>|]\\s*)?(?:\\*\\*)?' + m).test(s))
}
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
    // AS-01：以"是否存在唯一更正章节"判断截断，而非行号 > 0（首行即更正章节也必须截断）
    if (!correctionProblem && i >= correctionStart) return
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
    const fullRel = p.f.split(/[\\/]/).join('/')
    const base = fullRel.split('/').pop()
    // AS-02：必须按**完整相对路径**定位，basename 只用于诊断提示（避免同名文件串哈希）
    const norm = (l) => l.split(/[\\/]/).join('/')
    const lines = pack.split('\n').filter((l) => norm(l).includes(fullRel))
    if (!lines.length) {
      const byBase = pack.split('\n').filter((l) => l.includes(base)).length
      issues.push(`${p.l}：包内无以完整路径 ${fullRel} 记录的来源行${byBase ? `（仅 ${byBase} 行提到文件名 ${base}，定位不确定）` : ''}`)
      continue
    }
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
    const allLines = t.split('\n')
    // AS-03：先把表头解析成列数组，再逐列校验语义名（不再只做关键词包含）
    const EXPECT_COLS = ['表现', '机制', '检出', '预防']
    const headerLine = allLines.find((l) => /^\|\s*#?\s*\|\s*表现/.test(l) || (l.startsWith('|') && l.includes('表现') && l.includes('机制')))
    if (!headerLine) issues.push('主表表头缺失（找不到含"表现/机制"的表头行）')
    else {
      const hcells = headerLine.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())
      for (const col of EXPECT_COLS) {
        if (!hcells.some((h) => h.includes(col))) issues.push(`表头缺语义列"${col}"`)
      }
      if (hcells.length !== 5) issues.push(`表头列数 ${hcells.length}（应 5：#+4 栏）`)
    }
    // 每个 ID 必须恰好出现一次；列数须等于 5（多列少列都算错）
    for (let i = 1; i <= 23; i += 1) {
      const id = 'E-' + String(i).padStart(2, '0')
      const rows = allLines.filter((l) => l.startsWith('| **' + id + '**'))
      if (rows.length === 0) { issues.push(`${id} 不在主表`); continue }
      if (rows.length > 1) { issues.push(`${id} 重复出现 ${rows.length} 行`); continue }
      const cells = rows[0].split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())
      if (cells.length !== 5) { issues.push(`${id} 列数 ${cells.length}（应 5：编号+4 栏）`); continue }
      if (cells.some((c) => c === '' || c === '—')) issues.push(`${id} 存在空列`)
      if (!cells[0].startsWith('**' + id + '**')) issues.push(`${id} 首列不是编号`)
    }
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
