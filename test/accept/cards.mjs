#!/usr/bin/env node
/**
 * 人物卡库验收（C 系列）：1:1 绑定、用完即无、新建与播种。
 *
 * 用法：node test/accept/cards.mjs
 * 退出码：0 全过；1 有失败。
 *
 * 这些用例只测卡库本身（纯文件逻辑），不需要宿主服务，也不需要模型。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCardLibrary } from '../../lib/cards/library.js'
import { parseCard, renderCardBrief } from '../../lib/cards/card.js'
import { migrateCardSections } from '../../lib/cards/markdown.js'
import { makeSeedCards } from './fixtures/seed-cards.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')
const seedDir = makeSeedCards(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'seed-')), 'cards'))

const rows = []
async function check(id, name, fn) {
  try {
    const detail = await fn()
    rows.push({ id, name, status: 'pass', detail: String(detail ?? 'ok') })
  } catch (error) {
    rows.push({ id, name, status: 'fail', detail: error.message })
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const eq = (a, b, m) => {
  if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`)
}

function fresh() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-'))
  return {
    root,
    lib: createCardLibrary({ root }),
    cleanup() {
      try {
        fs.rmSync(root, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    },
  }
}

await check('C1', '首次播种：三张卡入库，全部未绑定', async () => {
  const env = fresh()
  const r = env.lib.seedFrom({ dir: seedDir })
  eq(r.added, 3, '应播种 3 张')
  const st = env.lib.stats()
  eq(st.total, 3, '总数')
  eq(st.free, 3, '未绑定数')
  assert(st.names.some((n) => n.includes('小樱')), `应有小樱：${st.names}`)
  assert(st.names.some((n) => n.includes('知世')), '应有知世')
  assert(st.names.some((n) => n.includes('小澄')), '应有小澄')
  env.cleanup()
  return `3 张 / 全部未绑定：${st.names.join('、')}`
})

await check('C2', '同一会话重复领卡：幂等，返回同一张', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const a1 = env.lib.claim('sess-A')
  assert(a1, '应领到卡')
  const a2 = env.lib.claim('sess-A')
  eq(a2.id, a1.id, '同一会话必须拿到同一张')
  eq(env.lib.stats().bound, 1, '只应绑定一张')
  env.cleanup()
  return `sess-A → ${a1.name}（重复调用不变）`
})

await check('C3', '卡用完了：第四个会话拿不到卡（B 方案）', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const a = env.lib.claim('sess-A')
  const b = env.lib.claim('sess-B')
  const c = env.lib.claim('sess-C')
  assert(a && b && c, '前三张应都能领到')
  const ids = new Set([a.id, b.id, c.id])
  eq(ids.size, 3, '三张必须是不同的卡')
  const d = env.lib.claim('sess-D')
  eq(d, null, '没有卡时应返回 null（该会话不给记忆/人格）')
  eq(env.lib.forSession('sess-D'), null, 'forSession 也应为空')
  env.cleanup()
  return `A/B/C 各得一张，D 得到 null`
})

await check('C4', '每张卡有独立的记忆目录', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const a = env.lib.claim('sess-A')
  const b = env.lib.claim('sess-B')
  const da = env.lib.dataDirOf(a.id)
  const db = env.lib.dataDirOf(b.id)
  assert(da !== db, '两张卡的数据目录必须不同')
  assert(da.includes(a.id) && db.includes(b.id), '目录应含卡 id')
  env.cleanup()
  return `${a.name} → cards/${a.id}/data　≠　${b.name} → cards/${b.id}/data`
})

await check('C5', '新建卡：立即可领，且能被解析出六维', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const md = [
    '# 新卡 · 测试',
    '',
    '## 1. 身份卡',
    '',
    '| 项 | 值 |',
    '|---|---|',
    '| 名字 | 阿岚 |',
    '| 年龄 | 20 岁 |',
    '',
    '## 3. 性格',
    '',
    '**一句话**：话不多，但答得准。',
    '',
    '| 特质 | 值 |',
    '|---|---:|',
    '| 温度 warmth | **0.5** |',
    '| 理性 rationality | **0.8** |',
    '',
    '**行为规则**：',
    '',
    '1. 不主动起话题。',
    '',
  ].join('\n')
  const made = env.lib.create({ markdown: md })
  eq(made.name, '阿岚', '名字应从卡里解析')
  eq(env.lib.stats().free, 4, '应变成 4 张未绑定')
  // claim 取的是"第一张空闲卡"（这里是小樱），所以按名字定位新建的那张来验 brief
  const entry = env.lib.list().find((c) => c.id === made.id)
  assert(entry, '新建的卡应出现在列表里')
  eq(entry.bound, false, '新建的卡应未绑定')
  const brief = env.lib.brief(made.id)
  assert(brief.text.includes('warmth:50'), `brief 应含六维：${brief.text.slice(0, 120)}`)
  const claimed = env.lib.claim('sess-NEW')
  assert(claimed, '应能领到卡')
  env.cleanup()
  return `新建「${made.name}」→ 未绑定可领；brief ${brief.chars} 字含六维（warmth:50）`
})

await check('C6', '已绑定的卡不会再被领走', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const first = env.lib.claim('sess-A')
  const freeIds = env.lib.freeCards().map((c) => c.id)
  assert(!freeIds.includes(first.id), '已绑定的卡不应出现在可用列表')
  const others = ['sess-B', 'sess-C'].map((s) => env.lib.claim(s))
  assert(others.every((c) => c && c.id !== first.id), '后续会话不能拿到已绑定的卡')
  env.cleanup()
  return `sess-A 的卡（${first.name}）不再出现在可用列表`
})

await check('C7', '解绑后卡可被重新领取（维护路径）', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const a = env.lib.claim('sess-A')
  const rel = env.lib.release(a.id)
  eq(rel.ok, true, '解绑应成功')
  eq(env.lib.forSession('sess-A'), null, '解绑后会话不再绑卡')
  const b = env.lib.claim('sess-B')
  eq(b.id, a.id, '解绑的卡应可被下一个会话领走')
  env.cleanup()
  return `解绑「${a.name}」→ 被 sess-B 领走`
})

await check('C8', '注册表损坏时报错，不静默重置', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  fs.writeFileSync(env.lib.registryPath, '{ 这不是 JSON')
  let threw = null
  try {
    env.lib.stats()
  } catch (error) {
    threw = error
  }
  assert(threw, '损坏时应抛错')
  assert(/注册表损坏/.test(threw.message), `错误信息应说明损坏：${threw.message}`)
  env.cleanup()
  return '抛出「注册表损坏」，不会把绑定关系清零'
})

await check('C10', '指定 cardId 领卡：只领那一张，且已绑定则返回 null', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const all = env.lib.list()
  const target = all[1]
  const claimed = env.lib.claim('sess-T', { cardId: target.id })
  assert(claimed, '应能领到指定卡')
  eq(claimed.id, target.id, '必须是指定的那张')
  const again = env.lib.claim('sess-OTHER', { cardId: target.id })
  eq(again, null, '已被领走的卡不能再给别的会话')
  const other = env.lib.claim('sess-OTHER', { cardId: all[0].id })
  assert(other && other.id === all[0].id, '换一张指定的应能成功')
  env.cleanup()
  return `sess-T → ${claimed.name}；再要同一张 → null`
})

await check('C11', '删一张卡不会波及其它卡（防止误删整个 cards 目录）', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const before = env.lib.list()
  eq(before.length, 3, '起始 3 张')
  const victim = before[0]
  const r = env.lib.remove(victim.id)
  eq(r.ok, true, '删除应成功')
  const after = env.lib.list()
  eq(after.length, 2, '删后应剩 2 张')
  const mdCount = fs.readdirSync(env.lib.cardsDir).filter((f2) => f2.endsWith('.md')).length
  eq(mdCount, 2, `卡文件数应为 2，实际 ${mdCount}（若为 0 说明误删了整个目录）`)
  for (const c of after) {
    assert(fs.existsSync(path.join(env.lib.cardsDir, c.id + '.md')), `${c.name} 的卡文件不见了`)
  }
  env.cleanup()
  return `3 → 2；剩余 2 个卡文件都在`
})

await check('C12', '已绑定的卡拒绝删除', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const card = env.lib.claim('sess-X')
  const r = env.lib.remove(card.id)
  eq(r.ok, false, '应拒绝删除')
  eq(r.reason, 'bound', '原因应为 bound')
  eq(env.lib.list().length, 3, '卡数不变')
  env.cleanup()
  return '绑定中的卡被拒绝删除（reason=bound）'
})

await check('C13', '解绑粘住：同会话不再被自动领回，别的会话仍可领，attach 可解除', async () => {
  const env = fresh()
  env.lib.seedFrom({ dir: seedDir })
  const id = env.lib.list()[0].id
  eq(env.lib.claim('sess-A', { cardId: id })?.name, '小樱', '首次应领到')
  eq(env.lib.release(id).ok, true, '解绑应成功')
  eq(env.lib.claim('sess-A', { cardId: id }), null, '同会话不应再领回')
  eq(env.lib.claim('sess-B', { cardId: id })?.name, '小樱', '别的会话仍可领')
  env.lib.release(id)
  eq(env.lib.attach(id).ok, true, 'attach 应成功')
  eq(env.lib.claim('sess-A', { cardId: id })?.name, '小樱', '解除后同会话可再领')
  env.cleanup()
  return 'sess-A 解绑后拒领 / sess-B 可领 / attach 后恢复'
})

await check('C9', '解析三张真实卡：六维与规则都能抽到', async () => {
  const files = fs.readdirSync(seedDir).filter((f) => f.endsWith('.md'))
  const detail = []
  for (const f of files) {
    const card = parseCard(fs.readFileSync(path.join(seedDir, f), 'utf8'))
    const brief = renderCardBrief(card, { maxChars: 1400 })
    assert(card.name, `${f} 应有名字`)
    eq(Object.keys(card.traits).length, 6, `${f} 应有 6 个维度`)
    assert(card.rules.length >= 4, `${f} 应有至少 4 条行为规则（实际 ${card.rules.length}）`)
    assert(brief.chars > 200 && brief.chars <= 1400, `${f} brief 字数异常：${brief.chars}`)
    detail.push(`${card.name}(${brief.chars}字/${card.rules.length}条)`)
  }
  return detail.join('、')
})

await check('C14', '卡列表统计：记忆条数与最后活动时间', async () => {
  const env = fresh()
  const made = env.lib.create({ markdown: '# 测试卡\n\n## 一句话性格\n- 安静' })
  const s0 = env.lib.cardStats()
  eq(s0[made.id].memoryCount, 0, '无库时应为 0')
  assert(s0[made.id].lastActivityAt, '应有最后活动时间')
  const cardDb = path.join(env.root, 'cards', made.id, 'data', 'mind.db')
  fs.mkdirSync(path.dirname(cardDb), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(cardDb)
  db.exec('CREATE TABLE memories(id TEXT PRIMARY KEY, gist TEXT)')
  db.prepare('INSERT INTO memories(id, gist) VALUES(?,?)').run('m1', 'a')
  db.prepare('INSERT INTO memories(id, gist) VALUES(?,?)').run('m2', 'b')
  db.close()
  eq(env.lib.cardStats()[made.id].memoryCount, 2, '应统计到 2 条')
  env.cleanup()
  return '0 条 → 2 条'
})

await check('C15', '待删清单：purge 清理已解除的卡，跳过仍绑定的卡', async () => {
  const env = fresh()
  const a = env.lib.create({ markdown: '# 待删甲\n\n## 一句话性格\n- 静' })
  const b = env.lib.create({ markdown: '# 待删乙\n\n## 一句话性格\n- 静' })
  fs.mkdirSync(path.join(env.root, 'cards', a.id), { recursive: true })
  fs.mkdirSync(path.join(env.root, 'cards', b.id), { recursive: true })
  env.lib.markForDeletion(a.id)
  env.lib.markForDeletion(b.id)
  eq(Object.keys(env.lib.pendingDeletes()).length, 2, '两张都应挂账')
  // b 被某个会话领走：purge 不得删它（直接改注册表，模拟 claim 的结果）
  const regFile = path.join(env.root, 'cards.json')
  const reg = JSON.parse(fs.readFileSync(regFile, 'utf8'))
  reg.cards.find((c) => c.id === b.id).sessionId = 'sess-bound-test'
  fs.writeFileSync(regFile, JSON.stringify(reg, null, 2) + '\n')
  const purged = env.lib.purgePendingDeletes()
  eq(purged.removed, 1, '只应清理甲')
  assert(purged.kept.includes(b.id), `应跳过绑定中的乙：${JSON.stringify(purged.kept)}`)
  assert(!fs.existsSync(path.join(env.root, 'cards', a.id)), '甲目录应已删除')
  assert(fs.existsSync(path.join(env.root, 'cards', b.id)), '乙目录应保留')
  const left = env.lib.pendingDeletes()
  eq(Object.keys(left).length, 1, '只剩乙还挂账')
  assert(left[b.id], '乙仍应在待删清单里（下次再试）')
  env.cleanup()
  return `removed ${purged.removed} / kept ${purged.kept.length}`
})

await check('C16', '取消待删标记', async () => {
  const env = fresh()
  const made = env.lib.create({ markdown: '# 取消卡\n\n## 一句话性格\n- 静' })
  env.lib.markForDeletion(made.id)
  assert(env.lib.pendingDeletes()[made.id], '应已挂账')
  eq(env.lib.cancelPendingDelete(made.id).ok, true, '取消应成功')
  assert(!env.lib.pendingDeletes()[made.id], '不应再挂账')
  eq(env.lib.cancelPendingDelete(made.id).ok, false, '重复取消应 no-op')
  env.cleanup()
  return '挂账 → 取消'
})

await check('CARDS-R2', '旧卡迁移三段：幂等、不动原有字段', async () => {
  const old = '# 旧卡 · 人物卡\n\n## 1. 身份卡\n\n| 项 | 值 |\n|---|---|\n| 名字 | 旧卡 |\n\n## 3. 性格\n\n**一句话**：安静\n'
  const r1 = migrateCardSections(old)
  assert(r1.changed, '应补三段')
  assert(r1.added.join(',') === '反应表,示例对话,世界与场景', '补哪三段')
  const r2 = migrateCardSections(r1.markdown)
  assert(!r2.changed, '再跑应幂等')
  const before = parseCard(old)
  const after = parseCard(r1.markdown)
  eq(after.name, before.name, '名字不变')
  eq(after.oneLine, before.oneLine, '一句话不变')
  eq((after.reactions ?? []).length, 0, '脚手架不产生假反应')
  return '迁移幂等'
})

const summary = { total: rows.length, pass: rows.filter((r) => r.status === 'pass').length, fail: rows.filter((r) => r.status === 'fail').length }
console.log('# 人物卡库验收')
console.log('')
console.log('| 项 | 内容 | 结果 | 说明 |')
console.log('|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.id} | ${r.name} | ${r.status === 'pass' ? '✅ pass' : '❌ fail'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 170)} |`)
}
console.log('')
console.log(`合计 ${summary.total} 项：pass ${summary.pass} / fail ${summary.fail}`)

try {
  fs.mkdirSync(path.join(here, 'out'), { recursive: true })
  fs.writeFileSync(path.join(here, 'out', 'cards.json'), JSON.stringify({ summary, rows }, null, 2))
} catch {
  /* ignore */
}
process.exit(summary.fail > 0 ? 1 : 0)


