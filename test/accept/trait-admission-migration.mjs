#!/usr/bin/env node
/** A3：manifest → 已有卡准入元数据迁移。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { openAndMigrate } from '../../lib/db/db.js'
import { initTraits, getTraits, canInject } from '../../lib/persona/traits.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MIG-1 manifest 应用到卡库', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-'))
  const cardId = 'card_mig'
  const dataDir = path.join(root, cardId, 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  const db = openAndMigrate({ file: path.join(dataDir, 'mind.db'), dataDir })
  initTraits(db)
  db.close()
  const manifest = path.join(root, 'manifest.json')
  fs.writeFileSync(manifest, JSON.stringify({ cards: { [cardId]: {
    warmth: {
      injectionEnabled: true,
      behavior: '被夸时先推回去',
      observation: '每轮夸奖计一次',
      unit: '次/轮',
      humanBaseline: { value: 50, ci: [45, 55] },
      modelBaseline: { value: 52, ci: [48, 56] },
      mapping: 'z 分数线性映射',
      driftBudget: { single: 3, monthly: 10 },
      rules: [1, 2, 3].map((n) => ({ name: 'r' + n, when: 'x', input: 'x', logic: 'x', output: 'x', conflict: 'x', test: 'x' })),
    },
  } } }))
  execFileSync(process.execPath, ['scripts/apply-trait-admissions.mjs', manifest, '--cards-root', root], { encoding: 'utf8' })
  const db2 = openAndMigrate({ file: path.join(dataDir, 'mind.db'), dataDir })
  try {
    const t = getTraits(db2)
    assert(t.warmth?.admission?.rules?.length === 3, JSON.stringify(t.warmth))
    assert(t.warmth?.baselineHuman === 50 && t.warmth?.baselineModel === 52, 'baseline columns: ' + JSON.stringify(t.warmth))
    assert(canInject(t, 'warmth').ok, 'canInject: ' + JSON.stringify(canInject(t, 'warmth')))
  } finally { db2.close(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
