# v43 UI 遗留项收尾（F37/42/44/49/57/58/59/60/61/64/65/66/67/71）

日期：2026-11-30
范围：只改 `source/client.js`、`source/test/accept/client-dataflow.mjs`、本文件；未改 `lib/**`，未 commit / push。

## 逐项结果

| 项 | 状态 | 实现 | 验收断言 |
|---|---|---|---|
| F37 主题覆盖 | 完成 | dock 根、dock 浮层、Info tooltip、命令面板、帮助浮层都带 `.dsh-mind-page` + `data-theme`；CSS 变量在同一作用域解析。新增深色下 input/textarea/select/option 的 `color-scheme`，避免原生控件残留浅色块。 | CD-160；CD-144 原有主题 CSS 检查 |
| F42 封面/头像 | 完成（本地回退，非后端字段） | `coverOf/avatarOf` 优先读 `coverUrl/cover/avatarUrl/avatar`，其次 `spec.*` / `markdown` 的 cover/avatar；都没有时读 `localStorage['dsh-mind.media.<id>']`。详情页有“封面 / 头像”编辑器（保存/清除），明确写“后端没有字段，只存本机”，无图显示姓名首字，不伪造图片。 | CD-161；代码断言 `data-avatar-fallback=initial` |
| F44 最近对话跳转 | 完成（有接口才跳） | `apply(ctx)` 读取宿主 `uiWorkspace.openSession(sessionId)`；有则显示“跳到会话”；没有则显示“宿主未提供跳转接口”，只保留复制 ID / 看记忆。不假设 URL，不伪造跳转。 | CD-162：无接口 → 明说；注入 uiWorkspace → 真实调用 |
| F49 虚拟化动态测高 | 完成 | `VirtualRows` 用 `ResizeObserver` 观察每行，`getBoundingClientRect` 作无 RO 兜底，仍无测量时用 `estimatedRowHeight` 估算；不再使用固定 `rowHeight: 112/92`，行位置由累计高度计算。 | CD-163 + 静态断言无 `rowHeight: 112/92` |
| F57/F58 骨架/空态 | 完成（旧文案 grep 为 0） | `载入中`、`还没有` 全文件 0 次；加载改为 SkeletonRow/Block/Card/List；空态统一走 EmptyState（整块/compact/inline 三种密度）。原 41 处 `S.hint + 暂无/没有` 也改走 `EmptyState({inline:true})`。 | CD-164：旧文案 0；骨架 31 处 / EmptyState 41+ 处 |
| F59 就地重试 | 完成 | 全局错误横幅保留；新增 `RetryNotice`，覆盖通道、令牌、卡内学习、关系、房间、备份、人格/在场/体检/插件诊断；每个重试调用该子区块自己的加载函数。 | CD-165 + 各 `data-retry` 标记 |
| F60 可逆操作撤销 | 完成（只给真有反向接口的） | 参数保存（原有）、记忆保护/取消保护、学习确认/采纳、房间参与者增删、房间选项保存都写真实反向请求并发 Toast 撤销。删卡/删房/令牌轮换撤销/清空学习/回滚版本/忘记记忆为不可逆，不显示撤销。 | CD-166：保护 true→false；CD-152 参数撤销 |
| F61 危险确认 diff | 完成 | 删卡、删房、令牌轮换/撤销、清空学习、回滚版本、忘记记忆（含受保护二次确认）都带 `ConfirmDiff` 真实行。 | CD-167 + CD-153 原有删卡 diff |
| F64 快捷键设置 | 完成 | `ShortcutSettings` 支持逐项改绑（`ctrl+k` / `/` / `?` / `g c` 格式）、冲突/空值检测、保存、恢复默认；全局键盘处理器按配置匹配，`g` 开头序列可自定义。 | CD-168：冲突禁用保存、改键落盘、恢复默认 |
| F65 roving tabindex | 完成 | 人物卡列表、详情快捷工具栏、关系图节点都只有当前项 `tabIndex=0`，方向键/Home/End 在组内移动；真实 DOM 下同步 `focus()`。 | CD-169：列表/工具栏动态 + 关系图节点断言 |
| F66 双指捏合 | 完成 | 关系图 SVG 用双触点距离改 `graphZoom`；`ChartCard` 外统一包 `PinchZoom`（CSS transform，不改数据）。 | CD-170：关系图 1.00→2.00；图表 pinch 壳静态断言 |
| F67 JS 断点 | 完成（窄屏列表/dock） | `useNarrow` 用 `matchMedia`/resize 读宽度，根节点 `data-layout=narrow/wide`；窄屏列表走 compact 分支（无封面、收紧内边距、隐藏一句话），dock 浮层宽度改 92vw。不是纯 CSS。 | CD-171：480px → narrow/compact；1024px → wide |
| F71 按需加载/分包说明 | 完成（明确不可分包，降级可运行） | `CODE_SPLIT={available:false,mode:'inline-single-bundle'}`：宿主 `__ModuleLoader__` 只加载单文件，没有 chunk 入口。重型关系图/通道/令牌等改走 `DeferredPanel`/`LazyBlock` 按需渲染，并带 `data-code-split=unavailable` 标记；帮助页明确说明不假装已分包。 | CD-172：pending → data-deferred；data-code-split=unavailable |

## 验证（source/ 下执行）

```text
node --check client.js
exit 0

node test/accept/client-bundle.mjs
合计 7 项：pass 7 / fail 0
exit 0

node test/accept/client-runtime.mjs
合计 6 项：pass 6 / fail 0
exit 0

node test/accept/client-dataflow.mjs
合计 166 项：pass 166 / fail 0（原 153 + 新增 CD-160…CD-172）
exit 0
```

> 说明：dataflow 的微型渲染器不展开函数组件、不跑真实 Portal；CD-160/162/166/170 等对 dock/Portal/图的断言是在它的能力边界内做的数据流验证，真实 GUI 像素与手势仍需真机回归。

## 明确限制

1. 未做真机像素级视觉回归；F37 只能证明主题作用域和变量传递，不能证明宿主所有原生控件都不残留浅色。
2. F42 后端卡详情/列表没有 `cover/avatar` 字段，因此实际可用的是本机 localStorage；代码已兼容未来 `spec`/`markdown` 字段，但当前不能用后端字段验证。图片为空时回退姓名首字，没有伪造图片。
3. F44 只在宿主注入 `uiWorkspace.openSession` 时跳转；当前测试用 fake ctx 验证“无接口明说”，真实 GUI 的跳转需宿主 GUI 里再点一次确认。
4. F49 动态测高在无 DOM 的测试里只能验证实现存在与不再固定行高；真实滚动偏差需浏览器里验证。
5. F57/F58 的“旧文案”已 grep 清零；仍有字段级提示使用新文案的就地 hint（不是旧文案），没有全部升级成带插画的整块空态。
6. F59 的重试是子区块级；单个子请求（如关系页里的健康度/修复建议）失败也会汇总到关系区块重试，不会逐条弹窗。
7. F60 仅为**有真实反向接口**的操作提供撤销；不可逆操作明确不显示撤销。
8. F61 diff 只列计数/标题/版本等可核对字段，不把记忆正文放进确认弹窗。
9. F64 是文本化键位录入（格式 `ctrl+k` / `g c`），不是“按一下自动录制”的录键器；冲突检测按规范化后的绑定字符串比较。
10. F65 覆盖列表、快捷工具栏、关系图节点；记忆列表、命令面板列表未加 roving。
11. F66 图表是 CSS transform 缩放，不改变绘图数据；关系图捏合和滚轮共用 0.6–2.4 的缩放范围。
12. F67 只做窄屏列表/dock 的布局切换，不是完整移动端信息架构重排。
13. F71 没有真实 code splitting：宿主单 bundle 无法拆 chunk，已用同 bundle 按需渲染降级并在 UI/文档里标明；不声称已分包。
