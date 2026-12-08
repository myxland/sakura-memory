#!/usr/bin/env node
/** v70 回归：情绪/风格入口必须用 card id 打开详情，不能传卡片对象。 */
import fs from 'node:fs'
import path from 'node:path'

const src = fs.readFileSync(path.resolve('client.js'), 'utf8')
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  assert(/function EmotionHubView[\s\S]{0,600}h\(AffectBodyPanel/.test(src), '情绪页没有直接渲染 AffectBodyPanel')
  assert(/function StyleHubView[\s\S]{0,600}h\(StyleProfilePanel/.test(src), '风格页没有直接渲染 StyleProfilePanel')
  assert(!/tab === 'emotion' \? h\(HubPicker/.test(src), '情绪页仍只是入口')
  pass += 1; console.log('- ✅ HUB-1 情绪/风格页直接展示面板')
} catch (e) { fail += 1; console.log('- ❌ HUB-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
