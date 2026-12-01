/**
 * 附录 H.2：迁移五步（缺一步即失败）。
 *
 * 设计依据：v4.0 附录 H.2
 * 1. 备份两个域（事件流 + L-Sem 主库）
 * 2. 在**副本**上执行迁移
 * 3. 校验：条目数、`payload_hash` 抽样、`evidence-recall@5` 差异 ≤1pp；
 *    摘要密钥不可得时受影响载荷隔离并标 `blocked: no-integrity-key`，
 *    不得把迁移记为整体 `pass`
 * 4. 记录结果（版本、耗时、校验摘要）
 * 5. 失败 → 保留旧数据、回滚、不得半迁移运行
 *
 * 约束：原目录在成功并显式 `apply` 之前**只读不动**；所有迁移动作发生在副本上。
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDir, statSafe, writeJsonAtomic, readJsonLines } from '../util/atomic.js'
import { sha256Hex } from '../util/hash.js'
import { layout } from '../sys/paths.js'
import { createBackup } from './backup.js'
import { preflightMigration } from './migrate.js'
import { readPayload } from '../crypto/payload.js'
import { getKek, getDigestKey, keysStatus } from '../crypto/keys.js'
import { tokenize, matchExpression } from '../util/text.js'
import { VERSIONS } from '../constants.js'

/**
 * 已注册的迁移步骤：`${kind}:${from}->${to}` → (db) => void
 * 没有注册的版本对视为「无可用迁移」，必须在 H.2 第 2 步失败（不得假装成功）。
 * @type {Map<string, (db: DatabaseSync) => void>}
 */
export const MIGRATIONS = new Map()

export function registerMigration(kind, from, to, fn) {
  MIGRATIONS.set(`${kind}:${from}->${to}`, fn)
}

function copyTree(from, to, skipDirs = new Set(['backups'])) {
  ensureDir(to)
  const walk = (dir, prefix = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      const src = path.join(dir, e.name)
      const dst = path.join(to, rel)
      if (e.isDirectory()) {
        if (skipDirs.has(e.name)) continue
        ensureDir(dst)
        walk(src, rel)
      } else if (e.isFile()) {
        fs.copyFileSync(src, dst)
      }
    }
  }
  walk(from)
  return to
}

function stagedDirPreview(dataDir, now) {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
  return dataDir + '.migrating-' + stamp
}

function countRows(db, sql) {
  try {
    return Number(db.prepare(sql).get()?.c ?? 0)
  } catch {
    return null
  }
}

/** evidence-recall@k：用同一批查询在两份库上取 top-k，比较 id 集合 */
function recallSet(db, queries, k) {
  const out = new Map()
  for (const q of queries) {
    const expr = matchExpression(q)
    if (!expr) {
      out.set(q, [])
      continue
    }
    try {
      const rows = db
        .prepare(
          `SELECT memory_id FROM memory_fts WHERE memory_fts MATCH ? LIMIT ?`,
        )
        .all(expr, k)
      out.set(q, rows.map((r) => r.memory_id).sort())
    } catch {
      out.set(q, [])
    }
  }
  return out
}

function diffSets(a, b) {
  const all = new Set([...a, ...b])
  let diff = 0
  for (const id of all) if (!a.includes(id) || !b.includes(id)) diff += 1
  return diff
}

/**
 * 执行迁移五步。
 * @param {{
 *   dataDir:string, kind?:string, toVersion?:number, nowMs?:number, keystore?:string,
 *   sampleSize?:number, recallK?:number, queries?:string[], apply?:boolean,
 *   backupTier?:'L0'|'L1', anchorPath?:string
 * }} opts
 * @returns {{
 *   ok:boolean, state:'no-migration-needed'|'verified'|'failed',
 *   steps:Array<{step:number, name:string, ok:boolean, detail:string}>,
 *   verify?:object, report?:object, stagedDir?:string, error?:string
 * }}
 */
export function runMigration(opts) {
  const dataDir = path.resolve(opts.dataDir)
  const now = opts.nowMs ?? Date.now()
  const kind = opts.kind ?? 'DB_SCHEMA_VERSION'
  const L = layout(dataDir)
  const steps = []
  const step = (n, name, ok, detail = '') => {
    steps.push({ step: n, name, ok, detail })
    return ok
  }
  const fail = (n, name, detail) => {
    step(n, name, false, detail)
    return { ok: false, state: 'failed', steps, error: detail }
  }

  if (!statSafe(L.root)) return fail(0, '预检', `数据目录不存在：${dataDir}`)
  const before = statSafe(L.db) ? new DatabaseSync(L.db, { readOnly: true }) : null
  const fromVersion = before ? Number(before.prepare('PRAGMA user_version').get()?.user_version ?? 0) : 0
  const toVersion = opts.toVersion ?? VERSIONS[kind]
  if (fromVersion === toVersion) {
    before?.close()
    step(0, '预检', true, `版本相同（${fromVersion}），无需迁移`)
    return { ok: true, state: 'no-migration-needed', steps, verify: null }
  }
  step(0, '预检', true, `${kind}: ${fromVersion} → ${toVersion}`)

  // ① 备份两个域
  // §16.5-14/16：迁移前必须确认旧写者已停止、且没有未完成处置（D-021）
  const gate = preflightMigration({ from: dataDir, to: stagedDirPreview(dataDir, now), confirmWriterStopped: opts.confirmWriterStopped })
  if (!gate.ok) {
    before?.close()
    const bad = gate.checks.filter((c) => !c.ok)
    return fail(0, '预检', bad.map((c) => c.name + '：' + c.detail).join('；'))
  }
  const bk = createBackup({ dataDir, freshnessTier: opts.backupTier ?? 'L0', nowMs: now, anchorPath: opts.anchorPath })
  if (!bk.ok) {
    before?.close()
    return fail(1, '备份两个域', bk.error ?? '备份失败')
  }
  const hasEvents = Boolean(statSafe(L.events))
  step(1, '备份两个域', true, `备份 ${path.basename(bk.dir)}（事件流=${hasEvents ? '有' : '无'}，主库=${statSafe(L.db) ? '有' : '无'}）`)

  // ② 在副本上迁移
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
  const stagedDir = `${dataDir}.migrating-${stamp}`
  try {
    copyTree(dataDir, stagedDir)
  } catch (error) {
    before?.close()
    return fail(2, '副本上执行迁移', `复制失败：${error.message}`)
  }
  const stagedDbPath = path.join(stagedDir, 'mind.db')
  let staged = null
  try {
    staged = new DatabaseSync(stagedDbPath)
    const mig = MIGRATIONS.get(`${kind}:${fromVersion}->${toVersion}`)
    if (!mig) throw new Error(`没有注册的迁移步骤：${kind} ${fromVersion}→${toVersion}`)
    staged.exec('BEGIN IMMEDIATE')
    mig(staged)
    staged.exec(`PRAGMA user_version = ${toVersion}`)
    staged.exec('COMMIT')
  } catch (error) {
    try {
      staged?.exec('ROLLBACK')
    } catch {
      /* ignore */
    }
    staged?.close()
    before?.close()
    fs.rmSync(stagedDir, { recursive: true, force: true })
    return fail(2, '副本上执行迁移', `${error.message}（已回滚，原数据未动）`)
  }
  step(2, '副本上执行迁移', true, `副本 ${path.basename(stagedDir)}，user_version=${toVersion}`)

  // ③ 校验
  const verify = { counts: {}, payload: {}, recall: {}, overall: 'pass' }
  try {
    const memBefore = countRows(before, 'SELECT COUNT(*) AS c FROM memories')
    const memAfter = countRows(staged, 'SELECT COUNT(*) AS c FROM memories')
    const evBefore = countRows(before, 'SELECT COUNT(*) AS c FROM events_index')
    const evAfter = countRows(staged, 'SELECT COUNT(*) AS c FROM events_index')
    verify.counts = { memories: { before: memBefore, after: memAfter, ok: memBefore === memAfter }, events: { before: evBefore, after: evAfter, ok: evBefore === evAfter } }

    // payload_hash 抽样
    const ks = keysStatus({ ksDir: opts.keystore })
    const kek = ks.kek ? getKek({ ksDir: opts.keystore }) : null
    const digestKey = ks.digest ? getDigestKey({ ksDir: opts.keystore }) : null
    const rows = staged
      .prepare(
        `SELECT id, payload_ref, payload_hash FROM memories WHERE payload_ref IS NOT NULL
         UNION ALL
         SELECT event_id AS id, payload_ref, payload_hash FROM events_index WHERE payload_ref IS NOT NULL
         LIMIT ?`,
      )
      .all(opts.sampleSize ?? 5)
    const sampled = []
    for (const r of rows) {
      if (!digestKey) {
        sampled.push({ id: r.id, status: 'blocked: no-integrity-key' })
        continue
      }
      const got = readPayload({ dataDir: stagedDir, ref: r.payload_ref, hash: r.payload_hash, kek, digestKey })
      sampled.push({ id: r.id, status: got.ok ? got.verify : `failed:${got.reason}` })
    }
    verify.payload = {
      sampled: sampled.length,
      ok: sampled.every((s) => s.status === 'ok'),
      blocked: sampled.filter((s) => String(s.status).includes('no-integrity-key')).length,
      items: sampled,
    }

    // evidence-recall@k 差异
    const k = opts.recallK ?? 5
    const queries = opts.queries ?? staged
      .prepare("SELECT title, gist FROM memories WHERE title IS NOT NULL LIMIT 3")
      .all()
      .map((r) => String(r.title))
      .filter(Boolean)
    if (queries.length > 0) {
      const setA = recallSet(before, queries, k)
      const setB = recallSet(staged, queries, k)
      let worst = 0
      for (const q of queries) worst = Math.max(worst, diffSets(setA.get(q) ?? [], setB.get(q) ?? []))
      const rate = queries.length > 0 ? worst / k : 0
      verify.recall = { queries: queries.length, k, worstDiff: worst, rate: Number(rate.toFixed(4)), threshold: 0.01, ok: rate <= 0.01 }
    } else {
      verify.recall = { queries: 0, ok: true, note: '无可用于取样的查询' }
    }

    const allOk = verify.counts.memories.ok && verify.counts.events.ok && verify.payload.ok && verify.recall.ok
    verify.overall = !allOk ? 'failed' : 'pass'
  } catch (error) {
    verify.overall = 'failed'
    verify.error = error.message
  }
  before?.close()
  staged?.close()

  if (verify.overall !== 'pass') {
    fs.rmSync(stagedDir, { recursive: true, force: true })
    step(3, '校验', false, `不通过：${JSON.stringify(verify.counts)} payload=${verify.payload.ok} recall=${verify.recall.ok}`)
    return { ok: false, state: 'failed', steps, verify, error: '校验未通过（副本已丢弃，原数据未动）' }
  }
  step(3, '校验', true, `条目数一致、载荷抽样 ${verify.payload.sampled} 条、recall 差异 ${verify.recall.worstDiff ?? 0}/${verify.recall.k}`)

  // ④ 记录结果
  const report = {
    kind,
    from: fromVersion,
    to: toVersion,
    at: new Date(now).toISOString(),
    elapsedMs: Date.now() - now,
    backup: bk.dir,
    staged: stagedDir,
    verifyDigest: sha256Hex(JSON.stringify(verify)),
    versions: { ...VERSIONS },
  }
  const reportFile = path.join(dataDir, `migration-report-${stamp}.json`)
  writeJsonAtomic(reportFile, { ...report, steps })
  step(4, '记录结果', true, path.basename(reportFile))

  // ⑤ 交付：默认不切换（apply=false），避免「半迁移运行」
  if (!opts.apply) {
    step(5, '交付', true, `副本已验证并保留在 ${path.basename(stagedDir)}；未切换（apply=false）`)
    return { ok: true, state: 'verified', steps, verify, report, stagedDir, reportFile }
  }
  try {
    const oldDir = `${dataDir}.pre-migration-${stamp}`
    fs.renameSync(dataDir, oldDir)
    fs.renameSync(stagedDir, dataDir)
    step(5, '交付', true, `已切换；旧目录保留为 ${path.basename(oldDir)}`)
    return { ok: true, state: 'verified', steps, verify, report, stagedDir: dataDir, reportFile }
  } catch (error) {
    return fail(5, '交付', `切换失败：${error.message}（副本仍在 ${path.basename(stagedDir)}，原数据未动）`)
  }
}
