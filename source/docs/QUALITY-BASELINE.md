# P1 七项质量基线：采集与验收

脚本：`scripts/quality-baseline.mjs`

设计原则：**没有真实证据就保持 blocked**，不编数值。

## 七项指标

- `evidence-recall@5`
- `lifecycle-filter-loss@5`
- `fabrication_rate`
- `cross_session_consistency`
- `decay_robustness`
- `compaction_recall`
- `self_flip_rate`

## 每项必填

```json
{
  "dataset": "数据集名称/版本/路径",
  "sampleSize": 100,
  "ci": [0.62, 0.71],
  "rawArtifact": "原始输出文件路径",
  "reviewer": "独立复核人",
  "collectedAt": "2026-11-23T00:00:00Z",
  "value": 0.66
}
```

## 用法

```bash
node scripts/quality-baseline.mjs
node scripts/quality-baseline.mjs --init
node scripts/quality-baseline.mjs --file baseline.json --out test-report/quality-baseline.json
```

- 无参数：打印 blocked
- `--init`：生成模板
- `--file`：校验并写入

## 当前状态

`blocked:no-baseline`。  
缺：714 题数据集接入、固定样本、置信区间、原始产物、独立复核。

不能用普通单测数量或 golden 快照抵扣。
