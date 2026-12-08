#!/usr/bin/env node
/** v70 自定义表情包：保存/列表/读取。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { savePack, listPacks, loadPack } from '../../lib/self/emoji-packs.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep-'))
let pass = 0; let fail = 0
const assert = (c, m) => { if (!c) throw new Error(m) }
// 1x1 PNG
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z4ZkAAAAASUVORK5CYII='
try {
  const r = savePack({ dir, id: 'my-pack', images: { happy: png, sad: png }, name: '测试包' })
  assert(r.ok, JSON.stringify(r))
  const packs = listPacks({ dir })
  assert(packs.length === 1 && packs[0].id === 'my-pack', JSON.stringify(packs))
  const loaded = loadPack({ dir, id: 'my-pack' })
  assert(loaded.ok && loaded.images.happy?.startsWith('data:image/png'), 'load')
  assert(!savePack({ dir, id: '../x', images: { happy: png } }).ok, 'bad id')
  pass += 1; console.log('- ✅ PACK-1 自定义表情包')
} catch (e) { fail += 1; console.log('- ❌ PACK-1：' + e.message) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
