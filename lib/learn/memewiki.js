/**
 * v70 梗百科：复用 dsh-memewiki 的 SQLite 词库与匹配规则。
 *
 * 只读词库；只对“像在问梗”的消息注入一条，不把整库塞进 prompt。
 * 数据文件：data/memes.db（来自 cnmeme.wiki 公开词库，6792 条）。
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const DB_PATH = fileURLToPath(new URL('../../data/memes.db', import.meta.url))
let conn = null

function db() {
  if (conn) return conn
  if (!existsSync(DB_PATH)) return null
  try { conn = new DatabaseSync(DB_PATH) } catch { conn = null }
  return conn
}

const QUESTION = /(?:是)?(?:什么梗|啥梗|什么来头|什么来历|什么出处|什么意思|啥意思|怎么用|怎么接|怎么玩|如何用)(?:啊|呀|呢|的|啊这是)?[？?。！!~～]*$/
const BARE = /^[\u4e00-\u9fa5A-Za-z0-9·]{2,10}$/
const STOP = new Set(['在吗', '在不在', '哈哈', '哈哈哈', '笑死', '好的', '好吧', '晚安', '早安', '睡觉', '吃饭', '干嘛', '没事', '收到', '谢谢', '好耶', '草', '典', '乐', '这', '那', '它', '他', '她', '这个', '那个', '你'])
const CHAT = new Set(['我是谁', '错了', '情绪', '接下一句', '你也学一个', '今天看什么', '到底多少了', '搜出来了吗', '来点贴吧评价', '都是同龄人', '你同事', '道德这么高', '这是谁的手臂', '比我能串', '宝宝你醒了', '中国人能不能飞', '你现在什么人格'])

export function extractMemeQuery(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  const m = QUESTION.exec(t)
  if (m) {
    let head = t.slice(0, m.index).replace(/^[ ，,。.！!？?]+|[ ，,。.！!？?]+$/g, '')
    head = head.replace(/^[是]+|[是]+$/g, '').trim().replace(/(这个梗|那个梗|这梗|那梗|这个|那个)$/, '').trim().replace(/(到底|究竟)$/, '').trim()
    if (STOP.has(head) || (head.length <= 2 && '这那它他她'.includes(head[0]))) return ''
    return head.length > 1 && head.length <= 12 ? head : ''
  }
  if (BARE.test(t) && !STOP.has(t) && !CHAT.has(t)) return t
  return ''
}

export function lookupMeme(query) {
  const q = String(query ?? '').trim()
  if (!q) return null
  const c = db()
  if (!c) return null
  try {
    const exact = c.prepare('SELECT * FROM memes WHERE title = ?').get(q)
    if (exact) return exact
    const alias = c.prepare("SELECT * FROM memes WHERE aliases IS NOT NULL AND instr(',' || lower(aliases) || ',', ',' || lower(?) || ',') > 0 LIMIT 1").get(q)
    if (alias) return alias
    const prefix = c.prepare("SELECT * FROM memes WHERE lower(title) LIKE lower(?) || '%' ORDER BY length(title) ASC LIMIT 1").get(q)
    if (prefix) return prefix
    const contains = c.prepare('SELECT * FROM memes WHERE length(title) >= 2 AND instr(?, title) > 0 ORDER BY length(title) DESC LIMIT 1').get(q)
    if (contains) return contains
    if (q.length >= 3 || (q.length >= 2 && /^[0-9a-z]+$/i.test(q))) {
      return c.prepare('SELECT * FROM memes WHERE instr(title, ?) > 0 ORDER BY length(title) ASC LIMIT 1').get(q) ?? null
    }
    return null
  } catch { return null }
}

function clip(s, n) { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t }

export function memeEntryText(row) {
  if (!row) return ''
  const title = String(row.title ?? '')
  const lines = [`[梗百科]「${title}」`]
  if (row.tags) lines.push('标签：' + clip(row.tags, 120))
  if (row.usage) lines.push('怎么用 / 怎么接：\n' + clip(row.usage, 700))
  const explain = row.summary || row.origin || ''
  if (explain) lines.push('出处与含义：\n' + clip(explain, 500))
  return lines.join('\n')
}

export function memeBrief(text) {
  const q = extractMemeQuery(text)
  if (!q) return ''
  return memeEntryText(lookupMeme(q))
}

export function searchMeme(query) {
  const row = lookupMeme(query)
  return row ? { ok: true, item: { title: row.title, tags: row.tags, usage: row.usage, summary: row.summary }, text: memeEntryText(row) } : { ok: false, reason: 'not_found' }
}


/** 串子尺度：0 很有底线，100 放开串；只影响接梗语气，不碰安全规则。 */
export function memeToneBrief(level = 0) {
  const v = Math.max(0, Math.min(100, Math.round(Number(level) || 0)))
  if (v <= 20) return '【接梗尺度】很低：只接正面梗、自嘲；黑称不接，不跟着起哄。'
  if (v <= 45) return '【接梗尺度】偏低：可以损操作/发挥，不损长相/病；别人先用黑称时可接半句。'
  if (v <= 70) return '【接梗尺度】中等：跟着社区玩，但不带头攻击具体的人。'
  return '【接梗尺度】偏高：可以放开串，但仍有底线；不攻击具体的人、不涉及隐私。'
}

export function memeDbPath() { return DB_PATH }
