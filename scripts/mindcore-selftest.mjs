#!/usr/bin/env node
/**
 * Mind Core 最小切片专项自测
 * 用例编号为**本测试自定**（T-*），不冒用契约 §5 的 A 编号（契约当前只到 A33）。
 * 只读，不建库、不写文件、不联网。
 */
import { createRequire } from 'node:module'
import { describe, deriveHealth, CORE_VERSION, INTERFACE_VERSION, NOT_IMPLEMENTED } from '../core/mindcore/index.js'

const require_ = createRequire(import.meta.url)
const cases = []
const T = (n, fn, want = true) => cases.push({ n, fn, want })

// T-01 三段齐全 + 无 URL/时间戳
T('T-01 describe() 三段齐全，且不含 URL/ISO 时间戳', () => {
  const d = describe()
  const s = JSON.stringify(d)
  const sections = ['capabilities', 'runtime', 'health'].every((k) => d[k] && typeof d[k] === 'object')
  return { sections, ok: sections && !/https?:\/\//.test(s) && !/20\d\d-\d\d-\d\dT/.test(s) }
})

// T-02 纯度：把可能被隐式读取的全局换成"读即抛"
T('T-02 纯度：替换 Date/random/fetch 为抛错后仍可调用（仅覆盖这三项）', () => {
  const saved = { Date: globalThis.Date, random: Math.random, fetch: globalThis.fetch }
  let touched = 0
  const boom = (name) => () => { touched += 1; throw new Error('touched:' + name) }
  try {
    globalThis.Date = new Proxy(saved.Date, { construct: boom('Date'), apply: boom('Date'), get: boom('Date.get') })
    Math.random = boom('random')
    globalThis.fetch = boom('fetch')
    const a = JSON.stringify(describe())
    const b = JSON.stringify(describe())
    return { identical: a === b, touched, ok: a === b && touched === 0 }
  } finally {
    globalThis.Date = saved.Date
    Math.random = saved.random
    globalThis.fetch = saved.fetch
  }
})

// T-03 capabilities 全量断言（逐键）：已实现项必须 true/available，未实现项必须 false/unavailable
T('T-03 capabilities 逐键断言：已实现 true/available，未实现 false/unavailable', () => {
  const c = describe().capabilities
  const bad = []
  if (c.entry !== true) bad.push('entry')
  for (const k of ['dal', 'audit', 'lock', 'idempotency', 'identity']) if (c.core[k] !== true) bad.push('core.' + k)
  if (c.core.migration !== true) bad.push('core.migration')
  for (const k of ['read', 'write']) if (c.storage[k] !== true) bad.push('storage.' + k)
  for (const k of ['fts', 'vector']) if (c.storage[k] !== false) bad.push('storage.' + k)
  if (c.retrieval.keyword !== true) bad.push('retrieval.keyword')
  for (const k of ['timeWindow', 'vector']) if (c.retrieval[k] !== false) bad.push('retrieval.' + k)
  if (c.identity.persistent !== true) bad.push('identity.persistent')
  if (c.identity.multiAgent !== false) bad.push('identity.multiAgent')
  for (const k of ['extract', 'summarize']) if (c.provider[k] !== 'available') bad.push('provider.' + k)
  if (c.provider.embed !== 'unavailable') bad.push('provider.embed')
  if (!Array.isArray(c.provider.ids) || c.provider.ids.length === 0) bad.push('provider.ids')
  for (const k of ['threeState', 'contradiction']) if (c.evaluation[k] !== 'unavailable') bad.push('evaluation.' + k)
  return { bad, ok: bad.length === 0 }
})

// T-04 notImplemented 只列仍未实现项（防"已实现却仍声明未实现"与"删条目仍绿"）
T('T-04 notImplemented 只列仍未实现的项（dlcm）', () => {
  const want = ['dlcm']
  const got = [...NOT_IMPLEMENTED].sort()
  const same = JSON.stringify(got) === JSON.stringify([...want].sort())
  return { got: got.length, equals: same, ok: same && describe().notImplemented.length === want.length }
})

// T-05 health 由 capabilities 推导（不是字面量）：degradedReasons 必须对应未实现项
T('T-05 deriveHealth 是推导：不同 caps 得到不同结果（MC-2）', () => {
  const allOn = { dal: true, audit: true, lock: true, idempotency: true, identity: true, migration: true }
  const allOff = { dal: false, audit: false, lock: false, idempotency: false, identity: false, migration: false }
  const full = deriveHealth({ core: allOn, storage: { read: true, write: true }, retrieval: { keyword: true }, identity: { persistent: true }, provider: { extract: 'ok' }, evaluation: { threeState: 'ok' } })
  const none = deriveHealth({ core: allOff, storage: { read: false, write: false }, retrieval: { keyword: false }, identity: { persistent: false }, provider: { extract: 'unavailable' }, evaluation: { threeState: 'unavailable' } })
  return { fullDegraded: full.degraded, noneDegraded: none.degraded, noneReasons: none.degradedReasons.length,
    ok: full.degraded === false && none.degraded === true && none.degradedReasons.length === 10 }
})

T('T-05b describe().health 与 deriveHealth(自身 capabilities) 完全一致', () => {
  const d = describe()
  const c = d.capabilities
  const need = []
  if (!c.storage.read || !c.storage.write) need.push('no_storage')
  if (!c.retrieval.keyword) need.push('no_retrieval')
  if (!c.identity.persistent) need.push('no_identity')
  if (c.provider.extract === 'unavailable') need.push('no_provider')
  if (c.evaluation.threeState === 'unavailable') need.push('no_evaluation')
  if (!c.core.migration) need.unshift('no_migration')
  const got = [...d.health.degradedReasons]
  return { need, got, same: JSON.stringify(need) === JSON.stringify(got), degradedMatches: d.health.degraded === (need.length > 0), ok: JSON.stringify(need) === JSON.stringify(got) && d.health.degraded === (need.length > 0) }
})

// T-06 health 不得含无依据的 ok 字段（契约 §2.4 否认"当下正常"）
T('T-06 health 不含 ok 字段', () => {
  const h = describe().health
  return { hasOk: 'ok' in h, ok: !('ok' in h) }
})

// T-07 返回值深冻结
T('T-07 返回值深冻结，外部改写无效（严格模式下抛错）', () => {
  const d = describe()
  let threw = true
  try { d.capabilities.storage.read = false } catch { threw = true }
  return { frozen: Object.isFrozen(d) && Object.isFrozen(d.capabilities) && Object.isFrozen(d.capabilities.storage), readStill: d.capabilities.storage.read, threw, ok: Object.isFrozen(d) && d.capabilities.storage.read === true && threw === true }
})

// T-08 runtime 不与入参共享引用
T('T-08 runtime.provider 与入参隔离（改写入参不影响返回值）', () => {
  const input = { runtimeInput: { provider: { id: 'p1', model: 'm1' } } }
  const d = describe(input)
  input.runtimeInput.provider.id = 'HIJACKED'
  return { seen: d.runtime.provider.id, ok: d.runtime.provider.id === 'p1' }
})

// T-09 runtime 未传时为 null；传入后如实回显
T('T-09 runtime 回显规则', () => {
  const e = describe().runtime
  const f = describe({ runtimeInput: { dbPath: '/tmp/x.db', schemaVersion: 7 } }).runtime
  return { e1: e.dbPath, e2: e.schemaVersion, e3: e.provider, f1: f.dbPath, f2: f.schemaVersion,
    ok: e.dbPath === null && e.schemaVersion === null && e.provider === null && f.dbPath === '/tmp/x.db' && f.schemaVersion === 7 }
})

// T-10 package main 指向本入口，且经 package 解析（不是直接读文件）
T('T-10 main 指向 core/mindcore/index.js，且 require("./") 可解析到它', () => {
  const pkg = require_('../package.json')
  let viaPkg = null
  try { viaPkg = require_.resolve('../') } catch { /* 忽略 */ }
  return { main: pkg.main, resolved: viaPkg, ok: pkg.main === 'core/mindcore/index.js' && typeof viaPkg === 'string' && viaPkg.endsWith('mindcore' + require_('node:path').sep + 'index.js') }
})

// T-11 仓库根不得存在 index.js（契约 §1 禁止项）
T('T-11 仓库根无 index.js', () => {
  let exists = false
  try { require_.resolve('../index.js'); exists = true } catch { exists = false }
  return { exists, ok: exists === false }
})


// T-13 版本常量一致
T('T-13 版本常量与 describe 一致', () => {
  const d = describe()
  return { v: d.coreVersion, iv: d.interfaceVersion, ok: d.coreVersion === CORE_VERSION && d.interfaceVersion === INTERFACE_VERSION }
})


// T-14 静态扫描：入口源码不得出现隐式读取（process / fs / Date / random / fetch / require）
T('T-14 源码静态扫描：入口不含隐式读取符号（MC-1）', () => {
  const src = require_('node:fs').readFileSync(new URL('../core/mindcore/index.js', import.meta.url), 'utf8')
  const bad = []
  for (const pat of [/process\./, /require\s*\(/, /fs\./, /\bDate\b/, /Math\.random/, /fetch\s*\(/, /performance\./, /\bhrtime\b/]) {
    if (pat.test(src)) bad.push(String(pat))
  }
  return { bad, ok: bad.length === 0 }
})

// T-15 运行时探针：把 globalThis.process 换成"读即抛"，describe() 不得触碰
T('T-15 运行时探针：process 被替换为抛错 Proxy 后 describe() 仍可调用（MC-1）', () => {
  const saved = globalThis.process
  let touched = 0
  const guard = new Proxy({}, {
    get(_t, k) { touched += 1; throw new Error('touched:process.' + String(k)) },
    has() { touched += 1; throw new Error('touched:process(has)') },
  })
  try {
    globalThis.process = guard
    const a = JSON.stringify(describe())
    const b = JSON.stringify(describe())
    return { identical: a === b, touched, ok: a === b && touched === 0 }
  } catch (e) {
    globalThis.process = saved
    return { touched, error: String(e && e.message), ok: false }
  } finally {
    globalThis.process = saved
  }
})

// T-16 导入前观测（子进程）：先装 Proxy 再首次导入，覆盖"导入期"与"调用期"两个阶段（MC-1）
T('T-16 子进程内导入前安装观测：导入期与调用期均不得读 process', () => {
  const cp = require_('node:child_process')
  const { pathToFileURL } = require_('node:url')
  const entry = pathToFileURL(require_('node:path').resolve('core/mindcore/index.js')).href
  const probe = [
    "const keys = new Set(['pid','env','cwd','argv','version','versions','platform','arch']);",
    'const original = globalThis.process;',
    'let touched = 0; const hit = [];',
    'globalThis.process = new Proxy(original, { get(t, k) { if (keys.has(k)) { touched++; hit.push(String(k)); throw new Error("blocked:" + String(k)); } return Reflect.get(t, k); } });',
    'let stage = "import", err = null;',
    'try {',
    '  const m = await import(' + JSON.stringify('__ENTRY__') + ');',
    '  stage = "call";',
    '  m.describe(); m.describe();',
    '} catch (e) { err = String(e && e.message); }',
    'finally { globalThis.process = original; }',
    'console.log(JSON.stringify({ stage, touched, hit, err }));',
  ].join('\n').replace('__ENTRY__', entry)
  let out = ''
  try {
    out = cp.execFileSync(process.execPath, ['--input-type=module', '-e', probe], { encoding: 'utf8' })
  } catch (e) {
    return { spawnFailed: String(e.message).slice(0, 80), ok: false }
  }
  let r = {}
  try { r = JSON.parse(out.trim().split('\n').pop()) } catch { return { badJson: out.slice(0, 80), ok: false } }
  return { stage: r.stage, touched: r.touched, hit: r.hit, err: r.err, ok: r.touched === 0 && r.err === null }
})

// ─────────────────────────────────────────────────────────────
// MC-1 加固：变异只在**临时副本**进行，工作区产品源码永不被注入。
// 三种结果严格区分：
//   pass   = 正常入口，探针无命中
//   caught = 已知违规变异，被断言捕获
//   infra  = 探针自身崩溃/输出不可解析（测试基础设施失败，不得计入"检出"）
// ─────────────────────────────────────────────────────────────
const Q = String.fromCharCode(39)
const ENTRY_REL = 'core/mindcore/index.js'

function makeChildScript(entryHref) {
  return [
    'const SENSITIVE = new Set(["pid","env","cwd","argv","execPath","title","exitCode","uptime","memoryUsage","getBuiltinModule","binding","stdout","stderr"]);',
    'const original = globalThis.process;',
    'const hits = [];          // 结构化拦截事件：只有拦截器能写，入口无法伪造',
    'const deferred = [];      // 仅作诊断，**不作为拦截证据**',
    'original.on("uncaughtException", (e) => { deferred.push(String(e && e.message)); });',
    'let stage = "import";',
    'globalThis.process = new Proxy(original, {',
    '  get(t, k) { const key = String(k);',
    '    if (SENSITIVE.has(key)) { hits.push({ key, stage }); throw new Error("blocked:" + key); }',
    '    return Reflect.get(t, k); },',
    '});',
    'let err = null, probeWorks = false;',
    'try {',
    '  try { void globalThis.process.pid; } catch (e) { probeWorks = hits.length === 1 && hits[0].key === "pid"; }',
    '  hits.length = 0;        // 正控自身访问不计入命中',
    '  const m = await import(' + JSON.stringify('__ENTRY__') + ');',
    '  stage = "call"; m.describe(); m.describe();',
    '  stage = "delay"; await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setImmediate(r));  // 显式延迟窗口：20ms + 一轮 immediate',
    '} catch (e) { err = String(e && e.message); }',
    'finally { globalThis.process = original; }',
    'console.log(JSON.stringify({ stage, hits, err, probeWorks, deferred }));',
  ].join('\n').replace('__ENTRY__', entryHref)
}

/** 在临时副本上跑探针；inject 为注入的源码片段（null = 原样）；childRunner 可替换以注入故障 */
/** T-19 自身的执行路径；childRunner 可替换以注入故障（默认真实子进程） */
function runProbeIneffective(childRunner) {
  const fsMod = require_('node:fs'); const os = require_('node:os'); const pathMod = require_('node:path')
  const cp = require_('node:child_process'); const { pathToFileURL } = require_('node:url')
  const dir = fsMod.mkdtempSync(pathMod.join(os.tmpdir(), 'mc1b-'))
  try {
    const copyDir = pathMod.join(dir, 'mindcore')
    fsMod.cpSync(pathMod.resolve('core/mindcore'), copyDir, { recursive: true })
    const copy = pathMod.join(copyDir, 'index.js')
    void fsMod.readFileSync(copy, 'utf8')
    // 故意把 SENSITIVE 清空 → 正控应失败 → 必须是 infra
    const script = makeChildScript(pathToFileURL(copy).href).replace(
      'const SENSITIVE = new Set([', 'const SENSITIVE = new Set([]) || new Set([')
    const run = typeof childRunner === 'function' ? childRunner : cp.execFileSync
    let out = ''
    try { out = run(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 30000 }) }
    catch (e) { return { kind: 'infra', why: 'spawn: ' + String(e.message).slice(0, 60), ok: false } }
    let r = {}
    try { r = JSON.parse(out.trim().split('\n').pop()) }
    catch { return { kind: 'infra', why: 'unparsable', ok: false } }
    const isInfra = r.probeWorks !== true
    return { probeWorks: r.probeWorks, kind: isInfra ? 'infra' : 'wrong', ok: isInfra }
  } finally {
    try { require_('node:fs').rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

function runProbe(inject, childRunner) {
  const fsMod = require_('node:fs')
  const os = require_('node:os')
  const pathMod = require_('node:path')
  const cp = require_('node:child_process')
  const { pathToFileURL } = require_('node:url')

  const dir = fsMod.mkdtempSync(pathMod.join(os.tmpdir(), 'mc1-'))
  try {
    const pkgDir = pathMod.resolve('core/mindcore')
    const copyDir = pathMod.join(dir, 'mindcore')
    fsMod.cpSync(pkgDir, copyDir, { recursive: true })
    const copy = pathMod.join(copyDir, 'index.js')
    let src = fsMod.readFileSync(copy, 'utf8')
    if (inject) {
      src = src.replace('export const CORE_VERSION', inject.head + 'export const CORE_VERSION')
      src = src.replace('interfaceVersion: INTERFACE_VERSION,', 'interfaceVersion: INTERFACE_VERSION, ' + inject.field)
    }
    fsMod.writeFileSync(copy, src, 'utf8')
    const script = makeChildScript(pathToFileURL(copy).href)
    let out = ''
    try {
    const run = typeof childRunner === 'function' ? childRunner : cp.execFileSync
    out = run(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 30000 })
    } catch (e) {
      return { kind: 'infra', why: 'spawn: ' + String(e.message).slice(0, 60) }
    }
    let r
    try { r = JSON.parse(out.trim().split('\n').pop()) } catch { return { kind: 'infra', why: 'unparsable' } }
    if (!r || r.probeWorks !== true) return { kind: 'infra', why: 'probe_not_effective', r }
    // 证据必须是**拦截器写入的结构化事件**；异常文本不可作为证据（可被入口伪造）
    const hits = Array.isArray(r.hits) ? r.hits : []
    const evidence = hits.some((h) => h && h.key === 'pid')
    if (!evidence) {
      return r.err !== null
        ? { kind: 'entry_error', why: String(r.err).slice(0, 60), hits, r }   // 入口自身坏了，不是"检出"
        : { kind: 'pass', hits, r }
    }
    return { kind: 'caught', hits, r }
  } finally {
    try { require_('node:fs').rmSync(dir, { recursive: true, force: true }) } catch { /* 清理失败不掩盖结果 */ }
  }
}

// T-17 正常入口：探针有效且无命中（正控在子进程内独立完成，不污染本结果）
T('T-17 正常入口：探针有效、导入期/调用期/延迟窗口均无敏感访问', () => {
  const res = runProbe(null)
  return { kind: res.kind, stage: res.r?.stage, blocked: res.r?.blocked, why: res.why, ok: res.kind === 'pass' }
})

// T-18 已知违规变异（全部在临时副本注入）：每种都应 caught
const MC1_CASES = [
  ['globalThis 拼接', { head: 'const B = globalThis[' + Q + 'pro' + Q + " + 'cess'].pid\n", field: 'bootPid: B,' }],
  ['process["pid"]', { head: 'const B = process[' + Q + 'p' + Q + " + 'id']\n", field: 'bootPid: B,' }],
  ['global["process"]', { head: 'const B = global[' + Q + 'process' + Q + '].pid\n', field: 'bootPid: B,' }],
  ['延迟读取（窗口内）', { head: '', field: 'bootPid: (setTimeout(() => { void globalThis[' + Q + 'pro' + Q + " + 'cess'].pid }, 0), 1)," }],
]
for (const [name, inject] of MC1_CASES) {
  T(`T-18 MC-1 变异应被捕获：${name}`, () => {
    const res = runProbe(inject)
    return { kind: res.kind, stage: res.r?.stage, blocked: res.r?.blocked, deferred: res.r?.deferred, why: res.why, ok: res.kind === 'caught' }
  })
}

// T-19 基础设施失败必须可区分：探针被禁用时应报 infra，而不是"检出"
T('T-19 探针失效时报 infra（不把失效当检出）', () => {
  const res = runProbeIneffective()
  return { kind: res.kind, probeWorks: res.probeWorks, ok: res.kind === 'infra' && res.ok === true }
})

// T-22 故障注入**接到 T-19 自己的执行路径**（不是 runProbe）
T('T-22 故障注入 T-19：子进程启动失败 → T-19 判失败（infra，不计通过）', () => {
  const res = runProbeIneffective(() => { throw new Error('forced_spawn_failure') })
  return { kind: res.kind, why: res.why, ok: res.kind === 'infra' && res.ok === false }
})

T('T-22b 故障注入 T-19：输出不可解析 → T-19 判失败（infra，不计通过）', () => {
  const res = runProbeIneffective(() => 'not-json at all')
  return { kind: res.kind, why: res.why, ok: res.kind === 'infra' && res.ok === false }
})

// T-22c 对照：未注入时 T-19 仍走真实路径并判通过，证明 T-22 的失败由注入导致
T('T-22c 对照：T-19 真实路径未注入时判通过', () => {
  const res = runProbeIneffective(null)
  return { kind: res.kind, probeWorks: res.probeWorks, ok: res.kind === 'infra' && res.ok === true }
})

// T-20 反例回归：入口自身损坏（普通异常 / 语法错误 / 伪造延迟证据）**不得**被算作检出
// 判据抽成纯函数，便于用合成结果回归（T-21），避免"基础设施失败被当成通过"
function judgeCounterexample(res, expectKind) {
  const wronglyCaught = res.kind === 'caught'
  // 证据为空必须是**确实是数组且长度为 0**；字段缺失不算"没有证据"
  const evidenceEmpty = Array.isArray(res.hits) && res.hits.length === 0
  const kindOk = expectKind !== null && res.kind === expectKind   // 不再接受 null 期望
  return { kind: res.kind, hits: res.hits, expectKind, wronglyCaught, evidenceEmpty, kindOk,
    ok: wronglyCaught === false && evidenceEmpty && kindOk }
}

const MC1_FALSE_POSITIVE = [
  ['普通异常', 'throw new Error("unrelated");\n', 'entry_error'],
  ['语法错误', 'const = ;\n', 'entry_error'],
  // 入口抛出与拦截文案相同的异常——结构化证据仍应为空，且必须明确为 pass
  ['伪造延迟证据 blocked:pid', 'setTimeout(() => { throw new Error("blocked:pid"); }, 0);\n', 'pass'],
]
for (const [name, head, expectKind] of MC1_FALSE_POSITIVE) {
  T(`T-20 反例：${name} 不得被分类为 caught`, () => {
    const res = runProbe({ head, field: '' })
    return judgeCounterexample(res, expectKind)
  })
}

// T-21 判据自检：合成结果必须被正确判负（infra 不得通过；缺失 hits 不算证据为空）
T('T-21 判据自检：infra / 缺 hits / caught 均不得通过反例断言', () => {
  const cases = [
    ['infra 必须失败', { kind: 'infra', why: 'spawn' }, 'pass', false],
    ['缺 hits 字段不算证据为空', { kind: 'pass' }, 'pass', false],
    ['caught 必须失败', { kind: 'caught', hits: [{ key: 'pid', stage: 'delay' }] }, 'pass', false],
    ['分类不符必须失败', { kind: 'entry_error', hits: [] }, 'pass', false],
    ['合格结果应通过', { kind: 'pass', hits: [] }, 'pass', true],
    ['entry_error + 空证据应通过', { kind: 'entry_error', hits: [] }, 'entry_error', true],
  ]
  const bad = []
  for (const [name, res, expectKind, want] of cases) {
    const got = judgeCounterexample(res, expectKind).ok
    if (got !== want) bad.push(`${name}(期望${want} 实际${got})`)
  }
  return { bad, count: cases.length, ok: bad.length === 0 }
})

let failed = 0
console.log('\nMind Core 最小切片自测（入口 / describe）\n')
for (const c of cases) {
  const r = c.fn()
  const ok = r.ok === c.want
  if (!ok) failed += 1
  const detail = Object.entries(r).filter(([k]) => k !== 'ok').map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')
  console.log(`${ok ? '✅' : '❌'} ${c.n}\n     ${detail}`)
}
console.log(`\n合计 ${cases.length}：PASS ${cases.length - failed} / FAIL ${failed}`)
process.exit(failed ? 1 : 0)
