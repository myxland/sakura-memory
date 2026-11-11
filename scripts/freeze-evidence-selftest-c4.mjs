#!/usr/bin/env node
/**
 * A-2 反例测试（`scripts/freeze-evidence-selftest-c4.mjs`）
 * 验收：删掉一份/全部 C4 判据时，探针**不得**输出 files_present_not_run（更不得输出 implemented_and_run）。
 * 做法：在系统临时目录构造三种目录结构，直接调用 probeC4Judges。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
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
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`临时目录已清理；结果：${failed ? 'FAIL' : 'PASS'}\n`)
process.exit(failed ? 1 : 0)
