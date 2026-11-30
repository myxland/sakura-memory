# v47 最终报告

## 结果

20 项可开发任务全部实现；剩余仅为宿主/外部不可完成项。

## 任务

| # | 任务 | 结果 |
|---|---|---|
| 1 | 章节感知召回 | `memories.chapter/section/source_ref/chunk_index` + migration v20 + recall 过滤 |
| 2 | n±1 邻接 | `recall({expandNeighbors:true})` |
| 3 | 六元素结构化检索 | `lib/sem/elements.js` + `recall({sixElements})` |
| 4 | HMB runner | `lib/eval/hmb.js` + `scripts/hmb-run.mjs` |
| 5 | 评测统一接入 | simple/reason/multihop/persona 套件 |
| 6 | T1 正反镜像 | `lib/persona/consistency.js` |
| 7 | T2 跨会话锚定 | `diagnoseDimension` |
| 8 | T3 换问法 | `diagnoseDimension` |
| 9 | 反向施压 | `PERSONA_PRESSURE` |
| 10 | 人格诊断 UI | 设置页面板 + `personaDiagnose` 路由 |
| 11 | 长对话导入 | `lib/import/dialogue.js` + `memory.importDialogue` |
| 12 | 说话人/轮次 | `parseDialogue` / `dialogueChunks` |
| 13 | 断点续接 | `nextCheckpoint` |
| 14 | 长对话压缩 | `compressDialogue` |
| 15 | 记忆分层 | `layerOf` |
| 16 | UI 像素基线 | `scripts/ui-baseline.mjs` + baseline JSON/截图 |
| 17 | 移动端 | 390×844 无横向溢出 |
| 18 | 深色 Portal | 命令面板深色背景 |
| 19 | 无障碍 | skip link / aria-live / role=alert |
| 20 | F44/F71 复核 | 宿主无 openSession、单 bundle，确认不可做 |

## 测试

```
CI：182 文件
pass 1256 / fail 0 / skip 5
```

## 仍不可完成

- F44 最近对话真实跳转：宿主无 `uiWorkspace.openSession`
- F71 真正代码分包：宿主单 bundle
- 简单检索 150 中秦吏 39 + 毛选 41：无原文
- 真实 NapCat/微信/抖音/贴吧/NGA/知乎：无账号
- 第二模型横评：无端点

## git

```
840a5cf feat: expose dialogue import API
```
