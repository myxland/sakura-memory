#!/usr/bin/env node
/** v42 多通道身份合并：显式绑定 / 查询 / 冲突 / 合并；只用假账号。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { resolvePerson, mergePersons } from '../../lib/self/persons.js'
import {
  createIdentityLinker,
  bindChannelIdentity,
  bindChannelIdentities,
  resolveChannelIdentity,
  resolveInboundIdentity,
  listChannelIdentities,
  listIdentityConflicts,
  unlinkChannelIdentity,
  normalizeSenderRef,
  MAX_BATCH_IDENTITIES,
} from '../../lib/channels/identity-linker.js'

let pass = 0
let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const FIXED_NOW = Date.parse('2026-11-30T12:00:00+08:00')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'identity-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })

const mk = (name) => {
  const r = resolvePerson(m.db, name, { create: true })
  assert(r.ok && r.id, name + ': ' + JSON.stringify(r))
  return r.id
}

const personA = mk('测试甲')
const personB = mk('测试乙')
const linker = createIdentityLinker({ db: m.db, now: () => FIXED_NOW })

check('ID-1 显式绑定 + 查询', () => {
  const r = linker.bind({ personId: personA, channel: 'qq', senderId: '10001', senderName: '甲QQ' })
  assert(r.ok && r.created === true && r.personId === personA, JSON.stringify(r))
  const q = linker.resolve({ channel: 'qq', senderId: '10001' })
  assert(q.ok && q.personId === personA && q.senderName === '甲QQ', JSON.stringify(q))
  assert(q.merged === false && q.canonicalPersonId === personA, JSON.stringify(q))
  const q2 = resolveChannelIdentity(m.db, { channel: 'QQ', senderId: ' 10001 ' })
  assert(q2.ok && q2.personId === personA, JSON.stringify(q2))
})

check('ID-2 同人多通道合并到同一 personId', () => {
  const r = linker.bind({ personId: personA, channel: 'wechat', senderId: 'wxid_test_a', senderName: '甲微信' })
  assert(r.ok && r.created, JSON.stringify(r))
  const listed = linker.forPerson(personA)
  assert(listed.ok && listed.count === 2 && listed.total === 2, JSON.stringify(listed))
  const items = listed.items
  assert(items.some((x) => x.channel === 'qq' && x.senderId === '10001'), JSON.stringify(items))
  assert(items.some((x) => x.channel === 'wechat' && x.senderId === 'wxid_test_a'), JSON.stringify(items))
  assert(items.every((x) => x.personId === personA && x.createdAt === '2026-11-30T04:00:00.000Z'), JSON.stringify(items))
})

check('ID-3 重复绑定幂等 + 昵称更新', () => {
  const same = linker.bind({ personId: personA, channel: 'qq', senderId: '10001' })
  assert(same.ok && same.duplicate === true && same.created === false && same.nameUpdated === false, JSON.stringify(same))
  const renamed = linker.bind({ personId: personA, channel: 'qq', senderId: '10001', senderName: '甲QQ新' })
  assert(renamed.ok && renamed.duplicate === true && renamed.nameUpdated === true, JSON.stringify(renamed))
  const q = linker.resolve({ channel: 'qq', senderId: '10001' })
  assert(q.senderName === '甲QQ新', JSON.stringify(q))
})

check('ID-4 改绑冲突：默认不覆盖、留冲突记录', () => {
  const c = linker.bind({ personId: personB, channel: 'qq', senderId: '10001', senderName: '乙QQ' })
  assert(!c.ok && c.reason === 'already_linked', JSON.stringify(c))
  assert(c.existingPersonId === personA && c.personId === personB, JSON.stringify(c))
  assert(c.conflict && c.conflict.status === 'open', JSON.stringify(c.conflict))
  const q = linker.resolve({ channel: 'qq', senderId: '10001' })
  assert(q.ok && q.personId === personA, 'binding must stay on A: ' + JSON.stringify(q))
  const open = linker.conflicts({ status: 'open' })
  assert(open.ok && open.count === 1 && open.total === 1 && open.open === 1, JSON.stringify(open))
  const conflict = open.items[0]
  assert(conflict.channel === 'qq' && conflict.senderId === '10001' && conflict.existingPersonId === personA && conflict.requestedPersonId === personB, JSON.stringify(conflict))
})

check('ID-5 冲突显式 reassign', () => {
  const open = linker.conflicts({ status: 'open' })
  assert(open.ok && open.count === 1, JSON.stringify(open))
  const r = linker.resolveConflict({ id: open.items[0].id, action: 'reassign' })
  assert(r.ok && r.status === 'resolved' && r.personId === personB, JSON.stringify(r))
  const q = linker.resolve({ channel: 'qq', senderId: '10001' })
  assert(q.ok && q.personId === personB, JSON.stringify(q))
  assert(linker.conflicts({ status: 'open' }).count === 0, 'no open conflicts')
})

check('ID-6 冲突显式 dismiss：保留当前绑定', () => {
  const seed = linker.bind({ personId: personB, channel: 'wechat', senderId: 'wxid_test_b', senderName: '乙微信' })
  assert(seed.ok && seed.created, JSON.stringify(seed))
  const c = linker.bind({ personId: personA, channel: 'wechat', senderId: 'wxid_test_b' })
  assert(!c.ok && c.reason === 'already_linked' && c.conflict, JSON.stringify(c))
  const r = linker.resolveConflict({ id: c.conflict.id, action: 'dismiss' })
  assert(r.ok && r.status === 'dismissed', JSON.stringify(r))
  const q = linker.resolve({ channel: 'wechat', senderId: 'wxid_test_b' })
  assert(q.ok && q.personId === personB, JSON.stringify(q))
  const all = linker.conflicts({ status: null })
  assert(all.ok && all.status === 'all' && all.items.some((x) => x.id === c.conflict.id && x.status === 'dismissed' && x.resolution === 'kept_current'), JSON.stringify(all))
  assert(linker.resolveConflict({ id: c.conflict.id, action: 'reassign' }).reason === 'conflict_not_open', 'closed conflict')
})

check('ID-7 参数与人物校验', () => {
  assert(bindChannelIdentity(m.db, { personId: personA, channel: '', senderId: 'x' }).reason === 'missing_channel', 'missing channel')
  assert(bindChannelIdentity(m.db, { personId: personA, channel: 'qq', senderId: '' }).reason === 'missing_sender', 'missing sender')
  assert(bindChannelIdentity(m.db, { personId: personA, channel: 'bad channel', senderId: 'x' }).reason === 'bad_channel', 'bad channel')
  assert(bindChannelIdentity(m.db, { channel: 'qq', senderId: 'x' }).reason === 'missing_person', 'missing person')
  assert(bindChannelIdentity(m.db, { personId: 'person_missing', channel: 'qq', senderId: 'x' }).reason === 'person_not_found', 'unknown person')
  assert(resolveChannelIdentity(m.db, { channel: 'qq', senderId: 'nope' }).reason === 'not_linked', 'not linked')
  assert(resolveInboundIdentity(m.db, {}).reason === 'bad_event', 'bad event')
  const ref = normalizeSenderRef('qq:10001')
  assert(ref.ok && ref.channel === 'qq' && ref.senderId === '10001', JSON.stringify(ref))
  assert(normalizeSenderRef('bad').reason === 'bad_sender_ref', 'bad ref')
})

check('ID-8 入站事件解析到 personId', () => {
  const r = resolveInboundIdentity(m.db, { channel: 'qq', sender: { id: '10001', name: '乙QQ' }, text: '在吗' })
  assert(r.ok && r.personId === personB, JSON.stringify(r))
  const w = resolveInboundIdentity(m.db, { channel: 'wechat', sender: { id: 'wxid_test_b' } })
  assert(w.ok && w.personId === personB, JSON.stringify(w))
})

check('ID-9 解绑后不再解析', () => {
  const u = linker.unlink({ channel: 'wechat', senderId: 'wxid_test_a' })
  assert(u.ok && u.removed === true, JSON.stringify(u))
  assert(linker.resolve({ channel: 'wechat', senderId: 'wxid_test_a' }).reason === 'not_linked', 'unlinked')
  assert(linker.unlink({ channel: 'wechat', senderId: 'wxid_test_a' }).removed === false, 'idempotent unlink')
})

check('ID-10 mergeChannelIdentities 搬运绑定', () => {
  const c = mk('测试丙')
  const d = mk('测试丁')
  assert(linker.bind({ personId: c, channel: 'qq', senderId: '10010' }).ok, 'c qq')
  assert(linker.bind({ personId: c, channel: 'wechat', senderId: 'wxid_test_c' }).ok, 'c wx')
  assert(linker.bind({ personId: d, channel: 'qq', senderId: '10011' }).ok, 'd qq')
  const r = linker.merge({ fromPersonId: c, toPersonId: d })
  assert(r.ok && r.moved === 2, JSON.stringify(r))
  assert(linker.forPerson(c).count === 0, 'from empty')
  const items = linker.forPerson(d)
  assert(items.ok && items.count === 3 && items.total === 3, JSON.stringify(items))
  assert(linker.merge({ fromPersonId: d, toPersonId: d }).reason === 'same_person', 'same person')
})

check('ID-11 mergePersons 后可搬绑定；旧 personId 拒绝新绑定', () => {
  const e = mk('测试戊')
  const f = mk('测试己')
  assert(linker.bind({ personId: e, channel: 'qq', senderId: '10020' }).ok, 'e qq')
  const merged = mergePersons(m.db, '测试戊', '测试己')
  assert(merged.ok, JSON.stringify(merged))
  const r = linker.merge({ fromPersonId: e, toPersonId: f })
  assert(r.ok && r.moved === 1, JSON.stringify(r))
  assert(linker.resolve({ channel: 'qq', senderId: '10020' }).personId === f, 'moved to canonical')
  const bindOld = linker.bind({ personId: e, channel: 'qq', senderId: '10021' })
  assert(!bindOld.ok && bindOld.reason === 'person_merged', JSON.stringify(bindOld))
  assert(bindOld.canonicalPersonId === f, JSON.stringify(bindOld))
})

check('ID-12 人物合并时冲突自动收敛', () => {
  const g = mk('测试庚')
  const h = mk('测试辛')
  assert(linker.bind({ personId: g, channel: 'qq', senderId: '10030' }).ok, 'g qq')
  const c = linker.bind({ personId: h, channel: 'qq', senderId: '10030' })
  assert(!c.ok && c.reason === 'already_linked' && c.conflict.status === 'open', JSON.stringify(c))
  const merged = mergePersons(m.db, '测试庚', '测试辛')
  assert(merged.ok, JSON.stringify(merged))
  const r = linker.merge({ fromPersonId: g, toPersonId: h })
  assert(r.ok && r.moved === 1, JSON.stringify(r))
  const q = linker.resolve({ channel: 'qq', senderId: '10030' })
  assert(q.ok && q.personId === h, JSON.stringify(q))
  const resolved = linker.conflicts({ status: 'resolved' })
  assert(resolved.ok && resolved.items.some((x) => x.id === c.conflict.id && x.resolution === 'person_merged'), JSON.stringify(resolved))
})

check('ID-13 解绑同时关闭该 sender 的 open 冲突', () => {
  const i = mk('测试壬')
  const j = mk('测试癸')
  assert(linker.bind({ personId: i, channel: 'qq', senderId: '10040' }).ok, 'i qq')
  const c = linker.bind({ personId: j, channel: 'qq', senderId: '10040' })
  assert(!c.ok && c.reason === 'already_linked', JSON.stringify(c))
  const u = linker.unlink({ channel: 'qq', senderId: '10040' })
  assert(u.ok && u.removed === true && u.conflictsClosed === 1 && u.personId === i && u.item, JSON.stringify(u))
  assert(linker.conflicts({ status: 'open' }).count === 0, 'no open conflicts')
  const all = linker.conflicts({ status: null })
  assert(all.items.some((x) => x.id === c.conflict.id && x.status === 'dismissed' && x.resolution === 'unlinked'), JSON.stringify(all))
})

check('ID-14 稳定返回结构：bind/resolve/list/unlink/conflicts/batch 成功失败同键', () => {
  const keys = (o) => Object.keys(o).sort().join(',')
  const p = mk('测试键')
  const okBind = linker.bind({ personId: p, channel: 'qq', senderId: '20001' })
  const badBind = linker.bind({ personId: p, channel: 'bad channel', senderId: '20001' })
  assert(okBind.ok && !badBind.ok && keys(okBind) === keys(badBind), JSON.stringify({ ok: keys(okBind), bad: keys(badBind) }))
  const okResolve = linker.resolve({ channel: 'qq', senderId: '20001' })
  const badResolve = linker.resolve({ channel: 'qq', senderId: 'nope' })
  assert(okResolve.ok && !badResolve.ok && keys(okResolve) === keys(badResolve), JSON.stringify({ ok: keys(okResolve), bad: keys(badResolve) }))
  const okList = linker.list({ personId: p })
  const badList = linker.list({ channel: 'bad channel' })
  assert(okList.ok && !badList.ok && keys(okList) === keys(badList), JSON.stringify({ ok: keys(okList), bad: keys(badList) }))
  const okUnlink = linker.unlink({ channel: 'qq', senderId: '20001' })
  const badUnlink = linker.unlink({ channel: 'qq', senderId: '' })
  assert(okUnlink.ok && okUnlink.removed && !badUnlink.ok && keys(okUnlink) === keys(badUnlink), JSON.stringify({ ok: keys(okUnlink), bad: keys(badUnlink) }))
  const okConf = linker.conflicts({ status: 'all' })
  const badConf = linker.conflicts({ status: 'weird' })
  assert(okConf.ok && !badConf.ok && keys(okConf) === keys(badConf), JSON.stringify({ ok: keys(okConf), bad: keys(badConf) }))
  const okBatch = linker.bindMany({ personId: p, bindings: ['qq:20002'] })
  const badBatch = linker.bindMany({ personId: p, bindings: [] })
  assert(okBatch.ok && badBatch.reason === 'no_bindings' && keys(okBatch) === keys(badBatch), JSON.stringify({ ok: keys(okBatch), bad: keys(badBatch) }))
})

check('ID-15 批量绑定：多通道一次绑定、逐条结果与计数', () => {
  const p = mk('测试批')
  const r = linker.bindMany({
    personId: p,
    bindings: [
      'qq:30001',
      { channel: 'wechat', senderId: 'wxid_batch_1', senderName: '批微信' },
      { channel: 'bili', senderId: 'BILI:9' },
    ],
  })
  assert(r.ok && r.reason === null && r.partial === false, JSON.stringify(r))
  assert(r.total === 3 && r.bound === 3 && r.created === 3 && r.failed === 0, JSON.stringify(r))
  assert(r.canonicalPersonId === p && r.items.length === 3 && r.results.length === 3, JSON.stringify({ canonical: r.canonicalPersonId, items: r.items.length, results: r.results.length }))
  assert(r.results.every((x) => x.ok) && r.items.every((x) => x.personId === p), JSON.stringify(r.results))
  const listed = linker.forPerson(p)
  assert(listed.ok && listed.count === 3, JSON.stringify(listed))
  const idem = linker.bindMany({ personId: p, bindings: ['qq:30001', 'qq:30001'] })
  assert(idem.ok && idem.total === 2 && idem.created === 0 && idem.duplicates === 2 && idem.bound === 2, JSON.stringify(idem))
  assert(idem.items.length === 1, 'items 按 channel+senderId 去重: ' + JSON.stringify(idem.items))
})

check('ID-16 批量绑定部分冲突：成功项保留、冲突进 conflicts、不覆盖', () => {
  const owner = mk('测试批主')
  const other = mk('测试批客')
  assert(linker.bind({ personId: owner, channel: 'qq', senderId: '30021' }).ok, 'owner seed')
  const r = linker.bindMany({ personId: other, bindings: ['qq:30021', 'wechat:wxid_batch_other'] })
  assert(!r.ok && r.reason === 'partial' && r.partial === true, JSON.stringify(r))
  assert(r.total === 2 && r.bound === 1 && r.created === 1 && r.failed === 1, JSON.stringify(r))
  assert(r.conflicts.length === 1 && r.conflicts[0].senderId === '30021' && r.conflicts[0].status === 'open', JSON.stringify(r.conflicts))
  assert(r.results.some((x) => !x.ok && x.reason === 'already_linked'), JSON.stringify(r.results))
  assert(linker.resolve({ channel: 'qq', senderId: '30021' }).personId === owner, 'binding must stay on owner')
  assert(linker.resolve({ channel: 'wechat', senderId: 'wxid_batch_other' }).personId === other, 'ok item bound')
})

check('ID-17 批量绑定校验：bad/no/too many/person 校验/逐条非法', () => {
  const p = mk('测试批错')
  assert(linker.bindMany({ personId: p }).reason === 'bad_bindings', 'bad_bindings')
  assert(linker.bindMany({ personId: p, bindings: [] }).reason === 'no_bindings', 'no_bindings')
  const tooMany = linker.bindMany({ personId: p, bindings: new Array(MAX_BATCH_IDENTITIES + 1).fill('qq:x') })
  assert(!tooMany.ok && tooMany.reason === 'too_many_bindings' && tooMany.total === MAX_BATCH_IDENTITIES + 1, JSON.stringify(tooMany))
  assert(linker.bindMany({ personId: 'person_missing', bindings: ['qq:x'] }).reason === 'person_not_found', 'person_not_found')
  const bad = linker.bindMany({ personId: p, bindings: ['no-colon'] })
  assert(!bad.ok && bad.failed === 1 && bad.bound === 0 && bad.reason === 'bad_sender_ref', JSON.stringify(bad))
  assert(bad.results[0].reason === 'bad_sender_ref' && bad.results[0].ok === false, JSON.stringify(bad.results[0]))
  const mixed = linker.bindMany({ personId: p, bindings: ['no-colon', 'qq:30031'] })
  assert(!mixed.ok && mixed.partial === true && mixed.bound === 1 && mixed.failed === 1, JSON.stringify(mixed))
})

check('ID-18 冲突列表：过滤、open/total、limit、bad_status', () => {
  const all = linker.conflicts({ status: 'all', limit: 100 })
  assert(all.ok && all.status === 'all' && all.count === all.items.length && all.count === all.total, JSON.stringify(all))
  const open = linker.conflicts({ status: 'open', limit: 100 })
  const resolved = linker.conflicts({ status: 'resolved', limit: 100 })
  const dismissed = linker.conflicts({ status: 'dismissed', limit: 100 })
  assert(open.ok && open.total === open.items.filter((x) => x.status === 'open').length, JSON.stringify(open))
  assert(all.open === open.total, JSON.stringify({ allOpen: all.open, openTotal: open.total }))
  assert(resolved.items.every((x) => x.status === 'resolved'), JSON.stringify(resolved.items))
  assert(dismissed.items.every((x) => x.status === 'dismissed'), JSON.stringify(dismissed.items))
  const bad = linker.conflicts({ status: 'weird' })
  assert(!bad.ok && bad.reason === 'bad_status' && bad.items.length === 0 && bad.count === 0, JSON.stringify(bad))
  const limited = linker.conflicts({ status: 'all', limit: 1 })
  assert(limited.ok && limited.count === 1 && limited.limit === 1 && limited.total > 1, JSON.stringify(limited))
  const direct = listIdentityConflicts(m.db, { status: 'open' })
  assert(direct.ok && direct.items.every((x) => x.status === 'open'), JSON.stringify(direct))
})

check('ID-19 list：person/channel 过滤、limit、计数、bad_channel、空查询', () => {
  const p = mk('测试列表')
  assert(linker.bindMany({ personId: p, bindings: ['qq:40001', 'wechat:wxid_list_1'] }).ok, 'seed list')
  const byPerson = linker.list({ personId: p })
  assert(byPerson.ok && byPerson.personId === p && byPerson.count === 2 && byPerson.total === 2, JSON.stringify(byPerson))
  const byChannel = linker.list({ channel: 'qq', limit: 1 })
  assert(byChannel.ok && byChannel.channel === 'qq' && byChannel.limit === 1 && byChannel.count === 1 && byChannel.total >= 1, JSON.stringify(byChannel))
  assert(byChannel.items.every((x) => x.channel === 'qq'), JSON.stringify(byChannel.items))
  const direct = listChannelIdentities(m.db, { channel: 'QQ' })
  assert(direct.ok && direct.channel === 'qq' && direct.items.every((x) => x.channel === 'qq'), JSON.stringify(direct))
  const bad = linker.list({ channel: 'bad channel' })
  assert(!bad.ok && bad.reason === 'bad_channel' && bad.items.length === 0, JSON.stringify(bad))
  const empty = linker.list({ personId: 'person_nobody' })
  assert(empty.ok && empty.count === 0 && empty.total === 0 && empty.items.length === 0, JSON.stringify(empty))
})

check('ID-20 resolve/unlink 稳定语义：未绑定、人物缺失、幂等解绑', () => {
  const not = linker.resolve({ channel: 'qq', senderId: '49999' })
  assert(!not.ok && not.reason === 'not_linked' && not.linked === false && not.personId === null && not.item === null, JSON.stringify(not))
  const p = mk('测试删')
  assert(linker.bind({ personId: p, channel: 'qq', senderId: '40099', senderName: '待删' }).ok, 'seed')
  m.db.prepare('DELETE FROM persons WHERE id = ?').run(p)
  const missing = linker.resolve({ channel: 'qq', senderId: '40099' })
  assert(missing.ok && missing.linked === true && missing.personMissing === true, JSON.stringify(missing))
  assert(missing.personId === p && missing.canonicalPersonId === null && missing.item && missing.item.senderId === '40099', JSON.stringify(missing))
  const u = unlinkChannelIdentity(m.db, { channel: 'qq', senderId: '40099' })
  assert(u.ok && u.removed === true && u.personId === p && u.item && u.item.channel === 'qq', JSON.stringify(u))
  const again = linker.unlink({ channel: 'qq', senderId: '40099' })
  assert(again.ok && again.removed === false && again.item === null && again.personId === null, JSON.stringify(again))
  assert(linker.resolve({ channel: 'qq', senderId: '40099' }).reason === 'not_linked', 'unlinked')
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
m.close?.()
fs.rmSync(root, { recursive: true, force: true })
process.exit(fail ? 1 : 0)
