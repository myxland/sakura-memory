/**
 * L2 协调服务（进程内）：node:http 实现，零依赖。
 *
 * 设计依据：v4.0 §5.10 L2 档、§16.5-12/13/14/16。
 *
 * 端点（全部 JSON）：
 *   GET  /l2/health                     只读：服务身份与 revision
 *   GET  /l2/revision                   只读：当前 revision + 链头 + epoch
 *   POST /l2/challenge                  发放一次性挑战
 *   POST /l2/ticket                     用挑战换票据（六项绑定）
 *   POST /l2/attest                     取「当前 revision + 链头」的签名凭证（恢复前用）
 *   POST /l2/heads                      推进链头（**屏障打开时返回 409 busy**）
 *   POST /l2/barrier                    打开屏障（恢复期间冻结外部写入）
 *   POST /l2/barrier/close              关闭屏障
 *   POST /l2/settle                     结算一次恢复：同键幂等，revision 单调 +1
 *
 * 约束：
 * - 改动类端点必须带合法票据（票据一次性）。
 * - 状态文件在数据目录之外（keystore），不进备份。
 * - 屏障过期即失效；失效后调用方必须重新取 /l2/revision 再继续。
 */

import http from 'node:http'
import path from 'node:path'
import { createStateStore, mergeHeads, headsCover } from './state.js'
import { loadOrCreateSigningKey } from './keys.js'
import { buildTicket, signTicket, verifyTicket, DEFAULT_TTL_MS, TICKET_VERSION } from './protocol.js'
import { canonicalHash } from '../../util/hash.js'

/**
 * 启动服务。
 * @param {{ksDir:string, dataDir?:string, port?:number, host?:string, nowMs?:number, serviceVersion?:string}} args
 * @returns {Promise<{url:string, port:number, close:()=>Promise<void>, state:object, publicKeyB64:string, keyId:string}>}
 */
export async function startL2Server(args) {
  const ksDir = path.resolve(args.ksDir)
  const key = loadOrCreateSigningKey({ ksDir, dataDir: args.dataDir })
  const store = createStateStore({ ksDir })
  const serviceVersion = args.serviceVersion ?? 'mind/4'

  const ensureChallenge = (state, nowMs) => {
    const challenge = `ch_${canonicalHash({ t: nowMs, n: Math.random() }).slice(0, 24)}`
    state.challenges[challenge] = nowMs + DEFAULT_TTL_MS
    // 清掉过期的挑战，避免无限增长
    for (const [k, exp] of Object.entries(state.challenges)) {
      if (exp < nowMs) delete state.challenges[k]
    }
    return challenge
  }

  const activeBarrier = (state, nowMs) =>
    Object.entries(state.barriers).find(([, b]) => b.expiresAt > nowMs) ?? null

  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let raw = ''
      req.on('data', (c) => {
        raw += c
        if (raw.length > 1_000_000) reject(new Error('body too large'))
      })
      req.on('end', () => {
        if (!raw) return resolve({})
        try {
          resolve(JSON.parse(raw))
        } catch (error) {
          reject(new Error(`bad json: ${error.message}`))
        }
      })
      req.on('error', reject)
    })

  const server = http.createServer(async (req, res) => {
    const nowMs = args.nowMs ? args.nowMs() : Date.now()
    const send = (status, obj) => {
      const body = JSON.stringify(obj)
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
      res.end(body)
    }
    const url = new URL(req.url, 'http://127.0.0.1')
    const route = `${req.method} ${url.pathname}`

    try {
      if (route === 'GET /l2/health') {
        const s = store.read()
        return send(200, { ok: true, ...store.snapshot(), publicKeyB64: key.publicKeyB64, keyId: key.keyId })
      }

      if (route === 'GET /l2/revision') {
        const s = store.read()
        return send(200, { revision: s.revision, epoch: s.epoch, heads: s.heads, service_id: s.service_id })
      }

      if (route === 'POST /l2/challenge') {
        const challenge = store.mutate((s) => ensureChallenge(s, nowMs))
        return send(200, { challenge, exp: nowMs + DEFAULT_TTL_MS })
      }

      if (route === 'POST /l2/ticket') {
        const body = await readBody(req)
        const s = store.read()
        if (!body.challenge || !s.challenges[body.challenge]) return send(400, { error: { code: 'unknown_challenge' } })
        if (s.used_nonces.includes(body.challenge)) return send(409, { error: { code: 'challenge_used' } })
        if ((s.challenges[body.challenge] ?? 0) < nowMs) return send(410, { error: { code: 'challenge_expired' } })
        if (!body.core) return send(400, { error: { code: 'missing_core' } })
        const payload = buildTicket({
          serviceId: s.service_id,
          core: String(body.core),
          boot: String(body.boot ?? ''),
          backup: String(body.backup ?? ''),
          challenge: body.challenge,
          appVersion: String(body.version ?? serviceVersion),
          epoch: s.epoch,
          revision: s.revision,
          nowMs,
          ttlMs: body.ttlMs ?? DEFAULT_TTL_MS,
        })
        const ticket = signTicket(payload, key.privateKeyPem)
        store.mutate((st) => {
          st.used_nonces.push(body.challenge)
          delete st.challenges[body.challenge]
        })
        return send(200, { ticket, revision: s.revision, epoch: s.epoch })
      }

      if (route === 'POST /l2/attest') {
        const body = await readBody(req)
        const s = store.read()
        const payload = buildTicket({
          serviceId: s.service_id,
          core: String(body.core ?? ''),
          boot: String(body.boot ?? ''),
          backup: String(body.backup ?? ''),
          challenge: String(body.challenge ?? `at_${s.revision}`),
          appVersion: String(body.version ?? serviceVersion),
          epoch: s.epoch,
          revision: s.revision,
          nowMs,
          ttlMs: body.ttlMs ?? DEFAULT_TTL_MS,
        })
        const attestation = signTicket({ ...payload, heads: s.heads, v: TICKET_VERSION }, key.privateKeyPem)
        return send(200, { attestation })
      }

      if (route === 'POST /l2/verify') {
        const body = await readBody(req)
        const s = store.read()
        const cover = headsCover(s.heads, body.heads ?? [])
        return send(200, {
          ok: cover.ok,
          stale: !cover.ok,
          mismatches: cover.mismatches,
          revision: s.revision,
          epoch: s.epoch,
        })
      }

      if (route === 'POST /l2/heads') {
        const body = await readBody(req)
        const barrier = activeBarrier(store.read(), nowMs)
        if (barrier) return send(409, { error: { code: 'barrier_active', barrierId: barrier[0] } })
        const s = store.read()
        const check = verifyTicket({
          ticket: body.ticket,
          publicKeyB64: key.publicKeyB64,
          expect: {
            serviceId: s.service_id,
            core: body.core,
            boot: body.boot,
            backup: body.backup,
            appVersion: body.version ?? serviceVersion,
            minEpoch: s.epoch,
            nowMs,
            checkChallengeReplay: false,
            usedTickets: s.used_tickets,
          },
        })
        if (!check.ok) return send(403, { error: { code: check.reason } })
        const rev = store.mutate((st) => {
          st.used_tickets.push(canonicalHash(check.payload))
          mergeHeads(st.heads, body.heads ?? [])
          st.revision += 1
          return { revision: st.revision, ticketFingerprint: canonicalHash(check.payload) }
        })
        return send(200, { revision: rev.revision })
      }

      if (route === 'POST /l2/barrier') {
        const body = await readBody(req)
        const id = `b_${canonicalHash({ t: nowMs, h: body.holder ?? '' }).slice(0, 16)}`
        const ttl = Math.min(Math.max(1000, Number(body.ttlMs ?? 60000)), 30 * 60 * 1000)
        const out = store.mutate((st) => {
          st.barriers[id] = { holder: String(body.holder ?? 'unknown'), openedAt: nowMs, expiresAt: nowMs + ttl, revision: st.revision }
          return { barrierId: id, expiresAt: nowMs + ttl, revision: st.revision }
        })
        return send(200, out)
      }

      if (route === 'POST /l2/barrier/close') {
        const body = await readBody(req)
        const closed = store.mutate((st) => {
          if (!st.barriers[body.barrierId]) return false
          delete st.barriers[body.barrierId]
          return true
        })
        return send(closed ? 200 : 404, closed ? { closed: true } : { error: { code: 'no_such_barrier' } })
      }

      if (route === 'POST /l2/settle') {
        const body = await readBody(req)
        const s0 = store.read()
        // 同键幂等：重复结算返回第一次的 revision，不再 +1（§16.5-14）
        if (body.key && s0.settled[body.key] !== undefined) {
          return send(200, { revision: s0.settled[body.key], idempotent: true })
        }
        const out = store.mutate((st) => {
          mergeHeads(st.heads, body.heads ?? [])
          st.revision += 1
          if (body.key) st.settled[body.key] = st.revision
          if (body.barrierId) delete st.barriers[body.barrierId]
          return { revision: st.revision, idempotent: false }
        })
        return send(200, out)
      }

      return send(404, { error: { code: 'not_found', route } })
    } catch (error) {
      return send(500, { error: { code: 'internal', message: error.message } })
    }
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(args.port ?? 0, args.host ?? '127.0.0.1', resolve)
  })
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0

  return {
    url: `http://${args.host ?? '127.0.0.1'}:${port}`,
    port,
    publicKeyB64: key.publicKeyB64,
    keyId: key.keyId,
    state: store,
    async close() {
      await new Promise((resolve) => server.close(resolve))
    },
  }
}
