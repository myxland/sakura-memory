/**
 * L1.5 片段：把同一会话按时间间隔/条数切成可检索的小段。
 * 只做定位，不写总结；跨月由 catalog 保存 start/end。
 */
import { ulid } from '../util/ids.js'
import { queryEvents } from './month.js'
import { addSegment, listSegments, getSegment, addExtraction } from './catalog.js'

const GAP_MS = 20 * 60 * 1000
const MAX_EVENTS = 200
const MAX_SPAN_MS = 2 * 3600 * 1000

export function buildSegments(mind, { sessionId = '', day = '', nowMs = Date.now() } = {}) {
  const events = queryEvents(mind, { sessionId, limit: 1000 }).sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id)))
  const filtered = day ? events.filter((x) => String(x.at).slice(0, 10) === String(day)) : events
  if (!filtered.length) return { ok: true, created: 0, segments: [] }
  const existing = new Set(listSegments(mind, { sessionId, day, limit: 500 }).map((x) => x.start_id + '|' + x.end_id))
  const created = []
  let group = []
  const flush = () => {
    if (!group.length) return
    const start = group[0]
    const end = group[group.length - 1]
    const key = start.id + '|' + end.id
    if (!existing.has(key)) {
      const item = {
        id: 'seg_' + ulid(Date.parse(start.at) || nowMs),
        startId: start.id,
        endId: end.id,
        sessionId: start.session_id ?? sessionId,
        day: String(start.at).slice(0, 10),
        topic: null,
        people: [],
        kind: 'chat',
      }
      if (addSegment(mind, item)) created.push({ ...item, startRef: 'arc:' + start.id, endRef: 'arc:' + end.id, count: group.length })
    }
    group = []
  }
  for (const ev of filtered) {
    if (!group.length) { group.push(ev); continue }
    const prev = group[group.length - 1]
    const gap = Date.parse(ev.at) - Date.parse(prev.at)
    const span = Date.parse(ev.at) - Date.parse(group[0].at)
    if (gap > GAP_MS || group.length >= MAX_EVENTS || span > MAX_SPAN_MS) { flush(); group.push(ev) } else group.push(ev)
  }
  flush()
  let extraction = null
  if (created.length) {
    extraction = 'ext_' + ulid()
    addExtraction(mind, { id: extraction, stage: 'segment', fromRef: created[0].startRef, toRef: created[created.length - 1].endRef, model: 'deterministic', promptVersion: 'segment-v1', status: 'ok', meta: { count: created.length }, nowMs })
  }
  return { ok: true, created: created.length, segments: created, extraction }
}

export function listSegmentsFor(mind, opts = {}) {
  return listSegments(mind, opts).map((x) => ({ ...x, start_ref: 'arc:' + x.start_id, end_ref: 'arc:' + x.end_id }))
}

export function getSegmentFor(mind, id) {
  const s = getSegment(mind, id)
  return s ? { ...s, start_ref: 'arc:' + s.start_id, end_ref: 'arc:' + s.end_id } : null
}

export function segmentsForEvent(mind, { eventId = '', sessionId = '' } = {}) {
  const id = String(eventId ?? '').replace(/^arc:/, '')
  if (!id) return []
  return listSegments(mind, { sessionId, limit: 500 }).filter((s) => String(s.start_id) <= id && id <= String(s.end_id)).map((x) => ({ ...x, start_ref: 'arc:' + x.start_id, end_ref: 'arc:' + x.end_id }))
}
