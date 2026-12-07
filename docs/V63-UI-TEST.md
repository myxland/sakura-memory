# v63 UI 与测试进度

日期：2026-12-07

## 已完成

### UI

- 人物模式开关（动作语义）
- 人物首页
- 卡片详情页签合并：概览 / 记忆 / 关系 / 更多
- 参数页分区：Embedding / 数据与导出
- 顶部 Embedding 状态
- 全局 Embedding 配置
- aria-label 补齐

### 运行冒烟

```
node scripts/ui-interaction-check.mjs
5/5 pass
```

- 打开人物卡管理
- 人物模式切换
- 管理模式切回
- 打开卡片详情
- 参数页 Embedding

### 其他验证

| 项 | 结果 |
|---|---|
| a11y | pass，unlabeledInputs 0 |
| coref | 4/4 |
| memory-audience | pass |
| person-access | pass |
| embedding-config | pass |
| online-embedding | pass |
| dsh-persona profile | 8/8 |
| backup | 6/6 |
| migration | 1/1 |
| perf 300/3000 | 2/2 |

### CI

```
206 文件
pass 1300 / fail 0 / skip 5
```

## 还没完成

### 交互式 E2E

当前只到：

- 打开面板
- 切模式
- 打开详情
- 打开参数

还没做真实：

- 建卡
- 编辑卡
- 绑定会话
- 聊天
- 记忆
- 导入
- 任务回执
- 备份/恢复

### 视觉基线

未刷新：

- 1280 浅色
- 1280 深色
- 390 浅色
- 390 深色
- 人物模式
- 管理模式

### 跨 profile 运行

`dsh-persona` 只做了配置检查，没有实际启动验收。

### 故障注入

未做：

- 模型超时
- 模型空回复
- embedding 不可用
- 后端 500
- 数据库锁
- 磁盘满
- 配置文件损坏

### 长稳

未做 100 轮/24 小时。

## 结论

```
UI 冒烟：通过
基础权限/embedding/备份/性能：通过
完整交互式 E2E：未完成
视觉基线：未完成
故障注入：未完成
```

## 视觉基线（已捕获）

`scripts/ui-baseline-v63.mjs` 生成：

- `docs/evals/screenshots/v63-wide-light.png`
- `docs/evals/screenshots/v63-wide-dark.png`
- `docs/evals/screenshots/v63-mobile-dark.png`
- `docs/evals/screenshots/v63-persona-home.png`
- `docs/evals/screenshots/baseline-v63.json`

当前只做基线捕获，未接入逐像素门禁。

## 深流程 E2E（手工 UI）

2026-12-07 实测：

- 建临时卡 `E2E临时卡`：通过
- 编辑一句话：通过
- 打开详情：通过
- 详情页签为 概览/记忆/关系/更多：通过
- 空记忆状态：通过
- 删除临时卡：通过
- 卡库恢复为 5 张：通过

未覆盖：

- 绑定会话
- 聊天
- 记忆写入
- 导入
- 任务回执
- 备份/恢复 UI

## API 数据链路

2026-12-07 实测：

- 建临时卡：通过
- `import mode=A`：read=2，seeds=2，outcome=imported
- `backupCard`：ok
- 删除临时卡：通过
- 卡库恢复为 5 张：通过

未通过：

- `import mode=chat`：read=0，不写入
  - 原因：`runImport` 只认 A/B1/B2，`CHAT` 落到本地抽取
  - 待修：把 `chat` 映射到 A，或提供对话专用导入

## 修复

`mode=chat` 已映射为 `A` 导入。

回归：

```
node test/accept/import-chat-alias.mjs
IM-1 read=2
pass 1 / fail 0
```

## 绑定/聊天测试

尝试路径：

1. 新建临时卡 `E2E绑定卡`
2. 打开新会话
3. 打开 preset 选择器

结果：

```
preset 列表没有新卡
```

原因：

```
presetSync 已写入 cordis.patch.yml
但 DSH 的 preset 选择器不热加载
```

结论：

- 新卡绑定需要重启 DSH 后才会出现在 preset 选择器
- 本轮没有绑定，也没有写入聊天记忆
- 临时卡已删除，卡库恢复 5 张

这说明绑定 E2E 不是纯 UI 测试，必须跨一次进程重启。

## 任务/性能补充

- `task-receipts`：4/4
- `scheduled-tasks`：1/1
- `perf-deep`：2/2
- `graph-performance`：1/1

## 待重启绑定卡

已创建并保留：

```
E2E绑定卡
```

用途：重启后验证 preset 绑定/聊天/记忆。

测试完成后删除。
