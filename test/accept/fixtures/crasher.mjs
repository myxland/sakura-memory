/**
 * 崩溃注入夹具（§16.5-4 / 9a 用）。
 *
 * 用法：node crasher.mjs <mode> <dataDir> <keystore> [text]
 *   after-payload-before-op      写正文载荷后立刻硬崩（持久队列尚未落盘）
 *   after-op-before-event        pending 台账落盘后立刻硬崩（L-Sem 已提交、事件缺失）
 *   after-event-before-projection 事件追加后立刻硬崩（投影尚未提交）
 *
 * 用 SIGKILL（Windows 上等价于立即终止），不执行任何清理，模拟真实断电式中断。
 */

import { writePayload } from '../../../lib/crypto/payload.js'
import { getKek, getDigestKey } from '../../../lib/crypto/keys.js'
import { prepareWrite, commitWrite } from '../../../lib/self/capture.js'
import { openAndMigrate, closeDatabase } from '../../../lib/db/db.js'
import { layout, ensureLayout } from '../../../lib/sys/paths.js'

const mode = process.argv[2]
const dataDir = process.argv[3]
const keystore = process.argv[4]
const text = process.argv[5] ?? '崩溃注入用的一句话'

const L = ensureLayout(dataDir)
const kek = getKek({ ksDir: keystore })
const digestKey = getDigestKey({ ksDir: keystore })
const db = openAndMigrate({ file: L.db })

function hardKill(reason) {
  console.log(`KILLING ${reason}`)
  process.kill(process.pid, 'SIGKILL')
  // 兜底（部分平台 SIGKILL 不生效）
  setTimeout(() => process.exit(137), 50)
}

if (mode === 'after-payload-before-op') {
  const w = writePayload({ dataDir, text, sensitivity: 'personal', kek, digestKey })
  console.log(`PAYLOAD ${w.payload_ref}`)
  hardKill('after-payload-before-op')
} else if (mode === 'after-op-before-event') {
  const p = prepareWrite({
    dataDir,
    db,
    kek,
    digestKey,
    input: { type: 'utterance', text, sensitivity: 'personal', source: 'agent' },
  })
  if (!p.ok) {
    console.error(`PREPARE_FAILED ${p.error}`)
    process.exit(2)
  }
  console.log(`OP ${p.token.opId} PAYLOAD ${p.token.payloadRef}`)
  hardKill('after-op-before-event')
} else if (mode === 'after-event-before-projection') {
  const p = prepareWrite({
    dataDir,
    db,
    kek,
    digestKey,
    input: { type: 'utterance', text, sensitivity: 'personal', source: 'agent' },
  })
  if (!p.ok) {
    console.error(`PREPARE_FAILED ${p.error}`)
    process.exit(2)
  }
  const c = commitWrite({ dataDir, db, token: p.token })
  if (!c.ok) {
    console.error(`COMMIT_FAILED ${c.error}`)
    process.exit(2)
  }
  console.log(`EVENT ${c.event.event_id} SEQ ${c.event.sequence}`)
  hardKill('after-event-before-projection')
} else {
  console.error(`未知 mode: ${mode}`)
  process.exit(2)
}

closeDatabase(db)
