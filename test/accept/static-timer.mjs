#!/usr/bin/env node
/** 静态检查：定时器必须存在、引用 cardLib、dispose 清理。 */
import fs from 'node:fs'

const src = fs.readFileSync('lib/index.js', 'utf8')
const rows = [
  ['TIMER-1', '存在 setInterval', /setInterval\(/.test(src)],
  ['TIMER-2', '回调引用 cardLib', /setInterval\(\(\) => \{ if \(cardLib\)/.test(src)],
  ['TIMER-3', 'dispose 清理 learnTimer', /clearInterval\(learnTimer\)/.test(src)],
  ['TIMER-4', '非卡模式实例', /!presetCardId && learnEveryMs/.test(src)],
  ['TDZ-1', 'local 在 recUsage 前声明', src.indexOf('const local = []') >= 0 && src.indexOf('const local = []') < src.indexOf('if (typeof recUsage')],
  ['TDZ-2', 'local 只声明一次', (src.match(/const local = \[\]/g) ?? []).length === 1],
]
let failed = 0
for (const [id, name, ok] of rows) {
  if (!ok) failed += 1
  console.log(`- ${ok ? '✅' : '❌'} ${id} ${name}`)
}
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed} / fail ${failed}`)
process.exit(failed ? 1 : 0)
