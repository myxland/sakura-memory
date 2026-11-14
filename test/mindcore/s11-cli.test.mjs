#!/usr/bin/env node
/** S11 首版：chat 编排 + CLI（含真实子进程的跨重启检索） */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { startCore } from '../../core/mindcore/runtime.js'
import { chatOnce, buildMessages, runCli } from '../../core/mindcore/cli.js'
import { writeMemory, searchMemories } from '../../core/mindcore/memory.js'
import { createProvider } from '../../core/mindcore/provider.js'

const cases = []
const T = (n, fn) => cases.push({ n, fn })
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mc-s11-'))
const cleanup = (d) => { try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }
const stub = (text) => ({ calls: [], async chat({ messages }) { this.calls.push(messages); return { text, model: 'stub', usage: null } } })

T('C-1 buildMessages 把检索到的记忆放进 system', () => {
  const msgs = buildMessages({ text: '我喜欢什么茶', memories: [{ gist: '用户喜欢喝乌龙茶' }] })
  return { hasSystem: msgs[0].role === 'system', mentions: msgs[0].content.includes('乌龙茶'),
    ok: msgs[0].role === 'system' && msgs[0].content.includes('乌龙茶') && msgs[1].content === '我喜欢什么茶' }
})

T('C-2 chatOnce：检索 → 调模型 → 返回答复', async () => {
  const dir = tmpDir()
  const core = startCore({ dbPath: path.join(dir, 'c.db') })
  try {
    writeMemory(core.db, { text: '用户喜欢喝乌龙茶', operationId: 'seed-1' })
    const p = stub('你喜欢乌龙茶')
    const r = await chatOnce(core, p, { text: '我喜欢什么茶', operationId: 'chat-1' })
    return { reply: r.reply, memories: r.memories.length, promptHasMemory: p.calls[0][0].content.includes('乌龙茶'),
      ok: r.reply === '你喜欢乌龙茶' && r.memories.length === 1 && p.calls[0][0].content.includes('乌龙茶') }
  } finally { core.close(); cleanup(dir) }
})

T('C-3 chatOnce：模型失败时抛出，不写记忆', async () => {
  const dir = tmpDir()
  const core = startCore({ dbPath: path.join(dir, 'c.db') })
  try {
    const bad = { async chat() { const e = new Error('boom'); e.code = 'E_PROVIDER_HTTP'; throw e } }
    let code = null
    try { await chatOnce(core, bad, { text: '在吗', operationId: 'chat-x' }) } catch (e) { code = e.code }
    const mem = core.db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    return { code, mem, ok: code === 'E_PROVIDER_HTTP' && mem === 0 }
  } finally { core.close(); cleanup(dir) }
})

T('CLI-1 init 建立库并打印身份', async () => {
  const dir = tmpDir()
  try {
    const lines = []
    const r = await runCli(['init'], { env: { MINDCORE_DB: path.join(dir, 'c.db') }, stdout: (l) => lines.push(l) })
    const parsed = JSON.parse(lines[0].replace('initialised ', ''))
    return { code: r.code, version: parsed.schemaVersion, identity: typeof parsed.identity,
      ok: r.code === 0 && parsed.schemaVersion === 1 && typeof parsed.identity === 'string' }
  } finally { cleanup(dir) }
})

T('CLI-2 status 报告锁与 provider 配置（不泄漏密钥）', async () => {
  const dir = tmpDir()
  try {
    const dbPath = path.join(dir, 'c.db')
    await runCli(['init'], { env: { MINDCORE_DB: dbPath }, stdout: () => {} })
    const lines = []
    const r = await runCli(['status'], { env: { MINDCORE_DB: dbPath, MINDCORE_API_KEY: 'sk-secret-value' }, stdout: (l) => lines.push(l) })
    const info = JSON.parse(lines[0].replace('status ', ''))
    return { code: r.code, locked: info.lock.acquired, keyPresent: info.provider.keyPresent, leaks: lines.join('').includes('sk-secret-value'),
      ok: r.code === 0 && info.lock.acquired === true && info.provider.keyPresent === true && lines.join('').includes('sk-secret-value') === false }
  } finally { cleanup(dir) }
})

T('CLI-3 chat：缺密钥时明确报错，退出码 3', async () => {
  const dir = tmpDir()
  try {
    const dbPath = path.join(dir, 'c.db')
    const lines = []
    const r = await runCli(['chat', '在吗'], { env: { MINDCORE_DB: dbPath }, stdout: (l) => lines.push(l) })
    return { code: r.code, msg: lines.join(' ').slice(0, 40), ok: r.code === 3 && lines.join(' ').includes('模型不可用') }
  } finally { cleanup(dir) }
})

T('CLI-4 chat：注入桩 provider 后完整闭环（答复 + 落记忆）', async () => {
  const dir = tmpDir()
  try {
    const dbPath = path.join(dir, 'c.db')
    await runCli(['init'], { env: { MINDCORE_DB: dbPath }, stdout: () => {} })
    const lines = []
    const r = await runCli(['chat', '我住在杭州'], {
      env: { MINDCORE_DB: dbPath, MINDCORE_API_KEY: 'k' },
      stdout: (l) => lines.push(l),
      providerFactory: () => stub('记下了'),
    })
    const core = startCore({ dbPath })
    let hits = []
    try { hits = searchMemories(core.db, { query: '杭州' }) } finally { core.close() }
    return { code: r.code, replyLine: lines[0], hits: hits.length,
      ok: r.code === 0 && lines[0] === 'reply: 记下了' && hits.length >= 1 }
  } finally { cleanup(dir) }
})

T('CLI-5 真实子进程：写入 → 进程退出 → 新进程检索到该记忆（跨重启）', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  try {
    const seed = `
      import { startCore } from ${JSON.stringify(new URL('../../core/mindcore/runtime.js', import.meta.url).href)}
      import { writeMemory } from ${JSON.stringify(new URL('../../core/mindcore/memory.js', import.meta.url).href)}
      const core = startCore({ dbPath: ${JSON.stringify(dbPath)} })
      const r = writeMemory(core.db, { text: '用户的猫叫团子', operationId: 'x1' })
      core.close()
      process.stdout.write(JSON.stringify({ status: r.status }))
    `
    const seedOut = execFileSync(process.execPath, ['--input-type=module', '-e', seed], { encoding: 'utf8' })
    const recallOut = execFileSync(process.execPath, [
      new URL('../../scripts/mindcore-cli.mjs', import.meta.url).pathname.replace(/^\//, ''),
      'recall', '团子',
    ], { encoding: 'utf8', env: { ...process.env, MINDCORE_DB: dbPath } })
    const parsed = JSON.parse(recallOut.replace('recall ', ''))
    return { seed: JSON.parse(seedOut).status, hits: parsed.hits.length,
      ok: JSON.parse(seedOut).status === 'succeeded' && parsed.hits.length === 1 && parsed.hits[0].gist.includes('团子') }
  } finally { cleanup(dir) }
})

let failed = 0
console.log('\nS11 首版：chat 编排 / CLI / 跨重启\n')
for (const c of cases) {
  let r
  try { r = await c.fn() } catch (e) { r = { ok: false, crash: String(e.message).slice(0, 160) } }
  const ok = r.ok === true
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
