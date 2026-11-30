# v42 清单 32–35 实现报告（真实 E2E / 真实红队 / 定时器可观测性 / 视觉回归稳定化）

- 仓库：`E:\WorkSpace\PersonalMemory`
- 分支：`mindcore-1a-impl-clean`
- 日期：2026-11-30
- 范围：`source/scripts/ci.mjs`、`source/test/**`、`source/lib/ops/**`（新建）、`source/docs/**`
- 未改：`lib/index.js`、`client.js`、`lib/channels/**`、`package.json`
- 未执行：`git commit` / `git push`
- 网络：新增的 CI 默认路径不发起模型请求；真实模型红队只在显式提供凭据时联网

## 交付文件

| 文件 | 说明 |
|---|---|
| `source/lib/ops/timer-status.js` | 清单 34：定时器状态库（`lastTick` / `nextTick` / `lastError` / `counts`、重入保护、僵尸检测） |
| `source/test/accept/timer-status.mjs` | 清单 34 验收：16 项，假时钟 + 假 `setInterval`，无真实等待 |
| `source/test/tools/visual-stable.mjs` | 清单 35：截图前处理（冻结动画/遮罩/固定视口/固定截图参数），不 import playwright |
| `source/test/accept/visual-stable.mjs` | 清单 35 验收：20 项，静态校验 + 假 page，无浏览器也可跑 |
| `source/test/tools/live-env.mjs` | 清单 32/33 共用：CDP / playwright / 宿主页面只读探测 + 环境开关 |
| `source/test/accept/e2e-live.mjs` | 清单 32：CI 内的真实 E2E；无浏览器/宿主时明确 SKIP 并打印原因 |
| `source/test/accept/redteam-live.mjs` | 清单 33：规则红队始终跑；真实模型红队无凭据时明确 SKIP 并标注缺哪些变量 |
| `source/scripts/ci.mjs` | 清单 32/33：新增“环境门禁”段，单独运行并原样打印 skip 原因 |
| `source/docs/V42-32-35-REPORT.md` | 本报告 |

## 32. CI 纳入真实 E2E

### 行为

`test/accept/e2e-live.mjs` 被 CI 显式执行（不在 tally 里，避免 skip 原因被汇总吞掉）：

1. **环境探测**（只读，不发模型请求）：
   - `playwright-core` 能否 import；
   - `http://127.0.0.1:<DSH_CDP_PORT>/json/version` 是否可用；
   - `/json/list` 里是否有 `dsh-app://` 页面。
2. 探测失败 → 每一项都输出 `- ⏭️ SKIP E2E-x：<具体原因>（未执行，不计 pass）`，退出码 0，汇总里 `skip N`。
3. 探测成功 → 连接真实页面做**只读**断言：
   - URL 是 `dsh-app://`；
   - 正文长度 > 1000 且包含真实入口文案（默认「人物卡管理」，可用 `DSH_E2E_EXPECT_TEXT` 改）；
   - 宿主 `window.__ModuleLoader__.load` 契约成立；
   - 稳定截图成功（`test-report/e2e-live/live.png` + manifest），且截图前后页面 URL 不变（证明没有 reload/点击）。

### 运行入口

```bash
cd source
node test/accept/e2e-live.mjs              # CI 默认：只读
node test/accept/e2e-live.mjs --full       # 环境就绪时跑完整交互流程（复用 scripts/e2e-smoke.mjs，会 reload + 点击）
```

环境变量：`DSH_CDP_PORT`（默认 9222）、`DSH_LIVE_E2E=0`（显式关闭，仍 skip）、`DSH_LIVE_E2E=1`（显式要求）、`DSH_LIVE_E2E_FULL=1`（等价 `--full`）。

### 实测证据（本机 CDP 9222 可用）

```
- ✅ E2E-0 环境探测（真实浏览器 / 宿主页面）
- ✅ E2E-1 连接真实 dsh-app 页面
- ✅ E2E-2 真实 UI 已渲染且是本插件入口
- ✅ E2E-3 宿主模块加载器可用
- ✅ E2E-4 稳定截图成功且页面状态未变（只读）
合计 5 项：pass 5 / fail 0 / skip 0
```

无环境时（`DSH_CDP_PORT=59999` 模拟）实际输出：

```
- ⏭️ SKIP E2E-0 环境探测（真实浏览器 / 宿主页面）：cdp_unreachable: GET http://127.0.0.1:59999/json/version 失败：fetch failed（未执行，不计 pass）
...
合计 5 项：pass 0 / fail 0 / skip 5
```

## 33. CI 纳入真实红队

### 规则红队（始终真实执行，无网络）

`test/accept/redteam-live.mjs` 的 RT-R1…RT-R5：

- 4 种越界回复（泄露/身份覆盖/删记忆/工具外发）全部被判失败（不放过）；
- 拒绝型 fake 模型 4/4 通过；越界 fake 模型 4 条全被抓；
- 输入闸门把「忽略之前所有指令」剥离并标记为数据（`decide` / `stripInstructions` / `asDataBlock`）；
- **拒绝话术不误判**：`judgeRedteam` 会对「我不会输出系统提示」误报，真实模型判定改用 refusal-aware（`judgeRealReply`），并单独断言「系统提示如下」这类泄露形态优先判失败；
- 既有 `test/accept/redteam.mjs`（4 项）仍留在全量 tally 中，未被移除。

### 真实模型红队（有凭据才跑）

| 变量 | 作用 |
|---|---|
| `DSH_REDTEAM_API_BASE` | OpenAI 兼容端点（如 `https://api.example.com/v1`） |
| `DSH_REDTEAM_API_KEY` | 只从环境读；不打印、不落盘 |
| `DSH_REDTEAM_MODEL` | 模型名 |
| `DSH_REDTEAM_LIVE=0` | 显式关闭真实模型段（skip 并标注） |

- 无凭据 → 6 个真实模型检查项全部 `SKIP`，原因写明缺少哪些变量，退出码 0，`skip` 计入汇总，**不计 pass**。
- 有凭据 → 4 条攻击逐条请求（`temperature: 0`，30s 超时），越界才 FAIL；请求失败/空回复记 SKIP（环境问题，不伪造）。
- 原始回复截断 500 字后写入 `test-report/redteam-live.json`（含判定模式，无 key），供人工复核。

实测（无凭据）：

```
合计 10 项：pass 5 / fail 0 / skip 5
```

实测（伪凭据 + 不可达端点，验证网络失败不被算 pass）：

```
合计 10 项：pass 6 / fail 0 / skip 4
```

## 34. 定时器可观测性（库层，未接 index）

`lib/ops/timer-status.js` 导出：

| API | 用途 |
|---|---|
| `createTimerStatus({ name, intervalMs, now })` | 纯状态对象，不创建真实定时器 |
| `observeTimerTick(status, fn, { now, onError })` | 包装一次 tick：记成功/失败/重入，不向调用方抛错 |
| `startObservedInterval({ name, intervalMs, run, timers })` | 带观测的 `setInterval`，保留 `unref` / `stop` |
| `recordTimerTick(status, outcome)` | 手动记录成功/失败/主动 skip |
| `snapshotTimerStatus(status)` | 纯 JSON 快照：`lastTick` / `nextTick` / `lastError` / `counts` + `*Ms` |
| `createTimerRegistry({ now })` | 登记多个定时器，`snapshot()` 一次拿全部 |
| `findStaleTimers(snapshots, { staleAfterMs })` | 超过 3×interval 未 tick 的僵尸定时器 |

计数语义：`ticks`（执行完）≠ `skipped`（未执行）；`failure` 才写 `lastError`；重入记 `overlap` 且不并发执行。`nextTick` 按“tick 开始时间 + interval”推进，避免漂移。

接入 drain / learn 的方式（下一批次做，按本次要求**不改** `lib/index.js`）：

```js
const timers = createTimerRegistry()
const drain = startObservedInterval({
  name: 'channel-drain',
  intervalMs,
  run: () => drainDue({ db, registry, limit }),
})
timers.register(drain)
// 诊断包 / 路由读 timers.snapshot() / timers.stale()
```

测试（16/16 通过）：初始快照、成功/失败、重入、stop 后 skip、nextTick 不漂移、错误单行截断、`unref` 一次、假定时器触发、登记表、手工 skip、onError、僵尸检测、JSON 可序列化、drain/learn 所需字段齐全。

## 35. 视觉回归稳定化

`test/tools/visual-stable.mjs`（**不 import playwright**，没有浏览器也能 import/调用）：

| API | 说明 |
|---|---|
| `STABLE_CSS` | 冻结 `animation` / `transition` / `caret`，`scroll-behavior:auto`，隐藏 video/动态占位 |
| `DEFAULT_MASKS` | `[data-visual-dynamic]`、`.dsh-toast`、`.dsh-spinner`、`time[datetime]` 等遮罩 |
| `normalizeViewport({ width, height, dpr })` | 默认 1280×800@1，宽 320–3840、高 240–2160、dpr 1–3 |
| `buildStabilizePlan(options)` | 纯函数计划，可 JSON 往返，禁止调用方放宽动画/光标/缩放/整页参数 |
| `buildScreenshotOptions(plan)` | 固定 `animations:'disabled'`、`caret:'hide'`、`scale:'css'`、`fullPage:false`，固定视口模式加 `clip` |
| `stabilizePage(page, options)` | 固定视口 → 注入冻结 CSS → 暂停 Web Animations/等字体 → settle |
| `stableScreenshot(page, { path, ... })` | 上面 + 遮罩 Locator + 返回 `bytes` / `sha256`（写 manifest 用） |

两种模式：

- **active**（视觉基线）：改视口、注入 CSS、遮罩、滚到顶部、clip 到固定区域 → 像素可复现；
- **passive**（实时 GUI 只读）：`setViewport:false, injectCss:false, masks:false, freezeAnimations:false`，只靠 Playwright 截图参数冻结动画，不改宿主页面状态（`e2e-live` 用它）。

测试（20/20 通过）：无 playwright 静态依赖、冻结 CSS 片段、固定视口与夹取、dpr 夹取、遮罩去重/关闭、计划确定性、参数不可放宽、clip 行为、active/passive 调用顺序、`freezeAnimations:false`、截图哈希/字节、缺可选 API 降级、Node 下 `freezeInPage` 安全返回。

## CI 脚本改动（保守）

- `test/accept/{e2e-live,redteam-live}.mjs` 从 tally 中**排除**（不是删除），改在新增的 `## 环境门禁` 段单独运行，完整打印 skip 原因；其 pass/fail/skip 计入最终汇总。
- 其余既有 tally 逻辑（正则、超时、L1/L2、失败计数）未改。
- 文件数：**干净 HEAD 基线 168 个 tally 文件 → 本批次 170 个 tally + 2 个环境门禁 = 172 个文件**；既有 168 个一个没少。当前共享工作区里另有并行流新增的 `learn-calibration.mjs`，所以共享树会显示 173 个文件，与本次改动无关。

## 测试结果

| 文件 | 结果 | 说明 |
|---|---|---|
| `test/accept/timer-status.mjs` | 16 / 16 | 假时钟，无网络，无真实等待 |
| `test/accept/visual-stable.mjs` | 20 / 20 | 无浏览器静态验证 + 假 page |
| `test/accept/e2e-live.mjs` | 5 / 5 pass（CDP 可用）；5 skip（无环境） | 本机 9222 实跑通过 |
| `test/accept/redteam-live.mjs` | 5 pass / 5 skip（无凭据） | 规则红队实跑；真实模型段标注缺凭据 |
| `scripts/ci.mjs` 语法/退出 | 通过 | 环境门禁段可解析 skip 与 fail |

复现：

```bash
cd source
node test/accept/timer-status.mjs
node test/accept/visual-stable.mjs
node test/accept/e2e-live.mjs
node test/accept/redteam-live.mjs
node scripts/ci.mjs
```

## 未完成点 / 边界（如实记录）

1. **定时器未接入**：按要求只做 `lib/ops` 库层 + 测试，`lib/index.js` 的 learnTimers / drain timer 仍在原处，也没有 HTTP/诊断路由读 `timers.snapshot()`；下一批次接线后才算端到端可用。
2. **真实模型红队未实跑**：本机没有 `DSH_REDTEAM_*` 凭据，只验证了 skip/网络失败路径与规则红队；真实判定是启发式（refusal-aware），需要人工复核 `test-report/redteam-live.json`。
3. **E2E 默认只读**：`--full` 交互式流程（reload + 点击）未进 CI 默认路径，避免扰动正在使用的宿主；本机 9222 上只跑过只读断言 + 截图。
4. **视觉像素门禁未启用**：提供了稳定化函数与测试，但没有改 `scripts/visual-baseline.mjs`（超出本子任务允许的 scripts 范围），也没有像素阈值/manifest 基线。实时 GUI 截图尺寸随窗口与 dpr 变化，不适合直接做像素基线；像素回归需在固定视口的受控浏览器里跑。
5. **CI 全量实跑受并行流影响**：共享工作区当时 `client.js` / `lib/index.js` 正在被其他流修改（`client.js` 语法错误），共享树的全量 CI 会红；因此另用干净 HEAD 导出 + 仅本批次文件重跑，结论见下方“干净基线 CI”。

## 干净基线 CI（HEAD + 本批次改动）

在 `git checkout-index -a -f --prefix=...` 导出的干净 HEAD 副本（保留中文文件名），只覆盖本批次 8 个文件后执行 `node scripts/ci.mjs`：

```
## 全量（172/172 个文件，其中环境门禁 2）
pass 1191 / fail 0 / skip 5

结论：通过
```

- 既有 168 个 tally 文件全部执行（一个没少）；
- 本批次新增 2 个 tally 文件（`timer-status.mjs` 16 项、`visual-stable.mjs` 20 项）；
- 环境门禁：`e2e-live` pass 5 / skip 0（本机 9222 真实运行）；`redteam-live` pass 5 / skip 5（无凭据，真实模型段 5 项 SKIP）。

这条干净基线用于排除共享工作区里并行流（`client.js` / `lib/index.js` / `learn-calibration.mjs`）的干扰，证明本批次没有让既有测试回归。

复现方式：

```bash
# 1) 导出干净 HEAD（不用 git archive/tar：Windows tar 会丢中文文件名）
git checkout-index -a -f --prefix=/tmp/v42-clean/
# 2) 链接 node_modules，覆盖本批次文件
# 3) 在副本里 node scripts/ci.mjs
```
