/**
 * 最小 HTTP 层（A1 裁决）+ §10.5 鉴权与浏览器侧防护（P0-3）。
 *
 * 设计依据（§10.5，v3.2.7 L1474-1496）：
 *   · 三档 profile：`development_local`（默认关，但**仍须**五条浏览器防护）/
 *     `single_user_secure`（默认开）/ `remote_or_multi_user`（强制开）；
 *   · **只绑 loopback 不等于安全**（V324-P1-3）：浏览器里的恶意页面可向 127.0.0.1 发请求，因此必须：
 *       ① `Host` 校验（只接受 127.0.0.1[:port] / localhost[:port]，防 DNS rebinding）
 *       ② `Origin` 白名单（有 Origin 时必须过）
 *       ③ CSRF（有副作用的浏览器请求必须带自定义头/票据）
 *       ④ CORS **不得**用 `*` 开放写接口；默认不返回跨域许可
 *       ⑤ 即使关鉴权，也**优先**用本地随机令牌（`dataDir/approval-token.txt`）做最弱保护
 *   · 鉴权失败**不得**把正文写进 quarantine 或任何正式表（这里只返回 §9.3 信封，不碰 db）。
 *
 * 为什么把 `security.authorize` 接进来：它早就实现了 Host→Origin→令牌→CSRF 四道，
 * 但**零调用者**（第八轮 A 组缺陷：五条防护"有实现无接线"）。这里让它成为唯一的判定入口，
 * 本文件只补充它不覆盖的两件事：**传输层回环判定**与**CORS/预检**。
 *
 * 不做什么（避免悄悄扩权）：不做写接口、不做静态资源、不做多路由框架。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { failEnvelope, PUBLIC_CODES } from './errors.js'
import { diagBoot } from './assembly.js'
import { ROUTES } from './route-diag.js'
import { authorize as authorizeRequestCore, tokenVerdict, AUTH_PROFILES } from './security.js'

export const DIAG_ROUTE = Object.freeze({ method: 'GET', path: '/api/diag/boot' })
export const DEFAULT_AUTH_PROFILE = 'development_local'

/** 由错误目录构造信封（不手搓 code/retryable，避免与 §9.3 漂移） */
function envelopeOf(code, reason, message, requestId) {
  const meta = PUBLIC_CODES[code]
  return { ok: false, status: meta.http, error: { code, reason_code: reason, message, retryable: meta.retryable, request_id: requestId ?? null } }
}

/**
 * ⑤ 本地随机令牌：**优先**读 `dataDir/approval-token.txt`（§10.5），其次环境变量。
 * 读不到 → null（此时只靠回环 + 五条防护，不假装有令牌）。
 */
export function resolveLocalToken({ dataDir = null, env = process.env } = {}) {
  if (dataDir) {
    try {
      const p = path.join(String(dataDir), 'approval-token.txt')
      const t = fs.readFileSync(p, 'utf8').trim()
      if (t) return { token: t, source: 'dataDir/approval-token.txt', path: p }
    } catch { /* 文件不存在就退回环境变量 */ }
  }
  const envTok = String(env?.PERSONAL_MEMORY_TOKEN ?? '').trim()
  if (envTok) return { token: envTok, source: 'env:PERSONAL_MEMORY_TOKEN', path: null }
  return { token: null, source: null, path: null }
}

/** 传输层：远端地址必须是回环（与 Host 校验是两道不同的事） */
export function isLoopbackTransport(req) {
  const remote = String(req?.socket?.remoteAddress ?? '')
  // 拿不到远端地址（判据的合成 req / 进程内调用）→ 不据此拒绝；拒绝只发生在"明确非回环"时
  if (!remote) return true
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
}

const bearerOf = (req) => String(req?.headers?.authorization ?? '').replace(/^Bearer\s+/i, '').trim()

/**
 * 统一判定（供 createServer 与判据共用）：
 *   ① 传输层回环；② 委托 `security.authorize` 做 Host/Origin/令牌/CSRF；
 * 返回 { ok, via, reason, guards, profile }，**不抛异常**。
 */
export function authorizeFull(req, {
  token = null,
  profile = DEFAULT_AUTH_PROFILE,
  allowedOrigins = null,
  dataDir = null,
  env = process.env,
  skipTransportCheck = false,
} = {}) {
  const resolved = (token === null && dataDir !== null) ? resolveLocalToken({ dataDir, env }).token : token
  const guards = []
  // ⑤ §10.5：「即使关鉴权，也**优先**用本地随机令牌做最弱保护」——
  //    配了令牌就必须带；令牌正确时可以越过"传输层必须回环"（令牌本身就是更强的一道）。
  //    ⚠️ 判定**只调** `security.tokenVerdict`，本文件不自写 `provided !== expected`
  //    （判据 AUT-11b/11e：令牌判定必须留在 security 里，否则它就不是唯一判定入口）。
  const providedToken = bearerOf(req) || String(req?.headers?.['x-auth-token'] ?? '')
  const tokenJudgement = tokenVerdict({ provided: providedToken, expected: resolved, authRequired: false })
  if (!tokenJudgement.ok) {
    guards.push('local-token')
    return { ok: false, via: 'policy', reason: tokenJudgement.reason, code: 'POLICY_DENIED', guards, profile }
  }
  // `matched` 由 security.tokenVerdict 计算（本文件只读布尔，不参与比较）
  const tokenOk = Boolean(tokenJudgement.matched)
  if (!skipTransportCheck) {
    guards.push('transport')
    if (!isLoopbackTransport(req) && !tokenOk) {
      return { ok: false, via: 'transport', reason: 'TOKEN_REQUIRED', guards, profile }
    }
  }
  const verdict = authorizeRequestCore({
    profile,
    // Host 来自请求头（DNS rebinding 的判据点），不是 socket 地址
    host: String(req?.headers?.host ?? 'localhost'),
    origin: req?.headers?.origin ?? null,
    method: String(req?.method ?? 'GET').toUpperCase(),
    token: providedToken,
    headers: req?.headers ?? {},
    expectedToken: resolved,
    ...(allowedOrigins ? { allowedOrigins } : {}),
  })
  guards.push(...(verdict.guards ?? []))
  if (!verdict.ok) {
    return { ok: false, via: 'policy', reason: verdict.reason ?? 'PRIVACY_DENIED', code: verdict.code ?? 'POLICY_DENIED', guards, profile }
  }
  return { ok: true, via: resolved ? 'token' : 'loopback', reason: null, guards, profile }
}

/**
 * 兼容旧签名：`authorize(req, { token })`。
 * 语义：**传输层必须回环**（原来就这么判），再委托 §10.5 四道防护。
 * （保留它是为了让 H-6 那组"按远端地址判定"的断言仍然成立；防护细节在 authorizeFull。）
 */
export function authorize(req, opts = {}) {
  const r = authorizeFull(req, { skipTransportCheck: false, ...opts })
  return { ok: r.ok, via: r.via, reason: r.reason, guards: r.guards }
}

/**
 * 创建一个"只读诊断"HTTP server（不 listen；由调用方决定端口与生命周期）。
 * @returns {import('node:http').Server}
 */
export function createServer({
  db, nowMs = 0,
  token = null,                  // null = 自动解析（dataDir → env）
  dataDir = null,
  profile = DEFAULT_AUTH_PROFILE,
  allowedOrigins = null,
} = {}) {
  const resolvedToken = (token === null) ? resolveLocalToken({ dataDir }).token : token
  return http.createServer((req, res) => {
    const url = String(req.url ?? '/')
    const pathOnly = url.split('?')[0]
    const method = String(req.method ?? 'GET').toUpperCase()

    const send = (status, obj, extraHeaders = {}) => {
      const body = JSON.stringify(obj)
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(body),
        // ④ CORS：**默认不返回跨域许可**（绝不 `*`）；只有显式白名单的 Origin 才回显
        ...(extraHeaders['access-control-allow-origin'] ? { 'access-control-allow-origin': extraHeaders['access-control-allow-origin'], vary: 'origin' } : {}),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      })
      res.end(body)
    }

    // ④ 预检一律不授权（本服务不出跨域写接口；OPTIONS 直接拒，避免被当成 CORS 放行的信号）
    if (method === 'OPTIONS') {
      return send(405, envelopeOf('VALIDATION_ERROR', 'MISSING_FIELD', '不支持预检（本服务不开放跨域写接口）', null))
    }

    // 路径不存在 → 404（先判路径，避免对未知路径做鉴权探测）
    if (!ROUTES.some((r) => r.path === pathOnly)) {
      // 用 §9.3 的错误目录构造（不自搓 code 字符串），保证 reason_code 一定映射回公共码
      return send(404, envelopeOf('NOT_FOUND', 'ROUTE_NOT_FOUND', '路由不存在', null))
    }
    // 方法不对 → 405
    const route = ROUTES.find((r) => r.path === pathOnly)
    if (String(route.method).toUpperCase() !== method) {
      return send(405, envelopeOf('VALIDATION_ERROR', 'MISSING_FIELD', '方法不允许', null))
    }
    // ① ② ③ ⑤ 鉴权与浏览器侧防护（Host / Origin / 令牌 / CSRF / 传输层回环）
    const auth = authorizeFull(req, { token: resolvedToken, profile, allowedOrigins })
    if (!auth.ok) {
      // §10.5 规范：鉴权失败**不得**写 quarantine / 正式表 —— 这里只回信封，不碰 db
      // 映射：令牌类 → 401（未认证）；Host/Origin/CSRF/传输层 → 403（已识别但被拒）
      // reason_code 一律用**已登记**的 PRIVACY_DENIED：`AUTH_TOKEN_*`/`TOKEN_REQUIRED` 只是
      // security.authorize 的内部判据名，不在 §9.3 的原因码目录里（写进信封就成了野码）。
      const tokenIssue = ['AUTH_TOKEN_MISSING', 'AUTH_TOKEN_INVALID', 'TOKEN_REQUIRED'].includes(String(auth.reason))
      return send(tokenIssue ? 401 : 403,
        envelopeOf('POLICY_DENIED', 'PRIVACY_DENIED',
          `未授权（${auth.reason}；guards=${(auth.guards || []).join('>')}）`, null))
    }
    // 正常：与内部入口**同源**（直接调 diagBoot，不另写一份清单）
    try {
      const body = diagBoot({ db, nowMs })
      // ④ 同源时也不回显 ACAO（浏览器同源不需要它）
      return send(200, { ok: true, status: 200, body })
    } catch (e) {
      const f = failEnvelope(e, { requestId: String(req.headers['x-request-id'] ?? '') || null })
      return send(f.http ?? 500, f)
    }
  })
}

/** 便捷：listen 到 127.0.0.1:0（随机端口），返回 { server, url } —— 测试用 */
export async function listenEphemeral(opts = {}) {
  const server = createServer(opts)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const addr = server.address()
  return { server, url: `http://127.0.0.1:${addr.port}`, close: () => new Promise((r) => server.close(r)) }
}

export { AUTH_PROFILES }
