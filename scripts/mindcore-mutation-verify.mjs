#!/usr/bin/env node
/**
 * 变异复验 v2：诚实版。
 * 与 v1 的差别：
 *  - BASELINE 必须是绿的，否则直接判失败（基线红会让后面"检出"失去意义）
 *  - expect:'unreachable' 的变异**仍要施加并跑**，只是判定为"不要求变红"，并在结论中单独计数
 *  - 结论行分别打印 检出 / 存活 / 不可达，不再把 N/A 算成检出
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
  { id: 'M-D1', find: "const stillPending = q(db).get(`SELECT COUNT(*) AS n FROM operation_keys WHERE status = 'pending'`)?.n ?? 0", repl: 'const stillPending = rows.length - markedFailed.length' },
  { id: 'M-N2', find: '      if (!rowLevel) {', repl: '      if (!rowLevel && false) {' },
  { id: 'M-N4', find: "  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) {\n    throw new IdempotencyError('E_IDEMPOTENCY_LIMIT', `limit 必须是正整数，收到 ${String(limit)}`)\n  }\n  // 复核缺陷 7", repl: "  // M-N4 变异：去掉 limit 校验\n  // 复核缺陷 7" },
  { id: 'M-N5', find: 'const windowValue = windowMs !== null && windowMs !== undefined ? windowMs : (olderThanMs ?? 30000)', repl: 'const windowValue = olderThanMs ?? windowMs ?? 30000' },
  { id: 'M-D5', find: '.sort((a, b) => a.ts - b.ts)', repl: '.sort((a, b) => String(a.r.updated_at).localeCompare(String(b.r.updated_at)))' },
  { id: 'M-D3a', find: '        completeOperation(tx, { ...key, status: \'failed\', errorCode, at })', repl: '        q(db).run(`UPDATE operation_keys SET status=\'failed\', error_code=?, updated_at=? WHERE scope_type=? AND scope_id=? AND operation_id=?`, errorCode, at ?? new Date().toISOString(), key.scopeType, key.scopeId, key.operationId)' },
  { id: 'N-F-advance', find: "'E_IDEMPOTENCY_AUDIT_REQUIRED', new Date(now()).toISOString(), key.scopeType", repl: "'E_IDEMPOTENCY_AUDIT_REQUIRED', new Date(0).toISOString(), key.scopeType" },
  // 复核（33b7e1b4）：partial 守卫与 N-B 可查回必须各自有判据
  { id: 'G-partial-guard', expect: 'unreachable', note: 'try/catch 已覆盖；单行变异无法表达"去掉 try/catch"，故本项不要求变红（N-C2 的判别力未被变异证明，已在提交说明中声明）', find: '        } catch { /* 挂不上 partial 也要抛出原始错误 */ }', repl: '        } catch { void 0 }' },
  { id: 'G-timestamp-in-list', find: "E_IDEMPOTENCY_AUDIT_REQUIRED', 'E_IDEMPOTENCY_TIMESTAMP_INVALID'", repl: "E_IDEMPOTENCY_AUDIT_REQUIRED'" },
  // 复核 N-A：P1 修复本身必须有判据守护
  { id: 'V1-batch-clock', find: '    const remaining = budgetMs', repl: '    const remaining = Math.max(1, budgetMs - (Date.now() - (globalThis.__mcW || (globalThis.__mcW = Date.now()))))' },
  // 复核（a84f3d2）新增：这四处此前无判据守护
  { id: 'R2-listNeedsReview-order', find: '.sort((a, b) => (Number.isFinite(a.ts) ? a.ts : Infinity) - (Number.isFinite(b.ts) ? b.ts : Infinity))', repl: '.sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)))' },
  { id: 'R3-listNeedsReview-limit', find: "  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) {\n    throw new IdempotencyError('E_IDEMPOTENCY_LIMIT', `limit 必须是正整数，收到 ${String(limit)}`)\n  }\n  const rows = q(db).all(", repl: "  const rows = q(db).all(" },
  { id: 'R4-strip-ts', find: '.map(({ ts, ...rest }) => rest)', repl: '.map((x) => x)' },
  { id: 'R7-budget-check', find: "  if (typeof budgetMs !== 'number' || !Number.isFinite(budgetMs) || budgetMs <= 0) {", repl: "  if (false) {" },
  // 复核新增：这两个变异此前无判据守护
  { id: 'X1-listNeedsReview-filter', find: "WHERE (status = 'failed' AND error_code = 'atomicity_violation')", repl: "WHERE (status = 'failed')" },
  { id: 'X3-processed-removed-check', find: '    failures,\n  }', repl: '    failures,\n    processed: markedFailed,\n  }', expect: 'unreachable', note: 'processed 已按复核意见删除；本变异为反向检查（加回字段不应改变行为）' },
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
  return {
    total: (lines.find((l) => l.includes('合计')) || '').trim(),
    reds: lines.filter((l) => l.trim().startsWith('❌')).map((l) => l.trim()),
  }
}

const MIRROR = path.join(TMP, 'repo')
fs.mkdirSync(path.join(MIRROR, 'test'), { recursive: true })
fs.cpSync(path.join(ROOT, 'core'), path.join(MIRROR, 'core'), { recursive: true })
fs.cpSync(path.join(ROOT, 'test', 'mindcore'), path.join(MIRROR, 'test', 'mindcore'), { recursive: true })
fs.writeFileSync(path.join(MIRROR, 'package.json'), fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

const target = path.join(MIRROR, 'core', 'mindcore', 'idempotency.js')
const original = fs.readFileSync(target, 'utf8')
const baseHash = sha(original)
console.log(`原始 idempotency.js sha=${baseHash}`)

const baseline = runS8(MIRROR)
const basePick = pick(baseline.out)
console.log(`BASELINE: exit=${baseline.code} ${basePick.total}`)
if (baseline.code !== 0) {
  console.log('❌ 基线不是绿的 —— 后续"检出"无意义，直接失败')
  fs.rmSync(TMP, { recursive: true, force: true })
  process.exit(1)
}

let caught = 0, survived = 0, na = 0
for (const m of MUTATIONS) {
  const cur = fs.readFileSync(target, 'utf8')
  const hits = cur.split(m.find).length - 1
  if (hits !== 1) { console.log(`⚠️ ${m.id} 锚点命中 ${hits} 次（要求 1），跳过`); survived += 1; continue }
  fs.writeFileSync(target, cur.replace(m.find, m.repl), 'utf8')
  const r = runS8(MIRROR)
  const { total, reds } = pick(r.out)
  fs.writeFileSync(target, cur, 'utf8')
  const restored = sha(fs.readFileSync(target, 'utf8')) === baseHash
  const red = r.code !== 0
  if (m.expect === 'unreachable') {
    na += 1
    console.log(`⬜ 不要求变红 ${m.id} → exit=${r.code} ${total} restored=${restored}${m.note ? ' ｜' + m.note : ''}`)
    continue
  }
  if (red) { caught += 1; console.log(`✅ 检出 ${m.id} → exit=${r.code} ${total} reds=${JSON.stringify(reds)} restored=${restored}`) }
  else { survived += 1; console.log(`❌ 存活 ${m.id} → exit=0 ${total} restored=${restored}`) }
}

console.log(`\n结论：检出 ${caught} ／ 存活 ${survived} ／ 不要求变红 ${na}（共 ${MUTATIONS.length}）`)
fs.rmSync(TMP, { recursive: true, force: true })
process.exit(survived ? 1 : 0)
