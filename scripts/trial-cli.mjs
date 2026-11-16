#!/usr/bin/env node
/**
 * 受控 CLI 试用：真实对话 → 记忆写入 → 重启后回忆
 *
 * 用法：node scripts/trial-cli.mjs [--keep]
 *
 * 设计：
 *   · 用**本地 OpenAI 兼容桩**当模型（不依赖外部密钥），桩会把收到的 messages 原样记下来，
 *     便于验证"记忆确实进了 prompt"。
 *   · 每条 CLI 命令都是**独立进程**（与用户实际使用一致），进程间只通过数据库文件通信。
 *   · 断言全部基于可观察输出（stdout 的 JSON / 退出码），不读源码文本。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const REPO = path.resolve(import.meta.dirname, '..')
const CLI = path.join(REPO, 'scripts', 'mindcore-cli.mjs')
const keep = process.argv.includes('--keep')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-trial-'))
const dbPath = path.join(tmp, 'trial.db')

// ---------- 本地桩：OpenAI 兼容 ----------
const calls = []
const stub = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    let parsed = null
    try { parsed = JSON.parse(body) } catch { /* ignore */ }
    calls.push({ url: req.url, body: parsed })
    const system = parsed?.messages?.find((m) => m.role === 'system')?.content ?? ''
    const user = parsed?.messages?.find((m) => m.role === 'user')?.content ?? ''
    // 回显"是否读到记忆"，让断言能验证记忆进了 prompt
    const sawMemory = /龙井/.test(system)
    const reply = sawMemory ? '据我记忆，你喜欢喝龙井茶。' : `我没看到相关记忆（你问的是：${user.slice(0, 20)}）`
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      id: 'chatcmpl-stub', object: 'chat.completion', created: 0, model: 'stub',
      choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }))
  })
})

const run = (args, extraEnv = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, [CLI, ...args], {
    cwd: REPO,
    env: { ...process.env, MINDCORE_DB: dbPath, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  let err = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { err += d })
  child.on('close', (code) => resolve({ args, code, out: out.trim(), err: err.trim() }))
})

await new Promise((r) => stub.listen(0, '127.0.0.1', r))
const port = stub.address().port
const providerEnv = {
  MINDCORE_BASE_URL: `http://127.0.0.1:${port}/v1`,
  MINDCORE_API_KEY: 'stub-key-not-a-secret',
  MINDCORE_MODEL: 'stub-model',
  MINDCORE_TIMEOUT_MS: '5000',
}

const steps = {}
steps.init = await run(['init'], providerEnv)
steps.chatWrite = await run(['chat', '我喜欢喝龙井茶'], providerEnv)
// 进程已退出 → 全新进程读同一库
steps.recall = await run(['recall', '龙井'], providerEnv)
steps.chatAsk = await run(['chat', '我平时喝什么茶？'], providerEnv)
steps.chatDuplicate = await run(['chat', '我喜欢喝龙井茶'], providerEnv)
steps.chatSensitive = await run(['chat', '我的手机号是 13800138000'], providerEnv)

stub.close()
if (!keep) fs.rmSync(tmp, { recursive: true, force: true })

const pick = (r) => ({ exit: r.code, out: r.out.slice(0, 400) })
const result = {
  trialDir: keep ? tmp : '(已删除)',
  dbPath,
  providerCalls: calls.length,
  steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, pick(v)])),
  systemSawMemory: calls.some((c) => /龙井/.test(JSON.stringify(c.body ?? {}))),
  rawPhoneInRequests: calls.some((c) => JSON.stringify(c.body ?? {}).includes("13800138000")),
}
console.log(JSON.stringify(result, null, 2))

// 断言（失败则非零退出）
const fails = []
// 逐条退出码：每一步都必须是 0（除显式缺密钥场景）
for (const [name, r] of Object.entries(steps)) {
  if (name === 'chatSensitive' && !providerEnv.MINDCORE_API_KEY) continue
  if (r.code !== 0) fails.push(`${name} 退出码 ${r.code}（期望 0）`)
}
// 敏感原文不得出现在**任何**桩收到的请求里（不只是终端输出）
const PHONE = '13800138000'
const rawLeak = calls.some((c) => JSON.stringify(c.body ?? {}).includes(PHONE))
if (rawLeak) fails.push('敏感原文 13800138000 出现在发给模型的请求中')
if (steps.chatWrite.code !== 0) fails.push('init 未成功')
if (!/"stored"\s*:\s*"succeeded"/.test(steps.chatWrite.out) && !/succeeded/.test(steps.chatWrite.out)) fails.push('首条记忆未写入')
if (!/"hits"\s*:\s*\[[^\]]/.test(steps.recall.out)) fails.push('重启后 recall 无命中')
if (!/龙井/.test(steps.chatAsk.out)) fails.push('重启后对话未用上记忆')
if (!/duplicate/i.test(steps.chatDuplicate.out)) fails.push('重复陈述未判重')
console.log(fails.length ? `TRIAL FAIL: ${fails.join('; ')}` : 'TRIAL PASS')
process.exit(fails.length ? 1 : 0)
