# v38 状态记录

## 已完成

- mock 通道端到端：入站 → 策略 → 发件箱 → 干跑
- 角色评测 harness：JSONL 多选、逐题打分、分维度、Markdown
- 离线评分：`scorePredictions`
- 导入器：RoleEval CSV / 通用 JSONL
- CLI：
  - `scripts/import-roleeval.mjs`
  - `scripts/eval-persona.mjs`
- 文档：`EVALS.md`
- 公开评测调研：RoleEval / CharacterEval / PersonaGym / InCharacter / CharacterBench / local-ai-benchmark

## 验证

```
CI：150 文件 / pass 933 / fail 0
```

## 未完成

- 真实模型评测分数
- 用分数反推参数调整
- CharacterEval 的 CharacterRM（需要奖励模型）
- PersonaGym / InCharacter 的真实 API 评测

## 真实依赖

- 模型 API / DSH 宿主
- 数据集（RoleEval dev 有 answer；test 无 answer）
- 评测授权/许可

## 不伪造

没有真实模型跑分，因此不写准确率数字，也不给“调参后提升”的结论。
