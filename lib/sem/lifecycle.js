/**
 * 生命周期与维护方法：query / correct / forget / restore / consolidate / maintain。
 *
 * 设计依据：v4.0 §4.8（redact 五态→七态映射）、§5.9（三轴矩阵；任何状态可隐私删除；
 * correct 必须原子；deleted 不可恢复）、§5.7（淡忘/撤回/物理删除三态）、
 * §9.1.1（memory.maintain 只做调度：不改强度、不重写证据、不把自动召回当强化）、
 * §10.5（派生损坏与代际令牌）。
 *
 * 约束：
 * - `correct` 必须在同一事务里完成「旧条 superseded + 新条 current」，否则拒绝。
 * - `restore` 单次 ≤3 条，必须写审计；`deleted` 一律拒绝。
 * - `maintain` 必须由调用方给 nowMs（禁止读墙钟）。
 */

import { withTx, getMeta, setMeta, nextSemCommitSeq } from '../db/db.js'
import { LIFECYCLE, REVIEW, EPISTEMIC, applyOp, correctPair, recallability } from '../self/state.js'
import { appendLedgerEntry } from '../self/ledger.js'
import { layout } from '../sys/paths.js'
import { ulid } from '../util/ids.js'
import { canonicalHash } from '../util/hash.js'
import { clipText, matchExpression, tokenize, looksSensitive } from '../util/text.js'
import { LIFECYCLE as LC } from '../constants.js'
import { MindError } from '../errors.js'

const MAX_RESTORE = 3

function rowToState(row) {
  return { lifecycle: row.lifecycle, review: row.review, epistemic: row.epistemic_axis }
}

function writeEvent(db, memoryId, kind, from, to, actor, note, at) {
  db.prepare(
    'INSERT INTO memory_events(id, memory_id, at, kind, from_state, to_state, actor, note) VALUES(?,?,?,?,?,?,?,?)',
  ).run(ulid(), memoryId, at, kind, from ?? null, to ?? null, actor ?? 'system', note ?? null)
}

/**
 * 查询（含归档；支持 FTS 文本检索）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{type?:string, lifecycle?:string, review?:string, axis?:string, factKey?:string,
 *          text?:string, from?:string, to?:string, limit?:number, offset?:number,
 *          includeDeleted?:boolean, owner?:string}} [filter]
 */
export function query(db, filter = {}) {
  const where = []
  const whereParams = [] // 只放 WHERE 的绑定（不含 FTS 表达式与分页）
  const push = (clause, value) => {
    where.push(clause)
    whereParams.push(value)
  }
  if (filter.owner) push('m.owner_id = ?', filter.owner)
  if (filter.type) push('m.memory_type = ?', filter.type)
  if (filter.lifecycle) push('m.lifecycle = ?', filter.lifecycle)
  if (filter.review) push('m.review = ?', filter.review)
  if (filter.axis) push('m.epistemic_axis = ?', filter.axis)
  if (filter.factKey) push('m.fact_key = ?', filter.factKey)
  if (filter.from) push('m.created_at >= ?', filter.from)
  if (filter.to) push('m.created_at <= ?', filter.to)
  if (!filter.includeDeleted) where.push("m.lifecycle != 'deleted'")

  const limit = Math.min(Math.max(1, filter.limit ?? 50), 500)
  const offset = Math.max(0, filter.offset ?? 0)
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  let items
  if (filter.text) {
    const expr = matchExpression(filter.text)
    if (!expr) return { items: [], total: 0, page: { limit, offset } }
    const sql = `SELECT m.* FROM memory_fts f JOIN memories m ON m.id = f.memory_id
                 WHERE memory_fts MATCH ? ${where.length ? 'AND ' + where.join(' AND ') : ''}
                 ORDER BY m.created_at DESC LIMIT ? OFFSET ?`
    items = db.prepare(sql).all(expr, ...whereParams, limit, offset)
  } else {
    const sql = `SELECT m.* FROM memories m ${whereSql} ORDER BY m.created_at DESC LIMIT ? OFFSET ?`
    items = db.prepare(sql).all(...whereParams, limit, offset)
  }

  // 计数只带 WHERE 条件（不含 FTS 表达式与分页参数），否则参数错位
  const countSql = `SELECT COUNT(*) AS c FROM memories m ${whereSql}`
  const total = Number(db.prepare(countSql).get(...whereParams)?.c ?? 0)
  return { items, total, page: { limit, offset } }
}

/**
 * 纠正：旧条 superseded + 新条 current（同一事务）。
 * @returns {{ok:true, newId:string, oldId:string, status:'superseded'} | {ok:false, code:string, reason:string}}
 */
export function correct(db, args = {}) {
  const { oldId, text } = args
  if (!oldId || !text) return { ok: false, code: 'VALIDATION_ERROR', reason: '需要 oldId 与 text' }
  if (!Array.isArray(args.evidence) || args.evidence.length === 0) {
    return { ok: false, code: 'VALIDATION_ERROR', reason: '纠正必须给证据（§5.4）' }
  }
  const old = db.prepare('SELECT * FROM memories WHERE id = ?').get(oldId)
  if (!old) return { ok: false, code: 'NOT_FOUND', reason: '无此记忆' }
  const pair = correctPair(rowToState(old))
  if (!pair.ok) return { ok: false, code: pair.code, reason: pair.reason }

  const newId = ulid()
  const now = new Date(args.nowMs ?? Date.now()).toISOString()
  try {
    withTx(db, () => {
      const seq = nextSemCommitSeq(db)
      db.prepare("UPDATE memories SET epistemic_axis = 'superseded' WHERE id = ?").run(oldId)
      db.prepare(
        `INSERT INTO memories(id, owner_id, scope_type, scope_id, memory_type, title, gist, detail, quote,
          origin, epistemic_status, confidence, importance, s_strength, memory_strength, half_life_days,
          fact_key, value, sensitivity, cloud_policy, lifecycle, review, epistemic_axis,
          created_at, last_reinforced_at, content_hash, commit_seq, supersedes_id)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        newId, old.owner_id, old.scope_type, old.scope_id, old.memory_type, null,
        clipText(text, 200), clipText(text, 2000), null,
        'inferred', 'observed', 0.6, old.importance, 1, 1, old.half_life_days,
        old.fact_key, args.value ?? old.value, old.sensitivity, old.cloud_policy,
        'active', 'none', 'current', now, now, canonicalHash({ text: text.trim() }), seq, oldId,
      )
      writeEvent(db, oldId, 'supersede', old.epistemic_axis, 'superseded', args.actor ?? 'user', 'correct', now)
      writeEvent(db, newId, 'correct', null, 'current', args.actor ?? 'user', `supersedes:${oldId}`, now)
      const tokens = tokenize(clipText(text, 2000))
      if (tokens) db.prepare('INSERT INTO memory_fts(memory_id, tokens) VALUES(?,?)').run(newId, tokens)
      db.prepare('DELETE FROM memory_fts WHERE memory_id = ?').run(oldId)
    })
  } catch (error) {
    return { ok: false, code: 'DATABASE_BUSY', reason: `纠正失败：${error.message}` }
  }
  return { ok: true, newId, oldId, status: 'superseded' }
}

/**
 * 忘记：七态结果（§5.9 接口结果表）。
 * @param {{id:string, hard?:boolean, action?:'archive'|'withdraw'|'quarantine'|'delete',
 *          reason?:string, actor?:string, chainId?:string}} args
 */
export function forget(db, args = {}) {
  const { id } = args
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id)
  if (!row) return { ok: false, outcome: 'not_found', detail: '无此记忆' }
  if (row.lifecycle === 'deleted') return { ok: false, outcome: 'not_found', detail: '已是删除终态（幂等）' }
  const op = args.action ?? (args.hard ? 'delete' : 'archive')
  const res = applyOp(rowToState(row), op)
  if (!res.ok) {
    return { ok: false, outcome: op === 'delete' ? 'blocked' : 'blocked', detail: res.reason }
  }
  const now = new Date(args.nowMs ?? Date.now()).toISOString()
  try {
    withTx(db, () => {
      db.prepare('UPDATE memories SET lifecycle = ? WHERE id = ?').run(res.state.lifecycle, id)
      writeEvent(db, id, op, row.lifecycle, res.state.lifecycle, args.actor ?? 'user', args.reason ?? null, now)
      if (res.state.lifecycle === 'deleted') {
        db.prepare('UPDATE memories SET title=NULL, gist=NULL, detail=NULL, quote=NULL WHERE id = ?').run(id)
        db.prepare('DELETE FROM memory_fts WHERE memory_id = ?').run(id)
      }
      if (res.state.lifecycle !== 'active' && res.state.lifecycle !== 'dormant') db.prepare('DELETE FROM memory_vectors WHERE memory_id = ?').run(id)
    })
  } catch (error) {
    return { ok: false, outcome: 'failed', detail: error.message }
  }
  if (res.state.lifecycle === 'deleted') {
    const led = appendLedgerEntry(layout(args.dataDir ?? '.').ledger, {
      chainId: args.chainId ?? 'c_local',
      action: 'delete',
      id,
      domain: 'sem',
      scope: 'all',
      reason: args.reason,
      actor: args.actor ?? 'user',
    })
    if (!led.ok) return { ok: false, outcome: 'failed', detail: `账本写入失败：${led.error}` }
    return { ok: true, outcome: 'deleted' }
  }
  if (res.state.lifecycle === 'withdrawn') return { ok: true, outcome: 'withdrawn' }
  if (res.state.lifecycle === 'archived') return { ok: true, outcome: 'archived' }
  return { ok: true, outcome: res.state.lifecycle }
}

/**
 * 再授权：只解除**显式引用**的那些撤回（§5.10；§16.5-3）。
 * 不新建授权、不靠时间推断；未引用的撤回继续生效。
 * @param {{id:string, revokeEventIds:string[], dataDir:string, chainId?:string,
 *          actor?:string, nowMs?:number}} args
 */
export function reauthorize(db, args = {}) {
  const { id } = args
  const revokeIds = Array.isArray(args.revokeEventIds) ? args.revokeEventIds : []
  if (!id) return { ok: false, outcome: 'validation', detail: '缺少 id' }
  if (revokeIds.length === 0) {
    return { ok: false, outcome: 'blocked', detail: '再授权必须引用被解除的撤回事件（不得凭空授权）' }
  }
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id)
  if (!row) return { ok: false, outcome: 'not_found', detail: '无此记忆' }
  if (row.lifecycle === 'deleted') return { ok: false, outcome: 'blocked', detail: 'deleted 不可恢复' }

  const led = appendLedgerEntry(layout(args.dataDir).ledger, {
    chainId: args.chainId ?? 'c_local',
    action: 'reauthorize',
    id,
    domain: 'sem',
    causalRefs: revokeIds,
    actor: args.actor ?? 'user',
    at: new Date(args.nowMs ?? Date.now()).toISOString(),
  })
  if (!led.ok) return { ok: false, outcome: 'failed', detail: `账本写入失败：${led.error}` }

  try {
    withTx(db, () => {
      // §5.9：再授权只解除被引用的约束，**不得**一律恢复成 active；
      // 回到「撤回前的 L 轴」（可能是 archived/dormant），没有记录时才回落到 active。
      const target = row.lifecycle_before ?? 'active'
      if (row.lifecycle === 'withdrawn') {
        db.prepare('UPDATE memories SET lifecycle = ?, lifecycle_before = NULL WHERE id = ?').run(target, id)
      }
      writeEvent(db, id, 'reauthorize', row.lifecycle, target, args.actor ?? 'user', `lifts:${revokeIds.join(',')}`, new Date(args.nowMs ?? Date.now()).toISOString())
    })
  } catch (error) {
    return { ok: false, outcome: 'failed', detail: error.message }
  }
  return { ok: true, outcome: row.lifecycle === 'withdrawn' ? (row.lifecycle_before ?? 'active') : row.lifecycle, ledgerEventId: led.entry.event_id }
}

/**
 * 撤回：写账本 revoke（带 scope），并把 L 轴转 withdrawn。
 */
export function withdraw(db, args = {}) {
  const { id } = args
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id)
  if (!row) return { ok: false, outcome: 'not_found', detail: '无此记忆' }
  if (row.lifecycle === 'deleted') return { ok: false, outcome: 'not_found', detail: '已删除' }
  const scopes = args.scopes ?? ['recall', 'assemble', 'export']
  const led = appendLedgerEntry(layout(args.dataDir).ledger, {
    chainId: args.chainId ?? 'c_local',
    action: 'revoke',
    id,
    domain: 'sem',
    scope: scopes,
    reason: args.reason,
    actor: args.actor ?? 'user',
    at: new Date(args.nowMs ?? Date.now()).toISOString(),
  })
  if (!led.ok) return { ok: false, outcome: 'failed', detail: `账本写入失败：${led.error}` }
  try {
    withTx(db, () => {
      // §5.9：撤回要**持久保存撤回前的生命周期**，不能只留一个 withdrawn 标记（D-033）
      const before = row.lifecycle === 'withdrawn' ? row.lifecycle_before ?? null : row.lifecycle
      db.prepare("UPDATE memories SET lifecycle='withdrawn', lifecycle_before = ? WHERE id = ?").run(before, id)
      writeEvent(db, id, 'withdraw', row.lifecycle, 'withdrawn', args.actor ?? 'user', args.reason ?? null, new Date(args.nowMs ?? Date.now()).toISOString())
      db.prepare('DELETE FROM memory_vectors WHERE memory_id = ?').run(id)
    })
  } catch (error) {
    return { ok: false, outcome: 'failed', detail: error.message }
  }
  return { ok: true, outcome: 'withdrawn', eventId: led.entry.event_id, scopes }
}

/**
 * 恢复：单次 ≤3 条；deleted 一律拒绝；写审计。
 * @returns {{ok:boolean, restored:string[], skipped:Array<{id:string,reason:string}>, outcome:string}}
 */
export function restore(db, args = {}) {
  const ids = Array.isArray(args.ids) ? args.ids : []
  if (ids.length === 0) return { ok: false, restored: [], skipped: [], outcome: 'validation' }
  if (ids.length > MAX_RESTORE) {
    return { ok: false, restored: [], skipped: ids.map((id) => ({ id, reason: `单次最多 ${MAX_RESTORE} 条` })), outcome: 'validation' }
  }
  const now = new Date(args.nowMs ?? Date.now()).toISOString()
  const restored = []
  const skipped = []
  for (const id of ids) {
    const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id)
    if (!row) {
      skipped.push({ id, reason: 'not_found' })
      continue
    }
    const res = applyOp(rowToState(row), 'restore')
    if (!res.ok) {
      skipped.push({ id, reason: res.reason })
      continue
    }
    try {
      withTx(db, () => {
        db.prepare("UPDATE memories SET lifecycle = 'active' WHERE id = ?").run(id)
        writeEvent(db, id, 'restore', row.lifecycle, 'active', args.actor ?? 'user', 'restore', now)
        db.prepare('INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version) VALUES(?,?,?,?,?,?,?)').run(
          ulid(), now, args.actor ?? 'user', 'restore', id, null, null,
        )
      })
      restored.push(id)
    } catch (error) {
      skipped.push({ id, reason: `failed:${error.message}` })
    }
  }
  return { ok: restored.length > 0, restored, skipped, outcome: restored.length ? 'restored' : 'blocked' }
}

/**
 * 巩固（三作业；上限按 §5.5 常量）。诚实说明：replay 只做「episodic→semantic」的索引级提升，
 * 不做 LLM 摘要（无模型时不得伪造）。
 */
export function consolidate(db, args = {}) {
  const kind = args.kind ?? 'micro'
  const limits = { micro: 30, replay: 60, schema: 20 }
  if (!limits[kind]) return { ok: false, processed: 0, skipped: 0, published: 0, reason: 'unknown kind' }
  const now = new Date(args.nowMs ?? Date.now()).toISOString()
  let processed = 0
  let published = 0
  withTx(db, () => {
    if (kind === 'micro') {
      const rows = db.prepare(
        "SELECT id, detail, gist FROM memories WHERE lifecycle='active' AND gist IS NULL AND detail IS NOT NULL LIMIT ?",
      ).all(limits.micro)
      for (const r of rows) {
        db.prepare('UPDATE memories SET gist = ? WHERE id = ?').run(clipText(String(r.detail), 120), r.id)
        processed += 1
        published += 1
      }
    } else if (kind === 'replay') {
      const rows = db.prepare(
        "SELECT id FROM memories WHERE lifecycle='active' AND memory_type='episodic' AND s_strength >= 3 LIMIT ?",
      ).all(limits.replay)
      for (const r of rows) {
        db.prepare("UPDATE memories SET memory_type='semantic' WHERE id = ?").run(r.id)
        processed += 1
        published += 1
      }
    } else {
      // schema：统计重复模式（只报告，不自动升级，避免伪造）
      const row = db.prepare('SELECT COUNT(*) AS c FROM memories WHERE lifecycle=\'active\' AND fact_key IS NOT NULL').get()
      processed = Number(row?.c ?? 0)
      published = 0
    }
    writeEvent(db, 'consolidate', kind, null, null, 'system', `processed=${processed}`, now)
  })
  return { ok: true, kind, processed, skipped: 0, published, at: now }
}

/**
 * 维护：只做调度（生命周期转换），不改强度、不重写证据（§9.1.1）。
 * @param {{nowMs:number, dataDir?:string}} args
 */
export function maintain(db, args = {}) {
  if (!Number.isSafeInteger(args.nowMs)) {
    throw new MindError('VALIDATION_ERROR', 'MISSING_FIELD', { message: 'maintain 必须给 nowMs（禁止读墙钟）' })
  }
  const now = args.nowMs
  const nowIso = new Date(now).toISOString()
  const checkedRows = db.prepare("SELECT id, lifecycle, created_at, last_user_accessed_at, last_reinforced_at FROM memories WHERE lifecycle IN ('active','dormant')").all()
  const transitioned = { dormant: [], archived: [] }
  const degraded = []

  withTx(db, () => {
    for (const r of checkedRows) {
      const anchor = Math.max(
        Date.parse(r.created_at) || 0,
        Date.parse(r.last_user_accessed_at || '') || 0,
        Date.parse(r.last_reinforced_at || '') || 0,
      )
      const days = (now - anchor) / 86_400_000
      if (days < 0) {
        degraded.push(`clock_skew:${r.id}`)
        continue
      }
      if (r.lifecycle === 'active' && days >= LC.dormantAfterDays) {
        db.prepare("UPDATE memories SET lifecycle='dormant' WHERE id = ?").run(r.id)
        writeEvent(db, r.id, 'dormant', 'active', 'dormant', 'system', `idle ${Math.floor(days)}d`, nowIso)
        transitioned.dormant.push(r.id)
      } else if (r.lifecycle === 'dormant' && days >= LC.dormantAfterDays + LC.archivedAfterDaysExtra) {
        db.prepare("UPDATE memories SET lifecycle='archived' WHERE id = ?").run(r.id)
        writeEvent(db, r.id, 'archive', 'dormant', 'archived', 'system', `idle ${Math.floor(days)}d`, nowIso)
        transitioned.archived.push(r.id)
      }
    }
    setMeta(db, 'maintain_at', nowIso)
  })

  const missingVectors = Number(db.prepare('SELECT COUNT(*) AS c FROM memories WHERE lifecycle=\'active\'').get()?.c ?? 0) -
    Number(db.prepare('SELECT COUNT(*) AS c FROM memory_vectors').get()?.c ?? 0)

  return {
    at: nowIso,
    nowMs: now,
    checked: checkedRows.length,
    transitioned,
    embeddingsMissing: Math.max(0, missingVectors),
    ok: degraded.length === 0,
    degraded,
  }
}

export const __internals = { rowToState, MAX_RESTORE }
