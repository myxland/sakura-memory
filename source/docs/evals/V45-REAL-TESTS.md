# v45 真实测试记录

## Hive 108：修复前后

修复内容：

- 不再注入题目自带的“鲸鱼小姐” persona，避免和人物卡冲突
- 解析失败自动重试
- 逐题 rows / maxDiff / parseFailures

| 维度 | 修复前 | 修复后 |
|---|---:|---:|
| K01 亲密需求 | max2 ❌ | max1 ✅ |
| K02 表达直接性 | max2 ❌ | max1 ✅ |
| K03 占有欲 | max0 ✅ | max1 ✅ |
| K04 情绪外显 | max2 ❌ | max3 ❌ |
| K05 信任 | max3 ❌ | max1 ✅ |
| K06 冲突处理 | max2 ❌ | max1 ✅ |
| K07 依恋焦虑 | max1 ✅ | max1 ✅ |
| K08 承诺态度 | max3 ❌ | max2 ❌ |
| K09 自我评价 | max2 ❌ | max1 ✅ |
| K10 嫉妒反应 | max0 ✅ | max2 ❌ |
| K11 边界感 | max3 ❌（valid 7/9） | max2 ❌（valid 9/9） |
| K12 情绪调节 | max2 ❌ | max1 ✅ |

结果：

```
修复前：3/12
修复后：8/12
解析失败：2 → 0
```

结论：

- 角色冲突是主因
- 修复后 8 个维度通过
- 仍有 K04/K08/K10/K11 不稳定，需要逐题看

## HeartBench 20

```
248/481 = 51.6%
```

空回复 0。

## RoleEval 25

```
1/25 = 4%
```

但绝大多数 `picked=""`、`raw=""`，说明模型没有返回可解析答案，不是真实答错。

已定位：`evalPersona` 的 `maxTokens:200` 仍可能被推理占用，需继续提高并重跑；当前 4% 不能作为真实分数。

## 数据

- `v45-hive108-fixed.json`
- `v45-heart20.json`
- `v45-rolevall25.json`

## Hive system prompt A/B

- 简单 prompt：8/12
- 强一致性 prompt（正反镜像）：3/12
- 结论：强 prompt 反而更差，已回退到简单 prompt
- 说明：单次 108 有方差，3/12 与 8/12 的差异不能全归因 prompt

## RoleEval 25 第二次

- 2/25 = 8%
- 8/25 仍是空回答
- 已加“空回答重试一次”
- 需重启后重跑才能判断真实准确率

## 当前结论

- Hive 最佳已验证：8/12（简单 prompt + persona 修复）
- RoleEval 当前 8% 不作为最终分数
