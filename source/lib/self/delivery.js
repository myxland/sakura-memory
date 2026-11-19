/**
 * 投递计划：把编排与节奏合成一份可消费的计划。
 * 只生成计划；真正发送由宿主投递层执行。
 */
import { planReply } from './rhythm.js'
import { typingPlan } from './typing.js'
import { expressionChoice } from './expression.js'

export function deliveryPlan(text, { mood = '', hour = null, nowMs } = {}) {
  const mode = expressionChoice({ query: text, mood, hour, nowMs })
  const r = planReply(text, { mood, hour, nowMs })
  const t = typingPlan(text, { mood, hour, nowMs })
  return {
    ok: true,
    mode,
    delayMs: r.delayMs,
    chunks: t.chunks,
    totalDelayMs: r.delayMs + t.chunks.reduce((n, c) => n + c.delayMs, 0),
  }
}
