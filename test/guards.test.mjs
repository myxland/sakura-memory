/**
 * 守护性断言（针对第四轮审核点名的 8 个"改坏不红"）
 *
 * 每个断言都对应一个**具体变异**：删掉/改掉那行实现，本文件必须变红。
 *   G1 α 必须真的作用于 τ_eff（C13：删掉 S 保护项原先仍全绿）
 *   G2 §6.4 九维名字与文档逐字相等（D8：改回 goal 原先全绿）
 *   G3 loadFromStorage 必须拒未登记键（C4：删守卫原先全绿）
 *   G4 admin_view 不得更新用户访问时间（C14）
 *   G5 §10.4 steps_json 键集受约束（D7：步序互换原先全绿）
 *   G6 §7.4 快照字段集（D6）
 *   G7 成长弧线是**每维**方向
 *   G8 生命周期不因访问时间变新而复活
 */
import { DatabaseSync } from 'node:sqlite'
import * as REG from '../core/registry.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadPinnedDoc, section } from './_doc.mjs'
import * as V from '../core/values.js'
import * as C from '../core/constants.js'
import * as P from '../core/params.js'
import * as D from '../core/decay.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DDL = fs.readFileSync(path.join(HERE, '..', 'core', 'schema.sql'), 'utf8')
const { text: doc } = loadPinnedDoc()

let pass = 0, fail = 0
const t = (n, c, e = '') => { if (c) { pass++; console.log('  ✓', n) } else { fail++; console.log('  ✗', n, e) } }
const db = () => { const d = new DatabaseSync(':memory:'); d.exec(DDL); return d }

// ── G1 α 作用于 τ_eff ──
console.log('── G1 α 必须作用于 τ_eff')
{
  P.resetParams()
  const s0 = D.decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 30 })
  const s5 = D.decayFactor({ type: 'episodic', r0: 1, sStrength: 5, days: 30 })
  t('S 越高衰减越慢（α 项真的生效）', s5 > s0 + 0.02, `S=0→${s0.toFixed(4)} S=5→${s5.toFixed(4)}`)

  const dec = P.getParam('memory.decay'); dec.alpha = 0
  P.setParam('memory.decay', dec)
  const a0 = D.decayFactor({ type: 'episodic', r0: 1, sStrength: 5, days: 30 })
  t('α=0 时 S 不再起作用（证明 α 是唯一入口）', Math.abs(a0 - s0) < 1e-9, `${a0.toFixed(4)} vs ${s0.toFixed(4)}`)

  dec.alpha = 0.6
  P.setParam('memory.decay', dec)
  // 文档公式逐项复算：τ_eff = (31/ln2)·(1+0.6·ln(1+5))
  const tauEff = (31 / Math.LN2) * (1 + 0.6 * Math.log1p(5))
  const expect = Math.max(0.02, Math.exp(-30 / tauEff))
  t('与文档 τ_eff 公式逐项一致', Math.abs(s5 - expect) < 1e-9, `${s5} vs ${expect}`)
}

// ── G2 §6.4 九维名字 ──
console.log('\n── G2 §6.4 九维 appraisal 名字')
{
  const s64 = section(doc, '### 6.4', '### 6.5')
  const cands = ['relevance', 'congruence', 'agency', 'certainty', 'coping', 'norm', 'self_involvement', 'expectedness', 'novelty', 'goal']
  const inDoc = cands.filter((c) => new RegExp(`\\b${c}\\b`).test(s64))
  t('文档里出现 expectedness', inDoc.includes('expectedness'), inDoc.join(','))
  t('values 的九维与文档出现的集合一致',
    JSON.stringify([...V.APPRAISAL_DIMS].sort()) === JSON.stringify([...inDoc].filter((x) => V.APPRAISAL_DIMS.includes(x)).concat(inDoc.filter((x) => !V.APPRAISAL_DIMS.includes(x))).sort()),
    `code=${V.APPRAISAL_DIMS.join(',')} doc=${inDoc.join(',')}`)
  t('九维里没有 goal（旧错）', !V.APPRAISAL_DIMS.includes('goal'))
  t('congruence 区间是 [−1,1]', JSON.stringify(V.APPRAISAL_RANGES.congruence) === JSON.stringify([-1, 1]))
  t('norm 区间是 [−1,1]', JSON.stringify(V.APPRAISAL_RANGES.norm) === JSON.stringify([-1, 1]))
  t('agency 是枚举不是数值', V.APPRAISAL_AGENCY.length === 3 && !('agency' in V.APPRAISAL_RANGES))
  const bad = D.validateAppraisal({ relevance: 1.5, congruence: 0, agency: 'other', certainty: 0.5, coping: 0.5, norm: 0, self_involvement: 0.5, expectedness: 0.5, novelty: 0.5 })
  t('relevance=1.5 越界被拒', bad.ok === false)
  const missing = D.validateAppraisal({ relevance: 0.5, agency: 'self' })
  t('缺项被拒（不补默认）', missing.ok === false && missing.errors.length >= 6, String(missing.errors.length))
}

// ── G3 loadFromStorage 拒未登记键 ──
console.log('\n── G3 落库回载拒未登记键')
{
  P.resetParams()
  let err = null
  try { P.loadFromStorage(JSON.stringify({ configVersion: 1, values: { 'evil.key': 1 } })) } catch (e) { err = e }
  t('未登记键被拒', !!err)
  // 必须是 **loadFromStorage 自己的守卫** 拒的；若只靠 assertShape 兜底，
  // 删掉那道守卫仍是等价变异（第四轮 C4 就是这个洞）
  t('拒绝原因是"落库数据含未登记键"（不是 assertShape 兜底）',
    !!err && /落库数据含未登记的参数键/.test(err.message), err?.message)
  const ok = P.dumpForStorage()
  P.loadFromStorage(ok)
  t('正常数据可回载（版本号被恢复）', (() => {
    const before = P.configVersion()
    P.resetParams()
    P.loadFromStorage(ok)
    return P.configVersion() >= before - 1
  })())
  t('回载后 params 里没有 evil.key', !Object.hasOwn(P.getAllParams(), 'evil.key'))
  P.resetParams()
}

// ── G4 admin_view 排除 ──
console.log('\n── G4 只有 user + 三个 source 才更新用户访问时间')
{
  const s44 = section(doc, '### 4.4', '### 4.5')
  const docSources = [...new Set([...s44.matchAll(/`(auto_recall|explicit_query|user_detail_view|admin_view|timeline_view|eval_replay)`/g)].map((m) => m[1]))]
  t('文档给出六个 access_source', docSources.length === 6, docSources.join(','))
  // 从文档那句"只有 actor=user 且 access_source ∈ {…} 才更新"里解析出名单，再比对
  {
    const sent = (s44.match(/只有[^\n]*才更新[^\n]*/) || [])[0] || ''
    const listed = [...new Set([...sent.matchAll(/(explicit_query|user_detail_view|timeline_view|admin_view|auto_recall|eval_replay)/g)].map((m) => m[1]))]
    t('文档那句规则可解析出名单', listed.length >= 3, listed.join(',') || sent.slice(0, 40))
    t('USER_ACCESS_SOURCES 与文档那句完全一致',
      JSON.stringify([...listed].sort()) === JSON.stringify([...V.USER_ACCESS_SOURCES].sort()),
      `doc=${listed.join(',')} code=${V.USER_ACCESS_SOURCES.join(',')}`)
    t('文档那句里没有 admin_view', !listed.includes('admin_view'), listed.join(','))
  }
  t('USER_ACCESS_SOURCES 恰为三个', V.USER_ACCESS_SOURCES.length === 3, V.USER_ACCESS_SOURCES.join(','))
  t('含 explicit_query', V.USER_ACCESS_SOURCES.includes('explicit_query'))
  t('含 user_detail_view', V.USER_ACCESS_SOURCES.includes('user_detail_view'))
  t('含 timeline_view', V.USER_ACCESS_SOURCES.includes('timeline_view'))
  t('不含 admin_view（管理员代看不记）', !V.USER_ACCESS_SOURCES.includes('admin_view'))
  t('不含 auto_recall', !V.USER_ACCESS_SOURCES.includes('auto_recall'))
  t('不含 eval_replay', !V.USER_ACCESS_SOURCES.includes('eval_replay'))
  t('updatesUserAccess(user, explicit_query) = true', D.updatesUserAccess('user', 'explicit_query') === true)
  t('updatesUserAccess(admin, admin_view) = false', D.updatesUserAccess('admin', 'admin_view') === false)
  t('updatesUserAccess(agent, explicit_query) = false', D.updatesUserAccess('agent', 'explicit_query') === false)
  t('updatesUserAccess(user, auto_recall) = false', D.updatesUserAccess('user', 'auto_recall') === false)
}

// ── G5 §10.4 steps 键集 ──
console.log('\n── G5 §10.4 steps_json 键集')
{
  const d = db()
  d.prepare("INSERT INTO deletion_jobs(id,target_id,steps_json,created_at) VALUES ('a','m','{}','t')").run()
  let bad = false
  try { d.prepare("INSERT INTO deletion_jobs(id,target_id,steps_json,created_at) VALUES ('b','m','{\"audit\":\"done\"}','t')").run() } catch { bad = true }
  t('未登记步骤被触发器拒绝', bad)
  let bad2 = false
  try { d.prepare("INSERT INTO deletion_jobs(id,target_id,steps_json,created_at) VALUES ('c','m','{\"relations\":\"done\",\"cache\":\"done\"}','t')").run() } catch { bad2 = true }
  t('文档七步内的键可写入', bad2 === false)
  t('SQL 注释里的步序与 values 一致（raw…relations）',
    /raw → summary → fts → vector → cache → backup → relations/.test(DDL),
    '注释未同步')
  // 文档锚定：从 §10.4 的箭头链里解析步序，再与 values 顺序比对
  {
    const s104 = section(doc, '### 10.4', '### 10.5')
    const chain = s104.split('\n').find((l) => l.includes('→')) || ''
    // 文档写作 "`deletion_jobs`：原文 → 摘要 → … → **关系边（relations）**"
    // 按标签出现的位置排序，而不是简单 split（首段含 deletion_jobs 前缀）
    const LABELS = [['原文', 'raw'], ['摘要', 'summary'], ['全文索引', 'fts'], ['向量索引', 'vector'],
      ['缓存', 'cache'], ['备份', 'backup'], ['关系边', 'relations']]
    const docOrder = LABELS
      .map(([label, key]) => ({ key, at: chain.indexOf(label) }))
      .filter((x) => x.at >= 0)
      .sort((a, b) => a.at - b.at)
      .map((x) => x.key)
    t('文档步序可解析', docOrder.length === 7, docOrder.join('→'))
    t('values 步序与文档一致', JSON.stringify(docOrder) === JSON.stringify([...V.DELETION_STEPS]),
      `doc=${docOrder.join('→')} code=${V.DELETION_STEPS.join('→')}`)
  }
  d.close()
}

// ── G6 §7.4 快照字段集 ──
console.log('\n── G6 §7.4 快照字段集')
{
  const d = db()
  const cols = d.prepare("SELECT name FROM pragma_table_info('context_snapshots')").all().map((r) => r.name)
  const s74 = section(doc, '### 7.4', '### 7.5')
  // 文档那一行：`snapshot_id / model / ... / body_hash`；直接解析出来，不再手写
  const line = s74.split('\n').find((l) => l.includes('快照字段')) || ''
  // 只取第一个反引号组（后面的 `context_snapshot_items` 是表名，不是字段）
  const firstGroup = (/`([^`]+\/[^`]*)`/.exec(line) || [])[1] || ''
  const docFields = firstGroup.split('/').map((y) => y.trim()).filter((x) => /^[a-z_]+$/.test(x))
  t('§7.4 文档可解析出字段清单', docFields.length >= 8, docFields.join(','))
  t('解析出的字段里有 model', docFields.includes('model'), docFields.join(','))
  const missing = docFields.filter((c) => !cols.includes(c))
  t('§7.4 必需字段齐全', missing.length === 0, missing.join(','))
  // 双向：DDL 里除白名单外不得出现文档没写的字段（这样"文档删字段"也会红）
  const ALLOW_EXTRA = new Set(['session_id', 'created_at', 'text', 'total_budget'])
  const extra = cols.filter((c) => !docFields.includes(c) && !ALLOW_EXTRA.has(c))
  t('§7.4 没有文档外的字段', extra.length === 0, extra.join(','))
  d.close()
}

// ── G7 成长弧线按维 ──
console.log('\n── G7 成长弧线是每维方向')
{
  t('弧线按维给出（不是全局一个值）', typeof V.GROWTH_ARC.warmth === 'object')
  t('至少有 6 个维度有方向', Object.keys(V.GROWTH_ARC).length >= 6, Object.keys(V.GROWTH_ARC).join(','))
  t('每维都有 direction 与 band', Object.values(V.GROWTH_ARC).every((a) => a.direction && a.band))
  t('演化带 ±5 为默认', V.GROWTH_ARC_BAND === 5)
}

// ── G12 §6.6 演化带数值与文档绑定 ──
// ── G8 生命周期不复活（此前被一次误替换删掉，现补回）──
console.log('\n── G8 已归档不得因访问而复活')
{
  const now = Date.now()
  const long = new Date(now - 500 * 86400000).toISOString()
  const fresh = new Date(now).toISOString()
  t('archived 保持 archived（即使 last_user_accessed_at 是刚才）',
    D.lifecycleState({ status: 'archived', createdAt: long, lastUserAccessedAt: fresh }, now) === 'archived')
  t('dormant 不会跳回 active',
    D.lifecycleState({ status: 'dormant', createdAt: long, lastUserAccessedAt: fresh }, now) !== 'active')
  t('deleted 保持 deleted',
    D.lifecycleState({ status: 'deleted', createdAt: long, lastUserAccessedAt: fresh }, now) === 'deleted')
  t('superseded 保持 superseded',
    D.lifecycleState({ status: 'superseded', createdAt: long }, now) === 'superseded')
}

console.log('\n── G12 演化带数值')
{
  const s66 = section(doc, '### 6.6', '### 6.7')
  const m = /±\s*(\d+)\s*演化带/.exec(s66) || /演化带[^\d]{0,6}(\d+)/.exec(s66)
  t('文档写明演化带 ±N', !!m, s66.match(/演化带[^\n]{0,20}/)?.[0])
  t('GROWTH_ARC_BAND 与文档一致', m && Number(m[1]) === V.GROWTH_ARC_BAND,
    `doc=${m?.[1]} code=${V.GROWTH_ARC_BAND}`)
  t('19 维每维 band 都等于该值',
    Object.values(V.GROWTH_ARC).every((a) => a.band === V.GROWTH_ARC_BAND),
    Object.entries(V.GROWTH_ARC).filter(([, a]) => a.band !== V.GROWTH_ARC_BAND).map(([k]) => k).join(','))
}

// ── G13 §4.1 四级口径：文档数字与 schema-notes 记录必须对得上（D9）──
console.log('\n── G13 §4.1 四级口径')
{
  const s41 = section(doc, '### 4.1', '### 4.2')
  const numOf = (label) => {
    const line = s41.split('\n').find((l) => l.includes(label)) || ''
    const mm = /\*\*(\d+)\*\*/.exec(line) || /\|\s*(\d+)\s*\|/.exec(line)
    return mm ? Number(mm[1]) : null
  }
  const docLogical = numOf('逻辑模型目录')
  const docMvp = numOf('MVP 设计范围')
  const docImpl = numOf('实现统计')
  t('文档 43/29/64 可解析', docLogical === 43 && docMvp === 29 && docImpl === 64, `${docLogical}/${docMvp}/${docImpl}`)

  // 台账已迁到 registry.js（schema-notes.md 现为无数表格的人读说明）
  const { TABLE_LEDGER, EXTRA_TABLES } = REG
  const logical = TABLE_LEDGER.filter((x) => x.logical).length
  const mvp = TABLE_LEDGER.filter((x) => x.mvp).length
  const ddlCount = (DDL.match(/CREATE (?:VIRTUAL )?TABLE(?: IF NOT EXISTS)?\s+[a-z_]+/gi) || []).length
  t('台账逻辑表 43、★ 29（与 §4.1 一致）', logical === docLogical && mvp === docMvp, `${logical}/${mvp}`)
  t('台账表数 = DDL 表数', TABLE_LEDGER.length === ddlCount, `ledger=${TABLE_LEDGER.length} ddl=${ddlCount}`)
  t('文档外的表恰为 EXTRA_TABLES', JSON.stringify(TABLE_LEDGER.filter((x) => !x.logical).map((x) => x.name).sort()) === JSON.stringify([...EXTRA_TABLES].sort()))
}

// ── G14 三条"改回去会绿"的守护（第六轮 M3/M4/M5）──
console.log('\n── G14 数据层三条硬约束')
{
  const { db, one } = (() => { const d = new DatabaseSync(':memory:'); d.exec(DDL); return { db: d, one: (q) => d.prepare(q).get() } })()
  // 幂等键列集必须恰好是 (habit_id, period_start)
  const habitSql = DDL.slice(DDL.indexOf('CREATE TABLE IF NOT EXISTS habit_events'), DDL.indexOf('CREATE TABLE IF NOT EXISTS self_claims', DDL.indexOf('habit_events')))
  const uniq = /UNIQUE \(([^)]+)\)/.exec(habitSql)
  const uniqCols = (uniq?.[1] || '').split(',').map((x) => x.trim())
  t('habit_events 幂等键恰为 (habit_id, period_start)',
    JSON.stringify(uniqCols) === JSON.stringify(['habit_id', 'period_start']), uniqCols.join(','))
  let nullBlocked = false
  try { db.prepare("INSERT INTO habit_events(id,habit_id,kind,at,period_start) VALUES ('x1','h','decay','t',NULL)").run() } catch { nullBlocked = true }
  t('period_start 不能为 NULL（防绕过 UNIQUE）', nullBlocked)

  // content_hash 不得是 UNIQUE（语义是合并）
  t('content_hash 只有普通索引（同 hash 合并，不插入失败）',
    /CREATE INDEX IF NOT EXISTS idx_mem_hash ON memories\(content_hash\)/.test(DDL) &&
    !/CREATE UNIQUE INDEX[^;]*content_hash/.test(DDL))
  db.prepare("INSERT INTO memories(id,memory_type,gist,content_hash,status,created_at) VALUES ('m1','episodic','a','h1','active','t')").run()
  let dupOk = true
  try { db.prepare("INSERT INTO memories(id,memory_type,gist,content_hash,status,created_at) VALUES ('m2','episodic','b','h1','active','t')").run() } catch { dupOk = false }
  t('同 content_hash 可并存（后续走合并，而不是插入失败）', dupOk)

  // 种子 rules_count 必须为 0（18 条规则正文仍 [未决]）
  t('基础维种子 rules_count = 0（不虚报已配齐）',
    one("SELECT count(*) c FROM traits WHERE kind='basic' AND rules_count = 0").c === 6,
    String(one("SELECT count(*) c FROM traits WHERE kind='basic' AND rules_count = 0").c))
  db.close()
}

// ── G15 constants 视图必须与 values 同值（第六轮 N2）──
console.log('\n── G15 constants 与 values 同值')
{
  const pairs = [
    ['GATE', C.GATE, V.GATE], ['DECAY', C.DECAY, V.DECAY], ['OUTBOX', C.OUTBOX, V.OUTBOX],
    ['SCORING_WEIGHTS', C.SCORING_WEIGHTS, V.SCORING_WEIGHTS], ['CHANNEL_WEIGHTS', C.CHANNEL_WEIGHTS, V.CHANNEL_WEIGHTS],
    ['EMOTION', C.EMOTION, V.EMOTION], ['TRAIT_DEFAULTS', C.TRAIT_DEFAULTS, V.TRAIT_DEFAULTS],
    ['LEARNING', C.LEARNING, V.LEARNING], ['DRIFT_BUDGET', C.DRIFT_BUDGET, V.DRIFT_BUDGET],
    ['GROWTH_ARC', C.GROWTH_ARC, V.GROWTH_ARC], ['APPRAISAL_RANGES', C.APPRAISAL_RANGES, V.APPRAISAL_RANGES],
    ['RELATION', C.RELATION, V.RELATION], ['STAGES', C.STAGES, V.STAGES], ['EVAL', C.EVAL, V.EVAL],
  ]
  const bad = pairs.filter(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b)).map(([n]) => n)
  t('每个 constants 视图与 values 同值', bad.length === 0, bad.join(','))
  const frozenArray = (() => {
    try { C.OUTBOX.backoffMs.push(999) } catch { return true }
    return C.OUTBOX.backoffMs.length === 3
  })()
  t('OUTBOX 的数组也被冻结', frozenArray, String(C.OUTBOX.backoffMs.length))
}

// ── G16 文档侧双向：19 维、consolidation 三态、EVAL_TARGET ──
console.log('\n── G16 文档侧双向检查')
{
  const s63 = section(doc, '### 6.3', '### 6.4')
  const dims = [...new Set([...s63.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]))]
    .filter((d) => /^[a-z_]+$/.test(d))
  const codeDims = [...V.BASE_TRAITS, ...V.EXTENDED_TRAITS]
  const docOnly = dims.filter((d) => !codeDims.includes(d))
  const codeOnly = codeDims.filter((d) => !s63.includes(d))
  t('§6.3 文档没有代码外的维度名', docOnly.length === 0, docOnly.join(','))
  t('代码没有文档外的维度名', codeOnly.length === 0, codeOnly.join(','))

  const s54 = section(doc, '### 5.4', '### 5.5')
  const epi = [...new Set([...s54.matchAll(/observed|confirmed|inferred|hypothesis|disputed|retracted/g)].map((m) => m[0]))]
  t('§5.4 epistemic 六值与文档一致', epi.length === 6 && epi.every((e) => V.EPISTEMIC_VALUES.includes(e)), epi.join(','))
  t('巩固只允许三态且不含 confirmed', V.CONSOLIDATION_EPISTEMIC.length === 3 && !V.CONSOLIDATION_EPISTEMIC.includes('confirmed'))

  const target = /≥\s*(\d+)\s*\/\s*(\d+)/.exec(section(doc, '### 12.2', '### 12.3'))
  t('§12.2 召回目标 620/714 与常量一致',
    target && Number(target[1]) === 620 && Number(target[2]) === 714 &&
    Math.abs(V.EVAL_TARGET.recallTarget - 620 / 714) < 1e-9, target?.[0])
}

// ── G9 §11 评测子键逐键（此前被一次误替换删掉，现补回）──
console.log('\n── G9 §11 评测子键逐键')
{
  const i11 = doc.indexOf('## 11')
  const s11 = doc.slice(i11, doc.indexOf('## 12', i11))
  const rowOf = (key) => s11.split('\n').find((l) => l.includes(key)) || ''
  const parseVal = (raw0) => {
    const raw = String(raw0).replace(/[`*|\s]+/g, '').replace(/,$/, '')
    if (raw === 'true') return true
    if (raw === 'false') return false
    if (raw === 'required') return 'required'
    if (raw === 'rel_norm') return 'rel_norm'
    const n = Number(raw)
    return Number.isFinite(n) ? n : raw
  }
  const pairsOf = (row) => [...row.matchAll(/([A-Za-z_]+)=([^/·|`]+)/g)]
    .map((m) => [m[1].trim(), m[2].replace(/[*`\s]/g, '').trim()])

  const aPairs = pairsOf(rowOf('evaluation.experiment_a'))
  const aParam = P.getParam('evaluation.experiment_a')
  const aBad = aPairs.filter(([k, raw]) => JSON.stringify(aParam[k]) !== JSON.stringify(parseVal(raw)))
  t('文档 experiment_a 可解析出 ≥10 个键', aPairs.length >= 10, String(aPairs.length))
  t('experiment_a 逐键一致', aBad.length === 0, aBad.map(([k, raw]) => `${k}: code=${JSON.stringify(aParam[k])} doc=${raw}`).join(' | '))
  t('experiment_a 无文档外键', Object.keys(aParam).every((k) => aPairs.some(([d]) => d === k)), Object.keys(aParam).join(','))

  const bPairs = pairsOf(rowOf('evaluation.experiment_b'))
  const bParam = P.getParam('evaluation.experiment_b')
  const bBad = bPairs.filter(([k, raw]) => JSON.stringify(bParam[k]) !== JSON.stringify(parseVal(raw)))
  t('experiment_b 逐键一致', bPairs.length >= 4 && bBad.length === 0, bBad.map(([k]) => k).join(','))
  t('experiment_b 无自造键', Object.keys(bParam).every((k) => bPairs.some(([d]) => d === k)), Object.keys(bParam).join(','))

  const cPairs = pairsOf(rowOf('evaluation.common'))
  const cParam = P.getParam('evaluation.common')
  const cBad = cPairs.filter(([k, raw]) => JSON.stringify(cParam[k]) !== JSON.stringify(parseVal(raw)))
  t('evaluation.common 六键逐值一致', cPairs.length === 6 && cBad.length === 0, cBad.map(([k]) => k).join(','))
}

// ── G10 constants 视图覆盖 values 全部导出 ──
console.log('\n── G10 constants 视图覆盖')
{
  const missing = Object.keys(V).filter((k) => !(k in C))
  t('values 的每个导出都有 constants 视图', missing.length === 0, missing.join(','))
  const deepBlocked = (() => { try { C.DRIFT_BUDGET.basic[0] = 9 } catch { return true } return C.DRIFT_BUDGET.basic[0] !== 9 })()
  t('深冻结：嵌套数组改不动', deepBlocked)
  t('成长弧线覆盖 19 维', Object.keys(C.GROWTH_ARC).length === 19, String(Object.keys(C.GROWTH_ARC).length))
  t('弧线每维 band 都是 5（无特例）', Object.values(C.GROWTH_ARC).every((x) => x.band === C.GROWTH_ARC_BAND))
  const badDir = Object.entries(C.GROWTH_ARC).filter(([, a]) => !V.ARC_DIRECTIONS.includes(a.direction))
  t('弧线方向 ∈ {increasing, decreasing, stable}', badDir.length === 0 && V.ARC_DIRECTIONS.length === 3, badDir.map(([k, a]) => `${k}=${a.direction}`).join(','))
}

// ── G11 §5.7 dormant 的 90 天起点（P0 回归）──
console.log('\n── G11 dormant→archived 的起点')
{
  const now = Date.now()
  const d181 = new Date(now - 181 * 86400000).toISOString()
  t('181 天 dormant 且无 dormantSince → 仍是 dormant', D.lifecycleState({ status: 'dormant', createdAt: d181 }, now) === 'dormant', D.lifecycleState({ status: 'dormant', createdAt: d181 }, now))
  t('dormantSince 已 100 天 → archived', D.lifecycleState({ status: 'dormant', createdAt: d181, dormantSince: new Date(now - 100 * 86400000).toISOString() }, now) === 'archived')
  t('dormantSince 只 10 天 → 仍 dormant', D.lifecycleState({ status: 'dormant', createdAt: d181, dormantSince: new Date(now - 10 * 86400000).toISOString() }, now) === 'dormant')
  t('candidate 不参与生命周期推进', D.lifecycleState({ status: 'candidate', createdAt: new Date(now - 400 * 86400000).toISOString() }, now) === 'candidate')
  const cols = (() => { const d = new DatabaseSync(':memory:'); d.exec(DDL); const c = d.prepare("SELECT name FROM pragma_table_info('memories')").all().map((r) => r.name); d.close(); return c })()
  t('memories 有 dormant_since 列', cols.includes('dormant_since'), cols.filter((c) => c.includes('dormant')).join(','))
}

// ── G14 registry 是唯一权威（含 registryProblems 自测）──
console.log('\n── G14 registry 权威与自测')
{
  t('registryProblems() 为空', JSON.stringify(REG.registryProblems()) === '[]', JSON.stringify(REG.registryProblems()).slice(0, 120))
  // 自测：注入脏记录必须被报出（防"函数被改成 return []"）
  const dirty = { enums: [...REG.ENUM_OWN, { table: 'x', column: 'y', values: ['a'], docDefined: ['b'], docRef: '§1', reason: 'r' }] }
  t('注入 docDefined 越界 → 必须报出', REG.registryProblems(dirty).length > 0, JSON.stringify(REG.registryProblems(dirty)).slice(0, 80))
  const short = { tables: REG.TABLE_LEDGER.slice(0, 5) }
  t('注入表数不足 → 必须报出', REG.registryProblems(short).some((s) => s.includes('43')), JSON.stringify(REG.registryProblems(short)).slice(0, 80))
  t('EXTRA_TABLES 与台账一致', JSON.stringify(REG.TABLE_LEDGER.filter((x) => !x.logical).map((x) => x.name).sort()) === JSON.stringify([...REG.EXTRA_TABLES].sort()))
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
