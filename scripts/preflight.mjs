#!/usr/bin/env node
/**
 * 汇报前自检闸门（`scripts/preflight.mjs`）
 *
 * PF-08：测试模式改由 **argv** 开启（`--test-mode`），不再依赖可被继承的环境变量。
 *        生产调用（无该参数）**无条件拒绝**任何注入变量，即使环境里残留 PREFLIGHT_TEST_MODE=1 也无效。
 * PF-09-A：所有符合汇总协议的行**统一识别**，数量必须恰好 1；不再"有合计行就忽略结果行"。
 * PF-09-B：协议白名单用**仓库内规范化相对路径**，并校验位于仓库根内。
 * PF-10：每个计数项在汇总行内**必须恰好出现 1 次**，且整行须匹配严格格式。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ROOT = process.cwd()
const ENV = process.env

// PF-08：测试模式只能由 argv 开启（argv 无法被环境继承）
const TEST_MODE = process.argv.includes('--test-mode')

const INJECTABLE = ['PREFLIGHT_GENERATOR', 'PREFLIGHT_SELFTESTS', 'PREFLIGHT_G5', 'PREFLIGHT_G5_ARG', 'PREFLIGHT_REQUIRED_SECTIONS']

// PF-08：生产模式一律拒绝注入（无论环境里有什么 PREFLIGHT_TEST_MODE）
if (!TEST_MODE) {
  const injected = INJECTABLE.filter((k) => ENV[k] !== undefined)
  if (injected.length) {
    console.error('【生产模式禁止注入】检测到: ' + injected.join(', ') + '；注入只能通过 --test-mode 启动的测试进程')
    process.exit(1)
  }
  if (ENV.PREFLIGHT_TEST_MODE !== undefined) {
    console.error('【生产模式禁止注入】检测到 PREFLIGHT_TEST_MODE（环境变量不得启用测试模式）')
    process.exit(1)
  }
}

const relOf = (abs) => path.relative(ROOT, abs).split(path.sep).join('/')
const inRoot = (abs) => { const r = path.resolve(abs); return r === ROOT || r.startsWith(ROOT + path.sep) }

const GEN = ENV.PREFLIGHT_GENERATOR ? path.resolve(ENV.PREFLIGHT_GENERATOR) : path.join(ROOT, 'scripts/freeze-evidence.mjs')
const G5 = ENV.PREFLIGHT_G5 ? path.resolve(ENV.PREFLIGHT_G5) : path.join(ROOT, 'scripts/draft-selfcheck.mjs')
const G5_ARG = ENV.PREFLIGHT_G5_ARG ? path.resolve(ENV.PREFLIGHT_G5_ARG) : path.join(ROOT, 'docs/H-8-7-I-cal-2-规则修订草案-v11.md')
const DEFAULT_TESTS = [
  'scripts/audit-screen-selftest.mjs',
  'scripts/freeze-evidence-selftest.mjs',
  'scripts/freeze-evidence-selftest-c4.mjs',
  'scripts/g5-selftest.mjs',
].map((p) => path.join(ROOT, p))
const SELFTESTS = (ENV.PREFLIGHT_SELFTESTS !== undefined
  ? ENV.PREFLIGHT_SELFTESTS.split(',').map((s) => s.trim()).filter(Boolean).map((p) => path.resolve(p))
  : DEFAULT_TESTS)
const REQUIRED_SECTIONS = (ENV.PREFLIGHT_REQUIRED_SECTIONS || '## 一、仓库状态,## 三、测试与判据类').split(',')

// PF-09-B：白名单用仓库内规范化相对路径
const RESULT_FORM_ALLOWLIST = ['scripts/audit-screen-selftest.mjs']

const res = []
const run = (argv) => {
  try { return { code: 0, out: execFileSync('node', argv, { cwd: ROOT, encoding: 'utf8' }) } }
  catch (e) { return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}
const num = (s, re) => { const m = re.exec(s); return m ? Number(m[1]) : null }
const countOf = (s, re) => (s.match(new RegExp(re.source, 'g')) ?? []).length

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
  res.push({ id: 'P3', name: '生成器成功且产物完整、无异常串', ok: p.length === 0, detail: p.length ? p.join('；') : `exit=0，${packText.length} 字节` })
}

// ── P5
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
  res.push({ id: 'P5', name: 'P3 同产物字段唯一且枚举合法', ok: p.length === 0, detail: p.length ? p.join('；') : '3 字段各 1 次' })
}
fs.rmSync(tmp, { recursive: true, force: true })

// ── P1
{
  const lines = []
  let ok = true
  if (SELFTESTS.length === 0) { ok = false; lines.push('❌ 自测清单为空') }
  for (const abs of SELFTESTS) {
    const p = []
    const r = run([abs])
    if (r.code !== 0) p.push(`exit=${r.code}`)
    // PF-09-A：**两种协议统一识别**，不再"有合计就丢结果"
    const totalLines = r.out.split('\n').filter((l) => /合计\s*\d+/.test(l))
    const resultLines = r.out.split('\n').filter((l) => /(^|；)\s*结果：(PASS|FAIL)/.test(l))
    const protocolCount = totalLines.length + resultLines.length
    // PF-09-A：两种协议同现时**不得忽略任何一种**；若同现，要求二者一致（否则红），一致则视为同一条汇总
    let bothConsistent = true
    if (totalLines.length && resultLines.length) {
      const failFromTotal = num(totalLines[0], /FAIL\s*(\d+)/) ?? num(totalLines[0], /不符\s*(\d+)/)
      const resultSaysPass = /结果：PASS/.test(resultLines[0])
      if (resultSaysPass !== (failFromTotal === 0)) bothConsistent = false
    }
    if (protocolCount === 0) p.push('无汇总行')
    else if ((totalLines.length > 1) || (resultLines.length > 1)) p.push(`同类汇总行重复（合计${totalLines.length}／结果${resultLines.length}）`)
    else if (protocolCount > 1 && !bothConsistent) p.push(`两种协议同现且互相矛盾（合计${totalLines.length}+结果${resultLines.length}）`)
    else {
      const isResultForm = totalLines.length === 0
      const sum = isResultForm ? resultLines[0] : totalLines[0]
      if (isResultForm) {
        // PF-09-B：白名单按仓库内相对路径 + 根内校验
        const rel = relOf(abs)
        if (!inRoot(abs) || !RESULT_FORM_ALLOWLIST.includes(rel)) p.push(`「结果：」协议未登记（${rel}）`)
        if (!/结果：PASS$/.test(sum.trim())) p.push('结果式协议须整行以「结果：PASS」结尾')
      } else {
        const total = num(sum, /合计\s*(\d+)/)
        const passN = num(sum, /PASS\s*(\d+)/) ?? num(sum, /符合预期\s*(\d+)/) ?? num(sum, /通过\s*(\d+)/)
        const failN = num(sum, /FAIL\s*(\d+)/) ?? num(sum, /不符\s*(\d+)/)
        // PF-10 同源规则：关键字段各恰好 1 次
        for (const [k, re] of [['合计', /合计\s*\d+/g], ['PASS', /PASS\s*\d+/g], ['FAIL', /FAIL\s*\d+/g]]) {
          if (countOf(sum, re) > 1) p.push(`${k} 字段重复 ${countOf(sum, re)} 次`)
        }
        if (failN === null) p.push('失败数不可解析')
        else if (failN !== 0) p.push(`失败数 ${failN}`)
        if (passN === null) p.push('PASS 数不可解析')
        else if (passN <= 0) p.push(`PASS 数 ${passN}（须 >0）`)
        if (total === null) p.push('总数不可解析')
        else if (total <= 0) p.push(`总数 ${total}（须 >0）`)
        if (total !== null && passN !== null && failN !== null && passN + failN !== total) p.push(`PASS+FAIL≠总数（${passN}+${failN}≠${total}）`)
      }
    }
    if (p.length) ok = false
    lines.push(`${p.length ? '❌' : '✅'} ${path.basename(abs)} ${p.length ? p.join('；') : 'ok'}`)
  }
  res.push({ id: 'P1', name: '各自测：唯一汇总 + 总数>0 + PASS>0 + FAIL=0', ok, detail: lines.join('\n') })
}

// ── P2（PF-10：字段唯一 + 严格格式）
{
  const r = run([G5, G5_ARG])
  const p = []
  if (r.code !== 0) p.push(`exit=${r.code}`)
  const sums = r.out.split('\n').filter((l) => /合计\s*\d+/.test(l))
  if (sums.length === 0) p.push('无汇总行')
  else if (sums.length > 1) p.push(`汇总行 ${sums.length} 条（须唯一）`)
  else {
    const sum = sums[0]
    for (const [k, re] of [['合计', /合计\s*\d+/g], ['绿', /绿\s*\d+/g], ['红', /红\s*\d+/g]]) {
      const c = countOf(sum, re)
      if (c === 0) p.push(`${k} 缺失`)
      else if (c > 1) p.push(`${k} 重复 ${c} 次`)
    }
    if (!p.length) {
      const total = num(sum, /合计\s*(\d+)/)
      const green = num(sum, /绿\s*(\d+)/)
      const red = num(sum, /红\s*(\d+)/)
      if (!new RegExp(`^合计\\s*${total}：绿\\s*${green} / 红\\s*${red}$`).test(sum.trim())) p.push(`汇总行格式不严格: ${sum.trim()}`)
      if (red !== 0) p.push(`红项 ${red}`)
      if (total <= 0) p.push(`总数 ${total}（须 >0）`)
      if (green + red !== total) p.push(`绿+红≠总数（${green}+${red}≠${total}）`)
    }
  }
  res.push({ id: 'P2', name: 'G5 全绿（字段唯一 + 严格格式 + 绿+红=总数 + 红=0）', ok: p.length === 0, detail: p.length ? p.join('；') : '合格' })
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
      if (typeof mod.probeGit === 'function') { const g = mod.probeGit(t2); if (!['clean', 'dirty', 'unknown'].includes(g.git_status)) p.push(`probeGit 非法 ${g.git_status}`) }
      if (typeof mod.probeCoreDiff === 'function') { const c = mod.probeCoreDiff(t2); if (!['empty', 'non_empty', 'unknown'].includes(c.state)) p.push(`probeCoreDiff 非法 ${c.state}`) }
      if (typeof mod.probeC4Judges === 'function') { const c4 = mod.probeC4Judges(t2); if (!['absent', 'partial', 'files_present_not_run'].includes(c4.status)) p.push(`probeC4Judges 非法 ${c4.status}`) }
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
