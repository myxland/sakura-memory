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

## 故障注入

新增：

```
test/accept/fault-injection.mjs
```

- 配置缺失不崩
- 非法 URL 被拒
- 空导入返回验证错误

结果：3/3。

## 绑定/聊天实际结果

2026-12-07：

- 新会话选择 `E2E绑定卡` preset：通过
- 会话标题变为 `E2E绑定卡的家`
- 发消息并收到回复：通过
- 卡片状态：`bound: true`

绑定会话：

```
session-816ead53-ea67-410a-8a35-f12894b19d69
```

## 发现的新 bug

聊天后 `memories=0`。

数据库检查：

```
candidate_queue.state = failed
last_error = QUOTE_NOT_SUBSTRING
```

原因：

- 捕获的 `quote` 不是 `text` 的子串
- `rememberAsync` 入队后永久失败

已修：

```
quote 不是 text 子串时，丢弃 quote，不阻塞记忆写入
```

回归：

```
QF-1 pass
```

待重启后验证真实聊天记忆写入。

`E2E绑定卡` 暂保留，用于重启后复测。

## 记忆修复验证（2026-12-07）

重启后在同一绑定会话发送：

```
记住：我喜欢下雨天。
```

结果：

- `memoryGraph.total = 1`
- `memories.fact_key = preference.like`
- `memories.value = 下雨天`
- 新队列不再因 `QUOTE_NOT_SUBSTRING` 失败

旧失败队列仍保留 1 条历史记录，不影响新记忆。

## 清理

`E2E绑定卡` 已 release + delete：

- 卡库恢复 5 张
- 目录删除因会话仍占用返回 EPERM，进入 pendingDeletes
- 重启或关闭会话后可 purge

CI：209 文件，pass 1305 / fail 0 / skip 5。

## 卡级备份校验

新增：

```
verifyCardBackup
```

API：

```
diagnostics op=backupVerify dir=<card-backups/...>
```

回归：

```
CB-1 卡级备份可校验
CB-2 篡改可发现
pass 2 / fail 0
```

真实卡快照：

```
小樱 card-backups/card_mwlpvfib8whwt-20261207-065245-944
```

## Embedding 状态修正

参数页本地状态之前误报不可用。

已改为读取：

```
models/bge-small-zh-onnx
```

CI：210 文件，pass 1307 / fail 0 / skip 5。

## 移动端自动审计

390×844 下 a11y-audit：

- unlabeledButtons 0
- unlabeledInputs 0
- imagesWithoutAlt 0
- skip 可用

结果：pass。

## 卡级恢复

新增：

```
restoreCardBackupToNew
```

API：

```
cards op=restoreCard dir=<card-backups/...>
```

回归：

```
CR-1 备份恢复到新卡：pass
```

真实小樱备份恢复到临时库：

```
ok: true
memories: 1
```

不覆盖现有卡。

## 跨 profile 配置加载

命令：

```powershell
& "D:\SoftWare\DeepSeek\resources\runtime\cli\bin\dsh.cmd" --profile dsh-persona --dump-config
```

结果：

- 退出码 0
- 输出含 `@deepseek-ai/dsh-base`
- 输出含 `dsh-mind`
- profile 可组合

未做：实际启动第二个桌面实例。

## 人物模式默认开启

- 默认 `personaMode = true`
- 人物首页成为默认入口
- 管理模式按钮用于展开参数/高级
- 测试夹具显式切到管理模式，断言不变

UI 冒烟仍为 5/5。

## 100 轮稳定性

新增：

```
test/accept/stability-100.mjs
```

结果：

```
100 轮 turn.end + remember + recall
1842ms
命中 1
pass 1 / fail 0
```

CI：212 文件，pass 1309 / fail 0 / skip 5。

## 跨 profile 实际启动

命令：

```powershell
dsh --profile dsh-persona --no-open --port 0
```

结果：

- 启动 Web UI
- URL 返回 200
- 带 token 建立会话
- `/api/dsh-mind/cards op=list` 返回 5 张卡
- 小樱/小澄/知世/小葵/澪 都在

验证后已停止该临时进程。

## 默认人物模式运行验证

重启后清空个人偏好再打开插件：

- 顶部显示「管理模式」→ 当前是人物模式
- 人物首页可见
- 参数/高级默认隐藏
- 5 张卡可见

截图：`docs/evals/screenshots/v63-default-persona.png`

## pendingDelete

`purge` 返回：

```
removed: 0
failed: []
```

`E2E绑定卡` 目录已不存在。
