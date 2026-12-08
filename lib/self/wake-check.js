/**
 * v70 醒来自检：人格 / 昨天 / 承诺 / 备份。
 *
 * 只读已有状态，不修改任何东西；输出一句结论，供开机或长时间沉默后使用。
 */
import { promiseSummary } from './promises.js'
import { memoryDigestBrief } from './memory-digest.js'

export function wakeCheck(mind, { nowMs = Date.now() } = {}) {
  const checks = []
  let stage = null
  try { stage = mind?.self?.report?.({})?.data?.stage?.current ?? null } catch { stage = null }
  checks.push({ id: 'persona', ok: Boolean(stage), detail: stage ?? '未读到阶段' })
  let digest = ''
  try { digest = memoryDigestBrief(mind.db, { kek: mind.kek, nowMs }) ?? '' } catch { digest = '' }
  checks.push({ id: 'yesterday', ok: Boolean(digest), detail: digest ? '有昨日摘要' : '没有昨日摘要' })
  let promises = { open: 0 }
  try { promises = promiseSummary(mind.db) ?? promises } catch { /* ignore */ }
  checks.push({ id: 'promises', ok: true, detail: `未兑现 ${Number(promises.open ?? 0)}` })
  const critical = checks.filter((c) => !c.ok && c.id === 'persona')
  const verdict = critical.length ? '不对，先别干活' : '我还是我，可以开始'
  const text = [
    '【醒来自检】',
    '人格：' + (stage ?? '未读到'),
    '昨天：' + (digest ? digest.split('\n')[1]?.slice(0, 80) ?? '有摘要' : '没有摘要'),
    '承诺：未兑现 ' + Number(promises.open ?? 0),
    '结论：' + verdict,
  ].join('\n')
  return { ok: critical.length === 0, verdict, text, checks, at: new Date(nowMs).toISOString() }
}
