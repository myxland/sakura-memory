/** 持锁子进程（用例 7 用）：拿到写权后挂住，直到被终止。 */
import { createMind } from '../../../lib/api.js'

const dataDir = process.argv[2]
const keystore = process.argv[3]
const mind = createMind({ dataDir, keystore, coreId: 'holder', tz: 'Asia/Hong_Kong' })
console.log(`READY ${mind.lock.mode} epoch=${mind.lock.mode === 'write' ? 'held' : 'none'}`)
setInterval(() => {}, 1000)
