/**
 * 最小 HTTP 层（A1 裁决）——把 `core/route-diag.js` 的路由表**真的**挂到 HTTP 上。
 *
 * 为什么要这层：此前只有 handler + 路由表，"诊断端点是否可用"无法判；
 * 判据 `T-06d` 只能证明"内部入口 `diagBoot` 同源"，不能证明真实路由存在。
 *
 * 本文件**刻意做小**，只承诺设计里明确的一件：`GET /api/diag/boot`。
 *   · 鉴权：环境变量 `PERSONAL_MEMORY_TOKEN`（未设置 = 只允许 localhost 回环，不裸奔）；
 *   · 状态码：成功 200；未授权 401；方法不对 405；路径不存在 404；内部异常走 §9.3 映射；
 *   · JSON：`{ status:200, body:{ checks:[{key,no,name,level,ok}], ... } }`（与 `diagBoot` 同源，不另写一份）；
 *   · 错误体：`failEnvelope()`（§9.3 五字段），不手搓。
 *
 * 不做什么（避免悄悄扩权）：不做写接口、不做静态资源、不做多路由框架。
 */
import http from 'node:http'
import { failEnvelope, PUBLIC_CODES } from './errors.js'

/** 由错误目录构造信封（不手搓 code/retryable，避免与 §9.3 漂移） */
function envelopeOf(code, reason, message, requestId) {
  const meta = PUBLIC_CODES[code]
  return { ok: false, status: meta.http, error: { code, reason_code: reason, message, retryable: meta.retryable, request_id: requestId ?? null } }
}
import { diagBoot } from './assembly.js'
import { ROUTES } from './route-diag.js'

export const DIAG_ROUTE = Object.freeze({ method: 'GET', path: '/api/diag/boot' })

/** 鉴权：设置 token 时必须匹配；未设置 token 时只接受回环地址 */
export function authorize(req, { token = process.env.PERSONAL_MEMORY_TOKEN ?? null } = {}) {
  if (token) {
    const got = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '')
    return got === token ? { ok: true, via: 'token' } : { ok: false, reason: 'BAD_TOKEN' }
  }
  const remote = String(req.socket?.remoteAddress ?? '')
  const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
  return loopback ? { ok: true, via: 'loopback' } : { ok: false, reason: 'TOKEN_REQUIRED' }
}

/**
 * 创建一个"只读诊断"HTTP server（不 listen；由调用方决定端口与生命周期）。
 * @returns {import('node:http').Server}
 */
export function createServer({ db, nowMs = 0, token = process.env.PERSONAL_MEMORY_TOKEN ?? null } = {}) {
  return http.createServer((req, res) => {
    const url = String(req.url ?? '/')
    const pathOnly = url.split('?')[0]
    const method = String(req.method ?? 'GET').toUpperCase()

    const send = (status, obj) => {
      const body = JSON.stringify(obj)
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
      res.end(body)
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
    // 鉴权 → 401
    const auth = authorize(req, { token })
    if (!auth.ok) {
      return send(401, envelopeOf('POLICY_DENIED', 'PRIVACY_DENIED', `未授权（${auth.reason}）`, null))
    }
    // 正常：与内部入口**同源**（直接调 diagBoot，不另写一份清单）
    try {
      const body = diagBoot({ db, nowMs })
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
