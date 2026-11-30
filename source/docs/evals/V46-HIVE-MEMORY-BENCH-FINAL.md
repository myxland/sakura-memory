# v46 hive-memory-bench 最终报告

## 配置

- 被测系统：dsh-mind `createMind`
- 写入：`origin='imported'`
- 切块：按 `## 第X章` 分章，章内 600 字；块前缀章节标题
- 检索：`mind.memory.recall({query,k:8})`
- 扩展：命中块补前后各 1 块
- 作答：只把召回材料 + 问题/陈述交给宿主模型
- 判分：
  - 选择题/六元素：`pick == answer`
  - 多跳：仓库 `grade_rubric.py --protocol single`
  - 人格：仓库 `score_k.py` v2.2

## 结果

| 测试 | 结果 | 状态 |
|---|---:|---|
| 简单检索（蜂巢 38） | 32/38 = **84.2%** | 有效 |
| 六元素 476 | 394/476 = **82.8%** | 有效 |
| 多跳 92 | 平衡准确率 **88.1%** | 有效 |
| 人格 108 | 7/12 = **58.3%** | 有效 |
| 人格 180 | 15/20 = **75.0%** | 有效 |

### 多跳 92 细分

```
n=548
TP=231 FN=42 FP=23 TN=252
TPR=84.6% TNR=91.6%
balanced=88.1% phi=0.765
整题 6 点全对=44/88
unknown=4
```

### 人格

108：

- 全部/有效通过：7/12
- 逐题相同率：43.1%
- 复制检测：通过

180：

- 全部/有效通过：15/20
- 逐题相同率：39.2%
- 复制检测：通过

## 优化

1. 章节切块，替代固定 700 字硬切
2. 查询只用章节+人物+地点+事件
3. 命中补 n±1 邻接
4. 展开完整 detail
5. 多跳从一次 6 判断改为逐点单问

六元素：48.0% → 82.8%。

## 与仓库基线

| 测试 | 仓库 | 本次 |
|---|---:|---:|
| 简单检索 | 83% | 84.2% |
| 六元素 | 81.9–82.4% | 82.8% |
| 多跳 | 81.9–82.4% | 88.1% |
| 人格 108 | 95% | 58.3% |
| 人格 180 | 95% | 75.0% |

注意：模型、宿主、人设、检索策略不同，不能直接横比。

## 未完成

- 简单检索 150 全量：
  - 秦吏 39、毛选 41：仓库不含原文，只有题目
  - 对话 32：16 份共 1620 万字符，未接入
- 本次简单检索只跑蜂巢 38/150
- 多跳 92 只跑一次，未重复
- 人格 108/180 各一次

## 文件

- `source/scripts/hmb_simple.mjs`
- `source/scripts/hmb_simple_neighbor.mjs`
- `source/scripts/hmb_reason.mjs`
- `source/scripts/hmb_reason_chapter.mjs`
- `source/scripts/hmb_reason_neighbor.mjs`
- `source/scripts/hmb_multihop.mjs`
- `source/scripts/hmb_multihop_points.mjs`
- `source/scripts/hmb_persona.mjs`
- `source/scripts/hmb_persona180.mjs`
- 输出在 `E:\WorkSpace\hive-memory-bench\sut\`
