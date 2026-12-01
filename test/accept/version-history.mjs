#!/usr/bin/env node
/** S6 卡版本：多版本、上限、回滚、非法文件。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createCardLibrary } from '../../lib/cards/library.js'
import { buildCardMarkdown } from '../../lib/cards/markdown.js'

const rows = []
async function check(id, name, fn) {
  try { rows.push({ id, name, status: 'pass', detail: String((await fn()) ?? 'ok') }) } catch (e) { rows.push({ id, name, status: 'fail', detail: e.message }) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: 期望 ${JSON.stringify(b)} 实际 ${JSON.stringify(a)}`) }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'version-'))
const lib = createCardLibrary({ root })

await check('SIM-6A', '保存 10 版并可回滚', async () => {
  const made = lib.create({ markdown: buildCardMarkdown({ name: '版本 0', one_line: 'x' }) })
  for (let i = 1; i <= 10; i += 1) lib.update(made.id, buildCardMarkdown({ name: '版本 ' + i, one_line: 'x' }))
  const versions = lib.listVersions(made.id)
  assert(versions.length >= 10, '版本数：' + versions.length)
  const old = versions[versions.length - 1]
  const r = lib.rollbackVersion(made.id, old.file)
  assert(r.ok, '回滚：' + JSON.stringify(r))
  assert(/^版本 \d+$/.test(lib.parse(made.id).name), '名字：' + lib.parse(made.id).name)
  return versions.length + ' 个版本'
})

await check('SIM-6B', '最多保留 20 份，非法文件拒绝', async () => {
  for (let i = 0; i < 25; i += 1) lib.update(lib.list()[0].id, buildCardMarkdown({ name: '滚动 ' + i, one_line: 'x' }))
  const id = lib.list()[0].id
  const versions = lib.listVersions(id)
  assert(versions.length <= 20, '超过 20：' + versions.length)
  const bad = lib.rollbackVersion(id, '../evil.md')
  assert(bad.ok === false && bad.reason === 'bad_version', '非法：' + JSON.stringify(bad))
  const missing = lib.rollbackVersion(id, '123.md')
  assert(missing.ok === false && missing.reason === 'not_found', '不存在')
  return '上限/拒绝'
})

fs.rmSync(root, { recursive: true, force: true })
const failed = rows.filter((r) => r.status === 'fail')
console.log('# 卡版本（S6）')
for (const r of rows) console.log(`- ${r.status === 'pass' ? '✅' : '❌'} ${r.id} ${r.name}：${r.detail}`)
console.log(`\n合计 ${rows.length} 项：pass ${rows.length - failed.length} / fail ${failed.length}`)
process.exit(failed.length ? 1 : 0)
