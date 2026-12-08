#!/usr/bin/env node
/** v70 关系轴：亲密度 + 信任六档，从关系/情绪投影。 */
import { deriveTrust, trustTier, closenessBand, trustBrief } from '../../lib/self/trust.js'
import { emptyState, applyEvent } from '../../lib/persona/state.js'

let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  const now = Date.now()
  const strong = deriveTrust({ relations: [{ strength: 0.9 }, { strength: 0.8 }], emotion: applyEvent(emptyState(now), { deltas: { connection: 30 }, nowMs: now + 1 }).state })
  assert(strong.band.id === 'bonded', '强关系应到交心：' + JSON.stringify(strong))
  assert(strong.closenessBand.id === 'clingy', '强关系应黏人：' + strong.closenessBand.id)
  const weak = deriveTrust({ relations: [{ strength: 0.1 }], emotion: emptyState(now) })
  assert(['guarded', 'doubt', 'distrust'].includes(weak.band.id), '弱关系应偏低：' + JSON.stringify(weak))
  assert(trustTier(85).id === 'bonded' && trustTier(0).id === 'distrust', '档位门槛')
  assert(closenessBand(10).zh === '冷淡' && closenessBand(80).zh === '黏人', '亲密度档')
  assert(trustBrief(strong).includes('【关系】'), 'brief')
  pass += 1; console.log('- ✅ TRUST-1 亲密度/信任六档')
} catch (e) { fail += 1; console.log('- ❌ TRUST-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
