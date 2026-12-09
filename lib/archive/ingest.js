/**
 * 从 assistant 消息的 content blocks 提取工具调用/结果。
 * 只存摘要、名称、id 和哈希；大参数/结果正文不进 L0 text。
 */
import { createHash } from 'node:crypto'
import { appendArchive } from './compat.js'

function hash(text) { return createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 16) }

export function extractToolEvents(content = []) {
  const out = []
  for (const block of Array.isArray(content) ? content : []) {
    const type = String(block?.type ?? '')
    if (type === 'tool-call' || type === 'tool_call') {
      const name = String(block.name ?? block.toolName ?? block.tool ?? 'tool')
      const args = block.arguments ?? block.input ?? block.args ?? ''
      out.push({ kind: 'tool', name, id: String(block.id ?? ''), text: 'tool:' + name, meta: { toolName: name, toolId: String(block.id ?? ''), argsHash: hash(typeof args === 'string' ? args : JSON.stringify(args)) } })
    } else if (type === 'tool-result' || type === 'tool_result') {
      const name = String(block.name ?? block.toolName ?? block.tool ?? 'tool')
      const result = block.result ?? block.output ?? block.content ?? ''
      out.push({ kind: 'tool', name, id: String(block.toolCallId ?? block.id ?? ''), text: 'tool-result:' + name, meta: { toolName: name, toolId: String(block.toolCallId ?? block.id ?? ''), resultHash: hash(typeof result === 'string' ? result : JSON.stringify(result)) } })
    }
  }
  return out
}

const ATTACH_TYPES = new Set(['image', 'file', 'audio', 'video', 'document', 'attachment'])
export function extractAttachmentEvents(content = []) {
  const out = []
  for (const block of Array.isArray(content) ? content : []) {
    const type = String(block?.type ?? '')
    if (!ATTACH_TYPES.has(type)) continue
    const name = String(block.name ?? block.filename ?? block.fileName ?? '')
    const mime = String(block.mimeType ?? block.mime ?? '')
    const size = Number(block.size ?? block.bytes ?? 0) || 0
    const ref = String(block.url ?? block.ref ?? block.fileId ?? block.id ?? '')
    const data = block.data ?? block.base64 ?? ''
    out.push({ kind: 'attachment', type, text: 'attachment:' + type, meta: { type, name: name.slice(0, 120), mime: mime.slice(0, 120), size, ref: ref.slice(0, 300), refHash: hash(ref || name || type), dataHash: data ? hash(typeof data === 'string' ? data : JSON.stringify(data)) : null } })
  }
  return out
}

export function archiveInboundEvent(mind, event, { nowMs = Date.now() } = {}) {
  const channel = String(event?.channel ?? '')
  const conversationId = String(event?.conversationId ?? '')
  const sessionId = 'channel:' + channel + ':' + conversationId
  const meta = { channel, conversationId, senderId: String(event?.sender?.id ?? ''), senderName: String(event?.sender?.name ?? '') }
  let n = 0
  const text = String(event?.text ?? '')
  if (text.trim()) { const r = appendArchive(mind, { role: 'user', text, kind: 'message', sessionId, channel, meta, nowMs }); if (r?.ok) n += 1 }
  for (const att of Array.isArray(event?.attachments) ? event.attachments : []) {
    const r = appendArchive(mind, { role: 'user', kind: 'attachment', text: 'attachment:' + String(att?.type ?? 'file'), meta: { ...meta, attachment: att }, sessionId, channel, nowMs })
    if (r?.ok) n += 1
  }
  return { ok: n > 0, count: n, sessionId }
}
