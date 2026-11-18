/**
 * 中断与回执类用例：4（跨域中断）、5（回执一致性）、6（恢复失败回滚）、9a（入队前崩溃）、9b（送达不确定）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { makeEnv, assert, assertEqual, assertIncludes } from '../harness.js'
import { layout } from '../../../lib/sys/paths.js'
import { createMind } from '../../../lib/api.js'
import { scanOrphans, repairOrphans } from '../../../lib/self/recovery.js'
import { readEvents } from '../../../lib/self/eventlog.js'
import { verifyProjection, catchUp } from '../../../lib/self/projection.js'
import { restore } from '../../../lib/port/restore.js'
import { readPayload } from '../../../lib/crypto/payload.js'
import { getKek, getDigestKey } from '../../../lib/crypto/keys.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const CRASHER = path.join(here, '..', 'fixtures', 'crasher.mjs')

function runCrasher(mode, env, text) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CRASHER, mode, env.dataDir, env.keystore, text], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => {
      out += d.toString()
    })
    child.stderr.on('data', (d) => {
      err += d.toString()
    })
    child.on('exit', (code, signal) => resolve({ code, signal, out: out.trim(), err: err.trim() }))
    child.on('error', reject)
    setTimeout(() => child.kill('SIGKILL'), 20000)
  })
}

/** 4：四个边界注入崩溃 → 只能 orphan，不得 dangling；可修；同 op_id 不重复 */
export async function case4() {
  const results = []

  // 边界 A：载荷已写、台账未落盘（对应 9a）
  {
    const env = makeEnv({ tier: 'L0', label: '4a' })
    const r = await runCrasher('after-payload-before-op', env)
    assertIncludes(r.out, 'PAYLOAD', '载荷应已写入')
    const mind = env.open()
    const scan = scanOrphans(mind.db, env.dataDir)
    assertEqual(scan.orphans.length, 0, '台账未落盘时不应有 orphan 记录')
    assertEqual(scan.dangling.length, 0, '不得出现 dangling')
    assertEqual(readEvents(layout(env.dataDir).events).events.length, 0, '不得有事件')
    mind.close()
    results.push(`A(载荷已写/台账未落)=无记录无 dangling`)
    env.cleanup()
  }

  // 边界 B：L-Sem 已提交（pending 台账 + 载荷），事件缺失 → orphan + orphan_pending
  {
    const env = makeEnv({ tier: 'L0', label: '4b' })
    const r = await runCrasher('after-op-before-event', env)
    assertIncludes(r.out, 'OP', 'pending 台账应已落盘')
    const mind = env.open()
    const scan = scanOrphans(mind.db, env.dataDir)
    assertEqual(scan.orphans.length, 1, '必须识别出一个 orphan')
    assertEqual(scan.orphans[0].receipt, 'orphan_pending', '回执态必须是 orphan_pending')
    assertEqual(scan.dangling.length, 0, '不得出现 dangling')

    const rep = repairOrphans(mind.db, env.dataDir)
    assertEqual(rep.repaired.length, 1, 'orphan 应可修复')
    const after = scanOrphans(mind.db, env.dataDir)
    assertEqual(after.orphans.length, 0, '修复后不应再有 orphan')
    assertEqual(after.dangling.length, 0, '修复后不得出现 dangling')

    // 同 op_id 重试不重复
    const rep2 = repairOrphans(mind.db, env.dataDir)
    assertEqual(rep2.repaired.length, 0, '重复修复不得重复追加事件')
    const evs = readEvents(layout(env.dataDir).events).events
    const sameId = evs.filter((e) => e.event_id === rep.repaired[0]).length
    assertEqual(sameId, 1, '同一 op_id 只能有一条事件')
    mind.close()
    results.push(`B(L-Sem 已提交/事件缺失)=orphan 1 + orphan_pending，修复后 0，重复修复 0`)
    env.cleanup()
  }

  // 边界 C：事件已追加、投影未提交 → 投影落后可补齐，无 dangling
  {
    const env = makeEnv({ tier: 'L0', label: '4c' })
    const r = await runCrasher('after-event-before-projection', env)
    assertIncludes(r.out, 'EVENT', '事件应已追加')
    const mind = env.open()
    const scan = scanOrphans(mind.db, env.dataDir)
    assertEqual(scan.dangling.length, 0, '不得出现 dangling')
    const before = verifyProjection(mind.db, layout(env.dataDir).events)
    assert(before.lag >= 1, '投影应落后于真源')
    catchUp(mind.db, layout(env.dataDir).events)
    const after = verifyProjection(mind.db, layout(env.dataDir).events)
    assert(after.ok, '补齐后投影应一致')
    mind.close()
    results.push(`C(事件已写/投影未提交)=lag ${before.lag}→0`)
    env.cleanup()
  }

  return `${results.join('；')}；三个边界均无 dangling`
}

/** 5：回执一致性（真源失败 / 仅投影失败 / 模型失败 / 退出后重试） */
export async function case5() {
  const env = makeEnv({ tier: 'L0', label: '5' })

  // ① 真源失败：只读实例写入必须报错，且不得留下事件
  {
    const boot = env.open() // 先初始化数据目录与库文件
    boot.close()
    const ro = createMind({ dataDir: env.dataDir, keystore: env.keystore, readOnly: true })
    let code = null
    try {
      ro.turn.end({ turnId: 't5-fail', reply: '这条不该写进去' })
    } catch (error) {
      code = error.code
    }
    ro.close()
    assertEqual(code, 'POLICY_DENIED', '只读下真源写入必须失败')
    assertEqual(readEvents(layout(env.dataDir).events).events.length, 0, '真源失败时不得留下事件')
  }

  // ② 仅投影失败：真源已写，回执必须标注降级
  const mind = env.open()
  const e1 = mind.turn.end({ turnId: 't5-proj', reply: '这条真源会成功', failProjection: true })
  assertEqual(e1.data.receipt.state, 'persisted', '真源应已持久化')
  assertEqual(e1.data.receipt.projection, 'pending', '投影失败必须标注 pending')
  assertEqual(readEvents(layout(env.dataDir).events).events.length, 1, '真源应有一条事件')

  // ③ 模型失败：回合未收尾 → 不得写任何东西
  const before = readEvents(layout(env.dataDir).events).events.length
  mind.turn.begin({ text: '模型这边会失败的一轮' })
  assertEqual(readEvents(layout(env.dataDir).events).events.length, before, '模型失败不得写入真源')
  mind.close()

  // ④ 退出后重试：同 turnId 幂等
  const mind2 = createMind({ dataDir: env.dataDir, keystore: env.keystore })
  const retry = mind2.turn.end({ turnId: 't5-proj', reply: '重复收尾' })
  assertEqual(retry.data.duplicate, true, '同 turnId 重试必须返回 duplicate')
  assertEqual(readEvents(layout(env.dataDir).events).events.length, before, '重试不得重复写事件')
  mind2.close()
  env.cleanup()
  return `真源失败→POLICY_DENIED 且零事件；仅投影失败→state=persisted/projection=pending；模型失败→零写入；重试→duplicate 且事件数不变`
}

/** 6：恢复步骤 6 校验失败 → 不切换、封存副本保留且仍可解密 */
export async function case6() {
  const env = makeEnv({ tier: 'L0', label: '6' })
  const mind = env.open()
  const e = mind.turn.end({ turnId: 't6', reply: '恢复演练用的正文', delivered: true })
  assert(e.ok, '应写入一条带载荷的事件')
  const bk = env.backup({ tier: 'L0' })
  mind.close()

  // 目标目录先放一个哨兵文件，验证「没有被半恢复」
  const target = path.join(env.root, 'r6')
  fs.mkdirSync(target, { recursive: true })
  fs.writeFileSync(path.join(target, 'SENTINEL'), 'untouched')

  const r = restore({ backupDir: bk.dir, targetDir: target, keystore: env.keystore, tier: 'L0', failAtStep: 6 })
  assertEqual(r.status, 'blocked', '步骤 6 失败必须阻断')
  assertEqual(fs.readFileSync(path.join(target, 'SENTINEL'), 'utf8'), 'untouched', '目标目录不得被半恢复覆盖')
  assert(!fs.existsSync(path.join(target, 'mind.db')), '目标目录不得出现半成品数据库')

  // 封存副本保留，且其中载荷仍可解密
  const staged = fs
    .readdirSync(env.root)
    .filter((n) => n.startsWith('r6.restore-'))
    .map((n) => path.join(env.root, n))
  assert(staged.length === 1, '封存副本必须保留')
  const stagedDir = staged[0]
  const payloadFiles = fs.readdirSync(path.join(stagedDir, 'payloads'))
  const ref = payloadFiles.find((f) => f.endsWith('.enc')).replace(/\.enc$/, '')
  const got = readPayload({
    dataDir: stagedDir,
    ref,
    kek: getKek({ ksDir: env.keystore }),
    digestKey: getDigestKey({ ksDir: env.keystore }),
  })
  assert(got.ok, `封存副本里的载荷必须仍可解密：${got.error ?? ''}`)
  assertIncludes(got.text, '恢复演练用的正文', '解密内容应正确')
  env.cleanup()
  return `步骤 6 失败→blocked；目标目录哨兵未变、无半成品；封存副本保留且载荷可解密（verify=${got.verify}）`
}

/** 9a：入队前崩溃 → 重启后不得出现「已确认但无记录」 */
export async function case9a() {
  const env = makeEnv({ tier: 'L0', label: '9a' })
  const r = await runCrasher('after-payload-before-op', env)
  assertIncludes(r.out, 'PAYLOAD', '载荷已生成')
  const mind = env.open()
  const ops = mind.db.prepare('SELECT COUNT(*) AS c FROM ops').get()
  assertEqual(Number(ops.c), 0, '不得存在任何操作台账（即没有「已确认」记录）')
  assertEqual(readEvents(layout(env.dataDir).events).events.length, 0, '不得有事件')
  const scan = scanOrphans(mind.db, env.dataDir)
  assertEqual(scan.dangling.length, 0, '不得出现 dangling')
  // 该轮不应产生任何完成态回话
  const pending = mind.db.prepare("SELECT COUNT(*) AS c FROM ops WHERE state='persisted'").get()
  assertEqual(Number(pending.c), 0, '不得有 persisted 台账')
  mind.close()
  env.cleanup()
  return `入队前崩溃：ops=0、events=0、dangling=0（重启后无「已确认但无记录」）`
}

/** 9b：入队后送达不确定 → unknown_delivery，不重发、不重复入队、不重复写载荷 */
export async function case9b() {
  const env = makeEnv({ tier: 'L0', label: '9b' })
  const mind = env.open()
  const first = mind.turn.end({ turnId: 't9b', reply: '可能没送达的一句话', delivered: false })
  assertEqual(first.data.receipt.delivery, 'unknown_delivery', '未确认送达必须标 unknown_delivery')
  assertEqual(first.data.receipt.state, 'persisted', '真源应已持久化')

  const eventsAfter1 = readEvents(layout(env.dataDir).events).events.length
  const payloadsAfter1 = fs.readdirSync(layout(env.dataDir).payloads).length
  const opsAfter1 = Number(mind.db.prepare('SELECT COUNT(*) AS c FROM ops').get().c)

  // 重试：不得重发、不得重复入队、不得重复写载荷
  const second = mind.turn.end({ turnId: 't9b', reply: '可能没送达的一句话', delivered: false })
  assertEqual(second.data.duplicate, true, '重试必须幂等')
  assertEqual(readEvents(layout(env.dataDir).events).events.length, eventsAfter1, '不得重复写事件')
  assertEqual(fs.readdirSync(layout(env.dataDir).payloads).length, payloadsAfter1, '不得重复写载荷')
  assertEqual(Number(mind.db.prepare('SELECT COUNT(*) AS c FROM ops').get().c), opsAfter1, '不得重复入队')
  mind.close()
  env.cleanup()
  return `unknown_delivery 已标记；重试 duplicate=true，事件/载荷/台账三项计数均未增加（不重发、不重复入队）`
}

export const cases = { '4': case4, '5': case5, '6': case6, '9a': case9a, '9b': case9b }
