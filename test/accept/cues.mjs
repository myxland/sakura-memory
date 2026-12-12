#!/usr/bin/env node
/** P1：线索召回进入生产；只作未核实提示，不冒充事实。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { cueRecall, cueBrief } from '../../lib/sem/cues.js'
import { buildInjection } from '../../lib/index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cues-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  m.memory.remember({ text: '那天在公园里看雨', gist: '公园看雨', type: 'episodic', nowMs: Date.now() })
  const hits = cueRecall(m.db, { query: '公园', kek: m.kek })
  assert(hits.length >= 1 && hits[0].why.includes('相关'), JSON.stringify(hits))
  const brief = cueBrief(m.db, { query: '公园', kek: m.kek })
  assert(brief.includes('未核实') && brief.includes('公园'), brief)
  assert(cueRecall(m.db, { query: '完全无关的量子力学', kek: m.kek }).length === 0, '不硬塞')
  const inj = buildInjection(m, { identity: { name: '小樱' }, query: '公园' })
  assert(String(inj.tail).includes('【线索·未核实】'), String(inj.tail).slice(0, 500))
  pass += 1; console.log('- ✅ P1 线索召回/未核实标记')
} catch (e) { fail += 1; console.log('- ❌ P1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
