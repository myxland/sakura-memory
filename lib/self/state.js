/**
 * 状态三轴与全状态操作矩阵（§5.9）。
 *
 * 设计依据：v4.0 §5.9（L 生命周期 / R 审核 / E 知识有效性三轴正交；
 * 全状态 × 全操作矩阵；任何 L 状态都可隐私删除；R 优先于一切；correct 必须原子）。
 *
 * 关键约束：
 * - 三轴正交：一条可以同时是 archived + approved + superseded。
 * - quarantine 是 R 轴取值；独立 quarantine 表只是物理存放位置。
 * - deleted 是终态：restore / 重新授权 / correct 一律禁止。
 * - 任何 L 状态都允许隐私删除（含 archived/dormant/withdrawn）。
 */

import { MindError } from '../errors.js'

export const LIFECYCLE = Object.freeze(['active', 'dormant', 'archived', 'withdrawn', 'deleted'])
export const REVIEW = Object.freeze(['none', 'quarantined', 'approved', 'rejected'])
export const EPISTEMIC = Object.freeze(['current', 'superseded', 'retracted'])

/** 操作名（矩阵列） */
export const OPS = Object.freeze([
  'recall',
  'archive',
  'restore',
  'withdraw',
  'reauthorize',
  'correct',
  'delete',
  'quarantine',
  'approve',
  'reject',
])

/**
 * 全状态 × 全操作矩阵（§5.9 表）。
 * 值：'yes' 允许 / 'no' 禁止 / 'special' 需特定条件（见 applyOp）
 */
const MATRIX = Object.freeze({
  active: { recall: 'yes', archive: 'yes', restore: 'no', withdraw: 'yes', reauthorize: 'no', correct: 'yes', delete: 'yes', quarantine: 'yes', approve: 'no', reject: 'no' },
  dormant: { recall: 'special', archive: 'yes', restore: 'yes', withdraw: 'yes', reauthorize: 'no', correct: 'yes', delete: 'yes', quarantine: 'yes', approve: 'no', reject: 'no' },
  archived: { recall: 'special', archive: 'no', restore: 'yes', withdraw: 'yes', reauthorize: 'no', correct: 'yes', delete: 'yes', quarantine: 'yes', approve: 'no', reject: 'no' },
  withdrawn: { recall: 'no', archive: 'no', restore: 'no', withdraw: 'no', reauthorize: 'special', correct: 'yes', delete: 'yes', quarantine: 'yes', approve: 'no', reject: 'no' },
  deleted: { recall: 'no', archive: 'no', restore: 'no', withdraw: 'no', reauthorize: 'no', correct: 'no', delete: 'no', quarantine: 'no', approve: 'no', reject: 'no' },
})

export function defaultState() {
  return { lifecycle: 'active', review: 'none', epistemic: 'current' }
}

export function assertValidState(state) {
  if (!state || typeof state !== 'object') throw new MindError('VALIDATION_ERROR', 'INVALID_ARGUMENT', { message: '状态必须是对象' })
  for (const [axis, values] of [['lifecycle', LIFECYCLE], ['review', REVIEW], ['epistemic', EPISTEMIC]]) {
    if (!values.includes(state[axis])) {
      throw new MindError('VALIDATION_ERROR', 'OUT_OF_RANGE', { message: `非法 ${axis}=${state[axis]}` })
    }
  }
  return state
}

/** 状态键（用于日志与比较） */
export function stateKey(state) {
  return `${state.lifecycle}/${state.review}/${state.epistemic}`
}

/** 操作是否在矩阵中允许 */
export function isAllowed(lifecycle, op) {
  if (!LIFECYCLE.includes(lifecycle)) return false
  if (!OPS.includes(op)) return false
  return MATRIX[lifecycle][op] !== 'no'
}

/**
 * 当前状态能否被「召回」（R 轴优先，E 轴决定能否作为事实）。
 * @returns {{recall: boolean, asFact: boolean, reason: string}}
 */
export function recallability(state) {
  assertValidState(state)
  if (state.lifecycle === 'deleted') return { recall: false, asFact: false, reason: '已删除' }
  if (state.lifecycle === 'withdrawn') return { recall: false, asFact: false, reason: '已撤回' }
  if (state.review === 'quarantined') return { recall: false, asFact: false, reason: '隔离中，未审批' }
  if (state.review === 'rejected') return { recall: false, asFact: false, reason: '审核拒绝' }
  if (state.lifecycle === 'archived') return { recall: false, asFact: false, reason: '已归档（需显式 includeArchived）' }
  if (state.epistemic === 'retracted') return { recall: false, asFact: false, reason: '已撤回主张' }
  if (state.lifecycle === 'dormant') return { recall: true, asFact: state.epistemic === 'current', reason: '休眠：仅强召回' }
  // active
  return {
    recall: true,
    asFact: state.epistemic === 'current',
    reason: state.epistemic === 'superseded' ? '已被取代：可作改口证据，不得作为事实答案' : 'ok',
  }
}

/**
 * 执行一次状态操作（纯函数，不改入参）。
 * @param {{lifecycle:string, review:string, epistemic:string}} state
 * @param {string} op
 * @param {{actor?: string, reason?: string}} [ctx]
 * @returns {{ok:true, state:object, changed:boolean} | {ok:false, code:string, reason:string}}
 */
export function applyOp(state, op, ctx = {}) {
  assertValidState(state)
  if (!OPS.includes(op)) return { ok: false, code: 'VALIDATION_ERROR', reason: `未知操作 ${op}` }

  // 隐私删除：任何 L 状态都允许（deleted 除外）
  if (op === 'delete') {
    if (state.lifecycle === 'deleted') {
      return { ok: false, code: 'NOT_FOUND', reason: '已是删除终态（幂等：调用方应返回 not_found）' }
    }
    return { ok: true, state: { ...state, lifecycle: 'deleted' }, changed: true }
  }

  const verdict = MATRIX[state.lifecycle][op]
  if (verdict === 'no') {
    return { ok: false, code: 'POLICY_DENIED', reason: `状态 ${state.lifecycle} 不允许 ${op}（§5.9 矩阵）` }
  }

  switch (op) {
    case 'recall':
      // recall 不是状态迁移，只做可召回性判断
      return { ok: true, state, changed: false }
    case 'archive':
      return { ok: true, state: { ...state, lifecycle: 'archived' }, changed: state.lifecycle !== 'archived' }
    case 'restore': {
      if (state.lifecycle === 'deleted') return { ok: false, code: 'POLICY_DENIED', reason: 'deleted 不可恢复' }
      if (state.lifecycle === 'withdrawn') {
        // 撤回的恢复 = 重新授权（需显式），矩阵里 restore 为 no
        return { ok: false, code: 'POLICY_DENIED', reason: '撤回状态需走 reauthorize（显式再授权）' }
      }
      return { ok: true, state: { ...state, lifecycle: 'active' }, changed: state.lifecycle !== 'active' }
    }
    case 'withdraw':
      return { ok: true, state: { ...state, lifecycle: 'withdrawn' }, changed: state.lifecycle !== 'withdrawn' }
    case 'reauthorize':
      if (state.lifecycle !== 'withdrawn') {
        return { ok: false, code: 'POLICY_DENIED', reason: '只有 withdrawn 需要重新授权' }
      }
      return { ok: true, state: { ...state, lifecycle: 'active' }, changed: true }
    case 'correct':
      // 纠正的原子性由存储层事务保证：这里只负责「旧条 → superseded」
      if (state.lifecycle === 'deleted') return { ok: false, code: 'POLICY_DENIED', reason: 'deleted 不可纠正' }
      return { ok: true, state: { ...state, epistemic: 'superseded' }, changed: state.epistemic !== 'superseded' }
    case 'quarantine':
      return { ok: true, state: { ...state, review: 'quarantined' }, changed: state.review !== 'quarantined' }
    case 'approve':
      if (state.review !== 'quarantined') return { ok: false, code: 'POLICY_DENIED', reason: '只有隔离中的条目可审批' }
      return { ok: true, state: { ...state, review: 'approved' }, changed: true }
    case 'reject':
      if (state.review !== 'quarantined') return { ok: false, code: 'POLICY_DENIED', reason: '只有隔离中的条目可拒绝' }
      // 拒绝 = 终态删除（§5.9）
      return { ok: true, state: { ...state, review: 'rejected', lifecycle: 'deleted' }, changed: true }
    default:
      return { ok: false, code: 'VALIDATION_ERROR', reason: `未实现的操作 ${op}` }
  }
}

/**
 * 为 correct 生成「旧条 + 新条」的成对目标状态。
 * 存储层必须在同一事务内应用，否则会出现两条 current 或零条 current（§5.9）。
 */
export function correctPair(oldState) {
  assertValidState(oldState)
  if (oldState.lifecycle === 'deleted') {
    return { ok: false, code: 'POLICY_DENIED', reason: 'deleted 不可纠正' }
  }
  return {
    ok: true,
    old: { ...oldState, epistemic: 'superseded' },
    next: { lifecycle: 'active', review: 'none', epistemic: 'current' },
  }
}

export const __internals = { MATRIX }
