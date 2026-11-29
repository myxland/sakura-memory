# v41 学习层审计与回滚

## 已完成

### 1. traits 快照

`snapshotTraits(db)` 返回六维当前值。

`nudgeTraitsForLearning` 现在写 `persona_audit`：

- action：`trait_nudge`
- before：学习层 + traits
- after：学习层 + traits
- source：原因

### 2. stance 审计

`promoteStance` 现在写 `persona_audit`：

- action：`promote_stance`
- before/after：兴趣/表达/立场 + traits
- source：topic

### 3. decay 审计

`decayLearned` 现在写 `persona_audit`：

- action：`decay`
- before/after：衰减前后
- source：days

衰减行为没有改成“只标记不删”，仍是半衰 + 低于 0.05 删除；但每一步有快照，可回滚。

### 4. 回滚恢复 traits

`rollbackToAudit(db, auditId)`：

- 恢复 interests / styles / stances
- 如果快照里有 `traits`，同时恢复六维值
- 写 `rollback_audit`

`rollbackLearned({ kind: 'audit', key: auditId })` 走同一条路径。

### 5. 状态暴露

`learnState` 增加：

```js
personaAudit: [...]
```

包含：

- id
- at
- action
- source
- before_json
- after_json

## 测试

```
LA-1 traits 快照 + nudge 审计
LA-2 rollbackLearned audit 入口
LA-3 stance 审计
LA-4 decay 审计
```

## 验证

```
CI：154 文件 / pass 952 / fail 0
```

## 边界

- 审计只记录学习层与 traits，不记录聊天原文
- 回滚不恢复删除的候选/文章
- 30 天衰减仍会删除低权重条目，但可从审计看到 before/after
