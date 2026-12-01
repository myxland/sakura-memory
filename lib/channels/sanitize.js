/** v41 外发清洗：去掉开头舞台动作，不改变正常句子。 */
export function sanitizeReply(text = '') {
  let s = String(text ?? '').trim()
  s = s.replace(/^[（(][^）)]{1,40}[）)]\s*/u, '')
  s = s.replace(/^\*[^*]{1,40}\*\s*/u, '')
  return s.trim()
}
