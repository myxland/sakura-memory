#!/usr/bin/env node
/** 窄屏导航：父 tabs 必须允许换行，分组必须整行。 */
import fs from 'node:fs'

const src = fs.readFileSync('client.js', 'utf8')
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
try {
  assert(/\.dsh-mind-tabs\s*\{[^}]*flex-wrap:\s*wrap\s*!important/.test(src), '窄屏 tabs 没有 flex-wrap: wrap')
  assert(/\.dsh-mind-nav-group\s*\{[^}]*width:\s*100%\s*!important/.test(src), '分组没有整行宽度')
  assert(/\.dsh-mind-nav-label\s*\{[^}]*display:\s*block\s*!important/.test(src), '组名没有独占一行')
  pass += 1; console.log('- ✅ NAV-NARROW-1 窄屏导航规则')
} catch (e) { fail += 1; console.log('- ❌ NAV-NARROW-1：' + e.message) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
