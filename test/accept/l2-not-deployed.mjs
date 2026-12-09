#!/usr/bin/env node
/** §16.5-12–16：当前未部署 L2；只证明 stub 不可用，不能标 pass。 */
import { l2Stub } from '../../lib/freshness/sources.js'

let pass = 0; let fail = 0
try {
  const s = await l2Stub({}).status()
  if (s.usable !== false || s.reason !== 'l2_not_implemented') throw new Error(JSON.stringify(s))
  pass += 1; console.log('- ✅ L2-NA-1 L2 未部署（not_applicable 证据）')
} catch (e) { fail += 1; console.log('- ❌ L2-NA-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
