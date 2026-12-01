/**
 * 最小只读接口（§9.5 表现层只读扩展 + §12.5 六项安全验收）。
 *
 * 目的：让独立进程（TTS / 桌宠 / 状态栏）读她的**当前状态**，
 * 不给写权限、不碰数据库、不读记忆正文。
 *
 * 六项硬约束（§12.5）：
 *   1. 只绑回环（127.0.0.1），不得监听 0.0.0.0；
 *   2. 校验 Host 头（防 DNS rebinding），不匹配 → 421；
 *   3. 一次性令牌：启动生成、只给自家前端；缺失 → 401；
 *   4. 只允许 GET；请求体上限 8KB；超限 → 413；其它方法 → 405；
 *   5. 无旁路：不挂 WebSocket、不读文件、无调试端点；其它路径 → 404；
 *   6. 令牌到期或 stop() 后失效；rotate() 让旧令牌立即作废。
 *
 * 默认**关闭**（opts.expose.enabled 不为 true 时不会启动任何一种）。
 */

import http from 'node:http'
import crypto from 'node:crypto'

export const MAX_BODY_BYTES = 8 * 1024
export const DEFAULT_TTL_MS = 10 * 60 * 1000

/** 只输出这些字段：不出现记忆正文、id、身份细节 */
function safeState(snapshot = {}) {
  return {
    at: new Date(Number.isFinite(snapshot.nowMs) ? snapshot.nowMs : Date.now()).toISOString(),
    stage: snapshot.stage ?? null,
    mood: {
      band: snapshot.mood?.band ?? null,
      initiative: snapshot.mood?.initiative ?? null,
    },
    promises: { open: Number(snapshot.promises?.open ?? 0) },
    presence: {
      lastSilentReason: snapshot.lastSilentReason ?? null,
      consecutiveSilent: Number(snapshot.consecutiveSilent ?? 0),
    },
    // §16.5-4：队列状态可查（pending / failed），但不含正文
    queue: {
      pending: Number(snapshot.queue?.pending ?? 0),
      failed: Number(snapshot.queue?.failed ?? 0),
    },
    uptimeMs: Number(snapshot.uptimeMs ?? 0),
  }
}

/**
 * 启动只读状态接口。
 * @param {{port?:number, host?:string, tokenTtlMs?:number,
 *          stateProvider:()=>object, now?:()=>number}} args
 * @returns {{ok:boolean, host?:string, port?:number, url?:string, token?:string, expiresAt?:number,
 *            stop?:()=>Promise<void>, rotate?:()=>{token:string, expiresAt:number}, reason?:string}}
 */
export function startStateServer(args = {}) {
  const provider = args.stateProvider
  if (typeof provider !== 'function') return { ok: false, reason: 'missing_state_provider' }
  const host = String(args.host ?? '127.0.0.1')
  if (host !== '127.0.0.1' && host !== '::1') return { ok: false, reason: 'host_must_be_loopback' }
  const ttlMs = Number.isFinite(args.tokenTtlMs) ? args.tokenTtlMs : DEFAULT_TTL_MS
  const nowFn = typeof args.now === 'function' ? args.now : () => Date.now()
  const startedAt = nowFn()

  let token = crypto.randomBytes(24).toString('hex')
  let expiresAt = nowFn() + ttlMs

  const server = http.createServer((req, res) => {
    const done = (code, body, extraHeaders = {}) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body)
      res.writeHead(code, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        ...extraHeaders,
      })
      res.end(text)
    }

    // 4) 只允许 GET
    if (req.method !== 'GET') {
      return done(405, { ok: false, error: 'method_not_allowed' }, { allow: 'GET' })
    }
    // 4) 体积上限（GET 不应带体；带了就按上限判）
    const len = Number(req.headers['content-length'] ?? 0)
    if (Number.isFinite(len) && len > MAX_BODY_BYTES) {
      return done(413, { ok: false, error: 'payload_too_large' })
    }
    // 2) Host 校验
    const port = server.address()?.port
    const hostHeader = String(req.headers.host ?? '')
    const allowed = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]
    if (!allowed.includes(hostHeader)) {
      return done(421, { ok: false, error: 'bad_host' })
    }
    // 3) 令牌
    const given = String(req.headers['x-dsh-mind-token'] ?? '')
    if (!given || given !== token) {
      return done(401, { ok: false, error: 'unauthorized' })
    }
    // 6) 到期
    if (nowFn() >= expiresAt) {
      return done(401, { ok: false, error: 'token_expired' })
    }
    // 5) 只挂 /state
    let pathname = '/'
    try {
      pathname = new URL(String(req.url ?? '/'), `http://${hostHeader}`).pathname
    } catch {
      return done(400, { ok: false, error: 'bad_url' })
    }
    if (pathname !== '/state') {
      return done(404, { ok: false, error: 'not_found' })
    }
    let snapshot
    try {
      snapshot = provider()
    } catch {
      return done(500, { ok: false, error: 'state_unavailable' })
    }
    return done(200, { ok: true, state: safeState({ ...snapshot, nowMs: nowFn(), uptimeMs: nowFn() - startedAt }) })
  })

  return new Promise((resolve) => {
    server.once('error', (error) => resolve({ ok: false, reason: error.message }))
    server.listen(Number(args.port ?? 0), host, () => {
      const addr = server.address()
      const actualPort = typeof addr === 'object' && addr ? addr.port : undefined
      const instance = {
        ok: true,
        host,
        port: actualPort,
        url: `http://${host}:${actualPort}/state`,
        get token() {
          return token
        },
        get expiresAt() {
          return expiresAt
        },
        rotate() {
          token = crypto.randomBytes(24).toString('hex')
          expiresAt = nowFn() + ttlMs
          return { token, expiresAt }
        },
        stop() {
          return new Promise((done) => {
            server.close(() => done())
            // 令牌立即失效
            token = ''
            expiresAt = 0
          })
        },
      }
      resolve(instance)
    })
  })
}
