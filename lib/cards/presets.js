/**
 * 把「未绑定的人物卡」同步成 profile 里的**模式声明**（agent preset）。
 *
 * 机制依据（2026-11-18 实测宿主源码）：
 * - 模式 = `@deepseek-ai/dsh-agent-preset` 的一行声明，`config.plugins` 决定这个模式下挂什么；
 * - `dsh-hmr` 用 chokidar 监听 profile 的 `cordis.patch.yml`，改动后 `recomposeProfile()`
 *   —— 所以**写这个文件会热重载，不需要重启 DSH**；
 * - 模式列表来自装配后的声明行，行没了，选择器里就没有这个模式。
 *
 * 因此策略是：**只把"未绑定"的卡写进块**。
 * 卡一旦被某个会话领走，就把它从块里撤掉 → 重载后选择器里再看不到它。
 *
 * 我们只改写自己守护的这一段（带标记），用户手写的行一个字节都不碰。
 */

import fs from 'node:fs'
import path from 'node:path'

export const BEGIN_MARK = '# >>> dsh-mind managed presets (do not edit inside) >>>'
export const END_MARK = '# <<< dsh-mind managed presets <<<'

/** 单引号转义（YAML 单引号串里 ' 要写成 ''） */
function q(text) {
  return `'${String(text ?? '').replace(/'/g, "''")}'`
}

/** 卡片 → 一段 YAML（一个 insert 行，里面一条 preset 声明） */
export function presetYamlFor(card, opts = {}) {
  const order = Number.isFinite(opts.order) ? opts.order : 100
  const id = String(card.id)
  const short = id.replace(/^card_/, '')
  const oneLine = String(card.oneLine ?? card.description ?? '').trim() || '人物卡'
  return [
    '- insert:',
    `    - id: preset-card-${short}`,
    `      name: '@deepseek-ai/dsh-agent-preset'`,
    '      config:',
    `        id: card-${short}`,
    `        name: ${q(card.name)}`,
    `        description: ${q(oneLine)}`,
    `        order: ${order}`,
    '        plugins:',
    `          - id: mind-card-${short}`,
    '            name: dsh-mind',
    '            config:',
    '              cards:',
    '                autoClaim: false',
    `                presetId: card-${short}`,
    `                cardId: ${q(id)}`,
  ].join('\n')
}

/**
 * 生成受管块（没有可用卡时为空块）。
 * @param {Array<{id:string,name:string,oneLine?:string}>} cards 未绑定的卡
 * @returns {string}
 */
/** 房间模式预设（固定一条；不跟卡走） */
export function roomModePresetYaml() {
  return [
    '- insert:',
    '    - id: preset-room-mode',
    "      name: '@deepseek-ai/dsh-agent-preset'",
    '      config:',
    '        id: room-mode',
    "        name: '房间模式'",
    "        description: '把已经创建过聊天的卡拉进同一个房间，一起说话'",
    '        order: 99',
    '        plugins:',
    '          - id: mind-room',
    '            name: dsh-mind',
    '            config:',
    '              roomMode: true',
    '              presetId: room-mode',
  ].join('\n')
}

export function buildManagedBlock(cards) {
    const body = [...cards.map((c) => presetYamlFor(c)), roomModePresetYaml()].join('\n')
  return `${BEGIN_MARK}\n${body}${body ? '\n' : ''}${END_MARK}`
}

/**
 * 把受管块写进 patch 文件（保留标记之外的一切内容）。
 * @param {{patchPath:string, cards:Array, dryRun?:boolean}} args
 * @returns {{changed:boolean, yaml:string, bytes:number}}
 */
export function syncPresetBlock(args) {
  const patchPath = args.patchPath
  const block = buildManagedBlock(args.cards ?? [])
  const exists = fs.existsSync(patchPath)
  const original = exists ? fs.readFileSync(patchPath, 'utf8') : ''
  const normalized = original.replace(/\r\n/g, '\n')

  const begin = normalized.indexOf(BEGIN_MARK)
  const end = normalized.indexOf(END_MARK)
  let next
  if (begin >= 0 && end > begin) {
    next = normalized.slice(0, begin) + block + normalized.slice(end + END_MARK.length)
  } else {
    // 第一次：追加到末尾（保留原有的换行风格）
    const sep = normalized.length === 0 || normalized.endsWith('\n') ? '' : '\n'
    next = `${normalized}${sep}${block}\n`
  }

  const changed = next !== normalized
  if (!args.dryRun && changed) {
    const tmp = `${patchPath}.tmp-${process.pid}-${Date.now().toString(36)}`
    fs.writeFileSync(tmp, next)
    fs.renameSync(tmp, patchPath)
  }
  return { changed, yaml: block, bytes: Buffer.byteLength(next) }
}

/** 解析当前受管块里有哪些卡的 cardId（用于诊断/对账） */
export function readManagedPresets(patchPath) {
  if (!fs.existsSync(patchPath)) return { cards: [], blockFound: false }
  const text = fs.readFileSync(patchPath, 'utf8').replace(/\r\n/g, '\n')
  const begin = text.indexOf(BEGIN_MARK)
  const end = text.indexOf(END_MARK)
  if (begin < 0 || end < begin) return { cards: [], blockFound: false }
  const body = text.slice(begin, end)
  const cards = [...body.matchAll(/cardId:\s*'([^']+)'/g)].map((m) => m[1])
  return { cards, blockFound: true }
}

/** 找到 profile 的 patch 路径（$DSH_HOME/profiles/<name>/cordis.patch.yml） */
export function profilePatchPath(profileName = 'desktop', dshHome = process.env.DSH_HOME || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh')) {
  return path.join(dshHome, 'profiles', profileName, 'cordis.patch.yml')
}
