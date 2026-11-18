# AGENTS.md · 心智系统 v4 实现期硬约束

本文件每次会话**自动加载**。它只写**不可协商的规则**与**目录契约**；
进度、待办、未实现清单一律看 `README.md`（那里是唯一进度真源），
与设计不一致之处一律看 `source/DEVIATIONS.md`。

---

## 0 · 开工前必读（写给下一个会话）

1. 读 `README.md` 的「当前进度」与「未实现清单」——**不要**凭印象假设某模块已存在。
2. 读 `source/DEVIATIONS.md`——凡与设计不符处都已登记，别把偏离当 bug 又改回去。
3. 规格只看 `心智系统-总体设计-v4.0.md`；`v3.2.8` 仅追溯用，`backup/` 一律只读。

---

## 1 · 四条硬规则

### R1 · 未跑即未完成

任何「通过 / 已修复 / 可运行 / 与设计一致」的结论，**必须同时给出**：
命令原文 + 该命令的原始输出 + 退出码。缺一项 → 视为**未验证**，不得写进任何文档或交付报告。

### R2 · 设计不写实现，实现不猜设计

- 设计文档只写「必须满足什么 + 怎么算通过」，不写参考实现。
- 实现依据只有 v4.0 正文。文档没规定、或无法完全照做的 → 必须登记到 `source/DEVIATIONS.md`：
  写清「文档原文 / 实际做法 / 原因 / 风险 / 待验证」。
- **禁止**把「文档没说」当成「可以随便定」，也禁止把偏离描述成符合设计。

### R3 · 平台语义先实验再断言

涉及 `node:sqlite`、`node:crypto`、文件锁、时区/夏令时、`Intl`、FTS5 的行为，
先跑 ≥10 行最小实验并贴输出；报告中每条技术断言须标 `实测` / `文档依据` / `未验证`。

### R4 · 不越授权边界

- 本次授权（2026-11-17）：**先一次性实现全部功能，最后统一验收**。
- 不删除 `backup/`；不修改两份设计文档；不在 `source/` 之外写业务代码。
- 不引入任何运行时依赖：`package.json` 的 `dependencies` 必须恒为 `{}`；
  测试只用 `node:test` + `node:assert`（不装测试框架）。

### R5 · 单一真源

同一概念只允许一处定义，其余位置**引用**而非复述：

| 概念 | 唯一真源 |
|---|---|
| 常量/预算/阈值/半衰期/能量参数 | `lib/constants.js`（可被 `lib/params.js` 覆盖层覆写） |
| 错误码与用户话术 | `lib/errors.js`（附录 B 的实现） |
| 事件类型白名单 | `lib/constants.js` 的 `EVENT_TYPES` |
| 账本动作与归约 | `lib/self/ledger.js` |
| 状态三轴与操作矩阵 | `lib/self/state.js`（§5.9） |
| 恢复流程步骤 | `lib/port/restore.js`（§10.2 步骤 0–7） |
| 进度与未实现清单 | `README.md` |
| 偏离 | `source/DEVIATIONS.md` |

---

## 2 · 目录契约

```
source/
  package.json          零依赖；engines.node >= 22
  DEVIATIONS.md         偏离登记（只增不改）
  scripts/
    syntax-check.mjs    语法自检（npm run check）
  lib/
    constants.js        常量与 8 个版本号（R5 真源）
    errors.js           13 公共码 + 原因码 + 三风格映射
    params.js           参数覆盖层（范围校验 + 版本）
    api.js              14 个内部方法（附录 A）
    index.js            入口 / 装配
    util/               ids · time · atomic · hash · text
    sys/                paths · lock · instance
    crypto/             keys（KEK/DEK）· payload（载荷仓加密）
    self/               eventlog · projection · ledger · state · capture · growth
    db/                 db.js · schema.sql
    sem/                store · scoring · retrieval · recall
    persona/            traits · claims · assemble
    presence/           schedule · energy · consent · notes
    safety/             guard · privacy（G1/G2）· write-gate（G-Write）
    port/               backup · restore · migrate · selfcheck · diagnostics
    freshness/          L0/L1/L2 新鲜度来源（L2 仅接口与故障桩）
  test/
    unit/               单元判据（node --test）
    accept/             §16.5 的 25 项验收（按档位判适用性）
```

`lib/` 下的目录若尚未创建，即为**未实现**——不要以为空目录表示已完成。

---

## 3 · 提交前强制自查

```
[ ] npm run check 退出码 0（语法层）
[ ] 每个"通过"都附命令 + 原始输出 + 退出码（R1）
[ ] 偏离已写入 DEVIATIONS.md，且未伪称符合设计（R2）
[ ] dependencies 仍为 {}（R4）
[ ] 未改 backup/ 与设计文档（R4）
[ ] 同一概念未在多处重复定义（R5）
[ ] README 的「当前进度 / 未实现清单」已同步
```

---

## 4 · 禁止事项（出现即视为本次任务失败）

- 声称「测试通过」而无命令与输出。
- 为了让用例变绿而修改断言（应改实现或登记偏离）。
- 把 `impl_status` 写成 `done` 而无可复现证据。
- 在 `backup/` 里修复旧实现（那是冻结区）。
- 引入 npm 依赖来解决本可手写的问题。
