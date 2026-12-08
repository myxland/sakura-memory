#!/usr/bin/env node
/** v66 时间解析：事件时间与记录时间分离。 */
import { parseTemporal } from '../../lib/self/temporal.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const T = Date.parse('2026-12-08T10:00:00+08:00')
check('TM-1 今天/明天', () => {
  assert(parseTemporal('我今天很累', { nowMs: T }).scope === 'temporary', 'today')
  const tm = parseTemporal('我明天要考试', { nowMs: T })
  assert(tm.scope === 'scheduled' && tm.occurredAt, JSON.stringify(tm))
})
check('TM-2 下周/去年/每年', () => {
  assert(parseTemporal('我下周要搬家', { nowMs: T }).offsetDays === 7, 'next week')
  assert(parseTemporal('我去年去过京都', { nowMs: T }).offsetDays === -365, 'last year')
  assert(parseTemporal('我每年都过生日', { nowMs: T }).recurrence === 'yearly', 'yearly')
})
check('TM-3 具体日期', () => {
  const tm = parseTemporal('我 1 月 2 日要去考试', { nowMs: T })
  assert(tm.occurredAt && tm.occurredAt.startsWith('2027-01-02'), JSON.stringify(tm))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
