/** P-08 情绪真实性：真实状态 / 表达 / 场合允许量分开。 */
const PUBLIC = new Set(['work', 'public', 'stranger', 'formal'])

export function emotionAuthenticity({ actual = 'neutral', context = 'private' } = {}) {
  const a = String(actual || 'neutral')
  const c = String(context || 'private')
  const publicScene = PUBLIC.has(c)
  const expressed = publicScene && a !== 'neutral' ? 'neutral' : a
  return {
    ok: true,
    actual: a,
    context: c,
    expressed,
    allowed: publicScene ? ['neutral', 'polite'] : [a, 'neutral'],
    suppressed: expressed !== a,
    reason: expressed !== a ? '场合收紧，不把真实情绪全量外露' : '场合允许直接表达',
  }
}

export function emotionBrief(opts = {}) {
  const e = emotionAuthenticity(opts)
  return e.suppressed ? `【情绪】真实是${e.actual}，这场合先按${e.expressed}表达，不演也不硬倒。` : `【情绪】${e.actual}，可以直接说。`
}
