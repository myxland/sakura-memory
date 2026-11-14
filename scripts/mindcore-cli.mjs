#!/usr/bin/env node
/** Mind Core 首版 CLI 入口：node scripts/mindcore-cli.mjs <init|status|recall|chat|quit> [...] */
import { runCli } from '../core/mindcore/cli.js'

const argv = process.argv.slice(2)
try {
  const r = await runCli(argv)
  process.exit(r.code ?? 0)
} catch (e) {
  process.stderr.write(`错误：${e.code ? `[${e.code}] ` : ''}${e.message}\n`)
  process.exit(1)
}
