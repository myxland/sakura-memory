#!/usr/bin/env node
/**
 * 契约 CI（§14.3 第三类）：方法面 × 当前实现。
 *
 * 检查两件事：
 *   1. **方法都在**：`METHODS` 里每个名字都能解析到函数（`memory.remember` → `mind.memory.remember` 等）；
 *   2. **信封一致**（§13.2）：只读方法返回 `{ok, data, trace_id}`；失败抛错时带 `code`；
 *      拿不到参数时必须是**明确的错**，不是静默成功。
 *
 * 目标：<30 秒。默认在临时目录跑，不碰真实数据。
 *
 * 用法：node scripts/check-contract.mjs [--json]
 * 退出码：0 全过；1 有违约。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind, __methods } from '../lib/api.js'

const json = process.argv.includes('--json')
const rows = []
const push = (id, name, okv, detail) => rows.push({ id, name, ok: Boolean(okv), detail: String(detail ?? '') })

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })

const resolve = (name) => {
  const parts = name.split('.')
  let cur = mind
  for (const p of parts) {
    if (!cur || typeof cur[p] === 'undefined') return null
    cur = cur[p]
  }
  if (typeof cur === 'function') return cur
  // `health` 在 METHODS 里是一个方法名，实现上暴露为 `health.check`（宿主契约如此）
  if (cur && typeof cur === 'object' && typeof cur.check === 'function') return cur.check
  return null
}

// 1) 方法都能解析
const missing = __methods.filter((n) => resolve(n) === null)
push('C-1', `METHODS ${__methods.length} 个方法都能解析到函数`, missing.length === 0, missing.length ? `缺：${missing.join(',')}` : `${__methods.length}/${__methods.length}`)

// 2) 只读方法的信封
const readOnly = [
  ['health.check', {}],
  ['self.report', {}],
  ['persona.get', {}],
  ['presence.status', {}],
]
for (const [name, args] of readOnly) {
  const fn = resolve(name)
  if (!fn) {
    push(`C-2:${name}`, `${name} 可调用`, false, '无法解析')
    continue
  }
  try {
    const out = await fn(args)
    const shapeOk = out && typeof out === 'object' && typeof out.ok === 'boolean' && Object.hasOwn(out, 'trace_id')
    const dataOk = out.ok === false ? Boolean(out.error && out.error.code) : out.data !== undefined
    push(`C-2:${name}`, `${name} 返回 {ok, data|error, trace_id}`, shapeOk && dataOk, JSON.stringify(Object.keys(out ?? {})).slice(0, 90))
  } catch (error) {
    push(`C-2:${name}`, `${name} 返回信封`, false, `抛错：${error.message}`)
  }
}

// 3) 校验失败必须是明确的错
{
  let thrown = null
  try {
    await mind.memory.remember({})
  } catch (error) {
    thrown = error
  }
  const codeOk = Boolean(thrown && (thrown.code || thrown.reason_code))
  push('C-3', 'memory.remember 缺参数 → 明确报错（带 code）', codeOk, thrown ? `${thrown.code ?? thrown.reason_code}: ${String(thrown.message).slice(0, 60)}` : '没有抛错')
}

// 4) 幂等契约（§13.3）：同 turnId 第二次不重复写
{
  const first = await mind.turn.end({ turnId: 'contract-idem-1', reply: '第一次', delivered: true })
  const second = await mind.turn.end({ turnId: 'contract-idem-1', reply: '第一次', delivered: true })
  const d1 = first.data ?? first
  const d2 = second.data ?? second
  const okv = Boolean(d2?.duplicate === true || d2?.receipt?.op_id === d1?.receipt?.op_id)
  push('C-4', 'turn.end 同 turnId 幂等（第二次标 duplicate）', okv, `第一次 op=${d1?.receipt?.op_id ?? '?'}，第二次 duplicate=${d2?.duplicate ?? false}`)
}

// 5) 只读模式拒绝写（§13.1）
{
  const roRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-ro-'))
  const seed = createMind({ dataDir: path.join(roRoot, 'd'), keystore: path.join(roRoot, 'k'), tz: 'Asia/Hong_Kong' })
  seed.memory.remember({ text: '只读测试用记忆', gist: '只读', salience: 0.9, sensitivity: 'normal' })
  seed.close?.()
  let ro = null
  try {
    ro = createMind({ dataDir: path.join(roRoot, 'd'), keystore: path.join(roRoot, 'k'), tz: 'Asia/Hong_Kong', readOnly: true })
  } catch (error) {
    push('C-5', '只读模式打开', false, error.message)
  }
  if (ro) {
    let blocked = false
    try {
      ro.memory.remember({ text: '不该写进去', gist: 'x', salience: 0.9, sensitivity: 'normal' })
    } catch {
      blocked = true
    }
    push('C-5', '只读模式拒绝写入', blocked, blocked ? '已拒绝' : '竟然写成功了')
    ro.close?.()
  }
  fs.rmSync(roRoot, { recursive: true, force: true })
}

mind.close?.()
fs.rmSync(root, { recursive: true, force: true })

const failed = rows.filter((r) => !r.ok)
if (json) {
  console.log(JSON.stringify({ ok: failed.length === 0, rows }, null, 2))
} else {
  console.log('# 契约 CI（方法面 × 当前实现）')
  console.log('')
  console.log('| 项 | 内容 | 结果 | 说明 |')
  console.log('|---|---|---|---|')
  for (const r of rows) {
    console.log(`| ${r.id} | ${r.name} | ${r.ok ? '✅ pass' : '❌ fail'} | ${r.detail.replace(/\|/g, '\\|').slice(0, 120)} |`)
  }
  console.log('')
  console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
}
process.exit(failed.length > 0 ? 1 : 0)
