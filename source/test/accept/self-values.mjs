#!/usr/bin/env node
/** P2-14 自我价值观：权重/证据/排序。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { addValue, listValues, valueBrief } from '../../lib/self/values.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('VALUE-1 写入/排序/注入摘要', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'value-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    assert(addValue(m.db, { value: '诚实', weight: 0.9 }).ok, '诚实')
    assert(addValue(m.db, { value: '自由', weight: 0.7 }).ok, '自由')
    const list = listValues(m.db)
    assert(list.length === 2 && list[0].value === '诚实', JSON.stringify(list))
    assert(valueBrief(m.db).includes('诚实'), valueBrief(m.db))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
