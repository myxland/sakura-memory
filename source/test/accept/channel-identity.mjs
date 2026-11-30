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
  resolveChannelIdentity,
  resolveInboundIdentity,
  normalizeSenderRef,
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
  const items = linker.forPerson(personA)
  assert(items.length === 2, JSON.stringify(items))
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
  assert(open.length === 1, JSON.stringify(open))
  assert(open[0].channel === 'qq' && open[0].senderId === '10001' && open[0].existingPersonId === personA && open[0].requestedPersonId === personB, JSON.stringify(open[0]))
})

check('ID-5 冲突显式 reassign', () => {
  const open = linker.conflicts({ status: 'open' })
  assert(open.length === 1, JSON.stringify(open))
  const r = linker.resolveConflict({ id: open[0].id, action: 'reassign' })
  assert(r.ok && r.status === 'resolved' && r.personId === personB, JSON.stringify(r))
  const q = linker.resolve({ channel: 'qq', senderId: '10001' })
  assert(q.ok && q.personId === personB, JSON.stringify(q))
  assert(linker.conflicts({ status: 'open' }).length === 0, 'no open conflicts')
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
  assert(all.some((x) => x.id === c.conflict.id && x.status === 'dismissed' && x.resolution === 'kept_current'), JSON.stringify(all))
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
  assert(linker.forPerson(c).length === 0, 'from empty')
  const items = linker.forPerson(d)
  assert(items.length === 3, JSON.stringify(items))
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
  assert(resolved.some((x) => x.id === c.conflict.id && x.resolution === 'person_merged'), JSON.stringify(resolved))
})

check('ID-13 解绑同时关闭该 sender 的 open 冲突', () => {
  const i = mk('测试壬')
  const j = mk('测试癸')
  assert(linker.bind({ personId: i, channel: 'qq', senderId: '10040' }).ok, 'i qq')
  const c = linker.bind({ personId: j, channel: 'qq', senderId: '10040' })
  assert(!c.ok && c.reason === 'already_linked', JSON.stringify(c))
  const u = linker.unlink({ channel: 'qq', senderId: '10040' })
  assert(u.ok && u.removed === true && u.conflictsClosed === 1, JSON.stringify(u))
  assert(linker.conflicts({ status: 'open' }).length === 0, 'no open conflicts')
  const all = linker.conflicts({ status: null })
  assert(all.some((x) => x.id === c.conflict.id && x.status === 'dismissed' && x.resolution === 'unlinked'), JSON.stringify(all))
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
m.close?.()
fs.rmSync(root, { recursive: true, force: true })
process.exit(fail ? 1 : 0)
