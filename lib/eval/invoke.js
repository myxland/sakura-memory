/** v42 评测调用统一入口：给注入的 `complete` 加单次超时与 AbortSignal 传递。 */
export function timeoutError(ms) {
  const error = new Error(`超时：${ms}ms 未返回`)
  error.code = 'ETIMEDOUT'
  return error
}

/**
 * 调用 `complete({system,user,signal})` 并保证在 `timeoutMs` 后拒绝（不无限等）。
 * 超时/抛错都向上抛，由调用方记录为失败——绝不在这里返回空串冒充答案。
 */
export async function callWithTimeout(complete, args, { timeoutMs = 0, signal = null } = {}) {
  if (typeof complete !== 'function') throw new Error('missing_complete')
  if (!(Number(timeoutMs) > 0)) return await complete(args)
  const ctl = new AbortController()
  const relay = () => ctl.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) ctl.abort(signal.reason)
    else signal.addEventListener('abort', relay, { once: true })
  }
  let timer
  const timedOut = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = timeoutError(Number(timeoutMs))
      ctl.abort(error)
      reject(error)
    }, Number(timeoutMs))
  })
  const call = Promise.resolve().then(() => complete({ ...args, signal: ctl.signal }))
  call.catch(() => {}) // 超时后底层调用可能仍会 reject，吞掉避免 unhandled
  try {
    return await Promise.race([call, timedOut])
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', relay)
  }
}
