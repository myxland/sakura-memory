/**
 * 新鲜度与恢复类用例：17（L1 锚点）、18（L0 边界）、19（显式降级）、20（摘要密钥不可用）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { makeEnv, assert, assertEqual, assertIncludes, helpers } from '../harness.js'
import { layout } from '../../../lib/sys/paths.js'
import { createMind } from '../../../lib/api.js'
import { appendAnchor, verifySync, l1Source } from '../../../lib/freshness/sources.js'
import { restore } from '../../../lib/port/restore.js'
import { capture } from '../../../lib/self/capture.js'
import { catchUp } from '../../../lib/self/projection.js'
import { readLedger, ledgerHeads } from '../../../lib/self/ledger.js'

function headsOf(dataDir) {
  return ledgerHeads(readLedger(layout(dataDir).ledger).entries)
}

/** 17：本地有锚点未知的处置变化 → blocked: invalid-freshness-anchor */
export async function case17() {
  const env = makeEnv({ tier: 'L1', label: '17' })
  const mind = env.open() // L1：删除时会自动锚定
  const m1 = mind.memory.remember({ text: '第一条会被删', gist: '一', salience: 0.9, sensitivity: 'normal' })
  const m2 = mind.memory.remember({ text: '第二条也会被删', gist: '二', salience: 0.9, sensitivity: 'normal' })
  mind.memory.forget({ id: m1.data.id, hard: true }) // 锚定到 count=1
  const bk = env.backup() // 锚定仍是 count=1
  mind.close()

  // ① 本地 == 锚点 → 通过
  const okTarget = path.join(env.root, 'r17-ok')
  const r1 = restore({ backupDir: bk.dir, targetDir: okTarget, keystore: env.keystore, tier: 'L1', anchorPath: env.anchorPath, localLedgerPath: layout(env.dataDir).ledger })
  assert(r1.ok, `本地与锚点一致时应通过：${r1.error ?? ''}`)
  assertEqual(r1.a_level, true, '锚点验证通过才可给 A 级结论')

  // ② 本地新增删除但**未锚定** → 必须 blocked: invalid-freshness-anchor
  const m3 = createMind({ dataDir: env.dataDir, keystore: env.keystore, coreId: 'noanchor' })
  // 用不写锚点的方式删除：直接调用底层，避免 api 的自动锚定
  const { forget } = await import('../../../lib/sem/lifecycle.js')
  forget(m3.db, { id: m2.data.id, hard: true, dataDir: env.dataDir })
  m3.close()
  const localHeads = headsOf(env.dataDir)
  const anchored = (() => {
    const s = l1Source({ anchorPath: env.anchorPath })
    return verifySync(s, localHeads)
  })()
  assert(!anchored.ok, '本地领先锚点时必须被视为未锚定变化')
  assertEqual(anchored.reason, 'invalid-freshness-anchor', '原因应为 invalid-freshness-anchor')

  const r2 = restore({ backupDir: bk.dir, targetDir: path.join(env.root, 'r17-unanchored'), keystore: env.keystore, tier: 'L1', anchorPath: env.anchorPath, localLedgerPath: layout(env.dataDir).ledger })
  assertEqual(r2.status, 'blocked', '存在未锚定的处置变化时必须阻断恢复')
  assertIncludes(String(r2.error), 'invalid-freshness-anchor', '阻断原因')

  // ③ 补齐锚点 → 恢复通过
  appendAnchor(env.anchorPath, localHeads)
  const r3 = restore({ backupDir: bk.dir, targetDir: path.join(env.root, 'r17-anchored'), keystore: env.keystore, tier: 'L1', anchorPath: env.anchorPath, localLedgerPath: layout(env.dataDir).ledger })
  assert(r3.ok, `补齐锚点后应通过：${r3.error ?? ''}`)

  // ④ 外部锚点被回滚（只剩更早记录）→ 再次阻断
  const lines = fs.readFileSync(env.anchorPath, 'utf8').trim().split('\n')
  fs.writeFileSync(env.anchorPath, `${lines[0]}\n`)
  const r4 = restore({ backupDir: bk.dir, targetDir: path.join(env.root, 'r17-rollback'), keystore: env.keystore, tier: 'L1', anchorPath: env.anchorPath, localLedgerPath: layout(env.dataDir).ledger })
  assertEqual(r4.status, 'blocked', '锚点回滚后必须阻断')

  // ⑤ 锚点不可达 → blocked: no-freshness-anchor
  const r5 = restore({ backupDir: bk.dir, targetDir: path.join(env.root, 'r17-missing'), keystore: env.keystore, tier: 'L1', anchorPath: path.join(env.root, 'nope.jsonl'), localLedgerPath: layout(env.dataDir).ledger })
  assertEqual(r5.status, 'blocked', '锚点不可达必须阻断')
  assertIncludes(String(r5.error), 'no-freshness-anchor', '阻断原因')
  env.cleanup()
  return `一致→pass（a_level=true）；未锚定变化→blocked invalid-freshness-anchor；补齐后 pass；锚点回滚→blocked；不可达→blocked no-freshness-anchor`
}

/** 18：L0 边界（同一账本集合删除仍生效；旧包可能复活；不得当 A 级） */
export async function case18() {
  const env = makeEnv({ tier: 'L0', label: '18' })
  const mind = env.open()
  const m = mind.memory.remember({ text: 'L0 里要被删的条目', gist: 'L0目标', salience: 0.9, sensitivity: 'normal' })
  const beforeDelete = env.backup({ tier: 'L0' }) // 旧包（含该条）
  mind.memory.forget({ id: m.data.id, hard: true })
  const afterDelete = env.backup({ tier: 'L0' }) // 新包（已删）
  mind.close()

  // ① 同一账本集合 → 删除仍生效
  const r1 = restore({ backupDir: beforeDelete.dir, targetDir: path.join(env.root, 'r18-same'), keystore: env.keystore, tier: 'L0', localLedgerPath: layout(env.dataDir).ledger })
  assert(r1.ok, `同账本集合恢复应成功：${r1.error ?? ''}`)
  const db1 = new (await import('node:sqlite')).DatabaseSync(layout(path.join(env.root, 'r18-same')).db, { readOnly: true })
  const row1 = db1.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(m.data.id)
  db1.close()
  assertEqual(row1.lifecycle, 'deleted', '同一账本集合内删除仍生效')

  // ② 用「未被包含」的旧包恢复（不提供本机账本）→ 可能复活，且必须明示风险
  const r2 = restore({ backupDir: beforeDelete.dir, targetDir: path.join(env.root, 'r18-stale'), keystore: env.keystore, tier: 'L0', mergeLedger: true })
  assert(r2.ok, 'L0 下恢复仍应完成（不因无法证明而失败）')
  const db2 = new (await import('node:sqlite')).DatabaseSync(layout(path.join(env.root, 'r18-stale')).db, { readOnly: true })
  const row2 = db2.prepare('SELECT lifecycle FROM memories WHERE id = ?').get(m.data.id)
  db2.close()
  const resurrected = row2.lifecycle === 'active'
  assert(resurrected, '未提供本机账本时旧包会复活该条（这正是必须明示的风险）')
  assert(r2.warnings.some((w) => w.includes('无法排除更早副本')), '必须明示「无法排除更早副本」')

  // ③ 不得把 ① 当 A 级结论
  assertEqual(r1.a_level, false, 'L0 不得给出 A 级结论')
  assertEqual(r2.a_level, false, 'L0 不得给出 A 级结论')
  assertEqual(afterDelete.ok, true, '删除后的包应生成成功')
  env.cleanup()
  return `同账本集合：删除仍生效（deleted）；旧包无本机账本：会复活且已明示风险；两者 a_level 均为 false`
}

/** 19：显式降级到 L0（默认阻断；降级需标记 + 审计 + 不得报 A 级通过） */
export async function case19() {
  const env = makeEnv({ tier: 'L1', label: '19' })
  const mind = env.open()
  const m = mind.memory.remember({ text: '降级测试用', gist: '降级', salience: 0.9, sensitivity: 'normal' })
  mind.memory.forget({ id: m.data.id, hard: true })
  const bk = env.backup()
  mind.close()

  const missingAnchor = path.join(env.root, 'gone.jsonl')
  // 默认：阻断
  const r1 = restore({ backupDir: bk.dir, targetDir: path.join(env.root, 'r19-block'), keystore: env.keystore, tier: 'L1', anchorPath: missingAnchor, localLedgerPath: layout(env.dataDir).ledger })
  assertEqual(r1.status, 'blocked', '未确认降级时必须阻断')

  // 显式降级：标记 + 审计 + 非 A 级
  const target = path.join(env.root, 'r19-degrade')
  const r2 = restore({ backupDir: bk.dir, targetDir: target, keystore: env.keystore, tier: 'L1', anchorPath: missingAnchor, allowDegrade: true, confirmDegrade: true, localLedgerPath: layout(env.dataDir).ledger })
  assert(r2.ok, `显式降级应完成：${r2.error ?? ''}`)
  assertEqual(r2.anchor_unverified, true, '降级必须标 anchor_unverified')
  assertEqual(r2.a_level, false, '降级不得给 A 级结论')
  assert(r2.warnings.some((w) => w.includes('无法排除更早副本')), '必须告知旧包可能复活已删内容')

  // 审计要留痕
  const db = new (await import('node:sqlite')).DatabaseSync(layout(target).db, { readOnly: true })
  const audit = db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action='restore:degraded_to_L0'").get()
  db.close()
  assert(Number(audit.c) >= 1, '降级必须写审计')
  env.cleanup()
  return `默认阻断；显式降级后 anchor_unverified=true、a_level=false、已提示风险、审计 ${audit.c} 条`
}

/** 20：摘要密钥不可用 → 逐条隔离 + 整体不得 pass；导入正确密钥后重验通过 */
export async function case20() {
  const env = makeEnv({ tier: 'L0', label: '20' })
  const mind = env.open()
  // 造两条带载荷的自我事件（走真实回合收尾：会写载荷 + 投影）
  for (const text of ['第一条带载荷的话', '第二条带载荷的话']) {
    const e = mind.turn.end({ turnId: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, reply: text, delivered: true })
    assert(e.ok, `回合收尾应成功：${e.error?.message ?? ''}`)
  }
  catchUp(mind.db, layout(env.dataDir).events)
  const bk = env.backup({ tier: 'L0' })
  mind.close()

  // 缺摘要密钥（空密钥库）
  const blindKs = path.join(env.root, 'blind')
  const r1 = restore({ backupDir: bk.dir, targetDir: path.join(env.root, 'r20-nokey'), keystore: blindKs, tier: 'L0' })
  assert(r1.ok, '缺密钥时恢复仍应完成')
  assert(r1.quarantined.length > 0, '应逐条隔离受影响载荷')
  assert(r1.quarantined.every((q) => String(q.reason).includes('no-integrity-key') || String(q.reason).includes('missing')), '隔离原因应可解释')
  assert(r1.overall !== 'pass', `缺摘要密钥时整体不得 pass，实际 ${r1.overall}`)

  // 正确密钥 → 重验通过
  const r2 = restore({ backupDir: bk.dir, targetDir: path.join(env.root, 'r20-key'), keystore: env.keystore, tier: 'L0' })
  assert(r2.ok, '带正确密钥应恢复成功')
  assertEqual(r2.quarantined.length, 0, '带正确密钥时不应有隔离项')
  assertEqual(r2.overall, 'pass', '带正确密钥时应 pass')
  env.cleanup()
  return `缺摘要密钥：隔离 ${r1.quarantined.length} 条、overall=${r1.overall}（非 pass）；正确密钥：隔离 0、overall=pass`
}

export const cases = { '17': case17, '18': case18, '19': case19, '20': case20 }
