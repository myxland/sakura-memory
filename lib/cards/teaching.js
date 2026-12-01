/**
 * 教学开关与转教（按卡）。
 *
 * 默认关闭：卡要学会自己开 allowTeach；目标卡要开 acceptTeach。
 * 被教的经验写进目标卡的 teach-taught.json，标注来源；不进源卡，也不覆盖目标自己的经验。
 */
import fs from 'node:fs'
import path from 'node:path'
import { getMeta } from '../db/db.js'

const SETTINGS_FILE = 'teach.json'
const TAUGHT_FILE = 'taught.json'

export function readSettings(dataDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, SETTINGS_FILE), 'utf8'))
    return { allowTeach: raw.allowTeach === true, acceptTeach: raw.acceptTeach === true }
  } catch {
    return { allowTeach: false, acceptTeach: false }
  }
}

export function writeSettings(dataDir, { allowTeach, acceptTeach } = {}) {
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    const cur = readSettings(dataDir)
    const next = {
      allowTeach: allowTeach === undefined ? cur.allowTeach : allowTeach === true,
      acceptTeach: acceptTeach === undefined ? cur.acceptTeach : acceptTeach === true,
    }
    fs.writeFileSync(path.join(dataDir, SETTINGS_FILE), JSON.stringify(next, null, 2))
    return { ok: true, ...next }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

export function listTaught(dataDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, TAUGHT_FILE), 'utf8'))
    return Array.isArray(raw.items) ? raw.items : []
  } catch {
    return []
  }
}

/** 源卡自己的经验（experience.v1 meta，只读）。 */
export function sourceExperiences(db) {
  try {
    const raw = JSON.parse(getMeta(db, 'experience.v1', '{}') ?? '{}')
    return Array.isArray(raw.experiences) ? raw.experiences : []
  } catch {
    return []
  }
}

/**
 * 转教：把源卡选中的经验复制给目标卡。
 * @param {{fromDataDir:string,toDataDir:string,fromName:string,ids?:string[],allow:boolean,accept:boolean,sourceDb:object}} input
 */
export function teachExperiences({ sourceDb, toDataDir, fromName, ids = [], allow, accept } = {}) {
  if (!allow) return { ok: false, reason: 'source_not_allow' }
  if (!accept) return { ok: false, reason: 'target_not_accept' }
  const all = sourceExperiences(sourceDb).filter((x) => x.private !== true)
  const picked = ids.length ? all.filter((x) => ids.includes(x.id)) : all.slice(0, 3)
  if (!picked.length) return { ok: false, reason: 'nothing_to_teach' }
  const cur = listTaught(toDataDir)
  const now = new Date().toISOString()
  const items = picked.map((x, i) => ({
    id: `taught_${Date.now()}_${i}`,
    trigger: String(x.trigger ?? '').slice(0, 80),
    action: String(x.action ?? '').slice(0, 120),
    outcome: String(x.outcome ?? '').slice(0, 120),
    outcome_score: Number.isFinite(Number(x.outcome_score)) ? Number(x.outcome_score) : null,
    taught_by: String(fromName ?? '').slice(0, 60),
    at: now,
  }))
  try {
    fs.mkdirSync(toDataDir, { recursive: true })
    fs.writeFileSync(path.join(toDataDir, TAUGHT_FILE), JSON.stringify({ version: 1, items: [...items, ...cur].slice(0, 100) }, null, 2))
    return { ok: true, taught: items.length, reason: null }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 注入用：别人教她的东西，最多两条。 */
export function taughtBrief(dataDir) {
  const items = listTaught(dataDir).slice(0, 2)
  if (!items.length) return ''
  return '【别人教她的】' + items.map((x) => `${x.trigger}→${x.action}（${x.taught_by || '别人'}教的）`).join('；')
}
