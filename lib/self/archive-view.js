/**
 * L1 每日视图：从 L0 生成可读原话。
 * 视图可重建，不反写 L0；不在这里总结或改写。
 */
import fs from 'node:fs'
import path from 'node:path'
import { readArchiveDay } from './archive.js'

export function buildDayView(mind, day) {
  const rows = readArchiveDay(mind, day)
  const lines = ['# ' + day, '', '> 由 L0 原始归档生成；不是摘要。', '']
  for (const r of rows) {
    const who = r.role === 'assistant' ? '她' : '你'
    const time = String(r.at ?? '').slice(11, 19)
    lines.push('## ' + time + ' · ' + who)
    lines.push('')
    lines.push(String(r.text ?? ''))
    if (r.sessionId) lines.push('')
    if (r.sessionId) lines.push('门牌：`session:' + String(r.sessionId) + '`')
    lines.push('')
  }
  return { day, rows: rows.length, markdown: lines.join('\n') }
}

export function writeDayView(mind, day) {
  const v = buildDayView(mind, day)
  const dir = path.join(String(mind?.dataDir ?? ''), 'archive', 'view')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, day + '.md')
  fs.writeFileSync(file, v.markdown, { mode: 0o600 })
  return { ...v, file }
}
