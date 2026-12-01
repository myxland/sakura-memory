/**
 * 快捷指令：几个常用说法，点一下就发/填。
 * 只是词条；发送由客户端决定。
 */
export const COMMANDS = [
  { id: 'hug', label: '抱抱', text: '抱抱' },
  { id: 'night', label: '晚安', text: '晚安，早点睡' },
  { id: 'here', label: '在吗', text: '在吗？' },
  { id: 'praise', label: '夸夸我', text: '夸夸我' },
  { id: 'joke', label: '讲个冷笑话', text: '讲个冷笑话' },
]

export function listCommands() {
  return COMMANDS.map((x) => ({ ...x }))
}

export function matchCommand(text) {
  const s = String(text ?? '').trim()
  return COMMANDS.find((x) => x.text === s || x.label === s) ?? null
}
