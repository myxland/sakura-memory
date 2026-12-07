/**
 * 卡级备份：每张卡的 mind.db + 卡 markdown + 关系/规则元数据。
 * 只读快照；不包含 KEK。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDir, statSafe, writeJsonAtomic, dirUsage } from '../util/atomic.js'
import { sha256Hex } from '../util/hash.js'

const FORMAT = 'dsh-mind-card-backup'

export function cardBackupRoot(baseDir) {
  return path.join(String(baseDir), 'card-backups')
}

/** @returns {{ok:boolean, dir?:string, manifest?:object, error?:string}} */
export function backupCard({ cardId, dataDir, cardMarkdown = '', destRoot, nowMs } = {}) {
  const id = String(cardId ?? '')
  if (!id) return { ok: false, error: 'missing_card' }
  const root = path.resolve(destRoot ?? cardBackupRoot(dataDir))
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-')
  const dir = path.join(root, `${id}-${stamp}-${String(now % 1000).padStart(3, '0')}`)
  ensureDir(dir)
  const files = []
  const dbFile = path.join(String(dataDir), 'mind.db')
  if (statSafe(dbFile)) {
    const dest = path.join(dir, 'mind.db')
    try {
      const db = new DatabaseSync(dbFile, { readOnly: true })
      db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`)
      db.close()
      files.push({ path: 'mind.db', bytes: statSafe(dest).size, sha256: sha256Hex(fs.readFileSync(dest)) })
    } catch (error) {
      return { ok: false, error: 'db_snapshot_failed: ' + error.message }
    }
  }
  if (cardMarkdown) {
    const dest = path.join(dir, 'card.md')
    fs.writeFileSync(dest, String(cardMarkdown))
    files.push({ path: 'card.md', bytes: Buffer.byteLength(cardMarkdown), sha256: sha256Hex(cardMarkdown) })
  }
  const manifest = { format: FORMAT, version: 1, cardId: id, created_at: new Date(now).toISOString(), files, usage: dirUsage(dir) }
  writeJsonAtomic(path.join(dir, 'manifest.json'), manifest)
  return { ok: true, dir, manifest }
}


/** 校验卡级备份；返回 ok/错误，不写任何数据。 */
export function verifyCardBackup(dir) {
  const d = path.resolve(String(dir ?? ''))
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8'))
    if (manifest?.format !== FORMAT) return { ok: false, error: 'bad_format' }
    const problems = []
    for (const f of manifest.files ?? []) {
      const p = path.join(d, f.path)
      if (!statSafe(p)) { problems.push('missing:' + f.path); continue }
      if (Number(f.bytes) !== statSafe(p).size) problems.push('size:' + f.path)
      else if (f.sha256 && sha256Hex(fs.readFileSync(p)) !== f.sha256) problems.push('sha:' + f.path)
    }
    return problems.length ? { ok: false, error: problems.join(','), manifest } : { ok: true, manifest }
  } catch (error) { return { ok: false, error: error.message } }
}


/** 从卡级备份恢复到一张新卡；不覆盖现有卡。 */
export function restoreCardBackupToNew({ dir, library } = {}) {
  const v = verifyCardBackup(dir)
  if (!v.ok) return { ok: false, error: v.error }
  const md = path.join(String(dir), 'card.md')
  if (!statSafe(md)) return { ok: false, error: 'missing_card_md' }
  const made = library.create({ markdown: fs.readFileSync(md, 'utf8') })
  if (!made?.id) return { ok: false, error: 'card_create_failed' }
  const srcDb = path.join(String(dir), 'mind.db')
  if (statSafe(srcDb)) {
    const destDir = library.dataDirOf(made.id)
    ensureDir(destDir)
    fs.copyFileSync(srcDb, path.join(destDir, 'mind.db'))
  }
  return { ok: true, id: made.id, name: made.name, source: path.resolve(String(dir)) }
}

export function listCardBackups(baseDir) {
  try {
    return fs.readdirSync(baseDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const dir = path.join(baseDir, d.name)
        let manifest = null
        try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) } catch { manifest = null }
        return { dir, name: d.name, cardId: manifest?.cardId ?? null, created: manifest?.created_at ?? null, bytes: dirUsage(dir).bytes }
      })
      .sort((a, b) => String(b.name).localeCompare(String(a.name)))
  } catch {
    return []
  }
}
