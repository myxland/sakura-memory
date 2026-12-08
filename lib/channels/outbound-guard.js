/**
 * v70 出站过滤：挡本机路径、链接、凭证字样。
 * 不替代审核，只是发送前最后一道。
 */
const PATTERNS = [
  { re: /(^|[\s(（])(~?\/[A-Za-z0-9_.-]+){2,}/, why: '本机路径' },
  { re: /\b[A-Za-z]:\\[^\s]+/, why: 'Windows 路径' },
  { re: /\bhttps?:\/\/|\bfile:\/\/|\bftp:\/\//i, why: '链接' },
  { re: /\b(bduss|token|password|passwd|api[_-]?key|secret)\b/i, why: '凭证字样' },
  { re: /\.dsh\b|\/root\b|\/home\/[A-Za-z0-9_-]+/i, why: '本机路径' },
]

export function checkOutboundText(text) {
  const s = String(text ?? '')
  const hits = []
  for (const p of PATTERNS) if (p.re.test(s)) hits.push(p.why)
  return { ok: hits.length === 0, hits: [...new Set(hits)] }
}
