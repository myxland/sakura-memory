#!/usr/bin/env node
/**
 * DDL 盘点：列出运行时表/视图、列、外键、索引。
 * 不判断“是否符合设计”，只给后续逐表审计提供准确清单。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ddl-audit-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
try {
  const objects = mind.db.prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name").all()
  const shadow = objects.filter((x) => /^memory_fts_/.test(x.name)).map((x) => x.name)
  const real = objects.filter((x) => !/^memory_fts_/.test(x.name))
  const report = []
  for (const obj of real) {
    let columns = []
    let fks = []
    let indexes = []
    try { columns = mind.db.prepare(`PRAGMA table_info(${JSON.stringify(obj.name)})`).all().map((c) => c.name) } catch { /* ignore */ }
    try { fks = mind.db.prepare(`PRAGMA foreign_key_list(${JSON.stringify(obj.name)})`).all() } catch { /* ignore */ }
    try { indexes = mind.db.prepare(`PRAGMA index_list(${JSON.stringify(obj.name)})`).all().map((i) => i.name) } catch { /* ignore */ }
    report.push({ name: obj.name, type: obj.type, columns, foreignKeys: fks, indexes })
  }
  console.log(JSON.stringify({
    totalObjects: objects.length,
    ftsShadow: shadow.length,
    realObjects: real.length,
    tables: real.filter((x) => x.type === 'table').length,
    views: real.filter((x) => x.type === 'view').length,
    names: real.map((x) => x.name),
    report,
  }, null, 2))
} finally {
  mind.close?.()
  fs.rmSync(root, { recursive: true, force: true })
}
