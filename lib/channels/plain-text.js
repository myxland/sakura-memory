/**
 * v70 纯文本外发：QQ/微信里 Markdown 星号不会变粗体，只会变成两串星号。
 * 只做轻量降级，不删除代码块里的内容。
 */
export function toPlainText(text) {
  let s = String(text ?? '')
  s = s.replace(/```([\s\S]*?)```/g, (_, body) => String(body).trim())
  s = s.replace(/^#{1,6}\s+/gm, '')
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '$1')
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
  s = s.replace(/`([^`\n]+)`/g, '$1')
  s = s.replace(/^\s*[-*]\s+/gm, '· ')
  s = s.replace(/\n{3,}/g, '\n\n')
  return s.trim()
}
