/**
 * V（向量）通道的**本地推理供给层**（P-7 之后实现 V 的第一块）。
 *
 * 设计约束（必须遵守，否则就是假绿）：
 *   · **只用本地模型**：`env.allowRemoteModels = false`，模型目录 `models/bge-small-zh-onnx`；
 *     运行期不得联网下载（否则"本地模型"名不副实，且离线环境直接失效）。
 *   · **算不出来时必须"退化退出"**，不得返回零向量冒充命中：失败 → `null`，
 *     由上层把 V 登记为 `disabled`（`CHANNEL_AVAILABILITY`）而不是"命中但分数 0"。
 *   · **确定性**：同一文本、同一模型 → 同一向量（`normalize: true`，mean pooling）。
 *
 * 依赖：`@huggingface/transformers`（transformers.js）+ 本地 ONNX 权重
 *      `models/bge-small-zh-onnx/onnx/model_quantized.onnx`（约 24 MB，量化版）。
 */
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(HERE, '..')
export const MODEL_DIR = path.join(REPO_ROOT, 'models', 'bge-small-zh-onnx')
export const MODEL_ID = 'bge-small-zh-v1.5'
export const EMBEDDING_DIM = 512

/** 本地模型是否就位（只看文件，不加载运行时） */
export function localModelStatus() {
  const onnx = path.join(MODEL_DIR, 'onnx', 'model_quantized.onnx')
  const tok = path.join(MODEL_DIR, 'tokenizer.json')
  const ok = fs.existsSync(onnx) && fs.existsSync(tok)
  return {
    available: ok,
    dir: MODEL_DIR,
    model: MODEL_ID,
    dim: EMBEDDING_DIM,
    reason: ok ? null : 'local_model_missing',
  }
}

let pipePromise = null
let runtimeUnavailable = null

/**
 * 懒加载 pipeline（首次调用约 1–2 s，之后复用）。
 * 任何加载失败都**缓存失败原因**并返回 null —— 不在每次召回时重试（既慢又会刷日志）。
 */
async function getPipe() {
  if (runtimeUnavailable) return null
  if (pipePromise) return pipePromise
  pipePromise = (async () => {
    const st = localModelStatus()
    if (!st.available) { runtimeUnavailable = 'local_model_missing'; return null }
    try {
      const mod = await import('@huggingface/transformers')
      const { pipeline, env } = mod
      env.allowRemoteModels = false          // 只认本地
      env.allowLocalModels = true
      env.localModelPath = path.join(REPO_ROOT, 'models')
      // 目录名与模型 id 对齐：models/bge-small-zh-onnx ↔ id 'bge-small-zh-onnx'
      const p = await pipeline('feature-extraction', 'bge-small-zh-onnx', { dtype: 'q8' })
      return p
    } catch (e) {
      runtimeUnavailable = `runtime_load_failed:${e && e.message ? e.message : e}`
      return null
    }
  })()
  return pipePromise
}

/** 反映射：加载失败原因（供登记/诊断，不抛） */
export function embeddingRuntimeStatus() {
  const st = localModelStatus()
  if (!st.available) return { ...st, runtime: null }
  return { ...st, runtime: runtimeUnavailable }
}

/**
 * 文本 → 向量（512 维，已 L2 归一）。
 * @returns {Promise<number[]|null>} 失败返回 null（**不返回零向量**）
 */
export async function embedText(text) {
  const p = await getPipe()
  if (!p) return null
  try {
    const out = await p(String(text ?? ''), { pooling: 'mean', normalize: true })
    const arr = Array.from(out.data ?? [])
    return arr.length === EMBEDDING_DIM ? arr.map((x) => Number(x)) : null
  } catch { return null }
}

/** 批量（顺序执行，避免并发把内存打满；失败项为 null 而不是零向量） */
export async function embedTexts(texts) {
  const out = []
  for (const t of Array.from(texts || [])) out.push(await embedText(t))
  return out
}

/** 余弦相似度（向量已归一，等价于点积；仍做防御性除法） */
export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return null
  let dot = 0; let na = 0; let nb = 0
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]
  }
  if (na <= 0 || nb <= 0) return null
  return dot / Math.sqrt(na * nb)
}

/** 把向量写库（存在则覆盖；只写"这一模型"的那一行） */
export function saveEmbeddings(db, rows, model = MODEL_ID, at = new Date(0).toISOString()) {
  const st = db.prepare(`INSERT INTO memory_embeddings (memory_id, model, dim, vec, created_at)
    VALUES (?,?,?,?,?)
    ON CONFLICT(memory_id, model) DO UPDATE SET dim=excluded.dim, vec=excluded.vec, created_at=excluded.created_at`)
  let n = 0
  for (const r of Array.from(rows || [])) {
    if (!r || !Array.isArray(r.vec) || r.vec.length !== EMBEDDING_DIM) continue
    // **float32 BLOB（小端连续）**：比 JSON 文本小 5 倍、读快 4–17 倍（实测见 docs/向量存储选型.md）
    st.run(String(r.memoryId ?? r.id), model, EMBEDDING_DIM, toBlob(r.vec), at)
    n += 1
  }
  return n
}

/** number[] → float32 BLOB（2048 B @512 维） */
export function toBlob(vec) {
  const f = new Float32Array(vec.length)
  for (let i = 0; i < vec.length; i += 1) f[i] = Number(vec[i])
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength)
}

/**
 * 读回一行向量：**兼容三种历史形态**
 *   · BLOB(float32) —— 当前写入口径；
 *   · ArrayBuffer/TypedArray —— 驱动差异；
 *   · TEXT(JSON) —— 早期行，仍能读（迁移不必强制）。
 * 坏行返回 null，**不返回零向量**。
 */
export function fromStored(raw) {
  if (raw == null) return null
  if (typeof raw === 'string') {
    try { const v = JSON.parse(raw); return Array.isArray(v) && v.length === EMBEDDING_DIM ? v.map(Number) : null } catch { return null }
  }
  if (raw instanceof ArrayBuffer) raw = new Uint8Array(raw)
  if (ArrayBuffer.isView(raw)) {
    if (raw.byteLength % 4 !== 0 || raw.byteLength / 4 !== EMBEDDING_DIM) return null
    // 复制一份，避免对齐问题（Buffer 的 byteOffset 可能不是 4 的倍数）
    const buf = new Uint8Array(raw.byteLength)
    buf.set(new Uint8Array(raw.buffer ?? raw, raw.byteOffset ?? 0, raw.byteLength))
    const f = new Float32Array(buf.buffer, 0, EMBEDDING_DIM)
    return Array.from(f)
  }
  return null
}

/** 读库里的向量（返回 Map<memoryId, number[]>） */
export function loadEmbeddings(db, ids = null, model = MODEL_ID) {
  const out = new Map()
  const rows = ids
    ? db.prepare(`SELECT memory_id, vec FROM memory_embeddings WHERE model = ? AND memory_id IN (${Array.from(ids).map(() => '?').join(',')})`).all(model, ...Array.from(ids).map(String))
    : db.prepare('SELECT memory_id, vec FROM memory_embeddings WHERE model = ?').all(model)
  for (const r of rows) {
    const v = fromStored(r.vec)   // 兼容 BLOB(float32) / TypedArray / 早期 JSON 文本；坏行 → null
    if (v) out.set(String(r.memory_id), v)
  }
  return out
}

/** 缺向量的记忆 id（供宿主/维护任务补算） */
export function missingEmbeddingIds(db, model = MODEL_ID, limit = 200) {
  const rows = db.prepare(`SELECT m.id FROM memories m
    LEFT JOIN memory_embeddings e ON e.memory_id = m.id AND e.model = ?
    WHERE e.memory_id IS NULL AND m.status IN ('active','dormant')
    ORDER BY m.id LIMIT ?`).all(model, Number(limit) || 200)
  return rows.map((r) => String(r.id))
}

/**
 * B4：补算缺失向量（**异步**，由宿主/调度调用；`assembleContext` 与 `memory.maintain` 都是同步的，不能在里面 await）。
 *
 * @returns {{ scanned:number, embedded:number, failed:number, model:string }}
 */
export async function backfill(db, { limit = 200, model = MODEL_ID, at = new Date(0).toISOString(), textOf = null } = {}) {
  const ids = missingEmbeddingIds(db, model, limit)
  let embedded = 0
  let failed = 0
  for (const id of ids) {
    const row = (() => { try { return db.prepare('SELECT id, gist, detail FROM memories WHERE id = ?').get(id) } catch { return null } })()
    const text = textOf ? textOf(row) : `${String(row?.gist ?? '')}\n${String(row?.detail ?? '')}`.trim()
    const v = await embedText(text || id)
    if (!v) { failed += 1; continue }
    saveEmbeddings(db, [{ memoryId: id, vec: v }], model, at)
    embedded += 1
  }
  return { scanned: ids.length, embedded, failed, model }
}
