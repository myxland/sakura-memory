#!/usr/bin/env node
/** v64 自然聊天记忆：自然说法、非命令、不泄露密文。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { extractExplicitFacts, extractExplicitMemoryCommands } from '../../lib/self/auto-facts.js'
import { recallBrief } from '../../lib/self/memory-layers.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nat-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const cmd = extractExplicitMemoryCommands('你别忘了明天要考试。')[0]
  assert(cmd && cmd.importance === 0.9, '自然命令未识别：' + JSON.stringify(cmd))
  assert(extractExplicitMemoryCommands('这很重要。').length === 0, '“这很重要”不应被当成命令')
  assert(extractExplicitMemoryCommands('我记住了。').length === 0, '“我记住了”不应抽命令')
  assert(extractExplicitMemoryCommands('我记得你明天要考试。').length === 0, '“我记得”不是命令')
  assert(extractExplicitMemoryCommands('你记得昨天吗？').length === 0, '问句不是命令')
  const fact = extractExplicitFacts('我超喜欢草莓。')[0]
  assert(fact && fact.factKey === 'preference.like', '自然偏好未识别：' + JSON.stringify(fact))
  m.memory.remember({ text: '我喜欢草莓。', gist: '喜欢草莓', sensitivity: 'personal' })
  const brief = recallBrief(m.db, { limit: 3, kek: m.kek })
  assert(!brief.includes('enc:v1'), '最近想起泄露密文：' + brief)
  pass += 1; console.log('- ✅ NAT-1 自然说法/不泄露密文')
} catch (e) { fail += 1; console.log('- ❌ NAT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
