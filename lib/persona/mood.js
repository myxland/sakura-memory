/** 她的心情值：固定 11 项，0–10；她写，插件只读。 */
import fs from 'node:fs'
import path from 'node:path'

export const MOODS = Object.freeze(['开心', '兴奋', '平静', '安心', '烦', '生气', '紧张', '难过', '累', '孤单', '想念'])
export const MOOD_FILE = 'mood.md'

export function parseMoodText(text) {
  const values = {}
  const trivia = []
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const m = /^(.*?)[\s:：]+([+-]?\d+(?:\.\d+)?)$/u.exec(line)
    if (m) {
      const name = m[1].trim()
      const n = Number(m[2])
      if (MOODS.includes(name) && Number.isFinite(n) && n >= 0 && n <= 10) values[name] = Math.round(n)
      continue
    }
    if (trivia.length < 3) trivia.push(line.slice(0, 12))
  }
  return { values: MOODS.map((name) => ({ name, value: values[name] ?? 0 })), trivia }
}

export function readMood(dataDir) {
  try {
    const file = path.join(String(dataDir), MOOD_FILE)
    if (!fs.existsSync(file)) return { ok: true, values: MOODS.map((name) => ({ name, value: 0 })), trivia: [], updatedAt: null }
    const st = fs.statSync(file)
    return { ok: true, ...parseMoodText(fs.readFileSync(file, 'utf8')), updatedAt: new Date(st.mtimeMs).toISOString() }
  } catch (error) { return { ok: false, error: String(error.message ?? error), values: [], trivia: [] } }
}

export function writeMood(dataDir, { values = {}, trivia = [] } = {}) {
  const lines = []
  for (const name of MOODS) {
    const n = Number(values[name])
    if (Number.isFinite(n) && n >= 0 && n <= 10) lines.push(`${name} ${Math.round(n)}`)
  }
  for (const t of (Array.isArray(trivia) ? trivia : []).slice(0, 3)) {
    const s = String(t ?? '').trim().slice(0, 12)
    if (s) lines.push(s)
  }
  try {
    const dir = String(dataDir)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, MOOD_FILE), lines.join('\n') + '\n')
    return { ok: true, values: MOODS.map((name) => ({ name, value: Number(values[name]) || 0 })) }
  } catch (error) { return { ok: false, error: String(error.message ?? error) } }
}
