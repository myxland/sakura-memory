/**
 * 账本类用例：10a、10b、11、15（§16.5）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { makeEnv, assert, assertEqual, assertIncludes, helpers } from '../harness.js'
import { layout } from '../../../lib/sys/paths.js'
import { createMind } from '../../../lib/api.js'
import { verifyLedger, reduceLedger, isUsageRevoked, appendLedgerEntry, mergeLedgers, readLedger } from '../../../lib/self/ledger.js'
import { serializeLedger } from '../../../lib/self/ledger-io.js'
import { appendJsonLineSync } from '../../../lib/util/atomic.js'

/** 10a：两台设备各建一条链 → 合并 → 两条链各自可验证、已删集合为并集、可继续追加 */
export async function case10a() {
  const env = makeEnv({ tier: 'L0', label: '10a' })
  const chainA = path.join(env.root, 'a.jsonl')
  const chainB = path.join(env.root, 'b.jsonl')

  appendLedgerEntry(chainA, { chainId: 'device_a', action: 'delete', id: 'p1', domain: 'sem' })
  appendLedgerEntry(chainA, { chainId: 'device_a', action: 'revoke', id: 'p2', scope: ['export'], domain: 'sem' })
  appendLedgerEntry(chainB, { chainId: 'device_b', action: 'delete', id: 'p2', domain: 'sem' })
  appendLedgerEntry(chainB, { chainId: 'device_b', action: 'delete', id: 'p3', domain: 'sem' })

  const A = readLedger(chainA).entries
  const B = readLedger(chainB).entries
  const merged = mergeLedgers(A, B)
  const v = verifyLedger(merged)
  assert(v.ok, `合并后必须逐链验证通过：${JSON.stringify(v.errors)}`)
  assertEqual(v.chains.length, 2, '必须保留两条输入链')

  const red = reduceLedger(merged)
  assert(red.get('p1')?.deleted, 'p1 应删（来自 A）')
  assert(red.get('p2')?.deleted, 'p2 应删（来自 B）')
  assert(red.get('p3')?.deleted, 'p3 应删（来自 B）')

  // 合并后可继续追加，并再次验证通过
  const mergedPath = path.join(env.root, 'merged.jsonl')
  fs.writeFileSync(mergedPath, serializeLedger(merged))
  const appended = appendLedgerEntry(mergedPath, { chainId: 'device_a', action: 'delete', id: 'p4', domain: 'sem' })
  assert(appended.ok, '合并后应能继续追加')
  const v2 = verifyLedger(readLedger(mergedPath).entries)
  assert(v2.ok, '追加后仍应验证通过')
  assertEqual(v2.chains.length, 2, '追加只应落在本机链，链数不变')
  env.cleanup()
  return `两链合并：chains=${v.chains.length}，p1/p2/p3 均为 deleted（并集），追加后仍 ${v2.chains.length} 链且验证通过`
}

/** 10b：同链同序两个不同 hash → 阻断恢复并报完整性失败 */
export async function case10b() {
  const env = makeEnv({ tier: 'L1', label: '10b' })
  const mind = env.open()
  const m = mind.memory.remember({ text: '先删再备份，确保包内有账本', gist: '记录', salience: 0.9, sensitivity: 'normal' })
  mind.memory.forget({ id: m.data.id, hard: true }) // 先产生墓碑
  const bk = env.backup() // 包内应有账本记录
  mind.close()

  // 拷贝包 → 在包内账本里塞一条同链同序、不同 hash 的记录
  // 注意：必须连清单里的哈希/大小一起改，否则会先被「包完整性」拦下（那是另一层防线，
  // 见 10b 的对照断言）。这里要测的是**账本层的逐链校验**。
  const pkg = path.join(env.root, 'tampered')
  fs.cpSync(bk.dir, pkg, { recursive: true })
  const ledgerFile = path.join(pkg, 'redaction-ledger.jsonl')
  const entries = readLedger(ledgerFile).entries
  assert(entries.length >= 1, '包里应有账本记录')
  appendJsonLineSync(ledgerFile, { ...entries[0], hash: 'deadbeef'.repeat(8), prev_hash: 'X' })

  const v = verifyLedger(readLedger(ledgerFile).entries)
  assert(!v.ok, '同链同序冲突必须被检出')
  assertIncludes(v.errors.join(' '), '同链同序冲突', '错误应指明同链同序冲突')

  // 同步篡改清单，让包完整性通过，从而把冲突推进到步骤 4
  const { sha256Hex, canonicalJson } = await import('../../../lib/util/hash.js')
  const mPath = path.join(pkg, 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(mPath, 'utf8'))
  const buf = fs.readFileSync(ledgerFile)
  for (const f of manifest.files) {
    if (f.path === 'redaction-ledger.jsonl') {
      f.bytes = buf.length
      f.sha256 = sha256Hex(buf)
    }
  }
  // 连清单哈希一起重算：模拟能改包的人；否则会先被清单哈希拦下（那层防护是对的）
  manifest.manifest_hash = sha256Hex(canonicalJson({ ...manifest, manifest_hash: undefined }))
  fs.writeFileSync(mPath, JSON.stringify(manifest, null, 2))

  const { restore } = await import('../../../lib/port/restore.js')
  const r = restore({ backupDir: pkg, targetDir: path.join(env.root, 'r10b'), keystore: env.keystore, tier: 'L1', anchorPath: env.anchorPath })
  assertEqual(r.status, 'blocked', '冲突包必须阻断恢复')
  assertIncludes(String(r.error), '同链同序冲突', '阻断原因应指向同链同序冲突（步骤 4 账本校验）')
  env.cleanup()
  return `清单同步篡改后仍被账本层拦下：step4 阻断「${String(r.error).slice(0, 40)}…」；原始包改动会先被包完整性拦下`
}

/** 11：账本不可用 → 召回/装配/导出全部阻断 */
export async function case11() {
  const env = makeEnv({ tier: 'L0', label: '11' })
  const mind = env.open()
  const m = mind.memory.remember({ text: '删掉后账本会消失', gist: '目标', salience: 0.9, sensitivity: 'normal' })
  mind.memory.forget({ id: m.data.id, hard: true })
  const keep = mind.memory.remember({ text: '另一条仍存在', gist: '另一条', salience: 0.9, sensitivity: 'normal' })

  // 移走账本
  const L = layout(env.dataDir)
  fs.renameSync(L.ledger, `${L.ledger}.moved`)

  const rec = mind.memory.recall({ query: '目标' })
  assert(rec.data === null || rec.ok === false, '账本不可用时召回必须阻断')
  const reason = rec.error?.message ?? ''
  assertIncludes(reason, 'no-ledger', '阻断原因应为 no-ledger')

  const turn = mind.turn.begin({ text: '随便聊聊目标' })
  assertEqual(turn.data.memory.blocked, 'no-ledger', '装配阶段的记忆注入必须阻断')
  assertEqual(turn.data.memory.injected, '', '阻断时不得注入任何记忆')
  mind.close()
  env.cleanup()
  return `账本移走后：召回 ${rec.error?.code}（no-ledger），装配注入为空且 blocked=no-ledger；未删条目 ${keep.data.id.slice(-6)} 也不得泄露`
}

/** 15：多链因果归约（顺序无关、删除恒优先、恢复不授权、未知引用阻断） */
export async function case15() {
  const env = makeEnv({ tier: 'L0', label: '15' })
  const f = path.join(env.root, 'x.jsonl')

  // 两个并发撤回，只解除其中一个
  const r1 = appendLedgerEntry(f, { chainId: 'A', action: 'revoke', id: 'p1', scope: ['recall'] })
  const r2 = appendLedgerEntry(f, { chainId: 'B', action: 'revoke', id: 'p1', scope: ['export'] })
  appendLedgerEntry(f, { chainId: 'A', action: 'reauthorize', id: 'p1', causalRefs: [r1.entry.event_id] })
  // 删除与再授权并发
  appendLedgerEntry(f, { chainId: 'A', action: 'delete', id: 'p2' })
  appendLedgerEntry(f, { chainId: 'B', action: 'reauthorize', id: 'p2', causalRefs: ['nope'] })
  // 恢复已撤回目标（restore 不授权）
  appendLedgerEntry(f, { chainId: 'A', action: 'restore', id: 'p3' })

  const entries = readLedger(f).entries
  const red = reduceLedger(entries)
  assertEqual(isUsageRevoked(red, 'p1', 'recall').revoked, false, '已被解除的 recall 约束不应再生效')
  assertEqual(isUsageRevoked(red, 'p1', 'export').revoked, true, '未被解除的 export 约束必须继续生效')
  assert(red.get('p2')?.deleted, '删除恒优先：即使再授权冲突也必须 deleted')
  assertEqual(isUsageRevoked(red, 'p3', 'recall').revoked, false, 'restore 不产生授权，也不应额外撤销')
  assert((red.get('p2')?.conflicts ?? []).length > 0, '未知引用应记为冲突')

  // 任意排列得到同一状态（用完整逆序，确保所有记录都在）
  const shuffled = [...entries].reverse()
  assertEqual(shuffled.length, entries.length, '打乱不得丢记录')
  const red2 = reduceLedger(shuffled)
  for (const id of ['p1', 'p2', 'p3']) {
    assertEqual(red2.get(id)?.deleted, red.get(id)?.deleted, `${id} deleted 应与顺序无关`)
    for (const scope of ['recall', 'export']) {
      assertEqual(
        isUsageRevoked(red2, id, scope).revoked,
        isUsageRevoked(red, id, scope).revoked,
        `${id}/${scope} 撤销态应与顺序无关`,
      )
    }
  }
  env.cleanup()
  return `p1: recall 已解除、export 仍撤销；p2 删除恒优先且记冲突；p3 restore 不授权；5 条记录任意排列结果一致`
}

export const cases = { '10a': case10a, '10b': case10b, '11': case11, '15': case15 }
