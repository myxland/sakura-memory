/** NapCat 原生入站：只绑回环、自带 token、只收 OneBot POST；不依赖 DSH Web token。 */
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { normalizeOneBot } from './qq.js'
import { acceptInbound } from './inbox.js'
import { archiveInboundEvent } from '../archive/ingest.js'

export const DEFAULT_INGRESS_PORT = 3010
export const MAX_BODY_BYTES = 2 * 1024 * 1024
const TOKEN_FILE = 'napcat-ingress.token'

function readToken(dataDir) {
  try { const v = fs.readFileSync(path.join(dataDir, TOKEN_FILE), 'utf8').trim(); if (v) return v } catch { /* create */ }
  const v = crypto.randomBytes(24).toString('hex')
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(path.join(dataDir, TOKEN_FILE), v, { mode: 0o600 })
  } catch { /* keep in memory */ }
  return v
}

export function startNapcatIngress({ dataDir, port = DEFAULT_INGRESS_PORT, host = '127.0.0.1', token, nowMs, db, configProvider = null, onInbound = null } = {}) {
  if (!dataDir || typeof dataDir !== 'string') return { ok: false, reason: 'missing_data_dir' }
  if (host !== '127.0.0.1' && host !== '::1') return { ok: false, reason: 'host_must_be_loopback' }
  const secret = String(token || readToken(dataDir))
  let database = db ?? null
  const getDb = () => database
  const server = http.createServer((req, res) => {
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
    const hostHeader = String(req.headers.host ?? '')
    const actualPort = server.address()?.port
    if (![`127.0.0.1:${actualPort}`, `localhost:${actualPort}`, `[::1]:${actualPort}`].includes(hostHeader)) return send(421, { ok: false, error: 'bad_host' })
    if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true })
    if (req.method !== 'POST') return send(405, { ok: false, error: 'method_not_allowed' })
    const given = String(req.headers['x-dsh-token'] ?? req.headers['x-napcat-token'] ?? String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''))
    const signature = String(req.headers['x-signature'] ?? '')
    const signatureOk = (rawBody) => {
      if (!signature.startsWith('sha1=')) return false
      const expected = 'sha1=' + crypto.createHmac('sha1', secret).update(rawBody).digest('hex')
      return expected === signature
    }
    let body = ''
    req.on('data', (chunk) => { body += chunk; if (body.length > MAX_BODY_BYTES) { req.destroy() } })
    req.on('end', () => {
      if (body.length > MAX_BODY_BYTES) return send(413, { ok: false, error: 'payload_too_large' })
      if (given !== secret && !signatureOk(body)) return send(403, { ok: false, error: 'bad_token' })
      let raw
      try { raw = JSON.parse(body || '{}') } catch { return send(400, { ok: false, error: 'bad_json' }) }
      const event = raw?.event ?? raw
      if (event?.post_type && event.post_type !== 'message') return send(200, { ok: true, ignored: event.post_type })
      const n = normalizeOneBot(event)
      if (!n.conversationId || !n.text) return send(400, { ok: false, error: 'bad_event' })
      const cfg = typeof configProvider === 'function' ? (configProvider() ?? {}) : null
      if (cfg) {
        if (cfg.enabled !== true) return send(200, { ok: true, ignored: 'channel_disabled' })
        if (Array.isArray(cfg.allowlist) && cfg.allowlist.length && !cfg.allowlist.includes(n.conversationId)) return send(200, { ok: true, ignored: 'not_allowlisted' })
      }
      const d = getDb()
      if (!d) return send(503, { ok: false, error: 'db_unavailable' })
      const r = acceptInbound(d, n, { nowMs: Number.isFinite(nowMs) ? nowMs : Date.now() })
      if (r.ok && r.duplicate !== true) {
        try { archiveInboundEvent({ dataDir }, n, { nowMs: Date.now() }) } catch { /* archive failure must not drop inbox */ }
        if (typeof onInbound === 'function') { try { Promise.resolve(onInbound(n, r)).catch(() => {}) } catch { /* auto reply must not break ingress */ } }
      }
      return send(200, { ok: r.ok, id: r.id, duplicate: r.duplicate })
    })
  })
  return new Promise((resolve) => {
    server.once('error', (error) => resolve({ ok: false, reason: error.code || 'listen_failed' }))
    server.listen(Number(port) || 0, host, () => {
      resolve({
        ok: true,
        host,
        port: server.address()?.port ?? null,
        url: `http://${host}:${server.address()?.port}/api/dsh-mind/napcat`,
        token: secret,
        stop: () => new Promise((r) => server.close(() => r())),
      })
    })
  })
}

export function attachNapcatDb(ingress, db) {
  if (ingress && typeof ingress === 'object') ingress.db = db
  return ingress
}
