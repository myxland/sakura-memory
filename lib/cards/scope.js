/**
 * 按卡权限：宿主可读、可转教、可把卡的事带出去。
 * 只是设置与查询；调用方负责遵守。
 */
import { getMeta, setMeta } from '../db/db.js'

const KEY = 'scope.v1'
const DEFAULTS = { hostRead: true, teach: true, shareToOuting: false }

export function getScope(db) {
  try {
    const raw = JSON.parse(getMeta(db, KEY, '{}') ?? '{}')
    return {
      hostRead: raw.hostRead !== false,
      teach: raw.teach !== false,
      shareToOuting: raw.shareToOuting === true,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export function setScope(db, patch = {}) {
  const cur = getScope(db)
  const next = {
    hostRead: patch.hostRead === undefined ? cur.hostRead : patch.hostRead === true,
    teach: patch.teach === undefined ? cur.teach : patch.teach === true,
    shareToOuting: patch.shareToOuting === undefined ? cur.shareToOuting : patch.shareToOuting === true,
  }
  try {
    setMeta(db, KEY, JSON.stringify(next))
    return { ok: true, ...next }
  } catch (error) {
    return { ok: false, reason: error.message }
  }
}

/** 共享到外出前必须明确允许；默认不允许。 */
export function canShareToOuting(db) {
  return getScope(db).shareToOuting === true
}
