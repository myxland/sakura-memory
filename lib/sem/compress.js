/** P2-2：短上下文压缩；去重复句、合并空白，不改变事实。 */
export function compactText(text, { maxChars = 240 } = {}) {
  const max = Math.max(40, Math.min(2000, Number(maxChars) || 240))
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  const parts = raw.split(/(?<=[。！？!?；;])/).map((x) => x.trim()).filter(Boolean)
  const out = []
  for (const p of parts) if (!out.includes(p)) out.push(p)
  let s = out.join('')
  if ([...s].length > max) s = [...s].slice(0, max - 1).join('') + '…'
  return s
}
