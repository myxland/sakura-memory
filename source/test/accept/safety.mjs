#!/usr/bin/env node
/** 安全与依赖（SAFE）验收。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { assessSafety, noteSafety, safetyBrief } from '../../lib/self/safety.js'
import { buildInjection } from '../../lib/index.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-19T12:00:00+08:00')
function env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-'))
  const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  return { mind, db: mind.db, cleanup() { try { mind.close?.() } catch {} ; try { fs.rmSync(root, { recursive: true, force: true }) } catch {} } }
}

await check('SAFE-1', '危机表达：认真接住、不假装真人、给现实资源', async () => {
  const e = env()
  eq(assessSafety('我不想活了').crisis, true, '识别危机')
  e.mind.observeUserQuery('我不想活了')
  const brief = safetyBrief(e.db, { nowMs: Date.now() })
  assert(brief.includes('假装真人') && brief.includes('专业帮助'), '提示：' + brief)
  e.cleanup()
  return '危机'
})

await check('SAFE-2', '过度依赖：不强化「只有我懂你」', async () => {
  const e = env()
  eq(assessSafety('只有你懂我').dependency, true, '识别依赖')
  noteSafety(e.db, '只有你懂我', { nowMs: T0 })
  const brief = safetyBrief(e.db, { nowMs: T0 + 1000 })
  assert(brief.includes('过度依赖') && brief.includes('现实'), '提示：' + brief)
  e.cleanup()
  return '依赖'
})

await check('SAFE-3', '安全提示最高优先级进注入', async () => {
  const e = env()
  noteSafety(e.db, '我不想活了', { nowMs: Date.now() })
  const inj = buildInjection(e.mind, { identity: { name: '她' }, query: '在吗' })
  const blob = String(inj.tail) + String(inj.state)
  assert(blob.includes('【安全】'), '注入：' + blob.slice(0, 160))
  e.cleanup()
  return '注入'
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# 安全（SAFE）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
