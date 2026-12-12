/** 房间消息写入 L0：room:<id> + arc 门牌；私密只保留可见性标记。 */
import { appendArchive } from '../archive/compat.js'
import { getRoom } from './rooms.js'
import { rebuildGroupStates } from '../persona/mental-state.js'

export function archiveRoomMessage(mind, roomId, msg) {
  if (!msg) return null
  let archived = null
  try {
    archived = appendArchive(mind, {
      role: msg.sender?.kind === 'card' ? 'assistant' : 'user',
      kind: 'room',
      channel: 'room:' + String(roomId),
      text: String(msg.text ?? ''),
      meta: { roomId: String(roomId), messageId: msg.id, sender: msg.sender ?? null, visibility: msg.visibility ?? 'public', to: msg.to ?? [] },
      nowMs: Date.parse(msg.at) || Date.now(),
    })
  } catch { archived = null }
  try { const room = getRoom(mind.dataDir, roomId); if (room) rebuildGroupStates(mind.db, { room, roomId, nowMs: Date.parse(msg.at) || Date.now() }) } catch { /* group projection must not break archive */ }
  return archived
}
