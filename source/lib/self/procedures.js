/**
 * 程序记忆：她做一件事的步骤，成功/失败后调整。
 * 存 meta procedures.v1（不建表，避免迁移）。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'procedures.v1'

export function listProcedures(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '[]') ?? '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

/** 记一次做法；同名合并，成功/失败计数。 */
export function recordProcedure(db, { name, steps, success = true, nowMs } = {}) {
  const n = String(name ?? '').trim()
  const list = (Array.isArray(steps) ? steps : []).map((s) => String(s).trim()).filter(Boolean).slice(0, 8)
  if (!n || !list.length) return { ok: false, reason: 'missing_name_or_steps' }
  const all = listProcedures(db)
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString()
  const i = all.findIndex((x) => x.name === n)
  if (i >= 0) {
    all[i] = {
      ...all[i],
      steps: list,
      success: Number(all[i].success ?? 0) + (success ? 1 : 0),
      fail: Number(all[i].fail ?? 0) + (success ? 0 : 1),
      updated_at: at,
    }
  } else {
    all.unshift({ name: n, steps: list, success: success ? 1 : 0, fail: success ? 0 : 1, updated_at: at })
  }
  try {
    setMeta(db, KEY, JSON.stringify(all.slice(0, 30)))
    return { ok: true, name: n }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 任务类 query 时给一条步骤；不任务就不出现。 */
export function procedureBrief(db, { query = '' } = {}) {
  if (!/帮我|怎么|如何|教我|做一个|处理|修/.test(String(query))) return ''
  const top = listProcedures(db)
    .filter((x) => Number(x.success ?? 0) >= Number(x.fail ?? 0))
    .sort((a, b) => Number(b.success ?? 0) - Number(a.success ?? 0))[0]
  if (!top) return ''
  return '【做法】' + top.name + '：' + (top.steps ?? []).join('→')
}

/** 失败后改步骤：保留成功/失败计数，替换步骤。 */
export function reviseProcedure(db, { name, steps, nowMs } = {}) {
  const n = String(name ?? '').trim()
  const list = (Array.isArray(steps) ? steps : []).map((s) => String(s).trim()).filter(Boolean).slice(0, 8)
  if (!n || !list.length) return { ok: false, reason: 'missing_name_or_steps' }
  const all = listProcedures(db)
  const i = all.findIndex((x) => x.name === n)
  if (i < 0) return { ok: false, reason: 'not_found' }
  all[i] = { ...all[i], steps: list, updated_at: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString() }
  try { setMeta(db, KEY, JSON.stringify(all)); return { ok: true } } catch (error) { return { ok: false, reason: error.message } }
}

/** 失败多于成功时给一句"换个做法"的提示。 */
export function procedureFixHint(db, { name } = {}) {
  const p = listProcedures(db).find((x) => x.name === String(name))
  if (!p || Number(p.fail ?? 0) <= Number(p.success ?? 0)) return ''
  return '【换个做法】' + p.name + ' 上次没成，试试：' + ((p.steps ?? []).join('→') || '换个顺序')
}
