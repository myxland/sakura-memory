#!/usr/bin/env node
/** v62 创建 dsh-persona 专用 profile（不覆盖已有 profile）。 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const name = (process.argv.find((x) => x.startsWith('--profile=')) ?? '--profile=dsh-persona').split('=')[1]
const force = process.argv.includes('--force')
const profileRoot = path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh', 'profiles', name)

if (fs.existsSync(profileRoot) && !force) {
  console.log(`已存在：${profileRoot}（加 --force 覆盖配置，不删除数据）`)
  process.exit(0)
}
fs.mkdirSync(path.join(profileRoot, 'node_modules'), { recursive: true })

const pkg = {
  name: 'dsh-profile-' + name,
  private: true,
  dependencies: { 'dsh-mind': 'link:' + root.replace(/\\/g, '/') },
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-mind'] } },
}
fs.writeFileSync(path.join(profileRoot, 'package.json'), JSON.stringify(pkg, null, 2) + '\n', 'utf8')
fs.writeFileSync(path.join(profileRoot, 'cordis.yml'), '[]\n', 'utf8')
fs.writeFileSync(path.join(profileRoot, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n', 'utf8')
const registryFile = path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh-mind', 'cards.json')
let cards = []
try { cards = JSON.parse(fs.readFileSync(registryFile, 'utf8')).cards ?? [] } catch { cards = [] }
const presets = cards.map((c) => `- insert:\n    - id: preset-${c.id}\n      name: '@deepseek-ai/dsh-agent-preset'\n      config:\n        id: card-${String(c.id).replace(/^card_/, '')}\n        name: ${JSON.stringify(String(c.name ?? c.id))}\n        description: ${JSON.stringify(String(c.name ?? c.id))}\n        order: 100\n        plugins:\n          - id: mind-${c.id}\n            name: dsh-mind\n            config:\n              cards:\n                autoClaim: false\n                presetId: card-${String(c.id).replace(/^card_/, '')}\n                cardId: '${c.id}'\n`).join('')
fs.writeFileSync(path.join(profileRoot, 'cordis.patch.yml'), `# dsh-persona：人物聊天专用 profile\n- insert:\n    - id: dsh-mind\n      name: dsh-mind\n- id: ui-chat\n  name: "@deepseek-ai/dsh-client-ui-chat"\n  config:\n    transcriptView: compact\n    foldedReplies: final\n` + presets, 'utf8')

const link = path.join(profileRoot, 'node_modules', 'dsh-mind')
try { fs.rmSync(link, { recursive: true, force: true }) } catch { /* ignore */ }
try {
  fs.symlinkSync(root, link, 'junction')
} catch (error) {
  console.log(`profile 已创建，但链接失败：${error.message}`)
  console.log(`手动：mklink /J "${link}" "${root}"`)
}
console.log(JSON.stringify({ ok: true, profileRoot, link, bundles: pkg.dsh.profile.bundles }, null, 2))
