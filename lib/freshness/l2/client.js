/**
 * L2 客户端：只做「取/推」，**验签在调用方同步完成**。
 *
 * 设计依据：v4.0 §16.5-12/13/14/16。
 *
 * 为什么网络是异步、验签是同步：
 * 恢复流程（`lib/port/restore.js`）是同步实现；把「取凭证」放在异步的外围，
 * 把「验凭证」放在同步的判定里，既不用重写恢复流程，也不把信任交给网络返回。
 *
 * 约束：
 * - 客户端**不**信任 `baseUrl` 返回的任何"验证成功"字段；只取回凭证，由
 *   `verifyAttestationSync(ticket, pinnedPublicKey)` 判定。
 * - 公钥由调用方钉住（`pinnedPublicKeyB64`），不从服务响应里采纳。
 */

const JSON_HEADERS = { 'content-type': 'application/json' }

async function post(baseUrl, path, body) {
  const res = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body ?? {}) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(`${path} → ${res.status} ${json?.error?.code ?? ''}`.trim())
    error.code = json?.error?.code ?? `http_${res.status}`
    error.status = res.status
    throw error
  }
  return json
}

async function get(baseUrl, path) {
  const res = await fetch(`${baseUrl}${path}`)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(`${path} → ${res.status}`)
    error.status = res.status
    throw error
  }
  return json
}

/**
 * 建客户端。
 * @param {{baseUrl:string, pinnedPublicKeyB64:string, timeoutMs?:number}} args
 */
export function createL2Client(args) {
  const baseUrl = args.baseUrl.replace(/\/$/, '')
  const pinned = args.pinnedPublicKeyB64

  /** 拿一次性挑战 */
  const challenge = () => post(baseUrl, '/l2/challenge', {})

  /** 用挑战换票据 */
  const ticket = async (ctx = {}) => {
    const ch = await challenge()
    const out = await post(baseUrl, '/l2/ticket', {
      challenge: ch.challenge,
      core: ctx.core,
      boot: ctx.boot,
      backup: ctx.backup,
      version: ctx.version,
      ttlMs: ctx.ttlMs,
    })
    return { ...out, challenge: ch.challenge }
  }

  return {
    baseUrl,
    publicKeyB64: pinned,
    health: () => get(baseUrl, '/l2/health'),
    revision: () => get(baseUrl, '/l2/revision'),
    challenge,
    ticket,
    /** 取恢复用签名凭证（含 revision 与链头） */
    attest: async (ctx = {}) => {
      const out = await post(baseUrl, '/l2/attest', {
        core: ctx.core,
        boot: ctx.boot,
        backup: ctx.backup,
        version: ctx.version,
        ttlMs: ctx.ttlMs,
      })
      return out.attestation
    },
    /** 推进链头（删除后锚定）；屏障打开时会抛 barrier_active */
    pushHeads: async (ctx = {}) => {
      const t = await ticket(ctx)
      return post(baseUrl, '/l2/heads', {
        ticket: t.ticket,
        core: ctx.core,
        boot: ctx.boot,
        backup: ctx.backup,
        version: ctx.version,
        heads: ctx.heads ?? [],
      })
    },
    openBarrier: (ctx = {}) => post(baseUrl, '/l2/barrier', { holder: ctx.holder, ttlMs: ctx.ttlMs }),
    closeBarrier: (barrierId) => post(baseUrl, '/l2/barrier/close', { barrierId }),
    settle: (ctx = {}) => post(baseUrl, '/l2/settle', { key: ctx.key, heads: ctx.heads ?? [], barrierId: ctx.barrierId }),
    verify: (ctx = {}) => post(baseUrl, '/l2/verify', { heads: ctx.heads ?? [] }),
  }
}
