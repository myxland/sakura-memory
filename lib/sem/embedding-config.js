/** v61 在线 embedding 配置读写；页面只拿 masked key。 */
import fs from 'node:fs'
import path from 'node:path'
import { loadOnlineConfig, DEFAULT_ONLINE_FILE } from './online-embedding.js'
import { resolveModel } from './embedding.js'

export function maskKey(key = '') {
  const s = String(key ?? '')
  if (!s) return ''
  if (s.length <= 10) return '****'
  return s.slice(0, 4) + '****' + s.slice(-4)
}

export function embeddingConfigView({ file = process.env.DSH_MIND_EMBEDDING_FILE ?? DEFAULT_ONLINE_FILE } = {}) {
  const online = loadOnlineConfig({ file })
  const local = resolveModel({ modelDir: process.env.DSH_MIND_MODEL_DIR ?? path.resolve(import.meta.dirname, '..', '..', 'models', 'bge-small-zh-onnx') })
  return {
    ok: true,
    local: { available: Boolean(local.ok), dir: local.ok ? local.dir : null, reason: local.reason ?? null },
    online: online.ok
      ? { configured: true, url: online.url, model: online.model, dim: online.dim || null, keyMasked: maskKey(online.key), prefer: online.prefer || 'local' }
      : { configured: false, reason: online.reason, prefer: 'local' },
    file,
  }
}

export function saveOnlineConfig({ key, url, model, dim, prefer } = {}, { file = process.env.DSH_MIND_EMBEDDING_FILE ?? DEFAULT_ONLINE_FILE } = {}) {
  const old = loadOnlineConfig({ file })
  const oldRaw = (() => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } })()
  const oldKey = old.ok ? old.key : (() => {
    const m = oldRaw.match(/^\s*(?:key|api[_-]?key)\s*[:：]\s*(\S+)/im)
    return m ? m[1] : ''
  })()
  const k = String(key ?? '').trim() || oldKey
  const u = String(url ?? '').trim().replace(/\/+$/, '')
  const m = String(model ?? '').trim()
  const d = Number(dim) || 0
  const p = String(prefer ?? 'local').toLowerCase() === 'online' ? 'online' : 'local'
  if (!k || !u || !m) return { ok: false, error: 'key/url/model 都必填' }
  try { new URL(u) } catch { return { ok: false, error: 'url 无效' } }
  const text = `key: ${k}\nopenApi兼容url: ${u}\n模型名称: ${m}\n维度: ${d || ''}\nprefer: ${p}\n`
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text, { mode: 0o600 })
    return { ok: true, ...embeddingConfigView({ file }) }
  } catch (error) { return { ok: false, error: error.message } }
}
