# 记忆纪律（v39）

吸收灵枢的 P0 工程纪律，落到当前 SQLite 插件。

## 1. 记忆层与复核

| 层 | 必须复核 |
|---|---|
| contextual | 无 |
| knowledge | reflect |
| structural | reflect + verify |
| self | reflect + verify + human |

调用：

```js
mind.memory.remember({
  text,
  memoryLevel: 'knowledge',
  reviews: ['reflect']
})
```

未复核：

```
POLICY_DENIED / 记忆层需要复核：reflect
```

不假装成功。

## 2. committed 语义

同步：

```js
{ accepted: true, state: 'committed', committed: true }
```

异步：

- 成功：`state: 'persisted', committed: true`
- 排队/超时：`state: 'recording'`，不算已记住
- 未复核：`state: 'rejected', reason: 'REVIEW_REQUIRED'`

## 3. 重要性保护

```
importance >= 0.7
→ protected = 1
→ pinned = 1
→ 写保护审计
```

删除/降级受保护记忆必须显式：

```js
forgetMemory(db, { id, override: true, reason })
```

## 4. 显式遗忘

- 默认软删 `lifecycle = deleted`
- 受保护记忆先返回 `{ ok:false, reason:'protected', needsOverride:true }`
- 每次 protect / forget / hard_delete 写 `memory_protection_audit`
- 不静默淘汰

## 5. 兼容

- 现有 `remember` / `rememberAsync` 调用不传 level 时默认 `contextual`
- B+ 队列在入队前过复核门禁
- 旧库通过迁移 19 补 `protected` 列和审计表

## 测试

```
VG-1 按层复核
VG-2 未复核拒写 / committed / 保护 / 遗忘
VG-3 async 门槛
```
