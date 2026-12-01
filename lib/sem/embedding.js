/**
 * 向量通道：本地 ONNX 推理（`bge-small-zh-v1.5`，512 维）。
 *
 * 设计依据：v4.0 §4.3（sem 分量；无向量则 β=0）、§12.6（索引只用脱敏文本）、
 * §4.1（L-Sem 契约可替换后端）；用户 2026-11-18 定的口径②：**可选依赖 + 能力探测**。
 *
 * 三条硬约束（沿用旧实现里正确的部分）：
 * 1. **只认本地模型**：运行期不得联网下载；模型不在就返回 null，而不是退化成零向量。
 * 2. **失败 → null**：上层把 sem 记为不可用（β=0），绝不"返回零向量冒充命中"。
 * 3. **确定性**：同一文本 + 同一模型文件 → 同一向量（sha256 钉住模型，入库记录 model）。
 *
 * 与旧实现的两处**有意不同**（见 DEVIATIONS D-023）：
 * - 池化用 **CLS**（模型自带 `1_Pooling/config.json` 就是 `pooling_mode_cls_token: true`），
 *   旧实现用的 mean pooling 与模型声明不一致；
 * - query 侧加 **BGE 指令前缀**，document 侧不加（BGE 系列检索的官方用法）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { sha256Hex } from '../util/hash.js'

export const EMBEDDING_DIM = 512
export const MODEL_ID = 'bge-small-zh-v1.5'
/** BGE 中文检索的 query 侧指令前缀（document 侧不加） */
export const QUERY_PREFIX = '为这个句子生成表示以用于检索相关文章：'
export const MAX_TOKENS = 512

const PAD = 0
const UNK = 100
const CLS = 101
const SEP = 102

// ── 分词：BasicTokenizer + WordPiece（BERT 中文口径）─────────────
const isWhitespace = (ch) => /\s/.test(ch)
const isControl = (ch) => {
  const c = ch.charCodeAt(0)
  return (c === 0) || c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)
}
const isPunctuation = (ch) => {
  const c = ch.charCodeAt(0)
  if ((c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126)) return true
  return /[\u3000-\u303F\uFF00-\uFFEF\u2000-\u206F]/.test(ch)
}
const isCjk = (ch) => /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/.test(ch)

/** 基本切分：清理 → CJK 逐字加空格 → 小写 → 按标点切开 */
export function basicTokenize(text) {
  const out = []
  for (const raw of String(text ?? '')) {
    if (isControl(raw)) continue
    if (isWhitespace(raw)) {
      out.push(' ')
      continue
    }
    if (isCjk(raw)) {
      out.push(' ', raw, ' ') // CJK 单字独立成词
      continue
    }
    out.push(raw)
  }
  const normalized = out.join('').toLowerCase()
  const words = []
  let buf = ''
  const flush = () => {
    if (buf.trim()) words.push(buf.trim())
    buf = ''
  }
  for (const ch of normalized) {
    if (isWhitespace(ch)) {
      flush()
      continue
    }
    if (isPunctuation(ch)) {
      flush()
      words.push(ch)
      continue
    }
    buf += ch
  }
  flush()
  return words
}

/** WordPiece 贪心最长匹配 */
export function wordPiece(word, vocab, maxCharsPerWord = 100) {
  if (word.length > maxCharsPerWord) return [UNK]
  const ids = []
  let start = 0
  while (start < word.length) {
    let end = word.length
    let matched = null
    while (start < end) {
      let piece = word.slice(start, end)
      if (start > 0) piece = `##${piece}`
      if (vocab.has(piece)) {
        matched = piece
        break
      }
      end -= 1
    }
    if (matched === null) return [UNK]
    ids.push(vocab.get(matched))
    start = end
  }
  return ids
}

/** 完整编码：返回 {inputIds, attentionMask, tokenTypeIds}（长度含 [CLS]/[SEP]，不 padding） */
export function encode(text, vocab) {
  const ids = [CLS]
  for (const word of basicTokenize(text)) {
    for (const id of wordPiece(word, vocab)) {
      if (ids.length >= MAX_TOKENS - 1) break // 留 [SEP]
      ids.push(id)
    }
    if (ids.length >= MAX_TOKENS - 1) break
  }
  ids.push(SEP)
  return { inputIds: ids, attentionMask: ids.map(() => 1), tokenTypeIds: ids.map(() => 0) }
}

// ── 模型目录与运行时解析 ────────────────────────────────────────
/**
 * 解析本地模型。
 * @param {{modelDir?:string}} [opts]
 */
export function resolveModel(opts = {}) {
  const candidates = [
    opts.modelDir,
    process.env.DSH_MIND_MODEL_DIR,
    path.resolve(process.cwd(), 'models', 'bge-small-zh-onnx'),
    path.resolve(process.cwd(), '..', 'backup', 'models', 'bge-small-zh-onnx'),
  ].filter(Boolean)
  for (const dir of candidates) {
    const onnx = path.join(dir, 'onnx', 'model_quantized.onnx')
    const tok = path.join(dir, 'vocab.txt')
    if (fs.existsSync(onnx) && fs.existsSync(tok)) {
      return { ok: true, dir, onnxPath: onnx, vocabPath: tok, sha256: sha256Hex(fs.readFileSync(onnx)) }
    }
  }
  return { ok: false, reason: 'local_model_missing', tried: candidates }
}

/**
 * 解析 onnxruntime-node（可选依赖）。查找顺序：显式路径 → 本地 node_modules → 环境变量。
 * @param {{runtimePath?:string}} [opts]
 */
export async function resolveRuntime(opts = {}) {
  const specs = []
  if (opts.runtimePath) specs.push(pathToUrl(opts.runtimePath))
  if (process.env.DSH_MIND_ONNX_RUNTIME) specs.push(pathToUrl(process.env.DSH_MIND_ONNX_RUNTIME))
  specs.push('onnxruntime-node')
  for (const spec of specs) {
    try {
      const mod = await import(spec)
      if (mod && typeof mod.InferenceSession === 'function') return { ok: true, ort: mod, spec }
    } catch {
      /* 继续尝试下一个 */
    }
  }
  return { ok: false, reason: 'onnxruntime_unavailable' }
}

function pathToUrl(p) {
  const abs = path.resolve(p)
  const dir = abs.endsWith('.js') ? abs : path.join(abs, 'dist', 'index.js')
  return `file:///${dir.replace(/\\/g, '/')}`
}

/**
 * 创建 ONNX 向量提供者。
 * @param {{modelDir?:string, runtimePath?:string}} [opts]
 * @returns {Promise<{
 *   available:boolean, reason?:string, modelId:string, dim:number, modelSha256?:string,
 *   embed:(texts:string[], o?:{kind?:'query'|'doc'}) => Promise<(number[]|null)[]>,
 *   embedOne:(text:string, o?:{kind?:'query'|'doc'}) => Promise<number[]|null>,
 *   close:()=>Promise<void>
 * }>}
 */
export async function createOnnxEmbedder(opts = {}) {
  const model = resolveModel(opts)
  if (!model.ok) {
    return nullProvider(model.reason, { tried: model.tried })
  }
  const runtime = await resolveRuntime(opts)
  if (!runtime.ok) {
    return nullProvider(runtime.reason)
  }
  const lines = fs.readFileSync(model.vocabPath, 'utf8').split('\n')
  const vocab = new Map()
  lines.forEach((token, idx) => {
    if (token !== '') vocab.set(token.replace(/\r$/, ''), idx)
  })

  let session
  try {
    session = await runtime.ort.InferenceSession.create(model.onnxPath, { executionProviders: ['cpu'] })
  } catch (error) {
    return nullProvider(`session_create_failed:${error.message}`)
  }
  const hasTokenTypes = session.inputNames.includes('token_type_ids')

  /**
   * 前向：返回 CLS 向量（已 L2 归一）。
   *
   * **逐条前向、不做批内 padding**：实测（2026-11-18）同一文本放在 3 条的批次里与单独计算，
   * 向量最大分量差 1.28e-2——量化模型下 padding 会实质改变输出。记忆系统要求同一文本
   * 永远得到同一向量（golden 可复现、索引不漂移），因此这里牺牲批量吞吐换取确定性。
   *
   * @param {string[]} texts
   */
  async function embed(texts, o = {}) {
    const list = Array.from(texts ?? [])
    if (list.length === 0) return []
    const kind = o.kind ?? 'doc'
    const results = []
    for (const item of list) {
      const prepared = encode(kind === 'query' ? `${QUERY_PREFIX}${item ?? ''}` : String(item ?? ''), vocab)
      const seq = prepared.inputIds.length
      const ids = new BigInt64Array(seq)
      const mask = new BigInt64Array(seq)
      const types = new BigInt64Array(seq)
      for (let j = 0; j < seq; j++) {
        ids[j] = BigInt(prepared.inputIds[j])
        mask[j] = 1n
        types[j] = 0n
      }
      const feeds = {
        input_ids: new runtime.ort.Tensor('int64', ids, [1, seq]),
        attention_mask: new runtime.ort.Tensor('int64', mask, [1, seq]),
      }
      if (hasTokenTypes) feeds.token_type_ids = new runtime.ort.Tensor('int64', types, [1, seq])

      let out
      try {
        out = await session.run(feeds)
      } catch {
        results.push(null)
        continue
      }
      const hidden = out.last_hidden_state ?? out[session.outputNames[0]]
      if (!hidden || !hidden.data) {
        results.push(null)
        continue
      }
      const dim = hidden.dims?.[2] ?? EMBEDDING_DIM
      const data = hidden.data
      // CLS = 序列第 0 个位置
      const vec = new Array(dim)
      let norm = 0
      for (let d = 0; d < dim; d++) {
        const v = Number(data[d])
        vec[d] = v
        norm += v * v
      }
      norm = Math.sqrt(norm)
      if (!Number.isFinite(norm) || norm <= 0) {
        results.push(null)
        continue
      }
      for (let d = 0; d < dim; d++) vec[d] = vec[d] / norm
      results.push(vec)
    }
    return results
  }

  return {
    available: true,
    modelId: MODEL_ID,
    dim: session.outputNames.length > 0 ? EMBEDDING_DIM : EMBEDDING_DIM,
    modelSha256: model.sha256,
    modelDir: model.dir,
    runtime: runtime.spec,
    pooling: 'cls',
    queryPrefix: QUERY_PREFIX,
    embed,
    embedOne: async (text, o) => (await embed([text], o))[0] ?? null,
    async close() {
      try {
        await session?.release?.()
      } catch {
        /* ignore */
      }
    },
  }
}

function nullProvider(reason, extra = {}) {
  return {
    available: false,
    reason,
    ...extra,
    modelId: MODEL_ID,
    dim: EMBEDDING_DIM,
    embed: async (texts) => Array.from(texts ?? []).map(() => null),
    embedOne: async () => null,
    async close() {},
  }
}

/** 余弦（向量已归一，仍做防御性除法） */
export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return null
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na <= 0 || nb <= 0) return null
  return dot / Math.sqrt(na * nb)
}

/** float32 BLOB（512 维 = 2048 字节） */
export function toBlob(vec) {
  const f = new Float32Array(vec.length)
  for (let i = 0; i < vec.length; i++) f[i] = Number(vec[i])
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength)
}

/** 从存储读回（兼容 BLOB / TypedArray / JSON 文本三种历史形态） */
export function fromStored(raw) {
  if (!raw) return null
  if (Array.isArray(raw)) return raw
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    const buf = raw instanceof ArrayBuffer ? Buffer.from(raw) : Buffer.from(raw.buffer ?? raw, raw.byteOffset ?? 0, raw.byteLength ?? raw.length)
    if (buf.length % 4 !== 0) return null
    const f = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4)
    return Array.from(f)
  }
  if (typeof raw === 'string') {
    try {
      const arr = JSON.parse(raw)
      return Array.isArray(arr) ? arr : null
    } catch {
      return null
    }
  }
  return null
}
