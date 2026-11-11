#!/usr/bin/env node
/**
 * audit-screen 回归测试（`scripts/audit-screen-selftest.mjs`）
 * 覆盖：
 *   B-1  连续同串不漏检（旧 /g + .test() 会漏）
 *   AS-01 更正章节缺失 → T1 必须报 AS-01 诊断
 *   AS-02 同一文件出现两个不同哈希 → F1 必须红
 *   AS-03 履历行含空列 → L1 必须红（通过 --ledger 注入临时履历）
 * 只读项目文件；临时文件落在系统临时目录，退出时删除。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-selftest-'))
const failures = []

const run = (packText, extraArgs = []) => {
  const pack = path.join(tmp, 'pack.md')
  fs.writeFileSync(pack, packText, 'utf8')
  const rpt = path.join(tmp, 'r.md')
  let code = 0
  try {
    execFileSync('node', [path.join(ROOT, 'scripts/audit-screen.mjs'), '--pack=' + pack, '--report=' + rpt, ...extraArgs], { cwd: ROOT, encoding: 'utf8' })
  } catch (e) { code = typeof e.status === 'number' ? e.status : 1 }
  return { code, report: fs.existsSync(rpt) ? fs.readFileSync(rpt, 'utf8') : '' }
}

// ── B-1
{
  const STALE = '旧口径 42 / 44 出现了三次'
  const { code, report } = run(['# 假证据包（B-1）', '', '## 一、仓库状态', '', STALE, STALE, STALE, '', '## 十三、证据口径更正', '', '（此节之前为声明域）', ''].join('\n'))
  const hits = (report.match(/"line":\s*\d+/g) ?? []).length
  const ok = hits === 3 && code === 1
  if (!ok) failures.push('B-1')
  console.log(`${ok ? '✅' : '❌'} B-1 连续 3 行同串 → 命中 ${hits}（期望 3）exit=${code}（期望 1）`)
}

// ── AS-01：无更正章节 → T1 报 AS-01
{
  const { code, report } = run(['# 假证据包（AS-01）', '', '## 一、仓库状态', '', '干净文本', ''].join('\n'))
  const ok = code === 1 && report.includes('AS-01')
  if (!ok) failures.push('AS-01')
  console.log(`${ok ? '✅' : '❌'} AS-01 缺更正章节 → 报 AS-01 诊断  exit=${code} 含诊断=${report.includes('AS-01')}`)
}

// ── AS-02：同一文件两个不同哈希 → F1 红
{
  const body = [
    '# 假证据包（AS-02）', '',
    '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '',
    '## 十三、证据口径更正', '', '追加',
    '', '| test/fixtures/cross-rule/K1-K7.json | ' + 'a'.repeat(64) + ' |', '| test/fixtures/cross-rule/K1-K7.json | ' + 'b'.repeat(64) + ' |',
    '', 'v11: { verdict: PENDING }',
  ].join('\n')
  const { code, report } = run(body)
  const ok = code === 1 && /F1/.test(report) && /不同哈希/.test(report)
  if (!ok) failures.push('AS-02')
  console.log(`${ok ? '✅' : '❌'} AS-02 同文件两个哈希 → F1 红  exit=${code} 含"不同哈希"=${/不同哈希/.test(report)}`)
}

// ── AS-03：履历行含空列 → L1 红
{
  const ledger = [
    '| # | 表现 | 机制 | 检出方式 | 预防卡口 |',
    '|---|---|---|---|---|',
    '| **E-01** | 表现X | 机制X | 检出X | 防线X |',
    '| **E-02** | 表现Y |  | 检出Y | 防线Y |',
  ].join('\n')
  const lp = path.join(tmp, 'ledger.md')
  fs.writeFileSync(lp, ledger, 'utf8')
  const body = [
    '# 假证据包（AS-03）', '',
    '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '',
    '## 十三、证据口径更正', '', '追加', '', 'v11: { verdict: PENDING }',
  ].join('\n')
  const { code, report } = run(body, ['--ledger=' + lp])
  const ok = code === 1 && /存在空列/.test(report)
  if (!ok) failures.push('AS-03')
  console.log(`${ok ? '✅' : '❌'} AS-03 履历行含空列 → L1 红  exit=${code} 含"存在空列"=${/存在空列/.test(report)}`)
}

// ── AS-01b：更正章节位于第 1 行 → 其后内容不得被 V1 扫描
{
  const body = ['## 十三、证据口径更正', '', '旧口径 42 / 44 出现在更正章节内', '', '## 一、仓库状态', '', '干净'].join('\n')
  const { report } = run(body)
  const v1fail = /^\|\s*V1\s*\|[^|]*\|\s*\*\*FAIL\*\*/m.test(report)
  const ok = !v1fail
  if (!ok) failures.push('AS-01b')
  console.log(`${ok ? '✅' : '❌'} AS-01b 更正章节在第 1 行 → 其后陈旧串不被 V1 扫描  V1红=${v1fail}`)
}

// ── AS-02b：包内只有同名文件（不同目录）→ 定位不确定必须报出
{
  const body = [
    '# 假证据包（AS-02b）', '', '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '',
    '## 十三、证据口径更正', '', '追加', '', '| other/K1-K7.json | ' + 'c'.repeat(64) + ' |', '', 'v11: { verdict: PENDING }',
  ].join('\n')
  const { report } = run(body)
  const ok = /无以完整路径/.test(report)
  if (!ok) failures.push('AS-02b')
  console.log(`${ok ? '✅' : '❌'} AS-02b 仅同名不同目录 → 报"无以完整路径"  命中=${/无以完整路径/.test(report)}`)
}

// ── AS-03b：同一 E-ID 重复两行 → 必须红
{
  const ledger = [
    '| # | 表现 | 机制 | 检出方式 | 预防卡口 |', '|---|---|---|---|---|',
    '| **E-01** | 表现X | 机制X | 检出X | 防线X |',
    '| **E-01** | 表现X2 | 机制X2 | 检出X2 | 防线X2 |',
  ].join('\n')
  const lp = path.join(tmp, 'ledger-dup.md')
  fs.writeFileSync(lp, ledger, 'utf8')
  const body = ['# t', '', '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '', '## 十三、证据口径更正', '追加', 'v11: { verdict: PENDING }'].join('\n')
  const { report } = run(body, ['--ledger=' + lp])
  const ok = /重复出现 2 行/.test(report)
  if (!ok) failures.push('AS-03b')
  console.log(`${ok ? '✅' : '❌'} AS-03b 同一 E-ID 重复两行 → 红  命中=${/重复出现 2 行/.test(report)}`)
}

// ── AS-03c：表头缺"机制"列 → 必须红
{
  const ledger = [
    '| # | 表现 | 走查 | 检出方式 | 预防卡口 |', '|---|---|---|---|---|',
    '| **E-01** | 表现X | 机制X | 检出X | 防线X |',
  ].join('\n')
  const lp = path.join(tmp, 'ledger-hdr.md')
  fs.writeFileSync(lp, ledger, 'utf8')
  const body = ['# t', '', '## 一、仓库状态', 'git_status: clean', 'core_diff_vs_c661abe: empty', 'C4_judges_status: absent', '', '## 十三、证据口径更正', '追加', 'v11: { verdict: PENDING }'].join('\n')
  const { report } = run(body, ['--ledger=' + lp])
  const ok = /表头缺语义列"机制"/.test(report)
  if (!ok) failures.push('AS-03c')
  console.log(`${ok ? '✅' : '❌'} AS-03c 表头缺"机制"列 → 红  命中=${/表头缺语义列"机制"/.test(report)}`)
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n合计 8：PASS ${8 - failures.length} / FAIL ${failures.length}${failures.length ? '（' + failures.join(',') + '）' : ''}`)
console.log(`临时目录已清理；结果：${failures.length ? 'FAIL' : 'PASS'}\n`)
process.exit(failures.length ? 1 : 0)
