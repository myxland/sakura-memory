/**
 * 人物卡库：一张卡 = 一个会话 = 她（1:1 绑定，绑过就不能再用）。
 *
 * 布局：
 *   <root>/cards.json          注册表
 *   <root>/cards/<id>.md       卡本体（Markdown，人可读）
 *   <root>/cards/<id>/data/    这张卡自己的记忆库（独立 mind.db）
 *
 * 设计依据（2026-11-18 用户确认）：
 * - 一个聊天窗口长期养一个她；
 * - 卡绑过会话就拒绝复用（否则同一个"人"会有两条时间线）；
 * - **卡用完了就不给记忆/人格**（B 方案），不自动造空白人。
 */

import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseCard, renderCardBrief } from './card.js'
import { sameCore } from './core.js'

const REGISTRY_NAME = 'cards.json'
const REGISTRY_VERSION = 1

/** 生成卡 id（可读前缀 + 时间 + 随机，避免同一毫秒撞车） */
function newCardId(nowMs = Date.now()) {
  const t = nowMs.toString(36)
  const r = Math.random().toString(36).slice(2, 7)
  return `card_${t}${r}`
}

/** 原子写（先写临时文件再 rename） */
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now().toString(36)}`
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
}

/** 读一个 JSON 台账；不存在或损坏都回落到默认值（只用于不重要的簿记） */
function readJsonLoose(file, fallback) {
  try {
    if (!fs.existsSync(file)) return JSON.parse(JSON.stringify(fallback))
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : JSON.parse(JSON.stringify(fallback))
  } catch {
    return JSON.parse(JSON.stringify(fallback))
  }
}

/** 写一个 JSON 台账 */
function writeJsonLoose(file, value) {
  writeAtomic(file, JSON.stringify(value, null, 2) + '\n')
}

/**
 * 创建卡库。
 * @param {{root:string}} args root 一般是数据根目录（如 ~/.dsh-mind）
 */
export function createCardLibrary(args) {
  const root = args.root
  if (!root) throw new Error('card library 需要 root')
  const registryPath = path.join(root, REGISTRY_NAME)
  const cardsDir = path.join(root, 'cards')

  /** 读注册表；不存在则返回空结构 */
  function readRegistry() {
    if (!fs.existsSync(registryPath)) return { version: REGISTRY_VERSION, cards: [] }
    const raw = fs.readFileSync(registryPath, 'utf8')
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      // 损坏不静默重置：重置会丢掉绑定关系，等于让所有卡"复活"
      throw new Error(`卡注册表损坏（${registryPath}）：${error.message}`)
    }
    if (!parsed || !Array.isArray(parsed.cards)) throw new Error(`卡注册表格式不对（${registryPath}）`)
    return parsed
  }

  function writeRegistry(reg) {
    writeAtomic(registryPath, JSON.stringify(reg, null, 2) + '\n')
  }

  const versionsRoot = path.join(root, 'card-versions')

  /** 卡文件路径 */
  function fileOf(cardId) {
    return path.join(cardsDir, `${cardId}.md`)
  }

  /** 读一张卡的源码 */
  function readSource(cardId) {
    const p = fileOf(cardId)
    if (!fs.existsSync(p)) throw new Error(`卡文件不存在：${p}`)
    return fs.readFileSync(p, 'utf8')
  }

  /** 解析后的卡 */
  function parse(cardId) {
    return parseCard(readSource(cardId))
  }

  /** 渲染成可注入文本 */
  function brief(cardId, opts = {}) {
    return renderCardBrief(parse(cardId), opts)
  }

  /** 未绑定的卡 */
  function freeCards() {
    return readRegistry().cards.filter((c) => !c.sessionId)
  }

  /** 全部卡（给列表类工具用） */
  function list() {
    return readRegistry().cards.map((c) => ({ ...c, bound: Boolean(c.sessionId) }))
  }

  /** 设置每日 token 预算（0 = 不限） */
  function setBudget(cardId, budgetPerDay, nowMs = Date.now()) {
    const reg = readRegistry()
    const card = reg.cards.find((c) => c.id === cardId)
    if (!card) return { ok: false, reason: 'card_not_found' }
    const budget = Math.max(0, Math.floor(Number(budgetPerDay) || 0))
    if (budget > 0) card.tokenBudgetPerDay = budget
    else delete card.tokenBudgetPerDay
    card.budgetUpdatedAt = new Date(nowMs).toISOString()
    writeRegistry(reg)
    return { ok: true, budget }
  }

  /** 某会话绑的卡 */
  function forSession(sessionId) {
    if (!sessionId) return null
    return readRegistry().cards.find((c) => c.sessionId === sessionId) ?? null
  }

  /**
   * 为一个会话领一张卡（幂等：同一会话多次调用返回同一张）。
   * @returns {object|null} 卡条目；没有可用的卡时返回 null（B 方案：该会话不给记忆/人格）
   */
  function claim(sessionId, options = {}) {
    if (!sessionId) return null
    const nowMs = options.nowMs ?? Date.now()
    const reg = readRegistry()
    const mine = reg.cards.find((c) => c.sessionId === sessionId)
    if (mine) return mine
    // 指定卡（模式模式：这张模式只对应这一张卡）
    if (options.cardId) {
      const target = reg.cards.find((c) => c.id === options.cardId)
      if (!target || target.sessionId) return null
      // 用户在该会话里显式解绑过 → 不再自动领回（除非 force）
      if (!options.force && target.detachedSession && target.detachedSession === sessionId) return null
      target.sessionId = sessionId
      target.boundAt = new Date(nowMs).toISOString()
      writeRegistry(reg)
      return target
    }
    const idx = reg.cards.findIndex((c) => !c.sessionId && c.detachedSession !== sessionId)
    if (idx < 0) return null
    const card = reg.cards[idx]
    card.sessionId = sessionId
    card.boundAt = new Date(nowMs).toISOString()
    writeRegistry(reg)
    return card
  }

  /** 解绑（维护用；正常不该调用） */
  function release(cardId, nowMs = Date.now()) {
    const reg = readRegistry()
    const card = reg.cards.find((c) => c.id === cardId)
    if (!card) return { ok: false, reason: 'card_not_found' }
    if (!card.sessionId) return { ok: true, already: true }
    card.releasedFrom = card.sessionId
    card.releasedAt = new Date(nowMs).toISOString()
    // 记下「是哪个会话解绑的」：该会话不再自动领回（否则重启又绑上，用户会以为解绑没生效）
    card.detachedSession = card.sessionId
    card.sessionId = null
    card.boundAt = null
    writeRegistry(reg)
    return { ok: true }
  }

  /**
   * 取消「本会话不再自动领回」的限制（用户改主意时用）。
   * @param {string} cardId
   * @returns {{ok:boolean, reason?:string}}
   */
  function attach(cardId) {
    const reg = readRegistry()
    const card = reg.cards.find((c) => c.id === cardId)
    if (!card) return { ok: false, reason: 'card_not_found' }
    card.detachedSession = null
    writeRegistry(reg)
    return { ok: true }
  }

  /**
   * 新建一张卡。
   * @param {{markdown:string, name?:string, nowMs?:number}} spec
   * @returns {{id:string, name:string, file:string}} 新卡（未绑定）
   */
  function create(spec, nowMs = Date.now()) {
    const markdown = String(spec?.markdown ?? '')
    if (markdown.trim().length === 0) throw new Error('卡内容为空')
    const parsed = parseCard(markdown)
    const name = String(spec?.name ?? parsed.name ?? '').trim()
    if (!name) throw new Error('卡缺少名字（正文里的「名字」行或标题）')
    const id = newCardId(nowMs)
    fs.mkdirSync(cardsDir, { recursive: true })
    writeAtomic(fileOf(id), markdown)
    const reg = readRegistry()
    reg.cards.push({
      id,
      name,
      file: path.relative(root, fileOf(id)).replace(/\\/g, '/'),
      sessionId: null,
      boundAt: null,
      createdAt: new Date(nowMs).toISOString(),
      source: 'created',
    })
    writeRegistry(reg)
    return { id, name, file: fileOf(id) }
  }

  /**
   * 首次初始化：把给定目录里的 `.md` 播种成卡（只补不重，已有的按名字跳过）。
   * @param {{dir:string, nowMs?:number}} seed
   * @returns {{added:number, skipped:number, ids:string[]}}
   */
  function seedFrom(seed) {
    const nowMs = seed.nowMs ?? Date.now()
    if (!fs.existsSync(seed.dir)) return { added: 0, skipped: 0, ids: [] }
    const reg = readRegistry()
    const known = new Set(reg.cards.map((c) => c.name))
    let added = 0
    let skipped = 0
    const ids = []
    for (const file of fs.readdirSync(seed.dir).filter((f) => f.endsWith('.md')).sort()) {
      const markdown = fs.readFileSync(path.join(seed.dir, file), 'utf8')
      const parsed = parseCard(markdown)
      const name = String(parsed.name ?? '').trim()
      if (!name) {
        skipped += 1
        continue
      }
      if (known.has(name)) {
        skipped += 1
        continue
      }
      const id = newCardId(nowMs + added)
      fs.mkdirSync(cardsDir, { recursive: true })
      writeAtomic(fileOf(id), markdown)
      reg.cards.push({
        id,
        name,
        file: path.relative(root, fileOf(id)).replace(/\\/g, '/'),
        sessionId: null,
        boundAt: null,
        createdAt: new Date(nowMs + added).toISOString(),
        source: `seed:${file}`,
      })
      known.add(name)
      ids.push(id)
      added += 1
    }
    if (added > 0) writeRegistry(reg)
    return { added, skipped, ids }
  }

  /**
   * 改一张卡（重写 Markdown 与注册表里的名字）。
   * 已绑定的卡也允许改——改的是她的设定，不是绑定关系。
   * @param {string} cardId
   * @param {string} markdown
   * @returns {{ok:boolean, id?:string, name?:string, reason?:string}}
   */
  function snapshotVersion(cardId, markdown) {
    try {
      const dir = path.join(versionsRoot, cardId)
      fs.mkdirSync(dir, { recursive: true })
      const at = Date.now()
      fs.writeFileSync(path.join(dir, at + '.md'), String(markdown))
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().reverse()
      for (const f of files.slice(20)) { try { fs.unlinkSync(path.join(dir, f)) } catch { /* ignore */ } }
      return true
    } catch { return false }
  }

  function listVersions(cardId) {
    try {
      const dir = path.join(versionsRoot, cardId)
      return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().reverse().slice(0, 20)
        .map((f) => ({ file: f, at: new Date(Number(f.replace('.md', '')) || 0).toISOString(), chars: fs.readFileSync(path.join(dir, f), 'utf8').length }))
    } catch { return [] }
  }

  function rollbackVersion(cardId, file) {
    const name = path.basename(String(file ?? ''))
    if (!/^\d+\.md$/.test(name)) return { ok: false, reason: 'bad_version' }
    const full = path.join(versionsRoot, cardId, name)
    if (!fs.existsSync(full)) return { ok: false, reason: 'not_found' }
    const text = fs.readFileSync(full, 'utf8')
    return update(cardId, text)
  }

  function update(cardId, markdown) {
    const reg = readRegistry()
    const card = reg.cards.find((c) => c.id === cardId)
    if (!card) return { ok: false, reason: 'card_not_found' }
    const text = String(markdown ?? '')
    if (text.trim().length === 0) return { ok: false, reason: 'empty' }
    const parsed = parseCard(text)
    const name = String(parsed.name ?? '').trim()
    if (!name) return { ok: false, reason: 'missing_name' }
    let before = null
    try { before = parseCard(readSource(cardId)) } catch { before = null }
    const coreChanged = before ? !sameCore(before, parsed) : false
    try { if (fs.existsSync(fileOf(cardId))) snapshotVersion(cardId, readSource(cardId)) } catch { /* ignore */ }
    writeAtomic(fileOf(cardId), text)
    card.name = name
    card.updatedAt = new Date().toISOString()
    writeRegistry(reg)
    return { ok: true, id: cardId, name, coreChanged }
  }

  /**
   * 删一张卡（同时删掉它的记忆目录）。
   * **已绑定的卡拒绝删除**：删了会让那个会话变成"没有过去的人"，先解绑再删。
   * @param {string} cardId
   * @returns {{ok:boolean, reason?:string}}
   */
  function remove(cardId) {
    const reg = readRegistry()
    const idx = reg.cards.findIndex((c) => c.id === cardId)
    if (idx < 0) return { ok: false, reason: 'card_not_found' }
    if (reg.cards[idx].sessionId) return { ok: false, reason: 'bound' }
    const file = fileOf(cardId)
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file)
    } catch (error) {
      return { ok: false, reason: `unlink_failed:${error.message}` }
    }
    // 只删**这张卡自己的目录** `cards/<id>/`；绝不能删 `cards/`（否则会把所有卡清空）
    const cardDir = path.join(cardsDir, cardId)
    let pendingAfter = false
    if (path.resolve(cardDir) !== path.resolve(cardsDir)) {
      try {
        fs.rmSync(cardDir, { recursive: true, force: true })
      } catch {
        // 记忆目录删不掉（Windows 上句柄占用）→ 写入待删清单，下次启动或「立即清理」再删
        markForDeletion(cardId)
        pendingAfter = true
      }
    }
    reg.cards.splice(idx, 1)
    writeRegistry(reg)
    return pendingAfter ? { ok: true, pendingDelete: true } : { ok: true }
  }

  /**
   * 读一张卡的原始 Markdown（编辑时做定向补丁用）。
   * @param {string} cardId
   * @returns {string}
   */
  function read(cardId) {
    return readSource(cardId)
  }

  /**
   * 把一张卡的记忆目录标记为「待删除」。
   *
   * 为什么要标记而不是直接删：DSH 运行时占着 `mind.db` 的句柄，Windows 上会 EBUSY。
   * 标记后由**下次启动**的 sweepPendingDeletes() 真正删除。
   * @param {string} cardId
   * @param {number} [nowMs]
   * @returns {{ok:boolean, reason?:string}}
   */
  function markForDeletion(cardId, nowMs = Date.now()) {
    const reg = readRegistry()
    if (!reg.cards.some((c) => c.id === cardId)) return { ok: false, reason: 'card_not_found' }
    const file = path.join(root, 'pending-deletes.json')
    const cur = readJsonLoose(file, { version: 1, ids: {} })
    cur.ids[cardId] = new Date(nowMs).toISOString()
    writeJsonLoose(file, cur)
    return { ok: true }
  }

  /** 待删除清单（id → 标记时间） */
  function pendingDeletes() {
    const file = path.join(root, 'pending-deletes.json')
    const cur = readJsonLoose(file, { version: 1, ids: {} })
    return { ...cur.ids }
  }

  /**
   * 清理被标记的卡目录。**已绑定的卡不删**（说明它又被某个窗口领走了）。
   * @returns {{removed:number, kept:string[], failed:Array<{id:string,error:string}>}}
   */
  function sweepPendingDeletes() {
    const file = path.join(root, 'pending-deletes.json')
    const cur = readJsonLoose(file, { version: 1, ids: {} })
    const reg = readRegistry()
    const kept = []
    const failed = []
    let removed = 0
    let changed = false
    for (const id of Object.keys(cur.ids)) {
      const card = reg.cards.find((c) => c.id === id)
      if (card && card.sessionId) {
        kept.push(id) // 又被领走了，别删
        continue
      }
      const dir = path.join(cardsDir, id)
      try {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true })
          removed += 1
        } else {
          removed += 1 // 已经不在了也算处理完
        }
        delete cur.ids[id]
        changed = true
      } catch (error) {
        failed.push({ id, error: error.code ?? error.message })
      }
    }
    if (changed) writeJsonLoose(file, cur)
    return { removed, kept, failed }
  }

  /** 这张卡自己的记忆目录 */
  function dataDirOf(cardId) {
    return path.join(cardsDir, cardId, 'data')
  }

  /** 每张卡的记忆条数与最后活动时间 */
  function cardStats() {
    const out = {}
    for (const card of readRegistry().cards) {
      let memoryCount = 0
      let lastActivityAt = null
      const candidates = [path.join(cardsDir, `${card.id}.md`)]
      for (const rel of [path.join('data', 'events.jsonl'), path.join('data', 'mind.db')]) {
        candidates.push(path.join(cardsDir, card.id, rel))
      }
      for (const f of candidates) {
        try {
          const st = fs.statSync(f)
          if (!lastActivityAt || st.mtimeMs > Date.parse(lastActivityAt)) lastActivityAt = new Date(st.mtimeMs).toISOString()
        } catch {
          /* 文件不存在就跳过 */
        }
      }
      const dbFile = path.join(cardsDir, card.id, 'data', 'mind.db')
      if (fs.existsSync(dbFile)) {
        try {
          const db = new DatabaseSync(dbFile, { readOnly: true })
          memoryCount = Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
          db.close()
        } catch {
          memoryCount = -1
        }
      }
      out[card.id] = { memoryCount, lastActivityAt }
    }
    return out
  }

  /** 立即清理待删清单（跳过又绑定的卡） */
  function purgePendingDeletes() {
    const file = path.join(root, 'pending-deletes.json')
    const cur = readJsonLoose(file, { version: 1, ids: {} })
    const reg = readRegistry()
    const kept = []
    const failed = []
    let removed = 0
    for (const id of Object.keys(cur.ids)) {
      const card = reg.cards.find((c) => c.id === id)
      if (card && card.sessionId) {
        kept.push(id)
        continue
      }
      try {
        fs.rmSync(path.join(cardsDir, id), { recursive: true, force: true })
        delete cur.ids[id]
        removed += 1
      } catch (error) {
        failed.push({ id, error: String(error.message ?? error) })
      }
    }
    writeJsonLoose(file, cur)
    return { removed, kept, failed }
  }

  /** 取消一条待删标记 */
  function cancelPendingDelete(cardId) {
    const file = path.join(root, 'pending-deletes.json')
    const cur = readJsonLoose(file, { version: 1, ids: {} })
    if (!cur.ids[cardId]) return { ok: false, reason: 'not_pending' }
    delete cur.ids[cardId]
    writeJsonLoose(file, cur)
    return { ok: true }
  }

  /** 库状态（诊断用） */
  function stats() {
    const reg = readRegistry()
    const bound = reg.cards.filter((c) => c.sessionId).length
    return {
      total: reg.cards.length,
      bound,
      free: reg.cards.length - bound,
      cardsDir,
      registryPath,
      names: reg.cards.map((c) => `${c.name}${c.sessionId ? '·已绑定' : ''}`),
    }
  }

  return {
    root,
    registryPath,
    cardsDir,
    list,
    freeCards,
    forSession,
    claim,
    release,
      setBudget,
    update,
    remove,
    attach,
    read,
    markForDeletion,
    pendingDeletes,
    sweepPendingDeletes,
    cardStats,
    purgePendingDeletes,
    cancelPendingDelete,
    create,
    seedFrom,
    dataDirOf,
    listVersions,
    rollbackVersion,
    readSource,
    parse,
    brief,
    stats,
  }
}
