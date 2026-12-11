#!/usr/bin/env node
/** MS-02：心智状态投影表可建、可迁移、可从零重建。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createMind } from '../../lib/api.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-schema-'))
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const dataDir = path.join(root, 'd')
  const m = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const cols = m.db.prepare('PRAGMA table_info(mental_state_slots)').all().map((c) => c.name)
  for (const c of ['id', 'slot_key', 'subject_kind', 'subject_id', 'value_json', 'summary', 'confidence', 'epistemic', 'visibility', 'valid_from', 'valid_to', 'status', 'source_refs_json', 'version', 'created_at', 'updated_at']) assert(cols.includes(c), '缺列 ' + c)
  const indexes = m.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='mental_state_slots'").all().map((x) => x.name)
  assert(indexes.some((x) => x.includes('mental_state_slot')), JSON.stringify(indexes))
  m.close?.()

  // 模拟旧库：删表、回退 user_version，再打开应迁移到 21
  const raw = new DatabaseSync(path.join(dataDir, 'mind.db'))
  raw.exec('DROP TABLE mental_state_slots')
  raw.exec('PRAGMA user_version = 20')
  raw.close()
  const m2 = createMind({ dataDir, keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  const has = m2.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mental_state_slots'").get()
  assert(has?.name === 'mental_state_slots', '迁移后缺表')
  assert(Number(m2.db.prepare('PRAGMA user_version').get().user_version) === 22, '版本未到 22')
  m2.close?.()
  pass += 1; console.log('- ✅ MS-02 状态表/迁移/重建')
} catch (e) { fail += 1; console.log('- ❌ MS-02：' + e.message) } finally { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows 文件句柄可能延迟释放 */ } }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
