#!/usr/bin/env node
/** v66 事实精确查询。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { lookupFact } from '../../lib/self/fact-lookup.js'
import { toolSpecs } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
try {
  m.memory.remember({ text: '我喜欢草莓。', gist: '喜欢草莓', factKey: 'preference.like', value: '草莓', importance: 0.8 })
  const r = lookupFact(m, { factKey: 'preference.like', value: '草莓' })
  if (!r.ok || r.items.length !== 1 || r.items[0].value !== '草莓') throw new Error(JSON.stringify(r))
  const no = lookupFact(m, { factKey: 'preference.like', value: '苹果' })
  if (!no.ok || no.items.length !== 0) throw new Error('false hit')
  const spec = toolSpecs({ mind: m }).find((x) => x.name === 'mind_fact')
  if (!spec?.parameters?.fact_key) throw new Error('missing tool')
  pass += 1; console.log('- ✅ FL-1 精确事实查询')
} catch (e) { fail += 1; console.log('- ❌ FL-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
