#!/usr/bin/env node
/**
 * A-2 反例测试（`scripts/freeze-evidence-selftest-c4.mjs`）
 * 验收：删掉一份/全部 C4 判据时，探针**不得**输出 files_present_not_run（更不得输出 implemented_and_run）。
 * 做法：在系统临时目录构造三种目录结构，直接调用 probeC4Judges。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { probeC4Judges } from './freeze-evidence.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'a2-selftest-'))
const names = [
  'test/independent/cross-rule-X1X8.test.mjs',
  'test/independent/cross-rule-X9X12.test.mjs',
  'test/independent/cross-rule-K1K7.test.mjs',
]
const mk = (root, keep) => {
  for (const n of keep) {
    const p = path.join(root, n)
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, '// stub\n')
  }
}

const cases = []
{
  const root = path.join(tmp, 'none'); fs.mkdirSync(root)
  cases.push({ name: '0/3 份存在 → absent', root, want: 'absent' })
}
{
  const root = path.join(tmp, 'partial'); fs.mkdirSync(root)
  mk(root, names.slice(0, 2))
  cases.push({ name: '2/3 份存在（删一份）→ partial，且不得为 files_present_not_run', root, want: 'partial' })
}
{
  const root = path.join(tmp, 'full'); fs.mkdirSync(root)
  mk(root, names)
  cases.push({ name: '3/3 份存在 → files_present_not_run（仍不等于已运行）', root, want: 'files_present_not_run' })
}

let failed = 0
console.log('\nA-2 反例测试（生成器不得硬编码 C4 状态）\n')
for (const c of cases) {
  const r = probeC4Judges(c.root)
  const ok = r.status === c.want && r.status !== 'implemented_and_run'
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} ${c.name}\n     → status=${r.status} found=${r.found}/${r.total} missing=${JSON.stringify(r.missing)}`)
}
// ── A-2-1 生成器级反例：真实调用 freeze-evidence.mjs（--root 指向无 git 的临时目录），
// 断言证据包内 commit/branch 不是 [object Object]，且 C4_judges_status 使用探针结果（1/3 → partial）
{
  const root = path.join(tmp, 'gen')
  fs.mkdirSync(path.join(root, 'test/independent'), { recursive: true })
  fs.writeFileSync(path.join(root, 'test/independent/cross-rule-X1X8.test.mjs'), '// stub\n')
  const out = path.join(root, 'pack.md')
  let genExit = 0
  try {
    execFileSync('node', [path.join(process.cwd(), 'scripts/freeze-evidence.mjs'), '--root=' + root, '--out=' + out], { encoding: 'utf8' })
  } catch (e) { genExit = typeof e.status === 'number' ? e.status : 1 }
  const genExitOk = genExit === 0        // PF-07：生成器必须 exit=0，不得只查产物内容
  const t = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : ''
  const noObj = !t.includes('[object Object]')
  const commitUnknown = /^commit: unknown$/m.test(t)
  const branchUnknown = /^branch: unknown$/m.test(t)
  const c4Partial = /^C4_judges_status: partial/m.test(t)
  const ok = genExitOk && noObj && commitUnknown && branchUnknown && c4Partial
  if (!ok) failed += 1
  console.log(`${ok ? '✅' : '❌'} A-2-1 生成器级（1/3 判据 + 无 git）→ exit=0、commit/branch=unknown、C4=partial、无 [object Object]`)
  console.log(`     genExit=${genExit} genExitOk=${genExitOk} noObj=${noObj} commitUnknown=${commitUnknown} branchUnknown=${branchUnknown} c4Partial=${c4Partial}`)
}

console.log(`\n合计 ${cases.length + 1}：PASS ${cases.length + 1 - failed} / FAIL ${failed}`)
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`临时目录已清理；结果：${failed ? 'FAIL' : 'PASS'}\n`)
process.exit(failed ? 1 : 0)
