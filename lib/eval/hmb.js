/** v47 hive-memory-bench runner 库：章节切块、写入、检索。 */
export const HMB_VERSION = 1

export function chapterChunks(markdown = '', { size = 600 } = {}) {
  const parts = String(markdown).split(/\n(?=## 第[一二三四五六七八九十百0-9]+章)/)
  const out = []
  for (const sec of parts) {
    const title = (sec.match(/^## (第[^\n]+)/) ?? [])[1] ?? ''
    const n = Math.max(100, Math.min(4000, Number(size) || 600))
    for (let i = 0; i < sec.length; i += n) out.push({ chapter: title, text: (title ? title + '：' : '') + sec.slice(i, i + n), index: out.length })
  }
  return out
}

export function ingestChapters(mind, chunks = [], { origin = 'imported', sourceRef = 'hmb' } = {}) {
  if (!mind?.memory?.remember) return { ok: false, reason: 'missing_mind' }
  let stored = 0
  for (const c of chunks) {
    const r = mind.memory.remember({ text: c.text, origin, chapter: c.chapter, sourceRef, chunkIndex: c.index })
    if (r?.ok) stored += 1
  }
  return { ok: true, stored, total: chunks.length }
}

export function retrieveSix(mind, stmt, { k = 8, expandNeighbors = true } = {}) {
  if (!mind?.memory?.recall) return { ok: false, reason: 'missing_mind', injected: '' }
  let r = mind.memory.recall({ sixElements: stmt, k, expandNeighbors })
  if (!(r?.data?.hits ?? []).length) { const parts = String(stmt).replace(/[「」]/g, '').split(/\s*[·|]\s*/u); const short = String(parts[0] ?? stmt).replace(/^(第[^章]+章)/u, '$1 '); r = mind.memory.recall({ query: short, k, expandNeighbors }) }
  return { ok: Boolean(r?.ok), injected: String(r?.data?.injected ?? ''), hits: r?.data?.hits ?? [] }
}

export function parseChoice(text = '') {
  const m = String(text).match(/[A-D]/i)
  return m ? m[0].toUpperCase() : ''
}
