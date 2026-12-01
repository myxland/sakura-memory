#!/usr/bin/env node
/** S12S 压力：1000 篇素材不写核心/记忆；候选可升级但学习层有上限。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { ensureLearnTables, ingestArticle, storeCandidates, promoteInterest, listLearned } from '../../lib/learn/autonomous.js'
import { sha256Hex } from '../../lib/util/hash.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const T0 = Date.parse('2026-11-20T10:00:00+08:00')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-stress-'))
const mind = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
const db = mind.db
ensureLearnTables(db)

function coreSnapshot() {
  const traits = db.prepare('SELECT dim, value, core, evolution_enabled FROM traits ORDER BY dim').all().map((x) => [x.dim, Number(x.value), Number(x.core), Number(x.evolution_enabled)])
  const memories = Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
  return { traits, memories, rules: 0, hash: sha256Hex(JSON.stringify({ traits, memories })) }
}

await check('SIM-12S', '1000 篇素材不写核心；候选有上限', async () => {
  const before = coreSnapshot()
  const sources = ['tieba', 'nga', 'web', 'zhihu', 'bilibili']
  for (let i = 0; i < 1000; i += 1) {
    const src = sources[i % sources.length]
    const r = ingestArticle(db, { source: src, url: `https://stress.example/${i}`, title: '压力 ' + i, text: `第 ${i} 篇压力测试素材，内容足够长，用来验证学习层不会写核心或记忆。`, nowMs: T0 + i * 1000 })
    assert(r.ok, '入库 ' + i + '：' + JSON.stringify(r))
    storeCandidates(db, { articleId: r.id, interests: [{ kind: 'interest', topic: '压力兴趣', example: 'x', confidence: 0.8 }], styles: [], nowMs: T0 + i * 1000 })
  }
  const after = coreSnapshot()
  eq(JSON.stringify(after), JSON.stringify(before), '核心/记忆被写')
  const p = promoteInterest(db, { topic: '压力兴趣', nowMs: T0 + 2000000 })
  assert(p.ok && p.sources >= 3, '升级：' + JSON.stringify(p))
  assert(listLearned(db).interests.length <= 20, '兴趣上限')
  return '1000 篇'
})

try { mind.close?.() } catch { /* ignore */ }
fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 自主学习压力（S12S）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
