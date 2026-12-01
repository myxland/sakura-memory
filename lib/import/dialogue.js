/** v47 长对话导入/分块/断点/压缩/分层。 */
export const DIALOGUE_VERSION = 1

export function parseDialogue(text = '') {
  const lines = String(text).split(/\r?\n/)
  const turns = []
  let cur = null
  for (const line of lines) {
    const m = line.match(/^\*\*(我说|DeepSeek说|我|DeepSeek)：\*\*\s*(.*)$/)
    if (m) {
      if (cur) turns.push(cur)
      cur = { speaker: m[1].startsWith('我') ? 'user' : 'assistant', text: m[2] ?? '' }
    } else if (cur) cur.text += '\n' + line
  }
  if (cur) turns.push(cur)
  return turns.map((t, i) => ({ ...t, index: i }))
}

export function dialogueChunks(turns = [], { size = 1200 } = {}) {
  const out = []
  for (const t of turns) {
    const text = String(t.text ?? '').trim()
    if (!text) continue
    for (let i = 0; i < text.length; i += size) {
      out.push({ speaker: t.speaker, round: t.index, index: out.length, text: text.slice(i, i + size) })
    }
  }
  return out
}

export function importDialogue(mind, { text = '', sourceRef = 'dialogue', startIndex = 0 } = {}) {
  if (!mind?.memory?.remember) return { ok: false, reason: 'missing_mind' }
  const turns = parseDialogue(text)
  const chunks = dialogueChunks(turns)
  let stored = 0
  for (const c of chunks) {
    if (c.index <= Number(startIndex)) continue
    const r = mind.memory.remember({
      text: c.text,
      origin: 'imported',
      section: 'round ' + c.round + ' ' + c.speaker,
      sourceRef,
      chunkIndex: c.index,
    })
    if (r?.ok) stored += 1
  }
  return { ok: true, turns: turns.length, chunks: chunks.length, stored, startIndex: Number(startIndex), lastIndex: chunks.at(-1)?.index ?? -1 }
}

export function nextCheckpoint(lastIndex = -1, chunks = []) {
  const next = chunks.find((c) => c.index > lastIndex) ?? null
  return { next, done: !next }
}

/** 保留头尾 + 中间摘要占位；不假装摘要模型。 */
export function compressDialogue(turns = [], { maxChars = 4000 } = {}) {
  const text = turns.map((t) => (t.speaker === 'user' ? '我：' : 'DeepSeek：') + t.text).join('\n')
  if (text.length <= maxChars) return { text, compressed: false }
  const head = text.slice(0, Math.floor(maxChars * 0.6))
  const tail = text.slice(-Math.floor(maxChars * 0.3))
  return { text: head + '\n…[中间省略 ' + (text.length - head.length - tail.length) + ' 字]…\n' + tail, compressed: true }
}

export function layerOf(round = 0, total = 1) {
  const ratio = total > 0 ? Number(round) / total : 1
  if (ratio >= 0.7) return 'recent'
  if (ratio >= 0.3) return 'mid'
  return 'archive'
}
