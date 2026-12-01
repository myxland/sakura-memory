import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { VERSIONS } from '../constants.js'

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

export function buildDiagnosticsPack({ dataDir, cards = [], nowMs } = {}) {
  const root = path.resolve(String(dataDir ?? '.'))
  const failures = readJson(path.join(root, 'failures.json'), { items: [] })
  const items = Array.isArray(failures.items) ? failures.items.slice(0, 20) : []
  return {
    ok: true,
    at: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(),
    app: { ...VERSIONS },
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    schema: { expected: VERSIONS.DB_SCHEMA_VERSION, actual: null },
    cards: (cards ?? []).map((c) => ({ id: c.id, name: c.name, hasSession: Boolean(c.sessionId) })),
    failures: items.map((x) => ({ at: x.at, where: x.where, code: x.code, message: String(x.message ?? '').slice(0, 200) })),
    counts: { cards: (cards ?? []).length, failures: items.length },
    note: '不含记忆正文、原话、Cookie 或 KEK；只用于排查。',
  }
}

export function dataCheck({ dataDir, cards = [], expectedVersion } = {}) {
  const issues = []
  const root = path.resolve(String(dataDir ?? '.'))
  let actual = null
  const dbFile = path.join(root, 'mind.db')
  if (!fs.existsSync(dbFile)) {
    issues.push({ level: 'error', code: 'host_db_missing', message: '宿主 mind.db 不存在' })
  } else {
    try {
      const db = new DatabaseSync(dbFile, { readOnly: true })
      actual = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0) || null
      db.close()
    } catch (error) {
      issues.push({ level: 'warn', code: 'schema_unreadable', message: String(error.message ?? error) })
    }
  }
  if (actual && expectedVersion && actual < expectedVersion) {
    issues.push({ level: 'error', code: 'schema_behind', message: '库版本 ' + actual + ' < 期望 ' + expectedVersion })
  }
  for (const c of cards ?? []) {
    const cardDb = path.join(String(c.dataDir ?? ''), 'mind.db')
    if (c.dataDir && !fs.existsSync(cardDb)) {
      issues.push({ level: 'warn', code: 'card_db_missing', cardId: c.id, message: '这张卡还没有数据目录（未聊过）' })
    }
  }
  return { ok: issues.every((x) => x.level !== 'error'), actual, expected: expectedVersion ?? null, issues }
}
