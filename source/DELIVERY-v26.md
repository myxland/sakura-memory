# v26 自主进化交付说明（当前）

> 范围：`PLAN-v26-自主进化.md` 的有界 C。
> 结论：**Phase 1–3 代码已实现，真实 DeepSeek 抽取已实测；知乎受站点反爬限制，定时 30 分钟实跑与跨 3 来源升级尚未实跑。**

## 一、已完成

### Phase 1

- 通用网页 + 贴吧读取，HTTP + Edge 渲染兜底
- URL 安全：SSRF、内网、重定向逐跳
- 素材清洗、URL 去重、短文本拒绝
- `ctx.llm` 适配（自动选 provider/model、usage 记账）
- 候选抽取：严格 JSON、坏 JSON/无模型明确失败
- 手动「出去逛逛」
- S12 离线测试

### Phase 2

- 兴趣/表达学习层
- 跨 3 个**来源**才升级
- 注入【最近感兴趣】【最近说话方式】
- Governor 六维微调（预算/弧线内）
- 30 天衰减、按条回滚
- 审计 `learn_audit`
- 成长页学习 UI：兴趣/表达/变更/候选/回滚/清理
- NGA / 知乎 / B 站正文提取

### Phase 3

- 学习队列：入队、先入先出、失败重试 2 次
- 暂停/恢复、每卡自动开关
- 定时器：默认 30 分钟，只处理 auto=1，非卡模式单实例
- 来源多样性、token 预算（0=不限，>0 生效）
- 内容闸门：注入/广告/隐私/暴力，空白/零宽绕过
- 知乎/NGA 登录墙识别
- 1000 篇素材核心隔离压力

## 一·B 真机实测（2026-11-20）

- provider：`deepseek-official`
- 模型：`deepseek-flash`、`deepseek-v4-pro`
- MDN CSS 页面：`stored=10`（兴趣 5、表达 5）
- MDN HTML 页面入队后跑一条：`stored=10`
- 学习页：候选 20
- 自动开关：`auto=true/false` 均 200
- 知乎问题页：站点返回 `40362 请求异常`，识别为 `source_blocked`，不再入库/喂模型

未实跑：

- 定时器等 30 分钟
- 跨 3 个不同来源的同类内容升级

## 二、数据与接口

新增表（按卡库，按需建，不升 schema）：

```
learn_articles
learn_candidates
learned_interests
learned_styles
learn_queue
learn_audit
```

接口：

```
cards op=learnState
cards op=learnBrowse
cards op=learnRollback
cards op=learnDecay
cards op=learnQueueAdd
cards op=learnQueueList
cards op=learnQueueRun
cards op=learnPause
cards op=learnAuto
```

## 三、测试

```
S12：24 项
learn-stress：1 项（1000 篇）
全量 CI：94 文件 / pass 787 / fail 0
```

## 四、外部验证

已完成：

1. 真实模型「出去逛逛」：MDN CSS 抽取 10 条
2. 队列跑一条：MDN HTML 抽取 10 条
3. 自动开关：开/关均成功
4. 知乎反爬：40362 识别为 `source_blocked`

未完成：

1. **定时实跑**：开启自动等 30 分钟
2. **跨 3 个不同来源升级**：需要三个来源的同类内容
3. **知乎登录后只读**：当前被站点反爬挡，需登录态/另一网络
4. **模型级长文注入**：真实模型返回恶意内容时的过滤

## 五、配置

```yaml
config:
  learn:
    autoIntervalMs: 1800000   # 默认 30 分钟
```

每卡自动开关在成长页；默认关。

## 六、边界

- 核心/关系/边界只读，学习层不能写
- 不自动发帖/私信
- 不绕登录/验证码
- 知乎只读，不批量
- 来源多样性按 source 去重
- 0 token = 测试不限；>0 用完停

## 七、手动 smoke 清单

1. 重启 DSH
2. 打开任意卡 → 更多 → 成长状态
3. 输入一个公开网页 → 出去逛逛
4. 看是否出现候选/兴趣；失败看提示
5. 加入队列 → 跑一条
6. 开自动 → 等 30 分钟或改小 `autoIntervalMs`
7. 知乎登录后重复第 3 步
8. 查看审计/回滚是否可见
