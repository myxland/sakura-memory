/**
 * 记忆过滤的唯一 SQL 构造点：关键词 + 按人 + 时间。
 * 供 cards/op=memories 使用；测试直接验证 SQL 与参数。
 */
export function buildMemoryFilter({ q = '', person = '', from = '', to = '' } = {}) {
  const where = ["lifecycle != 'deleted'"]
  const args = []
  const query = String(q ?? '').trim()
  const who = String(person ?? '').trim()
  const start = String(from ?? '').trim()
  const end = String(to ?? '').trim()
  if (query) {
    where.push('(gist LIKE ? OR title LIKE ? OR quote LIKE ?)')
    const like = '%' + query + '%'
    args.push(like, like, like)
  }
  if (who) {
    where.push('id IN (SELECT pm.memory_id FROM person_memories pm JOIN persons p ON p.id = pm.person_id WHERE p.name = ?)')
    args.push(who)
  }
  if (start) {
    where.push('created_at >= ?')
    args.push(start + 'T00:00:00.000Z')
  }
  if (end) {
    where.push('created_at <= ?')
    args.push(end + 'T23:59:59.999Z')
  }
  return { where: where.join(' AND '), args }
}
