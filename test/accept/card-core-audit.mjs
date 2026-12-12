#!/usr/bin/env node
/** P0-3：卡更新返回核心层是否被改动。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createCardLibrary } from '../../lib/cards/library.js'
import { buildCardMarkdown } from '../../lib/cards/markdown.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-core-'))
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const lib = createCardLibrary({ root })
  const md = '# 小樱\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 小樱 |\n| 自称 | 我 |\n| 称呼 | 你 |\n| 底线 | 不骗人 |\n'
  const c = lib.create({ markdown: md, name: '小樱' })
  const same = lib.update(c.id, md.replace('| 底线 | 不骗人 |', '| 底线 | 不骗人 |\n\n## 3. 性格\n\n怕鬼'))
  assert(same.ok && same.coreChanged === false, JSON.stringify(same))
  const changed = lib.update(c.id, md.replace('| 自称 | 我 |', '| 自称 | 人家 |'))
  assert(changed.ok && changed.coreChanged === true, JSON.stringify(changed))
  pass += 1; console.log('- ✅ P0-3 卡核心层改动审计')
} catch (e) { fail += 1; console.log('- ❌ P0-3：' + e.message) } finally { fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
