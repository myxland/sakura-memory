#!/usr/bin/env node
/**
 * 学习层 15–20 库层验收（LR 系列，v42 批量 2）。
 *
 * 覆盖：
 * - LR-1 ~ LR-4：同来源「连续」3 天升级（纯函数门槛 + 断档拒绝 + 跨来源回归）；
 * - LR-5 ~ LR-7：来源权重配置读写、升级按权重、白名单参与升级；
 * - LR-8 ~ LR-11：候选审核后端（单条 approve/reject、批量、审核历史、状态统计）；
 * - LR-12 ~ LR-13：learned_stances 列表/分页/摘要；
 * - LR-14 ~ LR-16：学习历史图表数据（按天、按周、空库）；
 * - LR-17：自动发现多来源（配置 + 可注入 fetch/adapter）；
 * - LR-18：学习层总体摘要。
 *
 * 用法：node test/accept/learn-review.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { initTraits } from '../../lib/persona/traits.js'
import { recordTokenUsage } from '../../lib/cards/tokens.js'
import {
  CANDIDATE_STATUS,
  LEARNED_STANCES_API_VERSION,
  LEARN_HISTORY_CHART_VERSION,
  MANUAL_PROMOTE_WEIGHT,
  PROMOTE_MIN_CONSECUTIVE_DAYS,
  PROMOTE_MIN_SOURCES,
  autoDiscoveryPlan,
  discoverForAuto,
  discoverySourceCatalog,
  effectiveSourceWeight,
  ensureLearnTables,
  evaluatePromotionGate,
  ingestArticle,
  isoWeekKey,
  learnDiscoverySources,
  learnHistoryChart,
  learnSourceAllow,
  learnSourceWeights,
  learnedStancesPage,
  learnedSummary,
  listCandidateReviews,
  listCandidateViews,
  listLearned,
  listLearnedStances,
  listPersonaAudit,
  longestConsecutiveRun,
  mondayOf,
  promoteInterest,
  promoteStance,
  promoteStyle,
  reviewCandidate,
  reviewCandidates,
  setLearnDiscoverySources,
  setLearnSourceAllow,
  setLearnSourceWeights,
  storeCandidates,
  summarizeCandidates,
  summarizeLearnedStances,
} from '../../lib/learn/autonomous.js'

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
const iso = (ms) => new Date(ms).toISOString()

const DAY = 86400000
const T0 = Date.parse('2026-11-20T09:00:00+08:00')
const day = (n) => T0 + n * DAY
const TZ = 'Asia/Hong_Kong'
const TEXT = '这是一篇足够长的测试文章，用来验证学习层的素材入库、候选审核与升级判定。'
const TEXT2 = '这是另一篇足够长的测试文章，用来验证同一来源连续多天的学习升级判定。'

function env(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `lr-${label}-`))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: TZ })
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

/** 入库一篇素材（同一来源可用不同 URL 模拟不同文章）。 */
function addArticle(db, { source, url, nowMs, text = TEXT }) {
  const r = ingestArticle(db, { source, url, title: 't', text, nowMs })
  assert(r.ok && r.id, '入库失败：' + JSON.stringify(r))
  return r.id
}

/** 给素材挂一个候选。 */
function addCandidate(db, articleId, { kind = 'interest', key, example = '示例', nowMs }) {
  const item = kind === 'style'
    ? { kind, pattern: key, example, confidence: 0.8 }
    : { kind, topic: key, example, confidence: 0.8 }
  const payload = {
    articleId,
    interests: kind === 'interest' ? [item] : [],
    styles: kind === 'style' ? [item] : [],
    stances: kind === 'stance' ? [item] : [],
    nowMs,
  }
  const r = storeCandidates(db, payload)
  assert(r.ok, '候选入库失败：' + JSON.stringify(r))
}

function seedDays(db, { source = 'tieba', topic, kind = 'interest', days = [0, 1, 2], base = 'seed' }) {
  return days.map((d) => {
    const id = addArticle(db, { source, url: `https://${source}.example/${base}-${topic}-${d}`, nowMs: day(d), text: TEXT })
    addCandidate(db, id, { kind, key: topic, nowMs: day(d) })
    return id
  })
}

const interestOf = (db, topic) => listLearned(db).interests.find((x) => x.topic === topic) ?? null

await check('LR-1', '升级门槛纯函数：连续 3 天 / 断档 / 跨来源 / force', () => {
  const rows3 = [
    { source: 'tieba', source_key: 'tieba', fetched_at: iso(day(0)) },
    { source: 'tieba', source_key: 'tieba', fetched_at: iso(day(1)) },
    { source: 'tieba', source_key: 'tieba', fetched_at: iso(day(2)) },
  ]
  const ok = evaluatePromotionGate(rows3)
  assert(ok.ok && ok.sources === 1 && ok.maxConsecutiveDays === 3, JSON.stringify(ok))
  eq(ok.minSources, PROMOTE_MIN_SOURCES, 'minSources')
  eq(ok.minConsecutiveDays, PROMOTE_MIN_CONSECUTIVE_DAYS, 'minConsecutiveDays')

  const gap = evaluatePromotionGate([rows3[0], rows3[1], { source: 'tieba', source_key: 'tieba', fetched_at: iso(day(3)) }])
  assert(gap.ok === false && gap.reason === 'not_enough_sources', '断档不能升级：' + JSON.stringify(gap))
  eq(gap.maxConsecutiveDays, 2, '最长连续 2 天')

  const dup = evaluatePromotionGate([rows3[0], rows3[0], { ...rows3[1] }])
  eq(dup.maxConsecutiveDays, 2, '同一天重复素材不算两天')

  const cross = evaluatePromotionGate([
    { source: 'tieba', source_key: 'tieba', fetched_at: iso(T0) },
    { source: 'nga', source_key: 'nga', fetched_at: iso(T0) },
    { source: 'web', source_key: 'a.example', fetched_at: iso(T0) },
  ])
  assert(cross.ok && cross.sources === 3, '跨 3 来源：' + JSON.stringify(cross))

  const forced = evaluatePromotionGate(rows3.slice(0, 1), { force: true })
  assert(forced.ok && forced.forced === true, 'force 通过：' + JSON.stringify(forced))

  eq(longestConsecutiveRun(['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-24']), 3, '最长连续段')
  eq(longestConsecutiveRun([]), 0, '空输入')
  return '连续 3 / 断档 2 / 跨源 3 / force'
})

await check('LR-2', '同来源连续 3 天：兴趣升级 + 权重 + 来源记录', () => {
  const e = env('2')
  try {
    seedDays(e.db, { topic: '旧书店', source: 'tieba' })
    const r = promoteInterest(e.db, { topic: '旧书店', nowMs: day(2) })
    assert(r.ok, JSON.stringify(r))
    eq(r.sources, 1, '单来源')
    eq(r.maxConsecutiveDays, 3, '连续 3 天')
    near(r.weight, 0.3, 'tieba 默认权重 1 → 0.3')
    const row = e.db.prepare("SELECT * FROM learned_interests WHERE topic = '旧书店'").get()
    near(row.weight, 0.3, '落库权重')
    eq(JSON.parse(row.sources_json).join(','), 'tieba', '来源记录')
    eq(Number(e.db.prepare("SELECT COUNT(*) c FROM learn_candidates WHERE status = 'promoted'").get().c), 3, '候选全部标 promoted')
    const audit = e.db.prepare("SELECT payload_json FROM learn_audit WHERE action = 'promote_interest' ORDER BY rowid DESC LIMIT 1").get()
    eq(JSON.parse(audit.payload_json).maxConsecutiveDays, 3, '审计记录连续天数')
    return '1 来源 × 3 天 → weight 0.3'
  } finally { e.cleanup() }
})

await check('LR-3', '同来源断档 3 天不升级；同一天 3 篇也不升级', () => {
  const e = env('3')
  try {
    seedDays(e.db, { topic: '咖啡', days: [0, 1, 3], base: 'gap' })
    const gap = promoteInterest(e.db, { topic: '咖啡', nowMs: day(3) })
    assert(gap.ok === false && gap.reason === 'not_enough_sources', '断档应拒绝：' + JSON.stringify(gap))
    eq(gap.sources, 1, '单来源')
    eq(gap.maxConsecutiveDays, 2, '最长连续 2 天')
    assert(!interestOf(e.db, '咖啡'), '未写入学习层')

    seedDays(e.db, { topic: '胶片', days: [0, 0, 0], base: 'same' })
    const same = promoteInterest(e.db, { topic: '胶片', nowMs: T0 })
    assert(same.ok === false && same.maxConsecutiveDays === 1, '同一天 3 篇：' + JSON.stringify(same))
    return '断档 + 同日均拒绝'
  } finally { e.cleanup() }
})

await check('LR-4', '跨来源 3 篇仍可升级（回归）；表达同口径', () => {
  const e = env('4')
  try {
    for (const [i, source] of ['tieba', 'nga', 'zhihu'].entries()) {
      const id = addArticle(e.db, { source, url: `https://cross${i}.example/x`, nowMs: T0 })
      addCandidate(e.db, id, { key: '电影', nowMs: T0 })
    }
    const r = promoteInterest(e.db, { topic: '电影', nowMs: T0 })
    assert(r.ok && r.sources === 3, JSON.stringify(r))

    seedDays(e.db, { topic: '短句', kind: 'style', source: 'tieba' })
    const s = promoteStyle(e.db, { pattern: '短句', nowMs: day(2) })
    assert(s.ok && s.sources === 1 && s.maxConsecutiveDays === 3, JSON.stringify(s))

    seedDays(e.db, { topic: '纪录片', kind: 'stance', source: 'nga', base: 'stance' })
    const st = promoteStance(e.db, { topic: '纪录片', view: '慢一点更好', nowMs: day(2) })
    assert(st.ok && st.sources === 1 && st.maxConsecutiveDays === 3, JSON.stringify(st))
    return '来源 3 / 连续 3（风格+观点）'
  } finally { e.cleanup() }
})

await check('LR-5', '来源权重：库层读写、合并默认值、非法项忽略', () => {
  const e = env('5')
  try {
    const defaults = learnSourceWeights(e.db)
    near(defaults.tieba, 1, '默认 tieba')
    near(defaults.bilibili, 0.8, '默认 bilibili')

    const w = setLearnSourceWeights(e.db, { tieba: 1.5, bilibili: 5, 'bad key!': 1, nga: -3 })
    assert(w.ok, JSON.stringify(w))
    near(w.weights.tieba, 1.5, '覆盖生效')
    near(w.weights.bilibili, 2, '越界夹到 2')
    near(w.weights.nga, 0, '负数夹到 0')
    assert(w.ignored.length === 1, '非法键进 ignored：' + JSON.stringify(w.ignored))
    near(learnSourceWeights(e.db).web, 0.7, '未覆盖的保留默认')

    near(effectiveSourceWeight(e.db, 'tieba'), 1.5, '生效权重')
    near(effectiveSourceWeight(e.db, 'approve.example', { source: 'web' }), 0.7, '网页按 web 默认')
    near(effectiveSourceWeight(e.db, 'unknown-source'), 0.5, '未知来源 0.5')

    const arr = setLearnSourceWeights(e.db, [['zhihu', 0.2]])
    near(arr.configured.zhihu, 0.2, '数组形式')
    near(arr.configured.tieba, undefined, '替换而非累加')
    return 'tieba 1.5 / 夹紧 / 忽略 1'
  } finally { e.cleanup() }
})

await check('LR-6', '升级权重按来源权重计算', () => {
  const e = env('6')
  try {
    setLearnSourceWeights(e.db, { tieba: 2 })
    seedDays(e.db, { topic: '现场音乐', source: 'tieba', base: 'w1' })
    const hi = promoteInterest(e.db, { topic: '现场音乐', nowMs: day(2) })
    near(hi.weight, 0.6, 'tieba 2.0 → 0.6')

    setLearnSourceWeights(e.db, {})
    seedDays(e.db, { topic: '手冲咖啡', source: 'tieba', base: 'w2' })
    const lo = promoteInterest(e.db, { topic: '手冲咖啡', nowMs: day(2) })
    near(lo.weight, 0.3, '默认 1.0 → 0.3')
    assert(hi.weight > lo.weight, '权重配置应影响采纳权重')
    return '0.6 vs 0.3'
  } finally { e.cleanup() }
})

await check('LR-7', '白名单：不参与升级来源、权重为 0，空名单恢复', () => {
  const e = env('7')
  try {
    setLearnSourceAllow(e.db, ['tieba'])
    for (const [i, source] of ['tieba', 'nga', 'zhihu'].entries()) {
      const id = addArticle(e.db, { source, url: `https://allow${i}.example/x`, nowMs: T0 })
      addCandidate(e.db, id, { key: '老唱片', nowMs: T0 })
    }
    const blocked = promoteInterest(e.db, { topic: '老唱片', nowMs: T0 })
    assert(blocked.ok === false && blocked.sources === 1 && blocked.blocked === 2, '白名单应挡住 2 个来源：' + JSON.stringify(blocked))
    near(effectiveSourceWeight(e.db, 'nga'), 0, '白名单外权重 0')
    near(effectiveSourceWeight(e.db, 'tieba'), 1, '白名单内正常')
    assert(!interestOf(e.db, '老唱片'), '未写入')

    setLearnSourceAllow(e.db, [])
    eq(learnSourceAllow(e.db).length, 0, '清空白名单')
    const ok = promoteInterest(e.db, { topic: '老唱片', nowMs: T0 })
    assert(ok.ok && ok.sources === 3, '恢复后三来源：' + JSON.stringify(ok))
    return 'blocked 2 → 恢复 3'
  } finally { e.cleanup() }
})

await check('LR-8', '单条 approve：候选 promoted + 学习行 + 审计/可回滚快照', () => {
  const e = env('8')
  try {
    const art = addArticle(e.db, { source: 'web', url: 'https://approve.example/one', nowMs: T0 })
    addCandidate(e.db, art, { key: '好天气', nowMs: T0 })
    const pending = listCandidateViews(e.db)
    eq(pending.length, 1, '待审 1 条')
    const id = pending[0].id

    const r = reviewCandidate(e.db, { id, action: 'approve', note: '采纳', actor: 'ui-test', nowMs: T0 + 1000 })
    assert(r.ok && r.action === 'approve' && r.status === CANDIDATE_STATUS.promoted, JSON.stringify(r))
    eq(r.id, id, '返回候选 id')
    near(r.weight, 0.21, '网页默认 web 0.7 → 0.21')

    const row = e.db.prepare('SELECT * FROM learn_candidates WHERE id = ?').get(id)
    eq(row.status, 'promoted', '候选状态')
    assert(row.reviewed_at && row.review_actor === 'ui-test', '审核元数据')
    assert(interestOf(e.db, '好天气'), '已写入学习层')

    const audit = listCandidateReviews(e.db, { action: 'candidate_approve' })
    assert(audit.total === 1, '审核历史 1 条：' + JSON.stringify(audit.total))
    eq(audit.items[0].payload.ids[0], id, '审计记录候选 id')
    const pa = listPersonaAudit(e.db).find((x) => x.action === 'promote_interest')
    assert(pa?.rollbackable === true, '采纳后可回滚')

    const again = reviewCandidate(e.db, { id, action: 'approve', nowMs: T0 + 2000 })
    assert(again.ok === false && again.reason === 'not_pending', '重复采纳：' + JSON.stringify(again))
    return 'promoted + weight 0.21 + 审计'
  } finally { e.cleanup() }
})

await check('LR-9', '单条 reject：状态 rejected + 不可回滚记录；错误分支明确', () => {
  const e = env('9')
  try {
    const art = addArticle(e.db, { source: 'web', url: 'https://reject.example/one', nowMs: T0 })
    addCandidate(e.db, art, { key: '广告味话题', nowMs: T0 })
    const id = listCandidateViews(e.db)[0].id

    const r = reviewCandidate(e.db, { id, action: 'reject', note: '不要', actor: 'ui-test', nowMs: T0 })
    assert(r.ok && r.action === 'reject' && r.status === CANDIDATE_STATUS.rejected, JSON.stringify(r))
    eq(e.db.prepare('SELECT status FROM learn_candidates WHERE id = ?').get(id).status, 'rejected', '落库状态')
    assert(!interestOf(e.db, '广告味话题'), '拒绝不写学习层')

    const pa = listPersonaAudit(e.db).find((x) => x.action === 'candidate_reject')
    assert(pa, '拒绝写 persona_audit')
    eq(pa.rollbackable, false, '拒绝记录不是回滚点')
    eq(listPersonaAudit(e.db).filter((x) => x.action === 'candidate_reject').length >= 1, true, '保留记录')

    const again = reviewCandidate(e.db, { id, action: 'reject' })
    assert(again.ok === false && again.reason === 'not_pending', '重复拒绝')
    const bad = reviewCandidate(e.db, { id, action: 'maybe' })
    assert(bad.ok === false && bad.reason === 'bad_action', '非法动作')
    const missing = reviewCandidate(e.db, { id: 'nope', action: 'approve' })
    assert(missing.ok === false && missing.reason === 'not_found', '不存在')
    return 'rejected + 审计（不可回滚）+ 3 个错误分支'
  } finally { e.cleanup() }
})

await check('LR-10', '批量 approve/reject：计数、跳过、单条批量审计', () => {
  const e = env('10')
  try {
    const topics = ['批量一', '批量二', '批量三', '批量四']
    for (const [i, topic] of topics.entries()) {
      const art = addArticle(e.db, { source: i % 2 ? 'tieba' : 'nga', url: `https://batch${i}.example/x`, nowMs: T0 })
      addCandidate(e.db, art, { key: topic, nowMs: T0 })
    }
    const ids = listCandidateViews(e.db).map((x) => x.id)
    eq(ids.length, 4, '4 条待审')

    const rej = reviewCandidates(e.db, { ids: ids.slice(0, 2), action: 'reject', note: '批量拒', nowMs: T0 })
    assert(rej.ok && rej.rejected === 2 && rej.total === 2, JSON.stringify(rej))

    const app = reviewCandidates(e.db, { ids: [ids[2], ids[3], 'missing-id'], action: 'approve', nowMs: T0 })
    eq(app.approved, 2, '批准 2 条')
    eq(app.skipped, 0, '未请求的 missing 只体现在 total')
    eq(app.total, 2, '只处理存在的行')
    assert(app.ok, '无失败')

    const pendingLeft = listCandidateViews(e.db, { status: 'pending' })
    eq(pendingLeft.length, 0, '没有残留 pending')
    const summary = summarizeCandidates(e.db)
    eq(summary.promoted, 2, 'promoted 2')
    eq(summary.rejected, 2, 'rejected 2')
    eq(summary.total, 4, 'total 4')

    const history = listCandidateReviews(e.db)
    assert(history.total === 2, '两次批量审核 2 条历史：' + JSON.stringify(history.total))
    assert(history.items.some((x) => x.payload.batch === true && x.payload.rejected === 2), '批量审计带计数')
    assert(history.items.some((x) => x.payload.batch === true && x.payload.approved === 2), '批量批准审计带计数')

    const none = reviewCandidates(e.db, { ids: ['missing-id'], action: 'approve' })
    assert(none.ok === false && none.reason === 'not_found', '全部不存在')
    const bad = reviewCandidates(e.db, { ids, action: 'oops' })
    assert(bad.ok === false && bad.reason === 'bad_action', '非法动作')
    return '4 条 → 2 reject / 2 approve'
  } finally { e.cleanup() }
})

await check('LR-11', '候选列表稳定视图与审核列幂等', () => {
  const e = env('11')
  try {
    const art = addArticle(e.db, { source: 'tieba', url: 'https://view.example/x', nowMs: T0 })
    addCandidate(e.db, art, { key: '稳定视图', nowMs: T0 })
    const view = listCandidateViews(e.db)[0]
    for (const k of ['id', 'articleId', 'kind', 'topic', 'pattern', 'example', 'confidence', 'status', 'createdAt', 'promotedAt', 'reviewedAt', 'reviewNote', 'reviewActor']) {
      assert(k in view, `视图缺字段 ${k}`)
    }
    eq(view.status, 'pending', '状态')
    const cols = e.db.prepare('PRAGMA table_info(learn_candidates)').all().map((r) => String(r.name))
    for (const c of ['promoted_at', 'reviewed_at', 'review_note', 'review_actor']) assert(cols.includes(c), `缺列 ${c}`)
    ensureLearnTables(e.db)
    ensureLearnTables(e.db)
    eq(e.db.prepare('PRAGMA table_info(learn_candidates)').all().length, cols.length, '重复 ensure 不重复加列')
    return '字段齐全 + 幂等'
  } finally { e.cleanup() }
})

await check('LR-12', 'learned_stances 列表/分页：活跃与归档分开', () => {
  const e = env('12')
  try {
    promoteStance(e.db, { topic: '电影', view: '老片更有味道', force: true, nowMs: T0 })
    promoteStance(e.db, { topic: '音乐', view: '现场更好', force: true, nowMs: T0 })
    near(e.db.prepare("SELECT weight FROM learned_stances WHERE topic = '电影'").get().weight, MANUAL_PROMOTE_WEIGHT.stance, '人工保底权重')
    e.db.prepare("UPDATE learned_stances SET archived = 1, archived_at = ?, archive_reason = 'decay' WHERE topic = '音乐'").run(iso(T0))

    const active = listLearnedStances(e.db)
    eq(active.length, 1, '默认只看活跃')
    eq(active[0].topic, '电影', '活跃主题')
    eq(active[0].archived, false, 'archived 布尔')
    eq(active[0].schemaVersion, LEARNED_STANCES_API_VERSION, '版本字段')

    const all = listLearnedStances(e.db, { includeArchived: true })
    eq(all.length, 2, '含归档')
    eq(all.filter((x) => x.archived).length, 1, '归档 1 条')

    const archived = listLearnedStances(e.db, { status: 'archived' })
    eq(archived.length, 1, 'status=archived')
    eq(archived[0].archiveReason, 'decay', '归档原因')

    const page = learnedStancesPage(e.db, { includeArchived: true, limit: 1, offset: 1 })
    assert(page.ok, JSON.stringify(page))
    eq(page.total, 2, '分页 total')
    eq(page.items.length, 1, '分页 items')
    eq(page.version, LEARNED_STANCES_API_VERSION, '分页版本')
    return '1 活跃 / 1 归档 / 分页'
  } finally { e.cleanup() }
})

await check('LR-13', '立场摘要：主题聚合、来源分布、最近时间', () => {
  const e = env('13')
  try {
    promoteStance(e.db, { topic: '电影', view: '老片更有味道', force: true, nowMs: T0 })
    promoteStance(e.db, { topic: '电影', view: '喜剧更难拍', force: true, nowMs: day(1) })
    promoteStance(e.db, { topic: '阅读', view: '纸质更专注', force: true, nowMs: day(2) })
    const s = summarizeLearnedStances(e.db)
    eq(s.total, 3, 'total 3')
    eq(s.active, 3, 'active 3')
    eq(s.archived, 0, 'archived 0')
    eq(s.topics, 2, '2 个主题')
    eq(s.topTopics[0].topic, '电影', '权重最高主题')
    eq(s.topTopics[0].views, 2, '观点数')
    assert(s.latestSeen === iso(day(2)), '最近时间：' + s.latestSeen)
    eq(s.sources.length, 0, '无候选来源时为空')

    // 有来源时聚合来源分布（人工采纳 → force 通过，但仍记录真实来源）。
    const art = addArticle(e.db, { source: 'tieba', url: 'https://stance-src.example/x', nowMs: T0 })
    addCandidate(e.db, art, { kind: 'stance', key: '阅读', example: '纸质更专注', nowMs: T0 })
    const src = promoteStance(e.db, { topic: '阅读', view: '纸质更专注', force: true, nowMs: T0 })
    assert(src.ok && src.sources === 1, '采纳记录来源：' + JSON.stringify(src))
    const s2 = summarizeLearnedStances(e.db)
    eq(s2.sources[0].source, 'tieba', '来源分布')
    assert(s2.sources[0].count >= 1, '来源计数')
    return '2 主题 / 3 观点 / 来源聚合'
  } finally { e.cleanup() }
})

await check('LR-14', '历史图表（按天）：兴趣/表达/立场沿用、候选与 token 求和', () => {
  const e = env('14')
  try {
    const at = (n) => iso(day(n))
    const ins = e.db.prepare('INSERT INTO learn_history(id, at, interests, styles, stances) VALUES(?,?,?,?,?)')
    ins.run('h1', at(0), 2, 1, 0)
    ins.run('h2', at(2), 3, 1, 2)

    addArticle(e.db, { source: 'web', url: 'https://chart.example/a', nowMs: day(0) })
    const art = e.db.prepare("SELECT id FROM learn_articles WHERE url = 'https://chart.example/a'").get().id
    addCandidate(e.db, art, { key: '图表', nowMs: day(0) })
    recordTokenUsage(e.db, { totalTokens: 120 }, { nowMs: day(0), tz: TZ })

    const chart = learnHistoryChart(e.db, { bucket: 'day', from: '2026-11-20', to: '2026-11-22', tz: TZ, nowMs: day(2) })
    assert(chart.ok, JSON.stringify(chart))
    eq(chart.version, LEARN_HISTORY_CHART_VERSION, '版本')
    eq(chart.bucket, 'day', '桶')
    eq(chart.from, '2026-11-20', 'from')
    eq(chart.to, '2026-11-22', 'to')
    eq(chart.points.length, 3, '3 个点')
    const [p0, p1, p2] = chart.points
    eq(p0.interests, 2, '首日兴趣')
    eq(p0.candidates, 1, '首日候选')
    eq(p0.tokens, 120, '首日 token')
    eq(p1.interests, 2, '无历史的日子沿用前一天')
    eq(p1.candidates, 0, '次日候选 0')
    eq(p1.tokens, 0, '次日 token 0')
    eq(p2.interests, 3, '末日兴趣')
    eq(p2.stances, 2, '末日立场')
    eq(chart.totals.candidates, 1, '候选合计')
    eq(chart.totals.tokens, 120, 'token 合计')
    eq(chart.totals.interests, 3, '末态兴趣')
    assert(chart.points.every((p) => typeof p.startMs === 'number' && p.label === p.day), '每点带 startMs/label')
    return '3 天 / 候选 1 / token 120'
  } finally { e.cleanup() }
})

await check('LR-15', '历史图表（按周）：ISO 周聚合、跨周拆分、partial 标记', () => {
  const e = env('15')
  const e2 = env('15b')
  try {
    const monday = mondayOf('2026-11-20')
    eq(monday, '2026-11-16', '周一')
    const ins = e.db.prepare('INSERT INTO learn_history(id, at, interests, styles, stances) VALUES(?,?,?,?,?)')
    ins.run('w1', iso(day(0)), 1, 0, 0) // 周五
    ins.run('w2', iso(day(4)), 4, 1, 2) // 下周二
    addArticle(e.db, { source: 'tieba', url: 'https://week.example/a', nowMs: day(0) })
    addArticle(e.db, { source: 'tieba', url: 'https://week.example/b', nowMs: day(4) })
    const art = e.db.prepare("SELECT id FROM learn_articles WHERE url = 'https://week.example/a'").get().id
    addCandidate(e.db, art, { key: '周图', nowMs: day(0) })
    recordTokenUsage(e.db, { totalTokens: 30 }, { nowMs: day(0), tz: TZ })
    recordTokenUsage(e.db, { totalTokens: 70 }, { nowMs: day(4), tz: TZ })

    // from 落在周三：第一周只覆盖 5 天 → partial=true；第二周完整 → partial=false。
    const chart = learnHistoryChart(e.db, { bucket: 'week', from: '2026-11-18', to: '2026-11-29', tz: TZ, nowMs: day(9) })
    eq(chart.bucket, 'week', '桶')
    assert(chart.points.length >= 2, '跨周应拆成 2 周：' + JSON.stringify(chart.points))
    const first = chart.points[0]
    eq(first.bucket, isoWeekKey('2026-11-16'), 'ISO 周标签')
    eq(first.weekStart, '2026-11-16', '周起点')
    eq(first.interests, 1, '周末状态')
    eq(first.candidates, 1, '周内候选求和')
    eq(first.tokens, 30, '周内 token 求和')
    eq(first.partial, true, '不满 7 天标记 partial')
    eq(chart.points[1].partial, false, '完整周不标记 partial')
    const totalTokens = chart.points.reduce((n, w) => n + w.tokens, 0)
    eq(totalTokens, 100, '跨周 token 合计')
    eq(chart.totals.tokens, 100, 'totals.token')

    const empty = learnHistoryChart(e2.db, { bucket: 'week', tz: TZ })
    eq(empty.points.length, 0, '空库无数据点')
    eq(empty.ok, true, '空库仍 ok')
    return '2 周 / token 100 / partial'
  } finally { e.cleanup(); e2.cleanup() }
})

await check('LR-16', '历史图表：limit 截断与非法 from 回退', () => {
  const e = env('16')
  try {
    const ins = e.db.prepare('INSERT INTO learn_history(id, at, interests, styles, stances) VALUES(?,?,?,?,?)')
    for (let i = 0; i < 10; i += 1) ins.run('l' + i, iso(day(i)), i + 1, 0, 0)
    const chart = learnHistoryChart(e.db, { bucket: 'day', limit: 3, tz: TZ, nowMs: day(9) })
    eq(chart.points.length, 3, 'limit 截断')
    eq(chart.to, '2026-11-29', '默认到今天')
    eq(chart.from, '2026-11-27', '保留最近 3 天')

    const bad = learnHistoryChart(e.db, { from: 'not-a-day', to: '2026-11-21', tz: TZ, nowMs: day(1) })
    assert(bad.ok, '非法 from 不抛错')
    eq(bad.from, '2026-11-20', '非法 from 回退到最早数据日')
    return 'limit 3 / 非法 from 回退'
  } finally { e.cleanup() }
})

await check('LR-17', '自动发现多来源：默认 B站+贴吧、配置追加、adapter 注入、白名单收窄', () => {
  return (async () => {
    const e = env('17')
    try {
      const plan0 = autoDiscoveryPlan(e.db).map((x) => x.key)
      eq(plan0.join(','), 'bilibili,tieba', '默认至少 B站+贴吧')

      setLearnDiscoverySources(e.db, ['nga', 'myblog'])
      eq(learnDiscoverySources(e.db).join(','), 'nga,myblog', '配置读回')
      eq(autoDiscoveryPlan(e.db).map((x) => x.key).join(','), 'bilibili,tieba,nga,myblog', '配置追加在后')
      eq(discoverySourceCatalog(e.db).defaults.join(','), 'bilibili,tieba', 'catalog 默认项')

      const fetchForum = async () => ({ ok: true, items: [{ tid: 't1', title: '贴吧旧书店帖子推荐', url: 'https://tieba.baidu.com/p/1', excerpt: '旧书店' }] })
      const fetchImpl = async (url) => {
        if (String(url).includes('search/type')) return { ok: true, json: async () => ({ data: { result: [{ bvid: 'BV1', title: '旧书店探店视频' }] } }) }
        return { ok: false, status: 404, json: async () => ({}) }
      }
      const adapters = {
        nga: async () => ({ ok: true, items: [{ url: 'https://bbs.nga.cn/read.php?tid=9', title: 'NGA 旧书店讨论' }] }),
      }
      const found = await discoverForAuto(e.db, { forum: '李毅吧', terms: ['旧书店'], limit: 5, deps: { fetchImpl, fetchForum, adapters } })
      assert(found.ok, JSON.stringify(found))
      const sources = new Set(found.items.map((x) => x.source))
      assert(sources.has('bilibili') && sources.has('tieba') && sources.has('nga'), '三个来源都要出现：' + JSON.stringify([...sources]))
      assert(found.planned.includes('bilibili') && found.planned.includes('tieba'), '计划含默认来源')
      eq(found.items.length, 3, '去重后 3 条')
      assert(found.results.every((x) => ('reason' in x)), '每个来源都有结果/原因')

      // 白名单只收窄「已知来源键」；未注入 adapter 的自定义来源明确 no_adapter。
      setLearnSourceAllow(e.db, ['tieba'])
      const narrowed = await discoverForAuto(e.db, { forum: '李毅吧', terms: ['旧书店'], deps: { fetchImpl, fetchForum } })
      eq(narrowed.planned.join(','), 'tieba', '白名单收窄')
      assert(narrowed.items.every((x) => x.source === 'tieba'), '只剩贴吧')

      setLearnSourceAllow(e.db, [])
      const noAdapter = await discoverForAuto(e.db, { forum: '李毅吧', terms: [], deps: { fetchImpl: async () => ({ ok: false, status: 500 }), fetchForum: async () => ({ ok: false, reason: 'http_403' }) } })
      assert(noAdapter.results.some((x) => x.source === 'myblog' && x.reason === 'no_adapter'), '缺 adapter 明确返回：' + JSON.stringify(noAdapter.results))
      return '默认 2 + 追加 2 / 3 来源命中 / no_adapter'
    } finally { e.cleanup() }
  })()
})

await check('LR-18', '学习层摘要：兴趣/表达/立场 + 候选 + 来源配置', () => {
  const e = env('18')
  try {
    promoteInterest(e.db, { topic: '摘要兴趣', force: true, nowMs: T0 })
    promoteStyle(e.db, { pattern: '摘要表达', force: true, nowMs: T0 })
    promoteStance(e.db, { topic: '摘要立场', view: '一句话', force: true, nowMs: T0 })
    const art = addArticle(e.db, { source: 'tieba', url: 'https://summary.example/x', nowMs: T0 })
    addCandidate(e.db, art, { key: '摘要候选', nowMs: T0 })
    setLearnSourceWeights(e.db, { tieba: 1.1 })
    setLearnDiscoverySources(e.db, ['nga'])

    const s = learnedSummary(e.db)
    assert(s.ok && s.version === LEARNED_STANCES_API_VERSION, '版本')
    eq(s.interests.active, 1, '兴趣活跃 1')
    eq(s.styles.active, 1, '表达活跃 1')
    eq(s.stances.active, 1, '立场活跃 1')
    eq(s.candidates.pending, 1, '候选 pending 1')
    eq(s.stanceSummary.total, 1, '立场摘要')
    near(s.sources.weights.tieba, 1.1, '来源权重')
    eq(s.sources.discovery.join(','), 'nga', '发现来源配置')
    return '三种活跃 + 候选 + 来源'
  } finally { e.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 学习层 15–20（LR，v42 批量 2）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 200)} |`)
}
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
