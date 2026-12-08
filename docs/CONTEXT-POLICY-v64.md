# v64 上下文策略：自动压缩 + 记忆索引

日期：2026-12-08

## 目标

同一个 session 长期聊，不做手动 `/compact`。

```
程序判断 → 自动压缩
重要事实 → 落记忆
细节 → 索引 + mind_recall
```

## 已配置

profile patch：

```yaml
- id: compaction-basic
  name: '@deepseek-ai/dsh-compaction-basic'
  config:
    auto: true
    thresholdRatio: 0.65
    retainRatio: 0.2
    headroomTokens: 32768
    maxTokens: 8192
```

含义：

- 约 65% 上下文压力时，程序自动压缩
- 最近约 20% 历史保留原文
- 给输出留 32K 余量
- 不需要用户输入 `/compact`

已写入：

```
~/.dsh/profiles/desktop/cordis.patch.yml
~/.dsh/profiles/dsh-persona/cordis.patch.yml
```

`dsh-persona --dump-config` 已验证能读到 `thresholdRatio: 0.65`。

## 插件侧

- `memoryIndexBrief`：每轮注入小目录
- `mind_recall`：模型按需查细节
- `context` 预算配置：控制注入量
- 人物卡只注入 brief，不注入整卡
- 重要事实持续 capture 到本地记忆库

## 为什么不自己写摘要

DSH 的 compaction：

- 保留完整 session 日志
- 只替换模型可见的旧表面
- 有溢出恢复
- 有工具结果修剪

插件自己重写历史会破坏 replay/fork/恢复。

## 压缩前后

压缩前：

- 重要事实应已 capture
- 未了承诺/目标在索引里
- 关键对话可导出

压缩后：

- 模型看到摘要 + 最近原文
- 记忆索引仍注入
- `mind_recall` 仍可查旧事实

## 验收

```sh
node test/accept/memory-index.mjs
```

```
MI-1 pass
```

全量：

```
213 文件
pass 1310 / fail 0 / skip 5
```

## 限制

- 摘要本身有损
- 压缩不会把未 capture 的聊天细节变回事实
- 65% 是配置值，不是模型窗口的精确测量
- 需要重启 DSH 让 profile patch 生效

## 重要性判断

现在不是纯规则，也不是每条都靠模型：

- 显式「记住/别忘/重要」→ 0.9，pin
- 身份/生日/城市/工作 → 0.7–0.85
- 喜欢/讨厌 → 0.6
- 普通抽取 → 0.55
- `mind_remember` 可传 `importance`

对应实现：

- `lib/self/auto-facts.js`
- `lib/index.js` 的捕获路径
- `mind_remember` 工具参数

测试：

```
node test/accept/importance.mjs
IM-1 pass
```

## 自然聊天修正

- 不再要求「记住：」这种规范写法
- 识别「你别忘了…」「记得…」「帮我记着…」等自然说法
- 「这很重要」「我记住了」不会被误判
- 「我超喜欢…」等自然偏好能抽取
- 记忆索引不再暴露 `mind_recall` 工具名
- 最近想起解密后再注入，不再出现 `enc:v1`
- 原作/资料标签改为「背景」

测试：

```
node test/accept/natural-memory.mjs
NAT-1 pass
```

## 自然说法回归

- `你别忘了…` / `记得…` / `帮我记着…` 被识别
- `我记得你…` 不被误判
- `这很重要` / `我记住了` 不被误判
- `我超喜欢…` / `我爱…` 可抽取

## v65 记忆门与去重

- 问句/假设/引用/角色扮演/寒暄 → 不自动记
- 临时/计划/长期 → 不同 importance
- 同一 fact_key+value 去重
- 喜欢↔不喜欢 反转时旧条 superseded
- 记忆时间线解密 gist/title

测试：

```
MG-1..4 pass
DED-1 pass
NAT-1 pass
MI-1 pass
```

## v65 候选队列

无法直接抽取的长期/计划陈述：

```
我妈最近住院了
我下周三要搬家
```

现在进入 `quarantine` 候选，不直接成为确定记忆。

- `salience=0.3`
- `importance=0.4`
- 可在隔离区审阅
- 不影响正常召回

测试：

```
MG-5 pass
```

## v66 时间与事实查询

- `parseTemporal`：今天/明天/下周/去年/每年/具体日期
- 记忆写入带 `occurredAt`
- `mind_fact`：按 fact_key/value 精确查
- 不确定提示：“记不清就说记不清”
- 工具数 10→11，测试期望同步

测试：

```
TM-1..3 pass
FL-1 pass
```

## v67 真人聊天

- 新增 `humanChatBrief`：短句、少总结、不客服腔、不暴露系统、不知道就说记不清
- 低电量/低心情自动短回
- 短句提示优先级提高，避免被其他状态挤掉
- 盲测集：[HUMAN-BLIND-v67.md](HUMAN-BLIND-v67.md)

测试：

```
CS-1 pass
PACE-2 pass
```


## 1000 轮稳定性

`test/accept/stability-1000.mjs`：1000 轮完成，18386ms，召回通过。
