#!/usr/bin/env node
/** v64 重要性判断：显式命令、类型权重、pin。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { extractExplicitFacts, extractExplicitMemoryCommands } from '../../lib/self/auto-facts.js'
import { toolSpecs } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  const fact = extractExplicitFacts('我喜欢草莓。')[0]
  if (!fact || fact.importance !== 0.6) throw new Error('preference importance=' + JSON.stringify(fact))
  const cmd = extractExplicitMemoryCommands('记住：明天要考试。')[0]
  if (!cmd || cmd.importance !== 0.9) throw new Error('command importance=' + JSON.stringify(cmd))
  const r = m.memory.remember({ text: '记住：重要的事是照顾好自己。', importance: 0.9, gist: '重要的事' })
  if (!r.ok) throw new Error('remember failed')
  const row = m.db.prepare('SELECT importance, pinned, protected FROM memories WHERE id = ?').get(r.data.id)
  if (Number(row.importance) < 0.7 || Number(row.pinned) !== 1) throw new Error('not pinned: ' + JSON.stringify(row))
  const spec = toolSpecs({ mind: m }).find((x) => x.name === 'mind_remember')
  if (!spec?.parameters?.importance) throw new Error('mind_remember missing importance')
  pass += 1; console.log('- ✅ IM-1 显式/偏好/pin/工具参数')
} catch (e) { fail += 1; console.log('- ❌ IM-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
