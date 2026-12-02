/** v54 多 profile 只读检查：列出 DSH profile，确认 dsh-mind 链接。 */
import fs from 'node:fs'
import path from 'node:path'

export function listProfiles({ home = process.env.USERPROFILE ?? '' } = {}) {
  const root = path.join(home, '.dsh', 'profiles')
  let names = []
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch { return [] }
  return names.map((name) => {
    const dir = path.join(root, name)
    let linked = false
    let target = null
    try {
      const p = path.join(dir, 'node_modules', 'dsh-mind')
      target = fs.realpathSync(p)
      linked = true
    } catch { /* not linked */ }
    return { name, dir, linked, target }
  })
}

export function profileSummary(options = {}) {
  const items = listProfiles(options)
  return { ok: true, total: items.length, linked: items.filter((x) => x.linked).length, items }
}
