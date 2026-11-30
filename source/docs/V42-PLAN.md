# v42 开发计划

## 口径

只列可开发且未完成/半成品；i18n 只做中文；不列纯外部依赖项。

## 工作流

| 流 | 范围 | 清单 | 写作用域 | 并行 |
|---|---|---|---|---|
| A 核心/记忆 | 1–10 | 恢复语义、URL 锁、冲突审计、md 快照、时间效度、会话隔离、证据防火墙、校准建议、保护/遗忘 UI 后端 | lib/memory、lib/port、lib/api.js、lib/learn（冲突） | 与 B/C/D/E 并行 |
| B 学习 | 11–20 | 审计 UI 数据、按天回滚、权重衰减、20 上限、同源 3 天、来源权重、候选审核后端、stances、多来源、历史图表 | lib/learn、lib/persona/traits.js | 与 A/C/D/E 并行 |
| C 评测 | 21–27 | 296、模型路由器、holdout、Hive 全量、CharacterEval、PersonaGym/InCharacter、评测页后端 | lib/eval、scripts | 与 A/B/D/E 并行 |
| D 渠道 | 28–31 | B站正文、身份合并、token 轮换、配置导入导出 | lib/channels | 与 A/B/C/E 并行 |
| E 发布 | 32–35 | E2E、红队、定时器观测、视觉回归 | scripts/ci、test | 与 A/B/C/D 并行 |
| F UI | 36–71 | 设计系统、深色、动效、卡片、搜索、图表、关系网、状态、无障碍、移动、打印、引导、中文文案、懒加载 | client.js | 串行，必须单 agent |

## 并行规则

- F 全部串行，因为都改 `client.js`
- A/B/C/D 文件级分离，可并行
- 共享 `lib/index.js` 的路由改动由主 agent 串行集成
- 每个子任务先跑本域测试，主 agent 再跑全量 CI
- 每批 commit + push

## 批次

1. A 1–3 + B 11–14 + C 21–24 + D 28–29
2. A 4–6 + B 15–17 + C 25–26 + D 30–31
3. A 7–10 + B 18–20 + C 27
4. E 32–35
5. F 36–50
6. F 51–71
