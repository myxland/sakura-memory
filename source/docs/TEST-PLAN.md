# 自动化测试计划（v1）

> 目的：把「现在有什么功能」和「哪些能自动测、哪些不能」讲清楚。
> 数据以当前仓库实测为准：`npm run ci` = 85 个测试文件，pass 741 / fail 0；i18n 审计 = 956 个中文字面量，已包 71，约 7%。

## 一、功能地图

| 域 | 能力 | 现有自动化 |
|---|---|---|
| 卡库 | 新建/模板/向导、编辑（简单/完整）、绑定/解绑、待删/删除、Token 预算、版本历史/回滚、导入导出 | cards、card-patch、card-templates、card-lint、card-trial、cards-wiring、data、routes-http |
| 人格 | 六维、规则、反应表、示例对话、世界、判断、时间锚、口吻、禁用、喜好、矛盾 | core-traits、card-*、client-dataflow |
| 成长 | 章节、日记、周报、时间轴、去年今天、动态、每日一问、目标、一起在做、边界、共同回忆、自测 | story、activities、rituals、data、client-dataflow |
| 关系 | 人物档案、事实、印象、共同经历、课程、关系边、健康度、修复建议、关系网 | persons、person-layer、relations、repair、bonds、data |
| 记忆 | 捕获、召回、注入、温度、隔离、纠正、遗忘、合并、冲突、置信、别再提、媒体、记忆书 | fade、quarantine、memory-edit、consolidate、probe、source、data、story |
| 房间 | 建房、加人/减人、自动接力、上限、冷却、停用词、未读、清空、导出、会话绑定、房间设置 | rooms、room-consistency、client-dataflow、routes-http |
| 外出 | 贴吧只读、列表/帖子解析、草稿、审核、登录态、发帖、限流、多吧、我的帖子 | outing、tieba-auth、throttle、browser、security |
| 陪伴/生活 | 在场、心情、状态历史、提醒、日历、胶囊、快捷指令、草稿箱、投递队列、通知中心、免打扰、去重 | presence、mood、pacing、agency、rituals、data、client-dataflow |
| 通知/投递 | 站内通知、稍后/忽略、宿主能力适配、系统通知入口、投递计划、唤醒降级 | agency、pacing、delivery、notices/notice-*、data |
| 系统/数据 | 参数、体检、诊断、备份、迁移、恢复、导入、隐私、审计、限流、版本 | params-energy、backup、migrations、migration-drill、data、routes-http、security |
| 客户端 | 列表、详情 4 页签、搜索/命令、成长 3 页签、房间设置、空态、错误反馈 | client-bundle、client-dataflow、client-runtime |
| 模型/提示 | 注入拼装、Token、回复评估、TTS 适配 | prompt-inject、tokens、eval-*、voice |
| 质量 | i18n、契约、文档、依赖、性能 | check-contract/docs、i18n-coverage、perf、dist |

## 二、测试分层

| 层 | 内容 | 运行方式 | 现状 |
|---|---|---|---|
| L0 静态 | 语法、契约、文档、测试清点、i18n 覆盖 | `scripts/ci.mjs` | ✅ |
| L1 单元 | 纯函数/规则：评分、状态、通知、关系、记忆 | accept 各文件 | ✅ |
| L2 HTTP | 真实路由、错误码、鉴权、限流、脱敏 | routes-http | ✅ |
| L3 数据 | schema/迁移/回滚/备份/恢复/完整性 | migrations、migration-drill、backup、data | ✅ |
| L4 客户端 | 假 React：取数→setState→渲染、点击流程 | client-dataflow | ✅ |
| L5 真机 E2E | 真浏览器、真宿主、真 session | Playwright + 登录态 | ⬜ 需要环境 |
| L6 模型/对话 | 真模型多轮、人格一致性、记忆召回质量 | 模型凭据 + 人工评分 | ⬜ 需要模型 |
| L7 非功能 | 长历史、限流、安全、可访问性、视觉 | perf/security + 手动 | 部分 |

## 三、我能自行运行的

| 能力 | 能 | 说明 |
|---|---|---|
| 全量 CI | ✅ | 85 文件，741 项，当前全绿 |
| API/路由 | ✅ | 真实 HTTP，含错误码、限流、恢复路径校验 |
| 数据库/迁移 | ✅ | schema、v17→v18、失败回滚、备份可读 |
| 备份/恢复 | ✅ | 校验、恢复到新目录、哈希 |
| 客户端交互 | ✅ | 假渲染器点按钮、断言状态/文本 |
| 房间 API | ✅ | 建房/加人/规则/未读/清空 |
| 记忆生命周期 | ✅ | 捕获/召回/隔离/遗忘/合并/冲突 |
| 安全（静态） | ✅ | HTML 脚本剥离、路径穿越、导出脱敏 |
| 性能 | ✅ | 300/3000 条记忆注入 |
| i18n 覆盖 | ✅ | 只统计，不判断翻译质量 |

## 四、我不能自行完成的

| 能力 | 原因 |
|---|---|
| 真浏览器布局/视觉 | 需要 DSH GUI 登录态；Playwright 不能可靠拿到 launch token |
| 真模型角色对话 | 插件测试不调用模型；需要会话/模型凭据与人工判断 |
| 真实贴吧登录/发帖 | 需要账号、验证码、人工确认 |
| 系统通知真弹出 | 需要浏览器/宿主权限与事件触发 |
| 关窗后唤醒/投递 | 插件不在宿主调度器内 |
| TTS 播放 | 宿主无 speak 能力 |
| 独立应用打包 | 暂缓；需 app/ 与内核打包 |

## 五、建议新增的自动化（按优先）

### P0（先补，能立即跑）

1. **`sim-dialogue.mjs`：脚本化对话模拟**
   - 20 轮固定「用户说→她回」
   - 每轮走 capture → 记忆/人物/关系 → 召回
   - 断言：该记的进了、不该记的没进、注入包含正确来源
   - 不调用模型，属确定性模拟

2. **`persona-evolution.mjs`：性格养成**
   - 连续 30–50 轮带反馈的对话
   - 断言：六维/规则/习惯/章节按预期变化
   - 回滚版本后状态恢复

3. **`memory-lifecycle.mjs`：完整记忆生命周期**
   - capture → quarantine → consolidate → withdraw → restore
   - 每步断言可召回/不可召回、来源与生命周期

4. **`room-sim.mjs`：房间多轮**
   - 2 张卡 + 用户，自动接力到上限
   - 冷却、停用词、加人/减人、未读、清空

5. **`notification-rules.mjs`：通知规则**
   - 到期/未到期、免打扰、稍后/忽略、去重、草稿/队列

### P1（需要少量环境）

6. **`ui-e2e.mjs`（Playwright）**
   - 卡列表 → 详情 4 页签 → 成长 3 页签 → 房间设置
   - 需要 DSH URL 与登录态；可先写脚本，由你在本机跑

7. **`visual-regression.mjs`**
   - 关键页截图 + 像素阈值
   - 基线需真机生成

8. **`i18n-gate.mjs`**
   - 覆盖率阈值（例如 90%）接入 CI；现在 7%，先不设硬门槛

### P2（依赖模型/外部）

9. **`model-dialogue-eval.mjs`**：真模型 10 个场景，人工评分表
10. **`tieba-live.mjs`**：只读列表/帖子解析；发帖单独人工
11. **`notify-live.mjs`**：浏览器权限与真实弹出

## 六、执行顺序

```
第 1 周：P0-1/2/3   （对话、人格、记忆）
第 2 周：P0-4/5     （房间、通知）
第 3 周：P1-6/7     （E2E/视觉，需环境）
之后：   P2          （模型、贴吧、通知真机）
```

## 七、退出标准

- P0 全绿，且每个失败能定位到模块/路由
- 全量 CI 不低于当前 741，fail 0
- P1 E2E 至少覆盖：卡列表、详情、成长、房间设置、备份
- 外部依赖项明确 `unsupported`，不伪装通过

## 八、命令

```bash
cd source
npm run ci
npm run test:client
node scripts/i18n-coverage.mjs
node test/accept/perf.mjs
node test/accept/security.mjs
```

## 九、风险

- 假渲染器不是 React，不能证明真实布局/焦点/弹窗
- 脚本化对话不是模型，不能证明"像不像人"
- 迁移/备份测试用的是临时目录，不是真用户库
- 视觉回归需要真实登录态，不能靠猜测
