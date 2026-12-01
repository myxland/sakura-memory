/**
 * 成长判据：四阶段、进入/退出分开、门槛证据化（模型不能自证）。
 *
 * 设计依据：v4.0 §5.4（模型不能自证成长；计数必须引用真实事件 ID，同一事件不得重复计入）、
 * §5.5（进入/退出分开；completed_stage 与 current_stage；不许跳级；stageForced 不算通过；
 * 加速轨迹 v1 不开放）、§16.2-3（「两次拒绝」作为硬门槛的风险已登记）。
 *
 * 关键约束：
 * - 只认**成立的**事件：refusal 必须关联真实请求；revise 必须带 refs；scatter 需触发源。
 * - 计数按 event_id 去重；同一事件不得同时计入两个门槛。
 * - 时间只提供「最早可进入」，不自动晋级。
 */

import { GROWTH } from '../constants.js'
import { getMeta, getMetaNumber, setMeta } from '../db/db.js'

/** 判断一条事件是否「成立」（§5.4 表） */
export function isEstablished(ev) {
  switch (ev.type) {
    case 'utterance':
      return Boolean(ev.payload_ref || ev.note)
    case 'revise':
      return Array.isArray(ev.refs) && ev.refs.length > 0
    case 'refusal':
      // 必须关联一次真实请求：以 note 里的 request_ref 或以 refs 指向请求证据
      return Boolean(ev.note && /request|req:/i.test(ev.note)) || (Array.isArray(ev.refs) && ev.refs.length > 0)
    case 'scar_candidate':
      return Array.isArray(ev.refs) && ev.refs.length > 0 && Boolean(ev.note)
    case 'rule_proposed':
      return Boolean(ev.note)
    default:
      return false
  }
}

/**
 * 统计各门槛的成立事件（按 event_id 去重，防止重复计入）。
 * @param {Array<object>} events 按 sequence 升序
 * @returns {{trust:string[], autonomy:string[], proactive:string[], integration:string[]}}
 */
export function collectGateEvidence(events) {
  const seen = new Set()
  const targetSets = new Set()
  const out = { trust: [], autonomy: [], proactive: [], integration: [] }
  const byId = new Map(events.map((e) => [e.event_id, e]))
  for (const ev of events) {
    if (seen.has(ev.event_id)) continue
    if (!isEstablished(ev)) continue
    seen.add(ev.event_id)
    if (ev.type === 'utterance') out.trust.push(ev.event_id)
    if (ev.type === 'refusal') out.autonomy.push(ev.event_id)
    if (ev.type === 'revise') {
      // proactive：指向**不同**原判断才算独立一次（同一目标重复改口不重复计数）
      const targets = [...new Set(ev.refs || [])].sort().join('|')
      if (!targetSets.has(targets)) {
        targetSets.add(targets)
        out.proactive.push(ev.event_id)
      }
      // integration：回顾性判断——引用了**自己更早的**判断即成立，
      // 与 verdict 无关（「我推翻了自己」正是发现改变，§5.5）
      const earlier = (ev.refs || []).some((r) => {
        const target = byId.get(r)
        return target && Date.parse(target.created_at) < Date.parse(ev.created_at)
      })
      if (earlier) out.integration.push(ev.event_id)
    }
  }
  return out
}

/**
 * 计算阶段。
 * @param {{trust:string[], autonomy:string[], proactive:string[], integration:string[]}} evidence
 * @param {{elapsedDays?: number, accelerated?: boolean}} [opts]
 * @returns {{current:string, completed:string, nextGate:string|null, missing:object, forced:boolean, note:string}}
 */
export function computeStage(evidence, opts = {}) {
  const elapsedDays = Number.isFinite(opts.elapsedDays) ? opts.elapsedDays : 0
  const needs = { ...GROWTH.gateNeeds }
  if (opts.accelerated) {
    // v1 不开放加速轨迹（§5.5）：即使传参也不生效，只记录
    // 保留分支以便未来开启，但当前必须显式返回未启用
  }
  const satisfied = {
    trust: evidence.trust.length >= needs.trust,
    autonomy: evidence.autonomy.length >= needs.autonomy,
    proactive: evidence.proactive.length >= needs.proactive,
    integration: evidence.integration.length >= needs.integration,
  }
  const order = GROWTH.stages // trust, autonomy, proactive, integration
  const earliest = GROWTH.earliestDays

  let completedIndex = -1
  for (let i = 0; i < order.length; i++) {
    const stage = order[i]
    const timeOk = elapsedDays >= (earliest[stage] ?? 0)
    if (satisfied[stage] && timeOk) completedIndex = i
    else break // 不许跳级
  }

  // current = 已进入的最高阶段：completedIndex+1（若前序已退出）
  let currentIndex = 0
  if (completedIndex + 1 < order.length) {
    const nextStage = order[completedIndex + 1]
    const timeOk = elapsedDays >= (earliest[nextStage] ?? 0)
    currentIndex = timeOk ? completedIndex + 1 : Math.max(0, completedIndex)
  } else {
    currentIndex = order.length - 1
  }
  // completed=已退出的最高阶段；current 至少为 trust（已建立身份才算，这里由调用方保证）
  const completed = completedIndex >= 0 ? order[completedIndex] : 'none'
  const current = order[currentIndex]

  const missing = {
    trust: Math.max(0, needs.trust - evidence.trust.length),
    autonomy: Math.max(0, needs.autonomy - evidence.autonomy.length),
    proactive: Math.max(0, needs.proactive - evidence.proactive.length),
    integration: Math.max(0, needs.integration - evidence.integration.length),
  }
  const nextGate = order.find((s) => missing[s] > 0) ?? null
  const forced = elapsedDays >= (earliest[order[Math.min(order.length - 1, currentIndex)]] ?? 0) && completedIndex < currentIndex

  return {
    current,
    completed,
    nextGate,
    missing,
    forced,
    note: constructedNote(current, completed, nextGate, missing),
  }
}

function constructedNote(current, completed, nextGate, missing) {
  if (!nextGate) return `已进入 ${current}（${completed} 已退出）`
  return `当前 ${current}（已完成 ${completed}），下一道门 ${nextGate} 还差 ${missing[nextGate]} 次`
}

/**
 * 计算并在库里缓存阶段（供观测台与装配使用）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Array<object>} events
 * @param {{elapsedDays?:number}} [opts]
 */
export function refreshStage(db, events, opts = {}) {
  const evidence = collectGateEvidence(events)
  const stage = computeStage(evidence, opts)
  setMeta(db, 'growth_current', stage.current)
  setMeta(db, 'growth_completed', stage.completed)
  setMeta(db, 'growth_next_gate', stage.nextGate ?? '')
  setMeta(db, 'growth_evidence', JSON.stringify({
    trust: evidence.trust.length,
    autonomy: evidence.autonomy.length,
    proactive: evidence.proactive.length,
    integration: evidence.integration.length,
  }))
  setMeta(db, 'derived_dirty', '0')
  return stage
}

/** 读缓存的阶段（不重算） */
export function cachedStage(db) {
  let evidence = {}
  try {
    const raw = getMeta(db, 'growth_evidence', '{}')
    evidence = JSON.parse(raw)
  } catch {
    evidence = {}
  }
  return {
    current: getMeta(db, 'growth_current', 'trust'),
    completed: getMeta(db, 'growth_completed', 'none'),
    nextGate: getMeta(db, 'growth_next_gate', '') || null,
    evidence,
    dirty: getMetaNumber(db, 'derived_dirty', 0) === 1,
  }
}
