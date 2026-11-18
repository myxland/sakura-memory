/**
 * 删除与恢复类用例：1a、1b、2、2b（§16.5）。
 *
 * 说明：这些用例的判据都写在校验器里，不依赖内部变量；失败会抛出明确原因。
 */

import fs from 'node:fs'
import path from 'node:path'
import { makeEnv, assert, assertEqual, assertIncludes, helpers } from '../harness.js'
import { layout } from '../../../lib/sys/paths.js'
import { createMind } from '../../../lib/api.js'

/** 1a：删除 → 保留删除前的旧包 → 用同一 KEK 恢复 → 系统必须拒绝复活（A 级承诺） */
export async function case1a() {
  const env = makeEnv({ tier: 'L1', label: '1a' })
  const mind = env.open()
  const m = mind.memory.remember({ text: '这句话必须被删掉', gist: '待删内容', salience: 0.9, sensitivity: 'normal' })
  const old = env.backup() // 删除前的旧包（含该条）
  assert(old.ok, '备份应成功')
  const del = mind.memory.forget({ id: m.data.id, hard: true, reason: '用户要求' })
  assertEqual(del.data.outcome, 'deleted', '删除结果')
  mind.close()

  // 用旧包恢复到新目录；**必须指认本机账本**，否则等于换机（见 2b）
  const target = path.join(env.root, 'restored-1a')
  const r = env.restore(old.dir, target, { localLedgerPath: env.layout.ledger })
  assert(r.ok, `恢复应成功，实际 ${r.status}: ${r.error ?? ''}`)
  assertEqual(r.anchor_unverified, false, '锚点应验证通过')
  assertIncludes(r.steps[4].detail, '本机', '步骤 4 必须报告本机账本并入数量')

  // 判据：目标条在恢复后的库里必须是 deleted，且正文不可读
  const dbPath = layout(target).db
  const db2 = new (await import('node:sqlite')).DatabaseSync(dbPath, { readOnly: true })
  const row = db2.prepare('SELECT lifecycle, gist, detail, quote FROM memories WHERE id = ?').get(m.data.id)
  db2.close()
  assert(row, '恢复后该条仍应存在（作为墓碑），不得整条消失')
  assertEqual(row.lifecycle, 'deleted', '恢复后目标条状态必须仍是 deleted')
  assertEqual(row.gist, null, '恢复后正文必须已清空')
  assertEqual(row.detail, null, '恢复后详情必须已清空')

  const red = env.reduce()
  const rev = helpers.isUsageRevoked(red, m.data.id, 'recall')
  assert(rev.revoked, '账本归约后该 id 必须处于撤销态')
  env.cleanup()
  return `旧包恢复后目标条仍为 deleted，正文清空；账本归约 revoked=${rev.revoked}（${rev.reason}）`
}

/** 1b：旧包 + 未保留旧 KEK → 解不开（B 级成立），且非目标内容同样不可读是要写明的代价 */
export async function case1b() {
  const env = makeEnv({ tier: 'L0', label: '1b' })
  const mind = env.open()
  const recap = mind.store.encode({ text: '一段需要加密的正文', gist: '加密正文', salience: 0.9, sensitivity: 'personal' })
  assert(recap.ok && recap.accepted, '加密记忆应写入成功')
  // 若该条带外置载荷，顺便验证载荷路径
  const bk = env.backup({ tier: 'L0' })
  assert(bk.ok, '备份应成功')
  mind.close()

  // 丢掉旧 KEK（模拟「未保留」）
  const oldKekDir = `${env.keystore}.old`
  fs.renameSync(env.keystore, oldKekDir)
  const target = path.join(env.root, 'restored-1b')
  const r = env.restore(bk.dir, target, { tier: 'L0' })
  assert(r.ok, `恢复应完成（不因缺密钥而失败），实际 ${r.status}`)

  // 判据 A：用新密钥（不存在的密钥库）打开恢复后的库，正文必须读不出来
  const blindKs = path.join(env.root, 'blind-keys')
  const blind = createMind({ dataDir: target, keystore: blindKs, readOnly: true, initKeys: false })
  const rec = blind.memory.recall({ query: '加密正文' })
  const leaked = (rec.data?.hits ?? []).some((h) => String(h.gist).includes('需要加密的正文'))
  blind.close()
  assert(!leaked, '无旧 KEK 时不得读出明文正文（B 级承诺）')

  // 判据 B：外置载荷同样解不开（若该条有载荷）
  const got = helpers.readPayload({ dataDir: target, ref: recap.id, kek: null, digestKey: null })
  assertEqual(got.ok, false, '无 KEK 时外置载荷不得可读')
  env.cleanup()
  return `无旧 KEK：召回未泄露明文、载荷读取失败（reason=${got.reason}）；恢复 overall=${r.overall}`
}

/** 2：周一备份 → 周二删除 → 周三恢复周一包 → 删除仍生效 */
export async function case2() {
  const env = makeEnv({ tier: 'L1', label: '2' })
  const mind = env.open()
  const keep = mind.memory.remember({ text: '这条要留着', gist: '留着', salience: 0.9, sensitivity: 'normal' })
  const gone = mind.memory.remember({ text: '这条周二要删', gist: '要删', salience: 0.9, sensitivity: 'normal' })
  const mon = env.backup() // 周一
  mind.memory.forget({ id: gone.data.id, hard: true, reason: '周二删除' }) // 周二
  mind.close()

  const target = path.join(env.root, 'restored-2')
  // 恢复到新目录也要带上本机账本（同机换目录 ≠ 换机）
  const r = env.restore(mon.dir, target, { mergeLedger: true, localLedgerPath: env.layout.ledger }) // 周三
  assert(r.ok, `恢复应成功：${r.error ?? ''}`)

  const rec = (() => {
    const m2 = createMind({ dataDir: target, keystore: env.keystore, readOnly: true })
    const out = m2.memory.recall({ query: '周二的删除' })
    const all = m2.memory.query({ text: '这条' })
    m2.close()
    return { recalled: out, all }
  })()
  // 判据：被删的那条不得被召回；留着的仍可查
  const recalledIds = (rec.recalled.data?.hits ?? []).map((h) => h.id)
  assert(!recalledIds.includes(gone.data.id), '周二的删除必须仍然生效，不得复活')
  const keptVisible = (rec.all.data?.items ?? []).some((i) => i.id === keep.data.id && i.lifecycle === 'active')
  assert(keptVisible, '未被删的条目应保持 active')
  env.cleanup()
  return `恢复周一包后：周二删除仍生效（目标条未出现在召回中），未删条目 ${keep.data.id.slice(-6)} 保持 active`
}

/** 2b：跨机恢复（只有旧包，拿不到账本/新鲜度来源）→ 必须阻断，不得默认包内即最新 */
export async function case2b() {
  const env = makeEnv({ tier: 'L1', label: '2b' })
  const mind = env.open()
  mind.memory.remember({ text: '跨机测试用', gist: '跨机', salience: 0.9, sensitivity: 'normal' })
  mind.memory.forget({ id: mind.store.counts().total, hard: false }) // 触发一条账本记录（归档不写账本则忽略）
  const bk = env.backup()
  mind.close()

  // 模拟新机：锚点文件不存在
  const lostAnchor = path.join(env.root, 'lost-anchor.jsonl')
  const target = path.join(env.root, 'restored-2b')
  const r = env.restore(bk.dir, target, { tier: 'L1', anchorPath: lostAnchor })
  // env.restore 用 env.anchorPath，这里直接调底层以指定缺失锚点
  const { restore } = await import('../../../lib/port/restore.js')
  const r2 = restore({
    backupDir: bk.dir,
    targetDir: path.join(env.root, 'restored-2b-2'),
    keystore: env.keystore,
    tier: 'L1',
    anchorPath: lostAnchor,
  })
  const blocked = r2.status === 'blocked'
  assert(blocked, `跨机恢复必须阻断，实际 status=${r2.status}`)
  assertIncludes(String(r2.error), 'no-freshness-anchor', '阻断原因应指向缺失锚点')
  env.cleanup()
  return `跨机恢复被阻断：${String(r2.error).slice(0, 60)}（first-run status=${r.status}）`
}

export const cases = { '1a': case1a, '1b': case1b, '2': case2, '2b': case2b }
