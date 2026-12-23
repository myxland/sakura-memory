#!/usr/bin/env node
/**
 * L2 主链路接线验收（LW 系列）：插件内嵌 L2 服务 → 备份推链头 → 恢复走 L2 编排 → 撤回进入 pending_sync。
 *
 * 用法：node test/accept/l2-wiring.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../../lib/index.js'
import { verifyBackup } from '../../lib/port/backup.js'
import { layout } from '../../lib/sys/paths.js'
import { makeSeedCards } from './fixtures/seed-cards.mjs'

const SEED_DIR = makeSeedCards(fs.mkdtempSync(path.join(os.tmpdir(), 'lw-seed-')))
const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`) }

function makeCtx() {
  const services = {}
  const routes = new Map()
  const handlers = new Map()
  services.connection = { fetch: { register: (def) => { routes.set(def.path, def); return () => {} } } }
  return {
    services,
    routes,
    handlers,
    ctx: { get: (name) => services[name], on: (ev, fn) => { handlers.set(ev, fn); return () => handlers.delete(ev) }, effect: () => () => {}, set: () => {} },
  }
}

async function postRoute(fake, route, body) {
  const r = fake.routes.get(route)
  assert(r, `路由未注册：${route}`)
  const res = await r.fetch({ json: async () => body })
  return res.json()
}

async function fresh(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `lw-${label}-`))
  const fake = makeCtx()
  const config = {
    dataDir: path.join(root, 'data'),
    keystore: path.join(root, 'keys'),
    tz: 'Asia/Hong_Kong',
    identity: { name: '小樱' },
    cards: { profilePatch: path.join(root, 'patch.yml'), seedDir: SEED_DIR },
    l2: { enabled: true, port: 0 },
  }
  const out = await apply(fake.ctx, config)
  return {
    root,
    fake,
    out,
    mind: out.mind,
    cleanup() {
      try { out() } catch { /* ignore */ }
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ }
    },
  }
}

await check('LW-1', 'config.l2.enabled → 进程内 L2 服务启动并挂到 mind，健康检查可达', async () => {
  const e = await fresh('1')
  try {
    assert(e.out.mounted.l2 && !e.out.mounted.l2.error, `mounted.l2 应成功：${JSON.stringify(e.out.mounted.l2)}`)
    assert(e.mind.l2Client, '应挂 l2Client')
    eq(e.mind.l2.bindings.core, 'core_local', 'bindings.core')
    const health = await (await fetch(e.out.mounted.l2.url + '/l2/health')).json()
    assert(health.ok === true, `L2 健康检查应 ok：${JSON.stringify(health)}`)
    return `L2 url=${e.out.mounted.l2.url} keyId=${e.out.mounted.l2.keyId}`
  } finally { e.cleanup() }
})

await check('LW-2', '诊断备份默认走 L2 档，清单可校验并同步链头', async () => {
  const e = await fresh('2')
  try {
    e.mind.memory.remember({ text: '记住这句话', gist: '记住这句话', salience: 0.8, sensitivity: 'normal' })
    const b = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'backup' })
    assert(b.ok, `备份失败：${JSON.stringify(b)}`)
    eq(b.tier, 'L2', '默认档位')
    const v = verifyBackup(b.dir)
    assert(v.ok, `备份校验失败：${v.errors}`)
    eq(v.manifest.freshness.tier, 'L2', '清单 tier')
    return `tier=${b.tier}，文件 ${v.manifest.files.length} 个`
  } finally { e.cleanup() }
})

await check('LW-3', '诊断 restoreFull 走 L2 编排：屏障/凭证/恢复/结算', async () => {
  const e = await fresh('3')
  try {
    e.mind.memory.remember({ text: '恢复也要在', gist: '恢复也要在', salience: 0.8, sensitivity: 'normal' })
    const b = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'backup' })
    assert(b.ok, `备份失败：${JSON.stringify(b)}`)
    const dest = path.join(e.mind.dataDir, 'restored-out')
    const r = await postRoute(e.fake, '/api/dsh-mind/diagnostics', { op: 'restoreFull', dir: b.dir, dest, confirm: true, tier: 'L2' })
    assert(r.ok, `L2 恢复应成功：${JSON.stringify(r).slice(0, 400)}`)
    assert(r.l2 && Array.isArray(r.l2.events), '应返回 l2 编排事件')
    assert(r.l2.events.some((x) => x.step === 'attest'), '应包含 attest')
    assert(r.l2.events.some((x) => x.step === 'settle'), '应包含 settle')
    eq(r.l2.settled, true, '应完成结算')
    assert(fs.existsSync(layout(dest).db), '恢复目录应有数据库')
    assert(fs.existsSync(layout(dest).ledger), '恢复目录应有账本')
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(layout(dest).db, { readOnly: true })
    const row = db.prepare("SELECT gist FROM memories WHERE gist = '恢复也要在'").get()
    db.close()
    assert(row, '恢复后的库里应有原记忆')
    return `steps=${r.l2.events.map((x) => x.step).join(' → ')}`
  } finally { e.cleanup() }
})

await check('LW-4', '已挂 L2 时撤回进入 pending_sync，drain 后清空', async () => {
  const e = await fresh('4')
  try {
    const m = e.mind.memory.remember({ text: '以后再提', gist: '以后再提', salience: 0.9, sensitivity: 'normal' })
    const w = e.mind.memory.withdraw({ id: m.data.id, reason: '暂时别提' })
    assert(w.ok && w.data.outcome === 'withdrawn', `撤回应成功：${JSON.stringify(w)}`)
    eq(w.data.sync, 'pending_sync', '应进 pending_sync')
    const p1 = e.mind.sync.pending().data
    assert(p1.items.length >= 1, `pending_sync 应有记录：${JSON.stringify(p1)}`)
    const dr = await e.mind.sync.drain()
    assert(dr.ok, `drain 失败：${JSON.stringify(dr)}`)
    assert((dr.data.settled ?? []).length >= 1, '应结算至少一条')
    const p2 = e.mind.sync.pending().data
    eq(p2.items.length, 0, 'drain 后队列应清空')
    return `withdraw → pending_sync(${p1.items.length}) → drain settled=${(dr.data.settled ?? []).length}`
  } finally { e.cleanup() }
})

const failed = rows.filter((r) => r.status === 'fail')
console.log('# L2 主链路接线验收（LW 系列）')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 150)} |`)
console.log('')
console.log(`合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length > 0 ? 1 : 0)
