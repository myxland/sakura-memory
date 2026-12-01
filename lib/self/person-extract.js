/** 从明确的自我介绍里抽人名；只认显式句式，不猜。 */
const PATTERNS = [
  /我叫([^\s，。！？；：,.!?;:]{1,20})/g,
  /我的(?:真名|本名|网名|昵称|外号)(?:是|叫)([^\s，。！？；：,.!?;:]{1,20})/g,
  /叫我([^\s，。！？；：,.!?;:]{1,20})/g,
  /我是([^\s，。！？；：,.!?;:]{1,20})/g,
]

export function extractSelfIntroductions(text) {
  const s = String(text ?? '')
  const out = []
  const STOP = new Set(['谁', '你', '我', '他', '她', '什么', '哪', '这个', '那个'])
  for (const re of PATTERNS) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(s))) {
      const name = String(m[1] ?? '').trim().replace(/(就行|就好|吧|呀|啊|哦|呢|啦)$/u, '')
      if (name && name.length <= 20 && !STOP.has(name) && !out.includes(name)) out.push(name)
    }
  }
  return out.slice(0, 5)
}
