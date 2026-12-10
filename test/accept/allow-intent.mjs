#!/usr/bin/env node
/** 自然语言加白名单：私聊/群聊解析、同名歧义、去重。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { setChannelConfig, getChannelConfig } from '../../lib/channels/policy.js'
import { parseAllowIntent, handleAllowIntent } from '../../lib/channels/allow-intent.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'allow-'))
const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
let pass = 0; let fail = 0
const assert = (c, msg) => { if (!c) throw new Error(msg) }
try {
  setChannelConfig(m.db, { channels: { qq: { enabled: true, baseUrl: 'http://napcat.test', napcatToken: 't' } } })
  const fake = async (url) => ({
    ok: true,
    json: async () => String(url).includes('get_group_list')
      ? { data: [{ group_id: 700583832, group_name: '大肥鱼群' }, { group_id: 2, group_name: '另一个群' }] }
      : { data: [{ user_id: 35566392, nickname: '阿明', remark: '' }, { user_id: 2, nickname: '小美', remark: '' }] },
  })
  assert(parseAllowIntent('今天好累') === null, '普通聊天不触发')
  const p = await handleAllowIntent({ db: m.db, text: '以后你和阿明联系', fetchImpl: fake })
  assert(p.ok && p.conversationId === 'private:35566392', JSON.stringify(p))
  const g = await handleAllowIntent({ db: m.db, text: '你进大肥鱼群', fetchImpl: fake })
  assert(g.ok && g.conversationId === 'group:700583832', JSON.stringify(g))
  const cfg = getChannelConfig(m.db).channels.qq
  assert(cfg.allowlist.includes('private:35566392') && cfg.allowlist.includes('group:700583832'), JSON.stringify(cfg.allowlist))
  const again = await handleAllowIntent({ db: m.db, text: '你和阿明联系', fetchImpl: fake })
  assert(again.ok && again.allowlist.filter((x) => x === 'private:35566392').length === 1, JSON.stringify(again.allowlist))
  pass += 1; console.log('- ✅ ALLOW-INTENT-1 私聊/群聊/去重')
} catch (e) { fail += 1; console.log('- ❌ ALLOW-INTENT-1：' + e.message) } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
