/**
 * ID 生成：单调 ULID（48bit 时间 + 80bit 随机，Crockford Base32）。
 *
 * 用途：event_id / op_id / payload_ref / traceId / chain_id 片段。
 * 约束：同一毫秒内必须单调递增（保证 sequence 与 id 同序，便于对账）。
 */

import { randomFillSync } from 'node:crypto'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford: 去掉 I L O U
const TIME_LEN = 10
const RAND_LEN = 16
const TOTAL = TIME_LEN + RAND_LEN

let lastTime = -1
let lastRandom = null

function encode(value, len) {
  let out = ''
  let v = value
  for (let i = 0; i < len; i++) {
    out = ALPHABET[v % 32] + out
    v = Math.floor(v / 32)
  }
  return out
}

function randomUnits() {
  const buf = new Uint8Array(RAND_LEN)
  randomFillSync(buf)
  return Array.from(buf, (b) => b % 32)
}

function incrementUnits(units) {
  for (let i = units.length - 1; i >= 0; i--) {
    if (units[i] < 31) {
      units[i] += 1
      return true
    }
    units[i] = 0
  }
  return false
}

/** 生成一个单调递增的 ULID 字符串（26 字符） */
export function ulid(nowMs = Date.now()) {
  let time = Math.floor(nowMs)
  if (time < lastTime) time = lastTime // 时钟回拨：不倒退
  let units
  if (time === lastTime && lastRandom) {
    units = lastRandom.slice()
    if (!incrementUnits(units)) {
      // 同一毫秒内随机位耗尽：等到下一毫秒
      return ulid(lastTime + 1)
    }
  } else {
    units = randomUnits()
  }
  lastTime = time
  lastRandom = units
  let out = encode(time, TIME_LEN)
  for (const u of units) out += ALPHABET[u]
  return out
}

/** 从 ULID 取时间（毫秒） */
export function ulidTime(id) {
  if (typeof id !== 'string' || id.length !== TOTAL) return null
  let v = 0
  for (let i = 0; i < TIME_LEN; i++) {
    const idx = ALPHABET.indexOf(id[i])
    if (idx < 0) return null
    v = v * 32 + idx
  }
  return v
}

/** 短 id（用于日志/诊断，不用于真源标识） */
export function shortId(prefix = 'x') {
  return `${prefix}_${ulid().slice(-8).toLowerCase()}`
}

/** 测试用：重置单调状态 */
export function __resetUlidForTest() {
  lastTime = -1
  lastRandom = null
}
