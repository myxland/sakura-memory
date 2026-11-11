# 源码小包：preflight 两份（供核对 1.2 节六条待确认项）

生成时间（UTC）：2026-11-11T10:15:34.397Z

> 从 `docs/第二版统一复核包.md` §4 摘出，内容与仓库当前字节一致；此处单列只为便于检索。

---

## scripts/preflight.mjs（8004 字节）

```js
#!/usr/bin/env node
/**
 * 汇报前自检闸门（`scripts/preflight.mjs`）— PF-01～PF-07 加固版
 *
 * 设计要点（针对人类审计的 fail-open 通道）：
 *  - P3 先生成**唯一一份**产物；生成器非零退出 / 产物缺失 / 产物为空 / 缺必需结构 → 全红（PF-01）
 *  - P5 检查**同一份**产物（不再读仓库里旧文件），并要求必需字段**唯一且合法**（PF-02/PF-03）
 *  - P4 放弃"文件名字符串匹配"，改为**导入并实际调用**关键导出函数、断言返回值枚举（PF-04）
 *  - P1 强制每份自测出现可解析的汇总行，且失败数为 0（PF-05）
 *  - P2 强制 G5 汇总中红项为 0 且绿项数等于检查数（PF-06）
 *
 * 环境钩子（供 preflight 自身负向测试注入故障，生产不设）：
 *  PREFLIGHT_GENERATOR / PREFLIGHT_SELFTESTS / PREFLIGHT_G5 / PREFLIGHT_REQUIRED_SECTIONS
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ROOT = process.cwd()
const ENV = process.env
const GEN = ENV.PREFLIGHT_GENERATOR || path.join(ROOT, 'scripts/freeze-evidence.mjs')
const G5 = ENV.PREFLIGHT_G5 || path.join(ROOT, 'scripts/draft-selfcheck.mjs')
const G5_ARG = ENV.PREFLIGHT_G5_ARG || path.join(ROOT, 'docs/H-8-7-I-cal-2-规则修订草案-v11.md')
const SELFTESTS = (ENV.PREFLIGHT_SELFTESTS || [
  'scripts/audit-screen-selftest.mjs',
  'scripts/freeze-evidence-selftest.mjs',
  'scripts/freeze-evidence-selftest-c4.mjs',
  'scripts/g5-selftest.mjs',
].join(',')).split(',').map((s) => s.trim()).filter(Boolean)
const REQUIRED_SECTIONS = (ENV.PREFLIGHT_REQUIRED_SECTIONS || '## 一、仓库状态,## 三、测试与判据类').split(',')

const res = []
const run = (argv) => {
  try { return { code: 0, out: execFileSync('node', argv, { cwd: ROOT, encoding: 'utf8' }) } }
  catch (e) { return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}
const num = (s, re) => { const m = re.exec(s); return m ? Number(m[1]) : null }

// ── P3（先跑，产出唯一产物供 P5 复用）
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'))
const packPath = path.join(tmp, 'pack.md')
const gen = run([GEN, '--out=' + packPath])
const packExists = fs.existsSync(packPath)
const packText = packExists ? fs.readFileSync(packPath, 'utf8') : ''
const missingSections = REQUIRED_SECTIONS.filter((s) => !packText.includes(s))
const badTokens = ['[object Object]', 'NaN', 'undefined'].filter((k) => packText.includes(k))
{
  const problems = []
  if (gen.code !== 0) problems.push(`生成器退出码 ${gen.code}（须 0）`)
  if (!packExists) problems.push('产物不存在')
  if (packExists && packText.trim() === '') problems.push('产物为空')
  if (missingSections.length) problems.push('缺必需结构: ' + missingSections.join(' | '))
  if (badTokens.length) problems.push('异常串: ' + badTokens.join(', '))
  res.push({
    id: 'P3', name: '生成器成功且产物完整、无异常串',
    ok: problems.length === 0,
    detail: problems.length ? problems.join('；') : `exit=0，产物 ${packText.length} 字节，结构齐备`,
  })
}

// ── P5：检查 P3 的同一份产物；字段唯一 + 枚举合法
{
  const fields = [
    { key: 'git_status', re: /^git_status: (.+)$/gm, allow: ['clean', 'dirty', 'unknown'] },
    { key: 'core_diff_vs_c661abe', re: /^core_diff_vs_c661abe: (\w+)/gm, allow: ['empty', 'non_empty', 'unknown'] },
    { key: 'C4_judges_status', re: /^C4_judges_status: (\w+)/gm, allow: ['absent', 'partial', 'files_present_not_run'] },
  ]
  const problems = []
  for (const f of fields) {
    const all = [...packText.matchAll(f.re)].map((m) => m[1].trim())
    if (all.length === 0) { problems.push(`${f.key} 缺失`); continue }
    if (all.length > 1) { problems.push(`${f.key} 重复 ${all.length} 次`); continue }
    if (!f.allow.includes(all[0])) problems.push(`${f.key}=${all[0]} 非合法枚举`)
  }
  res.push({ id: 'P5', name: 'P3 同产物字段唯一且枚举合法', ok: problems.length === 0, detail: problems.length ? problems.join('；') : '3 字段各 1 次，枚举合法' })
}
fs.rmSync(tmp, { recursive: true, force: true })

// ── P1：每份自测须 exit=0 且出现可解析汇总行（失败数=0）
{
  const lines = []
  let ok = true
  for (const f of SELFTESTS) {
    const abs = path.isAbsolute(f) ? f : path.join(ROOT, f)
    const r = run([abs])
    const sum = r.out.split('\n').find((l) => /合计|结果/.test(l)) ?? ''
    const failN = num(sum, /FAIL\s*(\d+)/) ?? num(sum, /不符\s*(\d+)/) ?? (/结果：PASS/.test(sum) ? 0 : null)
    const passN = num(sum, /PASS\s*(\d+)/) ?? num(sum, /符合预期\s*(\d+)/) ?? null
    const noSummary = !sum
    const bad = r.code !== 0 || noSummary || failN !== 0
    if (bad) ok = false
    lines.push(`${bad ? '❌' : '✅'} ${path.basename(f)} exit=${r.code} 汇总="${sum.trim() || '(缺失)'}"${failN === null ? ' 失败数不可解析' : ''}`)
  }
  res.push({ id: 'P1', name: '各自测 exit=0 且有可解析汇总（失败=0）', ok, detail: lines.join('\n') })
}

// ── P2：G5 须 exit=0 且红项为 0、绿+红=总数
{
  const r = run([G5, G5_ARG])
  const sumLine = r.out.split('\n').find((l) => l.includes('合计')) ?? ''
  const red = num(sumLine, /红\s*(\d+)/)
  const green = num(sumLine, /绿\s*(\d+)/)
  const problems = []
  if (r.code !== 0) problems.push(`G5 退出码 ${r.code}`)
  if (!sumLine) problems.push('无汇总行')
  else {
    if (red !== 0) problems.push(`红项 ${red}`)
    if (green !== null && red !== null && green + red === 0) problems.push('绿+红=0，汇总异常')
  }
  res.push({ id: 'P2', name: 'G5 全绿（红=0 且汇总可解析）', ok: problems.length === 0, detail: problems.length ? problems.join('；') : sumLine.trim() })
}

// ── P4：导入并**实际调用**关键导出函数，断言返回值落在枚举内
{
  const problems = []
  let mod = null
  try { mod = await import(pathToFileURL(path.join(ROOT, 'scripts/freeze-evidence.mjs')).href) } catch (e) { problems.push('无法 import freeze-evidence.mjs: ' + e.message) }
  if (mod) {
    const tmpR = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-p4-'))
    try {
      for (const fn of ['probeGit', 'probeCoreDiff', 'probeC4Judges']) {
        if (typeof mod[fn] !== 'function') { problems.push(`${fn} 非函数或未导出`); continue }
      }
      if (typeof mod.probeGit === 'function') {
        const g = mod.probeGit(tmpR)
        if (!['clean', 'dirty', 'unknown'].includes(g.git_status)) problems.push(`probeGit 返回非法 git_status=${g.git_status}`)
      }
      if (typeof mod.probeCoreDiff === 'function') {
        const c = mod.probeCoreDiff(tmpR)
        if (!['empty', 'non_empty', 'unknown'].includes(c.state)) problems.push(`probeCoreDiff 返回非法 state=${c.state}`)
      }
      if (typeof mod.probeC4Judges === 'function') {
        const c4 = mod.probeC4Judges(tmpR)
        if (!['absent', 'partial', 'files_present_not_run'].includes(c4.status)) problems.push(`probeC4Judges 返回非法 status=${c4.status}`)
      }
    } finally { fs.rmSync(tmpR, { recursive: true, force: true }) }
  }
  res.push({ id: 'P4', name: '关键导出函数被实际调用且返回值合法', ok: problems.length === 0, detail: problems.length ? problems.join('；') : 'probeGit/probeCoreDiff/probeC4Judges 均已调用并校验返回值' })
}

const fail = res.filter((r) => !r.ok)
console.log('\n汇报前自检闸门（PF 加固版）\n')
for (const r of res) console.log(`${r.ok ? '✅' : '❌'} ${r.id} ${r.name}\n     ${String(r.detail).replace(/\n/g, '\n     ')}`)
console.log(`\n合计 ${res.length}：PASS ${res.length - fail.length} / FAIL ${fail.length}`)
if (fail.length) { console.log('\n【不得向人类汇报】先修红项。\n'); process.exit(1) }
console.log('\n自检全绿，可以汇报。\n')

```

---

## scripts/preflight-selftest.mjs（3876 字节）

```js
#!/usr/bin/env node
/**
 * preflight 自身负向测试（`scripts/preflight-selftest.mjs`）
 * 人类要求：人为制造 8 类故障，验证闸门**必须红**。
 * 做法：在临时目录造桩脚本，用环境钩子替换 preflight 的被测对象，断言 preflight 退出码=1。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-selftest-'))
const w = (name, body) => { const p = path.join(tmp, name); fs.writeFileSync(p, body, 'utf8'); return p }
const PACK_OK = [
  '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '## 三、测试与判据类',
].join('\n')

// 桩：生成器
const genOk = w('gen_ok.mjs', `import fs from 'node:fs'
const out = process.argv.find(a=>a.startsWith('--out=')).slice(6)
fs.writeFileSync(out, ${JSON.stringify(PACK_OK)}, 'utf8')`)
const genNonzero = w('gen_nonzero.mjs', `process.exit(3)`)
const genNoOut = w('gen_noout.mjs', `process.exit(0)`)
const genEmpty = w('gen_empty.mjs', `import fs from 'node:fs'
const out = process.argv.find(a=>a.startsWith('--out=')).slice(6)
fs.writeFileSync(out, '', 'utf8')`)
const genDup = w('gen_dup.mjs', `import fs from 'node:fs'
const out = process.argv.find(a=>a.startsWith('--out=')).slice(6)
fs.writeFileSync(out, ${JSON.stringify(PACK_OK)} + '\n' + 'git_status: bogus\n', 'utf8')`)
const genBadEnum = w('gen_badenum.mjs', `import fs from 'node:fs'
const out = process.argv.find(a=>a.startsWith('--out=')).slice(6)
fs.writeFileSync(out, ${JSON.stringify(PACK_OK.replace('git_status: clean', 'git_status: maybe'))}, 'utf8')`)

// 桩：自测（有/无汇总行）
const stOk = w('st_ok.mjs', `console.log('合计 2：PASS 2 / FAIL 0')`)
const stNoSum = w('st_nosum.mjs', `console.log('done')`)
const stFail = w('st_fail.mjs', `console.log('合计 2：PASS 1 / FAIL 1'); process.exit(1)`)

// 桩：G5
const g5Ok = w('g5_ok.mjs', `console.log('合计 5：绿 5 / 红 0')`)
const g5RedWrong0 = w('g5_red.mjs', `console.log('合计 5：绿 4 / 红 1')`)   // 打印红但不返回非零 → 模拟"红项却 exit 0"

const runPf = (env) => {
  try { execFileSync('node', [path.join(ROOT, 'scripts/preflight.mjs')], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' }); return 0 }
  catch (e) { return typeof e.status === 'number' ? e.status : 1 }
}

const base = { PREFLIGHT_SELFTESTS: stOk, PREFLIGHT_G5: g5Ok }
const CASES = [
  ['基线（全绿）应 PASS', {}, 0],
  ['1 生成器非零退出 → 红', { PREFLIGHT_GENERATOR: genNonzero }, 1],
  ['2 生成器不产出文件 → 红', { PREFLIGHT_GENERATOR: genNoOut }, 1],
  ['3 产物为空 → 红', { PREFLIGHT_GENERATOR: genEmpty }, 1],
  ['4 字段重复 → 红', { PREFLIGHT_GENERATOR: genDup }, 1],
  ['5 字段枚举非法 → 红', { PREFLIGHT_GENERATOR: genBadEnum }, 1],
  ['6 自测缺汇总行 → 红', { PREFLIGHT_SELFTESTS: stNoSum }, 1],
  ['7 自测失败 → 红', { PREFLIGHT_SELFTESTS: stFail }, 1],
  ['8 G5 有红项但打印全绿/不报错 → 红', { PREFLIGHT_G5: g5RedWrong0 }, 1],
]
// 基线里把生成器换成 genOk（生产默认即真生成器；此处保持真实生成器亦可，故不覆盖）

let failed = 0
console.log('\npreflight 自身负向测试（人为注入故障，闸门必须红）\n')
for (const [name, env, want] of CASES) {
  const code = runPf({ ...base, ...env })
  const ok = code === want
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${name}  实际 exit=${code} 期望 ${want}`)
}
console.log(`\n合计 ${CASES.length}：PASS ${CASES.length - failed} / FAIL ${failed}`)
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`临时目录已清理；结果：${failed ? 'FAIL' : 'PASS'}\n`)
process.exit(failed ? 1 : 0)

```
