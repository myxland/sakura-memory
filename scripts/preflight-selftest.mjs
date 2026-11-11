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
