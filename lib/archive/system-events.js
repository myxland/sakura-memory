/** P2-01 系统事件：启动/关闭/备份/恢复/删除完成，只记动作与摘要。 */
import { appendArchive } from './compat.js'

const ALLOWED = new Set(['startup', 'shutdown', 'backup', 'restore', 'delete_done', 'migration', 'health'])

export function appendSystemEvent(mind, { kind = '', detail = '', ref = '', nowMs } = {}) {
  const k = String(kind)
  if (!ALLOWED.has(k)) return { ok: false, reason: 'bad_system_event' }
  const meta = { system: k, detail: String(detail).slice(0, 200), ref: String(ref).slice(0, 120) }
  return appendArchive(mind, { role: 'system', kind: 'system', text: 'system:' + k, meta, channel: 'system', nowMs })
}
