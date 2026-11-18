/**
 * 一致性类用例：3（撤回≠删除）、7（锁与接管）、8（合法删除 vs 损坏）、21（账本身份冲突）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { makeEnv, assert, assertEqual, assertIncludes, helpers } from '../harness.js'
import { layout } from '../../../lib/sys/paths.js'
import { createMind } from '../../../lib/api.js'
import { appendLedgerEntry, reduceLedger, isUsageRevoked, readLedger } from '../../../lib/self/ledger.js'
import { runSelfCheck } from '../../../lib/port/selfcheck.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** 3：撤回 → 备份 → 恢复 → 恢复后仍禁用；仅显式引用原撤回的再授权可解除 */
export async function case3() {
  const env = makeEnv({ tier: 'L1', label: '3' })
  const mind = env.open()
  const m = mind.memory.remember({ text: '这条先撤回不删除', gist: '撤回目标', salience: 0.9, sensitivity: 'normal' })
  const w = mind.memory.withdraw({ id: m.data.id, reason: '暂时不想让她提' })
  assertEqual(w.data.outcome, 'withdrawn', '撤回应成功')
  const revokeEventId = w.data.eventId
  assert(revokeEventId, '撤回应写账本并返回事件 id')

  const bk = env.backup()
  // 恢复后：仍禁用
  const target = path.join(env.root, 'r3')
  const r = env.restore(bk.dir, target, { localLedgerPath: env.layout.ledger })
  assert(r.ok, `恢复应成功：${r.error ?? ''}`)
  const mind2 = createMind({ dataDir: target, keystore: env.keystore })
  const rec = mind2.memory.recall({ query: '撤回目标' })
  assertEqual((rec.data?.hits ?? []).length, 0, '恢复后撤回仍应禁用（不得被召回）')
  const row = mind2.db.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(m.data.id)
  assertEqual(row.lifecycle, 'withdrawn', '恢复后 L 轴应为 withdrawn')

  // 凭空再授权（不引用原撤回）必须被拒
  const bogus = mind2.memory.reauthorize({ id: m.data.id, revokeEventIds: [] })
  assertEqual(bogus.data.ok, false, '不引用原撤回的再授权必须拒绝')

  // 合法再授权：显式引用原撤回事件
  const ok2 = mind2.memory.reauthorize({ id: m.data.id, revokeEventIds: [revokeEventId] })
  assertEqual(ok2.data.ok, true, `合法再授权应成功：${ok2.data.detail ?? ''}`)
  const rec2 = mind2.memory.recall({ query: '撤回目标' })
  assert((rec2.data?.hits ?? []).length === 1, '再授权后应能重新召回')

  // 已删条目始终不可恢复
  const m2 = mind2.memory.remember({ text: '这条要彻底删', gist: '彻底删', salience: 0.9, sensitivity: 'normal' })
  mind2.memory.forget({ id: m2.data.id, hard: true })
  const reDel = mind2.memory.reauthorize({ id: m2.data.id, revokeEventIds: [revokeEventId] })
  assertEqual(reDel.data.ok, false, 'deleted 不得被再授权复活')
  mind2.close()
  mind.close()
  env.cleanup()
  return `撤回→备份→恢复后仍 withdrawn；凭空再授权被拒；合法再授权后恢复召回；deleted 拒绝复活`
}

/** 7：旧进程持锁 → 新实例只读；终止旧进程 → 取得写权，epoch 递增不交错 */
export async function case7() {
  const env = makeEnv({ tier: 'L0', label: '7' })
  const holder = path.join(here, '..', 'fixtures', 'holder.mjs')
  const child = spawn(process.execPath, [holder, env.dataDir, env.keystore], { stdio: ['ignore', 'pipe', 'pipe'] })
  const ready = await new Promise((resolve, reject) => {
    let buf = ''
    const timer = setTimeout(() => reject(new Error('持锁子进程未就绪')), 15000)
    child.stdout.on('data', (d) => {
      buf += d.toString()
      if (buf.includes('READY')) {
        clearTimeout(timer)
        resolve(buf.trim())
      }
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`持锁子进程提前退出：${code}`))
    })
  })
  assertIncludes(ready, 'READY write', '子进程应拿到写权')

  // ① 旧进程持锁 → 新实例只读
  const second = createMind({ dataDir: env.dataDir, keystore: env.keystore, coreId: 'second' })
  assertEqual(second.lock.mode, 'readonly', '旧进程持锁时新实例必须只读')
  const epochHeld = JSON.parse(fs.readFileSync(path.join(env.dataDir, 'instance.json'), 'utf8')).epoch
  const writeAttempt = (() => {
    try {
      second.memory.remember({ text: '只读实例不该写成功' })
      return 'written'
    } catch (error) {
      return error.code
    }
  })()
  assertEqual(writeAttempt, 'POLICY_DENIED', '只读实例写操作必须被拒绝')
  second.close()

  // ② 终止旧进程 → 新实例取得写权
  child.kill()
  await new Promise((resolve) => child.on('exit', resolve))
  await new Promise((r) => setTimeout(r, 300))
  const third = createMind({ dataDir: env.dataDir, keystore: env.keystore, coreId: 'third' })
  assertEqual(third.lock.mode, 'write', '旧进程退出后应能取得写权')
  const epochNew = JSON.parse(fs.readFileSync(path.join(env.dataDir, 'instance.json'), 'utf8')).epoch
  assert(epochNew > epochHeld, `epoch 必须递增（${epochHeld} → ${epochNew}），不得交错`)
  const okWrite = third.memory.remember({ text: '接管后可以写了', gist: '接管', salience: 0.9, sensitivity: 'normal' })
  assert(okWrite.ok, '接管后写操作应成功')
  third.close()
  env.cleanup()
  return `持锁时只读且写被拒（POLICY_DENIED）；终止后取锁成功，epoch ${epochHeld}→${epochNew}（单调递增）`
}

/** 8：①删除后引用 → 渲染「原始证据已删除」不报损坏 ②删载荷不留墓碑 → dangling */
export async function case8() {
  const env = makeEnv({ tier: 'L0', label: '8' })
  const mind = env.open()
  const m = mind.memory.remember({ text: '这条会被删掉', gist: '待删', salience: 0.9, sensitivity: 'normal' })
  mind.memory.forget({ id: m.data.id, hard: true })

  // ① 显式引用已删条目 → 标记而非损坏
  const rec = mind.memory.recall({ query: '待删', refIds: [m.data.id] })
  assertEqual(rec.ok, true, '引用已删条目不得报错')
  const marker = (rec.data.deletedMarkers ?? []).find((d) => d.id === m.data.id)
  assert(marker, '应给出已删标记')
  assertIncludes(marker.marker, '原始证据已删除', '标记文案')

  // ② 手工删掉一条载荷但不写墓碑 → dangling（主数据损坏）
  // 走真实回合收尾（会写载荷 + 投影），避免绕过密钥路径
  const end = mind.turn.end({ turnId: 't8', reply: '一条带载荷的话', delivered: true })
  assert(end.ok, '回合收尾应成功')
  const { catchUp } = await import('../../../lib/self/projection.js')
  catchUp(mind.db, layout(env.dataDir).events)
  const payloadFiles = fs.readdirSync(layout(env.dataDir).payloads)
  const enc = payloadFiles.find((f) => f.endsWith('.enc'))
  assert(enc, '应存在加密载荷文件')
  fs.unlinkSync(path.join(layout(env.dataDir).payloads, enc)) // 删载荷但不写墓碑
  mind.close()

  const sc = runSelfCheck({ dataDir: env.dataDir, keystore: env.keystore, tier: 'L0' })
  const danglingCheck = sc.checks.find((c2) => c2.name === '载荷无悬空引用')
  assert(danglingCheck && !danglingCheck.ok, '必须检出 dangling')
  assertIncludes(danglingCheck.detail, 'dangling', '检查项应报 dangling')
  assertEqual(sc.overall, 'blocked', 'dangling 属主数据损坏，自检必须 blocked')
  env.cleanup()
  return `引用已删条目→「${marker.marker}」且不报错；删载荷不留墓碑→自检 blocked（${danglingCheck.detail}）`
}

/** 21：账本载荷身份冲突 */
export async function case21() {
  const env = makeEnv({ tier: 'L0', label: '21' })
  const f = path.join(env.root, 'l.jsonl')

  // ① 同载荷重复删除 + 域一致 → 正确归约且保留原始重复记录
  appendLedgerEntry(f, { chainId: 'A', action: 'delete', id: 'p1', domain: 'sem', payloadHash: 'h1' })
  appendLedgerEntry(f, { chainId: 'B', action: 'delete', id: 'p1', domain: 'sem', payloadHash: 'h1' })
  const e1 = readLedger(f).entries
  const r1 = reduceLedger(e1)
  assert(r1.get('p1').deleted, '同载荷重复删除应正确归约')
  assertEqual(r1.get('p1').entries.length, 2, '必须保留原始重复记录')
  assertEqual(r1.get('p1').conflicts.length, 0, '同载荷同域不应报冲突')

  // ② 不同域复用同一 id → 冲突
  appendLedgerEntry(f, { chainId: 'A', action: 'delete', id: 'p2', domain: 'sem', payloadHash: 'h1' })
  appendLedgerEntry(f, { chainId: 'B', action: 'delete', id: 'p2', domain: 'self', payloadHash: 'h1' })
  const r2 = reduceLedger(readLedger(f).entries)
  assert(r2.get('p2').conflicts.some((c) => c.includes('多个域')), '域冲突必须被报告')
  assert(isUsageRevoked(r2, 'p2', 'recall').revoked, '冲突条目不得读取（按撤销处理）')

  // ③ 同 id 指向不同载荷 → 冲突（不得按时间猜）
  appendLedgerEntry(f, { chainId: 'A', action: 'delete', id: 'p3', domain: 'sem', payloadHash: 'hA' })
  appendLedgerEntry(f, { chainId: 'B', action: 'delete', id: 'p3', domain: 'sem', payloadHash: 'hB' })
  const r3 = reduceLedger(readLedger(f).entries)
  assert(r3.get('p3').conflicts.some((c) => c.includes('不同载荷')), '载荷身份冲突必须被报告')
  const rev3 = isUsageRevoked(r3, 'p3', 'recall')
  assert(rev3.revoked, '身份不明的载荷不得读取')
  assertIncludes(rev3.reason, '冲突', '原因应指向冲突')

  // ④ 顺序无关
  const forward = reduceLedger(readLedger(f).entries)
  const backward = reduceLedger([...readLedger(f).entries].reverse())
  for (const id of ['p1', 'p2', 'p3']) {
    assertEqual(forward.get(id).conflicts.length, backward.get(id).conflicts.length, `${id} 冲突判定与顺序无关`)
    assertEqual(isUsageRevoked(forward, id, 'recall').revoked, isUsageRevoked(backward, id, 'recall').revoked, `${id} 可读性与顺序无关`)
  }
  env.cleanup()
  return `同载荷重复删除正确归约并保留两条；域冲突与载荷身份冲突均阻断读取；顺序无关`
}

export const cases = { '3': case3, '7': case7, '8': case8, '21': case21 }
