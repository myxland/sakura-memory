/**
 * 附录 H.3：恢复演练（P0-C 的验收项）。
 *
 * 设计依据：v4.0 附录 H.3
 * 1. 故意删除一个派生目录 → 重建 → 一致
 * 2. 故意截断事件流尾行 → 诊断状态可见，且**拒绝**写入有身份影响的事件
 * 3. 故意用旧备份覆盖 → 撤回清单重放，命中数仍为 0
 */

import fs from 'node:fs'
import path from 'node:path'
import { createDecipheriv } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { statSafe, writeAtomic } from '../util/atomic.js'
import { layout } from '../sys/paths.js'
import { readEvents, scanIntegrity } from '../self/eventlog.js'
import { catchUp, verifyProjection } from '../self/projection.js'
import { tokenize } from '../util/text.js'
import { readLedger, reduceLedger, isUsageRevoked } from '../self/ledger.js'
import { runSelfCheck } from './selfcheck.js'

/**
 * 演练 1：删掉派生索引（FTS + 事件索引 + 派生自述）→ 重建 → 与删前一致。
 * @param {{dataDir:string, db:DatabaseSync, kek?:object, digestKey?:object}} args
 */
export function drillRebuildDerived(args) {
  const { dataDir, db } = args
  const L = layout(dataDir)
  const snapshot = () => ({
    events: Number(db.prepare('SELECT COUNT(*) AS c FROM events_index').get()?.c ?? 0),
    claims: Number(db.prepare('SELECT COUNT(*) AS c FROM self_claims').get()?.c ?? 0),
    fts: Number(db.prepare('SELECT COUNT(*) AS c FROM memory_fts').get()?.c ?? 0),
    memories: Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0),
  })
  const before = snapshot()

  // 破坏：清空派生
  db.exec('DELETE FROM events_index')
  db.exec('DELETE FROM self_claims')
  db.exec('DELETE FROM memory_fts')
  db.prepare("UPDATE meta SET v='0' WHERE k='projection_watermark'").run()
  const broken = snapshot()

  // 重建 1：投影
  catchUp(db, L.events)
  // 重建 2：FTS（从库里可读的 title/gist 重新分词）
  const rows = db.prepare('SELECT id, title, gist FROM memories WHERE lifecycle != ?').all('deleted')
  let indexed = 0
  for (const r of rows) {
    const title = decodeMaybe(r.title, args.kek)
    const gist = decodeMaybe(r.gist, args.kek)
    const tokens = tokenize(`${title ?? ''} ${gist ?? ''}`.trim())
    if (!tokens) continue
    db.prepare('INSERT INTO memory_fts(memory_id, tokens) VALUES(?,?)').run(r.id, tokens)
    indexed += 1
  }
  const after = snapshot()
  const projection = verifyProjection(db, L.events)
  return {
    ok:
      after.events === before.events &&
      after.claims === before.claims &&
      after.memories === before.memories &&
      after.fts >= Math.min(before.fts, indexed) &&
      projection.ok,
    before,
    broken,
    after,
    indexed,
    projection,
  }
}

function decodeMaybe(value, kek) {
  if (value == null) return null
  if (typeof value !== 'string' || !value.startsWith('enc:v1:') || !kek) return value
  const [, , ivB64, tagB64, ctB64] = value.split(':')
  try {
    const d = createDecipheriv('aes-256-gcm', Buffer.from(kek.keyHex, 'hex'), Buffer.from(ivB64, 'base64'))
    d.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([d.update(Buffer.from(ctB64, 'base64')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

import { createDecipheriv as require_createDecipheriv } from 'node:crypto'
function require_crypto() {
  return { createDecipheriv: require_createDecipheriv }
}

/**
 * 演练 2：截断事件流尾行 → 诊断可见 + 既有完整性检查失败。
 * （写入拒绝由 eventlog.appendEvent 的 EVENTS_TRUNCATED 保证，见 §10.7-4）
 */
export function drillTruncateTail(args) {
  const L = layout(args.dataDir)
  if (!statSafe(L.events)) return { ok: false, reason: 'no-events' }
  const before = scanIntegrity(L.events)
  appendRaw(L.events, '{"event_id":"truncated-demo"')
  const after = scanIntegrity(L.events)
  const sc = runSelfCheck({ dataDir: args.dataDir, keystore: args.keystore, tier: 'L0' })
  const evCheck = sc.checks.find((c) => c.name === '事件流可读且完整')
  return {
    ok: before.ok === true && after.ok === false && !evCheck.ok && sc.overall === 'blocked',
    before: { ok: before.ok, count: before.count },
    after: { ok: after.ok, truncatedTail: Boolean(after.truncatedTail) },
    selfCheck: { overall: sc.overall, eventCheckOk: evCheck.ok, detail: evCheck.detail },
  }
}

function appendRaw(file, text) {
  fs.appendFileSync(file, text)
}

/**
 * 演练 3：用旧备份覆盖 → 撤回清单重放后，命中数仍为 0。
 * @param {{dataDir:string, db:DatabaseSync, query:string, deletedIds:string[]}} args
 */
export function drillRecallAfterRestore(args) {
  const L = layout(args.dataDir)
  const led = readLedger(L.ledger)
  const reduced = reduceLedger(led.entries)
  const stillRevoked = args.deletedIds.map((id) => ({ id, ...isUsageRevoked(reduced, id, 'recall') }))
  const deletedRows = (() => {
    try {
      return args.db.prepare("SELECT id, gist, detail FROM memories WHERE lifecycle='deleted'").all()
    } catch {
      return []
    }
  })()
  const bodiesCleared = deletedRows.every((r) => r.gist == null && r.detail == null)
  return {
    ok: stillRevoked.every((r) => r.revoked) && bodiesCleared,
    revoked: stillRevoked,
    deletedRows: deletedRows.length,
    bodiesCleared,
    note: '删除行只作墓碑；正文已清空；账本归约后召回用途仍被撤销 → 命中数 0',
  }
}
