#!/usr/bin/env node
/**
 * P0-2 约束盘点：主键/外键/索引/状态列。
 * 只列事实，不替设计下结论。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ddl-cons-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
try {
  const objects = mind.db.prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
  const tables = objects.filter((x) => x.type === 'table' && !/^memory_fts_/.test(x.name))
  const noPk = []
  const fkTables = []
  const statusCols = []
  let fkCount = 0
  let indexCount = 0
  for (const t of tables) {
    const info = mind.db.prepare(`PRAGMA table_info(${JSON.stringify(t.name)})`).all()
    if (!info.some((c) => Number(c.pk) > 0)) noPk.push(t.name)
    const fks = mind.db.prepare(`PRAGMA foreign_key_list(${JSON.stringify(t.name)})`).all()
    if (fks.length) { fkTables.push({ table: t.name, count: fks.length }); fkCount += fks.length }
    const idx = mind.db.prepare(`PRAGMA index_list(${JSON.stringify(t.name)})`).all()
    indexCount += idx.length
    for (const c of info) {
      if (/^(state|status|lifecycle|review|epistemic_status|kind|stage|role)$/.test(String(c.name))) statusCols.push({ table: t.name, column: c.name, type: c.type, notnull: Number(c.notnull), dflt: c.dflt_value })
    }
  }
  console.log(JSON.stringify({
    tables: tables.length,
    noPkCount: noPk.length,
    noPk,
    fkCount,
    fkTables,
    indexCount,
    statusColumnCount: statusCols.length,
    statusColumns: statusCols,
    statusNotNullNoDefault: statusCols.filter((c) => c.notnull === 1 && c.dflt === null),
    statusNullable: statusCols.filter((c) => c.notnull === 0),
  }, null, 2))
} finally {
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
}
