#!/usr/bin/env node
/**
 * 汇报前自检闸门（`scripts/preflight.mjs`）— PF-08/09/10 加固后
 *
 * 生产模式（默认）：**禁止**任何注入变量；检测到即 exit 1（PF-08）
 * 测试模式：必须显式 PREFLIGHT_TEST_MODE=1，才允许注入桩
 *
 * P1（PF-09）：每份自测 exit=0 + 汇总行唯一 + 总数>0 + PASS 可解析且>0 + FAIL=0
 * P2（PF-10）：G5 exit=0 + 解析 总数/绿/红 + 绿+红===总数 + 红===0
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ROOT = process.cwd()
const ENV = process.env
const TEST_MODE = ENV.PREFLIGHT_TEST_MODE === '1'

// ── PF-08：生产模式禁止注入
const INJECTABLE = ['PREFLIGHT_GENERATOR', 'PREFLIGHT_SELFTESTS', 'PREFLIGHT_G5', 'PREFLIGHT_G5_ARG', 'PREFLIGHT_REQUIRED_SECTIONS']
if (!TEST_MODE) {
  const injected = INJECTABLE.filter((k) => ENV[k] !== undefined)
  if (injected.length) {
    console.error('【生产模式禁止注入】检测到: ' + injected.join(', ') + '；如需测试请显式设置 PREFLIGHT_TEST_MODE=1')
    process.exit(1)
  }
}

const GEN = ENV.PREFLIGHT_GENERATOR || path.join(ROOT, 'scripts/freeze-evidence.mjs')
const G5 = ENV.PREFLIGHT_G5 || path.join(ROOT, 'scripts/draft-selfcheck.mjs')
const G5_ARG = ENV.PREFLIGHT_G5_ARG || path.join(ROOT, 'docs/H-8-7-I-cal-2-规则修订草案-v11.md')
const DEFAULT_TESTS = [
  'scripts/audit-screen-selftest.mjs',
  'scripts/freeze-evidence-selftest.mjs',
  'scripts/freeze-evidence-selftest-c4.mjs',
  'scripts/g5-selftest.mjs',
]
const SELFTESTS = (ENV.PREFLIGHT_SELFTESTS !== undefined ? ENV.PREFLIGHT_SELFTESTS.split(',') : DEFAULT_TESTS)
  .map((s) => s.trim()).filter(Boolean)
const REQUIRED_SECTIONS = (ENV.PREFLIGHT_REQUIRED_SECTIONS || '## 一、仓库状态,## 三、测试与判据类').split(',')

const res = []
const run = (argv) => {
  try { return { code: 0, out: execFileSync('node', argv, { cwd: ROOT, encoding: 'utf8' }) } }
  catch (e) { return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}
const num = (s, re) => { const m = re.exec(s); return m ? Number(m[1]) : null }

// ── P3
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'))
const packPath = path.join(tmp, 'pack.md')
const gen = run([GEN, '--out=' + packPath])
const packExists = fs.existsSync(packPath)
const packText = packExists ? fs.readFileSync(packPath, 'utf8') : ''
const missingSections = REQUIRED_SECTIONS.filter((s) => !packText.includes(s))
const badTokens = ['[object Object]', 'NaN', 'undefined'].filter((k) => packText.includes(k))
{
  const p = []
  if (gen.code !== 0) p.push(`生成器退出码 ${gen.code}（须 0）`)
  if (!packExists) p.push('产物不存在')
  if (packExists && packText.trim() === '') p.push('产物为空')
  if (missingSections.length) p.push('缺必需结构: ' + missingSections.join(' | '))
  if (badTokens.length) p.push('异常串: ' + badTokens.join(', '))
  res.push({ id: 'P3', name: '生成器成功且产物完整、无异常串', ok: p.length === 0, detail: p.length ? p.join('；') : `exit=0，产物 ${packText.length} 字节，结构齐备` })
}

// ── P5（同一产物）
{
  const fields = [
    { key: 'git_status', re: /^git_status: (.+)$/gm, allow: ['clean', 'dirty', 'unknown'] },
    { key: 'core_diff_vs_c661abe', re: /^core_diff_vs_c661abe: (\w+)/gm, allow: ['empty', 'non_empty', 'unknown'] },
    { key: 'C4_judges_status', re: /^C4_judges_status: (\w+)/gm, allow: ['absent', 'partial', 'files_present_not_run'] },
  ]
  const p = []
  for (const f of fields) {
    const all = [...packText.matchAll(f.re)].map((m) => m[1].trim())
    if (!all.length) { p.push(`${f.key} 缺失`); continue }
    if (all.length > 1) { p.push(`${f.key} 重复 ${all.length} 次`); continue }
    if (!f.allow.includes(all[0])) p.push(`${f.key}=${all[0]} 非合法枚举`)
  }
  res.push({ id: 'P5', name: 'P3 同产物字段唯一且枚举合法', ok: p.length === 0, detail: p.length ? p.join('；') : '3 字段各 1 次，枚举合法' })
}
fs.rmSync(tmp, { recursive: true, force: true })

// ── P1（PF-09：空清单即红；汇总唯一；总数>0；PASS>0；FAIL=0）
{
  const lines = []
  let ok = true
  if (SELFTESTS.length === 0) { ok = false; lines.push('❌ 自测清单为空（禁止空跑通过）') }
  for (const f of SELFTESTS) {
    const abs = path.isAbsolute(f) ? f : path.join(ROOT, f)
    const r = run([abs])
    const allSums = r.out.split('\n').filter((l) => /合计|结果/.test(l))
    const totals = allSums.filter((l) => /合计\s*\d+/.test(l))
    const sums = totals.length ? totals : allSums.filter((l) => /结果：/.test(l))
    const p = []
    if (r.code !== 0) p.push(`exit=${r.code}`)
    if (sums.length === 0) p.push('无汇总行')
    if (sums.length > 1) p.push(`汇总行 ${sums.length} 条（须唯一）`)
    const sum = sums[0] ?? ''
    // PF-09：仅对**已登记**采用「结果：PASS」协议的脚本启用归一化；其余脚本必须给真实数字
    const RESULT_FORM_ALLOWLIST = ['audit-screen-selftest.mjs']
    const isResultForm = /结果：/.test(sum) && !/合计/.test(sum)
    if (isResultForm && !RESULT_FORM_ALLOWLIST.includes(path.basename(abs))) p.push('使用「结果：PASS」但未登记该协议')
    const total = isResultForm ? 1 : num(sum, /合计\s*(\d+)/)
    const passN = isResultForm ? (/结果：PASS/.test(sum) ? 1 : 0) : (num(sum, /PASS\s*(\d+)/) ?? num(sum, /符合预期\s*(\d+)/) ?? num(sum, /通过\s*(\d+)/))
    const failN = num(sum, /FAIL\s*(\d+)/) ?? num(sum, /不符\s*(\d+)/) ?? (/结果：PASS/.test(sum) ? 0 : null)
    if (sums.length === 1) {
      if (failN === null) p.push('失败数不可解析')
      else if (failN !== 0) p.push(`失败数 ${failN}`)
      if (passN === null) p.push('PASS 数不可解析')
      else if (passN <= 0) p.push(`PASS 数 ${passN}（须 >0）`)
      if (total !== null && total <= 0) p.push(`总数 ${total}（须 >0）`)
      if (total !== null && passN !== null && failN !== null && passN + failN !== total) p.push(`PASS+FAIL≠总数（${passN}+${failN}≠${total}）`)
    }
    if (p.length) ok = false
    lines.push(`${p.length ? '❌' : '✅'} ${path.basename(f)} ${p.length ? p.join('；') : 'ok'}`)
  }
  res.push({ id: 'P1', name: '各自测：唯一汇总 + 总数>0 + PASS>0 + FAIL=0 + exit=0', ok, detail: lines.join('\n') })
}

// ── P2（PF-10：解析总数/绿/红，要求 绿+红===总数 且 红===0）
{
  const r = run([G5, G5_ARG])
  const sums = r.out.split('\n').filter((l) => l.includes('合计'))
  const p = []
  if (r.code !== 0) p.push(`exit=${r.code}`)
  if (sums.length === 0) p.push('无汇总行')
  if (sums.length > 1) p.push('汇总行多条')
  const sum = sums[0] ?? ''
  const total = num(sum, /合计\s*(\d+)/)
  const green = num(sum, /绿\s*(\d+)/)
  const red = num(sum, /红\s*(\d+)/)
  if (sums.length === 1) {
    if (red === null) p.push('红项不可解析')
    else if (red !== 0) p.push(`红项 ${red}`)
    if (green === null) p.push('绿项不可解析')
    if (total === null) p.push('总数不可解析')
    if (total !== null && green !== null && red !== null && green + red !== total) p.push(`绿+红≠总数（${green}+${red}≠${total}）`)
    if (total !== null && total <= 0) p.push(`总数 ${total}（须 >0）`)
  }
  res.push({ id: 'P2', name: 'G5 全绿（绿+红=总数 且 红=0）', ok: p.length === 0, detail: p.length ? p.join('；') : sum.trim() })
}

// ── P4
{
  const p = []
  let mod = null
  try { mod = await import(pathToFileURL(path.join(ROOT, 'scripts/freeze-evidence.mjs')).href) } catch (e) { p.push('import 失败: ' + e.message) }
  if (mod) {
    const tmpR = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-p4-'))
    try {
      for (const fn of ['probeGit', 'probeCoreDiff', 'probeC4Judges']) if (typeof mod[fn] !== 'function') p.push(`${fn} 未导出`)
      if (typeof mod.probeGit === 'function') { const g = mod.probeGit(tmpR); if (!['clean', 'dirty', 'unknown'].includes(g.git_status)) p.push(`probeGit 非法 ${g.git_status}`) }
      if (typeof mod.probeCoreDiff === 'function') { const c = mod.probeCoreDiff(tmpR); if (!['empty', 'non_empty', 'unknown'].includes(c.state)) p.push(`probeCoreDiff 非法 ${c.state}`) }
      if (typeof mod.probeC4Judges === 'function') { const c4 = mod.probeC4Judges(tmpR); if (!['absent', 'partial', 'files_present_not_run'].includes(c4.status)) p.push(`probeC4Judges 非法 ${c4.status}`) }
    } finally { fs.rmSync(tmpR, { recursive: true, force: true }) }
  }
  res.push({ id: 'P4', name: '关键导出函数被实际调用且返回值合法', ok: p.length === 0, detail: p.length ? p.join('；') : '三函数均已调用并校验返回值' })
}

const fail = res.filter((r) => !r.ok)
console.log(`\n汇报前自检闸门（${TEST_MODE ? '测试模式' : '生产模式'}）\n`)
for (const r of res) console.log(`${r.ok ? '✅' : '❌'} ${r.id} ${r.name}\n     ${String(r.detail).replace(/\n/g, '\n     ')}`)
console.log(`\n合计 ${res.length}：PASS ${res.length - fail.length} / FAIL ${fail.length}`)
if (fail.length) { console.log('\n【不得向人类汇报】先修红项。\n'); process.exit(1) }
console.log('\n自检全绿，可以汇报。\n')
