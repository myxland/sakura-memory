# v42 最终报告

## 结果

71 项开发清单已全部实现并合入；有 5 个真实模型红队用例因缺少凭据被 SKIP，不计 pass。

## 清单

### A 核心/记忆 1-10

1. 恢复语义：UI 改走 `restoreFull`（账本恢复），不再用简单拷贝
2. 学习失败锁 URL：失败删除文章/候选，允许重试
3. 核心冲突：`rejected` + `learn_core_conflict` 审计
4. md 审计快照：`exportMemoryMarkdown` + `cards op=exportMemoryMd`
5. 时间效度：`validityOf` + recall 过滤未生效/过期
6. 会话隔离：`sessionId` 写入 scope，recall 只召回本会话 + 全局
7. 证据防火墙：`requireEvidence` opt-in，无来源/引用拒写
8. 校准建议：`suggestCalibration` + `learnCalibration`，只读
9. 保护 UI：记忆列表保护/取消保护
10. 遗忘 UI：受保护记忆二次确认 + `override`

### B 学习 11-20

11. personaAudit 分页/筛选/摘要
12. 按天回滚 `rollbackLearnedToDay`
13. 30 天衰减改归档，不硬删
14. 兴趣 20 条表级触发器
15. 同源连续 3 天升级
16. 来源权重/白名单
17. 候选审核/采纳后端
18. learned_stances 展示数据
19. 自动发现多来源（B站+贴吧+配置）
20. 学习历史图表数据

### C 评测 21-27

21. HeartBench 296 加载/分批/checkpoint
22. 模型路由器
23. holdout precision/recall 工具
24. Hive 108/180 全量
25. CharacterEval 适配
26. PersonaGym / InCharacter 适配
27. 评测报告后端 + `evalReport` 路由

### D 渠道 28-31

28. B站正文/简介/评论深度
29. 多通道身份合并
30. token 轮换/宽限/撤销/审计
31. 配置导入/导出（版本化/脱敏/校验）

### E 发布 32-35

32. CI 真实 E2E：环境可用 5/5，不可用 SKIP
33. CI 红队：规则 5/5；真实模型 5 SKIP（缺凭据）
34. 定时器可观测性：last/next/error/counts，已接 drain
35. 视觉回归稳定化工具 + 静态测试

### F UI 36-71

36-50：tokens、深色、字体、图标、动效、卡片、封面/头像、快捷条、最近对话/访问、筛选排序、记忆搜索高亮、命令面板、虚拟化、图表

51-71：回复解释、关系网、房间在场、通道面板、token UI、诊断包、骨架屏、空/错态、Toast/撤销、确认 diff、校验/草稿、设置搜索、快捷键、焦点/可访问性、触屏、响应式、打印、首启、中文文案、按需加载

## 验证

```
routes-http：82/82
client-dataflow：153/153
CI：175/175 文件
pass 1213 / fail 0 / skip 5
```

5 个 skip：

- 真实模型红队缺 `DSH_REDTEAM_API_BASE / KEY / MODEL`
- 未执行，不计 pass

## 已知限制

- 真实 QQ/NapCat、微信、抖音、贴吧、NGA、知乎未联调
- 真实模型评测未跑；评测适配器只有 fixture
- F51 不是逐句归因：宿主无回合钩子
- F71 未做代码分包，只做按需取数/渐进渲染
- F57/F58/F60/F61 覆盖部分场景
- 视觉像素门禁只有工具和静态测试
- 真实模型红队未执行
