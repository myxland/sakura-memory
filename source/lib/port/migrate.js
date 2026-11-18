/**
 * 迁移：把数据目录整体搬走，写指针文件，并留下可回溯的记录。
 *
 * 设计依据：v4.0 §10.3（迁移由 CLI 引导：环境变量 > 数据目录内指针 > 默认路径；
 * 迁移后指针写在**旧位置**，避免两者都自认为是权威；`movedAt` 是数据新旧的可靠依据）、
 * §10.7（迁移后必须重跑自检）。
 *
 * 约束：
 * - 目标必须为空目录或不存在；不允许覆盖已有数据。
 * - 迁移是**复制后校验再切换**：先复制、比对哈希，通过后才写指针。
 * - 迁移不改内容（不动事件、账本、库文件）。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ensureDir, dirUsage, statSafe, writeJsonAtomic, listFiles } from '../util/atomic.js'
import { sha256Hex } from '../util/hash.js'
import { layout, locatorPath, readLocator, resolveHome } from '../sys/paths.js'
import { verifyLedger, readLedger } from '../self/ledger.js'
import { scanIntegrity } from '../self/eventlog.js'
import { readPending } from '../freshness/l2/pending.js'
import { readInstance, pidAlive } from '../sys/lock.js'

/** 迁移时跳过的目录（可再生或与迁移无关） */
const SKIP_DIRS = new Set(['backups', 'logs', 'trace'])

function listTree(root, skip = SKIP_DIRS) {
  const out = []
  const walk = (dir, prefix = '') => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (skip.has(e.name)) continue
        walk(abs, rel)
      } else if (e.isFile()) {
        if (e.name === '.writer.lock') continue
        out.push(rel)
      }
    }
  }
  walk(root)
  return out.sort()
}

/**
 * 迁移前检查。
 *
 * §16.5-14/16 的两道闸（D-021）：
 * - 有**未完成处置**（pending_sync 队列非空）→ 拒绝迁移；
 * - 必须**显式确认旧写者已停止**，不能靠心跳过期授予写权；若锁还在且进程仍活 → 拒绝。
 *
 * @param {{from:string, to:string, confirmWriterStopped?:boolean}} opts
 * @returns {{ok:boolean, checks:Array<{name:string, ok:boolean, detail:string}>}}
 */
export function preflightMigration(opts) {
  const checks = []
  const push = (name, ok, detail) => checks.push({ name, ok, detail })
  const src = path.resolve(opts.from)
  const dst = path.resolve(opts.to)

  push('源目录存在', Boolean(statSafe(src)), src)
  push('源不是目标', src !== dst, `${src} vs ${dst}`)
  const dstSt = statSafe(dst)
  const empty = !dstSt || (dstSt.isDirectory() && fs.readdirSync(dst).length === 0)
  push('目标为空或不存在', empty, dstSt ? `已存在（${fs.readdirSync(dst).length} 项）` : '不存在')

  if (statSafe(src)) {
    const L = layout(src)
    const ev = scanIntegrity(L.events)
    push('事件流完整', ev.ok, ev.ok ? `${ev.count} 条` : `缺口 ${ev.gaps.length} / 坏行 ${ev.badLines.length}`)
    const led = verifyLedger(readLedger(L.ledger).entries)
    push('账本可校验', led.ok, led.ok ? `${led.chains.length} 链` : led.errors.slice(0, 2).join('; '))

    // 闸①：未完成的跨系统处置不得被迁移带走
    const pending = readPending(src).items
    push('无未完成处置（pending_sync）', pending.length === 0, pending.length === 0 ? '队列为空' : `${pending.length} 条待同步`)

    // 闸②：旧写者必须显式确认停止；锁在 + 进程活 = 拒绝
    const lockHere = statSafe(L.lock)
    const inst = readInstance(src)
    const alive = inst && inst.host === os.hostname() && Number.isInteger(inst.pid) && pidAlive(inst.pid)
    push(
      '旧写者已显式停止',
      opts.confirmWriterStopped === true,
      opts.confirmWriterStopped === true ? '调用方已确认' : '未确认（不能靠心跳过期授予写权，§16.5-14）',
    )
    push('无活跃写者', !(lockHere && alive), lockHere ? (alive ? `进程 ${inst?.pid} 仍存活` : '锁残留但进程已退出（可回收）') : '无锁')
  }
  return { ok: checks.every((c) => c.ok), checks }
}

/**
 * 执行迁移（复制 + 校验 + 写指针）。
 * @param {{from:string, to:string, nowMs?:number, writeLocator?:boolean}} opts
 */
export function migrateDataDir(opts) {
  const pre = preflightMigration(opts)
  if (!pre.ok) return { ok: false, stage: 'preflight', checks: pre.checks, error: '预检未通过' }
  const from = path.resolve(opts.from)
  const to = path.resolve(opts.to)
  const now = opts.nowMs ?? Date.now()

  ensureDir(to)
  const files = listTree(from)
  const copied = []
  try {
    for (const rel of files) {
      const src = path.join(from, rel)
      const dst = path.join(to, rel)
      ensureDir(path.dirname(dst))
      fs.copyFileSync(src, dst)
      copied.push(rel)
    }
  } catch (error) {
    return { ok: false, stage: 'copy', checks: pre.checks, error: `复制失败：${error.message}` }
  }

  // 逐文件哈希比对（大小 + 内容）
  const mismatches = []
  for (const rel of copied) {
    const a = path.join(from, rel)
    const b = path.join(to, rel)
    const ha = sha256Hex(fs.readFileSync(a))
    const hb = sha256Hex(fs.readFileSync(b))
    if (ha !== hb) mismatches.push(rel)
  }
  if (mismatches.length > 0) {
    return { ok: false, stage: 'verify', checks: pre.checks, error: `校验失败：${mismatches.slice(0, 3).join(',')}` }
  }

  const pointer = opts.writeLocator === false
    ? null
    : writeJsonAtomic(locatorPath(), {
        root: to,
        movedAt: new Date(now).toISOString(),
        from,
        files: copied.length,
        usage: dirUsage(to),
      })

  return {
    ok: true,
    stage: 'done',
    from,
    to,
    movedAt: new Date(now).toISOString(),
    copied: copied.length,
    verified: true,
    locator: locatorPath(),
    pointer,
    checks: pre.checks,
    note: '源目录未删除；确认新位置自检通过后再手动清理（§10.3）',
  }
}

/**
 * 指针校验：指针存在且指向的目录确实存在；可指定「预期目录」用于自检。
 * @param {Record<string,string|undefined>} [env]
 * @param {{expectDir?:string}} [opts]
 * @returns {{ok:boolean, locator:string, root:string|null, source:string, detail:string}}
 */
export function verifyPointer(env = process.env, opts = {}) {
  const resolved = resolveHome({ env })
  const loc = readLocator()
  const expect = opts.expectDir ? path.resolve(opts.expectDir) : null
  if (resolved.source === 'env') {
    const ok = Boolean(statSafe(resolved.dir)) && (!expect || path.resolve(resolved.dir) === expect)
    return { ok, locator: locatorPath(), root: resolved.dir, source: 'env', detail: '由环境变量指定' }
  }
  if (resolved.source === 'locator') {
    const ok = Boolean(statSafe(resolved.dir)) && (!expect || path.resolve(resolved.dir) === expect)
    return {
      ok,
      locator: locatorPath(),
      root: resolved.dir,
      source: 'locator',
      detail: ok ? `指针指向 ${resolved.dir}` : `指针指向 ${resolved.dir}，与被检查目录${expect ? ` ${expect}` : ''}不一致或目录缺失`,
    }
  }
  if (loc && !statSafe(loc.root)) {
    return { ok: false, locator: locatorPath(), root: loc.root, source: 'locator', detail: '指针存在但目录缺失：应回到旧位置或修正指针' }
  }
  // 无指针文件：属正常情形（未迁移过）。只有当指针存在却指向坏目录时才算问题。
  const sameAsDefault = expect ? path.resolve(resolved.dir) === expect : false
  return {
    ok: true,
    locator: locatorPath(),
    root: resolved.dir,
    source: resolved.source,
    detail: sameAsDefault ? '使用默认位置（与被检查目录一致）' : '未配置指针（按显式路径运行，属正常）',
  }
}

/** 清理旧目录（仅在明确确认后调用） */
export function removeOldDir(oldDir) {
  const p = path.resolve(oldDir)
  const st = statSafe(p)
  if (!st || !st.isDirectory()) return { ok: false, error: '目录不存在' }
  try {
    fs.rmSync(p, { recursive: true, force: true })
    return { ok: true, removed: p }
  } catch (error) {
    return { ok: false, error: error.message }
  }
}
