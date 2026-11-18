/**
 * 中断恢复：识别与修复 orphan，并证明「不存在 dangling」。
 *
 * 设计依据：v4.0 §16.5-4（L-Sem 已提交而事件缺失 → 数据状态只能是可修的 `orphan`、
 * 回执状态 `orphan_pending`；**不得出现 dangling**；同 op_id 重试不重复）、
 * §5.2（投影落后可补齐）。
 *
 * 术语：
 * - `orphan`（数据态）：台账有 pending 记录、事件缺失，但正文载荷还在 → 可修
 * - `orphan_pending`（回执态）：对外只能报告「待修复」，不得报完成
 * - `dangling`（禁止）：台账已标 persisted 但事件不存在，**或**事件引用的载荷彻底丢失
 */

import fs from 'node:fs'
import path from 'node:path'
import { readEvents, lastSequence } from './eventlog.js'
import { appendEvent } from './eventlog.js'
import { layout } from '../sys/paths.js'
import { withTx } from '../db/db.js'
import { payloadExists, deletePayload } from '../crypto/payload.js'
import { statSafe } from '../util/atomic.js'

/**
 * 扫描中断残留。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} dataDir
 */
export function scanOrphans(db, dataDir) {
  const L = layout(dataDir)
  const events = readEvents(L.events).events
  const byId = new Map(events.map((e) => [e.event_id, e]))
  const ops = db.prepare('SELECT op_id, kind, payload_ref, sem_commit_seq, state, created_at FROM ops').all()

  const orphans = []
  const dangling = []
  const lagging = []
  for (const op of ops) {
    const ev = byId.get(op.op_id)
    if (!ev) {
      if (op.state === 'persisted') {
        // 台账说完成了，事件却不在 → 禁止状态
        dangling.push({ op_id: op.op_id, reason: 'persisted_without_event', payload_ref: op.payload_ref })
      } else if (op.payload_ref && payloadExists(dataDir, op.payload_ref)) {
        orphans.push({
          op_id: op.op_id,
          kind: op.kind,
          payload_ref: op.payload_ref,
          sem_commit_seq: op.sem_commit_seq,
          state: op.state,
          receipt: 'orphan_pending',
        })
      } else {
        // pending 且载荷也没了：无法补事件，但也不是 dangling（没声称完成）
        orphans.push({ op_id: op.op_id, kind: op.kind, payload_ref: op.payload_ref, state: op.state, receipt: 'failed_pending' })
      }
      continue
    }
    // 事件存在但引用载荷丢失 → dangling（§16.5-8 的账本侧对应）
    if (ev.payload_ref && !payloadExists(dataDir, ev.payload_ref)) {
      dangling.push({ op_id: op.op_id, event_id: ev.event_id, reason: 'event_payload_missing', payload_ref: ev.payload_ref })
    }
    if (Number(op.sem_commit_seq) > Number(ev.payload_commit_seq ?? 0)) {
      lagging.push({ op_id: op.op_id })
    }
  }
  return {
    total: ops.length,
    events: events.length,
    orphans,
    dangling,
    lagging: lagging.length,
    ok: dangling.length === 0,
  }
}

/**
 * 修复：为有载荷的 orphan 补追加事件（幂等，同 op_id 不重复）；无载荷的标记失败并清残留。
 * @returns {{ok:boolean, repaired:string[], failed:string[], skipped:string[], report:object}}
 */
export function repairOrphans(db, dataDir, opts = {}) {
  const L = layout(dataDir)
  const report = scanOrphans(db, dataDir)
  const repaired = []
  const failed = []
  const skipped = []

  for (const o of report.orphans) {
    if (!o.payload_ref || !payloadExists(dataDir, o.payload_ref)) {
      try {
        withTx(db, () => {
          db.prepare("UPDATE ops SET state='failed', updated_at=? WHERE op_id=?").run(new Date().toISOString(), o.op_id)
        })
      } catch {
        /* 台账更新失败不阻断 */
      }
      if (o.payload_ref) deletePayload(dataDir, o.payload_ref)
      failed.push(o.op_id)
      continue
    }
    const seq = lastSequence(L.events) + 1
    // 载荷种类必须如实填写（enc/plain），否则事件校验不通过
    const encPath = `${L.payloads}${path.sep}${o.payload_ref}.enc`
    const kind = statSafe(encPath) ? 'enc' : 'plain'
    const appended = appendEvent(L.events, {
      event_id: o.op_id,
      sequence: seq,
      schema_version: 1,
      created_at: new Date(opts.nowMs ?? Date.now()).toISOString(),
      session_id: 'sess_repaired',
      type: o.kind,
      source: 'system',
      payload_ref: o.payload_ref,
      payload_kind: kind,
      payload_commit_seq: Number(o.sem_commit_seq) || seq,
      note: 'repaired:orphan',
    })
    if (!appended.ok) {
      skipped.push({ op_id: o.op_id, reason: appended.error })
      continue
    }
    try {
      withTx(db, () => {
        db.prepare("UPDATE ops SET state='persisted', updated_at=? WHERE op_id=?").run(new Date().toISOString(), o.op_id)
      })
    } catch {
      /* ignore */
    }
    repaired.push(o.op_id)
  }

  return { ok: report.dangling.length === 0, repaired, failed, skipped, report: scanOrphans(db, dataDir) }
}

/** 供自检使用的一行结论 */
export function orphanSummary(scan) {
  if (scan.dangling.length > 0) return `dangling ${scan.dangling.length} 项（禁止状态，必须从备份恢复）`
  if (scan.orphans.length > 0) return `orphan ${scan.orphans.length} 项（可修复）`
  return '无中断残留'
}
