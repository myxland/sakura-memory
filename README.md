# PersonalMemory — 心智系统（记忆 + 人格插件）

> 这是 `mind-persona` 的**活动工程**（原工作区 `E:\WorkSpace\DshMemory` 已冻结为历史）。
> 权威设计：[心智系统-总体设计-v3.2.6.md](心智系统-总体设计-v3.2.6.md)（**冻结，不改；修订进 docs/v3.2.7-修订建议\*.md**）。

## 目录

| 路径 | 内容 |
|---|---|
| `core/` | 实现（14 个内部 API 方法、衰减、生命周期、检索融合、DLCM 组装、安全与审计） |
| `test/` | 独立判据：`test/*.test.mjs`（B 级 7 份）+ `test/independent/*.test.mjs`（A 级 18 份 + 变异检验） |
| `docs/` | 裁决记录、状态台账、待确认事项（当前 0 条）、门禁总表与方法论、变异日志、判据修订清单 |
| `content/` | 人格卡与口癖校验卡（产品内容） |
| `心智系统-总体设计-v3.2.6.md` | 权威设计 |

## 跑测试

```powershell
# 全套（A 级 18 份 + B 级 7 份）
node test/run-all.mjs

# 单份
node test/independent/batch6-api.test.mjs
node test/independent/core-contract.test.mjs

# 变异检验（约 10 分钟，会复制整树到沙箱）
node test/independent/mutation-check.test.mjs
```

需要 Node ≥ 22（用到 `node:sqlite`）。

## 三条硬规矩（本工程的工作方式）

1. **判据必须由独立作者写**，实现方不得修改任何 `test/**` 断言；实现只按判据改到全绿。
2. **`executed ≠ verified`**：设计裁决、实现、判据、变异、独立审核**五态分列**，见 `docs/状态台账.md`。
3. **不许假绿**：判据若"改坏实现能红、只改自报值仍绿"，它就是自报式的，必须重写（方法论第 72 条）。

## 当前状态

见 [docs/状态台账.md](docs/状态台账.md)、[docs/gate-summary.md](docs/gate-summary.md)、以及最近一轮裁决执行记录 [docs/裁决执行记录-2026-11-10-第三轮.md](docs/裁决执行记录-2026-11-10-第三轮.md)。

## 安全

凭据**不在仓库内**（`.gitignore` 已挡 `*.credentials` / `*credential*.txt` / `.env` / `secrets/` / `_private/`）。任何凭据只放仓库之外。
