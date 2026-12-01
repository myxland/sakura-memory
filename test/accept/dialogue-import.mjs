#!/usr/bin/env node
/** v47 长对话导入。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMind } from '../../lib/api.js'
import { parseDialogue, dialogueChunks, importDialogue, nextCheckpoint, compressDialogue, layerOf } from '../../lib/import/dialogue.js'

let pass = 0; let fail = 0
const check = (name, fn) => { try { fn(); pass += 1; console.log(`- ✅ ${name}`) } catch (e) { fail += 1; console.log(`- ❌ ${name}：${e.message}`) } }
const assert = (c, m) => { if (!c) throw new Error(m) }

const sample = '**我说：** 你好\n**DeepSeek说：** 你好呀\n**我说：** 今天怎么样'

check('DLG-1 解析轮次', () => {
  const t = parseDialogue(sample)
  assert(t.length === 3 && t[0].speaker === 'user' && t[1].speaker === 'assistant', JSON.stringify(t))
})
check('DLG-2 分块/断点/压缩/分层', () => {
  const c = dialogueChunks(parseDialogue(sample), { size: 10 })
  assert(c.length >= 3, JSON.stringify(c))
  assert(nextCheckpoint(-1, c).next && !nextCheckpoint(999, c).next, 'checkpoint')
  assert(compressDialogue(parseDialogue(sample), { maxChars: 10 }).compressed, 'compress')
  assert(layerOf(0, 10) === 'archive' && layerOf(9, 10) === 'recent', 'layer')
})
check('DLG-3 写入', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dlg-'))
  const m = createMind({ dataDir: path.join(root, 'd'), keystore: path.join(root, 'k'), tz: 'Asia/Hong_Kong' })
  try {
    const r = importDialogue(m, { text: sample, sourceRef: 's1' })
    assert(r.ok && r.stored > 0, JSON.stringify(r))
    const again = importDialogue(m, { text: sample, sourceRef: 's1', startIndex: r.lastIndex })
    assert(again.ok && again.stored === 0, '断点续传应跳过已导入块：' + JSON.stringify(again))
  } finally { m.close?.(); fs.rmSync(root, { recursive: true, force: true }) }
})

console.log(`\n合计 ${pass + fail} 项：pass ${pass} / fail ${fail}`)
process.exit(fail ? 1 : 0)
