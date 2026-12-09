/**
 * 文本处理：分词（token）与相似度。索引与查询必须共用同一实现（DEVIATIONS D-006）。
 *
 * 设计依据：v4.0 §4.3（lex 分量）、§5.6（立场聚类的相似度阈值）、附录 E（fts 可重建）。
 *
 * 约束：
 * - 中文按二元组切分（bigram），西文按词（小写、去标点）。
 * - 纯函数、无副作用、可复现：同一输入必须得到同一 token 串。
 */

const CJK = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u
const LATIN_WORD = /[a-z0-9]+/gi

/**
 * 生成用于 FTS 的 token 串（空格分隔）。
 * 中文：连续中文片段切成 bigram（单字片段保留单字）
 * 西文：小写字母/数字词
 * @param {string} text
 * @returns {string}
 */
export function tokenize(text) {
  if (!text || typeof text !== 'string') return ''
  const tokens = []
  let cjkRun = ''
  const flushCjk = () => {
    if (!cjkRun) return
    if (cjkRun.length === 1) tokens.push(cjkRun)
    else for (let i = 0; i < cjkRun.length - 1; i++) tokens.push(cjkRun.slice(i, i + 2))
    cjkRun = ''
  }
  for (const ch of text) {
    if (CJK.test(ch)) {
      cjkRun += ch
      continue
    }
    flushCjk()
    if (/[a-zA-Z0-9]/.test(ch)) {
      // 累积西文词（下面统一处理）
      tokens.push(ch)
    }
  }
  flushCjk()

  // 把连续单字母/数字合并成西文词
  const merged = []
  let word = ''
  const flushWord = () => {
    if (word) {
      merged.push(word.toLowerCase())
      word = ''
    }
  }
  for (const t of tokens) {
    if (t.length === 1 && /[a-zA-Z0-9]/.test(t)) {
      word += t
    } else {
      flushWord()
      merged.push(t)
    }
  }
  flushWord()
  return merged.join(' ')
}

/** 查询 token（去重，供 MATCH 使用；空查询返回空数组） */
export function queryTokens(text) {
  const raw = tokenize(text)
  if (!raw) return []
  const seen = new Set()
  const out = []
  for (const t of raw.split(' ')) {
    if (t && !seen.has(t)) {
      seen.add(t)
      out.push(t)
    }
  }
  return out
}

/** 生成 FTS5 MATCH 表达式（OR 语义；空查询返回 null，调用方不得拼空 MATCH） */
export function matchExpression(text) {
  const toks = queryTokens(text)
  if (toks.length === 0) return null
  return toks.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ')
}

/** 字符二元组集合（中文相似度用；不含空格与标点） */
export function bigrams(text) {
  const s = String(text || '').replace(/\s+/g, '')
  const out = new Set()
  if (s.length <= 1) {
    if (s) out.add(s)
    return out
  }
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2))
  return out
}

/**
 * Dice 相似度（§5.6 立场聚类用；剥否定后再比，避免「喜欢/不喜欢」被判同义）。
 * @returns {number} 0–1
 */
export function diceSimilarity(a, b) {
  const A = bigrams(a)
  const B = bigrams(b)
  if (A.size === 0 && B.size === 0) return 1
  if (A.size === 0 || B.size === 0) return 0
  let inter = 0
  for (const x of A) if (B.has(x)) inter += 1
  return (2 * inter) / (A.size + B.size)
}

/** 去掉否定词（用于相似度比较前的归一） */
export function stripNegation(text) {
  return String(text || '').replace(/不|没|无|别|未|非/g, '')
}

/** 词法命中统计：查询词在文本 token 中出现的个数与总长 */
export function lexicalStats(query, text) {
  const q = queryTokens(query)
  const hay = new Set(tokenize(text).split(' ').filter(Boolean))
  let hits = 0
  let hitLen = 0
  for (const t of q) {
    if (hay.has(t)) {
      hits += 1
      hitLen += t.length
    }
  }
  return { queryCount: q.length, hits, hitLen }
}

/** 文本裁剪（保留首尾，用于摘要展示） */
export function clipText(text, max = 120) {
  const s = String(text ?? '')
  if (s.length <= max) return s
  const head = Math.max(1, Math.floor(max * 0.6))
  const tail = Math.max(1, max - head - 1)
  return `${s.slice(0, head)}…${s.slice(-tail)}`
}

/**
 * 是否含疑似敏感信息（用于 title / 事实键的写入校验，§12.6）。
 * 注意：宁可漏判也不要误杀——裸的「市/区/路/号」在中文里太常见（城市/地区/号码），
 * 因此只在**带地址结构**时才判定（门牌、街道、小区、省市连写等）。
 */
export function looksSensitive(text) {
  const s = String(text || '')
  const patterns = [
    /\b1[3-9]\d{9}\b/, // 手机号
    /[\w.+-]+@[\w-]+\.[\w.]+/, // 邮箱
    /\b\d{17}[\dxX]\b/, // 身份证
    /\b\d{3,4}[- ]?\d{7,8}\b/, // 座机
    /\d+\s*(号楼|栋|单元|门牌|室)/, // 门牌
    /(街道|小区|大道|胡同|弄堂|公寓)/, // 地址结构词
    /[\u4e00-\u9fa5]{2,}省[\u4e00-\u9fa5]{2,}市/, // 省市连写
    /[\u4e00-\u9fa5]{2,}市[\u4e00-\u9fa5]{2,}(区|县)/, // 市区连写
    /(密码|口令|password|passwd|secret|token|api[_-]?key|sk-)[^\n]{0,24}\S{4,}/i, // 凭据/密钥
  ]
  return patterns.some((re) => re.test(s))
}
