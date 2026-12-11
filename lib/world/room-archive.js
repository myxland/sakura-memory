/** 房间消息写入 L0：room:<id> + arc 门牌；私密只保留可见性标记。 */
import { appendArchive } from '../archive/compat.js'

export function archiveRoomMessage(mind, roomId, msg) {
  if (!msg) return null
  try {
    return appendArchive(mind, {
      role: msg.sender?.kind === 'card' ? 'assistant' : 'user',
      kind: 'room',
      channel: 'room:' + String(roomId),
      text: String(msg.text ?? ''),
      meta: { roomId: String(roomId), messageId: msg.id, sender: msg.sender ?? null, visibility: msg.visibility ?? 'public', to: msg.to ?? [] },
      nowMs: Date.parse(msg.at) || Date.now(),
    })
  } catch { return null }
}
