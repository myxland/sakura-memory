#!/usr/bin/env node
/** P2-04：A/B 评测骨架；无 provider 明确 blocked。 */
import { runEmbeddingAB } from '../../lib/eval/embedding-ab.js'

let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  const none = runEmbeddingAB({ cases: [] })
  assert(!none.ok && none.blocked === 'no-model', JSON.stringify(none))
  const cases = [{ query: 'x', expected: ['m1'] }, { query: 'y', expected: ['m2'] }]
  const r = runEmbeddingAB({
    a: { label: 'A', run: (c) => c.expected },
    b: { label: 'B', run: () => ['other'] },
    cases,
  })
  assert(r.ok && r.a.recallAtK === 1 && r.b.recallAtK === 0, JSON.stringify(r))
  assert(r.delta.recallAtK === -1, JSON.stringify(r.delta))
  pass += 1; console.log('- ✅ EMB-AB-1 A/B 骨架/无模型阻断')
} catch (e) { fail += 1; console.log('- ❌ EMB-AB-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
