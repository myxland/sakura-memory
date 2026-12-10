/** 能力中心：只读检测本机能力，不静默安装、不返回密钥明文。 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { VERSIONS, INTERFACE_VERSION, PORT } from './constants.js'
import { resolveModel } from './sem/embedding.js'
import { embeddingConfigView } from './sem/embedding-config.js'
import { getChannelConfig } from './channels/policy.js'
import { hasBduss } from './channels/tieba-read/api.mjs'
import { archiveHealth } from './archive/health.js'

function installed(name) {
  try { createRequire(import.meta.url).resolve(name + '/package.json'); return true } catch { return false }
}

function edgePath() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ]
  return candidates.find((p) => fs.existsSync(p)) ?? ''
}

function statusOf(ok, partial = false) { return ok ? 'ready' : partial ? 'degraded' : 'missing' }

export async function buildCapabilities({ mind, config = {} } = {}) {
  const groups = []
  const add = (group, id, title, status, summary, extra = {}) => groups.push({
    group, id, title, status, summary,
    detail: String(extra.detail ?? '').slice(0, 600),
    path: extra.path ?? '',
    action: extra.action ?? null,
  })

  // 运行时
  const major = Number(String(process.versions.node ?? '0').split('.')[0])
  add('runtime', 'node', 'Node 运行时', major >= 22 ? 'ready' : 'degraded', `Node ${process.versions.node}`, { detail: major >= 22 ? '满足 Node ≥22' : '低于要求 22' })
  add('runtime', 'sqlite', 'SQLite', 'ready', 'node:sqlite', { detail: '使用 Node 内置 SQLite，无外部数据库依赖' })
  add('runtime', 'platform', '系统', 'ready', `${process.platform} ${process.arch}`, { detail: `DSH ${INTERFACE_VERSION} · schema ${VERSIONS.DB_SCHEMA_VERSION}` })
  add('runtime', 'data', '数据目录', mind?.dataDir ? 'ready' : 'missing', mind?.dataDir ? '已定位' : '未定位', { path: mind?.dataDir ?? '', detail: '记忆、归档、人物卡数据都在这里' })
  add('runtime', 'kek', 'KEK 密钥', mind?.kek ? 'ready' : 'degraded', mind?.kek ? '已加载' : '未加载', { detail: mind?.kek ? '敏感字段可解密' : '敏感字段会被隔离，不能读取' })

  // 向量
  const local = resolveModel({ modelDir: process.env.DSH_MIND_MODEL_DIR ?? path.resolve(process.cwd(), 'models', 'bge-small-zh-onnx') })
  const onnx = installed('onnxruntime-node')
  add('vector', 'onnx', 'onnxruntime-node', onnx ? 'ready' : 'missing', onnx ? '已安装' : '未安装', {
    detail: onnx ? '本地向量运行时可用' : '没有它时只能关键词/在线向量',
    action: onnx ? null : { kind: 'copy', label: '复制安装命令', text: 'npm install onnxruntime-node' },
  })
  add('vector', 'local-model', '本地 BGE 模型', local.ok ? (onnx ? 'ready' : 'degraded') : 'missing', local.ok ? '模型存在' : '未找到模型', {
    path: local.ok ? local.dir : '',
    detail: local.ok ? `sha256 ${String(local.sha256).slice(0, 12)}` : '把 bge-small-zh-onnx 放到 models/ 或设置 DSH_MIND_MODEL_DIR',
    action: local.ok ? null : { kind: 'copy', label: '复制模型目录说明', text: 'models/bge-small-zh-onnx（onnx/model_quantized.onnx + vocab.txt + config.json + tokenizer.json）' },
  })
  const online = embeddingConfigView()
  const onlineReady = Boolean(online?.online?.configured)
  add('vector', 'online', '在线 embedding', onlineReady ? 'configured' : 'missing', onlineReady ? '已配置' : '未配置', {
    detail: onlineReady ? `${online.online.model ?? ''} · ${online.online.dim ?? '?'} 维 · key ${online.online.keyMasked ?? '已设置'}` : '可在能力中心填写 URL / 模型 / key',
    action: { kind: 'config', label: onlineReady ? '修改配置' : '配置在线向量' },
  })
  let coverage = null
  try { coverage = mind?.embedding?.coverage?.()?.data ?? null } catch { coverage = null }
  add('vector', 'coverage', '向量覆盖', coverage ? (coverage.embedded > 0 ? 'ready' : 'degraded') : 'unknown', coverage ? `${coverage.embedded ?? 0} / ${coverage.total ?? 0} 条有向量` : '未读取', { detail: '只是补充召回；没有向量仍走关键词/意图' })

  // 浏览器 / 贴吧
  const pw = installed('playwright-core')
  add('browser', 'playwright', 'Playwright', pw ? 'ready' : 'missing', pw ? '已安装' : '未安装', {
    detail: pw ? '浏览器自动化可用' : '贴吧登录窗口等功能需要它',
    action: pw ? null : { kind: 'copy', label: '复制安装命令', text: 'npm install playwright-core' },
  })
  const edge = edgePath()
  add('browser', 'edge', '本机浏览器', edge ? 'ready' : 'missing', edge ? path.basename(edge) : '未找到 Edge/Chrome', { path: edge, detail: edge ? '可用于贴吧登录/浏览器能力' : '安装 Edge 或 Chrome' })
  add('browser', 'tieba-login', '贴吧登录态', hasBduss() ? 'configured' : 'missing', hasBduss() ? 'BDUSS 已配置' : '未配置', {
    path: path.join(process.env.DSH_HOME ?? '', 'tieba', 'BDUSS.txt'),
    detail: hasBduss() ? '可读吧/读楼层' : '把 BDUSS 写到 $DSH_HOME/tieba/BDUSS.txt',
    action: { kind: 'copy', label: '复制 BDUSS 路径', text: path.join(process.env.DSH_HOME ?? '', 'tieba', 'BDUSS.txt') },
  })

  // 频道
  const cfg = getChannelConfig(mind?.db ?? { prepare: () => null, exec: () => {} })
  const qq = cfg.channels?.qq ?? {}
  const qqReady = Boolean(qq.baseUrl && qq.napcatToken)
  add('channel', 'qq', 'QQ / NapCat', qqReady ? 'ready' : 'missing', qqReady ? '已配置 API' : '未配置 NapCat', {
    detail: qqReady ? `地址 ${qq.baseUrl} · token ${qq.napcatTokenSet || qq.napcatToken ? '已设置' : '未设置'} · 白名单 ${(qq.allowlist ?? []).length} 条` : '在频道设置填写 NapCat API 地址和 token',
    action: { kind: 'config', label: '打开频道设置' },
  })
  add('channel', 'qq-allowlist', 'QQ 白名单', (qq.allowlist ?? []).length ? 'configured' : 'degraded', `${(qq.allowlist ?? []).length} 条`, { detail: '私聊和群聊分开加；可由自然语言“你和X联系 / 你进X群”维护' })
  add('channel', 'wechat', '微信', cfg.channels?.wechat?.enabled ? 'configured' : 'missing', cfg.channels?.wechat?.enabled ? '已开启' : '未开启', { detail: '需要独立 webhook 进程；默认干跑' })
  add('channel', 'douyin', '抖音', cfg.channels?.douyin?.enabled ? 'configured' : 'not_applicable', cfg.channels?.douyin?.enabled ? '只读适配' : '未开启', { detail: '当前没有真实登录态，只有只读/草稿' })

  // 存储 / 备份
  try {
    const h = archiveHealth(mind)
    add('storage', 'archive', 'L0 归档', h.ok ? 'ready' : 'degraded', `${h.capacity?.count ?? 0} 条 · ${(h.capacity?.bytes ?? 0) / 1024 / 1024} MB`, {
      detail: h.issues?.length ? h.issues.slice(0, 3).map((x) => x.kind).join(' / ') : `软上限 ${Math.round((h.capacity?.softBytes ?? PORT.eventsSoftCapBytes) / 1024 / 1024)} MB；历史分段 ${h.features?.historicalSegments ? '开' : '关'}`,
    })
    add('storage', 'capacity', '容量', h.issues?.some((x) => x.kind === 'capacity_full') ? 'error' : 'ready', `${Math.round(((h.capacity?.bytes ?? 0) / (h.capacity?.softBytes ?? 1)) * 100)}%`, { detail: '超过软上限会拒绝新事件；先备份/保留策略' })
  } catch (e) { add('storage', 'archive', 'L0 归档', 'error', '检测失败', { detail: e.message }) }
  add('storage', 'anchor', 'L1 外部锚点', config.anchorPath ? 'configured' : 'degraded', config.anchorPath ? '已配置' : '未配置', { path: config.anchorPath ?? '', detail: '没有锚点时恢复默认阻断；显式降级需二次确认' })
  add('storage', 'backup', '备份目录', fs.existsSync(path.join(mind?.dataDir ?? '', 'backups')) ? 'ready' : 'degraded', '本机备份', { path: path.join(mind?.dataDir ?? '', 'backups'), detail: '备份不含 KEK；恢复需同一/更高档' })

  // 安全
  add('security', 'lock', '写锁', mind?.lock?.mode === 'read-write' ? 'ready' : 'degraded', mind?.lock?.mode ?? 'unknown', { detail: mind?.lock?.reason ?? '单写者；只读实例不写' })
  add('security', 'readonly', '只读模式', config.readOnly ? 'configured' : 'ready', config.readOnly ? '开' : '关', { detail: '只读时不写记忆/归档' })
  add('security', 'integrity', '启动完整性', mind?.startupIntegrity?.ok === false ? 'error' : 'ready', mind?.startupIntegrity?.ok === false ? '有问题' : '通过', { detail: mind?.startupIntegrity?.issues?.slice(0, 3).map((x) => x.kind).join(' / ') ?? '' })

  const summary = { total: groups.length, ready: groups.filter((x) => x.status === 'ready').length, degraded: groups.filter((x) => x.status === 'degraded').length, missing: groups.filter((x) => x.status === 'missing').length, error: groups.filter((x) => x.status === 'error').length }
  return { ok: true, at: new Date().toISOString(), runtime: { node: process.versions.node, platform: process.platform, arch: process.arch, pid: process.pid, dataDir: mind?.dataDir ?? null }, summary, groups }
}
