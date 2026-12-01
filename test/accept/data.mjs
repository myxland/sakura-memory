#!/usr/bin/env node
/** 导出与遗忘（DATA）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, addFact, linkMemory } from '../../lib/self/persons.js'
import { exportBundle, importBundle, forgetPerson, forgetMemory } from '../../lib/port/export.js'
import { getScope, setScope, canShareToOuting } from '../../lib/cards/scope.js'
import { attachMedia, mediaFor } from '../../lib/sem/media.js'
import { backupCard, listCardBackups, cardBackupRoot } from '../../lib/port/card-backup.js'
import { privacyReport } from '../../lib/self/privacy.js'
import { buildMemoryBook } from '../../lib/self/book.js'
import { buildDiagnosticsPack, dataCheck } from '../../lib/port/diag-pack.js'
import { searchAll } from '../../lib/search.js'
import { findConflicts } from '../../lib/sem/conflicts.js'
import { createCardLibrary } from '../../lib/cards/library.js'
import { createBackup, restoreBackup } from '../../lib/port/backup.js'
import { relationGraph } from '../../lib/self/relation-graph.js'
import { repairTips } from '../../lib/self/relation-repair.js'
import { relationHealth } from '../../lib/self/relation-health.js'
import { weeklyDigest } from '../../lib/self/digest.js'
import { unreadByRoom } from '../../lib/world/room-read.js'
import { memoryCollections } from '../../lib/self/collections.js'
import { quizQuestions } from '../../lib/self/quiz.js'

import { hostCapabilities, notifyHost } from '../../lib/port/host.js'
import { deliver as deliverHost, wake as wakeHost } from '../../lib/port/delivery-host.js'
import { take, resetRateLimits } from '../../lib/sys/rate-limit.js'
import { muteMemory, unmuteMemory, listMuted } from '../../lib/sem/mute.js'
import { getFeatures, setFeature } from '../../lib/sys/features.js'
import { buildCardMarkdown } from '../../lib/cards/markdown.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'data-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('DATA-1', '导出只带摘要与关系，不带敏感正文', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: '城市', value: '杭州', nowMs: T0 })
  const b = exportBundle(e.db, { cards: [{ id: 'c1', name: '小樱' }] })
  eq(b.version, 1, '版本')
  assert(b.counts.facts >= 1, '事实计数')
  assert(b.cards[0].name === '小樱', '卡列表')
  assert(!JSON.stringify(b).includes('quote'), '不带原话字段')
  e.cleanup()
  return '导出'
})

await check('DATA-2', '忘记某人：事实/课程/关联记忆都标记删除', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: '城市', value: '杭州', nowMs: T0 })
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('m1', 'owner', 'user', 'episodic', '和阿蓝去书店', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  linkMemory(e.db, p.id, 'm1')
  e.db.prepare("INSERT INTO person_lessons(id, person_id, text, status, created_at, updated_at) VALUES(?,?,?,?,?,?)").run('l1', p.id, '别急着建议', 'active', new Date(T0).toISOString(), new Date(T0).toISOString())
  const r = forgetPerson(e.db, { personId: p.id })
  assert(r.ok && r.memories === 1, '遗忘：' + JSON.stringify(r))
  eq(e.db.prepare("SELECT COUNT(*) AS c FROM person_facts WHERE status = 'current'").get().c, 0, '事实清空')
  eq(e.db.prepare("SELECT lifecycle FROM memories WHERE id = 'm1'").get().lifecycle, 'deleted', '记忆删除')
  eq(e.db.prepare("SELECT status FROM person_lessons WHERE id = 'l1'").get().status, 'retired', '课程退役')
  e.cleanup()
  return '遗忘某人'
})

await check('DATA-3', '单条记忆可忘记', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('m2', 'owner', 'user', 'episodic', '一件小事', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const r = forgetMemory(e.db, { id: 'm2' })
  assert(r.ok && r.changed === 1, '删除')
  e.cleanup()
  return '单条'
})

await check('DATA-4', '导出会脱敏手机号/邮箱', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: '电话', value: '13800138000', nowMs: T0 })
  const b = exportBundle(e.db)
  const facts = b.facts.map((f) => f.value)
  assert(facts.includes('[已脱敏]'), '应脱敏：' + JSON.stringify(facts))
  assert(!JSON.stringify(b).includes('13800138000'), '不泄露号码')
  e.cleanup()
  return '脱敏'
})

await check('DATA-IMP-1', '导出后能导入另一个库', async () => {
  const a = env()
  const p1 = resolvePerson(a.db, '阿蓝', { create: true, nowMs: T0 })
  addFact(a.db, { personId: p1.id, factKey: '城市', value: '杭州', nowMs: T0 })
  a.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('im1', 'owner', 'user', 'episodic', '一起看樱花', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const bundle = exportBundle(a.db)
  const b = env()
  const r = importBundle(b.db, { bundle })
  assert(r.ok, '导入：' + JSON.stringify(r))
  eq(Number(b.db.prepare('SELECT COUNT(*) AS c FROM memories').get().c), 1, '记忆')
  eq(Number(b.db.prepare("SELECT COUNT(*) AS c FROM person_facts WHERE status = 'current'").get().c), 1, '事实')
  a.cleanup(); b.cleanup()
  return '导入'
})

await check('SCOPE-1', '按卡权限：默认不共享到外出', async () => {
  const e = env()
  eq(getScope(e.db).hostRead, true, '默认可读')
  eq(canShareToOuting(e.db), false, '默认不共享')
  const r = setScope(e.db, { shareToOuting: true, teach: false })
  assert(r.ok && r.shareToOuting === true && r.teach === false, '设置：' + JSON.stringify(r))
  eq(canShareToOuting(e.db), true, '显式允许')
  e.cleanup()
  return '权限'
})

await check('DEL-2', '删除分级：软删保留，硬删物理移除', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('d1', 'owner', 'user', 'episodic', '软删', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('d2', 'owner', 'user', 'episodic', '硬删', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  assert(forgetMemory(e.db, { id: 'd1' }).hard === false, '软删')
  assert(forgetMemory(e.db, { id: 'd2', hard: true }).hard === true, '硬删')
  assert(e.db.prepare('SELECT id FROM memories WHERE id = ?').get('d1'), '软删仍在')
  assert(!e.db.prepare('SELECT id FROM memories WHERE id = ?').get('d2'), '硬删没了')
  e.cleanup()
  return '分级'
})

await check('PERF-1', '常用查询索引存在（schema 18）', async () => {
  const e = env()
  const names = e.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name)
  for (const n of ['idx_mem_created', 'idx_mem_origin', 'idx_pf_person_status']) assert(names.includes(n), '缺索引 ' + n + '：' + names.join(','))
  e.cleanup()
  return '索引'
})

await check('MEM-MM-1', '记忆可挂图片引用，不塞正文', async () => {
  const e = env()
  const r = attachMedia(e.db, { memoryId: 'm1', kind: 'image', ref: 'file:///a.png', desc: '书店门口', nowMs: T0 })
  assert(r.ok, '挂引用')
  eq(mediaFor(e.db, 'm1').length, 1, '按记忆查')
  eq(mediaFor(e.db, 'm1')[0].desc, '书店门口', '描述')
  e.cleanup()
  return '多模态引用'
})

await check('CARD-BACKUP-1', '卡级备份：快照 + 卡 markdown + 清单', async () => {
  const e = env()
  const root = cardBackupRoot(path.join(e.mind.dataDir, '..'))
  const r = backupCard({ cardId: 'c1', dataDir: e.mind.dataDir, cardMarkdown: '# 卡\n', destRoot: root, nowMs: T0 })
  assert(r.ok, '备份：' + JSON.stringify(r))
  const list = listCardBackups(root)
  eq(list.length, 1, '列表')
  assert(list[0].cardId === 'c1' && list[0].created, '清单')
  assert(fs.existsSync(path.join(list[0].dir, 'mind.db')), 'db 快照')
  e.cleanup()
  return '卡备份'
})

await check('PRIVACY-1', '隐私仪表盘：敏感计数', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, sensitivity, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run('p1', 'owner', 'user', 'episodic', '敏感事', 'heard', 'observed', 'sensitive', 'active', 'none', new Date(T0).toISOString())
  const r = privacyReport(e.db)
  assert(r.memories >= 1 && r.sensitive >= 1, '报告：' + JSON.stringify(r))
  e.cleanup()
  return '隐私'
})

await check('BOOK-1', '记忆书 HTML：含记忆与人物', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('b1', 'owner', 'user', 'episodic', '一起去书店', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const r = buildMemoryBook(e.db, { name: '小樱', nowMs: T0 })
  assert(r.ok && r.html.includes('小樱的记忆书') && r.html.includes('一起去书店'), '记忆书：' + r.html.slice(0, 120))
  e.cleanup()
  return '记忆书'
})

await check('DIAG-1', '诊断包不含正文/凭据', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('dg1', 'owner', 'user', 'episodic', '不该出现在诊断包里的正文', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const pack = buildDiagnosticsPack({ dataDir: e.mind.dataDir, cards: [{ id: 'c1', name: '小樱', dataDir: e.mind.dataDir }], nowMs: T0 })
  assert(pack.ok && pack.app && pack.cards.length === 1, '结构：' + JSON.stringify(pack).slice(0, 160))
  assert(!JSON.stringify(pack).includes('不该出现'), '不得含正文')
  e.cleanup()
  return '诊断包'
})

await check('DATA-CHECK-1', '数据自检：库版本与缺失卡库', async () => {
  const e = env()
  const r = dataCheck({ dataDir: e.mind.dataDir, cards: [{ id: 'c1', dataDir: path.join(e.mind.dataDir, 'no-such') }], expectedVersion: 18 })
  assert(r.actual >= 18, '版本：' + JSON.stringify(r))
  assert(r.issues.some((x) => x.code === 'card_db_missing'), '缺失卡库')
  e.cleanup()
  return '自检'
})

await check('SEARCH-1', '全局搜索：卡/记忆/人物分组', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('s1', 'owner', 'user', 'episodic', '一起去书店', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  resolvePerson(e.db, '书店老板', { create: true, nowMs: T0 })
  const r = searchAll({ db: e.db, cards: [{ id: 'c1', name: '小樱', oneLine: '爱逛书店' }], q: '书店' })
  assert(r.cards.length === 1 && r.memories.length === 1 && r.persons.length === 1, '分组：' + JSON.stringify(r))
  assert(searchAll({ db: e.db, cards: [], q: '' }).cards.length === 0, '空查询')
  e.cleanup()
  return '搜索'
})

await check('CONFLICT-1', '同一 fact_key 不同值算冲突', async () => {
  const e = env()
  const ins = e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, fact_key, value, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
  ins.run('cf1', 'owner', 'user', 'semantic', '她说生日在三月', 'heard', 'observed', 'active', 'none', 'person.birthday', '三月', new Date(T0).toISOString())
  ins.run('cf2', 'owner', 'user', 'semantic', '她又说生日在四月', 'heard', 'observed', 'active', 'none', 'person.birthday', '四月', new Date(T0 + 1000).toISOString())
  const list = findConflicts(e.db)
  assert(list.length === 1 && list[0].values.length === 2, '冲突：' + JSON.stringify(list))
  e.cleanup()
  return '冲突'
})

await check('VERSION-1', '保存旧版本，可回滚', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ver-'))
  const lib = createCardLibrary({ root })
  const made = lib.create({ markdown: buildCardMarkdown({ name: '旧名', one_line: 'x' }) })
  lib.update(made.id, buildCardMarkdown({ name: '新名', one_line: 'x' }))
  const versions = lib.listVersions(made.id)
  assert(versions.length >= 1, '应有旧版本')
  const r = lib.rollbackVersion(made.id, versions[0].file)
  assert(r.ok && lib.parse(made.id).name === '旧名', '回滚：' + JSON.stringify(r))
  fs.rmSync(root, { recursive: true, force: true })
  return '版本回滚'
})

await check('RESTORE-1', '备份可校验并恢复新目录', async () => {
  const e = env()
  const made = createBackup({ dataDir: e.mind.dataDir, destRoot: path.join(e.mind.dataDir, 'backups'), nowMs: T0 })
  assert(made.ok, '备份：' + JSON.stringify(made))
  const dest = path.join(e.mind.dataDir, 'restored')
  const r = restoreBackup({ dir: made.dir, destDir: dest, nowMs: T0 })
  assert(r.ok && r.restored.length > 0, '恢复：' + JSON.stringify(r))
  assert(fs.existsSync(path.join(dest, 'manifest.json')) || fs.existsSync(path.join(dest, 'mind.db')), '目标应有文件')
  e.cleanup()
  return '恢复'
})

await check('GRAPH-1', '关系网 nodes/edges', async () => {
  const g = relationGraph({ relations: [{ subject_ref: 'p1', kind: 'friend', strength: 0.7 }], persons: [{ id: 'p1', name: '阿蓝' }] })
  assert(g.nodes.some((n) => n.id === 'self') && g.nodes.some((n) => n.label === '阿蓝'), '节点：' + JSON.stringify(g))
  assert(g.edges.length === 1 && g.edges[0].to === 'p1' && g.edges[0].kind === 'friend', '边')
  return '关系网'
})

await check('HOST-1', '宿主能力明确降级，不假装', async () => {
  const c = hostCapabilities()
  assert(c.ok && c.caps.notify === 'unsupported' && c.supported.length === 0, '能力：' + JSON.stringify(c))
  const n = notifyHost({ title: 'x' })
  assert(n.ok === false && n.reason === 'host_notify_unsupported', '通知降级')
  return '宿主能力'
})

await check('RATE-1', '限流窗口：超限拒绝、过期恢复', async () => {
  resetRateLimits()
  assert(take('x', { limit: 2, windowMs: 1000, nowMs: 0 }).ok, '1')
  assert(take('x', { limit: 2, windowMs: 1000, nowMs: 1 }).ok, '2')
  const blocked = take('x', { limit: 2, windowMs: 1000, nowMs: 2 })
  assert(blocked.ok === false && blocked.retryAfterMs > 0, '超限')
  assert(take('x', { limit: 2, windowMs: 1000, nowMs: 1001 }).ok, '过期恢复')
  resetRateLimits()
  return '限流'
})

await check('FLAG-1', '功能开关可关可回滚', async () => {
  const e = env()
  assert(getFeatures(e.db).notices === true, '默认开')
  assert(setFeature(e.db, { key: 'notices', enabled: false }).ok, '关闭')
  eq(getFeatures(e.db).notices, false, '已关')
  assert(setFeature(e.db, { key: 'notices', enabled: true }).ok, '恢复')
  eq(getFeatures(e.db).notices, true, '已开')
  assert(setFeature(e.db, { key: 'nope', enabled: true }).ok === false, '未知开关')
  e.cleanup()
  return '开关'
})

await check('MUTE-1', '别再提：静音后召回排除', async () => {
  const e = env()
  const made = e.mind.memory.remember({ text: '一起去书店', gist: '一起去书店', title: '书店', salience: 0.9, sensitivity: 'normal' })
  const mid = made?.data?.id ?? made?.id ?? 'mu1'
  try { e.db.exec("INSERT INTO memory_fts(memory_fts) VALUES('rebuild')") } catch { /* ignore */ }
  const before = e.mind.memory.recall({ query: '一起去书店', k: 5 })
  assert(before.ok && before.data.hits.some((h) => h.id === mid), '召回：' + JSON.stringify(before).slice(0, 160))
  assert(muteMemory(e.db, mid).ok, '静音')
  const after = e.mind.memory.recall({ query: '书店', k: 5 })
  assert(!after.data.hits.some((h) => h.id === mid), '静音后不召回')
  assert(unmuteMemory(e.db, mid).ok && listMuted(e.db).length === 0, '取消')
  e.cleanup()
  return '静音'
})

await check('REPAIR-1', '关系修复建议按强度/类型给下一步', async () => {
  const low = repairTips([{ subject_ref: '阿蓝', kind: 'friend', strength: 0.2 }])
  assert(low[0].text.includes('问一句'), '低强度：' + JSON.stringify(low))
  const good = repairTips([{ subject_ref: '小樱', kind: 'partner', strength: 0.8 }])
  assert(good[0].text.includes('关系稳'), '高强度')
  const rival = repairTips([{ subject_ref: 'X', kind: 'rival', strength: 0.5 }])
  assert(rival[0].text.includes('边界'), '对抗')
  assert(repairTips([])[0].level === 'none', '空')
  return '修复建议'
})

await check('HEALTH-1', '关系健康度：强度+经历+学习', async () => {
  const good = relationHealth({ relations: [{ subject_ref: 'p1', kind: 'friend', strength: 0.8 }], episodesByPerson: { p1: 5 }, lessonsByPerson: { p1: 3 }, memoriesByPerson: { p1: 10 } })
  assert(good[0].score >= 0.85 && good[0].band === '稳', '高：' + JSON.stringify(good))
  const low = relationHealth({ relations: [{ subject_ref: 'p2', kind: 'friend', strength: 0.1 }] })
  assert(low[0].band === '需要维护', '低')
  return '健康度'
})

await check('DIGEST-1', '每周摘要：事实统计不编造', async () => {
  const e = env()
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('wd1', 'owner', 'user', 'episodic', '一起去书店', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  const d = weeklyDigest(e.db, { nowMs: T0, name: '小樱' })
  assert(d.memories === 1 && d.text.includes('记下 1 件事'), '摘要：' + JSON.stringify(d))
  e.cleanup()
  return '摘要'
})

await check('COLLECTION-1', '共同回忆按人物归堆', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  e.db.prepare("INSERT INTO memories(id, owner_id, scope_type, memory_type, gist, origin, epistemic_status, lifecycle, review, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('co1', 'owner', 'user', 'episodic', '一起看海', 'heard', 'observed', 'active', 'none', new Date(T0).toISOString())
  e.db.prepare('INSERT INTO person_memories(person_id, memory_id) VALUES(?,?)').run(p.id, 'co1')
  e.db.prepare("INSERT INTO person_episodes(id, person_id, at, kind, summary, created_at) VALUES(?,?,?,?,?,?)").run('ep1', p.id, new Date(T0).toISOString(), 'meet', '第一次见面', new Date(T0).toISOString())
  const list = memoryCollections(e.db)
  assert(list.length === 1 && list[0].person === '阿蓝', '合集：' + JSON.stringify(list))
  assert(list[0].memories.some((m) => m.gist === '一起看海') && list[0].episodes.some((x) => x.text === '第一次见面'), '内容')
  e.cleanup()
  return '共同回忆'
})

await check('ROOM-READ-1', '房间未读按最后已读计算', async () => {
  const rooms = [{ id: 'r1', name: '客厅', messages: [{ at: '2026-11-19T10:00:00Z' }, { at: '2026-11-19T12:00:00Z' }] }]
  eq(unreadByRoom(rooms, {})[0].unread, 2, '全未读')
  eq(unreadByRoom(rooms, { r1: '2026-11-19T11:00:00Z' })[0].unread, 1, '一条未读')
  eq(unreadByRoom(rooms, { r1: '2026-11-19T13:00:00Z' })[0].unread, 0, '全读')
  return '未读'
})

await check('QUIZ-1', '自测题来自当前事实', async () => {
  const e = env()
  const p = resolvePerson(e.db, '阿蓝', { create: true, nowMs: T0 })
  addFact(e.db, { personId: p.id, factKey: '生日', value: '三月', nowMs: T0 })
  const q = quizQuestions(e.db)
  assert(q.length === 1 && q[0].question.includes('阿蓝') && q[0].answer === '三月', '题目：' + JSON.stringify(q))
  e.cleanup()
  return '自测'
})

await check('HOST-2', '投递/唤醒明确降级，不冒充发送', async () => {
  const d = deliverHost({ text: 'hi', chunks: [{ text: 'a' }] })
  assert(d.ok === false && d.reason === 'host_deliver_unsupported' && d.chunks[0] === 'a', '投递：' + JSON.stringify(d))
  const w = wakeHost({ reason: 'open_loop', text: 'x' })
  assert(w.ok === false && w.reason === 'host_wake_unsupported', '唤醒')
  return '降级'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 导出/遗忘（DATA）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
