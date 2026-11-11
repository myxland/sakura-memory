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
