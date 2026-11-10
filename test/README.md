# 测试目录的权威层级

本目录有两类测试，**等级不同，别混用**。

## 1. `independent/` —— 唯一验收依据（A 级）

- 由**独立的人**（子代理）只读设计文档撰写，**不读项目内已有测试**
- 我（实现者）**不得编写、不得修改**这些脚本
- 失败时我只能改 `next/core/`，不能改脚本
- 只有这一类全部通过，才允许说"这一批过了"

## 2. `*.test.mjs` —— 实现者自测（B 级，仅供参考）

- 我写的，天然有"迁就自己实现"的倾向
- 用途：快速回归、定位问题
- **不能作为验收依据**；与 A 级冲突时，以 A 级为准

## 3. 变异检验（C 级→用于校验 A 级）

- 由独立的第三方撰写
- 作用：证明 A 级脚本**能失败**（判据不恒真）
- 若某个变异存活，说明 A 级有洞，需要**让人补脚本**，而不是我改判据

## 复现命令

```
node next/test/independent/core-contract.test.mjs      # §4–§5
node next/test/independent/persona-contract.test.mjs   # §6–§11
node next/test/independent/mutation-check.test.mjs     # 判据鉴别力
node next/test/run-all.mjs                             # 实现者自测（B 级）
```

## 当前批次

**第 1 批：基础层**（`core/`：values / constants / decay / params / errors / schema）
第 2–7 批尚未开始；未过本批门禁不进入下一批。
