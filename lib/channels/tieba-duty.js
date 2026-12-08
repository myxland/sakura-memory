/**
 * v70 贴吧读帖/日报：复用 tieba-read 的列表读取，不新建抓取层。
 * 签到/发帖仍由现有审核/发送链路处理；这里只读+日报。
 */
import fs from 'node:fs'
import path from 'node:path'

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

export function buildTiebaReport({ forum = '', threads = [], nowMs = Date.now() } = {}) {
  const date = new Date(nowMs).toISOString().slice(0, 10)
  const list = (Array.isArray(threads) ? threads : []).filter((x) => x?.title).slice(0, 20)
  const lines = [`# 贴吧日报 · ${clean(forum || '未知吧', 40)} · ${date}`, '']
  if (!list.length) lines.push('今天没有读到可用的帖子。')
  else {
    lines.push('## 今天在聊什么', '')
    for (const t of list) {
      lines.push(`- ${clean(t.title, 80)}（回复 ${Number(t.replies) || 0} / 浏览 ${Number(t.views) || 0}${t.author ? ' / ' + clean(t.author, 20) : ''}）`)
    }
    const hot = [...list].sort((a, b) => (Number(b.replies) || 0) - (Number(a.replies) || 0))[0]
    if (hot) lines.push('', '## 值得点开', '', `- ${clean(hot.title, 80)}：回复最多，先看大家在争什么。`)
  }
  return { ok: true, date, text: lines.join('\n') }
}

export function saveTiebaReport({ dir, date, text } = {}) {
  try {
    const root = dir || path.join(process.env.DSH_HOME || process.env.USERPROFILE || '.', '.dsh-mind', 'tieba-reports')
    fs.mkdirSync(root, { recursive: true })
    const file = path.join(root, String(date || new Date().toISOString().slice(0, 10)) + '.md')
    fs.writeFileSync(file, String(text ?? ''), 'utf8')
    return { ok: true, file }
  } catch (error) { return { ok: false, reason: error.message } }
}

export async function readForumReport({ listForum, forum = '', limit = 20, dir, nowMs } = {}) {
  if (typeof listForum !== 'function') return { ok: false, reason: 'missing_list' }
  if (!forum) return { ok: false, reason: 'missing_forum' }
  try {
    const r = await listForum(forum, { page: 1, rn: Math.max(1, Math.min(50, Number(limit) || 20)) })
    const report = buildTiebaReport({ forum: r.forum?.name || forum, threads: r.threads ?? [], nowMs })
    const saved = saveTiebaReport({ dir, date: report.date, text: report.text })
    return { ...report, ...saved, threads: (r.threads ?? []).slice(0, 20) }
  } catch (error) { return { ok: false, reason: error.code ?? 'fetch_failed', message: error.message } }
}
