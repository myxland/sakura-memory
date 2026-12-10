#!/usr/bin/env node
/** NapCat 原生入站：回环、token、只收消息；不依赖 DSH Web token。 */
import fs from 'node:fs'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { startNapcatIngress } from '../../lib/channels/napcat-ingress.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ingress-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let ing = null
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  let seen = null
  ing = await startNapcatIngress({ dataDir: m.dataDir, db: m.db, port: 0, configProvider: () => ({ enabled: true, allowlist: ['private:35566392'] }), onInbound: (n, r) => { seen = { n, r } } })
  assert(ing.ok && ing.url.startsWith('http://127.0.0.1:'), JSON.stringify(ing))
  const bad = await fetch(ing.url, { method: 'POST', headers: { 'x-dsh-token': 'bad' }, body: '{}' })
  assert(bad.status === 403, 'bad token')
  const event = { post_type: 'message', message_type: 'private', user_id: 35566392, raw_message: '收到', sender: { nickname: '测试好友' }, message_id: 123 }
  const ok = await fetch(ing.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-token': ing.token }, body: JSON.stringify(event) })
  const body = await ok.json()
  assert(ok.status === 200 && body.ok === true, JSON.stringify(body))
  const event2 = { post_type: 'message', message_type: 'private', user_id: 35566392, raw_message: '签名收到', sender: { nickname: '测试好友' }, message_id: 124 }
  const body2 = JSON.stringify(event2)
  const sig = 'sha1=' + crypto.createHmac('sha1', ing.token).update(body2).digest('hex')
  const signed = await fetch(ing.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': sig }, body: body2 })
  assert(signed.status === 200, 'signature accepted')
  const groupEvent = { post_type: 'message', message_type: 'group', group_id: 700583832, user_id: 10814018, raw_message: '群消息', sender: { nickname: '群友' }, message_id: 125 }
  const groupBody = JSON.stringify(groupEvent)
  const groupSig = 'sha1=' + crypto.createHmac('sha1', ing.token).update(groupBody).digest('hex')
  const group = await fetch(ing.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': groupSig }, body: groupBody })
  const groupJson = await group.json()
  assert(group.status === 200 && groupJson.ignored === 'not_allowlisted', JSON.stringify(groupJson))
  assert(!m.db.prepare("SELECT 1 FROM channels_inbox WHERE conversation_id='group:700583832'").get(), '群消息不应入站')
  assert(seen?.n?.conversationId === 'private:35566392' && seen?.r?.ok === true, 'onInbound 未触发')
  const row = m.db.prepare("SELECT conversation_id, text, sender_id FROM channels_inbox WHERE channel='qq' ORDER BY at DESC").get()
  assert(row?.conversation_id === 'private:35566392' && row.text === '签名收到' && row.sender_id === '35566392', JSON.stringify(row))
  pass += 1; console.log('- ✅ NAPCAT-INGRESS-1 回环/token+签名/入站')
} catch (e) { fail += 1; console.log('- ❌ NAPCAT-INGRESS-1：' + e.message) } finally { try { await ing?.stop?.() } catch { /* ignore */ }; m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
