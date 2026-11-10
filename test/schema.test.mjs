/**
 * 表结构与 §4.1 / §4.2 / §4.3 的一致性测试
 *
 * 判据全部来自文档：
 *   · §4.3 表格解析出 43 张逻辑表（其中 ★ 29 张）→ 与 schema.sql 的 CREATE TABLE 集合逐一比对
 *   · §4.2 列清单 → memories 表必须**每一列都在**
 *   · 三索引（memory_fts / memory_fts_tri / memory_gram）必须可查询
 *   · 实际建库必须成功（把 DDL 跑一遍，不是只读文本）
 */
import fs from 'node:fs'
import { loadPinnedDoc, PINNED_DOC_VERSION, section } from './_doc.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { EXTRA_TABLES } from '../core/registry.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const NEXT = path.resolve(HERE, '..')

const { text: doc, name: docName } = loadPinnedDoc()
console.log(`设计文档：${docName}（钉死 ${PINNED_DOC_VERSION}）`)
const ddl = fs.readFileSync(path.join(NEXT, 'core', 'schema.sql'), 'utf8')

let pass = 0, fail = 0
const t = (n, c, e = '') => { if (c) { pass++; console.log('  ✓', n) } else { fail++; console.log('  ✗', n, e) } }

// ── 1. §4.3：43 张逻辑表 / 29 张 ★ ──
console.log('── §4.3 逻辑目录')
const i43 = doc.indexOf('### 4.3')
const j43 = doc.indexOf('### 4.4', i43)
const logical = []
for (const line of doc.slice(i43, j43).split('\n')) {
  const s = line.trim()
  if (!s.startsWith('|')) continue
  const cells = s.split('|').slice(1, -1).map((x) => x.trim())
  if (cells.length !== 2 || cells[0] === '域') continue
  const cell = cells[1].replace(/（[^）]*）/g, '')
  for (const m of cell.matchAll(/`([a-z_]+)`(★)?/g)) logical.push({ name: m[1], mvp: m[2] === '★' })
}
{
  t('文档解析到 43 张逻辑表', logical.length === 43, String(logical.length))
  t('文档解析到 29 张 ★（MVP）', logical.filter((x) => x.mvp).length === 29, String(logical.filter((x) => x.mvp).length))
}

// ── 2. DDL 里的表集合与文档逐一比对 ──
console.log('\n── 表集合比对')
const ddlTables = [...ddl.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+([a-z_]+)/gi)].map((m) => m[1].toLowerCase())
const ddlVirtual = [...ddl.matchAll(/CREATE VIRTUAL TABLE(?: IF NOT EXISTS)?\s+([a-z_]+)/gi)].map((m) => m[1].toLowerCase())
const allDdl = new Set([...ddlTables, ...ddlVirtual])
{
  const missing = logical.map((x) => x.name).filter((n) => !allDdl.has(n))
  t('43 张逻辑表全部建表', missing.length === 0, `缺：${missing.join(',')}`)

  // 文档外的表必须显式记账——数据源是 registry.EXTRA_TABLES（**单一真源**），不在这里硬编码
  const declaredExtra = EXTRA_TABLES
  const extra = [...allDdl].filter((n) => !logical.some((x) => x.name === n))
  const undeclared = extra.filter((n) => !declaredExtra.includes(n))
  t('文档外的表都已显式声明（数据源 registry.EXTRA_TABLES）', undeclared.length === 0, undeclared.join(','))
  const staleExtra = declaredExtra.filter((n) => !allDdl.has(n))
  t('EXTRA_TABLES 不得有陈旧条目（登记了但 DDL 里没有）', staleExtra.length === 0, staleExtra.join(','))
  t('新增表在 DDL 注释里写明"需回写文档 §4.3"', /需回写文档 §4\.3/.test(ddl))
}

// ── 3. §4.2：memories 必须覆盖所有要求的列 ──
console.log('\n── §4.2 memories 列')
{
  const i42 = doc.indexOf('### 4.2')
  const required = new Set()
  for (const line of doc.slice(i42, i43).split('\n')) {
    const s = line.trim()
    if (!s.startsWith('|')) continue
    const cells = s.split('|').slice(1, -1).map((x) => x.trim())
    if (!cells.length || cells[0] === '列' || cells[0] === '---') continue
    for (const m of cells[0].matchAll(/`([a-z_,\s]+)`/g)) {
      for (const col of m[1].split(',')) {
        const c = col.trim()
        if (/^[a-z_]+$/.test(c)) required.add(c)
      }
    }
  }
  // 文档用 memory_strength 作对外名、r_strength 作兼容列，两个都要求
  const memCols = new Set([...ddl.slice(ddl.indexOf('CREATE TABLE IF NOT EXISTS memories'), ddl.indexOf('CREATE INDEX IF NOT EXISTS idx_mem_active'))
    .matchAll(/^\s{2}([a-z_]+)\s/gm)].map((m) => m[1]))
  const missing = [...required].filter((c) => !memCols.has(c))
  t(`§4.2 要求 ${required.size} 个列全部存在`, missing.length === 0, `缺：${missing.join(',')}`)
  t('epistemic_status 是 6 态', /epistemic_status[^;]*CHECK \(epistemic_status IN \('observed','confirmed','inferred','hypothesis','disputed','retracted'\)\)/s.test(ddl))
  // §5.4：origin 取值从文档解析（原来这里手写正则，导致"文档加一个 guessed"检测不到）
  {
    const i54 = doc.indexOf('### 5.4')
    const s54 = i54 > 0 ? doc.slice(i54, doc.indexOf('### 5.5', i54)) : ''
    const row = s54.split('\n').find((l) => /\|\s*`origin`\s*\|/.test(l))
    const docOrigin = row
      ? row.split('|')[2].split('/').map((x) => x.replace(/[`*\s]/g, '')).filter((x) => x && /^[a-z_]+$/.test(x))
      : []
    t('文档 §5.4 可解析 origin 取值', docOrigin.length >= 4, docOrigin.join(','))
    const m = /origin[^;]*CHECK \(origin IN \(([^)]+)\)\)/s.exec(ddl)
    const ddlOrigin = (m?.[1] || '').split(',').map((x) => x.replace(/'/g, '').trim())
    t('origin 集合与文档完全相等（双向）',
      JSON.stringify(docOrigin.slice().sort()) === JSON.stringify(ddlOrigin.slice().sort()),
      `doc=${docOrigin.join(',')} ddl=${ddlOrigin.join(',')}`)
  }
  t('sensitivity 4 档', /sensitivity[^;]*CHECK \(sensitivity IN \('normal','personal','sensitive','restricted'\)\)/s.test(ddl))
  // 允许省略（由触发器派生），但取值域仍是 4 态
  t('cloud_policy 4 态', /cloud_policy[^;]*CHECK \(cloud_policy IS NULL OR \(cloud_policy IN \('allow','redact','confirm','deny'\)/s.test(ddl))
  // §10.1：cloud_policy 由 sensitivity 派生，不允许自由组合
  t('cloud_policy 由 sensitivity 派生（CASE 约束）', /cloud_policy = CASE sensitivity/.test(ddl))
  t('restricted 必须 deny', /ELSE 'deny' END/.test(ddl))
  // §4.5 状态双轴：status 六值（含 candidate）、epistemic 六值（含 retracted）——期望值从文档行解析
  const i45 = doc.indexOf('### 4.5')
  const j45 = doc.indexOf('## 5', i45)
  const s45 = doc.slice(i45, j45)
  const rowVals = (label) => {
    for (const line of s45.split('\n')) {
      if (!line.includes(label)) continue
      const cells = line.split('|').slice(1, -1).map((x) => x.trim())
      const cell = cells.find((c) => c.includes('/')) || ''
      return cell.split('/').map((v) => v.replace(/[*`\s]/g, '')).filter(Boolean)
    }
    return []
  }
  const docStatus = rowVals('`status`（生命周期）')
  const docEpistemic = rowVals('`epistemic_status`')
  t('文档解析到 status 六值', docStatus.length === 6, docStatus.join(','))
  t('文档解析到 epistemic 六值', docEpistemic.length === 6, docEpistemic.join(','))
  t('status 的 CHECK 与 §4.5 完全一致（含 candidate、不含 retracted）',
    (() => {
      // §10.3：未回执的写入停留在哪个状态，必须从文档解析（而不是抄代码）
      const i103 = doc.indexOf('### 10.3')
      const s103 = i103 > 0 ? doc.slice(i103, doc.indexOf('### 10.4', i103)) : ''
      const holdState = /停留在\s*`?([a-z_]+)`?/.exec(s103)
      t('文档 §10.3 给出"未回执停留"的状态名', !!holdState, s103.slice(0, 60))
      // 只认生命周期那一列（epistemic_status 也有 DEFAULT，不能混）
      const ddlDefault = /\n  status\s+TEXT NOT NULL DEFAULT '([a-z_]+)'/.exec(ddl)
      t('DDL 默认状态 = 文档要求的状态',
        !!holdState && !!ddlDefault && ddlDefault[1] === holdState[1],
        `doc=${holdState?.[1]} ddl=${ddlDefault?.[1]}`)
      const m = new RegExp(`status\\s+TEXT NOT NULL DEFAULT '~HOLD~'\\s*\\n\\s*CHECK \\(status IN \\(([^)]+)\\)\\)`.replace('~HOLD~', holdState ? holdState[1] : 'candidate')).exec(ddl)
      if (!m) return false
      const ddlVals = m[1].split(',').map((v) => v.trim().replace(/'/g, ''))
      return JSON.stringify(ddlVals.slice().sort()) === JSON.stringify(docStatus.slice().sort())
    })(),
    String(/CHECK \(status IN \(([^)]+)\)\)/.exec(ddl)?.[1]))
  t('status 不含 retracted（R15：retracted 只属 epistemic 轴）', !/CHECK \(status IN \([^)]*retracted/.test(ddl))
  t('epistemic 的 CHECK 与 §4.5 完全一致（含 retracted）',
    (() => {
      const m = /epistemic_status[^;]*CHECK \(epistemic_status IN \(([^)]+)\)\)/s.exec(ddl)
      if (!m) return false
      const ddlVals = m[1].split(',').map((v) => v.trim().replace(/'/g, ''))
      return JSON.stringify(ddlVals.slice().sort()) === JSON.stringify(docEpistemic.slice().sort())
    })())
  t('last_access_at 保留但注释写明"只读不写"', /last_access_at\s+TEXT,\s*--\s*历史兼容/.test(ddl))
}

// ── 4. 真建一遍库（DDL 可执行性 + 三索引可查询）──
console.log('\n── 实际建库')
{
  const db = new DatabaseSync(':memory:')
  let ok = true; let err = ''
  try { db.exec(ddl) } catch (e) { ok = false; err = e.message }
  t('DDL 可执行', ok, err)
  if (ok) {
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all().map((r) => r.name)
    t('建出的表包含 memories', names.includes('memories'))
    t('三索引齐全（fts / fts_tri / gram）',
      names.includes('memory_fts') && names.includes('memory_fts_tri') && names.includes('memory_gram'),
      names.filter((n) => /fts|gram/.test(n)).join(','))
    // 可查询性
    let q = true
    try {
      db.prepare("INSERT INTO memory_fts(memory_id, gist, detail, content) VALUES ('m1','面试被拒','面试被拒了','她说面试被拒')").run()
      db.prepare("INSERT INTO memory_fts_tri(memory_id, gist, detail) VALUES ('m1','面试被拒','面试被拒了')").run()
      // unicode61 把整个中文串当单个 token：精确词命中；子串检索由 trigram 索引负责
      const r1 = db.prepare("SELECT count(*) c FROM memory_fts WHERE memory_fts MATCH '面试被拒'").get()
      // trigram 分词器要求 ≥3 字符，2 字子串本来就查不到（分词器真实行为）
      const r2 = db.prepare("SELECT count(*) c FROM memory_fts_tri WHERE memory_fts_tri MATCH '面试被'").get()
      q = r1.c >= 1 && r2.c >= 1
    } catch (e) { q = false; err = e.message }
    t('FTS 精确词可查 / trigram 子串可查', q, err)
    // §10.4 回执四态：从文档代码块解析
    {
      const i104 = doc.indexOf('completed              全部步骤成功')
      const block = i104 > 0 ? doc.slice(i104 - 200, i104 + 400) : ''
      const states = ['completed', 'partially_completed', 'failed', 'pending_backup_expiry']
        .filter((s) => block.includes(s))
      t('文档含 §10.4 四态回执', states.length === 4, states.join(','))
      const m = /CHECK \(status IN \(([^)]+)\)\)/.exec(ddl.slice(ddl.indexOf('CREATE TABLE IF NOT EXISTS deletion_jobs')))
      const ddlStates = (m?.[1] || '').split(',').map((v) => v.replace(/'/g, '').trim())
      t('deletion_jobs.status 含全部四态', states.every((s) => ddlStates.includes(s)), ddlStates.join(','))
    }

    // §4.4 actor 四值 / access_source 六值
    {
      const i44 = doc.indexOf('### 4.4')
      const j44 = doc.indexOf('### 4.5', i44)
      const s44 = doc.slice(i44, j44)
      const actors = (s44.match(/\|\s*\*\*?`?(user|agent|system|admin)`?/g) || []).length
      const sources = ['auto_recall', 'explicit_query', 'user_detail_view', 'admin_view', 'timeline_view', 'eval_replay']
        .filter((x) => s44.includes(x))
      t('文档列出 6 种 access_source', sources.length === 6, sources.join(','))
      const m = /access_source[^;]*CHECK \(access_source IN \(([^)]+)\)\)/s.exec(ddl)
      const ddlSources = (m?.[1] || '').split(',').map((v) => v.replace(/'/g, '').trim())
      t('access_source CHECK 与文档六值一致', JSON.stringify(ddlSources.slice().sort()) === JSON.stringify(sources.slice().sort()), ddlSources.join(','))
      t('access_log.actor 有 CHECK（R22 前置依赖）', /actor TEXT NOT NULL\s*\n\s*CHECK \(actor IN \('user','agent','system','admin'\)\)/.test(ddl))
      t('admin_view 不在更新 last_user_accessed_at 的名单里（文档明说）', /admin_view[^。]*不在[^。]*名单/.test(doc))
    }

    // §5.3 七种记忆类型
    {
      const types = ['identity', 'semantic', 'social', 'procedural', 'episodic', 'affective', 'prospective']
      const m = /memory_type\s+TEXT NOT NULL\s*\n\s*CHECK \(memory_type IN \(([^)]+)\)\)/.exec(ddl)
      const ddlTypes = (m?.[1] || '').split(',').map((v) => v.replace(/'/g, '').trim())
      t('memory_type CHECK 覆盖七类', JSON.stringify(ddlTypes.slice().sort()) === JSON.stringify(types.slice().sort()), ddlTypes.join(','))
    }

    // §9.2 outbox 退避与死信
    {
      t('outbox 有 next_attempt_at（退避）', /next_attempt_at TEXT/.test(ddl))
      t('outbox 状态含 dead（死信）', /CHECK \(status IN \('pending','processing','done','dead'\)\)/.test(ddl))
      t('文档写明退避 1s→2s→4s / 上限 5min / 5 次',
        /1s→2s→4s/.test(doc) && /上限\s*5min/.test(doc) && /5\s*次/.test(doc))
    }

    // 一致性约束抽查
    let rejected = false
    try { db.prepare("INSERT INTO memories(id, memory_type, gist, status, created_at) VALUES ('x','episodic','g','retracted','t')").run() } catch { rejected = true }
    t('status=retracted 被 CHECK 拒绝（R15）', rejected)
    let rejected2 = false
    try { db.prepare("INSERT INTO memories(id, memory_type, gist, sensitivity, created_at) VALUES ('y','episodic','g','secret','t')").run() } catch { rejected2 = true }
    t('sensitivity=secret 被 CHECK 拒绝', rejected2)
    // plan_scope 唯一 active
    db.prepare("INSERT INTO plans(id,title,plan_scope,status,created_at) VALUES ('p1','a','s1','active','t')").run()
    let dupPlan = false
    try { db.prepare("INSERT INTO plans(id,title,plan_scope,status,created_at) VALUES ('p2','b','s1','active','t')").run() } catch { dupPlan = true }
    t('同一 plan_scope 只能有一个 active plan', dupPlan)
    // 关系事件幂等键
    db.prepare("INSERT INTO relationship_events(id,person_id,evidence_id,event_kind,at) VALUES ('e1','p','ev','deceive','t')").run()
    let dupEv = false
    try { db.prepare("INSERT INTO relationship_events(id,person_id,evidence_id,event_kind,at) VALUES ('e2','p','ev','deceive','t')").run() } catch { dupEv = true }
    t('(person,evidence,kind) 唯一（§6.5 幂等）', dupEv)
    // 习惯周期幂等
    db.prepare("INSERT INTO habit_events(id,habit_id,kind,at,period_start) VALUES ('h1','hab','decay','t','2026-11-01')").run()
    let dupHabit = false
    try { db.prepare("INSERT INTO habit_events(id,habit_id,kind,at,period_start) VALUES ('h2','hab','decay','t','2026-11-01')").run() } catch { dupHabit = true }
    t('每周期只扣一次（habit 幂等键）', dupHabit)
  }
  db.close()
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
