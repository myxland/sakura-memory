#!/usr/bin/env node
/** L1.5：同会话按时间切段，跨段可回门牌。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendEvent } from '../../lib/archive/month.js'
import { buildSegments, listSegmentsFor, getSegmentFor, segmentsForEvent } from '../../lib/archive/segments.js'
import { listExtractions } from '../../lib/archive/catalog.js'
import { deleteArchiveDay } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seg-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const base = Date.UTC(2026, 11, 9, 10, 0, 0)
  const ids = []
  for (const [i, at] of [[1, base], [2, base + 1000], [3, base + 31 * 60 * 1000], [4, base + 31 * 60 * 1000 + 1000]]) {
    const r = appendEvent(m, { role: 'user', text: '第 ' + i + ' 句', sessionId: 's1', nowMs: at, allowHistorical: true })
    assert(r.ok, 'append')
    ids.push(r.id)
  }
  const built = buildSegments(m, { sessionId: 's1', nowMs: base + 3600_000 })
  assert(built.ok && built.segments.length === 2, JSON.stringify(built))
  const list = listSegmentsFor(m, { sessionId: 's1' })
  assert(list.length === 2 && list[0].start_ref.startsWith('arc:') && list[0].end_ref.startsWith('arc:'), JSON.stringify(list))
  assert(segmentsForEvent(m, { eventId: ids[0], sessionId: 's1' }).length === 1, '记忆事件应命中片段')
  const one = getSegmentFor(m, list[0].id)
  assert(one?.start_id === ids[0] && one?.end_id === ids[1], JSON.stringify(one))
  const again = buildSegments(m, { sessionId: 's1', nowMs: base + 3600_000 })
  assert(again.created === 0, '重复切段不应重复插入')
  assert(listExtractions(m, { stage: 'segment' }).length >= 1, '应有切段 extraction')
  // 跨月：12-31 23:59 → 01-01 00:01，2 分钟内应同段
  const a = appendEvent(m, { role: 'user', text: '跨月前', sessionId: 's2', nowMs: Date.UTC(2026, 11, 31, 23, 59, 0), allowHistorical: true })
  const b = appendEvent(m, { role: 'assistant', text: '跨月后', sessionId: 's2', nowMs: Date.UTC(2027, 0, 1, 0, 1, 0), allowHistorical: true })
  const cross = buildSegments(m, { sessionId: 's2', nowMs: Date.UTC(2027, 0, 1, 0, 2, 0) })
  assert(cross.ok && cross.created === 1 && cross.segments[0].startRef === a.ref && cross.segments[0].endRef === b.ref, JSON.stringify(cross))
  deleteArchiveDay(m, '2026-12', { confirm: 'DELETE' })
  assert(listSegmentsFor(m, { sessionId: 's2' }).length === 0, '删月库后跨月片段应失效')
  pass += 1; console.log('- ✅ SEG-1 片段切段/门牌/幂等/删除失效')
} catch (e) { fail += 1; console.log('- ❌ SEG-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
