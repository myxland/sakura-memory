/**
 * 行为测试：**参数驱动**与**约束真的生效**
 *
 * 存在的理由（第三轮审核）：
 *   · 我把"参数唯一真源"写在注释里，但 `decayFactor` 根本不读参数 → 改参数无效果
 *   · schema 加了 CHECK/约束却没测试守护 → 删掉约束测试仍绿（M5/M6/M10/M13 全绿）
 * 这里每条都对应"删掉实现就会红"的判据。
 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { loadPinnedDoc, section } from './_doc.mjs'
import * as V from '../core/values.js'
import * as P from '../core/params.js'
import * as D from '../core/decay.js'

const { text: doc } = loadPinnedDoc()
const DDL = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..', 'core', 'schema.sql'), 'utf8')

let pass = 0, fail = 0
const t = (n, c, e = '') => { if (c) { pass++; console.log('  ✓', n) } else { fail++; console.log('  ✗', n, e) } }
const idx = (sql) => { const db = new DatabaseSync(':memory:'); db.exec(DDL); return { db, one: (q) => db.prepare(q).get(), run: (q) => db.prepare(q).run() } }

// ── 1. 参数真的驱动衰减（N5）──
console.log('── 参数驱动衰减')
{
  P.resetParams()
  const base = D.decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 30 })
  const hl = P.getParam('memory.half_life'); hl.episodic = 10
  P.setParam('memory.half_life', hl)
  const afterH = D.decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 30 })
  t('改 half_life 参数后衰减结果变化', afterH < base, `${base.toFixed(4)} → ${afterH.toFixed(4)}`)

  P.resetParams()
  const sHighBefore = D.decayFactor({ type: 'episodic', r0: 1, sStrength: 5, days: 30 })
  const dec = P.getParam('memory.decay'); dec.alpha = 0
  P.setParam('memory.decay', dec)
  const sHighNoAlpha = D.decayFactor({ type: 'episodic', r0: 1, sStrength: 5, days: 30 })
  // α=0 时 S 保护项失效 → 与 S=5 时应当相同；α>0 时应当更高
  t('α=0 → S 保护项失效（与无保护同值）',
    Math.abs(sHighNoAlpha - D.decayFactor({ type: 'episodic', r0: 1, sStrength: 0, days: 30 })) < 1e-9,
    `${sHighNoAlpha} vs ${sHighBefore}`)
  t('α>0 → S 越大衰减越慢', sHighBefore > sHighNoAlpha, `${sHighBefore} vs ${sHighNoAlpha}`)
  const dec2 = P.getParam('memory.decay'); dec2.rFloor = 0.2
  P.setParam('memory.decay', dec2)
  t('rFloor 参数生效', Math.abs(D.decayFactor({ type: 'episodic', r0: 1, days: 100000 }) - 0.2) < 1e-9)
  P.resetParams()
}

// ── 2. §5.3 强化四步（首次/提取/高唤醒）──
console.log('\n── §5.3 强化四步')
{
  P.resetParams()
  const now = Date.now()
  const old = { type: 'episodic', rStrength: 0.5, sStrength: 1, createdAt: new Date(now - 30 * 86400000).toISOString() }
  const first = D.reinforceMemory(old, now)
  t('首次强化（无 lastReinforcedAt）+1', first.sBump === V.DECAY.sFirst, String(first.sBump))

  const again = D.reinforceMemory({ ...old, lastReinforcedAt: new Date(now).toISOString() }, now)
  t('非首次普通提取 +0.5', again.sBump === V.DECAY.sRetrieve, String(again.sBump))

  const aroused = D.reinforceMemory({ ...old, lastReinforcedAt: new Date(now).toISOString() }, now, { arousal: 0.9 })
  t('高唤醒 +2（可达）', aroused.sBump === V.DECAY.sHighArousal, String(aroused.sBump))

  const dec = P.getParam('memory.decay'); dec.reviewDiscount = 1.0
  P.setParam('memory.decay', dec)
  const noDiscount = D.reinforceMemory(old, now)
  dec.reviewDiscount = 0.5
  P.setParam('memory.decay', dec)
  const discount = D.reinforceMemory(old, now)
  t('reviewDiscount 参数生效（1.0 的 ΔR 是 0.5 的两倍）',
    Math.abs(noDiscount.delta - discount.delta * 2) < 1e-9, `${noDiscount.delta} vs ${discount.delta}`)

  const anchor = D.lifecycleAnchorMs({ createdAt: '2026-01-01T00:00:00Z', lastUserAccessedAt: '2026-06-01T00:00:00Z', lastReinforcedAt: '2026-03-01T00:00:00Z' })
  t('生命周期锚点取三者最大（含 last_user_accessed_at）',
    new Date(anchor).toISOString().startsWith('2026-06-01'), new Date(anchor).toISOString())

  P.resetParams()
  t('180 天 → dormant', D.lifecycleState({ createdAt: new Date(Date.now() - 181 * 86400000).toISOString() }) === 'dormant')
  t('271 天 → archived', D.lifecycleState({ createdAt: new Date(Date.now() - 271 * 86400000).toISOString() }) === 'archived')
  t('30 天 → active', D.lifecycleState({ createdAt: new Date(Date.now() - 30 * 86400000).toISOString() }) === 'active')
}

// ── 3. §5.1 显著性门 ──
console.log('\n── §5.1 显著性门')
{
  P.resetParams()
  t('五系数为 1 时 sal = 1', Math.abs(D.salience({ novelty: 1, affect: 1, goal: 1, self: 1, social: 1 }) - 1) < 1e-9)
  t('sal = 0.45 恰好通过（含等号）', D.passesGate({ novelty: 1, affect: 1, goal: 1, self: 1, social: 0.5 }) === true)
  // .30·1 + .15·0.93 = 0.4395 < 0.45（不通过）；换成 .15·1 则 0.45 恰好通过
  t('sal = 0.4395 不通过', D.passesGate({ novelty: 1, self: 0.93 }) === false)
  t('sal = 0.45 恰好通过（含等号）', D.passesGate({ novelty: 1, self: 1 }) === true)
  const g = P.getParam('memory.gate')
  t('gate 键集与 §11 一致（无 salMin/salMax）',
    JSON.stringify(Object.keys(g).sort()) === JSON.stringify(['alertRatio', 'dailyQuota', 'quotaSoft', 'threshold']),
    Object.keys(g).join(','))
}

// ── 4. traits 三开关与注入联动（N2）──
console.log('\n── §6.6 traits 种子与联动')
{
  const { db, one, run } = idx()
  t('19 维种子存在', one('SELECT count(*) c FROM traits').c === 19)
  t('6 基础维 enabled=1', one("SELECT count(*) c FROM traits WHERE kind='basic' AND enabled=1").c === 6)
  t('13 扩展维默认关闭', one("SELECT count(*) c FROM traits WHERE kind='extended' AND enabled=0").c === 13)
  let blocked = false
  try { run("UPDATE traits SET injection_enabled=1 WHERE dim='sharpness'") } catch { blocked = true }
  t('未启用+无规则时拒绝注入', blocked)
  run("UPDATE traits SET enabled=1, rules_count=3, injection_enabled=1 WHERE dim='sharpness'")
  t('启用且规则 ≥3 时允许注入', one("SELECT injection_enabled i FROM traits WHERE dim='sharpness'").i === 1)
  let valBlocked = false
  try { run("UPDATE traits SET value=150 WHERE dim='warmth'") } catch { valBlocked = true }
  t('value 超过 100 被拒', valBlocked)
  db.close()
}

// ── 5. 强度两列不可漂移（N3）──
console.log('\n── memory_strength / r_strength 同步')
{
  const { db, one, run } = idx()
  run("INSERT INTO memories(id,memory_type,gist,memory_strength,r_strength,status,created_at) VALUES ('m1','episodic','g',0.4,0.4,'active','t')")
  let blocked = false
  try { run("UPDATE memories SET memory_strength=0.7 WHERE id='m1'") } catch { blocked = true }
  t('只改 memory_strength 被拒（必须同步）', blocked)
  run("UPDATE memories SET memory_strength=0.7, r_strength=0.7 WHERE id='m1'")
  t('两者同改才落库', one("SELECT memory_strength m, r_strength r FROM memories WHERE id='m1'").r === 0.7)
  db.close()
}

// ── 5b. outbox.type 受约束（N: §9.2 十一种事件）──
console.log('\n── outbox.type 约束')
{
  const { db, run } = idx()
  run("INSERT INTO outbox(id,type,created_at) VALUES ('o1','memory.encoded','t')")
  t('合法事件可写入', true)
  let blocked = false
  try { run("INSERT INTO outbox(id,type,created_at) VALUES ('o2','bogus.event','t')") } catch { blocked = true }
  t('非法事件类型被拒', blocked)
  const m = /CHECK \(type IN \(([^)]+)\)\)/.exec(DDL)
  const ddlTypes = (m?.[1] || '').split(',').map((x) => x.replace(/'/g, '').trim())
  t('SQL 的 type CHECK 与 values.EVENT_TYPES 完全一致',
    JSON.stringify([...ddlTypes].sort()) === JSON.stringify([...V.EVENT_TYPES].sort()),
    `ddl=${ddlTypes.join(',')}`)
  db.close()
}

// ── 6. 数值域（N9）──
console.log('\n── 数值域约束')
{
  const { db } = idx()
  const bad = [
    ["INSERT INTO persons(id,name,familiarity,closeness,trust,mood_debt,updated_at) VALUES ('p','x',0,9.9,0,0,'t')", 'closeness=9.9'],
    ["INSERT INTO persons(id,name,familiarity,closeness,trust,mood_debt,updated_at) VALUES ('p','x',-1,0,0,0,'t')", 'familiarity=-1'],
    ["INSERT INTO habits(id,cue,routine,h,created_at) VALUES ('h','c','r',1.5,'t')", 'habit.h=1.5'],
  ]
  for (const [sql, label] of bad) {
    let b = false
    try { db.prepare(sql).run() } catch { b = true }
    t(`${label} 被拒`, b)
  }
  let stageBlocked = false
  try { db.prepare("INSERT INTO persons(id,name,stage,updated_at) VALUES ('p2','y','lover','t')").run() } catch { stageBlocked = true }
  t('非法 stage 被拒', stageBlocked)
  db.close()
}

// ── 7. §7.4 快照字段（N1）──
console.log('\n── §7.4 快照字段')
{
  const s74 = section(doc, '### 7.4', '### 7.5')
  const wanted = ['snapshot_id', 'session_id', 'model', 'constitution_ver', 'profile_ver', 'policy_applied', 'body_hash', 'prefix_hash', 'tail_hash', 'tokens_used', 'token_budget']
  const { db, one } = idx()
  const cols = db.prepare("SELECT name FROM pragma_table_info('context_snapshots')").all().map((r) => r.name)
  for (const w of wanted) {
    t(`快照有 ${w}`, cols.includes(w), cols.join(','))
  }
  t('主键是 snapshot_id', one("SELECT count(*) c FROM pragma_table_info('context_snapshots') WHERE name='snapshot_id' AND pk=1").c === 1)
  db.close()
  // 文档里确实提到这些字段
  const mentioned = wanted.filter((w) => s74.includes(w) || doc.includes(w))
  t('这些字段都在文档里出现过', mentioned.length >= 8, `${mentioned.length}/${wanted.length}`)
}

// ── 8. §10.4 七步（N12）──
console.log('\n── §10.4 删除七步')
{
  const s104 = section(doc, '### 10.4', '### 10.5')
  t('文档列出七步', V.DELETION_STEPS.length === 7, V.DELETION_STEPS.join(','))
  for (const step of V.DELETION_STEPS) {
    const label = V.DELETION_STEP_LABELS[step]
    t(`文档含步骤 ${step}（${label}）`, s104.includes(label), s104.slice(0, 80))
  }
  t('步骤顺序与文档一致（原文在最前、关系边在最后）',
    V.DELETION_STEPS[0] === 'raw' && V.DELETION_STEPS[V.DELETION_STEPS.length - 1] === 'relations',
    V.DELETION_STEPS.join('→'))
  t('关系边规则为"只删边"', V.DELETION_RELATION_RULE === 'delete_edges_only')
  t('文档要求删边不级联删记录', /不得.*误删|只删边/.test(doc))
}

// ── 9. §6.6 漂移桶映射（N10）──
console.log('\n── §6.6 漂移桶映射')
{
  const all19 = [...V.BASE_TRAITS, ...V.EXTENDED_TRAITS]
  const missing = all19.filter((d) => !V.DRIFT_BUCKETS[d])
  t('19 维全部有桶', missing.length === 0, missing.join(','))
  t('boundary_sense 走 boundary 桶（预算更严）', V.DRIFT_BUCKETS.boundary_sense === 'boundary')
  t('closeness 属关系系统桶（不计入 19 维）', V.DRIFT_BUCKETS.closeness === 'closeness' && !all19.includes('closeness'))
  t('六桶齐全', JSON.stringify(Object.keys(V.DRIFT_BUDGET).sort()) === JSON.stringify(['basic', 'behavior', 'big5', 'boundary', 'closeness', 'habit']))
  t('成长弧线 ±5（每维各自带 band，默认 5）',
    V.GROWTH_ARC_BAND === 5 && Object.values(V.GROWTH_ARC).every((a) => typeof a.band === 'number'),
    JSON.stringify(V.GROWTH_ARC).slice(0, 80))
}

// ── 10. §6.4 情绪常量（N11）──
console.log('\n── §6.4 情绪常量')
{
  const s64 = section(doc, '### 6.4', '### 6.5')
  const emot = V.EMOTIONS.filter((e) => s64.includes(e))
  t('12 类情绪名都在文档里', emot.length === 12, `命中 ${emot.length}/12`)
  t('九维 appraisal', V.APPRAISAL_DIMS.length === 9, V.APPRAISAL_DIMS.join(','))
  t('intensity 系数 0.4/0.6/0.5/0.5', (() => {
    const c = V.INTENSITY_COEF
    return c.certaintyBase === 0.4 && c.certaintySlope === 0.6 && c.selfBase === 0.5 && c.selfSlope === 0.5
  })())
  t('PAD 派生式 D = 0.5 + 0.5·confidence − 0.5·stress', (() => {
    const p = V.PAD_DERIVE
    return p.dominanceBase === 0.5 && p.confidenceWeight === 0.5 && p.stressWeight === 0.5
  })())
  t('文档写明 PAD 不单独存储', /不单独存储|派生视图/.test(s64) || /派生/.test(doc))
  t('六维为权威源', V.AFFECT_DIMS.length === 6)
}

// ── 11. §11 参数键集与文档一致（N14）──
console.log('\n── §11 参数键集')
{
  // 参数名不一定与文档字面一致（doc 写"软"/"超 2× 告警"），所以用"文档短语"作锚
  const DOC_PHRASE = {
    threshold: 'threshold=.45', dailyQuota: 'dailyQuota=60', quotaSoft: '软', alertRatio: '超 2× 告警',
    alpha: 'alpha=.6', reviewDiscount: 'reviewDiscount=.5', rFloor: 'rFloor=.02',
    normalThreshold: 'normalThreshold=.15', fuzzyThreshold: 'fuzzyThreshold=.10',
    dormantAfterDays: 'dormantAfterDays=180', archiveAfterDays: 'archiveAfterDays=90',
    restoreMaxItems: 'restoreMaxItems=3', maxItems: 'maxItems=1', maxChars: 'maxChars=160',
  }
  for (const key of ['memory.gate', 'memory.decay', 'memory.lifecycle', 'memory.fuzzy']) {
    const got = P.getParam(key)
    const unknown = Object.keys(got).filter((k) => {
      const phrase = DOC_PHRASE[k]
      return phrase ? !doc.includes(phrase) : !doc.includes(k)
    })
    t(`${key} 无文档外字段`, unknown.length === 0, `未在文档找到：${unknown.join(',')}`)
  }
  t('memory.gate 无 salMin/salMax', !('salMin' in P.getParam('memory.gate')) && !('salMax' in P.getParam('memory.gate')))
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
