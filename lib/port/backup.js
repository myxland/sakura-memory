/**
 * 备份：清单 + 三个切点 + 密钥材料隔离。
 *
 * 设计依据：v4.0 §10.1（备份包 manifest：sequence / watermark / 哈希 / 清单版本；
 * 三个切点须同一时刻；增量按 sequence；**增量包不得单独恢复**）、
 * §10.6 四档导出（数据全量 / 凭据独立包 / 只导身份 / 恢复演练包）、
 * §5.10（KEK 永不进备份；明文载荷不得进备份）。
 *
 * 约束：
 * - 清单必须包含「用了哪一档新鲜度来源」，否则恢复时无法判断旧包风险。
 * - 备份是**只读快照**：生成后不改动源数据目录。
 * - 缺密钥时备份照常生成，但清单标 `keystore_required: true`。
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDir, statSafe, writeJsonAtomic, listFiles, dirUsage, readJsonLines } from '../util/atomic.js'
import { sha256Hex, canonicalJson } from '../util/hash.js'
import { layout } from '../sys/paths.js'
import { ledgerHeads } from '../self/ledger.js'
import { lastSequence } from '../self/eventlog.js'
import { getMetaNumber } from '../db/db.js'
import { VERSIONS } from '../constants.js'
import { appendAnchor } from '../freshness/sources.js'
import { appendSystemEvent } from '../archive/system-events.js'

export const BACKUP_FORMAT = 'dsh-mind-backup'

function archiveInventory(dataDir) {
  const dir = path.join(dataDir, 'archive')
  const shards = []
  try { for (const x of fs.readdirSync(dir)) if (/^\d{4}-\d{2}\.db$/.test(x)) shards.push(x.slice(0, 7)) } catch { /* no archive */ }
  let tombstones = []
  const cat = path.join(dir, 'catalog.db')
  if (statSafe(cat)) {
    try {
      const db = new DatabaseSync(cat, { readOnly: true })
      tombstones = db.prepare('SELECT target, at, reason FROM tombstones').all()
      db.close()
    } catch { /* ignore */ }
  }
  return { shards: shards.sort(), tombstones }
}

/** 允许进备份的数据文件（相对数据目录） */
const INCLUDE_FILES = [
  'events.jsonl',
  'redaction-ledger.jsonl',
  'notes.json',
  'appointments.json',
  'works.json',
  'home.json',
  'persona.md',
]
/** 永不进备份 */
const EXCLUDE_PATTERNS = [
  { pattern: /^payloads\/.*\.bin$/i, why: '明文载荷不得进备份（§5.10）' },
  { pattern: /^\.writer\.lock$/, why: '锁文件无意义' },
  { pattern: /^instance\.json$/, why: '实例声明会在恢复后重建' },
  { pattern: /^logs\//, why: '日志不参与恢复' },
  { pattern: /^trace\//, why: '追踪不参与恢复' },
]

function relFiles(root) {
  const out = []
  const walk = (dir, prefix = '') => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (rel === 'backups') continue
        walk(abs, rel)
      } else if (e.isFile()) {
        out.push(rel)
      }
    }
  }
  walk(root)
  return out.sort()
}

function excluded(rel) {
  return EXCLUDE_PATTERNS.find((x) => x.pattern.test(rel))
}

/**
 * 用 SQLite 的 VACUUM INTO 做一致性快照（不改动源库）。
 */
function snapshotDb(dbFile, destFile) {
  if (!statSafe(dbFile)) return { ok: false, reason: 'no-db' }
  const db = new DatabaseSync(dbFile, { readOnly: true })
  try {
    const safe = destFile.replace(/'/g, "''")
    db.exec(`VACUUM INTO '${safe}'`)
    return { ok: true, bytes: statSafe(destFile)?.size ?? 0 }
  } catch (error) {
    return { ok: false, reason: error.message }
  } finally {
    try {
      db.close()
    } catch {
      /* ignore */
    }
  }
}

/**
 * 生成备份。
 * @param {{
 *   dataDir:string, destRoot?:string, nowMs?:number, freshnessTier?:'L0'|'L1'|'L2',
 *   anchorPath?:string, historyKeep?:number, label?:string
 * }} input
 * @returns {{ok:boolean, dir?:string, manifest?:object, warnings:string[], error?:string}}
 */
export function createBackup(input) {
  const dataDir = path.resolve(input.dataDir)
  const now = input.nowMs ?? Date.now()
  // 目录名必须唯一：只到秒会撞名并静默覆盖上一个备份（§10.1）
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-')
  const ms = String(now % 1000).padStart(3, '0')
  const L = layout(dataDir)
  const destRoot = path.resolve(input.destRoot ?? L.backups)
  let dir = path.join(destRoot, `mind-backup-${stamp}-${ms}${input.label ? '-' + input.label : ''}`)
  if (statSafe(dir)) {
    let n = 1
    while (statSafe(`${dir}-${n}`)) n += 1
    dir = `${dir}-${n}`
  }
  const warnings = []

  if (!statSafe(L.root)) return { ok: false, warnings, error: '数据目录不存在' }
  ensureDir(dir)

  // 1) 抓齐三个切点（同一时刻）
  // 先封存：记下事件文件此刻长度，只备份到这里（避免备份中途追加产生半行）
  const eventsBytes = statSafe(L.events)?.size ?? 0
  const dbFile = path.join(dir, 'mind.db')
  const snap = snapshotDb(L.db, dbFile)
  if (!snap.ok) warnings.push(`数据库快照失败：${snap.reason}（备份仍会生成，但恢复需重建投影）`)

  const heads = (() => {
    try {
      const { items } = readJsonLines(L.ledger)
      return ledgerHeads(items.filter((e) => e && e.chain_id && Number.isSafeInteger(e.seq)))
    } catch {
      return []
    }
  })()

  let semCommitSeq = 0
  let projectionWatermark = 0
  let counts = { events: 0, memories: null, ledger: 0 }
  if (statSafe(dbFile)) {
    try {
      const ro = new DatabaseSync(dbFile, { readOnly: true })
      semCommitSeq = getMetaNumber(ro, 'sem_commit_seq', 0)
      projectionWatermark = getMetaNumber(ro, 'projection_watermark', 0)
      try {
        counts.memories = Number(ro.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
      } catch {
        counts.memories = null
      }
      ro.close()
    } catch (error) {
      warnings.push(`读取切点失败：${error.message}`)
    }
  }

  // 2) 拷贝数据文件（排除清单）
  const files = []
  const skipped = []
  for (const rel of relFiles(dataDir)) {
    if (rel === 'mind.db' || rel === 'mind.db-wal' || rel === 'mind.db-shm') continue // 已由 VACUUM 快照替代
    const gate = excluded(rel)
    if (gate) {
      skipped.push({ path: rel, why: gate.why })
      continue
    }
    const src = path.join(dataDir, rel)
    const st = statSafe(src)
    if (!st || !st.isFile()) continue
    const dst = path.join(dir, rel)
    ensureDir(path.dirname(dst))
    if (rel === 'events.jsonl') {
      // 封存边界：只复制到 eventsBytes（绝不复制备份开始后才追加的行）
      const buf = fs.readFileSync(src)
      fs.writeFileSync(dst, buf.subarray(0, Math.min(buf.length, eventsBytes)))
    } else {
      fs.copyFileSync(src, dst)
    }
    files.push({ path: rel, bytes: st.size, sha256: sha256Hex(fs.readFileSync(dst)) })
  }
  if (snap.ok) {
    const st = statSafe(dbFile)
    files.push({ path: 'mind.db', bytes: st.size, sha256: sha256Hex(fs.readFileSync(dbFile)) })
  }

  counts.events = lastSequence(L.events)
  counts.ledger = heads.reduce((n, h) => n + h.count, 0)

  // 3) 清单（不含任何凭据材料）
  const manifest = {
    format: BACKUP_FORMAT,
    version: 1,
    created_at: new Date(now).toISOString(),
    app_versions: { ...VERSIONS },
    list_version: 1,
    cut: {
      events_last_sequence: counts.events,
      events_bytes: eventsBytes,
      sem_commit_seq: semCommitSeq,
      projection_watermark: projectionWatermark,
      ledger_heads: heads,
      persona_version: VERSIONS.PERSONA_SCHEMA_VERSION,
    },
    counts,
    freshness: {
      tier: input.freshnessTier ?? 'L1',
      anchor_path: input.anchorPath ?? null,
      note: '恢复时必须用同一档或更高档校验，否则旧包可能复活已删内容',
    },
    credentials: {
      kek_included: false,
      digest_key_included: false,
      keystore_required: true,
      note: 'KEK 与摘要密钥永不进备份；换机需另导凭据迁移包（§10.6 档③）',
    },
    files,
    skipped,
    archive: archiveInventory(dataDir),
    kind: 'full',
    usage: dirUsage(dir),
  }
  manifest.manifest_hash = sha256Hex(canonicalJson({ ...manifest, manifest_hash: undefined }))
  writeJsonAtomic(path.join(dir, 'manifest.json'), manifest)

  // 3b) 声称 L1 就必须真的写锚点，否则恢复时必然阻断（自相矛盾）
  let anchor = null
  if ((input.freshnessTier ?? 'L1') === 'L1' && input.anchorPath) {
    try {
      anchor = appendAnchor(input.anchorPath, heads, { at: manifest.created_at })
      if (!anchor.ok) warnings.push('锚点写入不完整，恢复可能需要降级')
    } catch (error) {
      warnings.push(`锚点写入失败：${error.message}（恢复时将只能降级为 L0）`)
    }
  } else if ((input.freshnessTier ?? 'L1') === 'L1') {
    warnings.push('未配置 anchorPath：清单标 L1 但没有外部锚点，恢复将被阻断或需显式降级')
  }

  // 4) 保留策略：同父目录内保留最近 N 份
  const keep = Number(input.historyKeep ?? 2)
  let pruned = []
  if (keep > 0) {
    try {
      const all = fs
        .readdirSync(destRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name.startsWith('mind-backup-'))
        .map((d) => d.name)
        .sort()
      if (all.length > keep) {
        pruned = all.slice(0, all.length - keep)
        for (const name of pruned) fs.rmSync(path.join(destRoot, name), { recursive: true, force: true })
      }
    } catch (error) {
      warnings.push(`清理旧备份失败：${error.message}`)
    }
  }

  try { appendSystemEvent({ dataDir }, { kind: 'backup', detail: 'backup ok', ref: path.basename(dir), nowMs: now }) } catch { /* backup must not fail for audit */ }
  return { ok: true, dir, manifest, warnings, pruned, anchor }
}

/**
 * 校验备份包（不恢复）。
 * @returns {{ok:boolean, errors:string[], manifest:object|null, present:string[]}}
 */
export function verifyBackup(dir) {
  const errors = []
  const mPath = path.join(dir, 'manifest.json')
  if (!statSafe(mPath)) return { ok: false, errors: ['缺少 manifest.json'], manifest: null, present: [] }
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(mPath, 'utf8'))
  } catch (error) {
    return { ok: false, errors: [`manifest 损坏：${error.message}`], manifest: null, present: [] }
  }
  if (manifest.format !== BACKUP_FORMAT) errors.push(`格式不符：${manifest.format}`)
  // 旧包（无 list_version）保持可校验；新包必须带清单哈希
  if (manifest.list_version) {
    if (!manifest.manifest_hash) errors.push('清单缺 manifest_hash')
    else {
      const expect = sha256Hex(canonicalJson({ ...manifest, manifest_hash: undefined }))
      if (expect !== manifest.manifest_hash) errors.push('清单哈希不符（manifest 被改动）')
    }
  }
  const present = []
  for (const f of manifest.files ?? []) {
    const p = path.join(dir, f.path)
    const st = statSafe(p)
    if (!st) {
      errors.push(`缺文件：${f.path}`)
      continue
    }
    present.push(f.path)
    if (st.size !== f.bytes) errors.push(`大小不符：${f.path}`)
    const h = sha256Hex(fs.readFileSync(p))
    if (h !== f.sha256) errors.push(`哈希不符：${f.path}`)
  }
  for (const key of ['events_last_sequence', 'sem_commit_seq', 'ledger_heads']) {
    if (manifest.cut?.[key] === undefined) errors.push(`清单缺切点：${key}`)
  }
  if (manifest.credentials?.kek_included) errors.push('清单声称含 KEK：违反 §5.10')
  return { ok: errors.length === 0, errors, manifest, present }
}

/**
 * 恢复到一个新目录（不在原地覆盖）。
 * @returns {{ok:boolean, errors?:string[], restored?:string[], destDir?:string}}
 */
export function restoreBackup({ dir, destDir, nowMs } = {}) {
  const check = verifyBackup(String(dir ?? ''))
  if (!check.ok) return { ok: false, errors: check.errors, manifest: check.manifest }
  const dest = path.resolve(String(destDir ?? ''))
  if (!dest) return { ok: false, errors: ['缺目标目录'] }
  if (dest === path.resolve(String(dir))) return { ok: false, errors: ['目标不能是备份目录本身'] }
  ensureDir(dest)
  const restored = []
  for (const f of check.manifest.files ?? []) {
    const src = path.join(String(dir), f.path)
    const out = path.join(dest, f.path)
    ensureDir(path.dirname(out))
    fs.copyFileSync(src, out)
    restored.push(f.path)
  }
  const archiveRemoved = []
  const catFile = path.join(dest, 'archive', 'catalog.db')
  if (statSafe(catFile)) {
    try {
      const cat = new DatabaseSync(catFile, { readOnly: true })
      const tomb = cat.prepare("SELECT target FROM tombstones WHERE target LIKE 'shard:%'").all()
      cat.close()
      for (const r of tomb) {
        const period = String(r.target).slice(6)
        const f = path.join(dest, 'archive', period + '.db')
        if (statSafe(f)) { fs.unlinkSync(f); archiveRemoved.push(period + '.db') }
      }
    } catch { /* ignore */ }
  }
  writeJsonAtomic(path.join(dest, 'restore.json'), { at: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(), from: path.resolve(String(dir)), files: restored, archive_removed: archiveRemoved })
  return { ok: true, destDir: dest, restored }
}

/** 列出可用备份（按时间倒序） */
/**
 * 自动备份：同一父目录内，距最近一份超过 intervalMs 才再备份。
 * 默认只写 L0（没有外部锚点时不假装 L1；需要 L1 由调用方显式给 tier/anchorPath）。
 * @returns {{created:boolean, dir?:string, reason?:string}}
 */
export function ensureAutoBackup({ dataDir, destRoot, nowMs, intervalMs = 24 * 3600 * 1000, keep = 7, tier = 'L0', anchorPath = null } = {}) {
  const L = layout(path.resolve(dataDir))
  const root = path.resolve(destRoot ?? L.backups)
  const latest = listBackups(root)[0] ?? null
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  if (latest?.created) {
    const age = now - Date.parse(latest.created)
    if (Number.isFinite(age) && age < intervalMs) return { created: false, reason: 'fresh' }
  }
  const r = createBackup({ dataDir, destRoot: root, nowMs: now, freshnessTier: tier, anchorPath, historyKeep: keep })
  return r.ok ? { created: true, dir: r.dir } : { created: false, reason: r.error ?? 'backup_failed' }
}

/**
 * 重置：把数据目录整体移到旁边（可恢复），不静默删除。
 * 必须显式传 confirm === 数据目录绝对路径。
 */
export function resetDataDir({ dataDir, confirm, nowMs } = {}) {
  const src = path.resolve(String(dataDir ?? ''))
  if (!src || !statSafe(src)) return { ok: false, reason: 'data_dir_missing' }
  if (String(confirm) !== src) return { ok: false, reason: 'confirm_required' }
  const stamp = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')
  const dest = `${src}.reset-${stamp}`
  try {
    fs.renameSync(src, dest)
    return { ok: true, movedTo: dest }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function listBackups(destRoot) {
  try {
    return fs
      .readdirSync(destRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('mind-backup-'))
      .map((d) => {
        const dir = path.join(destRoot, d.name)
        const st = statSafe(path.join(dir, 'manifest.json'))
        let created = null
        try {
          created = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).created_at
        } catch {
          created = null
        }
        return { dir, name: d.name, created, bytes: dirUsage(dir).bytes }
      })
      .sort((a, b) => String(b.name).localeCompare(String(a.name)))
  } catch {
    return []
  }
}

export const __internals = { INCLUDE_FILES, EXCLUDE_PATTERNS, relFiles, snapshotDb }
