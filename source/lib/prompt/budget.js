/**
 * 注入预算：块级优先级打包。
 * 安全/身份 > 承诺 > 目标 > 状态 > 信念 > 经验 > 做法 > 章节 > 心情 > 时间感 > 短句提示。
 */
export function packBlocks(blocks = [], { maxChars = 600 } = {}) {
  const list = (Array.isArray(blocks) ? blocks : [])
    .filter((b) => b && typeof b.text === 'string' && b.text.trim())
    .map((b, i) => ({ id: String(b.id ?? i), text: b.text.trim(), priority: Number(b.priority ?? 0), order: i }))
    .sort((a, b) => (b.priority - a.priority) || (a.order - b.order))
  const kept = []
  const dropped = []
  let used = 0
  for (const b of list) {
    const cost = b.text.length + (kept.length ? 1 : 0)
    if (used + cost > maxChars && kept.length) {
      dropped.push(b.id)
      continue
    }
    kept.push(b)
    used += cost
  }
  return { text: kept.map((b) => b.text).join('；'), kept: kept.map((b) => b.id), dropped, chars: used }
}
