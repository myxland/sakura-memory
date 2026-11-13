/**
 * Mind Core 1A · 身份（S5）
 *
 * 已裁定契约：身份**持久化**，且不得与既有 `emotion.js` 的 `MAX(updated_at)` 时间基准混用。
 * 存储：`state_kv`，键 `mc:identity`，**不新增表**。
 * 生成与校验都在 BEGIN IMMEDIATE 事务内完成（CAS），避免并发启动各写一份。
 * 注意：withTx 回调收到受限事务对象 {run,get,all}，返回 {value}。
 */
import { withTx } from './dal.js'
import { randomUUID } from 'node:crypto'

export const IDENTITY_KEY = 'mc:identity'

export class IdentityError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'IdentityError'
    this.code = code
    Object.assign(this, extra)
  }
}

const parseIdentity = (raw) => {
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.instanceId !== 'string' || parsed.instanceId.length === 0) return { invalid: true, raw }
    return parsed
  } catch {
    return { invalid: true, raw }
  }
}

export function getIdentity(db) {
  const row = db.prepare('SELECT v, updated_at FROM state_kv WHERE k = ?').get(IDENTITY_KEY)
  if (!row) return null
  const parsed = parseIdentity(row.v)
  return parsed.invalid ? parsed : { ...parsed, updatedAt: row.updated_at }
}

/**
 * 确保存在身份；已存在则原样返回（不覆盖）。
 * @returns {{identity: object, created: boolean}}
 */
export function ensureIdentity(db, options = {}) {
  const { now = () => Date.now(), generate = randomUUID, pid = null } = options
  const at = new Date(now()).toISOString()
  const { value } = withTx(db, (q) => {
    const row = q.get('SELECT v FROM state_kv WHERE k = ?', IDENTITY_KEY)
    if (row) {
      const parsed = parseIdentity(row.v)
      if (!parsed.invalid) return { identity: parsed, created: false }
      throw new IdentityError('E_IDENTITY_CORRUPT', '身份记录存在但不可解析，需人工处理', { raw: row.v })
    }
    const identity = { instanceId: String(generate()), createdAt: at, pid }
    q.run('INSERT INTO state_kv (k, v, updated_at) VALUES (?,?,?)', IDENTITY_KEY, JSON.stringify(identity), at)
    return { identity, created: true }
  })
  return value
}

/** 校验当前身份是否与期望一致（不一致不得继续写库） */
export function assertIdentity(db, expectedId) {
  const cur = getIdentity(db)
  if (!cur) throw new IdentityError('E_IDENTITY_MISSING', '身份尚未建立')
  if (cur.invalid) throw new IdentityError('E_IDENTITY_CORRUPT', '身份记录不可解析')
  if (expectedId && cur.instanceId !== expectedId) {
    throw new IdentityError('E_IDENTITY_MISMATCH', '身份不一致', { actual: cur.instanceId, expected: expectedId })
  }
  return cur
}

export default Object.freeze({ getIdentity, ensureIdentity, assertIdentity, IDENTITY_KEY })
