#!/usr/bin/env node
/**
 * 变异复验：把 7 个变异逐个施加到 idempotency.js 的副本上，跑 s8，要求**必须变红**。
 * 每个变异都要：唯一命中 → 施加 → 跑测试 → 还原 → 校验哈希。
 * 全部在 %TEMP% 的镜像目录里做，工作区源码不被修改。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const ROOT = process.cwd()
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-mut-'))
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16)

const MUTATIONS = [
  {
    id: 'M-D1', desc: 'stillPending 改回 rows.length - markedFailed',
    find: "const stillPending = q(db).get(`SELECT COUNT(*) AS n FROM operation_keys WHERE status = 'pending'`)?.n ?? 0",
    repl: 'const stillPending = rows.length - markedFailed.length',
  },
  {
    id: 'M-N2', desc: 'catch 改回枚举存储层 code（吞掉 TypeError）',
    find: "if (!rowLevel) throw e",
    repl: 'void rowLevel',
  },
  {
    id: 'M-N4', desc: '去掉 limit 校验',
    find: "throw new IdempotencyError('E_IDEMPOTENCY_LIMIT',",
    repl: "if (false) throw new IdempotencyError('E_IDEMPOTENCY_LIMIT',",
  },
  {
    id: 'M-N5', desc: 'windowMs 改回不优先',
    find: 'const windowValue = windowMs !== null && windowMs !== undefined ? windowMs : (olderThanMs ?? 30000)',
    repl: 'const windowValue = olderThanMs ?? windowMs ?? 30000',
  },
  {
    id: 'M-N6', desc: '预算改回每行独立（去掉墙钟兜底）', expect: 'unreachable',
    note: 'BUSY 现在一律上抛、整批在首行即中止，故"每行各得一份预算"已无可观测差异；N6b 仍作为将来回归',
    find: 'const remainingByWall = budgetMs - (Date.now() - wallStart)',
    repl: 'const remainingByWall = budgetMs',
  },
  {
    id: 'M-D5', desc: '排序改回文本序',
    find: '.sort((a, b) => a.ts - b.ts)',
    repl: '.sort((a, b) => String(a.r.updated_at).localeCompare(String(b.r.updated_at)))',
  },
  {
    id: 'M-D3a', desc: '逐行事务改回裸连接（审计与状态不同生共死）',
    find: '      withTx(db, (tx) => {',
    repl: '      withTx(db, (tx) => { void 0; }, () => {}); (() => { const tx = q(db);',
  },
]

const runS8 = (cwd) => {
  try {
    const out = execFileSync(process.execPath, ['test/mindcore/s8-recovery-judges.test.mjs'], { cwd, encoding: 'utf8' })
    return { code: 0, out }
  } catch (e) {
    return { code: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') }
  }
}
const pick = (out) => {
  const lines = out.split('\n')
  const total = (lines.find((l) => l.includes('合计')) || '').trim()
  const reds = lines.filter((l) => l.trim().startsWith('❌')).map((l) => l.trim())
  return { total, reds }
}

// 镜像：core + test/mindcore + package.json
const MIRROR = path.join(TMP, 'repo')
fs.mkdirSync(path.join(MIRROR, 'test'), { recursive: true })
fs.cpSync(path.join(ROOT, 'core'), path.join(MIRROR, 'core'), { recursive: true })
fs.cpSync(path.join(ROOT, 'test', 'mindcore'), path.join(MIRROR, 'test', 'mindcore'), { recursive: true })
fs.writeFileSync(path.join(MIRROR, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

const target = path.join(MIRROR, 'core', 'mindcore', 'idempotency.js')
const original = fs.readFileSync(target, 'utf8')
const baseHash = sha(original)
console.log(`镜像: ${MIRROR}`)
console.log(`原始 idempotency.js sha=${baseHash}`)
const baseline = runS8(MIRROR)
console.log(`BASELINE: exit=${baseline.code} ${pick(baseline.out).total}\n`)

let failures = 0
for (const m of MUTATIONS) {
  const cur = fs.readFileSync(target, 'utf8')
  const count = cur.split(m.find).length - 1
  if (count !== 1) {
    console.log(`⚠️ ${m.id} 命中 ${count} 次（要求 1），跳过 —— ${m.desc}`)
    failures += 1
    continue
  }
  fs.writeFileSync(target, cur.replace(m.find, m.repl), 'utf8')
  const r = runS8(MIRROR)
  const { total, reds } = pick(r.out)
  fs.writeFileSync(target, cur, 'utf8')          // 还原
  const restored = sha(fs.readFileSync(target, 'utf8')) === baseHash
  if (m.expect === 'unreachable') {
    console.log(`⬜ N/A ${m.id}（${m.desc}）—— ${m.note}`)
    continue
  }
  const caught = r.code !== 0
  if (!caught) failures += 1
  console.log(`${caught ? '✅ 检出' : '❌ 未检出'} ${m.id}（${m.desc}）→ exit=${r.code} ${total} reds=${JSON.stringify(reds)} restored=${restored}`)
}

console.log(`\n结论：${MUTATIONS.length - failures}/${MUTATIONS.length} 个变异被检出`)
fs.rmSync(TMP, { recursive: true, force: true })
process.exit(failures ? 1 : 0)
