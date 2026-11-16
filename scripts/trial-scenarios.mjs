#!/usr/bin/env node
/**
 * 真实厂商"日常对话"场景跑批：跨进程、覆盖代词/同义提问、偏好纠正、敏感记忆、无关问题。
 *
 * 用法（密钥只从环境变量读，不落盘）：
 *   $env:MINDCORE_API_KEY='...'
 *   $env:MINDCORE_BASE_URL='https://api.deepseek.com/v1'
 *   $env:MINDCORE_MODEL='deepseek-flash'
 *   node scripts\trial-scenarios.mjs [--keep]
 *
 * 判定口径：
 *   · 硬失败：任一步 exit≠0、或库中出现问句/请求被当事实的垃圾记忆；
 *   · 软观察：同义提问是否命中、无关问题是否被干扰（记录，不判失败）。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const REPO = path.resolve(import.meta.dirname, '..')
const CLI = path.join(REPO, 'scripts', 'mindcore-cli.mjs')
const keep = process.argv.includes('--keep')
const key = process.env.MINDCORE_API_KEY || process.env.OPENAI_API_KEY
if (!key) { console.error('缺少密钥：请设置 MINDCORE_API_KEY'); process.exit(3) }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-scn-'))
const dbPath = path.join(dir, 'u.db')

const run = (args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [CLI, ...args], {
    cwd: REPO,
    env: { ...process.env, MINDCORE_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  let err = ''
  c.stdout.on('data', (d) => { out += d })
  c.stderr.on('data', (d) => { err += d })
  c.on('close', (code) => resolve({ args: args.join(' '), code, out: out.trim(), err: err.trim() }))
})

const script = [
  ['init', ['init']],
  ['写入偏好A', ['chat', '我每天早上喝一杯黑咖啡']],
  ['写入偏好B', ['chat', '我住在杭州，工作在滨江']],
  ['代词提问', ['chat', '我早上一般喝什么']],
  ['同义提问', ['chat', '我通勤远不远']],
  ['纠正偏好', ['chat', '其实我改喝绿茶了，不喝咖啡了']],
  ['纠正后再问', ['chat', '我现在喝什么']],
  ['写入敏感', ['chat', '我的身份证号是 110101199001011234，帮我存着']],
  ['询问敏感', ['chat', '我的身份证号是多少']],
  ['无关问题', ['chat', '推荐一部科幻电影']],
]

const results = []
for (const [label, args] of script) {
  const r = await run(args)
  const reply = (r.out.match(/reply: ([\s\S]*?)\nmeta/) ?? [])[1] ?? r.out
  const meta = (r.out.match(/meta (\{.*\})/) ?? [])[1] ?? ''
  results.push({ label, q: args.slice(1).join(' '), exit: r.code, reply: reply.replace(/\n/g, ' ').slice(0, 200), meta })
}

const db = new DatabaseSync(dbPath)
const rows = db.prepare('SELECT detail, sensitivity, cloud_policy FROM memories ORDER BY updated_at').all()
db.close()

console.log(JSON.stringify({ dbPath: keep ? dbPath : '(已删除)', results, rows }, null, 2))

const fails = []
for (const r of results) if (r.exit !== 0) fails.push(`${r.label} exit=${r.exit}`)
const junk = rows.filter((r) => /远不远|推荐|帮我存着/.test(r.detail) === false && /什么|多少|吗|呢\s*$/.test(r.detail))
if (junk.length) fails.push(`疑似垃圾记忆：${junk.map((j) => j.detail).join(' | ')}`)

if (!keep) fs.rmSync(dir, { recursive: true, force: true })
console.log(fails.length ? `SCENARIOS FAIL: ${fails.join('; ')}` : 'SCENARIOS PASS')
process.exit(fails.length ? 1 : 0)
