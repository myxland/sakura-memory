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
