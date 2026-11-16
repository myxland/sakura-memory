#!/usr/bin/env node
/**
 * 真实厂商受控试用（不依赖本地桩）
 *
 * 用途：验证真实模型下的使用体验——重启后自然提问是否用上记忆、无关问题是否被最近记忆干扰、
 *      敏感内容是否按预期处理、错误反馈是否可判别。
 *
 * 用法：
 *   $env:MINDCORE_API_KEY='...'                       # 必需
 *   $env:MINDCORE_BASE_URL='https://api.deepseek.com/v1'   # 可选（OpenAI 兼容）
 *   $env:MINDCORE_MODEL='deepseek-flash'              # 可选
 *   node scripts\trial-real.mjs [--keep] [--ask "我平时喝什么茶？"]
 *
 * 退出码：
 *   0 = 全部步骤成功
 *   3 = 未配置密钥（与 CLI 一致）
 *   1 = 有步骤失败（输出里给出失败原因）
 *
 * 注意：本脚本**不写入任何密钥**，只读环境变量；数据库建在临时目录，默认跑完删除。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const REPO = path.resolve(import.meta.dirname, '..')
const CLI = path.join(REPO, 'scripts', 'mindcore-cli.mjs')
const keep = process.argv.includes('--keep')
const askIdx = process.argv.indexOf('--ask')
const question = askIdx > 0 ? process.argv[askIdx + 1] : '我平时喝什么茶？'

const key = process.env.MINDCORE_API_KEY || process.env.OPENAI_API_KEY
if (!key) {
  console.error('缺少密钥：请设置 MINDCORE_API_KEY（或 OPENAI_API_KEY）后再跑真实厂商试用')
  process.exit(3)
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-real-'))
const dbPath = path.join(tmp, 'trial.db')

const run = (args) => new Promise((resolve) => {
  const started = Date.now()
  const child = spawn(process.execPath, [CLI, ...args], {
    cwd: REPO,
    env: { ...process.env, MINDCORE_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  let err = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { err += d })
  child.on('close', (code) => resolve({
    args: args.join(' '), exit: code, ms: Date.now() - started,
    out: out.trim().slice(0, 1200), err: err.trim().slice(0, 600),
  }))
})

const steps = {}
steps.init = await run(['init'])
steps.write = await run(['chat', '我喜欢喝龙井茶，记一下'])
steps.recall = await run(['recall', '龙井'])
steps.askAfterRestart = await run(['chat', question])
steps.unrelated = await run(['chat', '今天适合跑步吗？'])
steps.sensitive = await run(['chat', '我的手机号是 13800138000，帮我记一下'])
steps.status = await run(['status'])

const out = {
  dbPath: keep ? dbPath : '(已删除)',
  model: process.env.MINDCORE_MODEL ?? '(默认)',
  baseUrl: process.env.MINDCORE_BASE_URL ?? '(默认)',
  steps,
}
console.log(JSON.stringify(out, null, 2))

const fails = []
const meta = (s) => {
  const m = /meta (\{.*\})/.exec(s.out)
  try { return m ? JSON.parse(m[1]) : null } catch { return null }
}
// 每一步都必须 exit 0——此前只检查了部分步骤，"无关问题"返回 HTTP 400 时仍报 PASS
for (const [name, r] of Object.entries(steps)) {
  if (r.exit !== 0) fails.push(`${name} 退出码 ${r.exit}（期望 0）`)
}
if (!/"hits"\s*:\s*\[[^\]]/.test(steps.recall.out)) fails.push('重启后 recall 无命中')
const askMeta = meta(steps.askAfterRestart)
if (!askMeta || askMeta.memories === 0) fails.push('重启后提问未带入记忆')
if (/13800138000/.test(steps.sensitive.out)) fails.push('敏感号码出现在终端输出')
if (steps.sensitive.exit !== 0) fails.push('敏感输入处理返回非 0')
if (steps.status.exit !== 0) fails.push('status 失败')

if (!keep) fs.rmSync(tmp, { recursive: true, force: true })
console.log(fails.length ? `REAL TRIAL FAIL: ${fails.join('; ')}` : 'REAL TRIAL PASS')
process.exit(fails.length ? 1 : 0)
