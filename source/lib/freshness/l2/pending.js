/**
 * pending_sync：离线期间的处置队列。
 *
 * 设计依据：v4.0 §16.5-16（未确认处置保持 `pending_sync` 并**本机禁用**，不冒充全局完成；
 * 服务已确认者同键查询后续跑；清理失败不重新可见；有未完成处置的旧写者不得交接）、
 * §16.5-14（外部请求等待或明确报忙，不伪成功）。
 *
 * 语义：
 * - 删除在本机立即生效（读不到），但对「全局」只报 `pending_sync`——不宣称已完成。
 * - 队列落盘在数据目录内（`pending-sync.json`），随备份一起走；服务端状态在数据目录之外。
 * - 排空（drain）按同键幂等：服务端用 `settle` 的 key 去重，重放不会重复登记。
 */

import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, statSafe, writeJsonAtomic } from '../../util/atomic.js'
import { layout } from '../../sys/paths.js'
import { ulid } from '../../util/ids.js'

const FILE = 'pending-sync.json'

function fileOf(dataDir) {
  return path.join(layout(dataDir).root, FILE)
}

/** 读队列 */
export function readPending(dataDir) {
  const f = fileOf(dataDir)
  if (!statSafe(f)) return { version: 1, items: [] }
  try {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8'))
    return Array.isArray(raw.items) ? raw : { version: 1, items: [] }
  } catch {
    return { version: 1, items: [] }
  }
}

/**
 * 入队一条待同步处置。
 * @param {string} dataDir
 * @param {{kind:'delete'|'withdraw'|'reauthorize', id:string, heads?:Array<{chain_id:string,head_hash:string,count:number}>,
 *          reason?:string, at?:number}} item
 */
export function enqueue(dataDir, item) {
  const q = readPending(dataDir)
  const key = `sync_${ulid().slice(-12).toLowerCase()}`
  const rec = {
    key,
    kind: item.kind,
    id: item.id,
    heads: item.heads ?? [],
    reason: item.reason,
    enqueuedAt: new Date(item.at ?? Date.now()).toISOString(),
    attempts: 0,
  }
  q.items.push(rec)
  ensureDir(path.dirname(fileOf(dataDir)))
  writeJsonAtomic(fileOf(dataDir), q)
  return { ok: true, record: rec, pending: q.items.length }
}

/** 移除（已结算或放弃） */
export function removePending(dataDir, key) {
  const q = readPending(dataDir)
  const before = q.items.length
  q.items = q.items.filter((i) => i.key !== key)
  writeJsonAtomic(fileOf(dataDir), q)
  return { ok: true, removed: before - q.items.length, pending: q.items.length }
}

/**
 * 排空队列：逐条推给协调服务（异步）。
 * @param {string} dataDir
 * @param {{client:object, core:string, boot:string, backup?:string, version?:string, nowMs?:()=>number}} args
 */
export async function drainPending(dataDir, args) {
  const q = readPending(dataDir)
  const settled = []
  const failed = []
  for (const item of q.items) {
    try {
      const out = await args.client.settle({
        key: item.key,
        heads: item.heads,
      })
      settled.push({ key: item.key, id: item.id, revision: out.revision, idempotent: Boolean(out.idempotent) })
      removePending(dataDir, item.key)
    } catch (error) {
      failed.push({ key: item.key, id: item.id, error: error.message, code: error.code ?? null })
    }
  }
  return { ok: failed.length === 0, settled, failed, remaining: readPending(dataDir).items.length }
}

export const __internals = { FILE }
