/**
 * 远端 L2 服务启动器（仅用于 L2Remote 验收）。
 *
 * 用法：<node> run-l2.mjs [ksDir] [port]
 * - 只监听 127.0.0.1（远程访问走 SSH 隧道，不暴露公网）
 * - 把 { url, port, publicKeyB64, keyId, pid } 写到 l2-info.json，便于取回信任根
 */

import fs from 'node:fs'
import path from 'node:path'
import { startL2Server } from './lib/freshness/l2/server.js'

const ksDir = path.resolve(process.argv[2] ?? './keys')
const port = Number(process.argv[3] ?? 18080)
// 第三个参数：监听地址。默认 127.0.0.1；只有明确放行防火墙时才用 0.0.0.0。
const host = process.argv[4] ?? '127.0.0.1'
fs.mkdirSync(ksDir, { recursive: true })

const svc = await startL2Server({ ksDir, port, host })
const info = { url: svc.url, port: svc.port, host, publicKeyB64: svc.publicKeyB64, keyId: svc.keyId, pid: process.pid, at: new Date().toISOString() }
fs.writeFileSync(path.resolve('./l2-info.json'), JSON.stringify(info, null, 2))
console.log('LISTENING ' + svc.url)

const shutdown = async () => {
  try {
    await svc.close()
  } finally {
    process.exit(0)
  }
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
