# 评测 fixture（合成）

这里的文件只用于验证 **解析 / prompt / 汇总 / 未判定** 的逻辑，不是公开数据集，
也不是模型跑分。

| 文件 | 说明 |
|---|---|
| `character-eval-*.json/jsonl` | 按 CharacterEval 真实字段（`id` / `role` / `novel_name` / `context`）手写的合成样本；`id2metric` 只给一部分指标 |
| `personagym-*.json/jsonl` | 按 PersonaGym 五任务格式手写的 2 个角色；分数里有 0 分和越界分，专门验证「不按 0 分计」 |
| `incharacter-*.json` | BFI 子集（10 题 / 5 维 / 3 道反向题）；角色与标注为合成数据 |

**警告**：所有 `score` 都是手写假数据，不能引用为真实评测成绩。
真实数据需要用户自行从各评测仓库按其 LICENSE 获取；本仓库不包含数据集或模型。
