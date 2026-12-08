/**
 * v70 对话攒批：同一个人连发几句，等安静下来再回一次。
 *
 * 纯函数：按 channel + conversation 分组，返回 wait/ready，不写库、不起定时器。
 * 调用方（autoReplyInbox）决定是否启用；默认 quietMs=0 保持旧行为。
 */
const keyOf = (x) => String(x?.channel ?? '') + '\u0000' + String(x?.conversation_id ?? x?.conversationId ?? '')
const atOf = (x) => {
  const t = Date.parse(String(x?.at ?? x?.created_at ?? ''))
  return Number.isFinite(t) ? t : 0
}

export function planBatches(items = [], { nowMs = Date.now(), quietMs = 3000, maxWaitMs = 45000 } = {}) {
  const groups = new Map()
  for (const it of Array.isArray(items) ? items : []) {
    const k = keyOf(it)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(it)
  }
  const out = []
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => atOf(a) - atOf(b))
    const first = sorted[0]
    const latest = sorted[sorted.length - 1]
    const newestAt = atOf(latest)
    const oldestAt = atOf(first)
    const waited = nowMs - newestAt
    const totalWait = nowMs - oldestAt
    const skip = quietMs > 0 && waited < quietMs && totalWait < maxWaitMs
    out.push({
      key,
      channel: String(latest?.channel ?? ''),
      conversationId: String(latest?.conversation_id ?? latest?.conversationId ?? ''),
      items: sorted,
      latest,
      text: sorted.map((x) => String(x?.text ?? '')).filter(Boolean).join('\n'),
      skip,
      reason: skip ? 'quiet' : (quietMs > 0 ? 'ready' : 'disabled'),
      waitedMs: waited,
      totalWaitMs: totalWait,
    })
  }
  return out
}
