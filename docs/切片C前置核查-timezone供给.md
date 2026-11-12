# 切片 C 前置核查：timezone 供给能力（只读）

状态：**只读核查，未改任何代码/判据/fixture。**
授权：仅核查 5 项，不含切片 C 实现。

---

## 0. 结论（先说最重要的两条）

| 问题 | 结论 |
|---|---|
| 宿主是否传入 timezone？ | **完全没有**：全仓 0 处调用方传 timezone |
| 宿主调用 `memory.encode` / `memory.maintain` 的路径在哪？ | **本仓库里没有宿主/应用层** —— 只有 `scripts/` 下的自用脚本在调 |

**这意味着：切片 C 即使实现正确，本仓库内也没有能提供 timezone 的生产调用方。**
切片 C 的生产价值取决于"是否存在一个会传 timezone 的宿主"，而该宿主**不在此仓库**。

---

## 1. 宿主调用路径追踪（第 1 项）

### 1.1 仓库结构（顶层）

```
core/  scripts/  test/  docs/  models/  content/  archive/  .v4-build/  _tmp_h3/
```

**没有 `src/`、`app/`、`host/`、`server/` 之类的应用层目录。**

### 1.2 调用 `memory.encode` / `memory.maintain` 的位置

全仓 grep（排除 `node_modules`、`core`、`test`）只命中 **`scripts/` 下两个脚本**：

| 文件 | 行号（部分） |
|---|---|
| `scripts/build-v327.mjs` | 25, 29, 33, 72 |
| `scripts/effectiveness-probe.mjs` | 57, 59, 68, 82, 89, 91, 106 |

**这两个都是构建/探针脚本，不是产品宿主。**

### 1.3 结论

- 本仓库**不包含**产品宿主；
- 因此"宿主调用路径"在仓库内只能追到脚本；
- 真正的宿主（若存在）在仓库外，**我无法核查其是否有用户时区数据源**。

**这是本次核查最重要的边界：不是"宿主没传"，而是"宿主不在可核查范围内"。**

---

## 2. 宿主是否有用户/会话时区数据源（第 2 项）

| 检查项 | 结果 |
|---|---|
| `core/api.js` 中读 `ctx.timezone` | **0 处**（I3 只把 `buildContractOpts(ctx).context` 透传下去，`ctx.timezone` 需调用方给） |
| `core/schema.sql` 中时区列 | **0 个** |
| 全仓（排除新增模块与 node_modules）`timezone` 出现位置 | 仅 `core/claims.js`（我新增的透传）+ `docs/*.json` 快照 |
| `docs/K1-K7-A1A3落地后快照-dba5d190.json` 中的 `timezone` | 是**期望字段名**（`"precision.aggregate" / "timezone" / "normalized"` 并列），**不是输入参数** |

**结论：仓库内不存在任何用户时区或会话时区数据源。**

---

## 3. timezone 传入覆盖率（第 3 项）

| 入口 | 调用方 | 是否传 timezone | 覆盖率 |
|---|---|---|---|
| `memory.encode`（`api.js:495`） | 仓库内：`scripts/build-v327.mjs` 等 | **否** | **0%** |
| `memory.maintain`（`api.js:970`） | 仓库内：`scripts/effectiveness-probe.mjs` 等 | **否** | **0%** |
| 判据（4 个 test 文件） | — | **否** | **0%** |
| **合计** | | | **0%** |

---

## 4. 明确 / 缺失 / 非法 三态分布（第 4 项）

| 状态 | 数量 | 说明 |
|---|---|---|
| **明确时区**（`context.timezone` 合法且非空） | **0** | 无任何调用方传 |
| **缺失时区** | **全部** | 所有入口均为 `undefined` → `normalizeContract` → `timezone.status='missing'` |
| **非法时区** | **0** | 无人传值，故不存在非法 |

---

## 5. 切片 C 的输入依赖与阻塞清单（第 5 项）

### 5.1 切片 C 的输入依赖

| 依赖 | 提供方 | 现状 |
|---|---|---|
| `context.timezone`（IANA 名） | 宿主会话配置 | **不存在** |
| `context.calendarRule` | 宿主会话配置（可缺省 gregorian） | 可缺省，已具备 |
| `now`（逻辑时刻） | 已有（`ctx.now` / `meta.nowMs`） | ✅ 已具备 |
| 两侧窗口（W5/W7/W8） | `core/timewindow.js` | ✅ 已具备（A/B 切片） |

### 5.2 阻塞清单

| # | 阻塞项 | 级别 | 说明 |
|---|---|---|---|
| **B1** | **仓库内无宿主**，无法确认真实时区来源 | **阻断** | 需先确认宿主位置与其会话配置能力 |
| **B2** | `ctx.timezone` 全仓 0 处传入 | **阻断** | 切片 C 接线后，凡含相对时间的引用全部 `timezone_missing` → `not_evaluable` |
| **B3** | 无"用户时区"持久化（schema 无列） | 非阻断（可后置） | 会话级可先由宿主按请求传，无需建列 |
| **B4** | 判据不传 timezone | 阻断（对验收） | 即使宿主补上，判据线仍 0 PASS；需单独的"判据补传"授权 |

### 5.3 若强行实施切片 C 会发生什么（如实预测）

```
encode/maintain 处理任何含「昨天/今天/本周/三点到四点」的证据
  → timewindow: timezone_missing
  → interval_constructible = false
  → 窗口比较无法进行
  → 相关引用 → not_evaluable（decision_state = null）
```

**即：切片 C 接线后，生产环境的"含时间表达"引用会集体转为 `not_evaluable`。**
这不是保守失败，而是**在缺少会话时区时的唯一诚实结果**；但如果宿主没准备好，会造成大面积功能降级。

---

## 6. 我的建议（不实施）

| 优先级 | 事项 | 理由 |
|---|---|---|
| **1** | **先确认宿主在哪、能否传 `ctx.timezone`** | B1 是根阻塞；不解决它，切片 C 只是无消费方的能力 |
| 2 | 若宿主可传 → 先做"仅在宿主提供 timezone 时启用窗口判定"的最小接线 | 避免大面积 not_evaluable |
| 3 | 判据补传另议 | 需单独授权，且要区分 timezone（会话级）与 completeness（证据级） |
| 4 | 切片 C 实现 | 在 1–2 有结论后再评估 |

---

## 7. 本次未做

- 未改任何代码（`core/`、`scripts/`、`api.js`）；
- 未改判据、fixture、期望；
- 未实现 `compareWindows`；
- 未推进切片 D/E；
- 未新增/修改任何原因码。
