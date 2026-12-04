/** v58 人物角色与记忆敏感级的最小权限表。 */
export const ROLE_ACCESS = Object.freeze({
  owner: ['normal', 'personal', 'sensitive', 'restricted'],
  beloved: ['normal', 'personal', 'sensitive'],
  family: ['normal', 'personal', 'sensitive'],
  friend: ['normal', 'personal'],
  colleague: ['normal'],
  stranger: ['normal'],
  rival: ['normal'],
})

export function canAccess(role = 'friend', sensitivity = 'normal') {
  const allowed = ROLE_ACCESS[role] ?? ROLE_ACCESS.friend
  return allowed.includes(String(sensitivity))
}

export function accessBrief(role = 'friend') {
  return { role, allowed: ROLE_ACCESS[role] ?? ROLE_ACCESS.friend }
}
