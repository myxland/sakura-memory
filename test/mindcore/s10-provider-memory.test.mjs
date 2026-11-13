#!/usr/bin/env node
/** S10 首版：在线 Provider（桩 fetch）+ 记忆治理/原子写入/检索/重启持久化 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { prepareDatabase } from '../../core/mindcore/runtime.js'
import { writeMemory, searchMemories, governCandidate, buildContext } from '../../core/mindcore/memory.js'
import { createProvider, configFromEnv, describeConfig, providerFromEnv } from '../../core/mindcore/provider.js'

const cases = []
const T = (n, fn) => cases.push({ n, fn })
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mc-s10-'))
const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }
const okFetch = (text) => async () => ({ ok: true, json: async () => ({ model: 'm', choices: [{ message: { content: text } }], usage: { total_tokens: 1 } }) })

T('P-1 缺少密钥 → E_PROVIDER_NO_KEY；describeConfig 不回显密钥', () => {
  let code = null
  try { providerFromEnv({}) } catch (e) { code = e.code }
  const cfg = configFromEnv({ MINDCORE_API_KEY: 'sk-abcdef' })
  const shown = JSON.stringify(describeConfig(cfg))
  return { code, keyPresent: cfg.hasKey, leaks: shown.includes('sk-abcdef'),
    ok: code === 'E_PROVIDER_NO_KEY' && cfg.hasKey === true && shown.includes('sk-abcdef') === false }
})

T('P-2 成功调用返回文本与用量', async () => {
  const p = createProvider({ apiKey: 'k', fetchImpl: okFetch('pong') })
  const r = await p.chat({ messages: [{ role: 'user', content: 'ping' }] })
  return { text: r.text, model: r.model, ok: r.text === 'pong' && r.model === 'm' }
})

T('P-3 HTTP 错误 → E_PROVIDER_HTTP 且带状态码', async () => {
  const p = createProvider({ apiKey: 'k', fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'nope' }) })
  let code = null, status = null
  try { await p.chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { code = e.code; status = e.status }
  return { code, status, ok: code === 'E_PROVIDER_HTTP' && status === 401 }
})

T('P-4 超时 → E_PROVIDER_TIMEOUT', async () => {
  const slow = () => new Promise((res) => setTimeout(() => res({ ok: true, json: async () => ({ choices: [{ message: { content: 'late' } }] }) }), 300))
  const p = createProvider({ apiKey: 'k', timeoutMs: 40, fetchImpl: slow })
  let code = null
  try { await p.chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { code = e.code }
  return { code, ok: code === 'E_PROVIDER_TIMEOUT' }
})

T('P-5 响应缺少 content → E_PROVIDER_BAD_RESPONSE', async () => {
  const p = createProvider({ apiKey: 'k', fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [] }) }) })
  let code = null
  try { await p.chat({ messages: [{ role: 'user', content: 'x' }] }) } catch (e) { code = e.code }
  return { code, ok: code === 'E_PROVIDER_BAD_RESPONSE' }
})

T('G-1 治理：过短与含凭据的候选被拒', () => {
  const short = governCandidate({ text: 'x' })
  const cred = governCandidate({ text: 'my password = hunter2' })
  const good = governCandidate({ text: '用户喜欢喝乌龙茶' })
  return { short: short.reason, cred: cred.reason, good: good.accept,
    ok: short.accept === false && cred.accept === false && good.accept === true }
})

T('M-1 写入成功：memories 行 + 审计行 + 幂等 succeeded', () => {
  const dir = tmpDir()
  const { db } = prepareDatabase({ dbPath: path.join(dir, 'c.db') })
  try {
    const r = writeMemory(db, { text: '用户喜欢喝乌龙茶', operationId: 'op-1' })
    const mem = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    const aud = db.prepare('SELECT COUNT(*) AS n FROM audit_logs').get().n
    const op = db.prepare("SELECT status, result_ref FROM operation_keys WHERE operation_id='op-1'").get()
    return { status: r.status, mem, aud, opStatus: op?.status, ref: op?.result_ref,
      ok: r.status === 'succeeded' && mem === 1 && aud === 1 && op.status === 'succeeded' && String(op.result_ref).startsWith('memory:') }
  } finally { db.close(); cleanup(dir) }
})

T('M-2 治理拒绝：不写 memories，幂等记 rejected', () => {
  const dir = tmpDir()
  const { db } = prepareDatabase({ dbPath: path.join(dir, 'c.db') })
  try {
    const r = writeMemory(db, { text: 'x', operationId: 'op-bad' })
    const mem = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    const op = db.prepare("SELECT status, error_code FROM operation_keys WHERE operation_id='op-bad'").get()
    return { status: r.status, reason: r.reason, mem, opStatus: op?.status, err: op?.error_code,
      ok: r.status === 'rejected' && mem === 0 && op.status === 'rejected' && String(op.error_code).startsWith('governance_') }
  } finally { db.close(); cleanup(dir) }
})

T('M-3 同一 operationId 重复写入：只落一行', () => {
  const dir = tmpDir()
  const { db } = prepareDatabase({ dbPath: path.join(dir, 'c.db') })
  try {
    const a = writeMemory(db, { text: '用户喜欢喝乌龙茶', operationId: 'op-dup' })
    const b = writeMemory(db, { text: '用户喜欢喝乌龙茶', operationId: 'op-dup' })
    const mem = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n
    return { first: a.status, second: b.status, mem, ok: a.status === 'succeeded' && b.status !== 'succeeded' && mem === 1 }
  } finally { db.close(); cleanup(dir) }
})

T('M-4 检索命中写入的记忆，并可用作上下文', () => {
  const dir = tmpDir()
  const { db } = prepareDatabase({ dbPath: path.join(dir, 'c.db') })
  try {
    writeMemory(db, { text: '用户喜欢喝乌龙茶', operationId: 'op-a' })
    writeMemory(db, { text: '用户住在杭州', operationId: 'op-b' })
    const hits = searchMemories(db, { query: '乌龙茶' })
    const ctx = buildContext(hits)
    let emptyErr = null
    try { searchMemories(db, { query: '' }) } catch (e) { emptyErr = e.code }
    return { hits: hits.length, ctxHas: ctx.includes('乌龙茶'), emptyErr,
      ok: hits.length === 1 && ctx.includes('乌龙茶') && emptyErr === 'E_MEMORY_EMPTY_QUERY' }
  } finally { db.close(); cleanup(dir) }
})

T('M-5 重启后仍能检索到此前写入的记忆', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'c.db')
  const first = prepareDatabase({ dbPath })
  writeMemory(first.db, { text: '用户的猫叫团子', operationId: 'op-cat' })
  first.db.close()

  const second = prepareDatabase({ dbPath })
  try {
    const hits = searchMemories(second.db, { query: '团子' })
    return { hits: hits.length, gist: hits[0]?.gist, ok: hits.length === 1 && String(hits[0].gist).includes('团子') }
  } finally { second.db.close(); cleanup(dir) }
})

let failed = 0
console.log('\nS10 首版：Provider / 记忆治理 / 检索 / 重启持久化\n')
for (const c of cases) {
  let r
  try { r = await c.fn() } catch (e) { r = { ok: false, crash: String(e.message).slice(0, 140) } }
  const ok = r.ok === true
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
