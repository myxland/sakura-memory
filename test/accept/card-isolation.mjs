#!/usr/bin/env node
/** P2-07：两张人物卡的数据目录/归档/记忆互不串。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { appendArchive, readArchiveDay } from '../../lib/archive/compat.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'isolation-'))
let a = null; let b = null
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  a = createMind({ dataDir: path.join(root, 'cards', 'a', 'data'), keystore: path.join(root, 'ka'), tz: 'Asia/Hong_Kong' })
  b = createMind({ dataDir: path.join(root, 'cards', 'b', 'data'), keystore: path.join(root, 'kb'), tz: 'Asia/Hong_Kong' })
  assert(a.dataDir !== b.dataDir && fs.existsSync(a.dataDir) && fs.existsSync(b.dataDir), 'dataDir isolation')
  const ra = a.memory.remember({ text: '只属于 A 的记忆', gist: 'A', sensitivity: 'normal' })
  const rb = b.memory.remember({ text: '只属于 B 的记忆', gist: 'B', sensitivity: 'normal' })
  assert(ra.ok && rb.ok, JSON.stringify({ ra, rb }))
  assert(a.memory.recall({ query: '只属于 A 的记忆' }).data?.hits?.length === 1, 'A 应召回 A')
  assert(!a.memory.recall({ query: '只属于 B 的记忆' }).data?.hits?.some((x) => String(x.gist).includes('B')), 'A 不应召回 B')
  appendArchive(a, { role: 'user', text: 'A 的原话', nowMs: Date.now() })
  appendArchive(b, { role: 'user', text: 'B 的原话', nowMs: Date.now() })
  const ar = readArchiveDay(a); const br = readArchiveDay(b)
  assert(ar.some((x) => x.text === 'A 的原话') && !ar.some((x) => x.text === 'B 的原话'), 'archive A isolation')
  assert(br.some((x) => x.text === 'B 的原话') && !br.some((x) => x.text === 'A 的原话'), 'archive B isolation')
  pass += 1; console.log('- ✅ ISO-1 双卡 dataDir/记忆/归档隔离')
} catch (e) { fail += 1; console.log('- ❌ ISO-1：' + e.message) } finally { try { a?.close?.() } catch { /* ignore */ }; try { b?.close?.() } catch { /* ignore */ }; fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
