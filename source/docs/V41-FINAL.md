# v41 最终报告

## 已完成

### 1. 评测路由器

- `lib/eval/router.js`
- 按题启用情绪命名
- `emotion_naming` / `emotion_naming_allow_advice`
- 最后一条 A 的 meta / 问办法判断
- 默认关闭，`router` opt-in

数据：

| 项 | 结果 |
|---|---:|
| 100 题插件基线 | 1215/2756（44.1%） |
| 50 题 v2 训练集 | 676/1341（50.4%） |
| holdout 1 | 路由器选中 0，不误伤 |
| holdout 3 | 路由器选中 0，不误伤 |

### 2. 学习层审计与回滚

- `persona_audit` before/after
- traits 快照
- `trait_nudge` / `promote_stance` / `decay` 审计
- `rollbackToAudit` 恢复 traits
- `rollbackLearned({kind:'audit'})`
- `learnState` 暴露 `personaAudit`

测试：

```
LA-1 ~ LA-4
```

### 3. NapCat / OneBot

- `POST /api/dsh-mind/napcat`
- token 校验，无 token 拒绝
- 入站去重/100 次重放
- inbox
- 手动/自动回复
- 上下文预算
- 长度/并发
- 重复拦截
- 失败重试/回执
- 降级跳过
- 自动补发
- 双通道隔离
- 舞台动作清洗
- 编造检测/拦截
- 质量检查/闸门
- token 脱敏
- 配置 UI

测试：

```
NC-1 ~ NC-23
QQH-1 ~ QQH-3
RH-73 ~ RH-75
```

## 验证

```
routes-http：80/80
CI：156 文件 / pass 983 / fail 0
```

## 真实外部依赖（未验证）

- NapCat 实例
- QQ 号/登录态
- webhook 可达性
- QQ 风控
- 微信 PC 进程
- 抖音/贴吧/NGA 登录态

## 已知边界

- 真实 QQ 收发货未跑
- 自动回复质量未在真机评估
- 路由器在 holdout 上选中 0，收益只在训练集
- 100 题仍不是 296 全量
- 编造/质量闸门默认关闭
- 所有外发默认关闭、干跑默认开

## 结论

v41 的三块功能已落到代码、测试、文档：

1. 评测路由器可 opt-in
2. 学习层可审计/回滚
3. NapCat 接入准备完成，真实环境待外部联调

没有伪造真实 QQ 分数或外部连接结果。
