#!/usr/bin/env node
/**
 * preflight 自身负向测试（`scripts/preflight-selftest.mjs`）
 * PF-11：每例不仅比对退出码，还断言**具体 P 项**判红；并新增 PF-08/09/10 的 4 例。
 * 全部通过 PREFLIGHT_TEST_MODE=1 注入桩（生产模式会拒绝注入）。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-selftest-'))
const w = (name, body) => { const p = path.join(tmp, name); fs.writeFileSync(p, body, 'utf8'); return p }
const PACK = ['## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '## 三、测试与判据类'].join('\n')

const genOk = w('g_ok.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,${JSON.stringify(PACK)},'utf8')`)
const genNonzero = w('g_nz.mjs', `process.exit(3)`)
const genNoOut = w('g_no.mjs', `process.exit(0)`)
const genEmpty = w('g_em.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,'','utf8')`)
const genDup = w('g_dup.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,${JSON.stringify(PACK)}+'\\ngit_status: bogus\\n','utf8')`)
const genBad = w('g_bad.mjs', `import fs from 'node:fs';const o=process.argv.find(a=>a.startsWith('--out=')).slice(6);fs.writeFileSync(o,${JSON.stringify(PACK.replace('git_status: clean', 'git_status: maybe'))},'utf8')`)

const stOk = w('s_ok.mjs', `console.log('合计 2：PASS 2 / FAIL 0')`)
const stNoSum = w('s_nosum.mjs', `console.log('done')`)
const stFail = w('s_fail.mjs', `console.log('合计 2：PASS 1 / FAIL 1');process.exit(1)`)
const stEmptyList = ',,'   // PF-09：空清单
const stNoPass = w('s_nopass.mjs', `console.log('合计 0：FAIL 0')`)          // PF-09：总数0、无PASS
const stBadTotal = w('s_badtotal.mjs', `console.log('合计 5：PASS 2 / FAIL 0')`) // PF-09：2+0≠5

const g5Zero = w('g5_zero.mjs', `console.log('合计 0：绿 0 / 红 0')`)
const g5Ok = w('g5_ok.mjs', `console.log('合计 5：绿 5 / 红 0')`)
const g5Red = w('g5_red.mjs', `console.log('合计 5：绿 4 / 红 1')`)
const g5NoGreen = w('g5_nogreen.mjs', `console.log('合计 5：红 0')`)            // PF-10：缺绿项
const g5BadSum = w('g5_badsum.mjs', `console.log('合计 5：绿 2 / 红 0')`)       // PF-10：2+0≠5

const runPf = (env) => {
  try {
    const out = execFileSync('node', [path.join(ROOT, 'scripts/preflight.mjs')], { cwd: ROOT, env: { ...process.env, PREFLIGHT_TEST_MODE: '1', ...env }, encoding: 'utf8' })
    return { code: 0, out }
  } catch (e) { return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
}

const base = { PREFLIGHT_GENERATOR: genOk, PREFLIGHT_SELFTESTS: stOk, PREFLIGHT_G5: g5Ok }
const CASES = [
  ['基线（全绿）', {}, 0, null],
  ['1 生成器非零', { PREFLIGHT_GENERATOR: genNonzero }, 1, 'P3'],
  ['2 无产物', { PREFLIGHT_GENERATOR: genNoOut }, 1, 'P3'],
  ['3 产物为空', { PREFLIGHT_GENERATOR: genEmpty }, 1, 'P3'],
  ['4 字段重复', { PREFLIGHT_GENERATOR: genDup }, 1, 'P5'],
  ['5 枚举非法', { PREFLIGHT_GENERATOR: genBad }, 1, 'P5'],
  ['6 自测缺汇总', { PREFLIGHT_SELFTESTS: stNoSum }, 1, 'P1'],
  ['7 自测失败', { PREFLIGHT_SELFTESTS: stFail }, 1, 'P1'],
  ['8 G5 红项却 exit0', { PREFLIGHT_G5: g5Red }, 1, 'P2'],
  ['9 自测清单为空（PF-09）', { PREFLIGHT_SELFTESTS: stEmptyList }, 1, 'P1'],
  ['10 自测总数0/无PASS（PF-09）', { PREFLIGHT_SELFTESTS: stNoPass }, 1, 'P1'],
  ['11 自测 PASS+FAIL≠总数（PF-09）', { PREFLIGHT_SELFTESTS: stBadTotal }, 1, 'P1'],
  ['15 G5 总数0（PF-10）', { PREFLIGHT_G5: g5Zero }, 1, 'P2'],
  ['12 G5 缺绿项（PF-10）', { PREFLIGHT_G5: g5NoGreen }, 1, 'P2'],
  ['13 G5 绿+红≠总数（PF-10）', { PREFLIGHT_G5: g5BadSum }, 1, 'P2'],
]

let failed = 0
console.log('\npreflight 负向测试（PF-08～PF-11：每例断言具体 P 项）\n')
for (const [name, env, want, wantItem] of CASES) {
  const r = runPf({ ...base, ...env })
  const itemOk = wantItem === null ? true : r.out.includes('❌ ' + wantItem)
  const ok = r.code === want && itemOk
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${name}  exit=${r.code}/${want}${wantItem ? ` 需 ${wantItem} 红（实际${itemOk ? '是' : '否'}）` : ''}`)
}

// PF-08：生产模式下注入必须被拒
{
  const r = (() => {
    try {
      const out = execFileSync('node', [path.join(ROOT, 'scripts/preflight.mjs')], { cwd: ROOT, env: { ...process.env, PREFLIGHT_SELFTESTS: stOk }, encoding: 'utf8' })
      return { code: 0, out }
    } catch (e) { return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') } }
  })()
  const ok = r.code === 1 && r.out.includes('生产模式禁止注入')
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} 14 生产模式注入被拒（PF-08）  exit=${r.code} 含拒绝提示=${r.out.includes('生产模式禁止注入')}`)
}

console.log(`\n合计 ${CASES.length + 1}：PASS ${CASES.length + 1 - failed} / FAIL ${failed}`)
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`临时目录已清理；结果：${failed ? 'FAIL' : 'PASS'}\n`)
process.exit(failed ? 1 : 0)
