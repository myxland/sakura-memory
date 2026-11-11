#!/usr/bin/env node
/**
 * B-1 回归测试（`scripts/audit-screen-selftest.mjs`）
 * 目的：证明 V1 在**连续多行出现同一陈旧内容**时不漏检（旧的 /g + .test() 会漏）。
 * 做法：造一份含 3 行相同陈旧串的临时证据包 → 用 --pack 覆盖运行 audit-screen → 要求命中 3 行。
 * 只读项目文件；临时文件落在系统临时目录，退出时删除。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-selftest-'))
const pack = path.join(tmp, 'pack.md')

const STALE = '旧口径 42 / 44 出现了三次'
fs.writeFileSync(pack, [
  '# 假证据包（B-1 回归）',
  '',
  '## 一、仓库状态',
  '',
  STALE,
  STALE,
  STALE,
  '',
  '## 十三、证据口径更正',
  '',
  '（此节之前为声明域）',
  '',
].join('\n'), 'utf8')

let out = ''
let code = 0
try {
  out = execFileSync('node', [path.join(ROOT, 'scripts/audit-screen.mjs'), '--pack=' + pack, '--report=' + path.join(tmp, 'r.md')], { cwd: ROOT, encoding: 'utf8' })
} catch (e) { code = e.status ?? 1; out = String(e.stdout ?? '') + String(e.stderr ?? '') }

const rpt = path.join(tmp, "r.md")
const rtxt = fs.existsSync(rpt) ? fs.readFileSync(rpt, "utf8") : ""
const lineHits = (rtxt.match(/"line":\s*\d+/g) ?? []).length
const pass = lineHits === 3 && code === 1
console.log(`\nB-1 回归测试\n${pass ? '✅' : '❌'} 连续 3 行相同陈旧串 → 命中 ${lineHits} 行（期望 3）；exit=${code}（期望 1）`)
if (!pass) {
  console.log('--- 输出 ---')
  console.log(out.slice(0, 700))
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n临时目录已清理；结果：${pass ? 'PASS' : 'FAIL'}\n`)
process.exit(pass ? 0 : 1)
