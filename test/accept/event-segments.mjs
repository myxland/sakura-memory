#!/usr/bin/env node
/**
 * 事件流分段归档与校验验收（ES 系列）。
 *
 * 验证：按阈值自动封段、跨段读取/续号、sha256 清单校验、manifest 丢失兜底、
 * 篡改/截断检测、备份恢复携带归档段、容量按总量计。
 *
 * 用法：node test/accept/event-segments.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  appendEvent,
  readEvents,
  lastSequence,
  scanIntegrity,
  verifyEventSegments,
  listEventSegments,
  sealActiveSegment,
  eventCapacity,
  capacity,
  segmentsDirFor,
} from '../../lib/self/eventlog.js'
import { createBackup, verifyBackup, restoreBackup } from '../../lib/port/backup.js'
import { createMind } from '../../lib/api.js'
import { layout } from '../../lib/sys/paths.js'

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`) }

function tmp(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `es-${label}-`))
  return { root, file: path.join(root, 'events.jsonl'), cleanup() { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } } }
}
const ev = (i) => ({ type: 'utterance', source: 'agent', payload_ref: `p_${i}`, payload_kind: 'enc', payload_commit_seq: i, note: `n${i}`, refs: [] })

await check('ES-1', '按阈值自动封段：生成 events.d 清单（sha256），活动文件清空，sequence 续号', async () => {
  const t = tmp('1')
  try {
    const a = appendEvent(t.file, ev(1), { segmentBytes: 1, nowMs: 1000 })
    const b = appendEvent(t.file, ev(2), { segmentBytes: 1, nowMs: 2000 })
    assert(a.ok && b.ok, `追加失败：${JSON.stringify({ a, b })}`)
    assert(a.segment && b.segment, '应各自封段')
    eq(lastSequence(t.file), 2, '最后序号')
    const { entries } = listEventSegments(t.file)
    eq(entries.length, 2, '段数量')
    assert(entries.every((e) => /^[0-9a-f]{64}$/.test(e.sha256)), '每段应有 sha256')
    eq(fs.statSync(t.file).size, 0, '活动文件应清空')
    const seg = verifyEventSegments(t.file)
    assert(seg.ok, `段校验应通过：${JSON.stringify(seg.errors)}`)
    const read = readEvents(t.file)
    eq(read.events.length, 2, '跨段读取条数')
    eq(read.events.map((x) => x.sequence).join(','), '1,2', '序号顺序')
    const integ = scanIntegrity(t.file)
    assert(integ.ok, `完整性应通过：${JSON.stringify({ gaps: integ.gaps, errs: integ.segmentErrors })}`)
    eq(integ.segments.count, 2, '完整性报告段数')
    return `${entries.length} 段 / ${entries.map((e) => e.name).join(', ')}`
  } finally { t.cleanup() }
})

await check('ES-2', '跨段 + 活动文件合并读取；缺口检测仍生效', async () => {
  const t = tmp('2')
  try {
    appendEvent(t.file, ev(1), { segmentBytes: 1, nowMs: 1000 })
    appendEvent(t.file, ev(2), { segmentBytes: 1, nowMs: 2000 })
    appendEvent(t.file, ev(3), { rotate: false, nowMs: 3000 })
    eq(fs.statSync(t.file).size > 0, true, '活动文件应有第 3 条')
    const read = readEvents(t.file, { fromSequence: 1 })
    eq(read.events.length, 2, 'fromSequence=1 应返回 2 条')
    eq(read.events[0].sequence, 2, '第一条应是 seq 2')
    // 人为制造缺口：删掉中间段的记录文件
    const { entries } = listEventSegments(t.file)
    const mid = entries[0]
    const midPath = path.join(segmentsDirFor(t.file), mid.name)
    // 改成只保留第 2 条会破坏 sha，这里直接删段文件验证缺口/缺失校验
    fs.unlinkSync(midPath)
    const integ = scanIntegrity(t.file)
    eq(integ.ok, false, '段缺失应判不完整')
    assert(integ.segmentErrors.some((e) => e.startsWith('missing:')), `应有 missing 错误：${integ.segmentErrors}`)
    return '跨段读 + 删段后完整性失败'
  } finally { t.cleanup() }
})

await check('ES-3', '段文件被篡改：sha256 校验失败，但其余数据仍可读（不整库不可读）', async () => {
  const t = tmp('3')
  try {
    appendEvent(t.file, ev(1), { segmentBytes: 1, nowMs: 1000 })
    appendEvent(t.file, ev(2), { rotate: false, nowMs: 2000 })
    const { entries } = listEventSegments(t.file)
    const p = path.join(segmentsDirFor(t.file), entries[0].name)
    const raw = fs.readFileSync(p, 'utf8').replace('"n1"', '"nX"')
    fs.writeFileSync(p, raw)
    const seg = verifyEventSegments(t.file)
    eq(seg.ok, false, '校验应失败')
    assert(seg.errors.some((e) => e.startsWith('sha256:')), `应有 sha256 错误：${seg.errors}`)
    const read = readEvents(t.file)
    eq(read.events.length, 2, '两条事件仍应可读')
    const integ = scanIntegrity(t.file)
    eq(integ.ok, false, '完整性应判失败')
    assert(integ.segmentErrors.some((e) => e.startsWith('sha256:')), '完整性问题应带 sha256')
    return `篡改被检出（${seg.errors.join('; ')}），读取仍返回 ${read.events.length} 条`
  } finally { t.cleanup() }
})

await check('ES-4', 'manifest 丢失：回退扫描段目录保持可读，并标出 manifest_missing', async () => {
  const t = tmp('4')
  try {
    appendEvent(t.file, ev(1), { segmentBytes: 1, nowMs: 1000 })
    appendEvent(t.file, ev(2), { segmentBytes: 1, nowMs: 2000 })
    fs.unlinkSync(path.join(segmentsDirFor(t.file), 'manifest.json'))
    const listed = listEventSegments(t.file)
    eq(listed.entries.length, 2, '应扫描出 2 段')
    eq(listed.manifestError, 'segment_manifest_missing', '应标 manifest 缺失')
    const read = readEvents(t.file)
    eq(read.events.length, 2, '仍可读取')
    eq(lastSequence(t.file), 2, 'lastSequence 仍可用')
    eq(scanIntegrity(t.file).ok, false, '完整性应提示 manifest 缺失')
    return 'manifest 缺失仍可读，并报 segment_manifest_missing'
  } finally { t.cleanup() }
})

await check('ES-5', '备份/恢复携带归档段：校验通过且恢复后跨段读回全部事件', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'es-bk-'))
  try {
    const dataDir = path.join(root, 'data')
    const mind = createMind({ dataDir, keystore: path.join(root, 'keys'), tz: 'Asia/Hong_Kong' })
    const eventsFile = layout(dataDir).events
    for (let i = 1; i <= 4; i += 1) appendEvent(eventsFile, ev(i), { segmentBytes: i < 4 ? 1 : 0, nowMs: 1000 + i })
    const b = createBackup({ dataDir, destRoot: path.join(root, 'bk'), freshnessTier: 'L0', nowMs: 5000, historyKeep: 0 })
    assert(b.ok, `备份失败：${JSON.stringify(b)}`)
    assert(b.manifest.files.some((f) => f.path.startsWith('events.d/') && f.path.endsWith('.jsonl')), `备份应含归档段：${b.manifest.files.map((f) => f.path)}`)
    eq(b.manifest.cut.events_last_sequence, 4, '切点最后序号')
    const v = verifyBackup(b.dir)
    assert(v.ok, `备份校验失败：${v.errors}`)
    const destDir = path.join(root, 'restored')
    const r = restoreBackup({ dir: b.dir, destDir, nowMs: 6000 })
    assert(r.ok, `恢复失败：${JSON.stringify(r)}`)
    const restored = readEvents(layout(destDir).events)
    eq(restored.events.length, 4, '恢复后事件数')
    eq(restored.events.map((e) => e.sequence).join(','), '1,2,3,4', '恢复后序号')
    assert(scanIntegrity(layout(destDir).events).ok, '恢复后完整性应通过')
    mind.close()
    return `备份含 ${b.manifest.files.filter((f) => f.path.startsWith('events.d/')).length} 个段文件；恢复读回 4 条`
  } finally { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } }
})

await check('ES-6', '截断尾行仍拒绝写入；归档段不受影响', async () => {
  const t = tmp('6')
  try {
    appendEvent(t.file, ev(1), { segmentBytes: 1, nowMs: 1000 })
    fs.writeFileSync(t.file, '{"partial":', { flag: 'a' })
    const r = appendEvent(t.file, ev(2), { nowMs: 2000 })
    eq(r.ok, false, '应拒绝')
    eq(r.reason, 'EVENTS_TRUNCATED', '原因')
    const read = readEvents(t.file)
    eq(read.events.length, 1, '归档段事件仍可读')
    eq(read.truncatedTail, true, '应标截断')
    const integ = scanIntegrity(t.file)
    eq(integ.ok, false, '完整性失败')
    eq(integ.segments.ok, true, '归档段本身校验通过')
    return '截断拒绝写入，归档段可读且校验通过'
  } finally { t.cleanup() }
})

await check('ES-7', '活动文件含坏行时拒绝封段，不截断数据', async () => {
  const t = tmp('7')
  try {
    fs.writeFileSync(t.file, JSON.stringify({ ...ev(1), event_id: 'e1', sequence: 1, schema_version: 1, created_at: new Date().toISOString(), session_id: 's' }) + '\nNOT JSON\n')
    const before = fs.statSync(t.file).size
    const r = sealActiveSegment(t.file)
    eq(r.ok, false, '应拒绝封段')
    eq(r.error, 'active_bad_line', '原因')
    eq(fs.statSync(t.file).size, before, '活动文件不应被截断')
    return '坏行拒绝封段且文件大小不变'
  } finally { t.cleanup() }
})

await check('ES-8', '容量按归档段 + 活动文件总量计算', async () => {
  const t = tmp('8')
  try {
    appendEvent(t.file, ev(1), { segmentBytes: 1, nowMs: 1000 })
    appendEvent(t.file, ev(2), { segmentBytes: 0, nowMs: 2000 })
    const cap = eventCapacity(t.file)
    assert(cap.segmentCount === 1, `段计数应为 1：${cap.segmentCount}`)
    assert(cap.bytes > 0, '总量应大于 0')
    eq(cap.count, 2, '事件总数')
    const c = capacity(t.file)
    assert(c.segmentBytes > 0 && c.activeBytes > 0, `应分别统计段与活动文件：${JSON.stringify(c)}`)
    const full = eventCapacity(t.file, { capBytes: 1 })
    eq(full.ok, false, '总量超上限应拒绝')
    return `total=${cap.bytes}B（segment=${c.segmentBytes} + active=${c.activeBytes}），count=${cap.count}`
  } finally { t.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 事件流分段归档与校验验收（ES 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
