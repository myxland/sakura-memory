/** v37 测试替身：不发网络，只记录。 */
export function createMockAdapter({ id = 'mock', name = id, capabilities = { read: true, send: true } } = {}) {
  const sent = []
  return {
    id,
    name,
    capabilities,
    sent,
    health() { return { ok: true, id } },
    async send(message) { sent.push(message); return { id: 'mock_' + sent.length } },
    async read(req) { return { ok: true, req } },
    reset() { sent.length = 0 },
  }
}
