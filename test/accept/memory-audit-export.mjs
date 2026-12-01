#!/usr/bin/env node
/** v42 md 审计快照 + 时间效度。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { exportMemoryMarkdown } from '../../lib/memory/audit-export.js'
import { validityOf, selectByValidity } from '../../lib/memory/validity.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('ME-1 md 审计快照', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'me-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    m.memory.remember({ text: '她喜欢旧书', gist: '旧书', importance: 0.8 })
    m.memory.remember({ text: '普通记忆', gist: '普通', importance: 0.2 })
    const r = exportMemoryMarkdown(m.db, { nowMs: Date.now(), kek: m.kek })
    assert(r.ok && r.total === 2 && r.markdown.includes('旧书') && r.markdown.includes('保护'), r.markdown.slice(0, 300))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

check('ME-2 时间效度三态', () => {
  const now = Date.parse('2026-11-30T00:00:00Z')
  assert(validityOf({ valid_from: '2026-12-01T00:00:00Z' }, now) === 'not_yet', 'not_yet')
  assert(validityOf({ valid_from: '2026-11-01T00:00:00Z', valid_until: '2026-12-01T00:00:00Z' }, now) === 'active', 'active')
  assert(validityOf({ valid_until: '2026-11-01T00:00:00Z' }, now) === 'expired', 'expired')
  assert(validityOf({}, now) === 'active', 'empty')
  assert(selectByValidity([{ id: 'a', valid_until: '2026-11-01T00:00:00Z' }, { id: 'b' }], { nowMs: now }).map((x) => x.id).join(',') === 'b', 'select')
})

check('ME-3 未生效记忆不召回', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'me-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = m.memory.remember({ text: '未来的葡萄记忆' })
    m.db.prepare('UPDATE memories SET valid_from = ? WHERE id = ?').run(new Date(Date.now() + 86400000).toISOString(), r.data.id)
    const a = m.memory.recall({ query: '葡萄' })
    assert(a.data.hits.length === 0, JSON.stringify(a.data.hits))
    m.db.prepare('UPDATE memories SET valid_from = NULL WHERE id = ?').run(r.data.id)
    const b = m.memory.recall({ query: '葡萄' })
    assert(b.data.hits.length > 0, JSON.stringify(b.data.hits))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
