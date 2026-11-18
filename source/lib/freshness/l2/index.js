/**
 * L2 协调服务入口：进程内（L2Embedded）默认实现；L2Remote 走同一份客户端协议。
 *
 * 设计依据：v4.0 §5.10 L2 档、§16.5-12/13/14/16；用户 2026-11-18 授权「服务集成进本系统」。
 *
 * 形态与边界（见 DEVIATIONS D-020）：
 * - **L2Embedded**：与宿主同进程启动的 node:http 服务，状态与私钥都在 keystore 目录
 *   （数据目录之外、不进备份）。它能挡住「把旧备份恢复回本机」，但**同机被同时攻破时挡不住**，
 *   因此不构成「外部权威」，只是「强 L1 + 票据 + revision」。
 * - **L2Remote**：同一份协议部署到另一台机器时，才构成真正的独立权威。
 */

export { startL2Server } from './server.js'
export { createL2Client } from './client.js'
export { buildTicket, signTicket, verifyTicket, verifyAttestationSync, TICKET_VERSION, BINDINGS } from './protocol.js'
export { loadOrCreateSigningKey } from './keys.js'
export { createStateStore, mergeHeads, headsCover } from './state.js'
export { restoreWithL2, backupDigest } from './orchestrate.js'

import { startL2Server } from './server.js'

/**
 * 启动进程内服务（插件生命周期用）。
 * @param {{ksDir:string, dataDir?:string, port?:number, host?:string}} args
 */
export async function createEmbeddedL2(args) {
  const server = await startL2Server({
    ksDir: args.ksDir,
    dataDir: args.dataDir,
    port: args.port ?? 0,
    host: args.host ?? '127.0.0.1',
    serviceVersion: args.serviceVersion,
  })
  return {
    kind: 'embedded',
    url: server.url,
    port: server.port,
    publicKeyB64: server.publicKeyB64,
    keyId: server.keyId,
    server,
    close: server.close,
    note: '同进程服务：只能证明「本机 revision 不回退」，不构成外部权威（D-020）',
  }
}
