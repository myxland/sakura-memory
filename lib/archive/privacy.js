/** L0 目录/文件权限加固；Windows 上 chmod 语义有限，报告实际 mode。 */
import fs from 'node:fs'
import path from 'node:path'

function chmodSafe(file, mode) {
  try { fs.chmodSync(file, mode); return true } catch { return false }
}

export function hardenArchivePaths(mind) {
  const root = path.join(String(mind?.dataDir ?? ''), 'archive')
  const out = { dir: false, files: [], skipped: [] }
  try {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 })
    out.dir = chmodSafe(root, 0o700)
    for (const name of fs.readdirSync(root)) {
      const p = path.join(root, name)
      try {
        if (fs.statSync(p).isFile()) out.files.push({ path: name, ok: chmodSafe(p, 0o600) })
      } catch { out.skipped.push(name) }
    }
  } catch (error) { out.error = error.message }
  return out
}

export function archivePrivacyReport(mind) {
  const root = path.join(String(mind?.dataDir ?? ''), 'archive')
  const out = []
  const walk = (dir) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      let st = null
      try { st = fs.statSync(p) } catch { continue }
      out.push({ path: path.relative(root, p), dir: e.isDirectory(), mode: '0' + (st.mode & 0o777).toString(8) })
      if (e.isDirectory()) walk(p)
    }
  }
  walk(root)
  return { root, entries: out }
}
