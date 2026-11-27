#!/usr/bin/env node
/** 心情值：固定 11 项、0–10、只读视图。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MOODS, parseMoodText, readMood, writeMood } from '../../lib/persona/mood.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

check('MOOD-1 固定 11 项', () => assert(MOODS.length === 11, String(MOODS.length)))
check('MOOD-2 解析心情与小字', () => {
  const r = parseMoodText('开心 6\n烦 0\n旁边：雨停了\n未知 9')
  assert(r.values.find((x) => x.name === '开心').value === 6, '开心')
  assert(r.values.find((x) => x.name === '烦').value === 0, '烦')
  assert(r.trivia.includes('旁边：雨停了'), '小字')
})
check('MOOD-3 写入/读回', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mood-'))
  assert(writeMood(dir, { values: { 开心: 7, 想念: 3 }, trivia: ['雨停了'] }).ok, 'write')
  const r = readMood(dir)
  assert(r.ok && r.values.find((x) => x.name === '开心').value === 7, JSON.stringify(r))
  assert(r.values.find((x) => x.name === '想念').value === 3, '想念')
  fs.rmSync(dir, { recursive: true, force: true })
})
check('MOOD-4 越界不写', () => {
  const r = parseMoodText('开心 99\n生气 -1')
  assert(r.values.find((x) => x.name === '开心').value === 0, '99')
  assert(r.values.find((x) => x.name === '生气').value === 0, '-1')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
