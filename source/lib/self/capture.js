/**
 * 唯一写入口：prepare / commit 两阶段（可在任意边界崩溃）。
 *
 * 设计依据：v4.0 §5.2（候选 → L-Sem 提交 → 事件追加 → 投影；每步可崩溃）、
 * §5.3（模型只能提交 utterance / evidence_link）、§5.4（判断类必须带证据）、
 * §16.5-4（L-Sem 已提交而事件缺失 → 只能 orphan，不得 dangling；同 op_id 重试不重复）。
 *
 * 两阶段的语义：
 * - `prepareWrite`：校验 + 写正文载荷 + **落 pending 操作台账**（此时崩溃 → 可修的 orphan）
 * - `commitWrite`：追加事件（真源）+ 把台账转 persisted（此时崩溃 → 投影落后，可补齐）
 *
 * 偏离（DEVIATIONS D-007）：`payload_commit_seq` 与 L-Sem 共用一个单调计数器。
 */

import path from 'node:path'
import { appendEvent, lastSequence } from './eventlog.js'
import { writePayload } from '../crypto/payload.js'
import { nextSemCommitSeq, withTx, setMeta } from '../db/db.js'
import { layout } from '../sys/paths.js'
import { ulid } from '../util/ids.js'

/** 模型可提交的事件类型（§5.3） */
export const MODEL_TYPES = Object.freeze(['utterance', 'evidence_link', 'revise', 'refusal', 'scar_candidate', 'rule_proposed'])
/** 系统专用（不得由模型提交） */
export const SYSTEM_TYPES = Object.freeze(['user_correction', 'system_audit'])

const VERDICTS = new Set(['confirmed', 'refuted', 'refined'])

/** 结构校验（写盘前）。返回错误原因或 null。 */
export function checkSubmission(input) {
  if (!MODEL_TYPES.includes(input.type) && !SYSTEM_TYPES.includes(input.type)) {
    return `不允许写入的事件类型 ${input.type}（stance 等派生实体不得直接提交，§5.3）`
  }
  switch (input.type) {
    case 'utterance':
      if (!input.text && !input.payloadRef) return 'utterance 必须带正文（她自己的话）'
      return null
    case 'evidence_link':
      if (!Array.isArray(input.refs) || input.refs.length === 0) return 'evidence_link 必须带 refs'
      return null
    case 'revise':
      if (!Array.isArray(input.refs) || input.refs.length === 0) return 'revise 必须指回原判断（refs，§5.4）'
      if (!VERDICTS.has(input.verdict)) return 'revise 必须给 verdict（confirmed/refuted/refined）'
      return null
    case 'refusal':
      if (!input.requestRef) return 'refusal 必须关联一次真实请求（requestRef，§5.4）'
      if (!input.text) return 'refusal 必须给出拒绝的话'
      return null
    case 'scar_candidate':
      if (!Array.isArray(input.refs) || input.refs.length === 0) return 'scar_candidate 必须有触发事件引用'
      if (!input.text) return 'scar_candidate 必须说明影响'
      return null
    case 'rule_proposed':
      if (!input.text) return 'rule_proposed 必须给出规则内容'
      if (!input.scope) return 'rule_proposed 必须给出适用范围（§5.4）'
      return null
    default:
      return null
  }
}

function buildNote(input) {
  const parts = []
  if (input.requestRef) parts.push(`request:${input.requestRef}`)
  if (input.scope) parts.push(`scope:${input.scope}`)
  if (input.note) parts.push(input.note)
  return parts.length ? parts.join(' ') : undefined
}

/**
 * 阶段一：校验 + 载荷 + pending 台账。
 * 崩溃在此之后 → 记 `orphan`（数据可修），回执态 `orphan_pending`。
 * @returns {{ok:true, token:object} | {ok:false, error:string, code:string}}
 */
export function prepareWrite(args) {
  const { dataDir, db, input } = args
  const now = args.nowMs ?? Date.now()
  const problem = checkSubmission(input)
  if (problem) return { ok: false, error: problem, code: 'VALIDATION_ERROR' }
  if (args.guard) {
    const g = args.guard()
    if (!g.ok) return { ok: false, error: g.reason, code: 'VERSION_CONFLICT' }
  }

  const L = layout(dataDir)
  const eventsPath = L.events
  const sequence = lastSequence(eventsPath) + 1
  const opId = args.opId ?? ulid(now)

  // 1) 正文先落（载荷仓）
  let payloadRef = input.payloadRef ?? null
  let payloadKind = null
  let payloadHash = null
  if (input.text) {
    const w = writePayload({
      dataDir,
      text: input.text,
      sensitivity: input.sensitivity ?? 'personal',
      kek: args.kek,
      digestKey: args.digestKey,
    })
    if (!w.ok) return { ok: false, error: w.error, code: 'VALIDATION_ERROR' }
    payloadRef = w.payload_ref
    payloadKind = w.kind
    payloadHash = w.hash
  }
  if (!payloadRef) return { ok: false, error: '缺少正文引用（事件行不得含正文，§5.10）', code: 'VALIDATION_ERROR' }

  // 2) 分配提交号 + 落 pending 台账（同一事务）
  let commitSeq
  try {
    commitSeq = withTx(db, () => {
      const seq = nextSemCommitSeq(db)
      db.prepare(
        `INSERT INTO ops(op_id, kind, payload_ref, memory_id, sem_commit_seq, state, created_at, updated_at)
         VALUES(?,?,?,?,?,?,?,?)`,
      ).run(opId, input.type, payloadRef, input.requestRef ?? null, seq, 'pending', new Date(now).toISOString(), new Date(now).toISOString())
      return seq
    })
  } catch (error) {
    return { ok: false, error: `分配提交号失败：${error.message}`, code: 'DATABASE_BUSY' }
  }

  return {
    ok: true,
    token: {
      opId,
      sequence,
      commitSeq,
      payloadRef,
      payloadKind,
      payloadHash,
      at: new Date(now).toISOString(),
      sessionId: input.sessionId ?? 'sess_local',
      source: input.source ?? 'agent',
      event: {
        type: input.type,
        source: input.source ?? 'agent',
        session_id: input.sessionId ?? 'sess_local',
        refs: input.refs,
        verdict: input.verdict,
        topic: input.topic,
        scene: input.scene,
        payload_ref: payloadRef,
        payload_kind: payloadKind,
        payload_hash: payloadHash,
        payload_commit_seq: commitSeq,
        sensitivity: input.sensitivity,
        note: buildNote(input),
        sequence,
        created_at: new Date(now).toISOString(),
      },
    },
  }
}

/**
 * 阶段二：追加事件 + 台账转 persisted。
 * @returns {{ok:true, event:object, commitSeq:number, payloadRef:string} | {ok:false, error:string, code:string}}
 */
export function commitWrite(args) {
  const { dataDir, db, token } = args
  if (args.guard) {
    const g = args.guard()
    if (!g.ok) return { ok: false, error: g.reason, code: 'VERSION_CONFLICT' }
  }
  const L = layout(dataDir)
  const existing = db.prepare('SELECT state FROM ops WHERE op_id = ?').get(token.opId)
  if (existing && existing.state === 'persisted') {
    return { ok: false, error: '该操作已提交（幂等）', code: 'VERSION_CONFLICT' }
  }
  const appended = appendEvent(L.events, { ...token.event, event_id: token.opId }, { guard: args.guard })
  if (!appended.ok) return { ok: false, error: appended.error, code: appended.reason ?? 'VALIDATION_ERROR' }

  try {
    withTx(db, () => {
      db.prepare("UPDATE ops SET state='persisted', updated_at=? WHERE op_id=?").run(new Date().toISOString(), token.opId)
      setMeta(db, 'last_op_id', token.opId)
    })
  } catch {
    // 台账更新失败：事件已是真源，投影与 repair 会补齐
  }
  return { ok: true, event: appended.event, commitSeq: token.commitSeq, payloadRef: token.payloadRef }
}

/**
 * 一步完成（prepare + commit）。上层默认走这个。
 */
export function capture(args) {
  const p = prepareWrite(args)
  if (!p.ok) return p
  return commitWrite({ dataDir: args.dataDir, db: args.db, token: p.token, guard: args.guard })
}

/** 用户纠正（系统专用通道） */
export function captureUserCorrection(args) {
  return capture({ ...args, input: { ...args.input, type: 'user_correction', source: 'user' } })
}

/** 系统审计事件（不含正文，只记事实） */
export function captureSystemAudit(args) {
  return capture({ ...args, input: { ...args.input, type: 'system_audit', source: 'system' } })
}

export const __internals = { buildNote }
