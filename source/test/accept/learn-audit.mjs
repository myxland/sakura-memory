#!/usr/bin/env node
/**
 * 学习层审计 / 回滚验收（LA 系列，v41 + v42）。
 *
 * 覆盖：
 * - LA-1 ~ LA-4：traits 快照、persona_audit、按审计点回滚、stance/decay 审计；
 * - LA-5：persona_audit 稳定 API（版本、字段、分页、筛选、详情）；
 * - LA-6 ~ LA-7：按天回滚（当天结束快照、时区边界、错误分支）；
 * - LA-8 ~ LA-9：30 天衰减只降权/归档、不 DELETE、可审计、可回滚；
 * - LA-10 ~ LA-11：兴趣 20 条表级约束（触发器兜底 + 写入路径）、淘汰最低权重；
 * - LA-12：按天回滚点列表（UI 数据）。
 *
 * 用法：node test/accept/learn-audit.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import {
  PERSONA_AUDIT_API_VERSION,
  LEARNED_INTEREST_LIMIT,
  ensureLearnTables,
  nudgeTraitsForLearning,
  listPersonaAudit,
  listPersonaAuditPage,
  getPersonaAudit,
  listLearnRollbackDays,
  rollbackToAudit,
  rollbackLearned,
  rollbackLearnedToDay,
  resolveLearnDayWindow,
  snapshotTraits,
  recordPersonaAudit,
  promoteInterest,
  promoteStance,
  decayLearned,
  clearLearned,
  importLearned,
  listLearned,
  listLearnedAll,
  learnBrief,
} from '../../lib/learn/autonomous.js'
import { initTraits } from '../../lib/persona/traits.js'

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
const near = (a, b, m, eps = 1e-9) => { if (Math.abs(Number(a) - Number(b)) > eps) throw new Error(`${m}: 期望 ${b}，实际 ${a}`) }

const T0 = Date.parse('2026-11-20T09:00:00+08:00')
const NOW = Date.parse('2026-11-22T12:00:00+08:00')
const iso = (ms) => new Date(ms).toISOString()

function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `la-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  ensureLearnTables(mind.db)
  initTraits(mind.db)
  return {
    mind,
    db: mind.db,
    cleanup() {
      try { mind.close?.() } catch { /* ignore */ }
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ }
    },
  }
}

const topics = (db) => listLearned(db).interests.map((x) => x.topic).sort()

await check('LA-1', 'traits 快照 + nudge 审计 + 按审计点回滚', () => {
  const e = env('1')
  try {
    const beforeSnapshot = snapshotTraits(e.db)
    const r = nudgeTraitsForLearning(e.db, { delta: 0.1, reason: 'test', nowMs: T0 })
    assert(r.ok && r.applied.length > 0, JSON.stringify(r))
    const a = listPersonaAudit(e.db).find((x) => x.action === 'trait_nudge')
    assert(a, 'missing audit')
    assert(a.before?.traits && a.after?.traits, 'traits snapshot 缺失')
    assert(JSON.stringify(a.before.traits) !== JSON.stringify(a.after.traits), 'traits 未变化')
    assert(Object.keys(beforeSnapshot).length > 0, 'snapshot')
    const rb = rollbackToAudit(e.db, a.id, T0 + 1000)
    assert(rb.ok && rb.traits > 0, JSON.stringify(rb))
    const restored = snapshotTraits(e.db)
    assert(Object.keys(restored).every((k) => restored[k] === beforeSnapshot[k]), JSON.stringify({ before: beforeSnapshot, restored }))
    return 'trait_nudge → rollback'
  } finally { e.cleanup() }
})

await check('LA-2', 'rollbackLearned audit 入口', () => {
  const e = env('2')
  try {
    recordPersonaAudit(e.db, { action: 'test', before: { interests: [], styles: [], stances: [], traits: snapshotTraits(e.db) }, after: { interests: [], styles: [], stances: [], traits: snapshotTraits(e.db) }, source: 't', nowMs: T0 })
    const id = listPersonaAudit(e.db)[0].id
    const r = rollbackLearned(e.db, { kind: 'audit', key: id, nowMs: T0 })
    assert(r.ok, JSON.stringify(r))
    return 'kind=audit'
  } finally { e.cleanup() }
})

await check('LA-3', 'stance 升级写完整快照并审计', () => {
  const e = env('3')
  try {
    const r = promoteStance(e.db, { topic: '自由', view: '重要', force: true, nowMs: T0 })
    assert(r.ok, JSON.stringify(r))
    const a = listPersonaAudit(e.db).find((x) => x.action === 'promote_stance')
    assert(a, 'audit')
    assert(a.after.stances.length === 1 && a.after.stances[0].topic === '自由', JSON.stringify(a.after.stances))
    assert(typeof a.after.stances[0].sources_json === 'string', 'sources_json 应保留')
    assert(a.summary.stances === 1, JSON.stringify(a.summary))
    return 'promote_stance'
  } finally { e.cleanup() }
})

await check('LA-4', 'decay 审计可列出', () => {
  const e = env('4')
  try {
    const r = decayLearned(e.db, { nowMs: NOW, days: 30 })
    assert(r.ok && r.removed === 0, JSON.stringify(r))
    const a = listPersonaAudit(e.db).find((x) => x.action === 'decay')
    assert(a, 'audit')
    assert(a.after && a.summary, 'decay after 快照缺失')
    return 'decay audit'
  } finally { e.cleanup() }
})

await check('LA-5', 'persona_audit 稳定 API：版本/字段/分页/筛选/详情', () => {
  const e = env('5')
  try {
    recordPersonaAudit(e.db, { action: 'promote_interest', before: { interests: [], styles: [], stances: [], traits: { curiosity: 50 } }, after: { interests: [{ topic: '审计', weight: 0.5, archived: 0 }], styles: [], stances: [], traits: { curiosity: 50 } }, source: '审计', nowMs: T0 })
    recordPersonaAudit(e.db, { action: 'decay', before: { interests: [{ topic: '审计', weight: 0.5, archived: 0 }], styles: [], stances: [], traits: { curiosity: 50 } }, after: { interests: [{ topic: '审计', weight: 0.25, archived: 0 }], styles: [], stances: [], traits: { curiosity: 50 } }, source: 'days=30', nowMs: T0 + 1000 })

    const list = listPersonaAudit(e.db)
    assert(Array.isArray(list) && list.length === 2, 'list')
    eq(list[0].action, 'decay', '按 at 倒序')
    const item = list.find((x) => x.action === 'promote_interest')
    for (const k of ['id', 'at', 'action', 'source', 'before_json', 'after_json', 'before', 'after', 'beforeSummary', 'afterSummary', 'summary', 'delta', 'rollbackable', 'schemaVersion']) {
      assert(Object.hasOwn(item, k), `缺字段 ${k}`)
    }
    eq(item.schemaVersion, PERSONA_AUDIT_API_VERSION, 'schemaVersion')
    eq(item.before.interests.length, 0, 'before 解析')
    eq(item.after.interests[0].topic, '审计', 'after 解析')
    eq(item.summary.interests, 1, 'summary')
    eq(item.delta.interests, 1, 'delta')
    eq(item.rollbackable, true, 'rollbackable')
    eq(typeof item.before_json, 'string', '原始 JSON 保留（兼容旧调用）')
    eq(JSON.parse(item.before_json).interests.length, 0, '原始 JSON 可解析')

    const page1 = listPersonaAuditPage(e.db, { limit: 1, offset: 0 })
    assert(page1.ok && page1.version === PERSONA_AUDIT_API_VERSION, 'page')
    eq(page1.total, 2, 'total')
    eq(page1.items.length, 1, 'limit')
    const page2 = listPersonaAuditPage(e.db, { limit: 1, offset: 1 })
    eq(page2.items.length, 1, 'offset')
    assert(page2.items[0].id !== page1.items[0].id, '分页不重复')

    eq(listPersonaAudit(e.db, { action: 'decay' }).length, 1, 'action 筛选')
    eq(listPersonaAudit(e.db, { action: 'nope' }).length, 0, '无匹配')
    const detail = getPersonaAudit(e.db, item.id)
    assert(detail && detail.id === item.id && detail.summary.interests === 1, '详情')
    eq(getPersonaAudit(e.db, 'missing'), null, '不存在返回 null')
    return `v${PERSONA_AUDIT_API_VERSION} / 14 字段`
  } finally { e.cleanup() }
})

await check('LA-6', '按天回滚：恢复到当天结束快照，次日变更不生效', () => {
  const e = env('6')
  try {
    const d1b = Date.parse('2026-11-20T21:00:00+08:00')
    const d2 = Date.parse('2026-11-21T10:00:00+08:00')
    promoteInterest(e.db, { topic: 'A', force: true, nowMs: T0 })
    promoteInterest(e.db, { topic: 'B', force: true, nowMs: d1b })
    const day1Audit = listPersonaAudit(e.db)[0]
    const day1Traits = day1Audit.after.traits
    assert(day1Traits && Object.keys(day1Traits).length > 0, 'day1 traits')

    nudgeTraitsForLearning(e.db, { delta: 0.1, reason: 'day2', nowMs: d2 })
    promoteInterest(e.db, { topic: 'C', force: true, nowMs: d2 })
    eq(topics(e.db).join(','), 'A,B,C', '回滚前')

    const r = rollbackLearnedToDay(e.db, { day: '2026-11-20', nowMs: NOW })
    assert(r.ok, JSON.stringify(r))
    eq(r.day, '2026-11-20', 'day')
    eq(r.restoredFrom, day1Audit.id, '取当天最后一条审计')
    eq(topics(e.db).join(','), 'A,B', '次日 C 被回滚')
    eq(JSON.stringify(snapshotTraits(e.db)), JSON.stringify(day1Traits), 'traits 一并回滚')

    const rd = listPersonaAudit(e.db).find((x) => x.action === 'rollback_day')
    assert(rd, 'rollback_day 审计')
    eq(rd.source, '2026-11-20', '审计 source')
    eq(rd.after.interests.length, 2, '审计 after 快照')

    // 回滚到次日：11-21 的最后一条审计（C 的升级）应恢复 A/B/C。
    const r2 = rollbackLearnedToDay(e.db, { day: '2026-11-21', nowMs: NOW })
    assert(r2.ok, JSON.stringify(r2))
    eq(topics(e.db).join(','), 'A,B,C', '次日快照')
    return `${r.restoredFrom.slice(0, 8)}… → A,B`
  } finally { e.cleanup() }
})

await check('LA-7', '按天回滚边界：本地午夜、时区、非法/未来/无快照', () => {
  const e = env('7')
  try {
    const inside = Date.parse('2026-11-20T23:30:00+08:00')
    const outside = Date.parse('2026-11-21T00:10:00+08:00')
    promoteInterest(e.db, { topic: '边界内', force: true, nowMs: inside })
    promoteInterest(e.db, { topic: '边界外', force: true, nowMs: outside })

    const hk = rollbackLearnedToDay(e.db, { day: '2026-11-20', nowMs: NOW })
    assert(hk.ok, JSON.stringify(hk))
    eq(topics(e.db).join(','), '边界内', '本地日边界')

    // UTC 口径下两条都在 11-20（本地 23:30 = 15:30Z；次日 00:10 = 16:10Z）。
    const utc = rollbackLearnedToDay(e.db, { day: '2026-11-20', tz: 'UTC', nowMs: NOW })
    assert(utc.ok, JSON.stringify(utc))
    eq(topics(e.db).join(','), '边界内,边界外', 'tz 覆盖生效')

    eq(resolveLearnDayWindow('2026-02-31'), null, '不存在的日期')
    eq(rollbackLearnedToDay(e.db, { day: '2026-02-31', nowMs: NOW }).reason, 'bad_day', 'bad_day')
    eq(rollbackLearnedToDay(e.db, { day: 'not-a-day', nowMs: NOW }).reason, 'bad_day', 'bad_format')
    eq(rollbackLearnedToDay(e.db, { day: '2026-11-01', nowMs: NOW }).reason, 'no_snapshot', '无快照')
    eq(rollbackLearnedToDay(e.db, { day: '2026-11-30', nowMs: NOW }).reason, 'future_day', '未来日')
    return 'HK/UTC/no_snapshot/future_day'
  } finally { e.cleanup() }
})

await check('LA-8', '30 天衰减只降权/归档：不删行、可审计、不进注入', () => {
  const e = env('8')
  try {
    const old = iso(T0 - 60 * 86400000)
    const ins = e.db.prepare('INSERT INTO learned_interests(topic, weight, sources_json, first_seen, last_seen) VALUES(?,?,?,?,?)')
    ins.run('新鲜', 0.8, '[]', iso(T0), iso(T0))
    ins.run('陈旧', 0.08, '[]', old, old)
    ins.run('极旧', 0.02, '[]', old, old)
    e.db.prepare('INSERT INTO learned_styles(pattern, weight, sources_json, first_seen, last_seen) VALUES(?,?,?,?,?)').run('旧表达', 0.06, '[]', old, old)
    e.db.prepare('INSERT INTO learned_stances(topic, view, weight, sources_json, first_seen, last_seen) VALUES(?,?,?,?,?,?)').run('旧观点', '旧说法', 0.08, '[]', old, old)

    const r = decayLearned(e.db, { nowMs: T0, days: 30 })
    assert(r.ok, JSON.stringify(r))
    eq(r.removed, 0, '不得硬删')
    eq(r.archivedInterests, 2, '兴趣归档数')
    eq(r.archivedStyles, 1, '表达归档数')
    eq(r.archivedStances, 1, '观点归档数')

    const getI = (topic) => e.db.prepare('SELECT * FROM learned_interests WHERE topic = ?').get(topic)
    eq(getI('新鲜').archived, 0, '新鲜不归档')
    near(getI('新鲜').weight, 0.8, '新鲜不变')
    eq(getI('陈旧').archived, 1, '陈旧归档')
    near(getI('陈旧').weight, 0.04, '陈旧降权')
    assert(getI('陈旧').archived_at && getI('陈旧').archive_reason === 'decay', '归档标记')
    eq(getI('极旧').archived, 1, '极旧归档')
    near(getI('极旧').weight, 0.01, '极旧降权')
    eq(e.db.prepare('SELECT COUNT(*) c FROM learned_interests').get().c, 3, '行数不变（没有 DELETE）')
    eq(e.db.prepare('SELECT COUNT(*) c FROM learned_styles').get().c, 1, '表达行数不变')
    eq(e.db.prepare('SELECT COUNT(*) c FROM learned_stances').get().c, 1, '观点行数不变')
    near(e.db.prepare("SELECT weight FROM learned_styles WHERE pattern = '旧表达'").get().weight, 0.03, '表达降权')
    near(e.db.prepare("SELECT weight FROM learned_stances WHERE topic = '旧观点'").get().weight, 0.04, '观点降权')

    eq(listLearned(e.db).interests.length, 1, '归档不进 active')
    eq(listLearned(e.db).styles.length, 0, '归档表达不进 active')
    const all = listLearnedAll(e.db)
    eq(all.interests.length, 3, '全量口径保留归档行')
    eq(all.interests.filter((x) => x.archived === 1).length, 2, '全量口径带归档标记')
    assert(!learnBrief(e.db).includes('陈旧'), '归档不进注入')

    const a = listPersonaAudit(e.db).find((x) => x.action === 'decay')
    assert(a && a.afterSummary.archivedInterests === 2, '审计 after 含归档数')
    const payload = JSON.parse(e.db.prepare("SELECT payload_json FROM learn_audit WHERE action = 'decay' ORDER BY rowid DESC LIMIT 1").get().payload_json)
    eq(payload.removed, 0, 'learn_audit 记录 removed=0')
    eq(payload.archived, 4, 'learn_audit 记录归档数')

    // 再次衰减：归档行不重复降权/归档。
    const w = getI('陈旧').weight
    const r2 = decayLearned(e.db, { nowMs: T0 + 1000, days: 30 })
    eq(r2.faded, 0, '归档行不重复降权')
    eq(r2.archived, 0, '归档行不重复归档')
    near(getI('陈旧').weight, w, '权重保持')
    return '3 兴趣保留 / 2 归档'
  } finally { e.cleanup() }
})

await check('LA-9', '衰减可回滚：审计点恢复权重与归档标记', () => {
  const e = env('9')
  try {
    const old = iso(T0 - 60 * 86400000)
    e.db.prepare('INSERT INTO learned_interests(topic, weight, sources_json, first_seen, last_seen) VALUES(?,?,?,?,?)').run('陈旧', 0.08, '[]', old, old)
    const d = decayLearned(e.db, { nowMs: T0, days: 30 })
    assert(d.ok && d.archivedInterests === 1, JSON.stringify(d))
    const a = listPersonaAudit(e.db).find((x) => x.action === 'decay')
    const rb = rollbackToAudit(e.db, a.id, T0 + 1000)
    assert(rb.ok, JSON.stringify(rb))
    const row = e.db.prepare("SELECT * FROM learned_interests WHERE topic = '陈旧'").get()
    eq(row.archived, 0, '归档标记恢复')
    near(row.weight, 0.08, '权重恢复')
    assert(listLearned(e.db).interests.some((x) => x.topic === '陈旧'), '重新进入 active')
    const ra = listPersonaAudit(e.db).find((x) => x.action === 'rollback_audit')
    assert(ra && ra.afterSummary.archivedInterests === 0, '回滚本身可审计')
    return 'weight 0.04 → 0.08 / archived 1 → 0'
  } finally { e.cleanup() }
})

await check('LA-10', '兴趣 20 条表级约束：直接 INSERT 也被 SQLite 触发器限制', () => {
  const e = env('10')
  try {
    const at = iso(T0)
    const ins = e.db.prepare('INSERT INTO learned_interests(topic, weight, sources_json, first_seen, last_seen) VALUES(?,?,?,?,?)')
    for (let i = 1; i <= 25; i += 1) ins.run(`直接${i}`, i / 100, '[]', at, at)
    const total = Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests').get().c)
    eq(total, LEARNED_INTEREST_LIMIT, '表内总行数')
    const active = Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests WHERE archived = 0').get().c)
    eq(active, LEARNED_INTEREST_LIMIT, '活跃行数')
    const min = Number(e.db.prepare('SELECT MIN(weight) m FROM learned_interests').get().m)
    assert(min >= 0.06 - 1e-9, `最低权重应 >= 0.06，实际 ${min}`)
    eq(e.db.prepare("SELECT 1 x FROM learned_interests WHERE topic = '直接1'").get() ?? null, null, '最低权重被淘汰')
    assert(e.db.prepare("SELECT 1 x FROM learned_interests WHERE topic = '直接25'").get(), '最高权重保留')
    return `25 次直接 INSERT → ${total}`
  } finally { e.cleanup() }
})

await check('LA-11', '写入路径上限：promote/import 超限淘汰最低权重', () => {
  const e = env('11')
  try {
    for (let i = 0; i < 25; i += 1) promoteInterest(e.db, { topic: `路径${i}`, force: true, nowMs: T0 + i })
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests').get().c), 20, 'promote 后表内 20')
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests WHERE archived = 0').get().c), 20, 'promote 后活跃 20')

    const at = iso(T0)
    const payload = {
      learned: {
        interests: Array.from({ length: 25 }, (_, i) => ({ topic: `导入${i}`, weight: (i + 1) / 100, first_seen: at, last_seen: at })),
        styles: [],
        stances: [],
      },
    }
    const im = importLearned(e.db, payload, { merge: false, nowMs: T0 })
    assert(im.ok, JSON.stringify(im))
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests').get().c), 20, 'import 后表内 20')
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests WHERE archived = 0').get().c), 20, 'import 后活跃 20')
    const min = Number(e.db.prepare('SELECT MIN(weight) m FROM learned_interests').get().m)
    assert(min >= 0.06 - 1e-9, `最低权重应 >= 0.06，实际 ${min}`)

    const c = clearLearned(e.db)
    assert(c.ok, JSON.stringify(c))
    const clearAudit = listPersonaAudit(e.db).find((x) => x.action === 'clear')
    assert(clearAudit && clearAudit.after.interests.length === 0, '清空也写审计快照')
    return '25 promote + 25 import → 20'
  } finally { e.cleanup() }
})

await check('LA-12', '按天回滚点列表（UI 数据）', () => {
  const e = env('12')
  try {
    const d1b = Date.parse('2026-11-20T21:00:00+08:00')
    const d2 = Date.parse('2026-11-21T10:00:00+08:00')
    promoteInterest(e.db, { topic: 'A', force: true, nowMs: T0 })
    promoteInterest(e.db, { topic: 'B', force: true, nowMs: d1b })
    promoteInterest(e.db, { topic: 'C', force: true, nowMs: d2 })

    const days = listLearnRollbackDays(e.db, { tz: 'Asia/Hong_Kong' })
    eq(days.length, 2, '两天')
    eq(days[0].day, '2026-11-21', '新的一天在前')
    eq(days[0].summary.interests, 3, '次日结束 3 条')
    eq(days[1].day, '2026-11-20', '旧的一天')
    eq(days[1].summary.interests, 2, '当天结束 2 条')
    eq(getPersonaAudit(e.db, days[0].auditId).source, 'C', '取当天最后一条')
    eq(getPersonaAudit(e.db, days[1].auditId).source, 'B', '取当天最后一条')
    assert(days.every((x) => x.schemaVersion === PERSONA_AUDIT_API_VERSION && x.summary), '字段')
    return days.map((x) => `${x.day}:${x.summary.interests}`).join(' / ')
  } finally { e.cleanup() }
})

await check('LA-13', '非快照审计（learn_core_conflict）不当回滚点', () => {
  const e = env('13')
  try {
    promoteInterest(e.db, { topic: 'A', force: true, nowMs: T0 })
    const promoteAudit = listPersonaAudit(e.db).find((x) => x.action === 'promote_interest')
    recordPersonaAudit(e.db, { action: 'learn_core_conflict', before: {}, after: { rejected: [{ topic: '冲突', reason: 'core_conflict' }] }, source: 'https://example.com/x', nowMs: T0 + 1000 })

    const core = listPersonaAudit(e.db).find((x) => x.action === 'learn_core_conflict')
    eq(core.rollbackable, false, '纯记录审计不可回滚')
    eq(core.summary.interests, 0, '无学习快照')

    const r = rollbackLearnedToDay(e.db, { day: '2026-11-20', nowMs: NOW })
    assert(r.ok, JSON.stringify(r))
    eq(r.restoredFrom, promoteAudit.id, '跳过非快照审计')
    eq(topics(e.db).join(','), 'A', '没有被清空')
    const days = listLearnRollbackDays(e.db)
    const day1120 = days.find((x) => x.day === '2026-11-20')
    assert(day1120 && day1120.auditId === promoteAudit.id, '可回滚点列表也跳过')
    assert(days.every((x) => x.summary.interests === 1), '每天都有快照')
    return 'core_conflict 跳过'
  } finally { e.cleanup() }
})

await check('LA-14', '按天回滚可撤销次日衰减（恢复活跃状态）', () => {
  const e = env('14')
  try {
    const day2 = Date.parse('2026-11-21T10:00:00+08:00')
    promoteInterest(e.db, { topic: 'A', force: true, nowMs: T0 })
    // v42-15~20：人工采纳（force）现在给保底权重 0.4，不再靠「权重 0 必被归档」；
    // 这里显式造一条「30 天没见 + 低权重」的行，衰减条件仍然成立。
    e.db.prepare("UPDATE learned_interests SET last_seen = ?, weight = 0.08 WHERE topic = 'A'").run(iso(T0 - 60 * 86400000))
    const d = decayLearned(e.db, { nowMs: day2, days: 30 })
    assert(d.ok && d.archivedInterests === 1, JSON.stringify(d))
    eq(e.db.prepare("SELECT archived FROM learned_interests WHERE topic = 'A'").get().archived, 1, '次日被归档')

    const r = rollbackLearnedToDay(e.db, { day: '2026-11-20', nowMs: NOW })
    assert(r.ok, JSON.stringify(r))
    eq(e.db.prepare("SELECT archived FROM learned_interests WHERE topic = 'A'").get().archived, 0, '回滚恢复活跃')
    assert(listLearned(e.db).interests.some((x) => x.topic === 'A'), '重新进入 active')
    return 'archived 1 → 0'
  } finally { e.cleanup() }
})

await check('LA-15', '衰减归档 + 新写入后总行数仍 ≤20（最低权重先淘汰）', () => {
  const e = env('15')
  try {
    const old = iso(T0 - 60 * 86400000)
    const ins = e.db.prepare('INSERT INTO learned_interests(topic, weight, sources_json, first_seen, last_seen) VALUES(?,?,?,?,?)')
    for (let i = 0; i < 20; i += 1) ins.run(`旧${i}`, 0.08 + i * 0.001, '[]', old, old)
    const d = decayLearned(e.db, { nowMs: T0, days: 30 })
    assert(d.ok && d.archivedInterests === 20, JSON.stringify(d))
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests').get().c), 20, '衰减后 20')

    // 5 条新学习（权重高于归档行）把总行数顶到 25，触发器应淘汰最低的归档行。
    for (let i = 0; i < 5; i += 1) ins.run(`新${i}`, 0.8 + i * 0.01, '[]', iso(T0 + 1000), iso(T0 + 1000))
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests').get().c), 20, '总行数封顶')
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests WHERE archived = 0').get().c), 5, '5 条新学习')
    eq(Number(e.db.prepare('SELECT COUNT(*) c FROM learned_interests WHERE archived = 1').get().c), 15, '归档保留剩余容量')
    return '20 归档 + 5 新 → 总 20'
  } finally { e.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 学习审计 / 回滚（LA，v41 + v42）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
