/**
 * v70 自定义表情包：pack.json + 每个 key 一张 PNG。
 *
 * 只存本地文件，不引 ZIP/图像库；上传走 data URL，保存前校验大小与 key。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export const PACK_KEYS = Object.freeze(['happy', 'sad', 'confused', 'watching', 'angry', 'speechless', 'doge', 'overloaded', 'neutral', 'laughing', 'crying', 'sweating', 'thinking', 'okay', 'nodding', 'sleeping', 'hurt', 'peeking', 'approve', 'heart', 'shy', 'star-eyes', 'laugh-cry', 'touched', 'scared', 'facepalm', 'eye-roll', 'sigh', 'frustrated', 'playful', 'snickering', 'sarcastic', 'cool', 'celebrate', 'cheer', 'thanks', 'sorry', 'hug', 'please', 'applause'])

export function defaultPackDir() {
  return path.join(os.homedir(), '.dsh-mind', 'emoji-packs')
}

export function savePack({ dir = defaultPackDir(), id = 'custom', images = {}, name = '自定义表情' } = {}) {
  const rawId = String(id ?? '')
  if (!/^[a-z0-9-]{1,40}$/i.test(rawId)) return { ok: false, reason: 'bad_id' }
  const safe = rawId.toLowerCase()
  const root = path.join(dir, safe)
  const files = {}
  for (const [key, data] of Object.entries(images ?? {})) {
    if (!PACK_KEYS.includes(key)) continue
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(data ?? ''))
    if (!m) continue
    const buf = Buffer.from(m[1], 'base64')
    if (buf.length < 32 || buf.length > 512 * 1024) continue
    files[key] = buf
  }
  if (!Object.keys(files).length) return { ok: false, reason: 'no_valid_images' }
  try {
    fs.mkdirSync(root, { recursive: true })
    for (const [key, buf] of Object.entries(files)) fs.writeFileSync(path.join(root, key + '.png'), buf)
    const manifest = { schemaVersion: 1, keySet: 'dsh-mind-emoji@1', id: safe, name: String(name).slice(0, 40), keys: Object.keys(files), updatedAt: new Date().toISOString() }
    fs.writeFileSync(path.join(root, 'pack.json'), JSON.stringify(manifest, null, 2))
    return { ok: true, pack: manifest }
  } catch (error) { return { ok: false, reason: error.message } }
}

export function listPacks({ dir = defaultPackDir() } = {}) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
      try { return JSON.parse(fs.readFileSync(path.join(dir, d.name, 'pack.json'), 'utf8')) } catch { return null }
    }).filter(Boolean)
  } catch { return [] }
}

export function loadPack({ dir = defaultPackDir(), id = 'custom' } = {}) {
  const root = path.join(dir, String(id))
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'pack.json'), 'utf8'))
    const images = {}
    for (const key of manifest.keys ?? []) {
      try { images[key] = 'data:image/png;base64,' + fs.readFileSync(path.join(root, key + '.png')).toString('base64') } catch { /* skip */ }
    }
    return { ok: true, pack: manifest, images }
  } catch { return { ok: false, reason: 'not_found' } }
}
