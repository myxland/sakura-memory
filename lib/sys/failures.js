/**
 * 「最近失败」台账（面板可见的失败记录）。
 *
 * 为什么需要：面板出错时只弹一句「请求失败」，事后没人能说清刚才发生了什么。
 * 这里把**路由层**的失败落成一个小账本（最多 20 条，最新在前），由 `/api/dsh-mind/status`
 * 带出来给「运行状态」页展示。
 *
 * 边界（故意做窄）：
 * - 只记**路由/接口层**的失败（面板能触发到的那些），不记内部业务分支；
 * - 不落正文以外的敏感内容：只记 where / code / message（截断）；
 * - 写失败不影响调用方（台账不是真源）。
 */

import fs from 'node:fs'
import path from 'node:path'

const FILE = 'failures.json'
const MAX = 20
const MAX_MESSAGE = 200

const fileOf = (dataDir) => path.join(dataDir, FILE)

function readAll(dataDir) {
  try {
    const f = fileOf(dataDir)
    if (!fs.existsSync(f)) return []
    const raw = JSON.parse(fs.readFileSync(f, 'utf8'))
    return Array.isArray(raw.items) ? raw.items : []
  } catch {
    return []
  }
}

/**
 * 记一条失败。
 * @param {string} dataDir
 * @param {{where:string, code?:string, message?:string, at?:number}} entry
 * @returns {{ok:boolean}}
 */
export function recordFailure(dataDir, entry = {}) {
  try {
    const at = Number.isFinite(entry.at) ? entry.at : Date.now()
    const items = readAll(dataDir)
    items.unshift({
      at: new Date(at).toISOString(),
      where: String(entry.where ?? 'unknown').slice(0, 60),
      code: String(entry.code ?? 'error').slice(0, 60),
      message: String(entry.message ?? '').slice(0, MAX_MESSAGE),
    })
    const capped = items.slice(0, MAX)
    const f = fileOf(dataDir)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    const tmp = `${f}.tmp-${process.pid}-${Date.now().toString(36)}`
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, items: capped }, null, 2) + '\n')
    fs.renameSync(tmp, f)
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

/**
 * 读最近的失败（默认 5 条，最新在前）。
 * @param {string} dataDir
 * @param {number} [limit]
 */
export function readFailures(dataDir, limit = 5) {
  const n = Math.max(1, Math.min(MAX, Number(limit) || 5))
  return readAll(dataDir).slice(0, n)
}

/** 清空（测试与排障用） */
export function clearFailures(dataDir) {
  try {
    const f = fileOf(dataDir)
    if (fs.existsSync(f)) fs.unlinkSync(f)
    return { ok: true }
  } catch {
    return { ok: false }
  }
}
