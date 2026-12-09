# dsh-mind

DSH 客户端插件：给人物卡加持久记忆、情绪、关系、风格、频道和审核。

系统未上线，只维护最新实现，不做旧版本兼容。

## 结构

```
lib/          后端：记忆、人格、情绪、频道、归档、自检
client.js     唯一 React 客户端 bundle
cards/        种子人物卡
test/         验收与回归
scripts/      CI、迁移、盲测包
docs/         设计、使用、待办
```

零运行时依赖；Node ≥ 22；SQLite 使用 `node:sqlite`。

## 命令

```bash
npm run check      # 语法检查
npm test           # L1 验收
npm run ci         # 全量 CI
```

## 当前能力

- 人物卡、房间、宿主档案
- 情绪十类投影、信任、账本、冲突、内驱
- 风格画像、旋钮、声音、风格库、演化
- 梗百科、语义 emoji、自定义表情包
- 每日记忆摘要、按人/时间检索、关系图
- L0 原话归档、门牌、日记投影、改动流水、收藏、醒来自检
- B站匿名只读（搜索/视频/评论）
- 贴吧/QQ/微信/抖音只读/草稿边界
- 审核、AI 标注、限频、入站/出站过滤

## 数据

默认路径：

```
~/.dsh-mind/
  mind.db
  cards/<id>/data/mind.db
  archive/
  memes.db
```

附件和工具大输出不进入聊天正文。

## 已知边界

- 贴吧匿名 HTML 返回 403，只读楼层需要 BDUSS。
- 真实 QQ/微信发送需要 OneBot/NapCat、webhook、白名单。
- 抖音只有只读适配器和草稿。
- 发帖/回帖/私信未开放。
- 真人盲测尚未执行。

## 文档

- [待办](docs/TODO.md)：唯一任务清单
- [使用与组件](docs/USER-GUIDE.md)
- [总体设计](docs/心智系统-总体设计-v4.0.md)
- [频道](docs/CHANNELS.md)
- [上下文策略](docs/CONTEXT-POLICY.md)
- [记忆纪律](docs/MEMORY-DISCIPLINE.md)
- [威胁模型](docs/THREAT-MODEL.md)
- [测试计划](docs/TEST-PLAN.md)
