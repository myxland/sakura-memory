/**
 * 日程：额度摊平、带最小间隔的约束采样、热窗/忙/额度/时段的四条件门。
 *
 * 设计依据：v4.0 §7.1（间隔 = max(45min, 剩余/(剩余+1))；**不是独立随机**，而是把剩余时段
 * 切成等长槽、每槽均匀取点再校验 45 分钟；最多重抽 3 次否则跳过；时段剩 <30 分钟不再补；
 * 跨午夜/时区/夏令时按本地日期归属）、§7.2（热窗 10 分钟；忙则等 15 分钟）、
 * §7.5 硬边界（时段/日上限/周上限/热窗/空桌/未回应递减/紧急停止）。
 *
 * 约束：纯函数 + 可注入 nowMs；同一 (dateKey, quota, window) → 同一计划（可重放）。
 */

import { PRESENCE } from '../constants.js'
import { getParams } from '../params.js'

/** 有效在场参数（参数层可覆盖，见 lib/params.js） */
const presenceParams = () => getParams().presence
import { localDate, localParts, resolveLocalPoint } from '../util/time.js'

/** FNV-1a 32 位（用于确定性抖动；不用 Math.random） */
export function hashSeed(str) {
  let h = 0x811c9dc5
  for (let i = 0; i < String(str).length; i++) {
    h ^= String(str).charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** mulberry32：确定性 PRNG */
export function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 规划某一天的叫醒时刻。
 * @param {{
 *  date:string, window?:[number,number], quota:number, tz?:string,
 *  lastWakeMs?:number|null, minGapMs?:number, rngSeed?:string
 * }} input
 * @returns {{times:number[], skipped:number, seed:string, note:string}}
 */
export function planDay(input) {
  const tz = input.tz ?? 'Asia/Hong_Kong'
  const [startMin, endMin] = input.window ?? presenceParams().wakeWindow
  const quota = Math.max(0, Math.floor(input.quota ?? 0))
  const minGap = input.minGapMs ?? presenceParams().minGapMs
  const seedStr = input.rngSeed ?? `${input.date}|${startMin}|${endMin}|${quota}`
  const rand = mulberry32(hashSeed(seedStr))
  const times = []
  if (quota === 0) return { times, skipped: 0, seed: seedStr, note: 'quota=0' }

  // 把 [startMin, endMin) 视为绝对分钟（允许跨日：endMin 可 >1440）
  let cursor = startMin
  if (Number.isFinite(input.lastWakeMs)) {
    const inWin = minutesIntoWindow(input.date, startMin, input.lastWakeMs, tz)
    if (inWin >= startMin && inWin < endMin) {
      cursor = Math.max(cursor, inWin + Math.ceil(minGap / 60_000))
    }
  }

  let left = quota
  let skipped = 0
  while (left > 0) {
    if (cursor >= endMin) break
    const span = endMin - cursor
    if (span < 30) {
      // 剩余不足 30 分钟：不再补这一拍（§7.1）
      skipped += left
      break
    }
    // 均分剩余时段，每槽取一点（等价于间隔 = max(minGap, 剩余/(剩余+1))）
    const slot = Math.floor(span / (left + 1))
    const point = cursor + Math.floor(rand() * Math.max(1, slot))
    const ts = resolveLocalPoint(input.date, point, tz)
    if (ts === null) {
      // 夏令时空档：跳过该点，重抽一次
      skipped += 1
      left -= 1
      cursor += 1
      continue
    }
    if (times.length > 0 && ts - times[times.length - 1] < minGap) {
      // 不满足最小间隔 → 顺延重抽（最多 3 次）
      let retried = 0
      let ok = false
      let p2 = point
      while (retried < 3) {
        p2 = Math.min(endMin - 1, p2 + Math.ceil(minGap / 60_000))
        const t2 = resolveLocalPoint(input.date, p2, tz)
        if (t2 !== null && t2 - times[times.length - 1] >= minGap) {
          times.push(t2)
          cursor = p2
          ok = true
          break
        }
        retried += 1
      }
      if (!ok) {
        skipped += 1
        left -= 1
        continue
      }
    } else {
      times.push(ts)
      cursor = point
    }
    left -= 1
  }

  return {
    times,
    skipped,
    seed: seedStr,
    note: times.length === 0 ? 'no-slot' : `planned=${times.length}`,
  }
}

/**
 * 以窗口起点所在本地日为 0 点，返回 ts 的绝对分钟（O(1)，不再逐分钟扫描）。
 */
function minutesIntoWindow(date, startMin, ts, tz) {
  const p = localParts(ts, tz)
  const [y, mo, d] = date.split('-').map(Number)
  const dayDiff = Math.round(
    (Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(y, mo - 1, d)) / 86_400_000,
  )
  return dayDiff * 1440 + p.hour * 60 + p.minute
}

/**
 * 四条件门（§7.5 + §7.2）。
 * @param {{
 *  nowMs:number, tz?:string, window?:[number,number], dailyQuota?:number, weeklyQuota?:number,
 *  turnsToday?:number, silentToday?:number, lastWakeMs?:number|null, lastTurnAt?:number|null,
 *  busy?:boolean, emergencyStop?:boolean, consent?:'none'|'granted'|'declined',
 *  materials?:number, why?:string
 * }} s
 * @returns {{ok:boolean, reasons:string[]}}
 */
export function canWake(s = {}) {
  const reasons = []
  if (s.emergencyStop) reasons.push('emergency_stop')
  if (s.consent !== 'granted') reasons.push(`consent_${s.consent ?? 'none'}`)
  if (s.busy) reasons.push('busy')
  const tz = s.tz ?? 'Asia/Hong_Kong'
  const [startMin, endMin] = s.window ?? presenceParams().wakeWindow
  const local = localDate(s.nowMs, tz)
  const minutes = minutesIntoWindow(local, startMin, s.nowMs, tz)
  if (minutes < startMin || minutes >= endMin) reasons.push('outside_window')
  if ((s.turnsToday ?? 0) >= (s.dailyQuota ?? presenceParams().dailyDefault)) reasons.push('daily_cap')
  if ((s.silentToday ?? 0) >= 4) reasons.push('silent_cap')
  if (Number.isFinite(s.lastWakeMs) && s.nowMs - s.lastWakeMs < (s.minGapMs ?? presenceParams().minGapMs)) {
    reasons.push('min_gap')
  }
  // 热窗：刚说过话 → 不插话（§7.2）
  if (Number.isFinite(s.lastTurnAt) && s.nowMs - s.lastTurnAt < presenceParams().hotWindowMs) {
    reasons.push('hot_window')
  }
  // 空桌不醒（§7.5-4）：没有材料就不开口
  if (!(Number(s.materials ?? 0) > 0)) reasons.push('empty_desk')
  return { ok: reasons.length === 0, reasons }
}

/**
 * 未回应递减（§7.5-5）：连续 3 次无人回应 → 频率减半；连续 7 次 → 暂停。
 * @param {{consecutiveSilent:number, dailyQuota:number}} s
 */
export function effectiveQuota(s = {}) {
  const silent = Math.max(0, Number(s.consecutiveSilent ?? 0))
  const base = Math.max(0, Number(s.dailyQuota ?? presenceParams().dailyDefault))
  if (silent >= 7) return { quota: 0, paused: true, note: '连续 7 次无人回应：暂停并提示' }
  if (silent >= 3) return { quota: Math.floor(base / 2), paused: false, note: '连续 3 次无人回应：频率减半' }
  return { quota: base, paused: false, note: 'ok' }
}

/**
 * 唤醒措辞检查（§7.7：不得含祈使句）。
 * @returns {{ok:boolean, hits:string[]}}
 */
export function checkWakeWording(text) {
  const t = String(text ?? '')
  const patterns = [
    /(今天|现在|去|应该|记得|要|请)(写|做|想|看|回|整理|复习)/,
    /(写点|做点|想点|记录一下|反思一下)/,
    /(你(应该|需要|必须))/,
  ]
  const hits = patterns.filter((re) => re.test(t)).map((re) => re.source)
  return { ok: hits.length === 0, hits }
}
