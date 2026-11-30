#!/usr/bin/env node
/**
 * 本地/CI 统一入口（Q1）：
 * 1) 语法检查（lib + client + scripts + tests）
 * 2) 测试清点 / 文档 / 契约
 * 3) 全量 accept 测试
 * 4) 环境门禁：真实 E2E（e2e-live）与真实模型红队（redteam-live）
 *    ——缺少浏览器/凭据时必须 SKIP 并打印原因，不得伪造 pass。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const node = process.execPath
let failed = 0
const run = (args, label) => {
  const r = spawnSync(node, args, { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) { failed += 1; console.log(`- ❌ ${label}`); if (r.stdout || r.stderr) console.log((r.stdout || '') + (r.stderr || '')) }
  else console.log(`- ✅ ${label}`)
  return r
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(mjs|js)$/.test(e.name)) out.push(p)
  }
  return out
}

console.log('# CI')
let syntax = 0
for (const f of [...walk(path.join(root, 'lib')), ...walk(path.join(root, 'scripts')), ...walk(path.join(root, 'test')), path.join(root, 'client.js')]) {
  if (!fs.existsSync(f)) continue
  const r = spawnSync(node, ['--check', f], { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) { failed += 1; syntax += 1; console.log(`- ❌ 语法 ${path.relative(root, f)}：${(r.stderr || '').split('\n')[0]}`) }
}
console.log(`- ${syntax ? '❌' : '✅'} 语法检查（${syntax} 个失败）`)

for (const [script, label] of [
  ['scripts/check-test-inventory.mjs', '测试清点'],
  ['scripts/check-docs.mjs', '文档检查'],
  ['scripts/check-contract.mjs', '契约检查'],
  ['scripts/check-errors.mjs', '错误文案检查'],
]) {
  if (fs.existsSync(path.join(root, script))) run([script], label)
}

const dir = path.join(root, 'test', 'accept')
const NON_TALLY = new Set(['embedding.mjs', 'golden-scenarios.mjs', 'golden.mjs', 'model-eval.mjs', 'real-session.mjs', 'run.mjs'])
// 环境门禁单独跑：必须把 skip 原因原样打出来，不能被 tally 的汇总吞掉。
const ENV_GATED = ['e2e-live.mjs', 'redteam-live.mjs']
const envFiles = ENV_GATED.filter((f) => fs.existsSync(path.join(dir, f)))
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && !NON_TALLY.has(f) && !ENV_GATED.includes(f))
let pass = 0, fail = 0, skip = 0, ran = 0
for (const f of files) {
  const r = spawnSync(node, [path.join('test', 'accept', f)], { cwd: root, encoding: 'utf8', timeout: 180000 })
  const out = (r.stdout || '') + (r.stderr || '')
  ran += 1
  const m = out.match(/^合计\s+(\d+)\s+项：pass\s+(\d+)\s*\/\s*fail\s+(\d+)/m)
  const sm = out.match(/(?:skip|not_applicable)\s+(\d+)/)
  if (r.status !== 0 && !m) { failed += 1; console.log(`- ❌ ${f} 无合计/退出 ${r.status}`); continue }
  if (m) { pass += Number(m[2]); fail += Number(m[3]); skip += Number(sm?.[1] ?? 0) } else { failed += 1; console.log(`- ❌ ${f} 无合计`) }
  if (Number(m?.[3] ?? 0) > 0 || r.status !== 0) { failed += 1; console.log(`- ❌ ${f}`); console.log(out.split('\n').filter((x) => x.includes('❌')).slice(0, 5).join('\n')) }
}

// 环境门禁：真实 E2E / 真实模型红队。缺环境 → skip 且打印原因；不伪造 pass。
console.log('\n## 环境门禁（真实 E2E / 真实模型红队）')
console.log('- ℹ️ 规则红队（test/accept/redteam.mjs）在上面的全量 tally 中执行；真实模型红队见下。')
for (const f of ENV_GATED) {
  if (!envFiles.includes(f)) { failed += 1; console.log(`- ❌ ${f} 缺失（环境门禁入口不存在）`); continue }
  const r = spawnSync(node, [path.join('test', 'accept', f)], { cwd: root, encoding: 'utf8', timeout: 180000 })
  const out = (r.stdout || '') + (r.stderr || '')
  ran += 1
  for (const line of out.split('\n')) {
    const text = line.trimEnd()
    if (text.trim()) console.log('  ' + text)
  }
  const m = out.match(/^合计\s+(\d+)\s+项：pass\s+(\d+)\s*\/\s*fail\s+(\d+)/m)
  const sm = out.match(/(?:skip|not_applicable)\s+(\d+)/)
  if (!m) { failed += 1; console.log(`- ❌ ${f} 无合计/退出 ${r.status}`); continue }
  pass += Number(m[2]); fail += Number(m[3]); skip += Number(sm?.[1] ?? 0)
  if (Number(m[3]) > 0 || r.status !== 0) { failed += 1; console.log(`- ❌ ${f}`) }
  else console.log(`- ✅ ${f}（pass ${m[2]} / skip ${sm?.[1] ?? 0}）`)
}

run([path.join('test', 'accept', 'run.mjs'), '--tier', 'L1'], '§16.5 L1')
run([path.join('test', 'accept', 'run.mjs'), '--tier', 'L2'], '§16.5 L2')

// v45 验收矩阵：默认只报告；DSH_ACCEPTANCE_STRICT=1 时未完成即失败。
const accArgs = ['scripts/acceptance-v45.mjs']
if (process.env.DSH_ACCEPTANCE_STRICT === '1') accArgs.push('--strict')
const acc = spawnSync(node, accArgs, { cwd: root, encoding: 'utf8' })
if (acc.stdout) console.log(acc.stdout.trimEnd())
if (acc.stderr) console.log(acc.stderr.trimEnd())
if (process.env.DSH_ACCEPTANCE_STRICT === '1' && acc.status !== 0) failed += 1

console.log(`\n## 全量（${ran}/${files.length + envFiles.length} 个文件，其中环境门禁 ${envFiles.length}）\npass ${pass} / fail ${fail} / skip ${skip}`)
console.log(failed ? `\n结论：失败 ${failed} 项` : '\n结论：通过')
process.exit(failed || fail ? 1 : 0)
