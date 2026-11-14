/** system-test 的分类逻辑抽成纯函数，供判据直接测行为（而不是读源码文本）。 */

/** 域码名单：必须与实现一致（E_DB_BUSY / E_LOCK_HELD / E_TX_BUSY_BUDGET） */
export const DOMAIN_CODES = Object.freeze(['E_DB_BUSY', 'E_LOCK_HELD', 'E_TX_BUSY_BUDGET', 'E_BACKUP_FAILED'])

const DOMAIN_RE = new RegExp(DOMAIN_CODES.join('|'))
const CONTENTION_RE = new RegExp(`${DOMAIN_CODES.join('|')}|database is locked`, 'i')

/** 把一次子进程输出归类为：域码 / 裸 busy / 无法解释 */
export function classifyContention(out) {
  const text = String(out ?? '')
  const isDomain = DOMAIN_RE.test(text)
  const isBusy = /database is locked/i.test(text)
  const isContention = CONTENTION_RE.test(text)
  return {
    domainCoded: isDomain,
    rawBusy: !isDomain && isBusy,
    unexplained: !isContention,
  }
}

/** 从 CLI 输出里取答复行；没有 reply: 行时退回首行（调用方应据此判定失败，而不是当作证据） */
export function replyOf(out, limit = 60) {
  const lines = String(out ?? '').split('\n')
  const reply = lines.find((l) => l.startsWith('reply:'))
  const chosen = reply ?? lines[0] ?? ''
  return { text: chosen.trim().slice(0, limit), isReply: chosen.startsWith('reply:') }
}
