#!/usr/bin/env node
/** 记忆过滤：关键词 / 按人 / 时间。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buildMemoryFilter } from '../../lib/sem/memory-filter.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-'))
const db = new DatabaseSync(path.join(root, 'db.sqlite'))
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  db.exec(`CREATE TABLE memories(id TEXT PRIMARY KEY, gist TEXT, title TEXT, quote TEXT, lifecycle TEXT, created_at TEXT);
    CREATE TABLE persons(id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE person_memories(person_id TEXT, memory_id TEXT);`)
  db.prepare("INSERT INTO memories VALUES(?,?,?,?,?,?)").run('m1', '一起吃饭', '', '', 'active', '2026-12-01T10:00:00.000Z')
  db.prepare("INSERT INTO memories VALUES(?,?,?,?,?,?)").run('m2', '一起散步', '', '', 'active', '2026-12-05T10:00:00.000Z')
  db.prepare("INSERT INTO persons VALUES(?,?)").run('p1', '小樱')
  db.prepare("INSERT INTO person_memories VALUES(?,?)").run('p1', 'm1')
  const byPerson = buildMemoryFilter({ person: '小樱' })
  const rows1 = db.prepare('SELECT id FROM memories WHERE ' + byPerson.where).all(...byPerson.args)
  assert(rows1.length === 1 && rows1[0].id === 'm1', JSON.stringify(rows1))
  const byDate = buildMemoryFilter({ from: '2026-12-03', to: '2026-12-06' })
  const rows2 = db.prepare('SELECT id FROM memories WHERE ' + byDate.where).all(...byDate.args)
  assert(rows2.length === 1 && rows2[0].id === 'm2', JSON.stringify(rows2))
  const byQ = buildMemoryFilter({ q: '吃饭' })
  assert(db.prepare('SELECT id FROM memories WHERE ' + byQ.where).all(...byQ.args).length === 1, 'q')
  pass += 1; console.log('- ✅ MEM-FILTER-1 关键词/按人/时间')
} catch (e) { fail += 1; console.log('- ❌ MEM-FILTER-1：' + e.message) } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
