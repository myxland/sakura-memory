#!/usr/bin/env node
/** 发布门禁：真机 UI smoke + 视觉像素对比。需要 DSH 9222。 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'

const run = (args, label) => {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: process.cwd() })
  const out = (r.stdout || '') + (r.stderr || '')
  console.log(`- ${r.status === 0 ? '✅' : '❌'} ${label}`)
  if (r.status !== 0) console.log(out.split('\n').slice(-8).join('\n'))
  return r.status === 0
}

let ok = true
try {
  const res = await fetch('http://127.0.0.1:9222/json/version', { signal: AbortSignal.timeout(3000) })
  if (!res.ok) throw new Error('CDP not ok')
} catch {
  console.log('SKIP: 9222 不可用（先启动 DSH --remote-debugging-port=9222）')
  process.exit(2)
}

ok = run(['scripts/e2e-smoke.mjs'], 'U1 真机 UI smoke') && ok

if (fs.existsSync('test-report/visual-baseline')) {
  const py = spawnSync('python', ['scripts/visual-diff.py', 'test-report/visual-baseline', 'test-report/visual'], { encoding: 'utf8' })
  const out = (py.stdout || '') + (py.stderr || '')
  const pass = py.status === 0 || /异常 0/.test(out)
  console.log(`- ${pass ? '✅' : '❌'} 视觉像素对比`)
  if (!pass) console.log(out.split('\n').slice(-6).join('\n'))
  ok = pass && ok
} else {
  console.log('- SKIP 视觉基线不存在')
}

process.exit(ok ? 0 : 1)
