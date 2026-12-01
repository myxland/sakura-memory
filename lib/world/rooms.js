/**
 * 房间（P5）：卡片之间的会话中继，不是复制一份人格，也不是第二个模型实例。
 *
 * 设计（2026-11-18 裁决）：
 * - 每张卡用自己的会话/上下文/记忆；房间只做**投递与收回**；
 * - 用户看到的是「公开消息」；两张卡之间的私密消息在用户接口里显示为 `***`（界面遮蔽）；
 * - 离线时消息进 pending，卡上线后拉取；不做默认轮次上限（可配）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { writeJsonAtomic, statSafe } from '../util/atomic.js'
import { ulid } from '../util/ids.js'

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()
export const MASK = '***'

/** 房间文件路径（全局，不按卡隔离） */
export function roomsPath(dataDir) {
  return path.join(String(dataDir), 'rooms.json')
}

function load(dataDir) {
  const f = roomsPath(dataDir)
  if (!statSafe(f)) return { version: 1, rooms: {} }
  try {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8'))
    const rooms = raw.rooms && typeof raw.rooms === 'object' ? raw.rooms : {}
    for (const room of Object.values(rooms)) {
      if (room && typeof room.name === 'string' && /^房间\s+\d{1,2}:\d{2}$/.test(room.name)) room.name = '聊天广场'
      if (room && room.aliases === undefined) room.aliases = {}
      if (room && room.cooldown_ms === undefined) room.cooldown_ms = 0
    }
    return { version: 1, rooms }
  } catch {
    return { version: 1, rooms: {} }
  }
}

function save(dataDir, doc) {
  const f = roomsPath(dataDir)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  writeJsonAtomic(f, { version: 1, rooms: doc.rooms })
  return { ok: true }
}

/**
 * 把房间参与者（卡 id）解析到它绑定的会话 agent。
 * 房间参与者存的是卡 id；宿主 agents 的键是 sessionId，两者必须映射，否则永远排队。
 * @param {string} participantId
 * @param {{cards?:Array<{id:string, sessionId?:string|null}>, agents?:{get:Function}|null}} deps
 * @returns {{sessionId:string|null, agent:any|null}}
 */
export function resolveAgentTarget(participantId, { cards = [], agents = null } = {}) {
  const card = cards.find((c) => c && c.id === participantId)
  const sessionId = card?.sessionId ?? null
  if (!sessionId) return { sessionId: null, agent: null }
  const agent = agents && typeof agents.get === "function" ? agents.get(sessionId) : null
  return { sessionId, agent }
}

/**
 * 只保留"已经创建过聊天"的卡（有绑定会话的）。
 * 未绑定的卡不允许进房间：它们没有会话，拉进来也只会排队，还会让人以为房间坏了。
 */
export function boundOnly(participants = [], cards = []) {
  const bound = new Set((cards ?? []).filter((c) => c && c.sessionId).map((c) => c.id))
  return [...new Set((participants ?? []).map(String).filter((id) => bound.has(id)))]
}

/** 点名：消息以某张卡的名字（或 @名字）开头，就只投给她；没人被点名返回空数组 */
export function pickAddressed(text, participants = [], nameOf = () => '') {
  const s = String(text ?? '').trim()
  const hits = []
  for (const id of participants ?? []) {
    const names = (Array.isArray(nameOf(id)) ? nameOf(id) : [nameOf(id)]).map((x) => String(x ?? '').trim()).filter(Boolean)
    for (const name of names) {
      if (s.startsWith(name) || s.startsWith('@' + name) || s.startsWith('＠' + name)) { hits.push(id); break }
    }
  }
  return hits
}

/** 别名表清洗：{cardId: [别名...]}，最多 5 个、每个 20 字 */
export function cleanAliases(input) {
  const out = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out
  for (const [id, list] of Object.entries(input)) {
    const arr = (Array.isArray(list) ? list : String(list ?? '').split(/[,，、\s]+/))
      .map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 5)
    if (arr.length) out[String(id)] = arr.map((x) => x.slice(0, 20))
  }
  return out
}

/** 造房 */
export function createRoom(dataDir, { name, participants = [], cap = 0, stopWords = [], auto = false, aliases = {}, cooldownMs = 0, sessionId, sessionCardId, nowMs } = {}) {
  const doc = load(dataDir)
  const id = `room_${ulid(nowMs)}`
  const at = nowIso(nowMs)
  doc.rooms[id] = {
    id,
    name: String(name ?? '房间').slice(0, 40) || '房间',
    created_at: at,
    participants: participants.map(String).slice(0, 10),
    cap: Math.max(0, Number(cap) || 0), // 0 = 不设上限
    stop_words: stopWords.map(String).filter(Boolean).slice(0, 10),
    auto: Boolean(auto) && Math.max(0, Number(cap) || 0) > 0, // 自动接力必须有轮次上限，否则会互投到死
    ...(sessionId ? { sessionId: String(sessionId), sessionCardId: sessionCardId ? String(sessionCardId) : null } : {}),
    aliases: cleanAliases(aliases),
    cooldown_ms: Math.max(0, Math.min(86400000, Number(cooldownMs) || 0)),
    rounds: 0,
    messages: [],
    pending: [],
  }
  save(dataDir, doc)
  return { ok: true, room: doc.rooms[id] }
}

export function listRooms(dataDir) {
  return Object.values(load(dataDir).rooms).map((r) => ({
    id: r.id,
    name: r.name,
    created_at: r.created_at,
    participants: r.participants,
    messages: r.messages.length,
    pending: r.pending.length,
    rounds: r.rounds,
    auto: Boolean(r.auto),
    cap: r.cap ?? 0,
    sessionId: r.sessionId ?? null,
    sessionCardId: r.sessionCardId ?? null,
  }))
}

export function getRoom(dataDir, roomId) {
  return load(dataDir).rooms[String(roomId)] ?? null
}

/** 删房（房间与消息一起删；返回删掉的条数） */
export function deleteRoom(dataDir, roomId) {
  const doc = load(dataDir)
  const id = String(roomId)
  const room = doc.rooms[id]
  if (!room) return { ok: false, reason: "room_not_found" }
  const messages = room.messages.length
  delete doc.rooms[id]
  save(dataDir, doc)
  return { ok: true, removedMessages: messages }
}

/** 设置参与者（卡 id 列表；去重、最多 10 个） */
export function setParticipants(dataDir, roomId, participants = []) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, reason: "room_not_found" }
  room.participants = [...new Set(participants.map(String).filter(Boolean))].slice(0, 10)
  save(dataDir, doc)
  return { ok: true, room }
}

/** 改房间选项（自动接力必须配轮次上限；不配就拒绝） */
export function setRoomOptions(dataDir, roomId, { auto, cap, stopWords, aliases, cooldownMs } = {}) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, reason: "room_not_found" }
  if (cap !== undefined) room.cap = Math.max(0, Number(cap) || 0)
  if (stopWords !== undefined) room.stop_words = stopWords.map(String).filter(Boolean).slice(0, 10)
  if (aliases !== undefined) room.aliases = cleanAliases(aliases)
  if (cooldownMs !== undefined) room.cooldown_ms = Math.max(0, Math.min(86400000, Number(cooldownMs) || 0))
  if (auto !== undefined) {
    if (auto && !(Number(room.cap) > 0)) return { ok: false, reason: "auto_requires_cap" }
    room.auto = Boolean(auto)
  }
  save(dataDir, doc)
  return { ok: true, room }
}

/** 清空房间消息（房间保留；返回删掉的条数） */
export function clearMessages(dataDir, roomId) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, reason: 'room_not_found' }
  const removed = room.messages.length
  room.messages = []
  save(dataDir, doc)
  return { ok: true, removed }
}

/** 按会话找房间（人物卡聊天被"拉人"后，房间会挂在这个会话上） */
export function roomOfSession(dataDir, sessionId) {
  if (!sessionId) return null
  return Object.values(load(dataDir).rooms).find((r) => r.sessionId === String(sessionId)) ?? null
}

/** 把人物卡聊天升级成"多卡同聊"：房间挂到这个会话上；重复调用就是改参与者 */
export function attachRoom(dataDir, { sessionId, cardId, name, participants = [] } = {}) {
  if (!sessionId) return { ok: false, reason: "session_required" }
  const sid = String(sessionId)
  const doc = load(dataDir)
  const existing = Object.values(doc.rooms).find((r) => r.sessionId === sid)
  const ids = [...new Set([String(cardId ?? ''), ...participants.map(String)].filter(Boolean))].slice(0, 10)
  if (existing) {
    existing.participants = ids
    existing.sessionCardId = cardId ? String(cardId) : existing.sessionCardId ?? null
    save(dataDir, doc)
    return { ok: true, room: existing }
  }
  const made = createRoom(dataDir, { name: name || '同聊 ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }), participants: ids, sessionId: sid, sessionCardId: cardId })
  return made
}

/** 关房（只标记，不删历史） */
export function closeRoom(dataDir, roomId) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, reason: 'room_not_found' }
  room.closed_at = nowIso()
  save(dataDir, doc)
  return { ok: true }
}

/**
 * 发一条消息（写进房间日志）。
 * @returns {{ok:boolean, message?:object, reason?:string}}
 */
export function postMessage(dataDir, { roomId, sender, text, visibility = 'public', to = [], nowMs } = {}) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, reason: 'room_not_found' }
  if (room.closed_at) return { ok: false, reason: 'room_closed' }
  const content = String(text ?? '').trim()
  if (!content) return { ok: false, reason: 'empty_text' }
  const kind = sender?.kind === 'card' ? 'card' : 'user'
  const msg = {
    id: `msg_${ulid(nowMs)}`,
    at: nowIso(nowMs),
    sender: { kind, id: String(sender?.id ?? (kind === 'user' ? 'user' : 'card')) },
    text: content.slice(0, 2000),
    visibility: visibility === 'private_between' ? 'private_between' : 'public',
    to: visibility === 'private_between' ? to.map(String).slice(0, 5) : [],
  }
  room.messages.push(msg)
  room.rounds = 0
  save(dataDir, doc)
  return { ok: true, message: msg }
}

/** 用户接口视图：private_between → ***；其余原样 */
export function viewForUser(room) {
  return {
    id: room.id,
    name: room.name,
    participants: room.participants,
    closed_at: room.closed_at ?? null,
    aliases: room.aliases ?? {},
    cooldownMs: room.cooldown_ms ?? 0,
    sessionId: room.sessionId ?? null,
    sessionCardId: room.sessionCardId ?? null,
    cap: room.cap ?? 0,
    auto: Boolean(room.auto),
    messages: room.messages.map((m) =>
      m.visibility === 'private_between'
        ? { ...m, text: MASK, masked: true, between: m.to }
        : { ...m, masked: false },
    ),
  }
}

/**
 * 中继一条消息给参与的卡。
 * @param {{agents:{get:(id:string)=>any}|null, follow?:Function}} deps
 * @returns {{ok:boolean, delivered:string[], queued:string[], reason?:string}}
 */
export function relayMessage(dataDir, roomId, message, { agents = null, contextFor = null, nowMs } = {}) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, delivered: [], queued: [], reason: 'room_not_found' }
  if (room.cap > 0 && room.rounds >= room.cap) {
    return { ok: false, delivered: [], queued: [], reason: 'round_cap_reached' }
  }
  const targets = (message.to?.length ? message.to : room.participants).filter((id) => id !== message.sender.id)
  const delivered = []
  const queued = []
  for (const cardId of targets) {
    const preface = typeof contextFor === 'function' ? String(contextFor(cardId) ?? '').trim() : ''
    const text = preface ? '【在场】' + preface + '\n' + message.text : message.text
    const agent = agents && typeof agents.get === 'function' ? agents.get(cardId) : null
    if (!agent) {
      room.pending.push({ cardId, message_id: message.id, text, at: nowIso(nowMs) })
      queued.push(cardId)
      continue
    }
    try {
      if (typeof agent.followup === 'function') agent.followup({ text })
      else if (typeof agent.send === 'function') agent.send(text)
      delivered.push(cardId)
    } catch {
      room.pending.push({ cardId, message_id: message.id, text, at: nowIso(nowMs) })
      queued.push(cardId)
    }
  }
  room.rounds += 1
  save(dataDir, doc)
  return { ok: true, delivered, queued }
}

/** 卡上线：取走 pending（按卡） */
export function takePending(dataDir, roomId, cardId) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, messages: [] }
  const mine = room.pending.filter((p) => p.cardId === String(cardId))
  room.pending = room.pending.filter((p) => p.cardId !== String(cardId))
  save(dataDir, doc)
  return { ok: true, messages: mine }
}

/**
 * 卡与卡自由对话：把一条卡的回复继续投给房间里的其他人。
 * 防死循环：轮次上限（房间 cap）+ 停止词（房间 stop_words 或本次传入）。
 * @returns {{ok:boolean, delivered?:string[], queued?:string[], reason?:string}}
 */
/**
 * 发言时机：她什么时候不该接。
 * @returns {{ok:boolean, reason?:string}}
 */
/** 多人房间：下一轮该谁接；被点名的优先，刚说过的排后。 */
export function pickSpeakers(room = {}, { max = 2 } = {}) {
  const parts = (room.participants ?? []).map(String)
  const last = (room.messages ?? [])[(room.messages ?? []).length - 1]
  const lastSender = last?.sender?.kind === 'card' ? String(last.sender.id) : ''
  const to = Array.isArray(last?.to) ? last.to.map(String) : []
  const addressed = to.filter((id) => parts.includes(id) && id !== lastSender)
  const rest = parts.filter((id) => id !== lastSender && !addressed.includes(id))
  return [...addressed, ...rest].slice(0, Math.max(1, Number(max) || 2))
}

/** 只让被点名的人接；没点名就按顺序。 */
export function interjectAllowed(room = {}, { cardId, message } = {}) {
  const to = Array.isArray(message?.to) ? message.to.map(String) : []
  if (!to.length) return true
  return to.includes(String(cardId))
}

export function shouldSpeak(room = {}, message = {}) {
  const text = String(message.text ?? '').trim()
  if (!text) return { ok: false, reason: 'empty' }
  const sender = message.sender ?? {}
  const last = (room.messages ?? [])[(room.messages ?? []).length - 1]
  if (last && message.reason === 'proactive' && last.sender?.kind === 'card' && last.sender?.id === sender.id) return { ok: false, reason: 'self_repeat' }
  if (text.length <= 2 && !/[?？]/.test(text)) return { ok: false, reason: 'too_short' }
  const to = Array.isArray(message.to) ? message.to : []
  if (to.length && !to.includes(sender.id)) return { ok: false, reason: 'addressed_elsewhere' }
  return { ok: true }
}

export function autoRelay(dataDir, roomId, reply, { agents = null, stopWords = null, nowMs } = {}) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, reason: 'room_not_found' }
  if (room.closed_at) return { ok: false, reason: 'room_closed' }
  if (room.cap > 0 && room.rounds >= room.cap) return { ok: false, reason: 'round_cap_reached' }
  const words = (Array.isArray(stopWords) ? stopWords : room.stop_words ?? []).map((w) => String(w)).filter(Boolean)
  const text = String(reply?.text ?? '')
  if (words.some((w) => text.includes(w))) return { ok: false, reason: 'stop_word' }
  const turn = shouldSpeak(room, reply)
  if (!turn.ok) return { ok: false, reason: turn.reason }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const cooldown = Math.max(0, Number(room.cooldown_ms) || 0)
  if (cooldown > 0 && room.last_auto_relay_at) {
    const last = Date.parse(room.last_auto_relay_at)
    if (Number.isFinite(last) && now - last < cooldown) return { ok: false, reason: 'cooldown', waitMs: cooldown - (now - last) }
  }
  const res = relayMessage(dataDir, roomId, reply, { agents, nowMs: now })
  if (res.ok) {
    // 重新读，避免用旧 doc 盖章把 relay 的 rounds/messages 写回去
    const fresh = load(dataDir)
    const r2 = fresh.rooms[String(roomId)]
    if (r2) {
      r2.last_auto_relay_at = new Date(now).toISOString()
      save(dataDir, fresh)
    }
  }
  return res
}

/**
 * 卡上线：唤醒会话并投递 pending。
 * 宿主接口（2026-11-18 从 dsh-schedule 源码核对）：
 *   `sessionController.resolveAgent(sessionId)` → `{agent}` | `{error}`
 *   `agent.followup(message)`（message 由宿主 createUserMessage 构造）
 * 这里把两者作为注入参数，便于验收替身；真实 message 形状仍标为待活体验证。
 * @param {{resolveAgent:Function, followup:Function}} deps
 */
export async function wakeCard(dataDir, roomId, { cardId, sessionId, resolveAgent, followup } = {}) {
  const room = getRoom(dataDir, roomId)
  if (!room) return { ok: false, reason: 'room_not_found' }
  const mine = room.pending.filter((p) => p.cardId === String(cardId))
  if (mine.length === 0) return { ok: true, delivered: 0, pending: 0 }
  if (typeof resolveAgent !== 'function' || typeof followup !== 'function') return { ok: false, reason: 'host_unavailable' }
  let agent = null
  try {
    const resolved = await resolveAgent(sessionId ?? cardId)
    if (resolved && resolved.error) return { ok: false, reason: 'resolve_failed', error: String(resolved.error) }
    agent = resolved?.agent ?? resolved
    if (!agent) return { ok: false, reason: 'resolve_failed' }
  } catch (error) {
    return { ok: false, reason: 'resolve_failed', error: String(error.message ?? error) }
  }
  let delivered = 0
  try {
    for (const item of mine) {
      followup(agent, item.text)
      delivered += 1
    }
  } catch (error) {
    return { ok: false, reason: 'followup_failed', error: String(error.message ?? error), delivered }
  }
  takePending(dataDir, roomId, cardId)
  return { ok: true, delivered, pending: 0 }
}

/**
 * 入房摘要（P5-5）：用**房间自己的日志**给新进房的卡生成 1~3 条私有 episodic 素材。
 * 不依赖宿主会话历史；私密消息只以 `***` 出现，不泄露正文。
 * @returns {{ok:boolean, text?:string, count?:number, reason?:string}}
 */
export function summarizeForNewcomer(dataDir, roomId, { max = 6 } = {}) {
  const room = getRoom(dataDir, roomId)
  if (!room) return { ok: false, reason: "room_not_found" }
  const recent = room.messages.slice(-Math.max(1, Math.min(12, Number(max) || 6)))
  if (recent.length === 0) return { ok: true, text: "", count: 0 }
  const lines = recent.map((m) => {
    const who = m.sender.kind === "user" ? "你" : `卡 ${m.sender.id}`
    const body = m.visibility === "private_between" ? "***" : m.text
    return `- ${who}：${body}`
  })
  const text = `【入房前的对话节选】\n${lines.join("\n")}`
  return { ok: true, text: text.slice(0, 1800), count: recent.length }
}

/**
 * 从宿主的 `session/event`（type=assistant/message）里取文本。
 * 事件形状（2026-11-18 从 dsh-agent-loop 源码核对）：{ type, data: { message: { content: [{type:'text',text}] } } }
 */
export function assistantTextOf(event) {
  if (!event || event.type !== "assistant/message") return ""
  const blocks = event.data?.message?.content
  if (!Array.isArray(blocks)) return ""
  return blocks.filter((b) => b && b.type === "text" && typeof b.text === "string").map((b) => b.text).join("").trim()
}

/** 追加一条卡的回复（由宿主 assistant/message 事件驱动） */
export function appendReply(dataDir, roomId, { cardId, text, nowMs, visibility = 'public', to = [] } = {}) {
  const doc = load(dataDir)
  const room = doc.rooms[String(roomId)]
  if (!room) return { ok: false, reason: 'room_not_found' }
  const content = String(text ?? '').trim()
  if (!content) return { ok: false, reason: 'empty_text' }
  const msg = {
    id: `msg_${ulid(nowMs)}`,
    at: nowIso(nowMs),
    sender: { kind: 'card', id: String(cardId) },
    text: content.slice(0, 2000),
    visibility: visibility === 'private_between' ? 'private_between' : 'public',
    to: visibility === 'private_between' ? to.map(String).slice(0, 5) : [],
  }
  room.messages.push(msg)
  save(dataDir, doc)
  return { ok: true, message: msg }
}
