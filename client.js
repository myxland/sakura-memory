/**
 * 客户端入口（浏览器侧）：左侧「人物卡管理」面板。
 *
 * 机制（2026-11-18 从 `dsh-context` 的实现摸出，比自造通道稳）：
 * - 页面注册到 keyed 的 `main`（key = 面板 id），入口图标注册到 `sidebar.panellist`；
 * - 数据走同源 HTTP：Host 侧 `connection.fetch.register(...)` 注册 `/api/dsh-mind/cards|params`。
 *
 * 约束（宿主文档）：不写 document.body、不加全局副作用、样式只走宿主主题变量。
 */

window.__ModuleLoader__.load({
  id: 'sakura-memory',
  factory(require) {
    const React = require('react')
    // 浮层必须 portal 到 document.body：dock 在输入区里，fixed 会被 transform 祖先当参照系（导致偏移）
    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch {
      ReactDOM = null
    }
    const portal = (node) => (ReactDOM && typeof document !== 'undefined' && document.body ? ReactDOM.createPortal(node, document.body) : node)
    // 全局语言状态：面板内外共用；默认中文，切换后所有 L() 同步
let UI_LANG = 'zh'
const I18N_ENABLED = false // i18n 暂停：已做部分不暴露给用户
const L = (zh, en) => (UI_LANG === 'en' ? en : zh)
const h = React.createElement

    // ── v42 F36 设计 tokens ─────────────────────────────────
    // 颜色全部走 CSS 变量：默认跟随宿主主题，手动切浅/深色时由 .dsh-mind-page[data-theme] 覆盖。
    const C = {
      text: 'var(--dsh-mind-text, var(--dsw-alias-text-primary, #1f2328))',
      dim: 'var(--dsh-mind-dim, var(--dsw-alias-text-secondary, #57606a))',
      faint: 'var(--dsh-mind-faint, var(--dsw-alias-text-tertiary, #8c959f))',
      bg: 'var(--dsh-mind-bg, var(--dsw-alias-bg-primary, #fff))',
      bg2: 'var(--dsh-mind-bg2, var(--dsw-alias-bg-secondary, rgba(127,127,127,.07)))',
      bg3: 'var(--dsh-mind-bg3, var(--dsw-alias-bg-tertiary, rgba(127,127,127,.12)))',
      border: 'var(--dsh-mind-border, var(--dsw-alias-border-subtle, rgba(127,127,127,.26)))',
      accent: 'var(--dsh-mind-accent, var(--dsw-alias-accent, #2f6feb))',
      danger: 'var(--dsh-mind-danger, #cf222e)',
      warn: 'var(--dsh-mind-warn, #9a6700)',
      ok: 'var(--dsh-mind-ok, #1a7f37)',
      line: 'var(--dsh-mind-line, rgba(127,127,127,.22))',
      fg: 'var(--dsh-mind-text, var(--dsw-alias-text-primary, #1f2328))',
      overlay: 'var(--dsh-mind-overlay, rgba(0,0,0,.38))',
      mark: 'var(--dsh-mind-mark, rgba(245,165,36,.38))',
    }

    const TOKENS = {
      font: { xs: 11, sm: 12, md: 13, lg: 15, xl: 18, xxl: 22 },
      space: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
      radius: { sm: 6, md: 8, lg: 10, xl: 14, pill: 999 },
      line: { tight: 1.35, base: 1.6, loose: 1.75 },
      motion: { fast: 120, base: 180, slow: 260 },
      shadow: { card: '0 1px 2px rgba(0,0,0,.05)', pop: '0 12px 36px rgba(0,0,0,.18)' },
      z: { base: 1, sticky: 3, dropdown: 50, dialog: 60, portal: 10000 },
    }
    const TYPE = TOKENS.font
    const SPACE = TOKENS.space
    const RADIUS = TOKENS.radius
    const THEME_KEY = 'dsh-mind.theme'
    const THEME_MODES = ['auto', 'light', 'dark']
    const THEME_LABEL = { auto: '自动', light: '浅色', dark: '深色' }
    // v43 F37：dock / Info / 浮层都不在面板 DOM 里，靠这个值把 data-theme 带过去；
    // 每次主题切换由 emitTheme 广播，dock 自己订阅（不往 window 上挂全局）。
    let CURRENT_THEME = 'auto'
    const readThemeMode = () => {
      try {
        const v = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_KEY) : null
        return THEME_MODES.includes(v) ? v : 'auto'
      } catch { return 'auto' }
    }
    const emitTheme = (mode) => {
      CURRENT_THEME = THEME_MODES.includes(mode) ? mode : 'auto'
      try {
        if (typeof window !== 'undefined' && typeof (window.dispatchEvent) === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('dsh-mind:theme', { detail: CURRENT_THEME }))
        }
      } catch { /* 宿主环境没有事件 API 时各组件下次挂载仍会读 localStorage */ }
    }
    // 宿主单 bundle：`client.js` 由 __ModuleLoader__ 整文件加载，没有可拆分的 chunk 入口。
    // 这里如实标记，重型面板统一走「同 bundle 按需渲染」降级（不假装已经分包）。
    const CODE_SPLIT = { available: false, mode: 'inline-single-bundle', reason: '宿主 __ModuleLoader__ 只加载一个 client.js，没有动态 chunk 入口' }
    // v43 F44：宿主 uiWorkspace.openSession(target) 是真实存在的会话跳转接口；
    // 没注入到就保持 null，UI 明确显示「宿主未提供跳转接口」，不假装能跳。
    let HOST_OPEN_SESSION = null

    const HUMAN_ERRORS = {
      card_not_found: L('这张卡不存在或已删除', 'This card is gone'),
      person_not_found: L('这个人还没在档案里', 'This person is not in the archive'),
      no_cookie: L('还没填登录 Cookie', 'Login cookie is empty'),
      not_logged_in: L('登录已失效，请重新登录贴吧', 'Login expired, please sign in to Tieba again'),
      playwright_missing: L('没安装 playwright-core，无法打开登录窗口', 'playwright-core missing, cannot open login window'),
      review_on: L('审核还开着：先去外出页关掉审核', 'Review mode is on: turn it off on Outing first'),
      posting_disabled: L('发言开关没开', 'Speaking switch is off'),
      outing_disabled: L('外出开关没开', 'Outing switch is off'),
      token_budget_exhausted: L('这张卡今天的 token 预算用完了', 'This card has used its daily token budget'),
      detail_failed: L('详情加载失败', 'Detail failed to load'),
      tts_unavailable: L('当前宿主没有语音能力', 'Host has no voice capability'),
      edit_disabled: L('编辑开关没打开', 'Edit switch is off'),
    }
    function humanError(input) {
      const s = String(input ?? '')
      for (const key of Object.keys(HUMAN_ERRORS)) if (s.includes(key)) return HUMAN_ERRORS[key]
      if (/Failed to fetch|NetworkError|Load failed/i.test(s)) return L('连不上本地面板服务：确认 DSH 还在运行', 'Cannot reach local panel: is DSH running?')
      return s
    }

    async function call(path, body) {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body ?? {}),
      })
      // 路由没注册时宿主会回纯文本（如 "not found"）；直接 res.json() 只会抛出
      // "Unexpected token 'o'"，对用户毫无信息量。这里把状态码与正文带出来。
      const ct = String(res.headers.get('content-type') ?? '').toLowerCase()
      if (!ct.includes('json')) {
        const text = (await res.text().catch(() => '')).slice(0, 120)
        throw new Error(
          humanError(`接口 ${path} 返回 ${res.status} ${text.trim() || L('(空正文)', '(empty body)')}｜多半是 Host 侧路由未注册（插件未加载或 connection 服务未就绪）`),
        )
      }
      return res.json()
    }

    // ── 基础样式（全部取自 TOKENS，避免散落魔法数）───────────
    const S = {
      page: {
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        fontSize: TYPE.md,
        lineHeight: TOKENS.line.base,
        color: C.text,
        background: C.bg,
        position: 'relative',
      },
      header: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        rowGap: SPACE.xs,
        gap: SPACE.sm,
        padding: '10px 14px',
        borderBottom: `1px solid ${C.border}`,
        background: C.bg,
      },
      title: { fontSize: TYPE.lg, fontWeight: 650, letterSpacing: '.02em', lineHeight: TOKENS.line.tight },
      tabs: { display: 'flex', gap: 2, marginLeft: SPACE.sm, background: C.bg2, padding: 2, borderRadius: RADIUS.md },
      tab: (active) => ({
        fontSize: TYPE.sm,
        padding: '3px 10px',
        borderRadius: RADIUS.sm,
        border: 'none',
        cursor: 'pointer',
        background: active ? C.bg : 'transparent',
        color: active ? C.text : C.dim,
        boxShadow: active ? TOKENS.shadow.card : 'none',
      }),
      ghost: {
        fontSize: TYPE.sm,
        padding: '4px 10px',
        borderRadius: RADIUS.sm,
        border: `1px solid ${C.border}`,
        background: 'transparent',
        color: C.text,
        cursor: 'pointer',
      },
      iconBtn: {
        width: 28,
        height: 28,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        borderRadius: RADIUS.sm,
        border: `1px solid ${C.border}`,
        background: 'transparent',
        color: C.text,
        cursor: 'pointer',
      },
      primary: {
        fontSize: TYPE.sm,
        padding: '5px 12px',
        borderRadius: RADIUS.sm,
        border: `1px solid ${C.accent}`,
        background: C.accent,
        color: '#fff',
        cursor: 'pointer',
      },
      dangerBtn: {
        fontSize: TYPE.xs,
        padding: '2px 8px',
        borderRadius: RADIUS.sm,
        border: `1px solid ${C.border}`,
        background: 'transparent',
        color: C.danger,
        cursor: 'pointer',
      },
      linkBtn: {
        fontSize: TYPE.xs,
        padding: '2px 8px',
        borderRadius: RADIUS.sm,
        border: `1px solid ${C.border}`,
        background: 'transparent',
        color: C.text,
        cursor: 'pointer',
      },
      body: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 14px' },
      card: {
        border: `1px solid ${C.border}`,
        borderRadius: RADIUS.lg,
        padding: '11px 13px',
        marginBottom: SPACE.sm,
        background: C.bg,
        boxShadow: TOKENS.shadow.card,
      },
      cardTight: {
        border: `1px solid ${C.border}`,
        borderRadius: RADIUS.md,
        padding: '8px 10px',
        marginBottom: SPACE.xs,
        background: C.bg,
      },
      row: { display: 'flex', alignItems: 'center', gap: SPACE.sm },
      metaRow: { display: 'flex', alignItems: 'center', gap: SPACE.sm, flexWrap: 'wrap', fontSize: TYPE.xs, color: C.faint, lineHeight: TOKENS.line.base },
      badge: (bound) => ({
        fontSize: 10,
        padding: '1px 6px',
        borderRadius: RADIUS.pill,
        background: bound ? C.bg3 : 'transparent',
        border: `1px solid ${bound ? C.border : 'transparent'}`,
        color: bound ? C.text : C.faint,
      }),
      grid2: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: SPACE.sm },
      grid3: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: SPACE.sm },
      field: { display: 'flex', flexDirection: 'column', gap: SPACE.xs, marginBottom: SPACE.md },
      label: { fontSize: TYPE.xs, color: C.dim, letterSpacing: '.02em' },
      input: {
        fontSize: TYPE.sm,
        padding: '5px 8px',
        borderRadius: RADIUS.sm,
        border: `1px solid ${C.border}`,
        background: C.bg,
        color: C.text,
        fontFamily: 'inherit',
        width: '100%',
        boxSizing: 'border-box',
      },
      hint: { fontSize: TYPE.sm, color: C.faint, lineHeight: TOKENS.line.loose },
      error: { fontSize: TYPE.sm, color: C.danger, marginBottom: SPACE.sm },
      kv: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '3px 0', fontSize: TYPE.sm, lineHeight: TOKENS.line.base },
      h1: { fontSize: TYPE.xl, fontWeight: 700, lineHeight: TOKENS.line.tight, letterSpacing: '-.01em' },
      h2: { fontSize: TYPE.md, fontWeight: 650, lineHeight: TOKENS.line.tight },
      section: { marginBottom: SPACE.md },
      sectionTitle: { display: 'flex', alignItems: 'center', gap: 6, fontSize: TYPE.sm, fontWeight: 650, color: C.dim, margin: '2px 0 6px', letterSpacing: '.03em' },
      toolbar: { display: 'flex', alignItems: 'center', gap: SPACE.sm, flexWrap: 'wrap', marginBottom: SPACE.sm },
      quickBar: {
        position: 'sticky',
        top: 0,
        zIndex: TOKENS.z.sticky,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
        padding: '6px 0',
        marginBottom: SPACE.sm,
        background: C.bg,
        borderBottom: `1px solid ${C.border}`,
      },
      empty: { border: `1px dashed ${C.border}`, borderRadius: RADIUS.lg, padding: '18px 14px', textAlign: 'center', color: C.faint, background: C.bg2 },
    }

    // v42 F37/F38/F40/F41/F47：主题变量、字体层级、动效与高亮样式都收在这一段 CSS 里。
    const PANEL_CSS = `
.dsh-mind-page{
  --dsh-mind-text:var(--dsw-alias-text-primary,#1f2328);
  --dsh-mind-dim:var(--dsw-alias-text-secondary,#57606a);
  --dsh-mind-faint:var(--dsw-alias-text-tertiary,#8c959f);
  --dsh-mind-bg:var(--dsw-alias-bg-primary,#fff);
  --dsh-mind-bg2:var(--dsw-alias-bg-secondary,rgba(127,127,127,.07));
  --dsh-mind-bg3:var(--dsw-alias-bg-tertiary,rgba(127,127,127,.12));
  --dsh-mind-border:var(--dsw-alias-border-subtle,rgba(127,127,127,.26));
  --dsh-mind-accent:var(--dsw-alias-accent,#2f6feb);
  --dsh-mind-danger:#cf222e;--dsh-mind-warn:#9a6700;--dsh-mind-ok:#1a7f37;
  --dsh-mind-line:rgba(127,127,127,.22);--dsh-mind-overlay:rgba(0,0,0,.38);
  --dsh-mind-mark:rgba(245,165,36,.38);
  font-size:13px;line-height:1.6;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased;
}
.dsh-mind-page[data-theme="light"]{
  --dsh-mind-text:#1f2328;--dsh-mind-dim:#57606a;--dsh-mind-faint:#8c959f;
  --dsh-mind-bg:#fff;--dsh-mind-bg2:rgba(127,127,127,.07);--dsh-mind-bg3:rgba(127,127,127,.12);
  --dsh-mind-border:rgba(127,127,127,.26);--dsh-mind-accent:#2f6feb;
  --dsh-mind-line:rgba(127,127,127,.22);--dsh-mind-overlay:rgba(0,0,0,.38);color-scheme:light;
}
.dsh-mind-page[data-theme="dark"]{
  --dsh-mind-text:#e6edf3;--dsh-mind-dim:#9aa4b2;--dsh-mind-faint:#7d8590;
  --dsh-mind-bg:#0f1419;--dsh-mind-bg2:rgba(255,255,255,.06);--dsh-mind-bg3:rgba(255,255,255,.13);
  --dsh-mind-border:rgba(255,255,255,.18);--dsh-mind-accent:#7aa2ff;--dsh-mind-danger:#ff7b72;
  --dsh-mind-line:rgba(255,255,255,.16);--dsh-mind-overlay:rgba(0,0,0,.58);
  --dsh-mind-mark:rgba(245,165,36,.32);color-scheme:dark;
}
/* 浮层/输入控件也吃同一套变量，避免深色主题下残留浅色块 */
.dsh-mind-page[data-theme="dark"] input,.dsh-mind-page[data-theme="dark"] textarea,.dsh-mind-page[data-theme="dark"] select,.dsh-mind-page[data-theme="dark"] option{color-scheme:dark;background-color:var(--dsh-mind-bg);color:var(--dsh-mind-text)}
.dsh-mind-page[data-theme="dark"] img{background:var(--dsh-mind-bg2)}
.dsh-mind-page[data-layout="narrow"] .dsh-mind-card{padding:8px 9px!important}
.dsh-mind-page[data-layout="narrow"] .dsh-mind-quickbar{flex-wrap:wrap!important}
.dsh-mind-dock{font-size:12px}
.dsh-mind-page button{transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease,transform .15s ease}
.dsh-mind-page button:hover:not(:disabled){border-color:var(--dsh-mind-accent)}
.dsh-mind-page button:active:not(:disabled){transform:translateY(1px)}
.dsh-mind-page .dsh-mind-card{position:relative;border-radius:12px!important;transition:box-shadow .18s ease,border-color .18s ease,transform .18s ease}
.dsh-mind-page .dsh-mind-card{padding-right:156px!important}
.dsh-mind-page .dsh-mind-card-actions{position:absolute!important;right:10px;top:10px;margin:0!important;max-width:142px;justify-content:flex-end;opacity:.72;transition:opacity .15s ease}
.dsh-mind-page .dsh-mind-card:hover .dsh-mind-card-actions,.dsh-mind-page .dsh-mind-card:focus-within .dsh-mind-card-actions{opacity:1}
.dsh-mind-page .dsh-mind-card-note{display:none!important}
.dsh-mind-page[data-layout="narrow"] .dsh-mind-card{padding-right:9px!important}
.dsh-mind-page[data-layout="narrow"] .dsh-mind-card-actions{position:static!important;max-width:none;opacity:1}
.dsh-mind-page[data-layout="narrow"] .dsh-mind-card-note{display:block!important}
.dsh-mind-page .dsh-mind-card:hover{box-shadow:0 4px 16px rgba(0,0,0,.09);border-color:var(--dsh-mind-accent)}
.dsh-mind-page .dsh-mind-enter{animation:dsh-mind-fade .18s ease-out}
.dsh-mind-page mark{background:var(--dsh-mind-mark);color:inherit;border-radius:3px;padding:0 1px}
.dsh-mind-page .dsh-mind-palette-item:hover{background:var(--dsh-mind-bg2)}
@keyframes dsh-mind-fade{from{opacity:0;transform:translateY(2px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.dsh-mind-page *,.dsh-mind-page *::before,.dsh-mind-page *::after{animation:none!important;transition:none!important}}
/* v42 F57 骨架屏 */
.dsh-mind-page .dsh-mind-nav-group{flex-wrap:wrap!important}.dsh-mind-page .dsh-mind-nav-label{white-space:nowrap;flex:0 0 auto}@media (max-width:720px){.dsh-mind-page .dsh-mind-nav-group{flex-wrap:wrap!important;gap:4px!important}.dsh-mind-page .dsh-mind-nav-label{width:100%!important;display:block}}.dsh-mind-skeleton{background:linear-gradient(90deg,var(--dsh-mind-bg2),var(--dsh-mind-bg3),var(--dsh-mind-bg2));background-size:200% 100%;animation:dsh-mind-shimmer 1.2s infinite;border-radius:6px}
@keyframes dsh-mind-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.dsh-mind-skeleton{animation:none}}
.dsh-mind-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
/* v42 F60 Toast 栈 */
.dsh-mind-toasts{position:absolute;left:12px;right:12px;bottom:12px;display:flex;flex-direction:column;gap:6px;z-index:41;pointer-events:none}
.dsh-mind-toast{pointer-events:auto;animation:dsh-mind-toast-in .16s ease-out}
@keyframes dsh-mind-toast-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
/* v42 F52 关系网 */
.dsh-mind-graph{display:block;width:100%;height:auto;max-height:340px;background:var(--dsh-mind-bg2);border:1px solid var(--dsh-mind-border);border-radius:10px;touch-action:none;cursor:grab;user-select:none}
.dsh-mind-graph:active{cursor:grabbing}
/* v42 F65 键盘/焦点 */
.dsh-mind-skip{position:absolute;left:8px;top:-40px;z-index:70;padding:4px 8px;border-radius:6px;background:var(--dsh-mind-accent);color:#fff;font-size:12px;text-decoration:none;transition:top .15s ease}
.dsh-mind-skip:focus{top:6px}
.dsh-mind-page :focus-visible{outline:2px solid var(--dsh-mind-accent);outline-offset:2px}
/* v42 F66 触控：移动端按钮至少 40px，列表允许纵向滚动 */
@media (hover:none),(max-width:720px){.dsh-mind-page button,.dsh-mind-page select,.dsh-mind-page input{min-height:36px}.dsh-mind-page .dsh-mind-graph{touch-action:pan-y}}
.dsh-mind-page button,.dsh-mind-page a{-webkit-tap-highlight-color:transparent}
.dsh-mind-body{overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
/* v42 F67 响应式 */
@media (max-width:960px){
  .dsh-mind-header{gap:6px!important;padding:8px 10px!important}
  .dsh-mind-header .dsh-mind-search{width:130px!important}
  .dsh-mind-grid2{grid-template-columns:1fr!important}
  .dsh-mind-quickbar{overflow-x:auto;flex-wrap:nowrap!important}
}
@media (max-width:720px){
  .dsh-mind-page{padding:8px}
  .dsh-mind-header{flex-wrap:wrap}
  .dsh-mind-tabs{flex-wrap:wrap!important;overflow:visible!important}
  .dsh-mind-nav-group{flex:1 1 100%!important;width:100%!important;flex-wrap:wrap!important}
  .dsh-mind-nav-label{width:100%!important;display:block!important}
  .dsh-mind-tabs{order:9;width:100%;margin-left:0!important;overflow-x:auto;flex-wrap:nowrap}
  .dsh-mind-tabs button{flex:none}
  .dsh-mind-quickbar button{min-height:34px}
  .dsh-mind-body{padding:8px 10px!important}
}
@media (max-width:480px){
  .dsh-mind-page{font-size:13px}
  .dsh-mind-header .dsh-mind-search{width:100%!important;order:10}
  .dsh-mind-quickbar{flex-wrap:wrap!important}
  .dsh-mind-row{flex-wrap:wrap}
}
/* v42 F68 打印：只留正文，去掉导航/工具条/浮层 */
@media print{
  .dsh-mind-page{background:#fff!important;color:#000!important;height:auto!important;overflow:visible!important}
  .dsh-mind-header,.dsh-mind-tabs,.dsh-mind-quickbar,.dsh-mind-toasts,.dsh-mind-skip,.dsh-mind-no-print,.dsh-mind-palette{display:none!important}
  .dsh-mind-body{overflow:visible!important;padding:0!important}
  .dsh-mind-card{break-inside:avoid;page-break-inside:avoid;box-shadow:none!important;border-color:#bbb!important}
  .dsh-mind-card a{color:#000!important;text-decoration:underline}
  .dsh-mind-page mark{background:#eee!important;color:#000!important}
  .dsh-mind-skeleton{display:none!important}
}
`

    /**
     * 说明浮层。
     *
     * 用 `position: fixed` + 视口夹取，而不是 absolute：
     * 面板贴着窗口左边、且滚动容器会裁掉溢出内容，之前从图标左向展开就被挡住了。
     * 另外同时提供原生 `title`，即使自定义层被环境限制也能看到文字。
     */
    const TIP_WIDTH = 240
    /** 档案就地编辑：加事实 / 记印象（人物档案只存一份，这里直接写那一份） */
    function ArchiveEditor({ personRef, onSaved }) {
      const [factKey, setFactKey] = React.useState('')
      const [factValue, setFactValue] = React.useState('')
      const [dim, setDim] = React.useState('warmth')
      const [delta, setDelta] = React.useState('0.1')
      const [msg, setMsg] = React.useState('')
      const submitFact = async () => {
        try {
          if (!factKey.trim()) throw new Error(L('先填键', 'Fill key first'))
          const r = await call('api/dsh-mind/persons', { op: 'fact', person: personRef, factKey: factKey.trim(), value: factValue, quote: L('面板手动添加', 'Add manually') })
          if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
          setMsg(L('事实已写入', 'Fact saved'))
          setFactKey('')
          setFactValue('')
          onSaved?.()
        } catch (e) { setMsg(`失败：${e.message ?? e}`) }
      }
      const submitImpression = async () => {
        try {
          const r = await call('api/dsh-mind/persons', { op: 'impression', person: personRef, dim, delta: Number(delta), evidenceRef: L('面板手动调整', 'Adjust manually') })
          if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
          setMsg(`印象已更新：${DIM_LABEL[dim] ?? dim} → ${Number(r.value).toFixed(2)}`)
          onSaved?.()
        } catch (e) { setMsg(`失败：${e.message ?? e}`) }
      }
      return h('div', { style: { ...S.card, background: C.bg2 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('编辑档案', 'Edit profile')),
        archMsg ? null : (archiveAllow ? null : h('div', { style: { ...S.hint, color: '#9a6700', marginBottom: 4 } }, L('编辑档案已关闭：到「参数 → 编辑档案」把 0 改成 1 并保存。', 'Editing is off: Settings → Edit profile, set 0 to 1 and save.'))),
        msg ? h('div', { style: { ...S.hint, color: C.accent, marginBottom: 4 } }, msg) : null,
        h('div', { style: S.row },
          h('input', { style: { ...S.input, flex: 1 }, placeholder: L('事实键（如 头发颜色）', 'Fact key (e.g. hair color)'), value: factKey, onChange: (ev) => setFactKey(ev.target.value) }),
          h('input', { style: { ...S.input, flex: 1 }, placeholder: L('值', 'Value'), value: factValue, onChange: (ev) => setFactValue(ev.target.value) }),
          h('button', { style: S.ghost, disabled: !archiveAllow, onClick: submitFact }, L('加事实', 'Add fact')),
        ),
        h('div', { style: { ...S.row, marginTop: 6 } },
          h('select', { style: { ...S.input, width: 96 }, value: dim, onChange: (ev) => setDim(ev.target.value) },
            Object.keys(IMPRESSION_LABEL).map((k) => h('option', { key: k, value: k }, IMPRESSION_LABEL[k]))),
          h('input', { style: { ...S.input, width: 72 }, type: 'number', step: 0.05, value: delta, onChange: (ev) => setDelta(ev.target.value) }),
          h('button', { style: S.ghost, disabled: !archiveAllow, onClick: submitImpression }, L('记印象', 'Record impression')),
          h('div', { style: { ...S.row, marginTop: 6 } },
            h('input', { style: { ...S.input, flex: 1 }, placeholder: L('共同经历摘要', 'Shared memory summary'), value: archSummary, onChange: (ev) => setArchSummary(ev.target.value) }),
            h('button', { style: S.ghost, disabled: !archiveAllow, onClick: async () => {
              try {
                if (!archSummary.trim()) throw new Error(L('先写摘要', 'Write summary first'))
                const r = await call('api/dsh-mind/persons', { op: 'episode', person: p.id, summary: archSummary.trim() })
                if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                setArchMsg(L('经历已写入', 'Episode saved'))
                setArchSummary('')
                onSaved?.()
              } catch (e) { setArchMsg(`失败：${e.message ?? e}`) }
            } }, L('加经历', 'Add episode')),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('select', { style: { ...S.input, flex: 1 }, value: archFactDel, onChange: (ev) => setArchFactDel(ev.target.value) },
                h('option', { value: '' }, L('选一条事实…', 'Select a fact…')),
                (p.facts ?? []).map((f) => h('option', { key: f.id, value: f.fact_key }, f.fact_key))),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archFactDel, onClick: () => askConfirm(L('删除事实', 'Delete fact'), L('确定删除事实「', 'Delete fact "') + archFactDel + '」？', async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'factDelete', person: p.id, factKey: archFactDel })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('事实已删除', 'Fact deleted'))
                  setArchFactDel('')
                  onSaved?.()
                } catch (e) { setArchMsg(`失败：${e.message ?? e}`) }
              } ) }, L('删事实', 'Delete fact')),
            ),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('select', { style: { ...S.input, width: 96 }, value: archDim, onChange: (ev) => setArchDim(ev.target.value) },
                Object.keys(DIM_LABEL).map((k) => h('option', { key: k, value: k }, DIM_LABEL[k]))),
              h('input', { style: { ...S.input, width: 72 }, type: 'number', step: 0.05, value: archImpVal, onChange: (ev) => setArchImpVal(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'impressionSet', person: p.id, dim: archDim, value: Number(archImpVal), evidenceRef: L('面板手动校正', 'Correct manually') })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(`印象已设为 ${Number(r.value).toFixed(2)}`)
                  onSaved?.()
                } catch (e) { setArchMsg(`失败：${e.message ?? e}`) }
              } }, L('设为', 'Set to')),
            ),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('select', { style: { ...S.input, flex: 1 }, value: archEpId, onChange: (ev) => { setArchEpId(ev.target.value); const ep = (p.episodes ?? []).find((x) => x.id === ev.target.value); setArchEpText(ep?.summary ?? '') } },
                h('option', { value: '' }, L('选一条共同经历…', 'Select an episode…')),
                (p.episodes ?? []).map((ep) => h('option', { key: ep.id, value: ep.id }, String(ep.summary ?? '').slice(0, 30)))),
              h('input', { style: { ...S.input, flex: 1 }, placeholder: L('改后的经历', 'Edited episode'), value: archEpText, onChange: (ev) => setArchEpText(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archEpId, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'episodeUpdate', person: p.id, episodeId: archEpId, summary: archEpText })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('经历已修改', 'Episode updated'))
                  onSaved?.()
                } catch (e) { setArchMsg(`失败：${e.message ?? e}`) }
              } }, L('保存经历', 'Save episode')),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archEpId, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'episodeDelete', person: p.id, episodeId: archEpId })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('经历已删除', 'Episode deleted'))
                  setArchEpId('')
                  setArchEpText('')
                  onSaved?.()
                } catch (e) { setArchMsg(`失败：${e.message ?? e}`) }
              } }, L('删经历', 'Delete episode')),
            ),
          ),
        ),
      )
    }
    function Info({ text }) {
      const [pos, setPos] = React.useState(null)
      const ref = React.useRef(null)
      const open = pos !== null
      const place = () => {
        const el = ref.current
        if (!el || typeof el.getBoundingClientRect !== 'function' || typeof window === 'undefined') {
          setPos({ top: 0, left: 0 })
          return
        }
        const r = el.getBoundingClientRect()
        const vw = window.innerWidth || 1024
        const vh = window.innerHeight || 768
        const left = Math.max(8, Math.min(r.left, vw - TIP_WIDTH - 12))
        let top = r.bottom + 6
        if (top + 150 > vh) top = Math.max(8, r.top - 6 - 140) // 下方放不下就翻到上方
        setPos({ top, left })
      }
      return h(
        'span',
        { style: { display: 'inline-flex' } },
        h(
          'span',
          {
            ref,
            role: 'button',
            tabIndex: 0,
            'aria-label': '说明',
            onMouseEnter: place,
            onFocus: place,
            onClick: (ev) => {
              ev.stopPropagation()
              if (open) setPos(null)
              else place()
            },
            onMouseLeave: () => setPos(null),
            onBlur: () => setPos(null),
            style: {
              width: 14,
              height: 14,
              lineHeight: '14px',
              textAlign: 'center',
              borderRadius: '50%',
              border: '1px solid ' + C.border,
              color: C.faint,
              fontSize: 10,
              cursor: 'help',
              userSelect: 'none',
            },
          },
          'i',
        ),
        open
          ? portal(h(
              'span',
              {
                role: 'tooltip',
                className: 'dsh-mind-page',
                'data-theme': CURRENT_THEME,
                style: {
                  position: 'fixed',
                  top: pos.top,
                  left: pos.left,
                  width: TIP_WIDTH,
                  maxHeight: 240,
                  overflowY: 'auto',
                  zIndex: 10000,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid ' + C.border,
                  background: C.bg,
                  boxShadow: '0 6px 20px rgba(0,0,0,.14)',
                  fontSize: 11,
                  lineHeight: 1.65,
                  color: C.text,
                  fontWeight: 400,
                  textAlign: 'left',
                  whiteSpace: 'normal',
                },
              },
              text,
            ))
          : null,
      )
    }

    const TRAITS = ['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity']

      // 关系类型：存英文（数据稳定），显示中文
      const RELATION_KIND_LABEL = {
        family: L('家人', 'Family'),
        beloved: L('深爱', 'Deep love'),
        partner: L('伴侣', 'Partner'),
        friend: L('朋友', 'Friend'),
        colleague: L('同事', 'Colleague'),
        stranger: L('陌生人', 'Stranger'),
        rival: L('对手', 'Rival'),
      }

      const TRAIT_LABEL = { warmth: L('温度', 'Temperature'), rationality: '理性', initiative: L('主动', 'Proactive'), humor: '幽默', patience: '耐心', verbosity: '话量' }
      const VOICE_LABEL = { address: L('称呼', 'Address'), form: L('自称', 'Self-name'), length: L('句长', 'Sentence length'), tone: L('语气词', 'Particles'), exclamation: L('感叹号', 'Exclamation'), emoji: 'emoji', examples: L('例句', 'Example'), banned: L('禁用', 'Banned') }
      const IMPRESSION_LABEL = { trust: L('信任', 'Trust'), closeness: '亲近', respect: L('敬重', 'Respect'), attraction: L('心动', 'Attraction'), resentment: L('怨气', 'Resentment') }
        const ORIGIN_LABEL = { conversation: L('对话', 'Dialog'), manual: L('手动', 'Manual'), import: '导入', seed: L('初始', 'Initial'), system: L('系统', 'System'), plugin: '插件', fact: L('事实', 'Fact') }
        const SENSITIVITY_LABEL = { normal: L('普通', 'Normal'), personal: L('个人', 'Personal'), sensitive: L('敏感', 'Sensitive'), restricted: L('受限', 'Restricted') }
        const DIM_LABEL = { warmth: L('温度', 'Temperature'), rationality: '理性', initiative: L('主动', 'Proactive'), humor: '幽默', patience: '耐心', verbosity: '话量', calmness: L('冷静', 'Calm'), curiosity: L('好奇', 'Curious'), discipline: L('自律', 'Disciplined'), empathy: '共情', assertiveness: '坚定', openness: '开放', conscientiousness: '尽责', extraversion: '外向', agreeableness: '宜人', neuroticism: '情绪稳定', boundary_sense: '边界感', closeness: '亲近', habit: L('习惯', 'Habits'), affect_display: '情绪外显', clinginess: '依恋', expressiveness: '表达欲', orderliness: '条理', self_deprecation: '自嘲', sharpness: '锋利' }
    const EMPTY_FORM = {
      id: null,
      name: '',
      one_line: '',
      address: L('你', 'You'),
      warmth: 50,
      rationality: 50,
      initiative: 50,
      humor: 50,
      patience: 50,
      verbosity: 50,
      rules: '',
      banned: '',
      relations: [],
    }

    /** 左侧面板：人物卡管理 + 参数 */
    class ErrorBoundary extends (React.Component ?? class {}) {
      constructor(props) { super(props); this.state = { error: null } }
      static getDerivedStateFromError(error) { return { error } }
      componentDidCatch(error, info) { try { console.error('dsh-mind panel error', error?.message, info?.componentStack) } catch { /* ignore */ } }
      render() {
        if (this.state.error) {
          return h('div', { style: { padding: 16, fontSize: 12, color: '#cf222e' } },
            h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '面板出错了'),
            h('div', { style: { marginBottom: 8, color: 'inherit' } }, String(this.state.error?.message ?? this.state.error)),
            h('button', { style: { fontSize: 12, padding: '4px 10px', cursor: 'pointer' }, onClick: () => this.setState({ error: null }) }, '重试'))
        }
        return this.props.children
      }
    }

    const CHART_COLORS = ['#4f8cff', '#27c499', '#f5a524', '#ef5b7a', '#9b7bff', '#6b7280']
const chartEmpty = (text = '暂无数据。') => EmptyState({ icon: 'chart', title: text, compact: true })
const chartNum = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '0')

function Sparkline({ values = [], width = 120, height = 28, color = C.accent }) {
  const list = (values ?? []).map(Number).filter(Number.isFinite)
  if (list.length < 2) return chartEmpty('数据不足。')
  const min = Math.min(...list); const max = Math.max(...list)
  const span = max - min || 1
  const pts = list.map((v, i) => [i / (list.length - 1) * width, height - 2 - (v - min) / span * (height - 4)])
  return h('svg', { width, height, viewBox: '0 0 ' + width + ' ' + height }, h('polyline', { points: pts.map((x) => x.join(',')).join(' '), fill: 'none', stroke: color, strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}

function LineChart({ values = [], labels = [], width = 320, height = 120, color = C.accent, unit = '' }) {
  const list = (values ?? []).map(Number).filter(Number.isFinite)
  if (list.length < 2) return chartEmpty('暂无足够的趋势数据。')
  const pad = 18
  const min = Math.min(...list, 0); const max = Math.max(...list, 1)
  const span = max - min || 1
  const x = (i) => pad + (i / (list.length - 1)) * (width - pad * 2)
  const y = (v) => height - pad - ((v - min) / span) * (height - pad * 2)
  const pts = list.map((v, i) => x(i) + ',' + y(v)).join(' ')
  return h('div', null,
    h('svg', { width: '100%', viewBox: '0 0 ' + width + ' ' + height, style: { maxWidth: width } },
      [0, 0.5, 1].map((r) => h('line', { key: 'g' + r, x1: pad, x2: width - pad, y1: y(min + span * r), y2: y(min + span * r), stroke: C.line, strokeWidth: 0.6 })),
      h('polyline', { points: pts, fill: 'none', stroke: color, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      list.map((v, i) => h('circle', { key: i, cx: x(i), cy: y(v), r: 2.2, fill: color }, h('title', null, (labels[i] ?? i) + '：' + chartNum(v, 2) + unit))),
      h('text', { x: pad, y: height - 4, fontSize: 9, fill: C.dim }, labels[0] ?? ''),
      h('text', { x: width - pad, y: height - 4, fontSize: 9, fill: C.dim, textAnchor: 'end' }, labels[labels.length - 1] ?? '')),
    h('div', { style: { ...S.hint, fontSize: 10 } }, '口径：按记录时间点 · ' + chartNum(min, 2) + '–' + chartNum(max, 2) + unit))
}

function BarChart({ items = [], width = 320, row = 24, unit = '' }) {
  const list = (items ?? []).filter((x) => x && Number.isFinite(Number(x.value))).slice(0, 12)
  if (!list.length) return chartEmpty('暂无可排名的数据。')
  const max = Math.max(...list.map((x) => Math.abs(Number(x.value))), 1)
  const labelW = 78; const barW = width - labelW - 44
  const height = list.length * row + 8
  return h('svg', { width: '100%', viewBox: '0 0 ' + width + ' ' + height, style: { maxWidth: width } },
    list.map((x, i) => {
      const v = Number(x.value); const w = Math.max(1, Math.abs(v) / max * barW); const yy = i * row + 4
      return h('g', { key: x.id ?? i },
        h('text', { x: 0, y: yy + 13, fontSize: 10, fill: C.fg }, String(x.label ?? '').slice(0, 10)),
        h('rect', { x: labelW, y: yy + 4, width: barW, height: 11, rx: 3, fill: C.bg2 }),
        h('rect', { x: labelW, y: yy + 4, width: w, height: 11, rx: 3, fill: x.color ?? CHART_COLORS[i % CHART_COLORS.length] }, h('title', null, x.label + '：' + chartNum(v, 2) + unit)),
        h('text', { x: width - 2, y: yy + 13, fontSize: 10, fill: C.dim, textAnchor: 'end' }, chartNum(v, 2) + unit))
    }))
}

function DonutChart({ items = [], size = 150, unit = '' }) {
  const list = (items ?? []).filter((x) => Number(x.value) > 0).slice(0, 5)
  if (!list.length) return chartEmpty('暂无占比数据。')
  const total = list.reduce((n, x) => n + Number(x.value), 0) || 1
  const r = size / 2 - 8; const cx = size / 2; const cy = size / 2
  const arc = (from, to) => {
    const a0 = (from / total) * Math.PI * 2 - Math.PI / 2; const a1 = (to / total) * Math.PI * 2 - Math.PI / 2
    const x0 = cx + r * Math.cos(a0); const y0 = cy + r * Math.sin(a0); const x1 = cx + r * Math.cos(a1); const y1 = cy + r * Math.sin(a1)
    const large = to - from > total / 2 ? 1 : 0
    return 'M ' + cx + ' ' + cy + ' L ' + x0 + ' ' + y0 + ' A ' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x1 + ' ' + y1 + ' Z'
  }
  let acc = 0
  return h('div', { style: { ...S.row, alignItems: 'center', gap: 8 } },
    h('svg', { width: size, height: size },
      list.map((x, i) => { const from = acc; acc += Number(x.value); return h('path', { key: x.id ?? i, d: arc(from, acc), fill: x.color ?? CHART_COLORS[i % CHART_COLORS.length] }, h('title', null, x.label + '：' + chartNum(Number(x.value) / total * 100, 0) + '%')) })),
    h('div', null, list.map((x, i) => h('div', { key: x.id ?? i, style: { fontSize: 10, color: C.dim } }, h('span', { style: { display: 'inline-block', width: 8, height: 8, background: x.color ?? CHART_COLORS[i % CHART_COLORS.length], marginRight: 4 } }), x.label + ' ' + chartNum(Number(x.value) / total * 100, 0) + '%')), h('div', { style: { ...S.hint, fontSize: 9 } }, '口径：按' + (unit || '条目数') + '占比')))
}

function Heatmap({ days = [], size = 12, gap = 3 }) {
  const list = (days ?? []).slice(-60)
  if (!list.length) return chartEmpty('暂无日历数据。')
  const max = Math.max(...list.map((x) => Number(x.value) || 0), 1)
  return h('div', null,
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap, width: '100%' } }, list.map((x) => h('div', { key: x.date, title: x.date + '：' + x.value, style: { width: size, height: size, borderRadius: 2, background: Number(x.value) ? 'rgba(79,140,255,' + (0.15 + 0.85 * Number(x.value) / max) + ')' : C.bg2 } }))),
    h('div', { style: { ...S.hint, fontSize: 10 } }, '口径：最近 ' + list.length + ' 天，颜色越深次数越多'))
}

function RadarChart({ dims = [], size = 160 }) {
  const list = (dims ?? []).filter((x) => Number.isFinite(Number(x.value))).slice(0, 6)
  if (list.length < 3) return chartEmpty('至少 3 个维度才能画雷达图。')
  const cx = size / 2; const cy = size / 2; const r = size / 2 - 16
  const point = (i, v) => { const a = (i / list.length) * Math.PI * 2 - Math.PI / 2; const rr = r * Math.max(0, Math.min(1, Number(v))); return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)] }
  const poly = list.map((x, i) => point(i, x.value).join(',')).join(' ')
  return h('svg', { width: '100%', viewBox: '0 0 ' + size + ' ' + size, style: { maxWidth: size } },
    [0.33, 0.66, 1].map((k) => h('polygon', { key: k, points: list.map((_, i) => point(i, k).join(',')).join(' '), fill: 'none', stroke: C.line, strokeWidth: 0.6 })),
    list.map((x, i) => h('line', { key: 'a' + i, x1: cx, y1: cy, x2: point(i, 1)[0], y2: point(i, 1)[1], stroke: C.line, strokeWidth: 0.5 })),
    h('polygon', { points: poly, fill: 'rgba(79,140,255,0.18)', stroke: CHART_COLORS[0], strokeWidth: 1.5 }),
    list.map((x, i) => { const p = point(i, 1.08); return h('text', { key: 'l' + i, x: p[0], y: p[1], fontSize: 8, fill: C.dim, textAnchor: 'middle' }, String(x.label ?? '').slice(0, 5)) }))
}

// ── v42 F39 图标体系：统一用同一套 24×24 线性图标 ──────────
const ICON_PATHS = {
  cards: ['M4 6.5A2.5 2.5 0 0 1 6.5 4H20v15H6.5A2.5 2.5 0 0 1 4 16.5z', 'M4 7v10', 'M8 8.5h8', 'M8 12h5'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 21l-4.3-4.3'],
  command: ['M8 4a4 4 0 1 0 4 4v8a4 4 0 1 0-4-4h8a4 4 0 1 0-4 4V8a4 4 0 1 0 4 4H8z'],
  theme: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 3v18', 'M12 8a4 4 0 0 0 0 8'],
  refresh: ['M20 11a8 8 0 1 0-2.3 6.7', 'M20 5v6h-6'],
  memory: ['M12 4a5 5 0 0 0-5 5c0 1.2.4 2.2 1 3a4 4 0 0 0 4 7h4a4 4 0 0 0 4-4 5 5 0 0 0-2-8.9A5 5 0 0 0 12 4z', 'M9 13h6', 'M10 16h4'],
  relation: ['M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M16 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M10.5 9.5l3 3'],
  gallery: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 2-2 5 5', 'M9 9a1.2 1.2 0 1 0 0-.1'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M14 6l4 4'],
  chart: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  filter: ['M4 5h16l-6.5 8v6l-3-2v-4z'],
  sort: ['M7 4v16', 'M4 17l3 3 3-3', 'M17 20V4', 'M14 7l3-3 3 3'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  plus: ['M12 5v14', 'M5 12h14'],
  spark: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z'],
  flower: ['M12 8a2.4 2.4 0 1 0 0 4.8A2.4 2.4 0 1 0 12 8z', 'M12 3.5v3', 'M12 17.5v3', 'M3.5 12h3', 'M17.5 12h3', 'M6 6l2 2', 'M16 16l2 2', 'M18 6l-2 2', 'M8 16l-2 2'],
  pin: ['M9 4h6l-1 6 3 3v2H7v-2l3-3z', 'M12 15v5'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  check: ['M5 12l5 5L20 7'],
  warning: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17h.01'],
  dot: ['M12 12h.01'],
}
function Icon({ name, size = 14, color = C.dim, strokeWidth = 1.8, label }) {
  const paths = ICON_PATHS[name] ?? ICON_PATHS.dot
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: color,
      strokeWidth,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      role: label ? 'img' : undefined,
      'aria-label': label || undefined,
      'aria-hidden': label ? undefined : 'true',
      style: { display: 'block', flexShrink: 0 },
    },
    label ? h('title', null, label) : null,
    paths.map((d, i) => h('path', { key: i, d })),
  )
}

// ── v42 F42 / v43：卡封面/头像。真实字段优先；后端没有字段时用本地设置，仍没有就回退首字 ──
const MEDIA_KEY = 'dsh-mind.media.'
const mediaValue = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
/** 未来后端若把 markdown/spec 内的 cover/avatar 带回来，这里也能直接识别，不额外造字段。 */
const mediaFromMarkdown = (markdown) => {
  const text = String(markdown ?? '')
  const out = {}
  for (const key of ['cover', 'avatar']) {
    const m = new RegExp('(?:^|\\n)\\s*(?:' + key + '|' + key + 'Url)\\s*[:=]\\s*(\\S+)', 'i').exec(text)
    if (m) out[key] = m[1]
  }
  return out
}
const mediaOf = (card) => {
  const fromMarkdown = mediaFromMarkdown(card?.markdown)
  return {
    cover: mediaValue(card?.coverUrl) ?? mediaValue(card?.cover) ?? mediaValue(card?.spec?.cover) ?? mediaValue(card?.spec?.coverUrl) ?? mediaValue(card?.meta?.cover) ?? mediaValue(fromMarkdown.cover),
    avatar: mediaValue(card?.avatarUrl) ?? mediaValue(card?.avatar) ?? mediaValue(card?.spec?.avatar) ?? mediaValue(card?.spec?.avatarUrl) ?? mediaValue(card?.meta?.avatar) ?? mediaValue(fromMarkdown.avatar),
  }
}
/** 本地卡面：后端当前没有 cover/avatar 字段，这里明确只存本地，不写回后端。 */
const readCardMedia = (cardId) => {
  if (!cardId) return { cover: null, avatar: null }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(MEDIA_KEY + cardId) : null
    const v = raw ? JSON.parse(raw) : null
    return { cover: mediaValue(v?.cover), avatar: mediaValue(v?.avatar) }
  } catch { return { cover: null, avatar: null } }
}
const writeCardMedia = (cardId, patch) => {
  if (!cardId) return
  const cur = readCardMedia(cardId)
  const next = { ...cur, ...(patch ?? {}) }
  try {
    const clean = {}
    if (mediaValue(next.cover)) clean.cover = mediaValue(next.cover)
    if (mediaValue(next.avatar)) clean.avatar = mediaValue(next.avatar)
    if (Object.keys(clean).length) localStorage.setItem(MEDIA_KEY + cardId, JSON.stringify(clean))
    else localStorage.removeItem(MEDIA_KEY + cardId)
  } catch { /* localStorage 不可用时静默回退首字 */ }
}
const coverOf = (card) => mediaOf(card).cover ?? readCardMedia(card?.id).cover ?? null
const avatarOf = (card) => mediaOf(card).avatar ?? readCardMedia(card?.id).avatar ?? null
const mediaSourceOf = (card) => {
  if (mediaOf(card).cover || mediaOf(card).avatar) return 'card'
  const local = readCardMedia(card?.id)
  return local.cover || local.avatar ? 'local' : 'initial'
}
function hashHue(text) {
  let n = 0
  for (const ch of String(text ?? '?')) n = (n * 31 + ch.codePointAt(0)) >>> 0
  return n % 360
}
function Avatar({ card, name, size = 28, radius }) {
  const src = avatarOf(card)
  const shown = name ?? card?.name ?? '?'
  const rr = radius ?? Math.round(size / 2)
  const source = src ? mediaSourceOf(card) : 'initial'
  if (src) return h('img', { src, alt: '', 'data-avatar-source': source, style: { width: size, height: size, borderRadius: rr, objectFit: 'cover', flexShrink: 0 } })
  const hue = hashHue(shown)
  return h(
    'span',
    {
      'aria-label': String(shown).slice(0, 1) + '（首字回退）',
      'data-avatar-source': 'initial',
      'data-avatar-fallback': 'initial',
      style: {
        width: size,
        height: size,
        borderRadius: rr,
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.max(11, Math.round(size * 0.42)),
        fontWeight: 650,
        color: '#fff',
        background: `linear-gradient(135deg, hsl(${hue} 62% 58%), hsl(${(hue + 42) % 360} 64% 46%))`,
        userSelect: 'none',
      },
    },
    String(shown).slice(0, 1),
  )
}

// ── v42 F41/F45/F58 空态：插画 + 可读说明 + 下一步，而不是空白 ──
function EmptyState({ icon = 'spark', title, hint, action, compact = false, inline = false }) {
  if (inline) {
    return h('div', { style: S.hint, role: 'status', 'data-empty': icon, 'data-empty-inline': '1' }, title)
  }
  if (compact) {
    return h(
      'div',
      { style: { ...S.empty, padding: '8px 10px', textAlign: 'left' }, role: 'status', 'data-empty': icon, 'data-empty-compact': '1' },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: SPACE.xs } },
        h(EmptyArt, { icon, size: 22 }),
        h('div', { style: { flex: 1, minWidth: 0 } },
          h('div', { style: { fontSize: TYPE.xs, fontWeight: 600, color: C.dim } }, title),
          hint ? h('div', { style: { ...S.hint, fontSize: TYPE.xs } }, hint) : null)),
      action ? h('div', { style: { marginTop: SPACE.xs } }, action) : null,
    )
  }
  return h(
    'div',
    { style: S.empty, role: 'status', 'data-empty': icon },
    EmptyArt({ icon, size: 52 }),
    h('div', { style: { fontSize: TYPE.sm, fontWeight: 600, color: C.dim, marginBottom: 2 } }, title),
    hint ? h('div', { style: S.hint }, hint) : null,
    action ? h('div', { style: { marginTop: SPACE.sm } }, action) : null,
  )
}

/** v43 F59：子区块就地错误态。只显示真实错误文本，重试调用该区块自己的加载函数。 */
function RetryNotice({ label = '这个区块', error, onRetry, retryLabel = '就地重试', testId = 'retry' }) {
  if (!error) return null
  return h(
    'div',
    { role: 'alert', 'data-retry': testId, style: { ...S.error, display: 'flex', alignItems: 'center', gap: SPACE.sm, flexWrap: 'wrap', padding: '6px 8px', border: `1px solid ${C.danger}`, borderRadius: RADIUS.md, background: C.bg2 } },
    h('span', { style: { flex: 1, minWidth: 120 } }, `${label}加载失败：${String(error)}`),
    h('button', { style: S.linkBtn, onClick: onRetry, disabled: typeof onRetry !== 'function' }, retryLabel),
  )
}

/** v43 F71：同 bundle 的按需渲染壳（真实分包不可用，见 CODE_SPLIT）。 */
function DeferredPanel({ name, label, hint, open = false, onOpen, render, actionLabel = '按需渲染' }) {
  if (!open) return LazyBlock({ open: false, label, hint: hint ?? '按需渲染：展开后才调用真实接口/渲染重型区块。', actionLabel, onOpen })
  return h('div', { 'data-deferred': name, 'data-code-split': CODE_SPLIT.available ? 'chunk' : 'unavailable', 'data-split-mode': CODE_SPLIT.mode }, render())
}

/** v43 F66：双指捏合缩放（图表外壳用）。只改 CSS transform，不改数据。 */
function PinchZoom({ label = '图表', children, min = 0.6, max = 2.4, onScale }) {
  const [scale, setScale] = React.useState(1)
  const start = React.useRef(null)
  const dist = (touches) => {
    if (!touches || touches.length < 2) return 0
    const [a, b] = touches
    return Math.hypot((Number(b.clientX) || 0) - (Number(a.clientX) || 0), (Number(b.clientY) || 0) - (Number(a.clientY) || 0))
  }
  const begin = (ev) => { if ((ev?.touches ?? []).length >= 2) start.current = { d: dist(ev.touches), scale } }
  const move = (ev) => {
    if (!start.current || (ev?.touches ?? []).length < 2) return
    const d = dist(ev.touches)
    if (!start.current.d || !d) return
    const next = Math.max(min, Math.min(max, start.current.scale * (d / start.current.d)))
    setScale(next)
    onScale?.(next)
    try { ev.preventDefault?.() } catch { /* 被动监听时忽略 */ }
  }
  const end = () => { start.current = null }
  return h(
    'div',
    { 'data-pinch': '1', 'data-pinch-label': label, 'data-pinch-scale': scale.toFixed(2), style: { touchAction: 'none' }, onTouchStart: begin, onTouchMove: move, onTouchEnd: end, onTouchCancel: end },
    h('div', { style: { transform: `scale(${scale})`, transformOrigin: 'center center', transition: 'transform .12s ease' } }, children),
  )
}

/** v43 F67：JS 断点（不是只靠 CSS）。窄屏时列表/输入区走另一套布局。 */
function useNarrow(breakpoint = 720) {
  const read = () => {
    try { return typeof window !== 'undefined' && Number(window.innerWidth) > 0 && Number(window.innerWidth) <= breakpoint } catch { return false }
  }
  const [narrow, setNarrow] = React.useState(read)
  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const onChange = () => setNarrow(read())
    window.addEventListener('resize', onChange)
    let mq = null
    try {
      if (typeof (window.matchMedia) === 'function') {
        mq = window.matchMedia('(max-width:' + breakpoint + 'px)')
        if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange)
      }
    } catch { mq = null }
    return () => {
      try { window.removeEventListener('resize', onChange) } catch { /* ignore */ }
      try { if (mq && typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onChange) } catch { /* ignore */ }
    }
  }, [breakpoint])
  return narrow
}

/** v43 F65：roving tabindex 的焦点移动（真实 DOM 可用时把焦点也移过去）。 */
const roveTo = (group, next, count, setIndex) => {
  const n = Math.max(0, Math.min(Number(count) - 1, next))
  setIndex(n)
  try {
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      const el = document.querySelector('[data-roving="' + group + '"][data-roving-index="' + n + '"]')
      if (el && typeof el.focus === 'function') el.focus()
    }
  } catch { /* 微型渲染器/无 DOM 环境只更新 index */ }
}
const roveKey = (group, index, count, setIndex) => (ev) => {
  const key = String(ev?.key ?? '')
  if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(key)) return
  ev.preventDefault?.()
  if (key === 'Home') return roveTo(group, 0, count, setIndex)
  if (key === 'End') return roveTo(group, count - 1, count, setIndex)
  const forward = key === 'ArrowRight' || key === 'ArrowDown'
  roveTo(group, index + (forward ? 1 : -1), count, setIndex)
}

// ── v42 F49 / v43：长列表虚拟化。行高不再写死 112/92：优先 ResizeObserver，
// 浏览器不支持时用 getBoundingClientRect 实测；两者都没有才退回 estimatedRowHeight 估算。
function VirtualRows({ count, estimatedRowHeight = 88, height = 480, overscan = 4, renderRow, ariaLabel = '列表' }) {
  const [scrollTop, setScrollTop] = React.useState(0)
  const [heights, setHeights] = React.useState({})
  const rowEls = React.useRef({})
  const observerRef = React.useRef(null)
  const safeCount = Math.max(0, Number(count) || 0)
  const estimate = Math.max(24, Number(estimatedRowHeight) || 88)
  const viewport = Math.max(120, Number(height) || 480)
  const overscanRows = Math.max(1, Number(overscan) || 4)

  const measured = (i) => {
    const h = Number(heights[i])
    return Number.isFinite(h) && h > 0 ? h : estimate
  }
  const offsets = [0]
  for (let i = 0; i < safeCount; i += 1) offsets.push(offsets[i] + measured(i))
  const totalHeight = offsets[safeCount] ?? 0
  let start = 0
  while (start < safeCount && offsets[start + 1] <= scrollTop) start += 1
  start = Math.max(0, start - overscanRows)
  let end = start
  while (end < safeCount && offsets[end] < scrollTop + viewport + overscanRows * estimate) end += 1
  end = Math.min(safeCount, end + overscanRows)
  const measuredCount = Object.keys(heights).length

  React.useEffect(() => {
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver((entries) => {
      let patch = null
      for (const entry of entries ?? []) {
        const index = Number(entry?.target?.getAttribute?.('data-virtual-index'))
        const h = Number(entry?.contentRect?.height)
        if (!Number.isFinite(index) || index < 0 || !Number.isFinite(h) || h <= 0) continue
        if (Math.abs(h - (Number(heights[index]) || 0)) < 0.5) continue
        patch = patch ?? {}
        patch[index] = h
      }
      if (patch) setHeights((prev) => ({ ...prev, ...patch }))
    })
    observerRef.current = observer
    for (const el of Object.values(rowEls.current)) {
      try { if (el) observer.observe(el) } catch { /* 单个元素不可观察时继续 */ }
    }
    return () => {
      observerRef.current = null
      try { observer.disconnect() } catch { /* ignore */ }
    }
  }, [safeCount])

  const measureRow = (index) => (el) => {
    if (!el) return
    rowEls.current[index] = el
    const observer = observerRef.current
    try { if (observer && typeof observer.observe === 'function') observer.observe(el) } catch { /* ignore */ }
    try {
      if (typeof el.getBoundingClientRect === 'function') {
        const h = Number(el.getBoundingClientRect().height)
        if (Number.isFinite(h) && h > 0) {
          setHeights((prev) => (Math.abs((Number(prev[index]) || 0) - h) < 0.5 ? prev : { ...prev, [index]: h }))
        }
      }
    } catch { /* ignore */ }
  }

  return h(
    'div',
    {
      role: 'list',
      'aria-label': ariaLabel,
      'data-virtualized': 'true',
      'data-row-height': 'dynamic',
      'data-measured-count': String(measuredCount),
      'data-virtual-total': String(Math.round(totalHeight)),
      style: { maxHeight: viewport, overflowY: 'auto', position: 'relative', paddingRight: 2 },
      onScroll: (ev) => setScrollTop(Number(ev?.currentTarget?.scrollTop ?? 0)),
    },
    start > 0 ? h('div', { key: 'pad-top', 'aria-hidden': 'true', style: { height: offsets[start] } }) : null,
    Array.from({ length: Math.max(0, end - start) }, (_, k) => {
      const index = start + k
      return h(
        'div',
        { key: 'vr' + index, ref: measureRow(index), 'data-virtual-row': String(index), 'data-virtual-index': String(index), role: 'listitem', style: { minWidth: 0 } },
        renderRow(index, k),
      )
    }),
    end < safeCount ? h('div', { key: 'pad-bottom', 'aria-hidden': 'true', style: { height: Math.max(0, totalHeight - offsets[end]) } }) : null,
  )
}

// ── v42 F47 卡内记忆搜索高亮：只高亮真实命中的子串 ──
function highlightText(text, query, keyPrefix = 'hl') {
  const src = String(text ?? '')
  const needle = String(query ?? '').trim()
  if (!needle) return src
  const lower = src.toLowerCase()
  const needleLower = needle.toLowerCase()
  const out = []
  let from = 0
  let hit = 0
  let idx = lower.indexOf(needleLower, from)
  while (idx !== -1) {
    if (idx > from) out.push(src.slice(from, idx))
    out.push(h('mark', { key: keyPrefix + hit }, src.slice(idx, idx + needle.length)))
    hit += 1
    from = idx + needle.length
    idx = lower.indexOf(needleLower, from)
  }
  if (!out.length) return src
  if (from < src.length) out.push(src.slice(from))
  return out
}

// ── v42 F50 图表外壳：标题 + 口径 + 空态统一 ──
function ChartCard({ title, caption, children }) {
  return h(
    'div',
    { style: S.card, 'data-chart': title },
    h('div', { style: S.sectionTitle }, h(Icon, { name: 'chart', size: 12, color: C.faint }), title),
    h(PinchZoom, { label: title, min: 0.6, max: 2.2 }, children),
    caption ? h('div', { style: { ...S.hint, fontSize: 10, marginTop: 4 } }, caption) : null,
  )
}
function RingGauge({ value = 0, size = 62, label }) {
  const pct = Math.max(0, Math.min(1, Number(value) || 0))
  const r = size / 2 - 6
  const c = 2 * Math.PI * r
  return h(
    'svg',
    { width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': label ?? '进度' },
    h('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: C.line, strokeWidth: 6 }),
    h('circle', {
      cx: size / 2,
      cy: size / 2,
      r,
      fill: 'none',
      stroke: pct >= 1 ? C.danger : C.accent,
      strokeWidth: 6,
      strokeLinecap: 'round',
      strokeDasharray: `${(c * pct).toFixed(1)} ${c.toFixed(1)}`,
      transform: `rotate(-90 ${size / 2} ${size / 2})`,
    }),
    h('text', { x: '50%', y: '52%', textAnchor: 'middle', dominantBaseline: 'middle', fontSize: 11, fill: C.dim }, Math.round(pct * 100) + '%'),
  )
}

// ── v42 F57–F71 基础件：骨架屏 / 空态插画 / Toast 栈 / 确认 diff / 懒加载壳 ──
// 全部是纯函数（不自带 hooks），微型渲染器可以直接拍平文本做断言。
const SKELETON_STYLE = 'dsh-mind-skeleton'
function SkeletonRow({ key, height = 12, width = '100%' } = {}) {
  return h('div', { key, className: SKELETON_STYLE, style: { height, width, marginBottom: 6 } })
}
function SkeletonBlock({ rows = 3, height = 12 } = {}) {
  return h('div', { 'data-skeleton': 'block', 'aria-busy': 'true', style: { marginBottom: SPACE.sm } },
    h('span', { className: 'dsh-mind-sr' }, '正在加载…'),
    Array.from({ length: rows }, (_, i) => SkeletonRow({ key: 'sk' + i, height, width: i === rows - 1 ? '60%' : '100%' })))
}
function SkeletonCard({ lines = 3 } = {}) {
  return h('div', { 'data-skeleton': 'card', 'aria-busy': 'true', style: S.card },
    h('span', { className: 'dsh-mind-sr' }, '正在加载…'),
    h('div', { style: { ...S.row, marginBottom: SPACE.sm } },
      h('div', { className: SKELETON_STYLE, style: { width: 36, height: 36, borderRadius: RADIUS.pill, flex: 'none' } }),
      h('div', { style: { flex: 1, minWidth: 0 } }, SkeletonRow({ key: 't', height: 14, width: '45%' }), SkeletonRow({ key: 's', height: 10, width: '70%' }))),
    Array.from({ length: lines }, (_, i) => SkeletonRow({ key: 'l' + i, height: 10, width: i % 2 ? '88%' : '100%' })))
}
function SkeletonList({ count = 3 } = {}) {
  return h('div', { 'data-skeleton': 'list' }, Array.from({ length: count }, (_, i) => h('div', { key: 'sc' + i }, SkeletonCard({ lines: 2 }))))
}
function SkeletonDetail() {
  return h('div', { 'data-skeleton': 'detail', 'aria-busy': 'true', style: { padding: 12 } },
    h('span', { className: 'dsh-mind-sr' }, '正在加载…'),
    h('div', { className: SKELETON_STYLE, style: { height: 64, marginBottom: 8 } }),
    h('div', { className: SKELETON_STYLE, style: { height: 96, marginBottom: 8 } }),
    SkeletonBlock({ rows: 2 }),
    h('div', { className: SKELETON_STYLE, style: { height: 40, width: '60%' } }))
}

const EMPTY_ART = {
  cards: 'M4 6h16v12H4z M8 10h8 M8 14h5',
  search: 'M10 10a6 6 0 1 0 .001 0 M14.5 14.5L20 20',
  memory: 'M5 5h14v14H5z M8 9h8 M8 13h8 M8 17h5',
  relation: 'M6 6a2 2 0 1 0 .001 0 M18 6a2 2 0 1 0 .001 0 M12 18a2 2 0 1 0 .001 0 M8 7h8 M7 8l4 9 M17 8l-4 9',
  clock: 'M12 3a9 9 0 1 0 .001 0 M12 7v5l3 2',
  gallery: 'M4 5h16v14H4z M4 15l4-4 4 4 3-3 5 5 M9 9a1 1 0 1 0 .001 0',
  spark: 'M12 3v4 M12 17v4 M3 12h4 M17 12h4 M6 6l2.5 2.5 M15.5 15.5L18 18 M18 6l-2.5 2.5 M8.5 15.5L6 18',
  channel: 'M4 7h16v10H4z M8 11h8 M8 14h5',
  graph: 'M5 18l5-6 4 3 5-8',
  warn: 'M12 4l9 16H3z M12 10v4 M12 17h.01',
}
/** 空态插画（纯装饰，不承载信息；文字仍走 title/hint）。 */
function EmptyArt({ icon = 'spark', size = 54 }) {
  const d = EMPTY_ART[icon] ?? EMPTY_ART.spark
  return h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'data-empty-art': icon, 'aria-hidden': 'true', focusable: 'false', style: { display: 'block', margin: `0 auto ${SPACE.xs}px`, opacity: 0.72 } },
    h('circle', { cx: 12, cy: 12, r: 11.2, fill: C.bg3 }),
    h('path', { d, fill: 'none', stroke: C.faint, strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}

/** v42 F60：Toast 栈（带撤销）。items: [{id,msg,undoLabel,onUndo}] */
function ToastStack({ items = [], onDismiss, onUndo }) {
  if (!items.length) return null
  return h('div', { className: 'dsh-mind-toasts', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'false', 'data-toast-count': items.length },
    items.map((t) => h('div', { key: t.id, className: 'dsh-mind-toast', 'data-toast-id': t.id, style: { display: 'flex', alignItems: 'center', gap: SPACE.sm, padding: '7px 10px', borderRadius: RADIUS.md, background: C.bg, border: `1px solid ${C.border}`, boxShadow: TOKENS.shadow.pop, fontSize: TYPE.sm } },
      h('span', { style: { flex: 1, minWidth: 0, wordBreak: 'break-word' } }, String(t.msg ?? '')),
      t.onUndo ? h('button', { style: { ...S.ghost, padding: '2px 8px', fontSize: TYPE.xs }, onClick: () => onUndo?.(t) }, t.undoLabel ?? '撤销') : null,
      h('button', { style: { ...S.linkBtn, padding: '2px 6px', fontSize: TYPE.xs }, 'aria-label': '关闭通知', title: '关闭通知', onClick: () => onDismiss?.(t.id) }, '×'))))
}

/** v42 F61：确认弹窗里的变更 diff（真实计数，不含正文）。 */
function ConfirmDiff({ rows = [] }) {
  if (!rows.length) return null
  return h('div', { 'data-confirm-diff': 'rows', style: { marginBottom: SPACE.md, border: `1px solid ${C.border}`, borderRadius: RADIUS.md, padding: '6px 8px', background: C.bg2 } },
    h('div', { style: { ...S.hint, marginBottom: SPACE.xs } }, '变更预览（只列真实计数，不含正文）'),
    rows.map((r, i) => h('div', { key: i, style: { display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap', fontSize: TYPE.xs, lineHeight: TOKENS.line.loose } },
      h('span', { style: { color: C.dim, minWidth: 72 } }, r.label),
      h('span', { style: { color: C.danger, textDecoration: 'line-through' } }, String(r.before ?? '—')),
      h('span', { style: { color: C.faint } }, '→'),
      h('span', { style: { color: C.ok } }, String(r.after ?? '—')))))
}

/** v42 F71：懒加载壳。未展开时只渲染一行说明 + 按钮，点击后才调用真实接口/渲染重区块。 */
function LazyBlock({ open, label, hint, actionLabel = '加载', onOpen, meta, children }) {
  if (open) return h('div', { 'data-lazy': 'loaded' }, children)
  return h('div', { 'data-lazy': 'pending', style: S.card },
    h('div', { style: { ...S.row, alignItems: 'flex-start' } },
      h(Icon, { name: 'spark', size: 13, color: C.faint }),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { style: { fontSize: TYPE.sm, fontWeight: 600 } }, label),
        hint ? h('div', { style: S.hint }, hint) : null,
        meta ? h('div', { style: { ...S.hint, fontSize: 10 } }, meta) : null),
      h('button', { style: S.ghost, onClick: onOpen, disabled: typeof onOpen !== 'function' }, actionLabel)))
}

function FieldError({ text }) {
  return text ? h('div', { role: 'alert', 'data-field-error': '1', style: { fontSize: TYPE.xs, color: C.danger, lineHeight: TOKENS.line.base } }, String(text)) : null
}

/** v42 F62：卡表单的字段级校验（纯函数，不碰后端）。 */
function validateCardForm(form = {}) {
  const errors = {}
  const name = String(form.name ?? '').trim()
  if (!name) errors.name = '名字不能为空'
  else if (name.length > 40) errors.name = '名字最多 40 个字'
  if (String(form.one_line ?? '').trim().length > 120) errors.one_line = '一句话最多 120 个字'
  const badTrait = ['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity'].filter((k) => {
    const v = Number(form[k])
    return !Number.isFinite(v) || v < 0 || v > 100
  })
  if (badTrait.length) errors.traits = '六维要在 0–100（' + badTrait.join('、') + '）'
  const rules = String(form.rules ?? '').split('\n').map((s) => s.trim()).filter(Boolean)
  if (rules.length > 60) errors.rules = '规则最多 60 条'
  else if (rules.some((r) => r.length > 200)) errors.rules = '单条规则最多 200 个字'
  const routine = String(form.routine ?? '').split('\n').map((s) => s.trim()).filter(Boolean)
  const badRoutine = routine.filter((line) => !/^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s+.+$/.test(line))
  if (badRoutine.length) errors.routine = '作息格式应为「07:00-09:00 在做什么」，有 ' + badRoutine.length + ' 行不对'
  const rels = (form.relations ?? []).filter((r) => String(r?.subject_ref ?? '').trim())
  if (rels.some((r) => !(Number(r.strength) >= 0 && Number(r.strength) <= 1))) errors.relations = '关系强度要在 0–1 之间'
  return errors
}

const DRAFT_KEY = 'dsh-mind.draft.card'
function readLocalJson(key) {
  try { const raw = localStorage.getItem(key); const v = raw ? JSON.parse(raw) : null; return v && typeof v === 'object' ? v : null } catch { return null }
}
function writeLocalJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
}
function removeLocal(key) {
  try { localStorage.removeItem(key) } catch { /* ignore */ }
}

/** v42 F68：下载 JSON / 文本。浏览器环境不可用时返回 false，由调用方给就地提示。 */
function downloadBlobFile(filename, data, mime = 'application/json') {
  try {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false
    const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
    const blob = new Blob([text], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* ignore */ } }, 1000)
    return true
  } catch { return false }
}

/** v42 F68：卡导出包（真实字段，不含对话原文/Cookie/KEK）。 */
function cardExportPayload(d, at) {
  const c = d?.card ?? {}
  return {
    format: 'dsh-mind/card-export',
    version: 1,
    at: at ?? new Date().toISOString(),
    card: { id: c.id, name: c.name, oneLine: c.oneLine ?? '', traits: c.traits ?? {}, rules: c.rules ?? [], voice: c.voice ?? {}, world: c.world ?? '' },
    relations: d?.relations ?? [],
    stats: {
      memories: d?.db?.memories ?? 0,
      lastAt: d?.db?.lastAt ?? null,
      tokenToday: d?.token?.stats?.today?.total ?? 0,
      tokenTotal: d?.token?.stats?.total?.total ?? 0,
    },
    note: '不含原始对话、Cookie、KEK；只用于迁移与排查。',
  }
}

// v42 F70：统一术语（中文口径）。UI 新增文案优先从这里取，避免「卡片/卡」「通道/channel」混用。
const TERMS = {
  人物卡: '一个可被选中的人格档案。统一叫「人物卡」，不叫「卡片/角色卡」。',
  记忆: '她记得的事，按重要性/置信度/温度分层。统一叫「记忆」。',
  关系: '她对某个人或某张卡的关系边（类型 + 强度）。',
  在场: '她此刻能不能自己开口（能量、醒着时段、最小间隔），是全局状态。',
  学习: '她从外部材料里学到的候选与已采纳条目；默认按卡读取。',
  通道: '对外收发消息的适配器（B 站、QQ、微信、贴吧等）。统一叫「通道」。',
  情绪: '从近期事件推导的心情带，只影响表达，不影响安全与召回。',
  隔离区: '来源可疑、暂不参与召回的记忆；需要你逐条放行或忽略。',
  诊断包: '版本/计数/最近失败等排查信息，永不包含记忆正文、Cookie、KEK。',
  键盘快捷键: 'Ctrl/⌘+K 命令面板，/ 搜索，g 开头跳页，? 打开帮助。',
}
const SHORTCUTS = [
  ['Ctrl / ⌘ + K', '打开命令面板'],
  ['/', '全局搜索'],
  ['g 然后 c', '去人物卡'],
  ['g 然后 r', '去房间模式'],
  ['g 然后 s', '去参数设置'],
  ['g 然后 d', '去数据/备份'],
  ['g 然后 t', '切换主题'],
  ['?', '快捷键与术语帮助'],
  ['Esc', '关闭弹窗/面板'],
]
// v43 F64：可改键 + 恢复默认 + 冲突检测。绑定存 localStorage，处理器每次渲染都读最新值。
const SHORTCUT_STORE = 'dsh-mind.shortcuts'
const SHORTCUT_ACTIONS = [
  { id: 'command', label: '打开命令面板', default: 'ctrl+k' },
  { id: 'search', label: '全局搜索', default: '/' },
  { id: 'help', label: '快捷键与术语帮助', default: '?' },
  { id: 'goCards', label: '去人物卡', default: 'g c' },
  { id: 'goRooms', label: '去房间模式', default: 'g r' },
  { id: 'goParams', label: '去参数设置', default: 'g s' },
  { id: 'goData', label: '去数据/备份', default: 'g d' },
  { id: 'goTheme', label: '切换主题', default: 'g t' },
]
const DEFAULT_SHORTCUTS = Object.fromEntries(SHORTCUT_ACTIONS.map((a) => [a.id, a.default]))
const normalizeShortcut = (value) => String(value ?? '').trim().toLowerCase().replace(/\s*\+\s*/g, '+').replace(/\s+/g, ' ')
const loadShortcutConfig = () => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SHORTCUT_STORE) : null
    const parsed = raw ? JSON.parse(raw) : null
    const out = { ...DEFAULT_SHORTCUTS }
    for (const action of SHORTCUT_ACTIONS) if (parsed && typeof parsed[action.id] === 'string') out[action.id] = parsed[action.id]
    return out
  } catch { return { ...DEFAULT_SHORTCUTS } }
}
const shortcutConflicts = (config = DEFAULT_SHORTCUTS) => {
  const seen = new Map()
  const out = []
  for (const action of SHORTCUT_ACTIONS) {
    const key = normalizeShortcut(config[action.id])
    if (!key) { out.push({ action: action.id, key: '', label: action.label, reason: '不能为空' }); continue }
    if (seen.has(key)) {
      out.push({ action: action.id, key, label: action.label, conflictWith: seen.get(key), reason: '与「' + SHORTCUT_ACTIONS.find((a) => a.id === seen.get(key))?.label + '」冲突' })
    } else seen.set(key, action.id)
  }
  return out
}
const comboFromEvent = (ev) => {
  const key = String(ev?.key ?? '').toLowerCase()
  if (!key || ['control', 'meta', 'alt', 'shift'].includes(key)) return ''
  const parts = []
  if (ev?.ctrlKey || ev?.metaKey) parts.push('ctrl')
  if (ev?.altKey) parts.push('alt')
  if (ev?.shiftKey && key !== '?') parts.push('shift')
  parts.push(key === ' ' ? 'space' : key)
  return parts.join('+')
}

function ShortcutSettings({ shortcuts = DEFAULT_SHORTCUTS, onChange, onSave, onReset }) {
  const conflicts = shortcutConflicts(shortcuts)
  const byAction = new Map(conflicts.map((c) => [c.action, c]))
  return h('div', { style: { ...S.card, marginTop: SPACE.sm }, 'data-shortcut-settings': '1' },
    h('div', { style: S.sectionTitle }, h(Icon, { name: 'command', size: 12, color: C.faint }), '快捷键设置'),
    h('div', { style: S.hint }, '格式：ctrl+k、/、?、g c（g 开头表示先按 g 再按第二个键）。改完点「保存快捷键」。'),
    SHORTCUT_ACTIONS.map((action) => {
      const bad = byAction.get(action.id)
      return h('div', { key: action.id, style: { ...S.row, padding: '3px 0', alignItems: 'center', flexWrap: 'wrap' } },
        h('span', { style: { flex: 1, minWidth: 120, fontSize: TYPE.sm } }, action.label),
        h('input', {
          style: { ...S.input, width: 130 },
          value: shortcuts[action.id] ?? '',
          'aria-label': '快捷键 ' + action.label,
          'data-shortcut-action': action.id,
          'aria-invalid': Boolean(bad),
          onChange: (ev) => onChange?.(action.id, ev.target.value),
        }),
        bad ? h('span', { role: 'alert', style: { width: '100%', fontSize: TYPE.xs, color: C.danger } }, '冲突/无效：' + bad.reason) : null,
      )
    }),
    h('div', { style: { ...S.row, marginTop: 6, flexWrap: 'wrap' } },
      h('button', { style: S.primary, onClick: () => onSave?.(), disabled: conflicts.length > 0 }, '保存快捷键'),
      h('button', { style: S.ghost, onClick: () => onReset?.() }, '恢复默认'),
      conflicts.length ? h('span', { style: { ...S.hint, color: C.danger } }, `有 ${conflicts.length} 处冲突/无效，修好才能保存`) : h('span', { style: { ...S.hint, color: C.ok } }, '没有冲突')),
  )
}

function GlossaryCard({ terms = TERMS }) {
  return h('div', { style: { ...S.card, marginTop: SPACE.sm }, 'data-glossary': 'terms' },
    h('div', { style: S.sectionTitle }, h(Icon, { name: 'spark', size: 12, color: C.faint }), '术语表（统一口径）'),
    Object.entries(terms).map(([term, desc]) => h('div', { key: term, style: { ...S.kv, alignItems: 'baseline' } },
      h('span', { style: { flex: 'none', fontWeight: 600 } }, term), h('span', { style: { ...S.hint, textAlign: 'right' } }, desc))))
}
function ShortcutHelp({ shortcuts = SHORTCUTS }) {
  return h('div', null,
    h('div', { style: S.sectionTitle }, h(Icon, { name: 'command', size: 12, color: C.faint }), '键盘快捷键'),
    h('div', { 'data-shortcuts': 'list' }, shortcuts.map(([keys, what]) => h('div', { key: keys, style: { ...S.kv, alignItems: 'baseline' } },
      h('kbd', { style: { fontSize: TYPE.xs, padding: '1px 6px', border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, background: C.bg2 } }, keys),
      h('span', { style: S.hint }, what)))),
    GlossaryCard({}))
}

/** v42 F52：关系网交互（缩放/平移/节点选择/按类型过滤）。数据来自 relationGraph。 */
function PersonaDiagView({ call }) {
  const [text, setText] = React.useState('{"K01":{"pos":[4,4],"neg":[2,2],"round1":[4,4],"round2":[3,4],"round3":[4,4]}}')
  const [res, setRes] = React.useState(null)
  const run = async () => { try { const dims = JSON.parse(text); const r = await call('api/dsh-mind/diagnostics', { op: 'personaDiagnose', dimensions: dims }); setRes(r.ok ? r.dimensions : { error: r.error ?? '失败' }) } catch (e) { setRes({ error: String(e.message ?? e) }) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-persona-diag': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '人格一致性诊断'),
    h('div', { style: S.hint }, '粘贴每个维度的 pos/neg/round1/round2/round3 分数，按 T1/T2/T3 判。'),
    h('textarea', { value: text, onChange: (e) => setText(e.target.value), style: { width: '100%', minHeight: 110, marginTop: 6, fontFamily: 'monospace', fontSize: 11 } }),
    h('button', { style: S.primary, onClick: run, 'data-persona-diag-run': '1' }, '诊断'),
    res ? h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 11, marginTop: 6 } }, JSON.stringify(res, null, 2)) : null)
}

function DialogueImportPanel({ call, id }) {
  const [text, setText] = React.useState('')
  const [res, setRes] = React.useState(null)
  const [lastIndex, setLastIndex] = React.useState(-1)
  const run = async (startIndex = 0) => { try { const r = await call('api/dsh-mind/cards', { op: 'importDialogue', id, text, startIndex }); setRes(r); if (r.ok && Number.isFinite(Number(r.lastIndex))) setLastIndex(Number(r.lastIndex)) } catch (e) { setRes({ ok: false, error: String(e.message ?? e) }) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-dialogue-import': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '导入对话'),
    h('div', { style: S.hint }, '粘贴“**我说：** / **DeepSeek说：**”格式的长对话，按轮次写入记忆。导入中断后可从上次块继续。'),
    h('input', { type: 'file', accept: '.txt,.md,.json,.jsonl', onChange: async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()) }, style: { marginTop: 6, fontSize: 10 } }),
    h('textarea', { value: text, onChange: (e) => setText(e.target.value), style: { width: '100%', minHeight: 100, marginTop: 6, fontSize: 11 }, placeholder: '**我说：** …' }),
    h('div', { style: { display: 'flex', gap: 6, marginTop: 6 } },
      h('button', { style: S.primary, onClick: () => run(0), disabled: !text.trim() }, '导入'),
      h('button', { style: S.ghost, onClick: () => run(lastIndex), disabled: !text.trim() || lastIndex < 0 }, '从断点继续' + (lastIndex >= 0 ? '（' + lastIndex + '）' : ''))),
    res ? h('div', { style: S.hint }, res.ok ? '导入 ' + (res.stored ?? 0) + ' 块，' + (res.turns ?? 0) + ' 轮，断点 ' + (res.lastIndex ?? -1) : '失败：' + (res.error ?? '未知')) : null)
}

function DeepSearchPanel({ call, id }) {
  const [q, setQ] = React.useState('')
  const [res, setRes] = React.useState(null)
  const run = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'deepSearch', id, query: q, k: 20 }); setRes(r) } catch (e) { setRes({ ok: false, error: String(e.message ?? e) }) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-deep-search': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '深搜与回源'),
    h('div', { style: S.hint }, '显式深搜不受自动召回额度限制；结果带关键句和原文摘要。'),
    h('div', { style: { display: 'flex', gap: 6, marginTop: 6 } },
      h('input', { value: q, onChange: (e) => setQ(e.target.value), placeholder: '要查什么', style: { flex: 1, padding: '4px 6px' } }),
      h('button', { style: S.primary, onClick: run, disabled: !q.trim() }, '深搜')),
    res?.ok ? h('div', { style: { marginTop: 6 } },
      (res.keySentences ?? []).slice(0, 5).map((x) => h('div', { key: x.id, style: { ...S.card, padding: '4px 6px', marginBottom: 3 } }, h('div', { style: { fontSize: 11 } }, '关键句：' + String(x.sentence ?? '').slice(0, 120)))),
      (res.hits ?? []).slice(0, 5).map((x) => h('div', { key: x.id, style: { ...S.card, padding: '4px 6px', marginBottom: 3 } }, h('div', { style: { fontSize: 11 } }, String(x.detail ?? x.gist ?? '').slice(0, 160))))) : res ? h('div', { style: S.hint }, '失败：' + (res.error ?? '未知')) : null)
}

function TaskReceiptPanel({ call }) {
  const [runs, setRuns] = React.useState([])
  const [runId, setRunId] = React.useState('')
  const [resource, setResource] = React.useState('order')
  const [field, setField] = React.useState('batch')
  const [value, setValue] = React.useState('')
  const [ctx, setCtx] = React.useState(null)
  const loadRuns = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'taskRuns' }); setRuns(r.items ?? []) } catch { setRuns([]) } }
  const loadContext = async () => { if (!runId.trim()) return; try { const r = await call('api/dsh-mind/diagnostics', { op: 'taskContext', runId }); setCtx(r) } catch { setCtx(null) } }
  const createRun = async () => { if (!runId.trim()) return; try { await call('api/dsh-mind/diagnostics', { op: 'taskRun', runId, title: runId }); await loadRuns() } catch { /* ignore */ } }
  const decide = async () => { if (!runId.trim()) return; try { await call('api/dsh-mind/diagnostics', { op: 'taskDecision', runId, decisionId: 'ui_' + Date.now(), revision: 1, value: { targets: [{ resource, field }] } }); await loadContext() } catch { /* ignore */ } }
  const receipt = async () => { if (!runId.trim()) return; try { await call('api/dsh-mind/diagnostics', { op: 'taskReceipt', runId, resource, field, receiptId: 'ui_' + Date.now(), revision: 1, status: 'committed', value }); await loadContext() } catch { /* ignore */ } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-task-receipt': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '任务交接回执'),
    h('div', { style: S.hint }, 'run_id 绑定用户选择、版本和工具回执；新会话用同一个 run_id 接手。'),
    h('div', { style: { display: 'flex', gap: 4, marginTop: 6 } }, h('input', { value: runId, onChange: (e) => setRunId(e.target.value), placeholder: 'run_id', style: { flex: 1, padding: '4px 6px' } }), h('button', { style: S.ghost, onClick: createRun }, '建 run'), h('button', { style: S.ghost, onClick: loadRuns }, '刷新')),
    runs.length ? h('div', { style: { marginTop: 4 } }, h('div', { style: S.hint }, '已有 run'), runs.slice(0, 6).map((x) => h('button', { key: x.run_id, style: { ...S.ghost, fontSize: 10, marginRight: 4, marginTop: 2 }, onClick: () => { setRunId(x.run_id); loadContext() } }, x.run_id))) : null,
    h('div', { style: { display: 'flex', gap: 4, marginTop: 6, flexWrap: 'wrap' } }, h('input', { value: resource, onChange: (e) => setResource(e.target.value), placeholder: 'resource', style: { width: 90, padding: '4px 6px' } }), h('input', { value: field, onChange: (e) => setField(e.target.value), placeholder: 'field', style: { width: 90, padding: '4px 6px' } }), h('input', { value: value, onChange: (e) => setValue(e.target.value), placeholder: '回执值', style: { flex: 1, padding: '4px 6px' } })),
    h('div', { style: { display: 'flex', gap: 4, marginTop: 6 } }, h('button', { style: S.ghost, onClick: decide }, '记录选择'), h('button', { style: S.ghost, onClick: receipt }, '记录回执'), h('button', { style: S.primary, onClick: loadContext }, '接手')),
    ctx ? h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 10, marginTop: 6 } }, JSON.stringify(ctx, null, 2)) : null)
}

function MemoryGraphView({ nodes = [], edges = [] }) {
  const [zoom, setZoom] = React.useState(1)
  const [focus, setFocus] = React.useState(null)
  const list = (nodes ?? []).slice(0, 24)
  const pos = new Map()
  list.forEach((n, i) => {
    if (n.kind === 'person') { pos.set(n.id, { x: 160, y: 110 }); return }
    const angle = (Math.PI * 2 * i) / Math.max(1, list.length)
    const r = 62 + (i % 3) * 18
    pos.set(n.id, { x: 160 + Math.cos(angle) * r, y: 110 + Math.sin(angle) * r * 0.72 })
  })
  return h('div', { style: { marginTop: 4 } },
    h('div', { style: { display: 'flex', gap: 4 } },
      h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: () => setZoom((z) => Math.min(2, z + 0.2)) }, '放大'),
      h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: () => setZoom((z) => Math.max(0.5, z - 0.2)) }, '缩小'),
      focus ? h('span', { style: { fontSize: 10 } }, String(focus).slice(0, 60)) : null),
    h('svg', { width: 320, height: 220, role: 'img', 'aria-label': '记忆星图' },
      h('g', { transform: 'translate(160 110) scale(' + zoom + ') translate(-160 -110)' },
        (edges ?? []).slice(0, 40).map((e) => {
          const a = pos.get(e.from); const b = pos.get(e.to)
          if (!a || !b) return null
          return h('line', { key: e.from + '-' + e.to, x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#8aa', strokeWidth: 0.7, opacity: 0.55 })
        }),
        list.map((n) => {
          const p = pos.get(n.id)
          if (!p) return null
          return h('circle', { key: n.id, cx: p.x, cy: p.y, r: n.kind === 'person' ? 8 : 3 + Math.min(5, Number(n.score ?? 0) * 4), fill: n.kind === 'person' ? '#e0a' : '#58a', opacity: 0.85, onClick: () => setFocus(n.label), style: { cursor: 'pointer' } },
            h('title', null, String(n.label ?? '').slice(0, 80)))
        }))))
}

function MemoryGraphPanel({ call, id }) {
  const [g, setG] = React.useState(null)
  const [pr, setPr] = React.useState([])
  const load = async () => { try { const [a, b] = await Promise.all([call('api/dsh-mind/cards', { op: 'memoryGraph', id, limit: 120 }), call('api/dsh-mind/cards', { op: 'promiseCards', id, limit: 10 })]); setG(a.ok ? a : null); setPr(b.ok ? (b.items ?? []) : []) } catch { setG(null) } }
  const settle = async (promiseId, state) => { try { await call('api/dsh-mind/cards', { op: 'settlePromise', id, promiseId, state }); await load() } catch { /* ignore */ } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-memory-graph': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '记忆星图与承诺卡'),
    h('button', { style: S.ghost, onClick: load }, '加载星图'),
    g ? h('div', { style: S.hint, marginTop: 4 }, '记忆节点 ' + (g.nodes ?? []).length + ' · 边 ' + (g.edges ?? []).length + ' · 总数 ' + (g.total ?? 0)) : null,
    g ? h(MemoryGraphView, { nodes: g.nodes, edges: g.edges }) : null,
    (g?.nodes ?? []).slice(0, 5).map((n) => h('div', { key: n.id, style: { ...S.card, padding: '3px 6px', marginTop: 3 } }, h('div', { style: { fontSize: 11 } }, String(n.label ?? '').slice(0, 80)))),
    pr.length ? h('div', { style: { marginTop: 6 } },
      h('div', { style: S.hint }, '承诺卡'),
      pr.map((x) => h('div', { key: x.id, style: { ...S.card, padding: '3px 6px', marginTop: 3 } },
        h('div', { style: { fontSize: 11 } }, String(x.text ?? '').slice(0, 100) + ' · ' + String(x.state ?? '')),
        x.state === 'open' ? h('div', { style: { display: 'flex', gap: 4, marginTop: 3 } },
          h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: () => settle(x.id, 'kept') }, '兑现'),
          h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: () => settle(x.id, 'broken') }, '未兑现')) : null))) : null)
}

function MemoryTimelinePanel({ call, id }) {
  const [data, setData] = React.useState(null)
  const [detail, setDetail] = React.useState(null)
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'memoryTimeline', id, limit: 300 }); setData(r.ok ? r : null) } catch { setData(null) } }
  const open = async (memoryId) => { try { const r = await call('api/dsh-mind/cards', { op: 'memoryDetail', id, memoryId }); setDetail(r.ok ? r : null) } catch { setDetail(null) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-memory-timeline': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '记忆时间线与详情'),
    h('button', { style: S.ghost, onClick: load }, '加载时间线'),
    data ? h('div', { style: S.hint, marginTop: 4 }, '共 ' + (data.total ?? 0) + ' 条') : null,
    (data?.days ?? []).slice(0, 10).map((d) => h('div', { key: d.day, style: { marginTop: 6 } },
      h('div', { style: { fontSize: 11, opacity: 0.7 } }, d.day),
      d.items.slice(0, 4).map((x) => h('button', { key: x.id, style: { ...S.ghost, display: 'block', textAlign: 'left', width: '100%', marginTop: 2, fontSize: 10 }, onClick: () => open(x.id) }, String(x.gist ?? x.title ?? '').slice(0, 90))))),
    detail ? h('div', { style: { ...S.card, marginTop: 6, padding: 6 } },
      h('div', { style: { fontSize: 11, fontWeight: 600 } }, '详情'),
      h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 10 } }, JSON.stringify({ gist: detail.memory?.gist, title: detail.memory?.title, detail: detail.memory?.detail, versions: (detail.versions ?? []).length, keySentences: (detail.keySentences ?? []).map((x) => x.sentence).slice(0, 3), persons: detail.persons }, null, 2))) : null)
}

function OnboardingPanel({ call }) {
  const [info, setInfo] = React.useState(null)
  const run = async () => { try { const [h, l, f, pf] = await Promise.all([call('api/dsh-mind/diagnostics', { op: 'hostCaps' }), call('api/dsh-mind/diagnostics', { op: 'llmInfo' }), call('api/dsh-mind/diagnostics', { op: 'features' }), call('api/dsh-mind/diagnostics', { op: 'profiles' })]); setInfo({ host: h, llm: l, features: f, profiles: pf }) } catch (e) { setInfo({ error: String(e.message ?? e) }) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-onboarding': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '宿主与模型路由自检'),
    h('div', { style: S.hint }, '只检查宿主能力、模型路由和功能开关；模型/依赖安装统一看能力中心。'),
    h('button', { style: S.primary, onClick: run, marginTop: 6 }, '运行自检'),
    info ? h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 10, marginTop: 6 } }, JSON.stringify(info, null, 2).slice(0, 4000)) : null)
}

function RelationshipPanel({ call, id }) {
  const [stages, setStages] = React.useState([])
  const [tips, setTips] = React.useState([])
  const load = async () => { try { const [a, b] = await Promise.all([call('api/dsh-mind/cards', { op: 'relationshipStages', id }), call('api/dsh-mind/cards', { op: 'repairTips', id })]); setStages(a.items ?? []); setTips(b.items ?? []) } catch { setStages([]) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-relationship': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '关系阶段与修复'),
    h('button', { style: S.ghost, onClick: load }, '加载关系'),
    stages.map((x) => h('div', { key: x.subject, style: { fontSize: 11, marginTop: 3 } }, String(x.subject ?? '') + ' · ' + x.stage + ' · ' + x.strength)),
    tips.slice(0, 3).map((x, i) => h('div', { key: i, style: { ...S.card, padding: '3px 6px', marginTop: 3, fontSize: 10 } }, String(x.text ?? ''))))
}

function AffectBodyPanel({ call, id, auto = false }) {
  const [d, setD] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'affectBody', id }); setD(r.ok ? r : null); setMsg(r.ok ? '' : (r.error ?? '读取失败')) } catch (e) { setD(null); setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { if (auto) load() }, [id, auto])
  const bars = d && d.ten ? Object.entries(d.ten).slice(0, 10) : []
  const zh = { curious: '好奇', happy: '开心', worry: '担心', sad: '难过', bored: '闷', spent: '累', sour: '吃醋', angry: '生气', surprise: '惊讶', stress: '压力' }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-affect-body': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '十类情绪与关系状态'),
    h('div', { style: S.hint }, '展示层，只影响语气/主动，不影响事实与权限。'),
    h('div', { style: { ...S.row, gap: 4, marginTop: 6 } }, h('button', { style: S.ghost, onClick: load }, '读取状态'), h('button', { style: S.ghost, onClick: load }, '刷新')),
    msg ? h('div', { style: S.hint }, msg) : null,
    d ? h('div', { style: { marginTop: 6 } },
      h('div', { style: { fontSize: 11, fontWeight: 600, marginBottom: 3 } }, '情绪'),
      bars.map(([k, v]) => h('div', { key: k, style: { marginBottom: 2 } },
        h('div', { style: { ...S.row, justifyContent: 'space-between', fontSize: 10 } }, h('span', null, zh[k] ?? k), h('span', { style: { color: C.dim } }, Math.round(Number(v) || 0))),
        h('div', { style: { height: 4, background: C.bg3, borderRadius: 2 } }, h('div', { style: { width: Math.max(0, Math.min(100, Number(v) || 0)) + '%', height: 4, background: C.accent, borderRadius: 2 } })))),
      d.trustText ? h('div', { style: { ...S.hint, marginTop: 4 } }, d.trustText) : null,
      d.accountsText ? h('div', { style: S.hint }, d.accountsText) : null,
      d.innerText ? h('div', { style: S.hint }, d.innerText) : null,
      d.comboText ? h('div', { style: S.hint }, d.comboText) : null,
      d.conflictText ? h('div', { style: { ...S.hint, color: C.warn } }, d.conflictText) : null
    ) : null)
}

function PersonaPackPanel({ call }) {
  const [text, setText] = React.useState('')
  const [msg, setMsg] = React.useState('')
  const exp = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'exportBundle' }); if (r.ok) { setText(JSON.stringify(r.bundle)); setMsg('已导出，可复制保存') } else setMsg('失败：' + (r.error ?? '未知')) } catch (e) { setMsg(String(e.message ?? e)) } }
  const imp = async () => { try { const bundle = JSON.parse(text); const r = await call('api/dsh-mind/diagnostics', { op: 'importBundle', bundle }); setMsg(r.ok ? '已导入' : '失败：' + (r.error ?? '未知')) } catch (e) { setMsg('JSON 无效：' + String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-persona-pack': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '人格包/数据包'),
    h('div', { style: S.hint }, '导出当前卡库数据包；导入前请先备份。'),
    h('div', { style: { display: 'flex', gap: 4, marginTop: 6 } }, h('button', { style: S.ghost, onClick: exp }, '导出'), h('button', { style: S.primary, onClick: imp, disabled: !text.trim() }, '导入')),
    h('textarea', { value: text, onChange: (e) => setText(e.target.value), style: { width: '100%', minHeight: 60, marginTop: 6, fontSize: 10 }, placeholder: '数据包 JSON' }),
    multi ? h('div', { style: { ...S.card, marginTop: 5, padding: 6 } },
      h('div', { style: { fontSize: 11, fontWeight: 600 } }, '多轮 SMR ' + (multi.pass ?? 0) + '/' + (multi.total ?? 0) + ' · ' + (multi.model ?? '') + ' → ' + (multi.judgeModel ?? '')),
      (multi.rows ?? []).map((x) => h('div', { key: x.id, style: { fontSize: 10, marginTop: 2, color: x.score?.ok ? C.dim : C.danger } }, x.id + ' · ' + (x.judged?.score ?? '?') + '/4 · ' + (x.judged?.reason ?? x.score?.reasons?.join(','))))) : null,
    smr ? h('div', { style: { ...S.card, marginTop: 5, padding: 6 } },
      h('div', { style: { fontSize: 11, fontWeight: 600 } }, '真实模型 ' + (smr.provider ?? '') + '/' + (smr.model ?? '') + ' · ' + (smr.pass ?? 0) + '/' + (smr.total ?? 0)),
      (smr.rows ?? []).map((x) => h('div', { key: x.id, style: { fontSize: 10, marginTop: 3, color: x.score?.ok ? C.dim : C.danger } }, x.id + ' · ' + x.reply + (x.judged ? ' · ' + (x.judged.score ?? '?') + '/4 ' + (x.judged.reason ?? '') : (x.score?.ok ? '' : ' · ' + (x.score?.reasons ?? []).join(','))))) ) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function NoticePanel({ call }) {
  const [items, setItems] = React.useState([])
  const load = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'notices' }); setItems(r.items ?? r.notices ?? []) } catch { setItems([]) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-notices': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '通知中心'),
    h('button', { style: S.ghost, onClick: load }, '刷新通知'),
    items.slice(0, 8).map((x, i) => h('div', { key: i, style: { fontSize: 10, marginTop: 3 } }, String(x.text ?? x.title ?? x.kind ?? '').slice(0, 140))))
}

function ScheduledTasksPanel({ call, id }) {
  const [title, setTitle] = React.useState('')
  const [due, setDue] = React.useState('')
  const [items, setItems] = React.useState([])
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'scheduleTaskList', id }); setItems(r.items ?? []) } catch { setItems([]) } }
  const add = async () => { if (!title.trim()) return; try { await call('api/dsh-mind/cards', { op: 'scheduleTaskAdd', id, title, dueAt: due || null }); setTitle(''); setDue(''); await load() } catch { /* ignore */ } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-scheduled': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '定时任务'),
    h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
      h('input', { value: title, onChange: (e) => setTitle(e.target.value), placeholder: '任务', style: { flex: 1, padding: '4px 6px' } }),
      h('input', { value: due, onChange: (e) => setDue(e.target.value), placeholder: 'ISO 时间', style: { width: 150, padding: '4px 6px' } }),
      h('button', { style: S.primary, onClick: add }, '添加'),
      h('button', { style: S.ghost, onClick: load }, '刷新')),
    items.slice(0, 8).map((x) => h('div', { key: x.id, style: { fontSize: 10, marginTop: 3 } }, String(x.title ?? '') + ' · ' + String(x.status ?? '') + (x.due_at ? ' · ' + x.due_at : ''))))
}

function BackupDiagPanel({ call }) {
  const [msg, setMsg] = React.useState('')
  const verify = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'backupVerify' }); setMsg(JSON.stringify(r).slice(0, 500)) } catch (e) { setMsg(String(e.message ?? e)) } }
  const diag = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'diagPack' }); setMsg(JSON.stringify(r).slice(0, 500)) } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-backup-diag': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '备份与诊断'),
    h('div', { style: { display: 'flex', gap: 4 } }, h('button', { style: S.ghost, onClick: verify }, '校验备份'), h('button', { style: S.ghost, onClick: diag }, '导出诊断')),
    msg ? h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 9, marginTop: 4 } }, msg) : null)
}

function CardContextPanel({ call, id }) {
  const [section, setSection] = React.useState('world')
  const [data, setData] = React.useState(null)
  const [q, setQ] = React.useState('')
  const load = async (s = section) => { try { setSection(s); const r = await call('api/dsh-mind/cards', { op: 'cardContext', id, section: s }); setData(r.ok ? r : null) } catch { setData(null) } }
  const search = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'cardContextSearch', id, query: q }); setData(r.ok ? r : null) } catch { setData(null) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-card-context': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '卡片资料'),
    h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } }, ['world', 'routine', 'goals', 'fears', 'boundaries'].map((s) => h('button', { key: s, style: { ...S.ghost, fontSize: 10 }, onClick: () => load(s) }, ({ world: '世界', routine: '作息', goals: '目标', fears: '恐惧', boundaries: '底线' })[s]))),
    h('div', { style: { display: 'flex', gap: 4, marginTop: 4 } }, h('input', { value: q, onChange: (e) => setQ(e.target.value), placeholder: '查世界/作息/目标', style: { flex: 1, padding: '4px 6px' } }), h('button', { style: S.ghost, onClick: search, disabled: !q.trim() }, '查')),
    data ? h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 10, marginTop: 4 } }, JSON.stringify(data, null, 2).slice(0, 2500)) : null)
}


function ChannelReviewPanel({ call }) {
  const [items, setItems] = React.useState([])
  const [msg, setMsg] = React.useState('')
  const load = async () => {
    setMsg('')
    try {
      const [p, a] = await Promise.all([
        call('api/dsh-mind/channels', { op: 'reviewList', status: 'pending', limit: 20 }),
        call('api/dsh-mind/channels', { op: 'reviewList', status: 'approved', limit: 20 }),
      ])
      setItems([...(p.items ?? []), ...(a.items ?? [])])
      const err = p.ok && a.ok ? '' : (p.error ?? a.error ?? '加载失败')
      setMsg(/返回 400|empty body|空正文/i.test(String(err)) ? '' : err)
    } catch (e) { const s = String(e.message ?? e); setMsg(/400|empty body/i.test(s) ? '' : s) }
  }
  React.useEffect(() => { load() }, [])
  const decide = async (id, status) => {
    try { const r = await call('api/dsh-mind/channels', { op: 'reviewDecide', id, status }); if (!r.ok) throw new Error(r.error ?? '失败'); await load() } catch (e) { setMsg(String(e.message ?? e)) }
  }
  const send = async (id) => {
    try { const r = await call('api/dsh-mind/channels', { op: 'reviewSend', id }); setMsg(r.ok ? '已发送' : (r.error ?? '发送失败')); await load() } catch (e) { setMsg(String(e.message ?? e)) }
  }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-channel-review': '1' },
    h('div', { style: S.row }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '外发审核'), h('button', { style: S.ghost, onClick: load }, '刷新')),
    h('div', { style: S.hint }, '所有频道先草稿；通过后才发送；内容带 AI 标注。'),
    items.length
      ? items.map((x) => h('div', { key: x.id, style: { borderTop: '1px solid ' + C.border, paddingTop: 4, marginTop: 4 } },
          h('div', { style: S.hint }, x.channel + ' · ' + (x.conversation_id || '') + ' · ' + String(x.created_at).slice(0, 16) + ' · ' + x.status),
          h('div', { style: { fontSize: 11, whiteSpace: 'pre-wrap' } }, String(x.text || '').slice(0, 500)),
          h('div', { style: { ...S.row, gap: 4, marginTop: 3 } },
            x.status === 'pending'
              ? h('button', { style: S.ghost, onClick: () => decide(x.id, 'approved') }, '通过')
              : h('button', { style: S.ghost, onClick: () => send(x.id) }, '发送'),
            x.status === 'pending'
              ? h('button', { style: S.ghost, onClick: () => decide(x.id, 'rejected') }, '拒绝')
              : null)))
      : h('div', { style: S.hint }, '暂无待审核'),
    msg ? h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('span', { style: { ...S.hint, color: C.warn } }, msg), h('button', { style: S.ghost, onClick: load }, '重试')) : null)
}

function StyleFeedbackPanel({ call, id }) {
  const [msg, setMsg] = React.useState('')
  const send = async (label) => { try { const r = await call('api/dsh-mind/cards', { op: 'styleFeedback', id, label }); setMsg(r.ok ? '已记下风格反馈' : (r.error ?? '失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-style-feedback': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '风格反馈'),
    h('div', { style: { ...S.row, gap: 4, flexWrap: 'wrap' } },
      [['too_service', '太客服'], ['too_long', '短一点'], ['too_many_lists', '别列清单'], ['like', '像你']].map(([k, label]) => h('button', { key: k, style: S.ghost, onClick: () => send(k) }, label))),
    msg ? h('div', { style: S.hint }, msg) : null)
}

function StyleProfilePanel({ call, id }) {
  const [p, setP] = React.useState(null)
  const [knobs, setKnobs] = React.useState(null)
  const [sources, setSources] = React.useState([])
  const [refs, setRefs] = React.useState([])
  const [evo, setEvo] = React.useState(null)
  const [evoKnob, setEvoKnob] = React.useState('talkative')
  const [msg, setMsg] = React.useState('')
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleProfile', id }); setP(r.profile ?? null); setKnobs(r.profile?.knobs ?? null) } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [])
  const learn = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleLearn', id }); setMsg(r.ok ? '已从她的回复学习' : (r.reason ?? '学习失败')); await load() } catch (e) { setMsg(String(e.message ?? e)) } }
  const saveKnobs = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleKnobsSet', id, knobs }); setMsg(r.ok ? '旋钮已保存' : (r.reason ?? '保存失败')); if (r.profile) setP(r.profile) } catch (e) { setMsg(String(e.message ?? e)) } }
  const labels = { abstract: '抽象', sharp: '毒舌', gentle: '温柔', talkative: '话痨', imageBias: '发图' }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-style-profile': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '风格画像'),
    p ? h('div', { style: S.hint }, '样本 ' + p.samples + ' · 句长 ' + p.avgChars + ' · 问句 ' + Math.round((p.questionRate || 0) * 100) + '% · 语气词 ' + Math.round((p.particleRate || 0) * 100) + '%') : h('div', { style: S.hint }, '暂无画像'),
    p?.voice ? h('div', { style: S.hint }, '声音：句长约 ' + p.voice.avgLen + ' 字 · 高频词 ' + (p.voice.topPhrases?.slice(0, 3).join(' / ') || '—') + ' · 语气词 ' + (p.voice.particles?.slice(0, 4).join(' / ') || '—')) : null,
    knobs ? h('div', { style: { marginTop: 6 } }, Object.keys(labels).map((k) => h('div', { key: k, style: { ...S.row, gap: 6, marginBottom: 2 } },
      h('span', { style: { ...S.hint, width: 42 } }, labels[k]),
      h('input', { type: 'range', min: 0, max: 10, value: Number(knobs[k] ?? 0), onChange: (e) => setKnobs({ ...knobs, [k]: Number(e.target.value) }), style: { flex: 1 } }),
      h('span', { style: { ...S.hint, width: 18 } }, String(Number(knobs[k] ?? 0)))))) : null,
    h('div', { style: { ...S.row, gap: 4, marginTop: 4, flexWrap: 'wrap' } }, h('button', { style: S.ghost, onClick: learn }, '从她的回复学习'), h('button', { style: S.ghost, onClick: saveKnobs, disabled: !knobs }, '保存旋钮'), h('button', { style: S.ghost, onClick: load }, '刷新')),
    sources.length ? h('div', { style: S.hint }, '风格库：' + sources.slice(0, 4).map((x) => x.source + ' ' + x.count).join(' · ')) : null,
    sources.length ? h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleRefs', id, source: sources[0].source, query: '', n: 3 }); setRefs(r.refs ?? []) } catch { /* ignore */ } } }, '看参考') : null,
    refs.length ? h('div', { style: S.hint }, refs.map((x) => x.text).join(' / ')) : null,
    h('div', { style: { ...S.row, gap: 4, marginTop: 4, flexWrap: 'wrap' } },
      h('select', { value: evoKnob, onChange: (e) => setEvoKnob(e.target.value), style: { ...S.input, width: 90 } }, Object.keys(labels).map((k) => h('option', { key: k, value: k }, labels[k]))),
      h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleEvolve', id, knob: evoKnob, step: 1 }); setMsg(r.ok ? '演化了' : (r.reason ?? '失败')); await load() } catch (e) { setMsg(String(e.message ?? e)) } } }, '演化 +1'),
      h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleDrift', id }); setMsg(r.ok ? ('漂移 ' + r.score + ' / ' + r.level) : (r.reason ?? '失败')) } catch (e) { setMsg(String(e.message ?? e)) } } }, '漂移'),
      h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleEvolutionPause', id, reason: '手动' }); setMsg(r.ok ? '已暂停演化' : '失败'); setEvo((x) => ({ ...(x ?? {}), ...r })) } catch (e) { setMsg(String(e.message ?? e)) } } }, evo?.paused ? '已暂停' : '暂停'),
      h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'styleEvolutionResume', id }); setMsg(r.ok ? '已恢复演化' : '失败'); setEvo((x) => ({ ...(x ?? {}), ...r })) } catch (e) { setMsg(String(e.message ?? e)) } } }, '恢复')),
    evo ? h('div', { style: S.hint }, '演化：' + (evo.paused ? '已暂停' : (evo.lastDate ? '今天已演化' : '今天可演化')) + (evo.log?.length ? ' · 记录 ' + evo.log.length : '')) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function BiliPanel({ call }) {
  const [bvid, setBvid] = React.useState('')
  const [query, setQuery] = React.useState('')
  const [results, setResults] = React.useState([])
  const [data, setData] = React.useState(null)
  const [text, setText] = React.useState('')
  const [msg, setMsg] = React.useState('')
  const search = async () => { try { const r = await call('api/dsh-mind/channels', { op: 'biliSearch', query, limit: 5 }); setResults(r.items ?? []); setMsg(r.ok ? '找到 ' + (r.items ?? []).length + ' 条' : (r.reason ?? '搜索失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  const read = async (kind) => { try { const r = await call('api/dsh-mind/channels', { op: 'read', channel: 'bili', request: { kind, url: bvid, limit: 10 } }); setData(r); setMsg(r.ok ? '' : (r.error ?? '读取失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  const login = async () => { try { const r = await call('api/dsh-mind/channels', { op: 'biliLoginStatus' }); setMsg(r.loggedIn ? ('已登录：' + (r.uname || '')) : ('未登录：' + (r.reason || ''))) } catch (e) { setMsg(String(e.message ?? e)) } }
  const reply = async () => { try { const r = await call('api/dsh-mind/channels', { op: 'biliReply', bvid, text }); setMsg(r.ok ? '已加入审核：' + r.id : (r.error ?? '失败')); setText('') } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-bili-panel': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, 'B站'),
    h('div', { style: S.hint }, '匿名只读：公开视频/评论不需要登录；不会发帖、回复、点赞。'),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '匿名搜索关键词', value: query, onChange: (e) => setQuery(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && query.trim()) search() } }), h('button', { style: S.ghost, onClick: search, disabled: !query.trim() }, '搜索')),
    results.length ? h('div', { style: { marginTop: 4 } }, results.map((x) => h('button', { key: x.tid, style: { ...S.ghost, display: 'block', width: '100%', textAlign: 'left', fontSize: 10 }, onClick: () => { setBvid(x.url); read('video') } }, (x.title ?? '').slice(0, 70)))) : null,
    h('div', { style: { ...S.row, gap: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '视频链接或 BV 号', value: bvid, onChange: (e) => setBvid(e.target.value) }), h('button', { style: S.ghost, onClick: () => read('video'), disabled: !bvid.trim() }, '看视频'), h('button', { style: S.ghost, onClick: () => read('comments'), disabled: !bvid.trim() }, '看留言'), h('button', { style: S.ghost, onClick: login }, '登录状态')),
    data ? h('div', { style: { fontSize: 10, marginTop: 4, maxHeight: 200, overflow: 'auto' } },
      data.video ? h('div', { style: { fontWeight: 600 } }, String(data.video.title ?? data.video.bvid ?? '')) : null,
      data.video?.owner?.name ? h('div', { style: S.hint }, 'UP：' + data.video.owner.name + ' · 播放 ' + (data.video.stats?.view ?? 0)) : null,
      data.text ? h('div', { style: { whiteSpace: 'pre-wrap' } }, String(data.text).slice(0, 1500)) : null,
      (data.items ?? []).slice(0, 6).map((x, i) => h('div', { key: i, style: S.hint }, '· ' + String(x.text ?? x.content ?? '').slice(0, 160))),
      !data.video && !data.text && !(data.items ?? []).length ? h('pre', { style: { whiteSpace: 'pre-wrap' } }, JSON.stringify(data).slice(0, 1200)) : null) : null,
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '回复内容（会先入审核，带 AI 标注）', value: text, onChange: (e) => setText(e.target.value) }), h('button', { style: S.ghost, onClick: reply, disabled: !text.trim() || !bvid.trim() }, '入审核')),
    msg ? h('div', { style: S.hint }, msg) : null)
}

function EmojiPanel({ call }) {
  const [s, setS] = React.useState(null)
  const [catalog, setCatalog] = React.useState([])
  const [packs, setPacks] = React.useState([])
  const [msg, setMsg] = React.useState('')
  const load = async () => {
    try {
      const r = await call('api/dsh-mind/cards', { op: 'emojiSettings' })
      setS(r.settings ?? null)
      setCatalog(r.catalog ?? [])
      const p = await call('api/dsh-mind/cards', { op: 'emojiPacks' })
      setPacks(p.items ?? [])
    } catch (e) { setMsg(String(e.message ?? e)) }
  }
  React.useEffect(() => { load() }, [])
  const save = async () => {
    try { const r = await call('api/dsh-mind/cards', { op: 'emojiSettingsSet', settings: s }); setMsg(r.ok ? '表情设置已保存' : '失败'); if (r.settings) setS(r.settings) } catch (e) { setMsg(String(e.message ?? e)) }
  }
  const upload = async (ev) => {
    try {
      const files = [...(ev.target.files ?? [])]
      const images = {}
      for (const f of files) {
        const key = String(f.name).replace(/\.png$/i, '')
        if (!key) continue
        images[key] = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f) })
      }
      const out = await call('api/dsh-mind/cards', { op: 'emojiPackSave', id: 'custom', name: '我的表情', images })
      setMsg(out.ok ? '已保存自定义包' : (out.reason ?? '失败'))
      await load()
    } catch (e) { setMsg(String(e.message ?? e)) }
  }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-emoji-panel': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '语义表情'),
    h('div', { style: S.hint }, '40 个稳定语义 key；图片包可换，协议不变。'),
    s ? h('div', { style: { ...S.row, gap: 4, marginTop: 4, flexWrap: 'wrap' } },
      h('select', { value: s.mode, onChange: (e) => setS({ ...s, mode: e.target.value }), style: { ...S.input, width: 100 } }, h('option', { value: 'off' }, '关闭'), h('option', { value: 'smart' }, '智能'), h('option', { value: 'high' }, '高频')),
      h('input', { type: 'number', min: 12, max: 64, value: s.size, onChange: (e) => setS({ ...s, size: Number(e.target.value) }), style: { ...S.input, width: 70 } }),
      h('select', { value: s.pack, onChange: (e) => setS({ ...s, pack: e.target.value }), style: { ...S.input, width: 110 } }, h('option', { value: 'deepseek' }, '内置'), packs.map((x) => h('option', { key: x.id, value: x.id }, x.name || x.id))),
      h('button', { style: S.ghost, onClick: save }, '保存')) : null,
    h('div', { style: { ...S.row, gap: 4, marginTop: 4, flexWrap: 'wrap' } },
      h('label', { style: { ...S.ghost, cursor: 'pointer' } }, '上传 PNG 包', h('input', { type: 'file', accept: 'image/png', multiple: true, style: { display: 'none' }, onChange: upload }))),
    catalog.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 } }, catalog.map((x) => h('span', { key: x.key, title: x.key, style: { fontSize: 18 } }, x.emoji))) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function MemePanel({ call }) {
  const [q, setQ] = React.useState('')
  const [r, setR] = React.useState(null)
  const [tone, setTone] = React.useState(0)
  const [msg, setMsg] = React.useState('')
  const search = async () => { try { const out = await call('api/dsh-mind/cards', { op: 'memeSearch', query: q }); setR(out); setMsg(out.ok ? '' : (out.reason ?? '没查到')) } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-meme-panel': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '梗百科'),
    h('div', { style: S.hint }, '只查本地词库；命中才注入，不把整库塞进上下文。'),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, value: q, placeholder: '梗 / 黑话 / 问法', onChange: (e) => setQ(e.target.value) }), h('button', { style: S.ghost, onClick: search, disabled: !q.trim() }, '查')),
    h('div', { style: { ...S.row, gap: 6, marginTop: 4 } }, h('span', { style: S.hint }, '串子尺度 ' + tone), h('input', { type: 'range', min: 0, max: 100, value: tone, onChange: (e) => setTone(Number(e.target.value)), style: { flex: 1 } }), h('button', { style: S.ghost, onClick: async () => { try { const x = await call('api/dsh-mind/cards', { op: 'memeSettingsSet', tone }); setMsg(x.ok ? '尺度已保存' : '失败') } catch (e) { setMsg(String(e.message ?? e)) } } }, '保存')),
    r?.item ? h('div', { style: { marginTop: 4 } }, h('div', { style: { fontWeight: 600 } }, r.item.title), r.item.tags ? h('div', { style: S.hint }, r.item.tags) : null, h('div', { style: { fontSize: 11, whiteSpace: 'pre-wrap' } }, String(r.item.usage ?? r.item.summary ?? '').slice(0, 600))) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function MemoryDigestPanel({ call }) {
  const [d, setD] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const load = async (rebuild = false) => { try { const r = await call('api/dsh-mind/cards', { op: 'memoryDigest', rebuild }); setD(r); setMsg(r.ok ? '' : '失败') } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load(false) }, [])
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-memory-digest': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '每日记忆摘要'),
    h('div', { style: S.hint }, '按天缓存，前缀稳定；跨天或手动重建才变。'),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('button', { style: S.ghost, onClick: () => load(false) }, '读取'), h('button', { style: S.ghost, onClick: () => load(true) }, '立即重建')),
    d?.text ? h('div', { style: { fontSize: 11, whiteSpace: 'pre-wrap', marginTop: 4 } }, d.text) : h('div', { style: S.hint }, '暂无摘要'),
    d ? h('div', { style: S.hint }, '条数 ' + (d.count ?? 0) + ' · ' + (d.cached ? '缓存' : '刚重建') + ' · ' + (d.at ?? '')) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function TiebaPanel({ call, id }) {
  const [forum, setForum] = React.useState('')
  const [tid, setTid] = React.useState('')
  const [replyText, setReplyText] = React.useState('')
  const [replyBusy, setReplyBusy] = React.useState(false)
  const [data, setData] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const report = async () => { try { const r = await call('api/dsh-mind/channels', { op: 'tiebaReport', forum, limit: 20 }); setData(r); setMsg(r.ok ? '日报已生成' : (r.reason ?? '失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  const login = async () => { try { const r = await call('api/dsh-mind/channels', { op: 'tiebaLogin' }); setMsg(r.ok ? '贴吧已登录' : ('贴吧未登录：' + (r.reason ?? r.error ?? '需要 BDUSS'))) } catch (e) { setMsg(String(e.message ?? e)) } }
  const thread = async () => { try { const r = await call('api/dsh-mind/channels', { op: 'tiebaThread', tid, limit: 20 }); setData(r); setMsg(r.ok ? '' : (r.error ?? '读取失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  const reply = async () => { if (!replyText.trim() || replyBusy) return; setReplyBusy(true); try { const r = await call('api/dsh-mind/cards', { op: 'outingPost', id, forum: data?.forum?.name ?? forum, tid: data?.tid ?? tid, content: replyText.trim() }); setMsg(r.ok ? '已提交回帖' : ('回帖失败：' + (r.error ?? r.reason ?? '未知'))); if (r.ok) setReplyText('') } catch (e) { setMsg(String(e.message ?? e)) } finally { setReplyBusy(false) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-tieba-panel': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '贴吧'),
    h('div', { style: S.hint }, '可读、可回帖。读楼层需要 BDUSS；回帖需在「外出」开启发言并关闭审核。'),
    h('div', { style: { ...S.row, gap: 4 } }, h('input', { style: { ...S.input, flex: 1 }, value: forum, placeholder: '吧名', onChange: (e) => setForum(e.target.value) }), h('button', { style: S.ghost, onClick: report, disabled: !forum.trim() }, '日报')),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, value: tid, placeholder: '帖子链接或 tid', onChange: (e) => setTid(e.target.value) }), h('button', { style: S.ghost, onClick: thread, disabled: !tid.trim() }, '读楼层'), h('button', { style: S.ghost, onClick: login }, '登录状态')),
    data?.threads ? h('div', { style: { fontSize: 10, marginTop: 4 } }, data.threads.slice(0, 6).map((x) => h('div', { key: x.tid }, String(x.title).slice(0, 60) + ' · ' + (x.replies ?? 0)))) : null,
    (data?.posts ?? []).length ? h('div', { style: { marginTop: 4 } }, data.posts.slice(0, 5).map((p, i) => h('div', { key: p.id ?? i, style: { fontSize: 10, color: C.dim, borderTop: '1px solid ' + C.border, paddingTop: 3 } }, String(p.author ?? p.user?.name ?? '') + '：' + String(p.content ?? p.text ?? '').slice(0, 160)))) : null,
    data?.text ? h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 10, maxHeight: 180, overflow: 'auto' } }, data.text.slice(0, 2000)) : null,
    (data?.posts ?? []).length || data?.tid ? h('div', { style: { marginTop: 6 } },
      h('textarea', { style: { ...S.input, width: '100%', minHeight: 60 }, 'aria-label': '回帖内容', placeholder: '回帖内容（会走语气检查/限频）', value: replyText, onChange: (e) => setReplyText(e.target.value) }),
      h('div', { style: { ...S.row, gap: 4, marginTop: 3 } }, h('span', { style: S.hint }, replyText.length + ' 字'), h('button', { style: S.primary, onClick: reply, disabled: replyBusy || !replyText.trim() }, replyBusy ? '提交中…' : '回帖'))) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function DouyinPanel({ call }) {
  const [url, setUrl] = React.useState('')
  const [text, setText] = React.useState('')
  const [msg, setMsg] = React.useState('')
  const draft = async () => { try { const r = await call('api/dsh-mind/channels', { op: 'douyinDraft', url, text }); setMsg(r.ok ? '已加入审核：' + r.id : (r.error ?? '失败')); setText('') } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-douyin-panel': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '抖音'),
    h('div', { style: S.hint }, '只读 + 草稿 + 审核；不默认点赞/发视频。'),
    h('div', { style: { ...S.row, gap: 4 } }, h('input', { style: { ...S.input, flex: 1 }, value: url, placeholder: '视频链接 / 视频 ID', onChange: (e) => setUrl(e.target.value) })),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, value: text, placeholder: '评论/回复草稿（会先入审核）', onChange: (e) => setText(e.target.value) }), h('button', { style: S.ghost, onClick: draft, disabled: !text.trim() }, '入审核')),
    msg ? h('div', { style: S.hint }, msg) : null)
}

function WakeCheckPanel({ call }) {
  const [d, setD] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const run = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'wakeCheck' }); setD(r); setMsg('') } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-wake-check': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '醒来自检'),
    h('div', { style: S.hint }, '人格 / 昨天 / 承诺 / 备份；只读，不改任何东西。'),
    h('button', { style: S.ghost, onClick: run, marginTop: 4 }, '运行自检'),
    d?.text ? h('pre', { style: { fontSize: 11, whiteSpace: 'pre-wrap', marginTop: 4 } }, d.text) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function ActionLogPanel({ call }) {
  const [items, setItems] = React.useState([])
  const [note, setNote] = React.useState('')
  const [msg, setMsg] = React.useState('')
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'actionLog', limit: 12 }); setItems(r.items ?? []) } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [])
  const add = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'actionLogAdd', kind: 'note', note, target: '', rollback: '' }); setMsg(r.ok ? '已记一行' : '失败'); setNote(''); await load() } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-action-log': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '改动流水'),
    h('div', { style: S.hint }, '一行一件事；只追加，不改历史。'),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, value: note, placeholder: '做了什么 / 为什么 / 怎么退', onChange: (e) => setNote(e.target.value) }), h('button', { style: S.ghost, onClick: add, disabled: !note.trim() }, '记一行')),
    items.length ? items.map((x) => h('div', { key: x.id, style: { ...S.hint, marginTop: 3 } }, String(x.at).slice(0, 16).replace('T', ' ') + ' · ' + (x.kind ?? '') + ' · ' + String(x.note ?? x.target ?? '').slice(0, 120))) : h('div', { style: S.hint }, '暂无记录'),
    msg ? h('div', { style: S.hint }, msg) : null)
}

function FavoritesPanel({ call }) {
  const [items, setItems] = React.useState([])
  const [title, setTitle] = React.useState('')
  const [msg, setMsg] = React.useState('')
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'favorites' }); setItems(r.items ?? []) } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [])
  const add = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'favoriteAdd', kind: 'thing', title }); setMsg(r.ok ? '留下了' : '失败'); setTitle(''); await load() } catch (e) { setMsg(String(e.message ?? e)) } }
  const del = async (id) => { try { await call('api/dsh-mind/cards', { op: 'favoriteRemove', id }); await load() } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-favorites': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '收藏'),
    h('div', { style: S.hint }, '只问“我喜欢”，不问“有没有用”。'),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, value: title, placeholder: '一件喜欢的东西', onChange: (e) => setTitle(e.target.value) }), h('button', { style: S.ghost, onClick: add, disabled: !title.trim() }, '留下')),
    items.length ? items.map((x) => h('div', { key: x.id, style: { ...S.row, marginTop: 3 } }, h('span', { style: { flex: 1, fontSize: 12 } }, String(x.title ?? x.url ?? '')), h('button', { style: S.linkBtn, onClick: () => del(x.id) }, '移出'))) : h('div', { style: S.hint }, '空着也很好。'),
    msg ? h('div', { style: S.hint }, msg) : null)
}

function ArchivePanel({ call }) {
  const [stats, setStats] = React.useState([])
  const [rows, setRows] = React.useState([])
  const [day, setDay] = React.useState('')
  const [sessions, setSessions] = React.useState([])
  const [sessionRows, setSessionRows] = React.useState([])
  const [deleted, setDeleted] = React.useState([])
  const [keepDays, setKeepDays] = React.useState(30)
  const [capacity, setCapacity] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveStats', days: 7 }); setStats(r.items ?? []); const d = await call('api/dsh-mind/cards', { op: 'archiveDeleted' }); setDeleted(d.items ?? []); const p = await call('api/dsh-mind/cards', { op: 'archiveRetention' }); if (p.ok) setKeepDays(p.keepDays ?? 30); const hh = await call('api/dsh-mind/cards', { op: 'archiveHealth' }); setCapacity(hh.health?.capacity ? { ...hh.health.capacity, historicalSegments: hh.health.features?.historicalSegments } : null); setMsg('') } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [])
  const open = async (d) => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveDay', day: d }); setRows(r.items ?? []); setDay(d); setSessionRows([]) } catch (e) { setMsg(String(e.message ?? e)) } }
  const openSessions = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveSessions', days: 14 }); setSessions(r.items ?? []) } catch (e) { setMsg(String(e.message ?? e)) } }
  const openSession = async (id) => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveSession', sessionId: id, days: 14 }); setSessionRows(r.items ?? []); setDay('') } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-archive': '1' },
    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '原话归档'),
    h('div', { style: S.hint }, 'L0 原始日志：按天加密追加；这里只读，不改写。'),
    deleted.length ? h('div', { style: S.hint }, '已删除 ' + deleted.length + ' 天（门牌会显示找不到原话）') : null,
    h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveGenerate', day: day || new Date().toISOString().slice(0, 10) }); setMsg(r.ok ? '已生成 L1 视图' : '生成失败') } catch (e) { setMsg(String(e.message ?? e)) } } }, '生成当日视图'),
    h('button', { style: S.ghost, onClick: openSessions }, '按会话'),
    h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveHealth' }); const hh = r.health; setMsg(hh?.ok ? 'L0 健康：通过' : 'L0 体检发现 ' + (hh?.issues?.length ?? 0) + ' 项问题') } catch (e) { setMsg(String(e.message ?? e)) } } }, '体检'),
    h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveRebuildFts' }); setMsg(r.ok ? 'FTS 已重建' : 'FTS 重建失败') } catch (e) { setMsg(String(e.message ?? e)) } } }, '重建FTS'),
    h('input', { style: { ...S.input, width: 64 }, type: 'number', min: 1, max: 3650, value: keepDays, onChange: (e) => setKeepDays(Number(e.target.value) || 30), 'aria-label': '归档保留天数' }),
    h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveRetentionSet', keepDays }); setMsg(r.ok ? '保留天数已保存' : '保存失败') } catch (e) { setMsg(String(e.message ?? e)) } } }, '存保留'),
    h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archivePlan', keepDays }); setMsg('超过 30 天：' + (r.items ?? []).filter((x) => x.old).length + ' 天') } catch (e) { setMsg(String(e.message ?? e)) } } }, '保留计划'),
    h('button', { style: S.dangerBtn, onClick: async () => { if (typeof window !== 'undefined' && typeof window['confirm'] === 'function' && !window['confirm']('删除 30 天前的 L0 归档与视图？不可恢复。')) return; try { const r = await call('api/dsh-mind/cards', { op: 'archiveTrim', keepDays, confirm: 'DELETE' }); setMsg(r.ok ? '已删除 ' + (r.removed ?? []).length + ' 天' : '删除失败'); await load() } catch (e) { setMsg(String(e.message ?? e)) } } }, '删除 30 天前'),
    stats.length ? stats.slice(0, 7).map((s) => h('button', { key: s.day, style: { ...S.ghost, display: 'block', width: '100%', textAlign: 'left', marginTop: 3 }, onClick: () => open(s.day) }, s.day + ' · ' + s.count + ' 条 · ' + s.chars + ' 字')) : h('div', { style: S.hint }, '暂无归档。'),
    sessions.length ? h('div', { style: { marginTop: 6 } }, sessions.slice(0, 8).map((s) => h('button', { key: s.id, style: { ...S.ghost, display: 'block', width: '100%', textAlign: 'left' }, onClick: () => openSession(s.id) }, String(s.id).slice(0, 24) + ' · ' + s.count + ' 条'))) : null,
    sessionRows.length ? h('div', { style: { marginTop: 6 } }, sessionRows.slice(0, 80).map((r, i) => h('div', { key: r.id ?? i, style: { ...S.hint, marginTop: 2 } }, String(r.at).slice(11, 16) + ' ' + (r.role === 'assistant' ? '她' : '你') + '：' + String(r.text ?? '').slice(0, 200)))) : null,
    day ? h('div', { style: { marginTop: 6 } }, h('div', { style: S.hint }, day), rows.slice(0, 50).map((r, i) => h('div', { key: r.id ?? i, style: { ...S.hint, marginTop: 2 } }, String(r.at).slice(11, 16) + ' ' + (r.role === 'assistant' ? '她' : '你') + '：' + String(r.text ?? '').slice(0, 200)))) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}
function DoorLookup({ call }) {
  const [ref, setRef] = React.useState('')
  const [rows, setRows] = React.useState([])
  const [msg, setMsg] = React.useState('')
  const find = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveFind', sourceRef: ref.trim() }); setRows(r.items ?? []); setMsg((r.items ?? []).length ? '' : '没有找到，可能已删或未同步') } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-door-lookup': '1' },
    h('div', { style: S.row }, h('input', { style: { ...S.input, flex: 1 }, placeholder: 'arc:... 或 session:...', value: ref, onChange: (e) => setRef(e.target.value) }), h('button', { style: S.ghost, onClick: find }, '回原话')),
    rows.slice(0, 5).map((x, i) => h('div', { key: x.id ?? i, style: S.hint }, (x.deleted ? '［已删除］' : '') + String(x.text ?? '').slice(0, 160))),
    msg ? h('div', { style: S.hint }, msg) : null)
}

function ArchiveUnifiedPanel({ call, sessionId }) {
  return h('div', { 'data-archive-unified': '1' },
    h(ArchivePanel, { call }),
    h(DoorLookup, { call }),
    h(SegmentsPanel, { call, sessionId }))
}

function SegmentsPanel({ call, sessionId }) {
  const [items, setItems] = React.useState([])
  const [detail, setDetail] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const load = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'segmentsList', sessionId: sessionId || '', limit: 50 }); setItems(r.items ?? []); setMsg('') } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [sessionId])
  const build = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'segmentBuild', sessionId: sessionId || '' }); setMsg(r.ok ? '已切 ' + (r.created ?? 0) + ' 段' : '切段失败'); await load() } catch (e) { setMsg(String(e.message ?? e)) } }
  const open = async (seg) => { try { const one = await call('api/dsh-mind/cards', { op: 'segmentGet', id: seg.id }); const s = one.item; const a = s ? await call('api/dsh-mind/cards', { op: 'archiveFind', sourceRef: s.start_ref }) : null; const b = s ? await call('api/dsh-mind/cards', { op: 'archiveFind', sourceRef: s.end_ref }) : null; setDetail({ seg: s, start: a?.items?.[0] ?? null, end: b?.items?.[0] ?? null }) } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginBottom: 6 }, 'data-segments': '1' },
    h('div', { style: { ...S.row } }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '片段'), h('button', { style: S.ghost, onClick: build }, '切段'), h('button', { style: S.ghost, onClick: load }, '刷新')),
    h('div', { style: S.hint }, '按会话 + 20 分钟间隔 + 200 条/2 小时上限；只定位，不总结。'),
    items.length ? items.slice(0, 12).map((x) => h('button', { key: x.id, style: { ...S.ghost, display: 'block', width: '100%', textAlign: 'left', marginTop: 3, fontSize: 10 }, onClick: () => open(x) }, String(x.day ?? '') + ' · ' + String(x.session_id ?? '').slice(0, 16) + ' · ' + String(x.start_ref ?? '').slice(0, 18) + ' → ' + String(x.end_ref ?? '').slice(0, 18))) : h('div', { style: S.hint }, '暂无片段。'),
    detail ? h('div', { style: { marginTop: 6 } }, h('div', { style: S.hint }, '开始：' + String(detail.start?.text ?? '—').slice(0, 160)), h('div', { style: S.hint }, '结束：' + String(detail.end?.text ?? '—').slice(0, 160))) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}
function RelationGraphView({ nodes = [], edges = [], selected = '', zoom = 1, pan = { x: 0, y: 0 }, kindFilter = 'all', focusNode = 0, onFocusNode, pinchRef, onSelect, onZoom, onPan, onPanStart, onPanEnd, onKindFilter, onCopy, onRollback, onReload, onOpenRelations }) {
  const activeFocus = Math.max(0, Math.min(Number(focusNode) || 0, Math.max(0, nodes.length - 1)))
  const others = nodes.filter((n) => n.id !== 'self')
  const kinds = [...new Set(edges.map((e) => String(e.kind ?? 'friend')))]
  const visibleEdges = edges.filter((e) => kindFilter === 'all' || String(e.kind ?? 'friend') === kindFilter)
  const visibleIds = new Set(['self'])
  for (const e of visibleEdges) { visibleIds.add(String(e.from)); visibleIds.add(String(e.to)) }
  const pos = {}
  pos.self = { x: 160, y: 138 }
  others.forEach((n, i) => {
    const a = (Math.PI * 2 * i) / Math.max(1, others.length) - Math.PI / 2
    pos[n.id] = { x: 160 + Math.cos(a) * 104, y: 138 + Math.sin(a) * 98 }
  })
  const visibleNodes = nodes.filter((n) => pos[n.id] && visibleIds.has(n.id))
  const sel = nodes.find((n) => n.id === selected) ?? null
  const selEdges = sel ? edges.filter((e) => e.from === sel.id || e.to === sel.id) : []
  const labelOf = (id) => nodes.find((n) => n.id === id)?.label ?? id
  return h('div', { 'data-relation-graph': '1' },
    h('div', { style: { ...S.row, flexWrap: 'wrap', marginBottom: SPACE.xs } },
      h('span', { style: { ...S.hint, marginRight: 4 } }, '缩放'),
      h('button', { style: S.linkBtn, onClick: () => onZoom?.(Math.min(2.4, Number(zoom) + 0.2)) }, '放大'),
      h('button', { style: S.linkBtn, onClick: () => onZoom?.(Math.max(0.6, Number(zoom) - 0.2)) }, '缩小'),
      h('button', { style: S.linkBtn, onClick: () => { onZoom?.(1); onPan?.({ x: 0, y: 0 }) } }, '重置'),
      h('span', { style: { ...S.hint, marginLeft: 6 } }, `${Math.round(Number(zoom) * 100)}%`),
      h('div', { style: { flex: 1 } }),
      h('button', { style: S.linkBtn, onClick: onReload }, '刷新关系网')),
    h('div', { style: { ...S.row, flexWrap: 'wrap', marginBottom: SPACE.xs }, role: 'group', 'aria-label': '按关系类型过滤' },
      h('button', { style: S.tab(kindFilter === 'all'), 'aria-pressed': kindFilter === 'all', 'data-kind-chip': 'all', onClick: () => onKindFilter?.('all') }, '全部'),
      kinds.map((k) => h('button', { key: k, style: S.tab(kindFilter === k), 'aria-pressed': kindFilter === k, 'data-kind-chip': k, onClick: () => onKindFilter?.(k) }, `${RELATION_KIND_LABEL[k] ?? k}（${edges.filter((e) => String(e.kind ?? 'friend') === k).length}）`))),
    nodes.length < 2
      ? EmptyState({ icon: 'relation', title: '关系网还是空的', hint: '去「关系」页加一条关系，这里就会出现连线。', action: h('button', { style: S.ghost, onClick: onOpenRelations }, '去加关系') })
      : h('div', null,
        h('svg', {
          className: 'dsh-mind-graph',
          viewBox: '0 0 320 280',
          role: 'img',
          'aria-label': '关系网，可缩放与选择节点',
          'data-graph-zoom': Number(zoom).toFixed(2),
          onPointerDown: (ev) => onPanStart?.(ev),
          onPointerMove: (ev) => onPan?.(ev),
          onPointerUp: () => onPanEnd?.(),
          onPointerLeave: () => onPanEnd?.(),
          onTouchStart: (ev) => {
            const t = ev?.touches ?? []
            if (t.length >= 2) {
              if (!pinchRef) return
              pinchRef.current = { d: Math.hypot((Number(t[1].clientX) || 0) - (Number(t[0].clientX) || 0), (Number(t[1].clientY) || 0) - (Number(t[0].clientY) || 0)), zoom: Number(zoom) }
              return
            }
            onPanStart?.(ev)
          },
          onTouchMove: (ev) => {
            const t = ev?.touches ?? []
            const start = pinchRef?.current
            if (start && t.length >= 2) {
              const d = Math.hypot((Number(t[1].clientX) || 0) - (Number(t[0].clientX) || 0), (Number(t[1].clientY) || 0) - (Number(t[0].clientY) || 0))
              if (start.d > 0 && d > 0) onZoom?.(Math.max(0.6, Math.min(2.4, start.zoom * (d / start.d))))
              try { ev.preventDefault?.() } catch { /* ignore */ }
              return
            }
            onPan?.(ev)
          },
          onTouchEnd: () => { if (pinchRef) pinchRef.current = null; onPanEnd?.() },
          onWheel: (ev) => { if (ev?.preventDefault) ev.preventDefault(); onZoom?.(Math.max(0.6, Math.min(2.4, Number(zoom) + (Number(ev?.deltaY) > 0 ? -0.12 : 0.12)))) },
        },
          h('g', { transform: `translate(${160 + Number(pan?.x ?? 0)} ${138 + Number(pan?.y ?? 0)}) scale(${Number(zoom)}) translate(-160 -138)` },
            visibleEdges.map((e, i) => {
              const a = pos[e.from]
              const b = pos[e.to]
              if (!a || !b) return null
              const color = CHART_COLORS[Math.max(0, kinds.indexOf(String(e.kind ?? 'friend'))) % CHART_COLORS.length]
              return h('line', { key: 'e' + i, x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: color, strokeWidth: 1 + Number(e.strength ?? 0.5) * 3, opacity: e.from === selected || e.to === selected ? 1 : 0.55 })
            }),
            visibleNodes.map((n, nodeIndex) => {
              const p = pos[n.id]
              const isSelf = n.id === 'self'
              const isSel = n.id === selected
              return h('g', {
                key: n.id,
                role: 'button',
                tabIndex: nodeIndex === Math.min(activeFocus, visibleNodes.length - 1) ? 0 : -1,
                'data-node-id': n.id,
                'data-roving': 'graph',
                'data-roving-index': String(nodeIndex),
                'aria-label': '关系节点 ' + String(n.label ?? n.id),
                style: { cursor: 'pointer' },
                onClick: () => onSelect?.(n.id),
                onKeyDown: (ev) => {
                  if (ev?.key === 'Enter' || ev?.key === ' ') { onSelect?.(n.id); return }
                  roveKey('graph', nodeIndex, visibleNodes.length, (n) => onFocusNode?.(n))(ev)
                },
              },
                h('circle', { cx: p.x, cy: p.y, r: isSelf ? 20 : isSel ? 15 : 12, fill: isSelf ? C.accent : isSel ? C.accent : C.bg3, stroke: isSel ? C.accent : C.border, strokeWidth: isSel ? 2.5 : 1 }),
                h('text', { x: p.x, y: p.y + (isSelf ? 4 : 26), textAnchor: 'middle', fontSize: isSelf ? 10 : 9, fill: isSelf ? C.accent : C.dim }, String(n.label ?? '').slice(0, 8)))
            }))),
        sel
          ? h('div', { style: { ...S.card, marginTop: SPACE.xs }, 'data-graph-selected': sel.id },
            h('div', { style: { ...S.row } },
              h('div', { style: { flex: 1 } }, h('div', { style: { fontSize: TYPE.sm, fontWeight: 600 } }, String(sel.label ?? sel.id)), h('div', { style: S.hint }, `类型 ${sel.kind ?? 'person'} · 关系 ${selEdges.length} 条`)),
              h('button', { style: S.ghost, onClick: () => onCopy?.(sel, selEdges, labelOf) }, '复制关系摘要'),
              sel.id !== 'self' ? h('button', { style: S.ghost, onClick: () => onRollback?.(sel.id) }, '回滚该关系的自动调整') : null,
              h('button', { style: S.ghost, onClick: () => onSelect?.('') }, '取消选择')),
            selEdges.length
              ? selEdges.map((e, i) => h('div', { key: 'se' + i, style: S.kv },
                h('span', null, `与 ${labelOf(e.from === sel.id ? e.to : e.from)}`),
                h('span', { style: C.dim }, `${RELATION_KIND_LABEL[e.kind] ?? e.kind} · 强度 ${Number(e.strength ?? 0).toFixed(2)}`)))
              : h('div', { style: S.hint }, '这条关系暂无连线。'))
          : h('div', { style: { ...S.hint, marginTop: SPACE.xs } }, '点一个节点看它和谁有关系；拖动可平移，滚轮或按钮缩放。')))
}

/** v42 F53：房间在场可视化（只展示真实绑定/未读/唤醒自检结果）。 */
function RoomPresenceBoard({ room, cards = [], unread = {}, globalPresence = null, wake = {}, busy = false, onCheck, onWake, onGroup, onRemove, onAdd }) {
  const participants = room?.participants ?? []
  const cardOf = (id) => cards.find((c) => c.id === id) ?? null
  return h('div', { style: { ...S.card, marginTop: SPACE.sm }, 'data-room-presence': '1' },
    h('div', { style: S.sectionTitle }, h(Icon, { name: 'relation', size: 12, color: C.faint }), '在场可视化',
      h('div', { style: { flex: 1 } }),
      h('span', { style: S.hint }, globalPresence ? `全局：能量 ${globalPresence.energy != null ? Number(globalPresence.energy).toFixed(2) : '—'} · ${globalPresence.allowed === true ? '可开口' : globalPresence.allowed === false ? '不可开口' : '未知'}` : '全局在场未加载')),
    participants.length === 0
      ? EmptyState({ icon: 'relation', title: '暂无参与者', hint: '把已绑定会话的卡加进房间，这里才会显示谁在场。', action: h('select', { style: { ...S.input, width: 160 }, 'aria-label': '选择要加入的卡', value: '', onChange: (ev) => { if (ev.target.value) onAdd?.(ev.target.value) } }, h('option', { value: '' }, '选一张已绑定卡…'), cards.filter((c) => c.bound && !participants.includes(c.id)).map((c) => h('option', { key: c.id, value: c.id }, c.name))) })
      : h('div', { role: 'list', 'aria-label': '房间参与者在场' },
        participants.map((id) => {
          const c = cardOf(id)
          const w = wake[id]
          const status = !c ? { dot: C.faint, text: '卡不存在' } : !c.bound ? { dot: C.warn, text: '未绑定会话（只会排队）' } : w ? (w.ready ? { dot: C.ok, text: '唤醒就绪' } : { dot: C.warn, text: '唤醒未就绪' }) : { dot: C.faint, text: '未做唤醒自检' }
          return h('div', { key: id, role: 'listitem', style: { ...S.row, padding: '4px 0', borderBottom: `1px dashed ${C.border}`, flexWrap: 'wrap' } },
            h('span', { 'aria-hidden': 'true', style: { width: 8, height: 8, borderRadius: 4, background: status.dot, flex: 'none' } }),
            h('span', { style: { fontSize: TYPE.sm, minWidth: 64 } }, c?.name ?? id),
            h('span', { style: { ...S.hint, flex: 1 } }, status.text + (w?.sessionId ? ' · 会话 ' + String(w.sessionId).slice(0, 8) : '') + ' · 未读 ' + (unread[id] ?? unread[room?.id] ?? 0)),
            w?.liveAgent ? h('span', { style: S.hint }, '活体在') : null,
            h('button', { style: S.linkBtn, onClick: () => onWake?.(id) }, '唤醒'),
            h('button', { style: S.linkBtn, onClick: () => onGroup?.(id) }, '在场态度'),
            h('button', { style: S.linkBtn, onClick: () => onRemove?.(id) }, '移除'))
        }),
        h('div', { style: { ...S.row, marginTop: SPACE.sm } },
          h('button', { style: S.ghost, onClick: onCheck, disabled: busy }, busy ? '检查中…' : '检查全场唤醒'),
          h('span', { style: S.hint }, '唤醒自检只读：不发送消息，只回答「现在能不能唤醒」。'))))
}

/** v42 F54：通道状态面板（配置/健康/发件箱/收件箱/令牌摘要）。 */
function ChannelStatusView({ data, busy = false, onRefresh, onToggle, onRetry, onToken, onOpenChannels }) {
  if (!data) return LazyBlock({ open: false, label: '通道状态', hint: '按需加载：配置、健康、发件箱、收件箱和令牌摘要。', actionLabel: '加载通道状态', onOpen: onRefresh })
  const channels = ['bili', 'qq', 'wechat', 'tieba', 'nga', 'douyin']
  const adapters = data.adapters ?? []
  const outbox = data.outbox ?? []
  const inbox = data.inbox ?? []
  const count = (status) => outbox.filter((x) => x.status === status).length
  return h('div', { 'data-channel-panel': '1' },
    h('div', { style: S.sectionTitle }, h(Icon, { name: 'channel', size: 12, color: C.faint }), '通道状态',
      h('div', { style: { flex: 1 } }),
      h('button', { style: S.linkBtn, onClick: onRefresh, disabled: busy }, busy ? '刷新中…' : '刷新')),
    adapters.length === 0
      ? EmptyState({ icon: 'channel', title: '暂无通道适配器', hint: '宿主没有注册可用的通道；这里只显示真实的空状态，不补造。', action: h('button', { style: S.ghost, onClick: onOpenChannels }, '去通道设置') })
      : h('div', { 'data-channel-rows': '1' }, channels.map((id) => {
        const cfg = data.config?.channels?.[id] ?? {}
        const health = (data.health ?? []).find((x) => x.id === id)?.health ?? null
        const adapter = adapters.find((a) => a.id === id)
        return h('div', { key: id, style: { ...S.row, padding: '4px 0', borderBottom: `1px dashed ${C.border}`, flexWrap: 'wrap' } },
          h('label', { style: { fontSize: TYPE.sm, minWidth: 76 } }, h('input', { type: 'checkbox', checked: cfg.enabled === true, onChange: (ev) => onToggle?.(id, cfg, ev.target.checked) }), ' ' + id),
          h('span', { style: S.hint }, cfg.dryRun !== false ? '干跑' : '真发'),
          h('span', { style: S.hint }, adapter?.capabilities?.send ? '可发' : '只读'),
          h('span', { style: { ...S.hint, color: health?.ok === false ? C.danger : health?.ok === true ? C.ok : C.faint } }, health?.ok === false ? '健康异常' + (health.reason ? '：' + health.reason : '') : health?.ok === true ? '健康' : '未注册'),
          h('span', { style: S.hint }, `上限 ${cfg.dailyCap ?? 20}`),
          h('span', { style: S.hint }, `白名单 ${(cfg.allowlist ?? []).length}`))
      })),
    h('div', { style: { ...S.card, marginTop: SPACE.sm } },
      h('div', { style: S.sectionTitle }, h(Icon, { name: 'channel', size: 12, color: C.faint }), '发件箱 / 收件箱'),
      h('div', { style: S.hint }, `发件箱 ${outbox.length} 条（待发 ${count('pending')} · 干跑 ${count('dry_run')} · 失败 ${count('failed')}）· 收件箱 ${inbox.length} 条`),
      outbox.slice(0, 5).map((x) => h('div', { key: x.id, style: S.kv },
        h('span', { style: { fontSize: TYPE.xs } }, `${x.channel} · ${x.status} · ${String(x.text ?? '').slice(0, 28)}`),
        x.status === 'failed' || x.status === 'dry_run' ? h('button', { style: S.linkBtn, onClick: () => onRetry?.(x.id) }, '重试') : null)),
      inbox.slice(0, 5).map((x) => h('div', { key: x.id, style: { ...S.hint, fontSize: 10 } }, `收：${x.channel} · ${x.status} · ${String(x.text ?? '').slice(0, 28)}`))),
    h('div', { style: { ...S.row, marginTop: SPACE.sm } },
      h('button', { style: S.ghost, onClick: onToken }, '通道令牌（显示 / 复制 / 轮换）'),
      h('span', { style: S.hint }, '令牌明文只在轮换后显示一次；配置里只存哈希。')))
}

/** v42 F55：通道 token 显示 / 复制 / 轮换 / 撤销。 */
function TokenPanelView({ channel = 'qq', channels = [], status = null, items = [], plain = '', busy = false, open = false, onOpen, onChannel, onRotate, onRevoke, onCopy, onDismissPlain }) {
  if (!open) return LazyBlock({ open: false, label: '通道令牌', hint: '按需加载：当前版本、前缀、宽限期与历史版本。明文永不回填。', actionLabel: '加载令牌状态', onOpen })
  const label = { qq: 'QQ（NapCat）', bili: 'B 站', wechat: '微信', douyin: '抖音' }
  return h('div', { style: S.card, marginTop: SPACE.sm, 'data-token-panel': '1' },
    h('div', { style: S.sectionTitle }, h(Icon, { name: 'spark', size: 12, color: C.faint }), '通道令牌',
      h('div', { style: { flex: 1 } }),
      h('button', { style: S.linkBtn, onClick: onOpen, disabled: busy }, '刷新')),
    h('div', { style: { ...S.row, marginBottom: SPACE.xs } },
      h('select', { style: { ...S.input, width: 150 }, 'aria-label': '选择通道', value: channel, onChange: (ev) => onChannel?.(ev.target.value) },
        (channels.length ? channels : ['qq']).map((id) => h('option', { key: id, value: id }, label[id] ?? id)))),
    status
      ? h('div', null,
        h('div', { style: S.kv }, h('span', null, '当前版本'), h('span', null, status.hasTokens ? `v${status.activeVersion ?? '—'}` : '暂无')),
        h('div', { style: S.kv }, h('span', null, '可展示前缀'), h('span', { style: { fontFamily: 'ui-monospace, monospace' } }, status.activePrefix || '—')),
        h('div', { style: S.kv }, h('span', null, '状态计数'), h('span', null, `活动 ${status.counts?.active ?? 0} · 宽限 ${status.counts?.retired ?? 0} · 过期 ${status.counts?.expired ?? 0} · 撤销 ${status.counts?.revoked ?? 0}`)),
        status.graceUntil ? h('div', { style: S.hint }, '旧版本宽限到 ' + String(status.graceUntil).replace('T', ' ').slice(0, 19)) : null)
      : h('div', { style: S.hint }, '令牌状态尚未加载。'),
    plain
      ? h('div', { 'data-token-plain': '1', style: { border: `1px solid ${C.warn}`, borderRadius: RADIUS.md, padding: '6px 8px', marginTop: SPACE.xs, background: C.bg2 } },
        h('div', { style: { ...S.hint, color: C.warn } }, '新 token 只显示这一次，关掉后无法再取回；请现在复制到 NapCat 配置。'),
        h('input', { readOnly: true, 'aria-label': '新 token 明文', value: plain, style: { ...S.input, fontFamily: 'ui-monospace, monospace' }, onFocus: (ev) => ev.target?.select?.() }),
        h('div', { style: { ...S.row, marginTop: 4 } },
          h('button', { style: S.primary, onClick: () => onCopy?.(plain) }, '复制 token'),
          h('button', { style: S.ghost, onClick: onDismissPlain }, '我已保存')))
      : null,
    h('div', { style: { ...S.row, marginTop: SPACE.sm, flexWrap: 'wrap' } },
      h('button', { style: S.primary, onClick: () => onRotate?.() , disabled: busy }, busy ? '处理中…' : '轮换（生成新 token）'),
      h('button', { style: S.dangerBtn, onClick: () => onRevoke?.(null), disabled: busy || !(status?.hasTokens) }, '撤销全部'),
      h('span', { style: { ...S.hint, flex: 1 } }, '轮换后旧 token 进入宽限期；撤销立即失效。')),
    items.length === 0
      ? EmptyState({ icon: 'channel', title: '暂无通道 token', hint: '轮换一次会生成可展示前缀；明文只在生成时出现一次。' })
      : h('div', { 'data-token-items': '1' }, items.map((x) => h('div', { key: String(x.version), style: { ...S.row, padding: '3px 0', borderBottom: `1px dashed ${C.border}`, flexWrap: 'wrap' } },
        h('span', { style: { fontSize: TYPE.sm, minWidth: 40 } }, 'v' + x.version),
        h('span', { style: { ...S.hint, minWidth: 56 } }, x.status === 'active' ? '活动' : x.status === 'retired' ? '宽限' : x.status === 'expired' ? '过期' : '已撤销'),
        h('span', { style: { fontFamily: 'ui-monospace, monospace', fontSize: TYPE.xs, flex: 1 } }, x.tokenPrefix || ''),
        h('span', { style: { ...S.hint, fontSize: 10 } }, String(x.createdAt ?? '').slice(0, 16).replace('T', ' ')),
        x.status !== 'revoked' ? h('button', { style: S.linkBtn, onClick: () => onRevoke?.(x.version) }, '撤销此版本') : null))))
}

function HubPicker({ title, hint, cards, actionLabel = '打开', onOpen }) {
  return h('div', { style: S.card },
    h('div', { style: { fontSize: 14, fontWeight: 700, marginBottom: 4 } }, title),
    h('div', { style: S.hint }, hint),
    (cards ?? []).length
      ? (cards ?? []).map((c) => h('div', { key: c.id, style: { ...S.row, justifyContent: 'space-between', padding: '7px 0', borderTop: '1px solid ' + C.border } },
          h('div', null, h('div', { style: { fontWeight: 600 } }, c.name ?? c.id), c.oneLine ? h('div', { style: S.hint }, String(c.oneLine).slice(0, 80)) : null),
          h('button', { style: S.ghost, onClick: () => onOpen(c) }, actionLabel)))
      : EmptyState({ title: '暂无人物卡。', hint: '先建一张人物卡，再进入这里。', inline: true }))
}

function CardSelect({ cards, value, onChange, label = '选择人物' }) {
  return h('div', { style: { ...S.row, gap: 4, marginBottom: 6 } },
    h('span', { style: S.hint }, label),
    h('select', { style: { ...S.input, flex: 1 }, value: value ?? '', onChange: (e) => onChange(e.target.value) }, (cards ?? []).map((c) => h('option', { key: c.id, value: c.id }, c.name ?? c.id))))
}

function EmotionHubView({ call, cards }) {
  const [id, setId] = React.useState('')
  React.useEffect(() => { if (!id || !(cards ?? []).some((c) => c.id === id)) setId(cards?.[0]?.id ?? '') }, [cards])
  return h('div', { style: { ...S.card, marginBottom: 6 } },
    h('div', { style: { fontSize: 14, fontWeight: 700, marginBottom: 4 } }, '情绪'),
    h('div', { style: S.hint }, '十类情绪、信任、账本、内驱、冲突都在这里直接看；不需要先进人物详情。'),
    cards?.length ? h(CardSelect, { cards, value: id, onChange: setId, label: '人物' }) : EmptyState({ title: '暂无人物卡。', inline: true }),
    id ? h(AffectBodyPanel, { call, id, auto: true }) : null)
}

function StyleHubView({ call, cards }) {
  const [id, setId] = React.useState('')
  React.useEffect(() => { if (!id || !(cards ?? []).some((c) => c.id === id)) setId(cards?.[0]?.id ?? '') }, [cards])
  return h('div', null,
    h('div', { style: { ...S.card, marginBottom: 6 } },
      h('div', { style: { fontSize: 14, fontWeight: 700, marginBottom: 4 } }, '风格'),
      h('div', { style: S.hint }, '画像、旋钮、声音、风格库、演化都在这里直接看；不需要先进人物详情。'),
      cards?.length ? h(CardSelect, { cards, value: id, onChange: setId, label: '人物' }) : EmptyState({ title: '暂无人物卡。', inline: true })),
    id ? h(StyleProfilePanel, { call, id }) : null)
}

function CapabilityCenterPanel({ call, onOpenChannels }) {
  const [data, setData] = React.useState(null)
  const [group, setGroup] = React.useState('runtime')
  const [msg, setMsg] = React.useState('')
  const [form, setForm] = React.useState({ key: '', url: '', model: '', dim: 512, prefer: 'local' })
  const load = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'capabilities' }); setData(r.ok ? r : null); setMsg(r.ok ? '' : (r.error ?? '检测失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [])
  const labels = { runtime: '运行时', vector: '向量与模型', browser: '浏览器/贴吧', channel: '频道', storage: '存储/备份', security: '安全' }
  const color = (s) => s === 'ready' ? C.ok : s === 'degraded' ? C.warn : s === 'missing' ? C.danger : s === 'error' ? C.danger : C.accent
  const doAction = async (item) => {
    if (!item.action) return
    if (item.action.kind === 'copy') { try { await navigator.clipboard.writeText(String(item.action.text ?? '')); setMsg('已复制：' + String(item.action.text ?? '').slice(0, 60)) } catch { setMsg('复制失败，请手动复制：' + item.action.text) } return }
    if (item.action.kind === 'config') {
      if (item.id === 'online') { setGroup('vector'); setMsg('在下方填写在线向量配置'); return }
      if (item.id === 'qq' && typeof onOpenChannels === 'function') { onOpenChannels(); return }
      setMsg('请到对应设置页配置')
    }
  }
  const saveOnline = async () => {
    try {
      const r = await call('api/dsh-mind/diagnostics', { op: 'embeddingConfigSet', key: form.key, url: form.url, model: form.model, dim: form.dim, prefer: form.prefer })
      if (!r.ok) throw new Error(r.error ?? '保存失败')
      setForm({ ...form, key: '' }); setMsg('在线向量配置已保存'); await load()
    } catch (e) { setMsg('保存失败：' + (e.message ?? e)) }
  }
  const groups = data?.groups ?? []
  const active = groups.filter((x) => x.group === group)
  return h('div', { style: { ...S.card, marginTop: 8 }, 'data-capability-center': '1' },
    h('div', { style: S.row }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '能力中心'), h('button', { style: S.ghost, onClick: load }, '重新检测')),
    data ? h('div', { style: S.hint }, `共 ${data.summary.total} 项：可用 ${data.summary.ready} · 降级 ${data.summary.degraded} · 缺失 ${data.summary.missing} · 错误 ${data.summary.error}`) : h('div', { style: S.hint }, msg || '检测中…'),
    groups.length ? h('div', { style: { ...S.tabs, marginTop: 5, marginBottom: 5, flexWrap: 'wrap' } }, Object.keys(labels).filter((k) => groups.some((x) => x.group === k)).map((k) => h('button', { key: k, style: S.tab(group === k), onClick: () => setGroup(k) }, `${labels[k]} ${groups.filter((x) => x.group === k).length}`))) : null,
    active.length ? active.map((item) => h('div', { key: item.id, style: { borderTop: '1px solid ' + C.border, paddingTop: 5, marginTop: 5 } },
      h('div', { style: { ...S.row, gap: 4 } }, h('span', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, item.title), h('span', { style: { ...S.hint, color: color(item.status) } }, item.status)),
      h('div', { style: { fontSize: 11, marginTop: 2 } }, item.summary),
      item.detail ? h('div', { style: { ...S.hint, marginTop: 2 } }, item.detail) : null,
      item.path ? h('div', { style: { ...S.hint, marginTop: 2, wordBreak: 'break-all' } }, '路径：' + item.path) : null,
      item.action ? h('button', { style: { ...S.ghost, marginTop: 3 }, onClick: () => doAction(item) }, item.action.label ?? '操作') : null)) : h('div', { style: S.hint }, msg || '这一组暂无检测项'),
    group === 'vector' ? h('div', { style: { ...S.card, marginTop: 6, padding: 8 } },
      h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '在线向量配置'),
      h('div', { style: { ...S.row, gap: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: 'OpenAI 兼容 URL', value: form.url, onChange: (e) => setForm({ ...form, url: e.target.value }) }), h('input', { style: { ...S.input, width: 150 }, placeholder: '模型名', value: form.model, onChange: (e) => setForm({ ...form, model: e.target.value }) })),
      h('div', { style: { ...S.row, gap: 4, marginTop: 3 } }, h('input', { style: { ...S.input, flex: 1 }, type: 'password', placeholder: 'API key（留空不改）', value: form.key, onChange: (e) => setForm({ ...form, key: e.target.value }) }), h('input', { style: { ...S.input, width: 70 }, type: 'number', placeholder: '维度', value: form.dim, onChange: (e) => setForm({ ...form, dim: Number(e.target.value) }) }), h('select', { style: { ...S.input, width: 80 }, value: form.prefer, onChange: (e) => setForm({ ...form, prefer: e.target.value }) }, h('option', { value: 'local' }, '本地优先'), h('option', { value: 'online' }, '在线优先'))),
      h('button', { style: { ...S.primary, marginTop: 4 }, onClick: saveOnline }, '保存在线配置')) : null,
    msg ? h('div', { style: { ...S.hint, marginTop: 4 } }, msg) : null)
}

function MentalStatePanel({ call }) {
  const [items, setItems] = React.useState([])
  const [cards, setCards] = React.useState([])
  const [cardId, setCardId] = React.useState('')
  const [q, setQ] = React.useState('今天好累')
  const [scene, setScene] = React.useState('comfort')
  const [sel, setSel] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const [smr, setSmr] = React.useState(null)
  const [multi, setMulti] = React.useState(null)
  const loadCards = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'list' }); const list = r.cards ?? []; setCards(list); if (!cardId && list[0]) setCardId(list[0].id) } catch { /* cards optional */ } }
  const load = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'mentalStates', cardId }); setItems(r.items ?? []); setMsg(r.ok ? '' : (r.error ?? '加载失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { loadCards() }, [])
  React.useEffect(() => { if (cardId) load() }, [cardId])
  const rebuild = async () => { if (!window.confirm('从这张卡现有事件/记忆重建状态？当前 active 状态会被替换。')) return; try { const r = await call('api/dsh-mind/diagnostics', { op: 'mentalStateRebuild', cardId }); setMsg(r.ok ? '已重建 ' + (r.created ?? []).length + ' 个状态' : (r.error ?? '重建失败')); await load() } catch (e) { setMsg('重建失败：' + (e.message ?? e)) } }
  const runMulti = async () => { if (!window.confirm('跑 5 个多轮 SMR？deepseek-flash 生成，deepseek-v4-pro 判分。')) return; setMsg('多轮 SMR 运行中…'); try { const r = await call('api/dsh-mind/diagnostics', { op: 'smrMultiEval', confirm: 'YES', provider: 'deepseek-official', model: 'deepseek-flash', judgeProvider: 'deepseek-official', judgeModel: 'deepseek-v4-pro', limit: 5 }); setMulti(r); setMsg(r.ok ? '多轮 SMR 完成' : (r.error ?? '多轮 SMR 失败')) } catch (e) { setMsg('多轮 SMR 失败：' + (e.message ?? e)) } }
  const select = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'mentalStateSelect', cardId, query: q, scene }); if (!r.ok) throw new Error(r.error ?? '选择失败'); setSel(r); setMsg('') } catch (e) { setMsg('试选失败：' + (e.message ?? e)) } }
  const runSmr = async () => { if (!window.confirm('用 deepseek-flash 跑 20 个真实生成场景？会调用模型。')) return; setMsg('真实模型评测中…'); try { const r = await call('api/dsh-mind/diagnostics', { op: 'smrEval', confirm: 'YES', provider: 'deepseek-official', model: 'deepseek-flash', limit: 20 }); setSmr(r); setMsg(r.ok ? '真实模型评测完成' : (r.error ?? '评测失败')) } catch (e) { setMsg('评测失败：' + (e.message ?? e)) } }
  const grouped = items.reduce((acc, x) => { (acc[x.slotKey] ??= []).push(x); return acc }, {})
  return h('div', { style: { ...S.card, marginTop: 8 }, 'data-mental-states': '1' },
    h('div', { style: S.row }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '心智状态'), h('button', { style: S.ghost, onClick: load }, '刷新'), h('button', { style: S.ghost, onClick: rebuild }, '重建'), h('button', { style: S.ghost, onClick: runSmr }, '真实模型评测'), h('button', { style: S.ghost, onClick: runMulti }, '多轮 SMR')),
    h('div', { style: { ...S.row, gap: 4, marginTop: 3 } },
      h('select', { style: { ...S.input, width: 150 }, value: cardId, onChange: (e) => { setCardId(e.target.value); setSel(null) } }, cards.map((c) => h('option', { key: c.id, value: c.id }, c.name))),
      h('span', { style: S.hint }, items.length + ' 条 active 状态；每条都必须能回源。')),
    h('div', { style: { ...S.row, gap: 4, marginTop: 4 } },
      h('input', { style: { ...S.input, flex: 1 }, value: q, onChange: (e) => setQ(e.target.value), placeholder: '试选话语' }),
      h('select', { style: { ...S.input, width: 96 }, value: scene, onChange: (e) => setScene(e.target.value) }, ['comfort', 'conflict', 'work', 'private', 'group'].map((x) => h('option', { key: x, value: x }, x))),
      h('button', { style: S.primary, onClick: select }, '试选')),
    Object.keys(grouped).length ? Object.entries(grouped).map(([k, list]) => h('div', { key: k, style: { borderTop: '1px solid ' + C.border, paddingTop: 4, marginTop: 4 } },
      h('div', { style: { fontSize: 11, fontWeight: 600 } }, k + ' · ' + list.length),
      list.slice(0, 6).map((x) => h('div', { key: x.id, style: { fontSize: 10, color: C.dim, marginTop: 2 } }, String(x.summary).slice(0, 100) + ' · ' + x.epistemic + ' · ' + (x.sourceRefs ?? []).length + ' 源')))) : h('div', { style: S.hint }, '暂无状态；先聊一轮或点「重建」。'),
    sel ? h('div', { style: { ...S.card, marginTop: 5, padding: 6 } },
      h('div', { style: { fontSize: 11, fontWeight: 600 } }, '本次选择 · ' + sel.scene),
      (sel.states ?? []).map((x) => h('div', { key: x.id, style: { fontSize: 10, marginTop: 2 } }, '[' + x.role + '] ' + x.slotKey + '：' + x.summary)),
      (sel.episodes ?? []).map((x) => h('div', { key: x.ref, style: { fontSize: 10, color: C.dim } }, '原话：' + String(x.text).slice(0, 80))),
      h('div', { style: { ...S.hint, marginTop: 2 } }, '证据：' + (sel.trace?.evidenceRefs ?? []).join(', '))) : null,
    msg ? h('div', { style: S.hint }, msg) : null)
}

function MindPanel() {
    React.useEffect(() => {
      if (typeof document === 'undefined') return undefined
      if (document.getElementById('dsh-mind-responsive')) return undefined
      const el = document.createElement('style')
      el.id = 'dsh-mind-responsive'
      el.textContent = '@media (max-width: 720px){.dsh-mind-page{padding:8px!important;font-size:13px}.dsh-mind-page button{min-height:34px}}.dsh-mind-skeleton{background:linear-gradient(90deg,rgba(127,127,127,.12),rgba(127,127,127,.22),rgba(127,127,127,.12));background-size:200% 100%;animation:dsh-mind-shimmer 1.2s infinite;border-radius:6px}@keyframes dsh-mind-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}@media (prefers-reduced-motion:reduce){.dsh-mind-skeleton{animation:none}}.dsh-mind-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}.dsh-mind-page button:focus-visible,.dsh-mind-page input:focus-visible,.dsh-mind-page select:focus-visible,.dsh-mind-page textarea:focus-visible{outline:2px solid var(--dsw-alias-accent,#2f6feb);outline-offset:2px}'
      document.head.appendChild(el)
      return undefined
    }, [])

    // v42 F36-F40：设计 tokens / 主题 / 字体 / 动效的样式表（只注入一次）
    React.useEffect(() => {
      if (typeof document === 'undefined' || !document.head) return undefined
      if (document.getElementById('dsh-mind-design')) return undefined
      const el = document.createElement('style')
      el.id = 'dsh-mind-design'
      el.textContent = PANEL_CSS
      document.head.appendChild(el)
      return undefined
    }, [])

      const [tab, setTab] = React.useState('cards')
        const [themeMode, setThemeMode] = React.useState(() => {
          try {
            const v = localStorage.getItem(THEME_KEY)
            return THEME_MODES.includes(v) ? v : 'auto'
          } catch { return 'auto' }
        })
        const narrow = useNarrow()
        const cycleTheme = () => {
          const next = THEME_MODES[(THEME_MODES.indexOf(themeMode) + 1) % THEME_MODES.length]
          setThemeMode(next)
          try { localStorage.setItem(THEME_KEY, next) } catch { /* ignore */ }
          emitTheme(next)
        }
        const [lang, setLang] = React.useState('zh')
        React.useEffect(() => { UI_LANG = lang }, [lang])
        const L = (zh, en) => (lang === 'en' ? en : zh)
        const [advanced, setAdvanced] = React.useState(false)
        const [navCollapsed, setNavCollapsed] = React.useState({})
  const [personaMode, setPersonaMode] = React.useState(() => { try { return localStorage.getItem('dsh-mind.personaMode') !== '0' } catch { return true } })
  const [embeddingStatus, setEmbeddingStatus] = React.useState(null)
  React.useEffect(() => { call('api/dsh-mind/diagnostics', { op: 'embeddingConfig' }).then((r) => setEmbeddingStatus(r)).catch(() => {}) }, [])
  React.useEffect(() => { try { localStorage.setItem('dsh-mind.personaMode', personaMode ? '1' : '0') } catch { /* ignore */ } if (personaMode && !['cards', 'rooms', 'host', 'emotion', 'style', 'review', 'import', 'channel'].includes(tab)) setTab('cards') }, [personaMode])
      const [cards, setCards] = React.useState([])
        // v42 F46 卡列表筛选/排序（默认保持原有顺序，避免行为回退）
        const [listQ, setListQ] = React.useState('')
        const [listFilter, setListFilter] = React.useState('all')
        const [listSort, setListSort] = React.useState('default')
        // v42 F48 独立命令面板（Ctrl/Cmd+K）
        const [commandOpen, setCommandOpen] = React.useState(false)
        const [commandQ, setCommandQ] = React.useState('')
        const commandInputRef = React.useRef(null)
        // v42 F42 相册预览
        const [albumPreview, setAlbumPreview] = React.useState(null)
        const [recentCards, setRecentCards] = React.useState([])
        const rememberRecent = React.useCallback((id) => {
          if (!id) return
          setRecentCards((prev) => {
            const next = [id, ...prev.filter((x) => x !== id)].slice(0, 6)
            try { localStorage.setItem('dsh-mind.recentCards', JSON.stringify(next)) } catch { /* ignore */ }
            return next
          })
        }, [])
        React.useEffect(() => { try { const v = JSON.parse(localStorage.getItem('dsh-mind.recentCards') || '[]'); if (Array.isArray(v)) setRecentCards(v.map((x) => (typeof x === 'string' ? x : x?.id)).filter(Boolean).slice(0, 6)) } catch { /* ignore */ } }, [])
      const [stats, setStats] = React.useState(null)
      const [cardStats, setCardStats] = React.useState({})
      const [pending, setPending] = React.useState({})
      const [listNote, setListNote] = React.useState(null)
      const [params, setParams] = React.useState(null)
      const [paramEdit, setParamEdit] = React.useState({})
      const [paramNotice, setParamNotice] = React.useState('')
      const [status, setStatus] = React.useState(null)
        // 观测页状态（§9.1）
        const [diagPersona, setDiagPersona] = React.useState(null)
        const [diagPresence, setDiagPresence] = React.useState(null)
        const [diagCheck, setDiagCheck] = React.useState(null)
          const [diagBudget, setDiagBudget] = React.useState(null)
        const [diagBackups, setDiagBackups] = React.useState(null)
          const [restoreTarget, setRestoreTarget] = React.useState(null)
          const [restoreDest, setRestoreDest] = React.useState('')
          const [restoreMerge, setRestoreMerge] = React.useState(true)
          const [backupVerified, setBackupVerified] = React.useState({})
        const [bundleText, setBundleText] = React.useState('')
        const [diagHand, setDiagHand] = React.useState(null)
        const [diagExport, setDiagExport] = React.useState(null)
          const [diagPackFile, setDiagPackFile] = React.useState(null)
        const [diagBusy, setDiagBusy] = React.useState(false)
        const [diagError, setDiagError] = React.useState(null)
        const [diagNote, setDiagNote] = React.useState(null)
        const [diagPlugin, setDiagPlugin] = React.useState(null)
        const [diagExports, setDiagExports] = React.useState(null)
        const [growData, setGrowData] = React.useState(null)
        const [learnData, setLearnData] = React.useState(null)
        const [learnCandKind, setLearnCandKind] = React.useState('')
        const [learnCandOffset, setLearnCandOffset] = React.useState(0)
        const [learnAllow, setLearnAllow] = React.useState('')
        const [learnUrl, setLearnUrl] = React.useState('')
        const [learnBusy, setLearnBusy] = React.useState(false)
        const [learnForum, setLearnForum] = React.useState('')
        const [learnQueue, setLearnQueue] = React.useState([])
        const [learnPaused, setLearnPaused] = React.useState(false)
        const [learnAuto, setLearnAuto] = React.useState(false)
        const [learnInterval, setLearnInterval] = React.useState(30)
        const [peopleData, setPeopleData] = React.useState(null)
        const [hostPerson, setHostPerson] = React.useState(null)
        const [hostBeliefs, setHostBeliefs] = React.useState([])
        const [hostExperience, setHostExperience] = React.useState({ experiences: [], dispositions: [] })
        const [newBelief, setNewBelief] = React.useState('')
        const [expDraft, setExpDraft] = React.useState({ trigger: '', action: '', outcome: '', evidence: '', counter: '' })
        const [dispDraft, setDispDraft] = React.useState({ text: '', because: '', limit: '', evidence: '' })
        const [expEditId, setExpEditId] = React.useState(null)
        const [dispEditId, setDispEditId] = React.useState(null)
        const [archKey, setArchKey] = React.useState('')
        const [archValue, setArchValue] = React.useState('')
        const [archDim, setArchDim] = React.useState('trust')
        const [archDelta, setArchDelta] = React.useState('0.1')
        const [archMsg, setArchMsg] = React.useState('')
        const [archiveAllow, setArchiveAllow] = React.useState(false)
        const [archSummary, setArchSummary] = React.useState('')
        const [archFactDel, setArchFactDel] = React.useState('')
        const [archImpVal, setArchImpVal] = React.useState('0')
        const [archEpId, setArchEpId] = React.useState('')
        const [archEpText, setArchEpText] = React.useState('')
        const [archLesson, setArchLesson] = React.useState('')
        const [archLessonEditId, setArchLessonEditId] = React.useState(null)
        const [archTemplate, setArchTemplate] = React.useState('')
        const [hostMemories, setHostMemories] = React.useState(null)
        const [relArchive, setRelArchive] = React.useState({})
        const [relArchiveMem, setRelArchiveMem] = React.useState({})
        const [personDetail, setPersonDetail] = React.useState(null)
        const [personMemories, setPersonMemories] = React.useState(null)
        const [tokenEdit, setTokenEdit] = React.useState(null)
        const [cardDetail, setCardDetail] = React.useState(null)
        React.useEffect(() => {
          setMemData(null)
          setMemTemp(null)
          setMemQuar([])
          setHealthData(null)
          setProbeResult(null)
          setDiagResult(null)
          setRuleHist([])
          setCardLearn(null)
          const local = readCardMedia(cardDetail)
          setMediaCover(local.cover ?? '')
          setMediaAvatar(local.avatar ?? '')
          setMediaMsg('')
        }, [cardDetail])
        const [cardDetailData, setCardDetailData] = React.useState(null)
        const [cardMood, setCardMood] = React.useState(null)
        const [cardAdmissions, setCardAdmissions] = React.useState(null)
        const [admissionDim, setAdmissionDim] = React.useState('warmth')
        const [admissionJson, setAdmissionJson] = React.useState('')
        const [admissionMsg, setAdmissionMsg] = React.useState('')
        const [chartDays, setChartDays] = React.useState('14')
        const [cardTab, setCardTab] = React.useState('info')
        const [cardGraph, setCardGraph] = React.useState(null)
        const [innerData, setInnerData] = React.useState(null)
        const [scheduleData, setScheduleData] = React.useState(null)
        const [expressionData, setExpressionData] = React.useState(null)
        const [privacySettings, setPrivacySettings] = React.useState(null)
        const [retentionPlan, setRetentionPlan] = React.useState(null)
        const [channelData, setChannelData] = React.useState(null)
        const [memLayers, setMemLayers] = React.useState(null)
        const [moreTab, setMoreTab] = React.useState('persona')
        const [outingData, setOutingData] = React.useState(null)
        const [outingForum, setOutingForum] = React.useState('大肥鱼吧')
        const [outingCookie, setOutingCookie] = React.useState('')
        const [outingLoginState, setOutingLoginState] = React.useState(null)
        const [outingMyThreads, setOutingMyThreads] = React.useState([])
        const [outingPostText, setOutingPostText] = React.useState('')
        const [outingBusy, setOutingBusy] = React.useState(false)
        const [outingReading, setOutingReading] = React.useState(null)
        const [outingRepliesData, setOutingRepliesData] = React.useState(null)
        const [cardRulesEdit, setCardRulesEdit] = React.useState(null)
        const [allowDraft, setAllowDraft] = React.useState('')
        const [channelBoxFilter, setChannelBoxFilter] = React.useState('all')
        const [channelInboxFilter, setChannelInboxFilter] = React.useState('all')
        const [channelExpand, setChannelExpand] = React.useState('')
        const [versions, setVersions] = React.useState([])
        const [bookHtml, setBookHtml] = React.useState('')
        const [sysNotify, setSysNotify] = React.useState('default')
        const [memData, setMemData] = React.useState(null)
        const [conflicts, setConflicts] = React.useState([])
        const [recentSearches, setRecentSearches] = React.useState(() => { try { const v = JSON.parse(localStorage.getItem('dsh-mind.recentSearches') ?? '[]'); return Array.isArray(v) ? v.slice(0, 5) : [] } catch { return [] } })
        const [favSearches, setFavSearches] = React.useState(() => { try { const v = JSON.parse(localStorage.getItem('dsh-mind.favSearches') ?? '[]'); return Array.isArray(v) ? v.slice(0, 5) : [] } catch { return [] } })
        const rememberSearch = (q) => { const s = String(q ?? '').trim(); if (!s) return; const next = [s, ...recentSearches.filter((x) => x !== s)].slice(0, 5); setRecentSearches(next); try { localStorage.setItem('dsh-mind.recentSearches', JSON.stringify(next)) } catch { /* ignore */ } }
        const toggleFavSearch = (q) => { const s = String(q ?? '').trim(); if (!s) return; const has = favSearches.includes(s); const next = has ? favSearches.filter((x) => x !== s) : [s, ...favSearches].slice(0, 5); setFavSearches(next); try { localStorage.setItem('dsh-mind.favSearches', JSON.stringify(next)) } catch { /* ignore */ } }
        const [features, setFeatures] = React.useState(null)
        const loadFeatures = React.useCallback(async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'features' }); if (r.ok) setFeatures(r.features ?? null) } catch { /* ignore */ } }, [])
        React.useEffect(() => { loadFeatures() }, [loadFeatures])
        const [notices, setNotices] = React.useState(null)
        const [noticeOpen, setNoticeOpen] = React.useState(false)
          const [quietPrefs, setQuietPrefs] = React.useState(null)
        const saveQuiet = async (patch) => { try { const next = { ...(quietPrefs ?? {}), ...patch }; setQuietPrefs(next); const r = await call('api/dsh-mind/diagnostics', { op: 'noticePrefsSet', enabled: next.enabled === true, start: Number(next.start ?? 23), end: Number(next.end ?? 7) }); if (r.ok) setQuietPrefs({ ...next, ...r }); await loadNotices() } catch { /* ignore */ } }
          React.useEffect(() => { call('api/dsh-mind/diagnostics', { op: 'noticePrefs' }).then((r) => { if (r.ok) setQuietPrefs(r) }).catch(() => {}) }, [])
          const enableSystemNotify = async () => { try { const N = typeof window !== 'undefined' ? window.Notification : undefined; if (!N || typeof N.requestPermission !== 'function') { setNotice('当前宿主不支持系统通知'); return } const p = await N.requestPermission(); setSysNotify(p); setNotice(p === 'granted' ? '系统通知已开启（关闭需去浏览器权限设置）' : '系统通知未授权') } catch (e) { setNotice('开启失败：' + (e.message ?? e)) } }
        const snoozeNoticeUi = async (key) => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'noticeSnooze', key, hours: 1 }); if (r.ok) await loadNotices() } catch { /* ignore */ } }
        const dismissNoticeUi = async (key) => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'noticeDismiss', key }); if (r.ok) await loadNotices() } catch { /* ignore */ } }
        const loadNotices = React.useCallback(async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'notices' }); if (r.ok) setNotices(r) } catch { /* ignore */ } }, [])
        React.useEffect(() => { loadNotices() }, [loadNotices])
        const [searchQ, setSearchQ] = React.useState('')
        const [searchRes, setSearchRes] = React.useState(null)
        const [searchOpen, setSearchOpen] = React.useState(false)
        const searchRef = React.useRef(null)
        // v43 F64：快捷键配置（可改键 / 恢复默认 / 冲突检测）。
        const [shortcuts, setShortcuts] = React.useState(loadShortcutConfig)
        const updateShortcut = (id, value) => setShortcuts((prev) => ({ ...prev, [id]: value }))
        const saveShortcuts = () => {
          const conflicts = shortcutConflicts(shortcuts)
          if (conflicts.length) { setNotice('快捷键有冲突或为空，先修好再保存'); return }
          try { localStorage.setItem(SHORTCUT_STORE, JSON.stringify(shortcuts)) } catch { /* ignore */ }
          setNotice('快捷键已保存（当前窗口立即生效）')
        }
        const resetShortcuts = () => {
          setShortcuts({ ...DEFAULT_SHORTCUTS })
          try { localStorage.removeItem(SHORTCUT_STORE) } catch { /* ignore */ }
          setNotice('快捷键已恢复默认')
        }
        React.useEffect(() => {
          if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
          // v43 F64：所有键位从 shortcuts 读；g 开头序列支持自定义（如 g c）。
          let pending = null
          const runShortcut = (id) => {
            if (id === 'goCards') { setAdvanced(false); setTab('cards'); return true }
            if (id === 'goRooms') { setTab('rooms'); return true }
            if (id === 'goParams') { setTab('params'); return true }
            if (id === 'goData') { setAdvanced(true); setTab('data'); return true }
            if (id === 'goTheme') { cycleTheme(); return true }
            return false
          }
          const onKey = (e) => {
            const key = String(e.key ?? '').toLowerCase()
            const combo = comboFromEvent(e)
            if (combo === normalizeShortcut(shortcuts.command)) {
              e.preventDefault()
              setCommandOpen(true)
              setCommandQ('')
              return
            }
            if (e.key === 'Escape') {
              setCommandOpen(false)
              setSearchOpen(false)
              setHelpOpen(false)
              setGuideOpen(false)
              return
            }
            const tag = String(e.target?.tagName ?? '').toLowerCase()
            const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable
            if (typing) return
            if (combo && combo === normalizeShortcut(shortcuts.help)) {
              e.preventDefault()
              setHelpOpen(true)
              return
            }
            if (combo && combo === normalizeShortcut(shortcuts.search)) {
              e.preventDefault()
              searchRef.current?.focus?.()
              setSearchOpen(true)
              return
            }
            const twoKeys = SHORTCUT_ACTIONS.map((a) => ({ id: a.id, binding: normalizeShortcut(shortcuts[a.id]) })).filter((x) => x.binding.includes(' '))
            if (pending && Date.now() - pending.at < 1500) {
              const seq = pending.first + ' ' + key
              const hit = twoKeys.find((x) => x.binding === seq)
              pending = null
              if (hit) { e.preventDefault(); runShortcut(hit.id) }
              return
            }
            if (twoKeys.some((x) => x.binding.split(' ')[0] === key)) {
              pending = { at: Date.now(), first: key }
              return
            }
            if (key === 'g') pending = { at: Date.now(), first: key }
          }
          window.addEventListener('keydown', onKey)
          return () => window.removeEventListener('keydown', onKey)
        }, [themeMode, shortcuts])
        const commandList = () => [
          { label: L('新建人物卡', 'New persona card'), icon: 'plus', run: () => openCreate() },
          { label: '用向导新建', icon: 'spark', run: () => openWizard() },
          { label: '打开参数设置', icon: 'edit', run: () => setTab('params') },
          { label: '打开运行状态', icon: 'chart', run: () => { setAdvanced(true); setTab('status') } },
          { label: '打开数据/备份', icon: 'memory', run: () => { setAdvanced(true); setTab('data') } },
          { label: '打开房间模式', icon: 'relation', run: () => setTab('rooms') },
          { label: '切换主题（当前' + THEME_LABEL[themeMode] + '）', icon: 'theme', run: () => cycleTheme() },
          { label: '打开全局搜索', icon: 'search', run: () => { setSearchOpen(true); searchRef.current?.focus?.() } },
          { label: '刷新人物卡列表', icon: 'refresh', run: () => loadCards() },
          ...cards.slice(0, 8).map((c) => ({ label: '打开人物卡：' + c.name, icon: 'cards', run: () => openCardDetail(c.id) })),
        ]
        const runSearch = async (q) => { setSearchQ(q); if (!q.trim()) { setSearchRes(null); setSearchOpen(true); return } try { const r = await call('api/dsh-mind/diagnostics', { op: 'search', q }); if (r.ok) { setSearchRes(r); setSearchOpen(true) } } catch { /* ignore */ } }
        const [onboarded, setOnboarded] = React.useState(() => { try { return localStorage.getItem('dsh-mind.onboarded') === '1' } catch { return false } })
        const [memView, setMemView] = React.useState('all')
        const [healthData, setHealthData] = React.useState(null)
        const [mediaRef, setMediaRef] = React.useState('')
        const [mediaDesc, setMediaDesc] = React.useState('')
        const [mediaItems, setMediaItems] = React.useState([])
        // v43 F42：卡面（封面/头像）本地设置。后端当前没有这两个字段，因此只存 localStorage，并明确回退首字。
        const [mediaCover, setMediaCover] = React.useState('')
        const [mediaAvatar, setMediaAvatar] = React.useState('')
        const [mediaMsg, setMediaMsg] = React.useState('')
        const [consistency, setConsistency] = React.useState(null)
        const [activityFocus, setActivityFocus] = React.useState(null)
        const [memTemp, setMemTemp] = React.useState(null)
        const [memQuar, setMemQuar] = React.useState([])
        const [memPage, setMemPage] = React.useState(1)
        const [memQuery, setMemQuery] = React.useState('')
        const [memPerson, setMemPerson] = React.useState('')
        const [memFrom, setMemFrom] = React.useState('')
        const [memTo, setMemTo] = React.useState('')
        const [door, setDoor] = React.useState(null)
        const [segDetail, setSegDetail] = React.useState(null)
        const [memLoading, setMemLoading] = React.useState(false)
        const [cardLearn, setCardLearn] = React.useState(null)
        const [cardTeach, setCardTeach] = React.useState(null)
        const [cardTaught, setCardTaught] = React.useState([])
        const [teachTarget, setTeachTarget] = React.useState('')
        const [cardPresence, setCardPresence] = React.useState(null)
        const [relList, setRelList] = React.useState([])
        const [relGraph, setRelGraph] = React.useState(null)
        const [relAutoOn, setRelAutoOn] = React.useState(false)
        const [repairItems, setRepairItems] = React.useState([])
        const [healthRelItems, setHealthRelItems] = React.useState([])
        const [personsList, setPersonsList] = React.useState(null)
        const [relPick, setRelPick] = React.useState('')
        const [relKind, setRelKind] = React.useState('friend')
        const [relStrength, setRelStrength] = React.useState('0.5')
        const [relNotice, setRelNotice] = React.useState('')
        const loadGrowth = React.useCallback(async () => {
          try { const r = await call('api/dsh-mind/growth', { op: 'list' }); if (!r.ok) throw new Error(r.error ?? 'unknown'); setGrowData(r); setGrowError(null) } catch (e) { setGrowError(String(e.message ?? e)) }
        }, [])
        const loadLearn = React.useCallback(async () => {
          try { const r = await call('api/dsh-mind/learn', { op: 'list' }); if (!r.ok) throw new Error(r.error ?? 'unknown'); setLearnData(r); setLearnError(null) } catch (e) { setLearnError(String(e.message ?? e)) }
        }, [])
        const loadPeople = React.useCallback(async () => {
          try { const r = await call('api/dsh-mind/persons', { op: 'list' }); if (!r.ok) throw new Error(r.error ?? 'unknown'); setPeopleData(r.persons ?? []); } catch (e) { setError(String(e.message ?? e)) }
        }, [])
        const openPerson = React.useCallback(async (id) => {
          try {
            const r = await call('api/dsh-mind/persons', { op: 'get', id })
            if (!r.ok) throw new Error(r.error ?? 'unknown')
            setPersonDetail(r.person)
            setPersonMemories(null)
            const m = await call('api/dsh-mind/persons', { op: 'memories', id })
            if (m.ok) setPersonMemories(m.memories ?? [])
          } catch (e) {
            setError(String(e.message ?? e))
          }
        }, [])
        const confirmInterest = React.useCallback(async (topic) => {
          try {
            const r = await call('api/dsh-mind/learn', { op: 'confirm', topic })
            if (!r.ok) throw new Error(r.error ?? '失败')
            await loadLearn()
            setNotice('已确认兴趣：' + topic, { undoLabel: '撤销', onUndo: async () => {
              try {
                const back = await call('api/dsh-mind/learn', { op: 'confirm', topic, status: 'retired' })
                if (!back.ok) throw new Error(back.error ?? '撤销失败')
                await loadLearn()
                setNotice('已撤销确认：' + topic)
              } catch (e3) { setNotice('撤销失败：' + (e3.message ?? e3)) }
            } })
          } catch (e) { setError(String(e.message ?? e)) }
        }, [loadLearn])
        const promoteFact = React.useCallback(async (id) => {
          try { await call('api/dsh-mind/learn', { op: 'promote', id }); await loadLearn() } catch (e) { setError(String(e.message ?? e)) }
        }, [loadLearn])
        const removePerson = React.useCallback(async (id) => {
          try { await call('api/dsh-mind/persons', { op: 'delete', id }); setPersonDetail(null); await loadPeople() } catch (e) { setError(String(e.message ?? e)) }
        }, [loadPeople])
        const revertLatest = React.useCallback(async () => {
          const history = growData?.history ?? []
          if (!history.length) return
          const at = new Date(Date.parse(history[0].at) - 1).toISOString()
          try { await call('api/dsh-mind/growth', { op: 'revert', at }); await loadGrowth() } catch (e) { setError(String(e.message ?? e)) }
        }, [growData, loadGrowth])
        // 房间页状态（P5）
      const [rooms, setRooms] = React.useState(null)
        const [roomUnread, setRoomUnread] = React.useState({})
      const [roomId, setRoomId] = React.useState('')
      const [roomData, setRoomData] = React.useState(null)
        const [roomGroup, setRoomGroup] = React.useState(null)
        const [roomGroupCard, setRoomGroupCard] = React.useState('')
      const [roomDraftName, setRoomDraftName] = React.useState('')
      const [roomText, setRoomText] = React.useState('')
      const [roomBusy, setRoomBusy] = React.useState(false)
      const [roomError, setRoomError] = React.useState(null)
      const [roomNotice, setRoomNotice] = React.useState(null)
      const [roomConfirm, setRoomConfirm] = React.useState(null)
      const [roomAddCard, setRoomAddCard] = React.useState('')
      const [roomAuto, setRoomAuto] = React.useState(false)
      const [roomCap, setRoomCap] = React.useState('0')
      const [roomAlias, setRoomAlias] = React.useState({})
      const [roomCooldown, setRoomCooldown] = React.useState('0')
      const [roomMsgLimit, setRoomMsgLimit] = React.useState(50)
      const [roomClearStep, setRoomClearStep] = React.useState(false)
      // 导入页状态
      const [impMode, setImpMode] = React.useState('A')
      const [impText, setImpText] = React.useState('')
      const [impAck, setImpAck] = React.useState(false)
      const [impLocalFallback, setImpLocalFallback] = React.useState(false)
      const [impCardId, setImpCardId] = React.useState('')
      const [impResult, setImpResult] = React.useState(null)
      const [impError, setImpError] = React.useState(null)
      const [impBusy, setImpBusy] = React.useState(false)
      // 首启页状态
      const [obName, setObName] = React.useState('')
      const [obAddr, setObAddr] = React.useState('')
      const [obResult, setObResult] = React.useState(null)
      const [obError, setObError] = React.useState(null)
      const [obBusy, setObBusy] = React.useState(false)
      // 查记忆页状态
      const [rqQuery, setRqQuery] = React.useState('')
      const [rqResult, setRqResult] = React.useState(null)
      const [rqError, setRqError] = React.useState(null)
      const [rqBusy, setRqBusy] = React.useState(false)
      const [rqCardId, setRqCardId] = React.useState('')
      // 「对她说一句」回执
      const [rtText, setRtText] = React.useState('')
      const [rtReceipt, setRtReceipt] = React.useState(null)
      const [rtError, setRtError] = React.useState(null)
      const [rtBusy, setRtBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [notice, setNoticeState] = React.useState(null)
        // v42 F60：Toast 栈（可撤销）。最多保留 3 条，避免堆满屏幕。
        const [toasts, setToasts] = React.useState([])
        const toastSeq = React.useRef(0)
        // v42 F61：确认弹窗携带真实 diff 行（没有数据时为空，不补造）。
        const [confirmBox, setConfirmBox] = React.useState(null)
        const askConfirm = (title, message, onOk, options) => setConfirmBox({ title, message, onOk, ...(options ?? {}) })
        const dismissToast = (id) => setToasts((xs) => xs.filter((t) => t.id !== id))
        const pushToast = (msg, opts) => {
          if (!msg) return
          toastSeq.current += 1
          const item = { id: 't' + toastSeq.current, msg: String(msg), undoLabel: opts?.undoLabel, onUndo: opts?.onUndo }
          setToasts((xs) => [...xs, item].slice(-3))
          if (typeof setTimeout === 'function') setTimeout(() => dismissToast(item.id), opts?.undoLabel ? 9000 : 4000)
        }
        const undoToast = (item) => {
          dismissToast(item.id)
          try { item.onUndo?.() } catch { /* 撤销失败不打断当前界面 */ }
        }
        const setNotice = (msg, opts) => { const m = msg ? humanError(msg) : msg; setNoticeState(m); if (m) pushToast(m, opts) }
        React.useEffect(() => { const id = cardDetailData?.card?.id; if (!id) return undefined; try { localStorage.setItem('dsh-mind.memView.' + id, memView) } catch { /* ignore */ } }, [memView, cardDetailData])
      const [busy, setBusy] = React.useState(false)
      const [form, setForm] = React.useState(null) // null = 列表态；对象 = 表单态
        const [formSimple, setFormSimple] = React.useState(true)
      const [lintResult, setLintResult] = React.useState(null)
      const [aiSuggestions, setAiSuggestions] = React.useState([])
      const [trialResult, setTrialResult] = React.useState(null)
      const [ruleAi, setRuleAi] = React.useState([])
        const [ruleUndo, setRuleUndo] = React.useState(null)
        const [ruleHist, setRuleHist] = React.useState([])
        const [goals, setGoals] = React.useState([])
        const [valuesList, setValuesList] = React.useState([])
        const [goalText, setGoalText] = React.useState('')
        const [goalDue, setGoalDue] = React.useState('')
        const [acts, setActs] = React.useState([])
        const [studyNotes, setStudyNotes] = React.useState([])
        const [studyText, setStudyText] = React.useState('')
        const [actText, setActText] = React.useState('')
        const [bds, setBds] = React.useState([])
        const [chapters, setChapters] = React.useState([])
        const [chapterText, setChapterText] = React.useState('')
        const [bdText, setBdText] = React.useState('')
        const [journals, setJournals] = React.useState([])
        const [growthView, setGrowthView] = React.useState('long')
        const initialSettingsView = (() => { try { return localStorage.getItem('dsh-mind.settingsView') || 'persona' } catch { return 'persona' } })()
        const [settingsView, setSettingsView] = React.useState(initialSettingsView)
        const [settingsSeen, setSettingsSeen] = React.useState(() => ({ [initialSettingsView]: true }))
        React.useEffect(() => { try { localStorage.setItem('dsh-mind.settingsView', settingsView) } catch { /* ignore */ } }, [settingsView])
        const [digestData, setDigestData] = React.useState(null)
        const [collectionsData, setCollectionsData] = React.useState([])
        const [quizItems, setQuizItems] = React.useState([])
        const [quizShow, setQuizShow] = React.useState({})
        const [timelineItems, setTimelineItems] = React.useState([])
        const [feedItems, setFeedItems] = React.useState([])
        const [dailyQ, setDailyQ] = React.useState('')
        const [statusData, setStatusData] = React.useState(null)
        const [statusHist, setStatusHist] = React.useState([])
        const [calendarItems, setCalendarItems] = React.useState([])
        const [capsText, setCapsText] = React.useState('')
        const [cmdItems, setCmdItems] = React.useState([])
        const [capsItems, setCapsItems] = React.useState([])
        const [calTitle, setCalTitle] = React.useState('')
        const [reminderItems, setReminderItems] = React.useState([])
        const [draftItems, setDraftItems] = React.useState([])
        const [outboxItems, setOutboxItems] = React.useState([])
        const [outboxText, setOutboxText] = React.useState('')
        const [todayItems, setTodayItems] = React.useState([])
      const [diagResult, setDiagResult] = React.useState(null)
      const [replyTraces, setReplyTraces] = React.useState([])
        const [explainQ, setExplainQ] = React.useState('')
        const [explainRes, setExplainRes] = React.useState(null)
        const [probeResult, setProbeResult] = React.useState(null)
        const [probeHist, setProbeHist] = React.useState([])
      const [wizard, setWizard] = React.useState(null)
      const [wizardLint, setWizardLint] = React.useState(null)
        const [wizardTemplates, setWizardTemplates] = React.useState([])
      const [confirmId, setConfirmId] = React.useState(null)

      // ── v42 F51–F71 新增状态（全部真实数据；缺接口时给空态/静态说明）──
      const [helpOpen, setHelpOpen] = React.useState(false)
      const [paramQ, setParamQ] = React.useState('')
      const [formErrors, setFormErrors] = React.useState({})
      const [draftInfo, setDraftInfo] = React.useState(null)
      const [guideOpen, setGuideOpen] = React.useState(false)
      const [guideStep, setGuideStep] = React.useState(1)
      const [guideDone, setGuideDone] = React.useState(() => { try { return localStorage.getItem('dsh-mind.guide.v42') === '1' } catch { return false } })
      const [roomPresence, setRoomPresence] = React.useState({})
      const [roomPresenceBusy, setRoomPresenceBusy] = React.useState(false)
      const [roomGlobalPresence, setRoomGlobalPresence] = React.useState(null)
      // v43 F59：各子区块自己的错误与就地重试，不把局部失败混成整页错误。
      const [learnError, setLearnError] = React.useState(null)
      const [growError, setGrowError] = React.useState(null)
      const [relError, setRelError] = React.useState(null)
      const [cardLearnError, setCardLearnError] = React.useState(null)
      const [graphZoom, setGraphZoom] = React.useState(1)
      const [graphPan, setGraphPan] = React.useState({ x: 0, y: 0 })
      const [graphSelected, setGraphSelected] = React.useState('')
      const [graphFocus, setGraphFocus] = React.useState(0)
      const [graphKind, setGraphKind] = React.useState('all')
      const graphDrag = React.useRef(null)
      const graphPinch = React.useRef(null)
      const [channelStatus, setChannelStatus] = React.useState(null)
      const [channelStatusBusy, setChannelStatusBusy] = React.useState(false)
      const [channelStatusError, setChannelStatusError] = React.useState(null)
      const [tokenChannel, setTokenChannel] = React.useState('qq')
      const [tokenOpen, setTokenOpen] = React.useState(false)
      const [tokenStatus, setTokenStatus] = React.useState(null)
      const [tokenItems, setTokenItems] = React.useState([])
      const [tokenPlain, setTokenPlain] = React.useState('')
      const [tokenBusy, setTokenBusy] = React.useState(false)
      const [tokenError, setTokenError] = React.useState(null)
      const [listLimit, setListLimit] = React.useState(24)
      const [quickName, setQuickName] = React.useState('')
      const [quickOne, setQuickOne] = React.useState('')
      const [quickBusy, setQuickBusy] = React.useState(false)
        // v43 F65：列表 roving tabindex（只有当前卡可 Tab 到，方向键在卡间移动）。
        const [rovingCard, setRovingCard] = React.useState(0)
        const [quickFocus, setQuickFocus] = React.useState(0)
      const swipeRef = React.useRef(null)
      // v42 F66：触控手势（左滑下一 tab / 右滑返回；列表卡右滑打开详情）。
      const swipeHandlers = (onRight, onLeft) => ({
        onTouchStart: (ev) => { const t = ev?.touches?.[0]; swipeRef.current = t ? { x: Number(t.clientX) || 0, y: Number(t.clientY) || 0 } : null },
        onTouchEnd: (ev) => {
          const s = swipeRef.current
          swipeRef.current = null
          const t = ev?.changedTouches?.[0]
          if (!s || !t) return
          const dx = (Number(t.clientX) || 0) - s.x
          const dy = (Number(t.clientY) || 0) - s.y
          if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return
          if (dx > 0) onRight?.()
          else onLeft?.()
        },
      })

      const copyValue = async (text, okMsg) => {
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) { await navigator.clipboard.writeText(String(text)); setNotice(okMsg) }
          else setNotice(okMsg + '：' + String(text))
        } catch { setNotice('复制失败：' + String(text)) }
      }
      const printView = () => {
        try {
          const printer = typeof window !== 'undefined' ? window['print'] : undefined
          if (typeof printer === 'function') { printer.call(window); setNotice('已调起打印：导航与工具条会被打印样式隐藏') }
          else setNotice('当前环境不支持打印')
        } catch (e) { setNotice('打印失败：' + (e.message ?? e)) }
      }
      const exportCardJson = (d) => {
        const payload = cardExportPayload(d)
        const stamp = String(payload.at).replace(/[:.]/g, '-')
        const ok = downloadBlobFile('dsh-mind-card-' + String(payload.card.name || payload.card.id || 'card') + '-' + stamp + '.json', payload)
        if (ok) setNotice('已下载卡导出（不含对话原文 / Cookie / KEK）')
        else setNotice(`当前环境不能直接下载；导出内容已生成：${payload.card.name || payload.card.id} · 关系 ${payload.relations.length} 条 · 记忆 ${payload.stats.memories} 条`)
      }
      const downloadDiagPack = React.useCallback(async () => {
        try {
          setDiagBusy(true)
          const r = await call('api/dsh-mind/diagnostics', { op: 'diagPack' })
          if (!r.ok) throw new Error(r.error ?? '诊断包生成失败')
          const payload = { ...r }
          delete payload.file
          const stamp = String(r.at ?? new Date().toISOString()).replace(/[:.]/g, '-')
          const ok = downloadBlobFile('dsh-mind-diag-' + stamp + '.json', payload)
          if (r.file) setDiagPackFile(r.file)
          setDiagNote((ok ? '诊断包已下载：' : '诊断包已生成（当前环境不能直接下载）：') + String(r.file ?? '') + '；不含记忆正文/Cookie/KEK')
        } catch (e) { setDiagError(String(e.message ?? e)) } finally { setDiagBusy(false) }
      }, [])
      const loadChannelStatus = React.useCallback(async () => {
        setChannelStatusBusy(true)
        setChannelStatusError(null)
        try {
          const [l, h, o, i] = await Promise.all([
            call('api/dsh-mind/channels', { op: 'list' }),
            call('api/dsh-mind/channels', { op: 'health' }),
            call('api/dsh-mind/channels', { op: 'outbox', limit: 20 }),
            call('api/dsh-mind/channels', { op: 'inbox', limit: 10 }),
          ])
          if (!l.ok) throw new Error(l.error ?? '通道列表加载失败')
          setChannelStatus({ config: l.config ?? {}, adapters: l.adapters ?? [], health: h.adapters ?? [], outbox: o.items ?? [], inbox: i.items ?? [] })
        } catch (e) { setChannelStatusError(String(e.message ?? e)) } finally { setChannelStatusBusy(false) }
      }, [])
      const loadTokenPanel = React.useCallback(async (channel) => {
        const ch = channel ?? tokenChannel
        setTokenOpen(true)
        setTokenBusy(true)
        setTokenError(null)
        try {
          const r = await call('api/dsh-mind/channels', { op: 'tokens', channel: ch })
          if (!r.ok) throw new Error(r.error ?? '令牌状态加载失败')
          setTokenStatus(r.status ?? null)
          setTokenItems(r.items ?? [])
        } catch (e) { setTokenError(String(e.message ?? e)) } finally { setTokenBusy(false) }
      }, [tokenChannel])
      const rotateTokenUi = (channel) => {
        const ch = channel ?? tokenChannel
        askConfirm('轮换通道令牌', `给「${ch}」生成新 token；旧 token 进入宽限期后失效。明文只会显示这一次。`, async () => {
          setTokenBusy(true)
          setTokenError(null)
          try {
            const r = await call('api/dsh-mind/channels', { op: 'rotateToken', channel: ch })
            if (!r.ok) throw new Error(r.reason ?? r.error ?? '轮换失败')
            setTokenPlain(r.token ?? '')
            await loadTokenPanel(ch)
            setNotice(`已轮换 ${ch} → v${r.version}（旧 token 宽限到 ${String(r.graceUntil ?? '—').slice(11, 16)}）`)
          } catch (e) { setTokenError(String(e.message ?? e)); setNotice('轮换失败：' + (e.message ?? e)) } finally { setTokenBusy(false) }
        }, { diff: [{ label: `通道 ${ch}`, before: tokenStatus?.activeVersion ? `当前 v${tokenStatus.activeVersion}（${tokenStatus.activePrefix || '前缀不可用'}）` : '当前没有 token', after: '新 token active；旧版进入宽限期' }], okLabel: '轮换' })
      }
      const revokeTokenUi = (version) => {
        const ch = tokenChannel
        askConfirm('撤销通道令牌', version ? `撤销「${ch}」的 v${version}？撤销后立即失效。` : `撤销「${ch}」的全部 token？撤销后立即失效。`, async () => {
          setTokenBusy(true)
          setTokenError(null)
          try {
            const r = await call('api/dsh-mind/channels', { op: 'revokeToken', channel: ch, version: version ?? null })
            if (!r.ok) throw new Error(r.reason ?? r.error ?? '撤销失败')
            if (version == null) setTokenPlain('')
            await loadTokenPanel(ch)
            setNotice(version ? `已撤销 v${version}` : `已撤销 ${r.revoked ?? 0} 个版本`)
          } catch (e) { setTokenError(String(e.message ?? e)); setNotice('撤销失败：' + (e.message ?? e)) } finally { setTokenBusy(false) }
        }, { diff: [{ label: `通道 ${ch}`, before: version ? `v${version} 活动/宽限` : `活动 ${tokenStatus?.counts?.active ?? 0} 个`, after: '立即失效（revoked）' }], okLabel: '撤销' })
      }
      const loadRoomPresence = React.useCallback(async () => {
        if (!roomData) return
        setRoomPresenceBusy(true)
        try {
          const gp = await call('api/dsh-mind/diagnostics', { op: 'presence' })
          if (gp.ok) setRoomGlobalPresence(gp.presence ?? null)
          const results = {}
          for (const id of roomData.participants ?? []) {
            try { const r = await call('api/dsh-mind/diagnostics', { op: 'wakeSelfTest', cardId: id }); if (r.ok) results[id] = r } catch { /* 单卡失败保留「未检查」，不编造 */ }
          }
          setRoomPresence(results)
        } catch (e) { setRoomError('在场检查失败：' + (e.message ?? e)) } finally { setRoomPresenceBusy(false) }
      }, [roomData])
      const graphPoint = (ev) => {
        const t = ev?.touches?.[0] ?? ev
        const x = Number(t?.clientX)
        const y = Number(t?.clientY)
        return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
      }
      const graphPanStart = (ev) => { const p = graphPoint(ev); if (p) graphDrag.current = { ...p, pan: { ...graphPan } } }
      const graphPanMove = (ev) => { const s = graphDrag.current; if (!s) return; const p = graphPoint(ev); if (!p) return; setGraphPan({ x: s.pan.x + p.x - s.x, y: s.pan.y + p.y - s.y }) }
      const graphPanEnd = () => { graphDrag.current = null }

      // v42 F65：弹窗焦点陷阱 + 关闭后还原焦点（只在真实 DOM 环境生效）。
      React.useEffect(() => {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const dialogOpen = commandOpen || Boolean(confirmBox) || Boolean(albumPreview) || helpOpen || guideOpen
        if (!dialogOpen) return undefined
        const prev = document.activeElement
        const selectors = 'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])'
        const getDialog = () => document.querySelector('.dsh-mind-page [role="dialog"]') ?? document.querySelector('[role="dialog"]')
        const timer = setTimeout(() => {
          try {
            const dlg = getDialog()
            const first = dlg?.querySelector?.(selectors)
            if (first && typeof first.focus === 'function') first.focus()
          } catch { /* ignore */ }
        }, 0)
        const onKey = (e) => {
          if (e.key !== 'Tab') return
          try {
            const dlg = getDialog()
            const list = dlg && dlg.querySelectorAll ? Array.from(dlg.querySelectorAll(selectors)) : []
            if (!list.length) return
            const first = list[0]
            const last = list[list.length - 1]
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
          } catch { /* ignore */ }
        }
        document.addEventListener('keydown', onKey)
        return () => {
          clearTimeout(timer)
          document.removeEventListener('keydown', onKey)
          try { if (prev && typeof prev.focus === 'function') prev.focus() } catch { /* ignore */ }
        }
      }, [commandOpen, confirmBox, albumPreview, helpOpen, guideOpen])

      const loadCards = React.useCallback(async () => {
        try {
          const r = await call('api/dsh-mind/cards', { op: 'list' })
          if (!r.ok) throw new Error(r.error ?? 'unknown')
          setCards(r.cards ?? [])
          setStats(r.stats ?? null)
          setCardStats(r.cardStats ?? {})
          setPending(r.pending ?? {})
          setError(null)
        } catch (e) {
          setError(String(e.message ?? e))
        }
      }, [])

      const loadParams = React.useCallback(async () => {
        try {
          const r = await call('api/dsh-mind/params', {})
          if (!r.ok) throw new Error(r.error ?? 'unknown')
          setParams(r)
          setError(null)
        } catch (e) {
          setError(String(e.message ?? e))
        }
      }, [])

      React.useEffect(() => {
        loadCards()
      }, [loadCards])
      const loadStatus = React.useCallback(async () => {
        try {
          const r = await call('api/dsh-mind/status', {})
          if (!r.ok) throw new Error(r.error ?? 'unknown')
          setStatus(r)
          setError(null)
        } catch (e) {
          setError(String(e.message ?? e))
        }
      }, [])
      React.useEffect(() => {
        if (tab === 'params' && params === null) loadParams()
      }, [tab, params, loadParams])
        const exportSettings = async () => { try { const r = await call('api/dsh-mind/params', { op: 'exportSettings' }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); const blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'dsh-mind-settings.json'; a.click(); URL.revokeObjectURL(url); setParamNotice(L('设置已导出', 'Settings exported')) } catch (e) { setParamNotice(L('导出失败：', 'Export failed: ') + (e.message ?? e)) } }
        const importSettings = async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const raw = window.prompt('粘贴设置 JSON'); if (!raw) return; const data = JSON.parse(raw); const r = await call('api/dsh-mind/params', { op: 'importSettings', data }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setParamNotice('已导入 ' + r.imported + ' 项'); await loadParams() } catch (e) { setParamNotice(L('导入失败：', 'Import failed: ') + (e.message ?? e)) } }
        const saveParam = async (d, override) => {
          try {
            const raw = override ?? paramEdit[d.key] ?? String(d.value)
            const before = d.value
            const r = await call('api/dsh-mind/params', { op: 'set', key: d.key, value: Number(raw) })
            if (!r.ok) throw new Error(r.error === 'out_of_range' ? `范围 ${d.min} – ${d.max}` : (r.error ?? L('失败', 'Failed')))
            setParamNotice(`已保存：${d.label} = ${r.value}${r.envLocked ? '（但被环境变量覆盖）' : ''}`)
            setParamEdit((x) => ({ ...x, [d.key]: undefined }))
            await loadParams()
            // v42 F60：参数保存可撤销（写回真实旧值，不是假撤销）。
            if (Number(before) !== Number(r.value)) {
              setNotice(`已保存：${d.label} = ${r.value}`, {
                undoLabel: '撤销',
                onUndo: async () => {
                  try {
                    const back = await call('api/dsh-mind/params', { op: 'set', key: d.key, value: Number(before) })
                    if (!back.ok) throw new Error(back.error ?? '撤销失败')
                    setParamNotice(`已撤销：${d.label} 恢复为 ${before}`)
                    await loadParams()
                  } catch (e) { setParamNotice('撤销失败：' + (e.message ?? e)) }
                },
              })
            }
          } catch (e) {
            setParamNotice(`失败：${e.message ?? e}`)
          }
        }
      React.useEffect(() => {
        if (tab === 'status' && status === null) loadStatus()
      }, [tab, status, loadStatus])
        // ── 房间（P5）：造房、发言、看消息（私密只显示 ***）────────
        const loadRoomUnread = React.useCallback(async () => { try { const r = await call('api/dsh-mind/rooms', { op: 'roomUnread' }); if (r.ok) setRoomUnread(Object.fromEntries((r.items ?? []).map((x) => [x.roomId, x.unread]))) } catch { /* ignore */ } }, [])
        const loadRooms = React.useCallback(async () => {
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'list' })
            if (!r.ok) throw new Error(r.error ?? 'unknown')
            setRooms(r.rooms ?? []); loadRoomUnread()
            setRoomError(null)
          } catch (e) {
            setRoomError(String(e.message ?? e))
          }
        }, [])
        const openRoom = React.useCallback(async (id) => {
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'get', id })
            if (!r.ok) throw new Error(r.error ?? 'unknown')
            setRoomId(id)
            setRoomData(r.room)
            setRoomAuto(Boolean(r.room.auto))
            setRoomCap(String(r.room.cap ?? 0))
            setRoomAlias(r.room.aliases ?? {})
            setRoomCooldown(String(Math.round((r.room.cooldownMs ?? 0) / 1000)))
            setRoomMsgLimit(50)
            setRoomClearStep(false)
            setRoomError(null)
          } catch (e) {
            setRoomError(String(e.message ?? e))
          }
        }, [])
        const createRoom = React.useCallback(async () => {
          setRoomBusy(true)
          try {
            const r = await call('api/dsh-mind/rooms', {
              op: 'create',
              name: roomDraftName.trim() || L('房间', 'Room'),
              participants: cards.filter((c) => c.bound).slice(0, 2).map((c) => c.id),
            })
            if (!r.ok) throw new Error(r.error ?? 'unknown')
            setRoomDraftName('')
            await loadRooms()
            await openRoom(r.room.id)
          } catch (e) {
            setRoomError(String(e.message ?? e))
          } finally {
            setRoomBusy(false)
          }
        }, [roomDraftName, cards, loadRooms, openRoom])
        const sendRoom = React.useCallback(async () => {
          if (!roomId || !roomText.trim()) return
          setRoomBusy(true)
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'post', id: roomId, senderKind: 'user', senderId: 'user', text: roomText })
            if (!r.ok) throw new Error(r.error ?? 'unknown')
            const rr = await call('api/dsh-mind/rooms', { op: 'relay', id: roomId, messageId: r.message.id })
            setRoomNotice(rr.ok ? `已投递 ${(rr.delivered ?? []).length} / 排队 ${(rr.queued ?? []).length}` : `投递失败：${rr.error ?? 'unknown'}`)
            setRoomText('')
            await openRoom(roomId)
          } catch (e) {
            setRoomError(String(e.message ?? e))
          } finally {
            setRoomBusy(false)
          }
        }, [roomId, roomText, openRoom])
        React.useEffect(() => {
          if (tab === 'rooms' && rooms === null) loadRooms()
        }, [tab, rooms, loadRooms])
        const deleteRoomNow = React.useCallback(async (id) => {
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'delete', id })
            if (!r.ok) throw new Error(r.error ?? L('删除失败', 'Delete failed'))
            setRoomConfirm(null)
            setRoomData(null)
            setRoomNotice(`已删除房间（${r.removedMessages ?? 0} 条消息）`)
            await loadRooms()
          } catch (e) {
            setRoomError(String(e.message ?? e))
          }
        }, [loadRooms])
        const addParticipant = React.useCallback(async (id) => {
          if (!roomId || !id) return
          const prev = [...(roomData?.participants ?? [])]
          const next = [...prev, id]
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'setParticipants', id: roomId, participants: next })
            if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
            setRoomData(r.room)
            setRoomAddCard('')
            await loadRooms()
            setNotice('已加入房间参与者', { undoLabel: '撤销', onUndo: async () => {
              try {
                const back = await call('api/dsh-mind/rooms', { op: 'setParticipants', id: roomId, participants: prev })
                if (!back.ok) throw new Error(back.error ?? '撤销失败')
                await openRoom(roomId)
                await loadRooms()
                setNotice('已撤销加入')
              } catch (e3) { setRoomError('撤销失败：' + (e3.message ?? e3)) }
            } })
          } catch (e) {
            setRoomError(String(e.message ?? e))
          }
        }, [roomId, roomData, loadRooms, openRoom])
        const removeParticipant = React.useCallback(async (id) => {
          if (!roomId) return
          const prev = [...(roomData?.participants ?? [])]
          const next = prev.filter((x) => x !== id)
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'setParticipants', id: roomId, participants: next })
            if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
            setRoomData(r.room)
            await loadRooms()
            setNotice('已移出房间参与者', { undoLabel: '撤销', onUndo: async () => {
              try {
                const back = await call('api/dsh-mind/rooms', { op: 'setParticipants', id: roomId, participants: prev })
                if (!back.ok) throw new Error(back.error ?? '撤销失败')
                await openRoom(roomId)
                await loadRooms()
                setNotice('已撤销移除')
              } catch (e3) { setRoomError('撤销失败：' + (e3.message ?? e3)) }
            } })
          } catch (e) {
            setRoomError(String(e.message ?? e))
          }
        }, [roomId, roomData, loadRooms, openRoom])
        const saveRoomOptions = React.useCallback(async () => {
          if (!roomId) return
          const prev = { auto: Boolean(roomData?.auto), cap: Number(roomData?.cap ?? 0), cooldownMs: Number(roomData?.cooldown_ms ?? 0) }
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'setOptions', id: roomId, auto: roomAuto, cap: Number(roomCap) || 0, cooldownMs: (Number(roomCooldown) || 0) * 1000 })
            if (!r.ok) throw new Error(r.error === 'auto_requires_cap' ? '自动接力需要先设轮次上限（≥1）' : (r.error ?? L('保存失败', 'Save failed')))
            setRoomData(r.room)
            setRoomAuto(Boolean(r.room.auto))
            setRoomCap(String(r.room.cap ?? 0))
            setRoomNotice('房间选项已保存')
            await loadRooms()
            setNotice('房间选项已保存', { undoLabel: '撤销', onUndo: async () => {
              try {
                const back = await call('api/dsh-mind/rooms', { op: 'setOptions', id: roomId, auto: prev.auto, cap: prev.cap, cooldownMs: prev.cooldownMs })
                if (!back.ok) throw new Error(back.error ?? '撤销失败')
                await openRoom(roomId)
                await loadRooms()
                setNotice('已恢复房间选项')
              } catch (e3) { setRoomError('撤销失败：' + (e3.message ?? e3)) }
            } })
          } catch (e) {
            setRoomError(String(e.message ?? e))
          }
        }, [roomId, roomAuto, roomCap, roomCooldown, roomData, loadRooms, openRoom])
        const wakeRoomCard = React.useCallback(async (cardId) => {
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'wake', id: roomId, cardId })
            if (!r.ok) throw new Error(r.error ?? '唤醒失败')
            setRoomNotice(`唤醒：投递 ${r.delivered ?? 0} 条，剩余 ${r.pending ?? 0} 条`)
            await loadRooms()
          } catch (e) { setRoomError(String(e.message ?? e)) }
        }, [roomId, loadRooms])
        const wakeSelfTest = React.useCallback(async (id) => {
          try {
            const r = await call('api/dsh-mind/diagnostics', { op: 'wakeSelfTest', cardId: id })
            if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
            setRoomNotice(`唤醒自检：${r.ready ? '就绪' : '未就绪'}（会话 ${r.sessionId ? '有' : L('无', 'None')}，活体 ${r.liveAgent ? '在' : '不在'}）`)
          } catch (e) { setRoomError(String(e.message ?? e)) }
        }, [])
        const saveRoomAliases = React.useCallback(async (id) => {
          if (!roomId) return
          try {
            const arr = String(roomAlias[id] ?? '').split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)
            const next = { ...(roomData?.aliases ?? {}), [id]: arr }
            const r = await call('api/dsh-mind/rooms', { op: 'setOptions', id: roomId, aliases: next })
            if (!r.ok) throw new Error(r.error ?? L('保存失败', 'Save failed'))
            setRoomData(r.room)
            setRoomAlias(r.room.aliases ?? {})
            setRoomNotice('别名已保存')
          } catch (e) { setRoomError(String(e.message ?? e)) }
        }, [roomId, roomAlias, roomData, loadRooms])
        const clearRoomMessages = React.useCallback(async () => {
          if (!roomId) return
          try {
            const r = await call('api/dsh-mind/rooms', { op: 'clearMessages', id: roomId })
            if (!r.ok) throw new Error(r.error ?? '清空失败')
            setRoomClearStep(false)
            setRoomNotice(`已清空 ${r.removed} 条消息`)
            await loadRooms()
            const g = await call('api/dsh-mind/rooms', { op: 'get', id: roomId })
            if (g.ok) setRoomData(g.room)
          } catch (e) { setRoomError(String(e.message ?? e)) }
        }, [roomId, loadRooms])
        const exportRoom = React.useCallback(() => {
          try {
            const msgs = roomData?.messages ?? []
            const lines2 = [`# ${roomData?.name ?? L('房间', 'Room')}`]
            for (const m of msgs) lines2.push(`- ${String(m.at ?? '').slice(0, 16).replace('T', ' ')} ${cardName(m.sender?.kind === 'user' ? '' : m.sender?.id)}：${m.masked ? '***' : m.text}`)
            const text = lines2.join('\n')
            if (typeof document === 'undefined' || typeof Blob === 'undefined') { setRoomNotice(text.slice(0, 200)); return }
            const blob = new Blob([text], { type: 'text/markdown' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${roomData?.name ?? 'room'}.md`
            a.click()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
            setRoomNotice('已导出')
          } catch (e) { setRoomError(String(e.message ?? e)) }
        }, [roomData])

        async function loadRoomGroup(id, cardId) { try { const r = await call('api/dsh-mind/rooms', { op: 'groupContext', id, cardId }); if (!r.ok) throw new Error(r.error ?? '失败'); setRoomGroup(r); setRoomGroupCard(cardId) } catch (e2) { setRoomError(String(e2.message ?? e2)) } }
        const roomsView = () => {
          if (!rooms) return SkeletonList({ count: 2 })
          const cardName = (id) => (cards.find((c) => c.id === id)?.name ?? id)
          const bound = (id) => Boolean(cards.find((c) => c.id === id)?.bound)
          return h(
            'div',
            null,
            h(
              'div',
              { style: { ...S.card, background: C.bg2 } },
              h(Info, { text: '房间模式：每张卡用自己的会话与记忆，房间只负责投递和收回。只有已经创建过聊天的卡（已绑定会话）才能拉进来，未绑定的卡不显示。' }),
              h(
                'div',
                { style: { ...S.row, marginTop: 6 } },
                h('input', {
                  style: { ...S.input, flex: 1 },
                  placeholder: '房间名（参与者默认取前两张卡）',
                  value: roomDraftName,
                  onChange: (ev) => setRoomDraftName(ev.target.value),
                }),
                h('button', { style: S.primary, onClick: createRoom, disabled: roomBusy || cards.length === 0 }, '造房'),
              ),
              cards.filter((c) => c.bound).length === 0 ? h('div', { style: { ...S.hint, marginTop: 4 } }, '暂无已绑定的卡：先给一张卡开一个聊天窗口，它才会出现在这里。') : null,
            ),
            roomNotice ? h('div', { style: { ...S.hint, color: C.accent } }, roomNotice) : null,
            RetryNotice({ label: '房间', error: roomError, onRetry: () => { setRoomError(null); if (roomId && roomData) openRoom(roomId); else loadRooms() }, testId: 'retry-room' }),
            rooms.length === 0
              ? EmptyState({ icon: 'relation', title: '暂无房间。', hint: '建一个，把已绑定的卡拉进来就能一起聊。', compact: true, action: h('button', { style: S.primary, onClick: createRoom, disabled: busy }, '新建房间') })
              : rooms.map((r) =>
                  h(
                    'div',
                    { key: r.id, style: { ...S.card, cursor: 'pointer' }, onClick: () => openRoom(r.id) },
                    h(
                      'div',
                      { style: { ...S.row, justifyContent: 'space-between' } },
                      h('div', { style: { fontSize: 12, fontWeight: 600 } }, r.name),
                      h('div', { style: { ...S.row, gap: 6 } },
                        h('span', { style: S.hint }, `${r.participants.length} 人 · ${r.messages} 条${roomUnread[r.id] ? ' · ' + roomUnread[r.id] + ' 未读' : ''}${r.closed_at ? ' · 已关' : ''}`),
                          h('button', {
                            style: S.dangerBtn,
                            onClick: (ev) => {
                              ev?.stopPropagation?.()
                              askConfirm('删除房间', L('确定删除「', 'Delete "') + r.name + '」？房间消息会一起删除，不可恢复。', () => deleteRoomNow(r.id), { diff: [{ label: '房间消息', before: `${r.messages ?? 0} 条`, after: '0 条（不可恢复）' }], okLabel: '确认删除' })
                            },
                          }, L('删除', 'Delete')),
                      ),
                    ),
                  ),
                ),
            roomData
              ? h(
                  'div',
                  { style: { ...S.card, marginTop: 10 } },
                  h('div', { style: { ...S.row, justifyContent: 'space-between', marginBottom: 6 } },
                    h('div', { style: { fontSize: 12, fontWeight: 600 } }, roomData.name),
                    h('div', { style: S.hint }, roomData.closed_at ? '已关房' : `第 ${roomData.rounds ?? 0} 轮`)),
                  h(
                    'div',
                    { style: { marginBottom: 6 } },
                    h('div', { style: { ...S.row, marginBottom: 6 } },
                      h('label', { style: { fontSize: 11, color: C.dim } },
                        h('input', { type: 'checkbox', checked: roomAuto, onChange: (ev) => setRoomAuto(Boolean(ev.target.checked)) }),
                        ' 自动接力（卡与卡互投）',
                      ),
                      h('input', { style: { ...S.input, width: 64 }, type: 'number', min: 0, value: roomCap, onChange: (ev) => setRoomCap(ev.target.value) }),
                      h('span', { style: { fontSize: 11, color: C.dim } }, '冷却秒'),
                      h('input', { style: { ...S.input, width: 56 }, type: 'number', min: 0, value: roomCooldown, onChange: (ev) => setRoomCooldown(ev.target.value) }),
                      h('button', { style: S.ghost, onClick: saveRoomOptions }, '保存选项'),
                      h('button', { style: S.ghost, onClick: exportRoom }, '导出'),
                      h('button', { style: S.ghost, onClick: () => setRoomMsgLimit((n) => n + 50) }, '更早'),
                      h('button', { style: S.dangerBtn, onClick: () => { if (roomClearStep) clearRoomMessages(); else { setRoomClearStep(true); setRoomNotice('再点一次清空消息') } } }, roomClearStep ? '确认清空' : L('清空消息', 'Clear messages')),
                    ),
                    h('div', { style: { ...S.hint, marginBottom: 2 } }, '参与者（只有绑定了会话的卡能真的回话）：'), roomGroup ? h('div', { style: { ...S.hint, color: C.accent } }, '在场（' + (cardName(roomGroupCard)) + '）：' + roomGroup.text) : null,
                    (roomData.participants ?? []).map((id) =>
                      h(
                        'div',
                        { key: id, style: { ...S.row, justifyContent: 'space-between', padding: '2px 0' } },
                        h('input', { style: { ...S.input, width: 110 }, placeholder: '别名（逗号分隔）', value: roomAlias[id] ?? '', onChange: (ev) => setRoomAlias((x) => ({ ...x, [id]: ev.target.value })) }),
                        h('span', { style: { fontSize: 12 } }, `${cardName(id)}${bound(id) ? '' : '（未绑定，只会排队）'}`),
                        h('button', { style: S.linkBtn, onClick: () => saveRoomAliases(id) }, '存别名'),
                        h('button', { style: S.linkBtn, onClick: () => loadRoomGroup(roomData.id, id) }, '在场态度'), h('button', { style: S.linkBtn, onClick: () => wakeSelfTest(id) }, '唤醒自检'),
                        h('button', { style: S.linkBtn, onClick: () => wakeRoomCard(id) }, '唤醒'),
                        h('button', { style: S.linkBtn, onClick: () => removeParticipant(id) }, L('移除', 'Remove')),
                      ),
                    ),
                    // v42 F53：在场可视化（真实绑定/未读/唤醒自检；缺数据时显示「未检查」而不是编造）
                    RoomPresenceBoard({
                      room: roomData,
                      cards,
                      unread: roomUnread,
                      globalPresence: roomGlobalPresence,
                      wake: roomPresence,
                      busy: roomPresenceBusy,
                      onCheck: loadRoomPresence,
                      onWake: wakeRoomCard,
                      onGroup: (id) => loadRoomGroup(roomData.id, id),
                      onAdd: addParticipant,
                      onRemove: removeParticipant,
                    }),
                    h(
                      'div',
                      { style: { ...S.row, marginTop: 4 } },
                      h('select', {
                        style: { ...S.input, flex: 1 },
                        value: roomAddCard,
                        onChange: (ev) => setRoomAddCard(ev.target.value),
                      },
                        h('option', { value: '' }, '选一张卡加进来…'),
                        cards.filter((c) => c.bound && !(roomData.participants ?? []).includes(c.id)).map((c) =>
                          h('option', { key: c.id, value: c.id }, `${c.name}${c.bound ? '' : L('（未绑定）', '(unbound)')}`),
                        ),
                      ),
                      h('button', { style: S.ghost, onClick: () => addParticipant(roomAddCard), disabled: !roomAddCard }, L('加入', 'Add')),
                    ),
                  ),
                  (roomData.messages ?? []).length === 0
                    ? EmptyState({ icon: 'relation', title: '暂无消息。', hint: '说点什么，房间里的卡才会接话。', compact: true })
                    : (roomData.messages ?? []).slice(-roomMsgLimit).map((m) =>
                        h(
                          'div',
                          { key: m.id, style: { padding: '3px 0', fontSize: 12, lineHeight: 1.6, color: m.masked ? C.faint : C.text } },
                          h('span', { style: { color: C.dim, marginRight: 6 } }, m.sender.kind === 'user' ? L('你', 'You') : cardName(m.sender.id)),
                          m.masked ? '***' : m.text,
                          m.masked ? h('span', { style: { ...S.hint, marginLeft: 6 } }, '（私密）') : null,
                        ),
                      ),
                  roomData.closed_at
                    ? null
                    : h(
                        'div',
                        { style: { ...S.row, marginTop: 8 } },
                        h('input', {
                          style: { ...S.input, flex: 1 },
                          placeholder: '说点什么',
                          value: roomText,
                          onChange: (ev) => setRoomText(ev.target.value),
                          onKeyDown: (ev) => {
                            if (ev.key === 'Enter') sendRoom()
                          },
                        }),
                        h('button', { style: S.primary, onClick: sendRoom, disabled: roomBusy || !roomText.trim() }, L('发送', 'Send')),
                      ),
                )
              : null,
          )
        }

      const set = (k) => (ev) => setForm((f) => ({ ...f, [k]: ev.target.value }))
      // v42 F62：表单草稿自动落盘（按「新建 / 编辑某张卡」分开）；失败时静默，不阻塞填写。
      React.useEffect(() => {
        if (!form) return undefined
        const key = DRAFT_KEY + '.' + (form.id || 'new')
        writeLocalJson(key, { at: Date.now(), form })
        return undefined
      }, [form])
      const loadFormDraft = (id) => {
        const key = DRAFT_KEY + '.' + (id || 'new')
        const draft = readLocalJson(key)
        if (!draft || !draft.form) return null
        const ageMin = Math.round((Date.now() - Number(draft.at ?? 0)) / 60000)
        return { key, form: draft.form, ageMin: Number.isFinite(ageMin) ? Math.max(0, ageMin) : null }
      }
      const clearFormDraft = (id) => removeLocal(DRAFT_KEY + '.' + (id || 'new'))

      const openWizard = async (card) => {
        setWizardLint(null)
        if (card) {
          try {
            const r = await call('api/dsh-mind/cards', { op: 'get', id: card.id })
            if (!r.ok) throw new Error(r.error ?? L('读取失败', 'Read failed'))
            const c = r.card
    setRuleUndo(Array.isArray(c.rules) ? c.rules : [])
            setWizard({ step: 1, data: { id: c.id, name: c.name ?? '', age: c.age ?? '', school: c.school ?? '', address: c.voice?.address ?? L('你', 'You'), oneLine: c.oneLine ?? '', rules: (c.rules ?? []).join('\n'), reactions: c.reactions?.length ? c.reactions : [{ scene: L('被夸', 'Praised'), reaction: '' }], dialogues: c.dialogues?.length ? c.dialogues : [{ user: '', reply: '' }], world: c.world ?? '', routine: (c.routine ?? []).map((x) => `${x.from}-${x.to} ${x.doing}`).join('\n') } })
            return
          } catch (err) { setNotice(L('读取失败：', 'Read failed: ') + (err.message ?? err)); return }
        }
        let draft = null
        try { draft = JSON.parse(localStorage.getItem('dsh-mind.wizard') ?? 'null') } catch { draft = null }
        try { const tp = await call('api/dsh-mind/cards', { op: 'templates' }); if (tp.ok) setWizardTemplates(tp.templates ?? []) } catch { /* ignore */ }
  setWizard(draft && typeof draft.step === 'number' ? draft : { step: 0, data: { name: '', age: '', school: '', address: L('你', 'You'), oneLine: '', rules: '', traits: {}, reactions: [{ scene: L('被夸', 'Praised'), reaction: '' }], dialogues: [{ user: '', reply: '' }], world: '', routine: '', scenes: {}, axes: {} } })
      }
      const wizardSet = (k) => (ev) => setWizard((w) => {
        const next = { ...w, data: { ...w.data, [k]: ev.target.value } }
        try { localStorage.setItem('dsh-mind.wizard', JSON.stringify(next)) } catch { /* ignore */ }
        return next
      })
      const submitWizard = async () => {
        setBusy(true)
        try {
          const d = wizard.data
          if (!String(d.name ?? '').trim()) throw new Error(L('名字不能为空', 'Name is required'))
          const spec = {
            name: String(d.name).trim(), age: d.age, school: d.school,
            one_line: String(d.oneLine ?? '').trim(), form: d.address, traits: d.traits ?? {},
            rules: String(d.rules ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
            voice: { address: d.address },
            reactions: (d.reactions ?? []).filter((r) => r.scene && r.reaction),
            dialogues: (d.dialogues ?? []).filter((x) => x.user && x.reply),
            world: String(d.world ?? ''),
            routine: String(d.routine ?? '').split('\n').map((s) => { const m = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s+(.+)$/.exec(s.trim()); return m ? { from: m[1], to: m[2], doing: m[3] } : null }).filter(Boolean),
            judgment: String(form.judgment ?? ''),
            contradictions: String(form.contradictions ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
            relationClose: String(form.relationClose ?? ''),
            relationStranger: String(form.relationStranger ?? ''),
            antiDialogues: String(form.antiDialogues ?? '').split('\n').map((s) => { const m = /^(.+?)\s*(?:=>|→)\s*(.+)$/.exec(s.trim()); return m ? { user: m[1], bad: m[2] } : null }).filter(Boolean),
          }
          const r = await call('api/dsh-mind/cards', { op: d.id ? 'update' : 'create', id: d.id ?? undefined, spec })
          if (!r.ok) throw new Error(r.error ?? '创建失败')
          const lr = await call('api/dsh-mind/cards', { op: 'lint', id: r.id })
          setWizardLint(lr.ok ? { score: lr.score, issues: lr.issues ?? [] } : null)
          try { localStorage.removeItem('dsh-mind.wizard') } catch { /* ignore */ }
          await loadCards()
          setNotice(`已创建「${spec.name}」`)
        } catch (e) { setNotice('创建失败：' + (e.message ?? e)) }
        finally { setBusy(false) }
      }
      const quickCreate = async () => {
        const name = String(quickName ?? '').trim()
        if (!name) { setNotice('先给人物起个名字'); return }
        setQuickBusy(true)
        try {
          const spec = { name, one_line: String(quickOne ?? '').trim() }
          const r = await call('api/dsh-mind/cards', { op: 'create', spec })
          if (!r.ok) throw new Error(r.error ?? '创建失败')
          setQuickName(''); setQuickOne('')
          setNotice('已创建「' + name + '」。先聊一轮，细节可以之后再补。')
          await loadCards()
        } catch (e) { setNotice('创建失败：' + (e.message ?? e)) } finally { setQuickBusy(false) }
      }

      const openCreate = () => {
        setNotice(null)
        setFormErrors({})
        const draft = loadFormDraft(null)
        if (draft) {
          // 只恢复白名单字段；缺省字段回落到 EMPTY_FORM，避免旧草稿带坏结构。
          setForm({ ...EMPTY_FORM, ...draft.form, id: undefined })
          setDraftInfo(draft)
          setNotice('已恢复上次未保存的草稿' + (draft.ageMin != null ? `（${draft.ageMin} 分钟前）` : ''))
        } else {
          setDraftInfo(null)
          setForm({ ...EMPTY_FORM })
        }
      }

      const openEdit = async (card) => {
        setNotice(null)
        setFormErrors({})
        setDraftInfo(null)
        setBusy(true)
        try {
          const r = await call('api/dsh-mind/cards', { op: 'get', id: card.id })
          if (!r.ok) throw new Error(r.error ?? L('读取失败', 'Read failed'))
          const c = r.card
    setRuleUndo(Array.isArray(c.rules) ? c.rules : [])
          setForm({
            id: c.id,
            name: c.name ?? '',
            one_line: c.oneLine ?? '',
            address: c.voice?.address ?? L('你', 'You'),
            warmth: c.traits?.warmth ?? 50,
            rationality: c.traits?.rationality ?? 50,
            initiative: c.traits?.initiative ?? 50,
            humor: c.traits?.humor ?? 50,
            patience: c.traits?.patience ?? 50,
            verbosity: c.traits?.verbosity ?? 50,
            rules: (c.rules ?? []).join('\n'),

            banned: (c.voice?.banned ?? []).join(' '),
            reactions: c.reactions ?? [],
            dialogues: c.dialogues ?? [],
            world: c.world ?? '',
            routine: (c.routine ?? []).map((r) => `${r.from}-${r.to} ${r.doing}`).join('\n'), judgment: c.judgment ?? '', contradictions: (c.contradictions ?? []).join('\n'), relationClose: c.relationClose ?? '', relationStranger: c.relationStranger ?? '', antiDialogues: (c.antiDialogues ?? []).map((x) => x.user + ' => ' + x.bad).join('\n'),
            relations: [],
          })
          const rr = await call('api/dsh-mind/cards', { op: 'relations', id: c.id })
          const tk = await call('api/dsh-mind/cards', { op: 'tokenStats', id: c.id, days: 14 })
          if (tk.ok) setTokenEdit({ stats: tk.stats, budget: tk.budget, muted: tk.muted, warn: tk.warn === true, budgetInput: String(tk.budget ?? 0) })
          if (rr.ok) setForm((f) => ({ ...f, relations: rr.relations ?? [] }))
        } catch (e) {
          setError(String(e.message ?? e))
        } finally {
          setBusy(false)
        }
      }

      const saveTokenBudget = React.useCallback(async () => {
        if (!form.id) return
        try {
          const r = await call('api/dsh-mind/cards', { op: 'setTokenBudget', id: form.id, budget: Number(tokenEdit?.budgetInput ?? 0) })
          if (!r.ok) throw new Error(r.error ?? L('保存失败', 'Save failed'))
          setTokenEdit((x) => (x ? { ...x, budget: r.budget } : x))
          setNotice(`预算已保存：${r.budget > 0 ? r.budget + ' tokens/天' : L('不限', 'No limit')}`)
        } catch (e) {
          setNotice(`失败：${e.message ?? e}`)
        }
      }, [form, tokenEdit])
      const loadCardDetail = React.useCallback(async (id, days) => {
        try {
          const d = days ?? chartDays
          const r = await call('api/dsh-mind/cards', { op: 'detail', id, days: Number(d) })
          if (!r.ok) throw new Error(r.error ?? L('载入失败', 'Load failed'))
          if (days) setChartDays(String(days))
          setCardDetailData(r)
          setCardDetail(id)
          try { const pr = await call('api/dsh-mind/diagnostics', { op: 'privacySettings' }); if (pr.ok) setPrivacySettings(pr.settings) } catch { /* ignore */ }
        } catch (e) {
          setError(String(e.message ?? e))
        }
      }, [chartDays])
      const openCardDetail = React.useCallback((id) => { rememberRecent(id); return loadCardDetail(id) }, [loadCardDetail, rememberRecent])
      const loadCardMemories = React.useCallback(async (id, page, q, extra = {}) => {
        setMemLoading(true)
        try {
          const r = await call('api/dsh-mind/cards', { op: 'memories', id, page: page ?? 1, size: 10, q: q ?? '', ...extra })
          if (!r.ok) throw new Error(r.error ?? L('载入失败', 'Load failed'))
          setMemData(r)
          setMemPage(r.page ?? 1)
        } catch (e) {
          setError(String(e.message ?? e))
        } finally {
          setMemLoading(false)
        }
      }, [])
      const loadCardLearn = React.useCallback(async (id) => {
        try {
          const r = await call('api/dsh-mind/cards', { op: 'learn', id })
          if (!r.ok) throw new Error(r.error ?? L('载入失败', 'Load failed'))
          setCardLearn(r)
          setCardLearnError(null)
        } catch (e) { setCardLearnError(String(e.message ?? e)) }
      }, [])
      const loadTeaching = React.useCallback(async (id) => {
        try {
          const s = await call('api/dsh-mind/cards', { op: 'teachSettings', id })
          if (s.ok) setCardTeach({ allowTeach: s.allowTeach === true, acceptTeach: s.acceptTeach === true })
          const t = await call('api/dsh-mind/cards', { op: 'taught', id })
          if (t.ok) setCardTaught(t.items ?? [])
        } catch { /* ignore */ }
      }, [])
      const saveTeach = async (patch) => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'setTeachSettings', id: cardDetailData.card.id, ...patch }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadTeaching(cardDetailData.card.id) } catch (e2) { setRelNotice(L('失败：', 'Failed: ') + (e2.message ?? e2)) } }
      const doTeach = async () => { if (!cardDetailData || !teachTarget) return; try { const r = await call('api/dsh-mind/cards', { op: 'teach', fromId: cardDetailData.card.id, toId: teachTarget }); if (!r.ok) throw new Error(r.error ?? '转教失败'); setRelNotice('已教给 ' + (cards.find((x) => x.id === teachTarget)?.name ?? teachTarget)); await loadTeaching(cardDetailData.card.id) } catch (e2) { setRelNotice('转教失败：' + (e2.message ?? e2)) } }
      const loadCardPresence = React.useCallback(async () => {
        try {
          const r = await call('api/dsh-mind/diagnostics', { op: 'presence' })
          if (!r.ok) throw new Error(r.error ?? L('载入失败', 'Load failed'))
          setCardPresence(r.presence)
        } catch (e) { setError(String(e.message ?? e)) }
      }, [])
      const loadCardPersons = React.useCallback(async () => {
        try {
          const r = await call('api/dsh-mind/persons', { op: 'list' })
          if (r.ok) setPersonsList(r.persons ?? [])
        } catch (e) { setError(String(e.message ?? e)) }
      }, [])
      const loadRelArchive = React.useCallback(async (ref) => {
        try {
          const g = await call('api/dsh-mind/persons', { op: 'get', id: ref })
          if (!g.ok) throw new Error(g.error ?? L('载入失败', 'Load failed'))
          setRelArchive((x) => ({ ...x, [ref]: g.person }))
          const m = await call('api/dsh-mind/persons', { op: 'memories', person: ref })
          if (m.ok) setRelArchiveMem((x) => ({ ...x, [ref]: m.memories ?? [] }))
        } catch (e) { setRelNotice(`档案载入失败：${e.message ?? e}`) }
        const pp = await call('api/dsh-mind/params', {})
        if (pp.ok) setArchiveAllow(Number((pp.descriptors ?? []).find((d) => d.key === 'archive.allowEdit')?.value ?? 0) >= 0.5)
      }, [])
      const saveCardRelations = React.useCallback(async (id, list) => {
        try {
          const r = await call('api/dsh-mind/cards', { op: 'setRelations', id, relations: list })
          if (!r.ok) throw new Error(r.error ?? L('保存失败', 'Save failed'))
          setRelNotice('关系已保存')
          setRelList(r.relations ?? list)
        } catch (e) {
          setRelNotice(`失败：${e.message ?? e}`)
        }
      }, [])
      const saveCardRules = React.useCallback(async (id, rules) => {
        try {
          const r = await call('api/dsh-mind/cards', { op: 'update', id, spec: { rules } })
          if (!r.ok) throw new Error(r.error ?? L('保存失败', 'Save failed'))
          setRelNotice('规则已保存')
          await loadCardDetail(id)
        } catch (e) { setRelNotice(L('失败：', 'Failed: ') + (e.message ?? e)) }
      }, [])
      const submit = async () => {
        const errors = validateCardForm(form)
        setFormErrors(errors)
        if (Object.keys(errors).length) {
          setNotifyFieldError(errors)
          return
        }
        setBusy(true)
        setNotice(null)
        try {
          const spec = {
            name: String(form.name ?? '').trim(),
            one_line: String(form.one_line ?? '').trim(),
            form: form.address,
            traits: Object.fromEntries(TRAITS.map((k) => [k, Number(form[k])])),
            rules: String(form.rules ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
            voice: { banned: String(form.banned ?? '').split(/[\s,，、]+/).filter(Boolean) },
            reactions: form.reactions ?? [],
            dialogues: form.dialogues ?? [],
            world: String(form.world ?? ''),
            routine: String(form.routine ?? '').split('\n').map((s) => {
              const m = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s+(.+)$/.exec(s.trim())
              return m ? { from: m[1], to: m[2], doing: m[3] } : null
            }).filter(Boolean),
          }
          if (!spec.name) throw new Error(L('名字不能为空', 'Name is required'))
          spec.relations = (form.relations ?? []).filter((r) => r && String(r.subject_ref ?? '').trim()).map((r) => ({ subject_kind: r.subject_kind, subject_ref: String(r.subject_ref).trim(), kind: r.kind, strength: Number(r.strength ?? 0.5) }))
          const op = form.id ? 'update' : 'create'
          const r = await call('api/dsh-mind/cards', { op, id: form.id ?? undefined, spec })
          if (!r.ok) throw new Error(r.error ?? L('保存失败', 'Save failed'))
          if (op === 'update' && Array.isArray(spec.relations)) {
            const sr = await call('api/dsh-mind/cards', { op: 'setRelations', id: form.id, relations: spec.relations })
            if (!sr.ok) throw new Error(sr.error ?? '关系保存失败')
          }
          clearFormDraft(form.id)
          setFormErrors({})
          setDraftInfo(null)
          setNotice(`${op === 'create' ? '已新建' : L('已保存', 'Saved')}「${r.name}」（${r.chars} 字）`)
          setForm(null)
          await loadCards()
        } catch (e) {
          setNotice(`失败：${e.message ?? e}`)
        } finally {
          setBusy(false)
        }
      }
      // 字段级错误：把第一条说清楚，并聚焦到第一个出错的输入框。
      const setNotifyFieldError = (errors) => {
        const first = Object.keys(errors)[0]
        setNotice('请先修正：' + errors[first])
        try {
          if (typeof document !== 'undefined' && first) {
            const el = document.querySelector('[data-field="' + first + '"]')
            if (el && typeof el.focus === 'function') el.focus()
          }
        } catch { /* ignore */ }
      }

      const doDelete = async (card) => {
        setBusy(true)
        try {
          const r = await call('api/dsh-mind/cards', { op: 'delete', id: card.id })
          if (!r.ok) throw new Error(r.error ?? L('删除失败', 'Delete failed'))
          setNotice(`已删除「${card.name}」`)
          setConfirmId(null)
          await loadCards()
        } catch (e) {
          setNotice(`失败：${e.message ?? e}`)
        } finally {
          setBusy(false)
        }
      }

      const doRelease = async (card) => {
        setBusy(true)
        try {
          const r = await call('api/dsh-mind/cards', { op: 'release', id: card.id })
          if (!r.ok) throw new Error(r.error ?? '解绑失败')
          setNotice(`已解绑「${card.name}」：这个窗口不会再自动领回`)
          await loadCards()
        } catch (e) {
          setNotice(`失败：${e.message ?? e}`)
        } finally {
          setBusy(false)
        }
      }

      const doAttach = async (card) => {
        setBusy(true)
        try {
          const r = await call('api/dsh-mind/cards', { op: 'attach', id: card.id })
          if (!r.ok) throw new Error(r.error ?? '解除失败')
          setNotice(`已允许重新领回「${card.name}」：下次在这个窗口开工时会再绑上`)
          await loadCards()
        } catch (e) {
          setNotice(`失败：${e.message ?? e}`)
        } finally {
          setBusy(false)
        }
      }

      const kv = (k, v, tip) =>
        h(
          'div',
          { style: S.kv },
          h(
            'span',
            { style: { color: C.dim, display: 'inline-flex', alignItems: 'center', gap: 6 } },
            k,
            tip ? h(Info, { text: tip }) : null,
          ),
          h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, String(v)),
        )

      // ── 表单 ────────────────────────────────────────────
      const runCardLint = React.useCallback(async () => {
        try {
          const spec = {
            name: String(form.name ?? '').trim(),
            oneLine: String(form.one_line ?? '').trim(),
            traits: Object.fromEntries(TRAITS.map((k) => [k, Number(form[k])])),
            voice: { address: form.address, examples: form.examples ?? '' },
            rules: String(form.rules ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
            banned: String(form.banned ?? '').split(/[\s,，、]+/).filter(Boolean),
            reactions: form.reactions ?? [],
            dialogues: form.dialogues ?? [],
            world: String(form.world ?? ''),
          }
          const r = await call('api/dsh-mind/cards', { op: 'lint', spec })
          if (!r.ok) throw new Error(r.error ?? '校对失败')
          setLintResult({ score: r.score, issues: r.issues ?? [] })
        } catch (e) { setNotice('校对失败：' + (e.message ?? e)) }
      }, [form])
      const runAiReview = React.useCallback(async () => {
        try {
          const spec = { name: String(form.name ?? '').trim(), oneLine: String(form.one_line ?? '').trim(), rules: String(form.rules ?? '').split('\n').map((s) => s.trim()).filter(Boolean), reactions: form.reactions ?? [], dialogues: form.dialogues ?? [], world: String(form.world ?? ''), voice: { address: form.address } }
          const lint = await call('api/dsh-mind/cards', { op: 'lint', spec })
          const r = await call('api/dsh-mind/cards', { op: 'aiReview', spec, issues: lint.ok ? lint.issues : [] })
          if (!r.ok) throw new Error(r.error === 'llm_unavailable' ? '宿主没有提供模型（llm 服务不可用），先用规则校对' : (r.error ?? 'AI 校对失败'))
          setAiSuggestions(r.suggestions ?? [])
          if (!(r.suggestions ?? []).length) setNotice('AI 没有给出修改建议')
        } catch (e) { setNotice('AI 校对失败：' + (e.message ?? e)) }
      }, [form])
      const runRulesAi = React.useCallback(async () => {
        try {
          const spec = { name: String(form.name ?? '').trim(), oneLine: String(form.one_line ?? '').trim(), rules: String(form.rules ?? '').split('\n').map((s) => s.trim()).filter(Boolean), reactions: form.reactions ?? [], dialogues: form.dialogues ?? [], world: String(form.world ?? ''), voice: { address: form.address } }
          const lint = await call('api/dsh-mind/cards', { op: 'lint', spec })
          const r = await call('api/dsh-mind/cards', { op: 'aiReview', spec, issues: lint.ok ? lint.issues : [] })
          if (!r.ok) throw new Error(r.error === 'llm_unavailable' ? '宿主没有提供模型' : (r.error ?? 'AI 失败'))
          const only = (r.suggestions ?? []).filter((s) => s.field === 'rules')
          setRuleAi(only)
          if (!only.length) setNotice('AI 没有给出规则建议')
        } catch (e) { setNotice('AI 规则建议失败：' + (e.message ?? e)) }
      }, [form])
      const applySuggestion = (s) => {
        setForm((f) => {
          const next = { ...f }
          if (s.field === 'oneLine') next.one_line = s.after
          else if (s.field === 'rules') { try { const arr = JSON.parse(s.after); next.rules = Array.isArray(arr) ? arr.join('\n') : s.after } catch { next.rules = s.after } }
          else if (s.field === 'voice.examples') next.examples = s.after
          else if (s.field === 'world') next.world = s.after
          else if (s.field === 'reactions') { try { const arr = JSON.parse(s.after); if (Array.isArray(arr)) next.reactions = arr } catch { /* ignore */ } }
          else if (s.field === 'dialogues') { try { const arr = JSON.parse(s.after); if (Array.isArray(arr)) next.dialogues = arr } catch { /* ignore */ } }
          return next
        })
        setAiSuggestions((xs) => xs.filter((x) => x !== s))
      }
        const runTrial = React.useCallback(async () => {
          try {
            const spec = { name: String(form.name ?? '').trim(), oneLine: String(form.one_line ?? '').trim(), traits: Object.fromEntries(TRAITS.map((k) => [k, Number(form[k])])), reactions: form.reactions ?? [], rules: String(form.rules ?? '').split('\n').map((s) => s.trim()).filter(Boolean) }
            const r = await call('api/dsh-mind/cards', { op: 'trial', spec })
            if (!r.ok) throw new Error(r.error ?? '试聊失败')
            setTrialResult(r)
          } catch (e2) { setNotice('试聊失败：' + (e2.message ?? e2)) }
        }, [form])
      const wizardView = () => {
        const d = wizard.data
        const step = wizard.step
        const setArr = (key, idx, field, value) => setWizard((w) => {
          const arr = [...(w.data[key] ?? [])]
          arr[idx] = { ...arr[idx], [field]: value }
          const next = { ...w, data: { ...w.data, [key]: arr } }
          try { localStorage.setItem('dsh-mind.wizard', JSON.stringify(next)) } catch { /* ignore */ }
          return next
        })
        const applyDraftSpec = (spec, keepName) => setWizard((w) => ({ ...w, step: 1, data: { ...w.data, name: keepName ? w.data.name : (spec.name ?? w.data.name), oneLine: spec.oneLine ?? spec.one_line ?? w.data.oneLine, rules: Array.isArray(spec.rules) ? spec.rules.join('\n') : (spec.rules ?? w.data.rules), traits: spec.traits ?? w.data.traits, reactions: spec.reactions && spec.reactions.length ? spec.reactions : w.data.reactions, dialogues: spec.dialogues && spec.dialogues.length ? spec.dialogues : w.data.dialogues, world: spec.world ?? w.data.world, routine: Array.isArray(spec.routine) ? spec.routine.map((x) => x.from + '-' + x.to + ' ' + x.doing).join('\n') : (w.data.routine ?? '') } }))
  const useTemplate = async (id) => { try { const r = await call('api/dsh-mind/cards', { op: 'template', id }); if (!r.ok) throw new Error(r.error); applyDraftSpec(r.spec) } catch (e) { setNotice('模板失败：' + (e.message ?? e)) } }
  const runInfer = async () => { try { const r = await call('api/dsh-mind/cards', { op: 'inferScene', scenes: wizard.data.scenes ?? {}, axes: wizard.data.axes ?? {} }); if (!r.ok) throw new Error(r.error); applyDraftSpec({ oneLine: r.oneLine, rules: r.rules, reactions: r.reactions, dialogues: r.dialogues, traits: r.traits }, true) } catch (e) { setNotice('反推失败：' + (e.message ?? e)) } }
  if (step === 0) return h('div', null,
    h('div', { style: { ...S.title, fontSize: 13, marginBottom: 8 } }, '从哪里开始？'),
    h('div', { style: S.hint }, '选一个最接近的起点，之后都能改。'),
    h('div', { style: { ...S.row, flexWrap: 'wrap', gap: 6, marginTop: 8 } },
      (wizardTemplates ?? []).map((x) => h('button', { key: x.id, style: S.ghost, onClick: () => useTemplate(x.id) }, x.name))),
    h('div', { style: { ...S.row, marginTop: 12 } },
      h('button', { style: S.primary, onClick: () => setWizard((w) => ({ ...w, step: -1 })) }, '场景反推'),
      h('button', { style: S.ghost, onClick: () => setWizard((w) => ({ ...w, step: 1 })) }, '空白开始')),
    h('button', { style: S.ghost, marginTop: 10, onClick: () => setWizard(null) }, L('取消', 'Cancel')),
  )
  if (step === -1) return h('div', null,
    h('div', { style: { ...S.title, fontSize: 13, marginBottom: 8 } }, '回答三个场景'),
    h('div', { style: S.hint }, '用你自己的话写她会怎么说；写不出也可以只选轴。'),
    ['praise', 'cold', 'wrong'].map((k) => h('div', { key: k, style: S.field },
      h('span', { style: S.label }, ({ praise: '他夸她今天好看，她会怎么反应？', cold: '他半天没回消息，她会怎么做？', wrong: '她误会了他，后来发现是自己错了，会怎么办？' })[k]),
      h('textarea', { style: { ...S.input, minHeight: 48 }, value: wizard.data.scenes && wizard.data.scenes[k] ? wizard.data.scenes[k] : '', onChange: (e) => setWizard((w) => ({ ...w, data: { ...w.data, scenes: { ...(w.data.scenes ?? {}), [k]: e.target.value } } })) }))),
    h('div', { style: { ...S.row, flexWrap: 'wrap', gap: 6 } },
      ['verbosity', 'emotion', 'initiative', 'boundary'].map((k) => h('select', { key: k, style: { ...S.input, width: 150 }, value: wizard.data.axes && wizard.data.axes[k] ? wizard.data.axes[k] : '', onChange: (e) => setWizard((w) => ({ ...w, data: { ...w.data, axes: { ...(w.data.axes ?? {}), [k]: e.target.value } } })) },
        h('option', { value: '' }, ({ verbosity: '话量：自动', emotion: '情绪：自动', initiative: '主动：自动', boundary: '边界：自动' })[k]),
        h('option', { value: 'short' }, '话少'), h('option', { value: 'long' }, '话多'),
        h('option', { value: 'direct' }, '直说'), h('option', { value: 'tsundere' }, '嘴硬'),
        h('option', { value: 'wait' }, '等你说'), h('option', { value: 'active' }, L('主动', 'Proactive')),
        h('option', { value: 'soft' }, '尽量接'), h('option', { value: 'refuse' }, '会拒绝')))),
    h('div', { style: { ...S.row, marginTop: 10 } },
      h('button', { style: S.ghost, onClick: () => setWizard((w) => ({ ...w, step: 0 })) }, L('返回', 'Back')),
      h('button', { style: S.primary, onClick: runInfer }, '生成草稿')),
  )
  const go = (n) => setWizard((w) => { const next = { ...w, step: n }; try { localStorage.setItem('dsh-mind.wizard', JSON.stringify(next)) } catch { /* ignore */ } return next })
        return h('div', null,
          h('div', { style: { ...S.row, marginBottom: 10 } },
            h('div', { style: { ...S.title, fontSize: 13 } }, `新建向导 · 第 ${step}/7 步`),
            h('div', { style: { flex: 1 } }),
            h('button', { style: S.ghost, onClick: () => setWizard(null) }, '存草稿'),
      h('button', { style: S.ghost, onClick: () => { try { localStorage.removeItem('dsh-mind.wizard') } catch { /* ignore */ } setWizard(null) } }, L('取消', 'Cancel'))),
          step === 1 ? h('div', { style: S.grid2 },
            h('div', { style: S.hint, marginBottom: 6 }, formSimple ? '简单模式：进阶内容折叠在「②」，六维和规则点开就能改。' : '完整模式：所有字段可见。'),
            h('div', { style: S.field }, h('span', { style: S.label }, L('名字', 'Name')), h('input', { style: S.input, value: d.name, onChange: wizardSet('name') })),
            h('div', { style: S.field }, h('span', { style: S.label }, L('她怎么称呼你', 'What she calls you')), h('input', { style: S.input, value: d.address, onChange: wizardSet('address') })),
            h('div', { style: S.field }, h('span', { style: S.label }, '年龄'), h('input', { style: S.input, value: d.age, onChange: wizardSet('age') })),
            h('div', { style: S.field }, h('span', { style: S.label }, '学校 / 身份'), h('input', { style: S.input, value: d.school, onChange: wizardSet('school') })))
            : null,
          step === 2 ? h('div', { style: S.field }, h('span', { style: S.label }, '一句话性格（写行为，不写形容词）'), h('input', { style: S.input, value: d.oneLine, onChange: wizardSet('oneLine') })) : null,
          step === 3 ? h('div', { style: S.field }, h('span', { style: S.label }, '行为规则（一行一条）'), h('textarea', { style: { ...S.input, minHeight: 100 }, value: d.rules, onChange: wizardSet('rules') })) : null,
          step === 4 ? h('div', null,
            h('div', { style: S.hint }, '至少 3 条：被夸、被冷落、被误解……写动作或台词。'),
            (d.reactions ?? []).map((r, idx) => h('div', { key: idx, style: S.row },
              h('input', { style: { ...S.input, width: 130 }, placeholder: L('场景', 'Scene'), value: r.scene, onChange: (e) => setArr('reactions', idx, 'scene', e.target.value) }),
              h('input', { style: { ...S.input, flex: 1 }, placeholder: L('反应', 'Reaction'), value: r.reaction, onChange: (e) => setArr('reactions', idx, 'reaction', e.target.value) }))),
            h('button', { style: S.ghost, onClick: () => setWizard((w) => ({ ...w, data: { ...w.data, reactions: [...(w.data.reactions ?? []), { scene: '', reaction: '' }] } })) }, L('加一条', 'Add one'))) : null,
          step === 5 ? h('div', null,
            h('div', { style: S.hint }, '2–3 组就好；只示范语气，不固定台词。'),
            (d.dialogues ?? []).map((x, idx) => h('div', { key: idx, style: { marginBottom: 4 } },
              h('input', { style: { ...S.input, marginBottom: 2 }, placeholder: L('用户说', 'User says'), value: x.user, onChange: (e) => setArr('dialogues', idx, 'user', e.target.value) }),
              h('input', { style: S.input, placeholder: L('她回', 'She replies'), value: x.reply, onChange: (e) => setArr('dialogues', idx, 'reply', e.target.value) }))),
            h('button', { style: S.ghost, onClick: () => setWizard((w) => ({ ...w, data: { ...w.data, dialogues: [...(w.data.dialogues ?? []), { user: '', reply: '' }] } })) }, L('加一组', 'Add a set'))) : null,
          step === 6 ? h('div', { style: S.field }, h('span', { style: S.label }, '世界与场景（可空）'), h('textarea', { style: { ...S.input, minHeight: 80 }, value: d.world, onChange: wizardSet('world') })) : null,
          step === 7 ? h('div', { style: S.field }, h('span', { style: S.label }, '作息（07:00-09:00 起床看手机，可空）'), h('textarea', { style: { ...S.input, minHeight: 54 }, value: d.routine, onChange: wizardSet('routine') })) : null,
          wizardLint ? h('div', { style: { ...S.card, marginTop: 8 } }, h('div', { style: { fontWeight: 600, fontSize: 12 } }, `校对：${wizardLint.score} 分`),
            wizardLint.issues.length ? wizardLint.issues.map((x, idx) => h('div', { key: idx, style: { fontSize: 12, color: x.level === 'error' ? C.danger : x.level === 'warn' ? '#9a6700' : C.dim } }, `${x.message} → ${x.fix}`)) : h('div', { style: S.hint }, L('没发现问题。', 'No issues found.'))) : null,
          h('div', { style: { ...S.row, marginTop: 12 } },
            h('button', { style: S.ghost, disabled: step <= 1, onClick: () => go(step - 1) }, '上一步'),
            h('button', { style: S.ghost, disabled: step >= 7, onClick: () => go(step + 1) }, L('下一步', 'Next')),
            h('button', { style: S.primary, disabled: busy || !String(d.name ?? '').trim(), onClick: submitWizard }, busy ? '创建中…' : '创建并校对')),
        )
      }
      const formView = () =>
        h(
          'div',
            { onKeyDown: (ev) => { if (ev.key === 'Enter' && ev.target && ev.target.tagName === 'INPUT') { ev.preventDefault?.(); submit() } } },
          h(
            'div',
            { style: { ...S.row, marginBottom: 12 } },
            h('div', { style: { ...S.title, fontSize: 12 } }, form.id ? '编辑人物卡' : L('新建人物卡', 'New persona card')),
            h('button', { style: S.ghost, onClick: () => setFormSimple((v) => !v) }, formSimple ? '简单模式' : '完整模式'),
            h('div', { style: { flex: 1 } }),
            h('button', { style: S.ghost, onClick: runCardLint, disabled: busy }, '校对'),
            h('button', { style: S.ghost, onClick: runAiReview, disabled: busy }, 'AI 建议'),
            h('button', { style: S.ghost, onClick: runTrial, disabled: busy }, '试聊'),
            h('button', { style: S.ghost, onClick: () => { setForm(null); setNotice('草稿已保留，下次「新建」会自动恢复') }, disabled: busy }, L('取消', 'Cancel')),
            h('button', { style: S.primary, onClick: submit, disabled: busy }, busy ? L('保存中…', 'Saving…') : L('保存', 'Save')),
          ),
            draftInfo
              ? h('div', { style: { ...S.card, background: C.bg2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, 'data-draft-restored': '1' },
                  h(Icon, { name: 'clock', size: 12, color: C.faint }),
                  h('span', { style: { ...S.hint, flex: 1 } }, '已恢复草稿' + (draftInfo.ageMin != null ? `（${draftInfo.ageMin} 分钟前保存）` : '') + '；保存后自动清除。'),
                  h('button', { style: S.ghost, onClick: () => { clearFormDraft(form.id); setDraftInfo(null); setForm({ ...EMPTY_FORM }); setFormErrors({}); setNotice('草稿已丢弃') } }, '丢弃草稿'))
              : null,
            Object.keys(formErrors).length
              ? h('div', { style: { ...S.card, borderColor: C.danger }, role: 'alert', 'data-form-errors': Object.keys(formErrors).length },
                  h('div', { style: { fontSize: TYPE.sm, fontWeight: 600, color: C.danger, marginBottom: 4 } }, `还有 ${Object.keys(formErrors).length} 处要改`),
                  Object.entries(formErrors).map(([k, v]) => h('div', { key: k, style: { ...S.hint, color: C.danger } }, `${k}：${v}`)))
              : null,
            lintResult
              ? h('div', { style: { ...S.card, marginBottom: 10 } },
                  h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `建卡校对：${lintResult.score} 分（${lintResult.issues.length} 条）`),
                  lintResult.issues.length === 0 ? h('div', { style: S.hint }, L('没发现问题。', 'No issues found.')) : lintResult.issues.map((x, idx) => h('div', { key: idx, style: { fontSize: 12, marginBottom: 3, color: x.level === 'error' ? C.danger : x.level === 'warn' ? '#9a6700' : C.dim } }, `${x.level === 'error' ? '✗' : x.level === 'warn' ? '!' : '·'} ${x.message}`, h('div', { style: { ...S.hint, marginLeft: 10 } }, '建议：' + x.fix))),
                )
              : null,
            aiSuggestions.length
              ? h('div', { style: { ...S.card, marginBottom: 10 } },
                  h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `AI 建议（${aiSuggestions.length} 条，逐条接受）`),
                  aiSuggestions.map((s, idx) => h('div', { key: idx, style: { fontSize: 12, marginBottom: 6 } },
                    h('div', null, `${s.field}：${s.before || L('（空）', '(empty)')} → ${s.after}`),
                    h('div', { style: S.hint }, s.reason),
                    h('button', { style: S.ghost, onClick: () => applySuggestion(s) }, '接受'),
                    h('button', { style: S.ghost, onClick: () => setAiSuggestions((xs) => xs.filter((x) => x !== s)) }, L('忽略', 'Ignore')))),
                )
              : null,
            trialResult
              ? h('div', { style: { ...S.card, marginBottom: 10 } },
                  h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '试聊预览'),
                  (trialResult.scenes ?? []).map((x, idx) => h('div', { key: idx, style: { fontSize: 12, marginBottom: 4 } }, h('div', { style: S.hint }, x.user), h('div', null, x.reply))),
                  h('div', { style: S.hint }, trialResult.note ?? ''),
                )
              : null,
            h('details', { open: true, style: { ...S.card, padding: '6px 10px', marginBottom: 8 } }, h('summary', { style: { fontSize: 12, fontWeight: 600, cursor: 'pointer' } }, '① 身份（点开/收起）'),
          h(
            'div',
            { style: S.grid2 },
            h('div', { style: S.field }, h('span', { style: S.label }, L('名字', 'Name')), h('input', { style: S.input, value: form.name, onChange: set('name'), onBlur: () => setFormErrors(validateCardForm(form)), placeholder: '小澄', 'data-field': 'name', 'aria-invalid': Boolean(formErrors.name), 'aria-describedby': 'err-name' }), h('span', { id: 'err-name' }, FieldError({ text: formErrors.name }))),
            h('div', { style: S.field }, h('span', { style: S.label }, L('她怎么称呼你', 'What she calls you')), h('input', { style: S.input, value: form.address, onChange: set('address'), placeholder: L('你', 'You') })),
          ),
            ),
          h(
            'div',
            { style: S.field },
            h(
              'span',
              { style: S.label },
              L('一句话性格', 'One-line persona'),
              h(Info, { text: '她最核心的那一点。会直接进系统提示词的【性格】段。' }),
            ),
            h('input', { style: S.input, value: form.one_line, onChange: set('one_line'), onBlur: () => setFormErrors(validateCardForm(form)), placeholder: '话少，句短，只说自己确定的事。', 'data-field': 'one_line', 'aria-invalid': Boolean(formErrors.one_line) }),
            FieldError({ text: formErrors.one_line }),
          ),
          h(
            'div',
            { style: { ...S.label, marginBottom: 6 } },
            L('六维（0–100）', 'Traits (0–100)'),
            h(Info, { text: '温度=对人多热；理性=讲不讲事实；主动=起不起话题；幽默=爱不爱逗；耐心=忍不忍得住；话量=说多少。' }),
          ),
          h(
            'div',
            { style: { ...S.grid3, marginBottom: 10 } },
            ...TRAITS.map((k) =>
              h(
                'div',
                { key: k, style: { display: 'flex', flexDirection: 'column', gap: 3 } },
                h('span', { style: { ...S.label, fontSize: 10 } }, k),
                h('input', { style: { ...S.input, textAlign: 'center' }, type: 'number', min: 0, max: 100, value: form[k], onChange: set(k), onBlur: () => setFormErrors(validateCardForm(form)), 'data-field': 'traits', 'aria-invalid': Boolean(formErrors.traits) }),
              ),
            ),
          ),
          FieldError({ text: formErrors.traits }),
              h('details', { open: !formSimple, style: { ...S.card, padding: '6px 10px' } }, h('summary', { style: { fontSize: 12, fontWeight: 600, cursor: 'pointer' } }, '② 说话与行为 / ③ 场景、对话与世界（点开/收起）'),
              h('div', { style: { ...S.hint, marginTop: 8, marginBottom: 2, fontWeight: 600 } }, '④ 世界与关系'),
          h(
            'div',
            { style: S.field },
            h('span', { style: S.label }, L('行为规则（一条一行，可加可删）', 'Rules (one per line)'), h(Info, { text: '她"怎么做"的具体规矩。AI 只给规则建议，采纳后才写入。' })),
            ...(String(form.rules ?? '').split('\n').map((rule, idx) => h('div', { key: idx, style: { ...S.row, marginBottom: 4 } },
              h('input', { style: { ...S.input, flex: 1 }, value: rule, onChange: (ev) => setForm((f) => { const arr = String(f.rules ?? '').split('\n'); arr[idx] = ev.target.value; return { ...f, rules: arr.join('\n') } }) }),
              h('button', { style: S.ghost, onClick: () => setForm((f) => { const arr = String(f.rules ?? '').split('\n'); arr.splice(idx, 1); return { ...f, rules: arr.join('\n') } }) }, L('删', 'Del'))))),
            h('div', { style: { ...S.row, marginTop: 4 } },
              ruleUndo ? h('button', { style: S.ghost, onClick: () => setForm((f) => ({ ...f, rules: (ruleUndo ?? []).join('\n') })) }, '撤销到打开时') : null,h('button', { style: S.ghost, onClick: () => setForm((f) => ({ ...f, rules: String(f.rules ?? '').trim() ? String(f.rules).replace(/\n+$/, '') + '\n' : '' })) }, L('加一条', 'Add one')),
              h('button', { style: S.ghost, onClick: runRulesAi }, 'AI 建议规则'), form.id ? h('button', { style: S.ghost, onClick: () => loadRules(form.id) }, L('历史', 'History')) : null),
            ruleHist.length ? h('div', { style: { marginTop: 6 } }, ruleHist.map((h, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 4 } }, h('span', { style: S.hint }, h.at ? String(h.at).slice(0, 16) : L('历史', 'History')), h('button', { style: S.ghost, onClick: () => rollbackRule(form.id, i) }, L('回滚', 'Rollback'))))) : null,
            ruleAi.length ? h('div', { style: { marginTop: 6 } }, ruleAi.map((x, idx) => h('div', { key: idx, style: { fontSize: 12, marginBottom: 4 } },
              h('div', null, x.after),
              h('div', { style: S.hint }, x.reason),
              h('button', { style: S.ghost, onClick: () => { let arr = []; try { arr = JSON.parse(x.after) } catch { arr = [x.after] } setForm((f) => ({ ...f, rules: [...String(f.rules ?? '').split('\n').map((z) => z.trim()).filter(Boolean), ...(Array.isArray(arr) ? arr : [arr]).map(String)].join('\n') })); setRuleAi((xs) => xs.filter((z) => z !== x)) } }, L('采纳', 'Adopt')),
              h('button', { style: S.ghost, onClick: () => setRuleAi((xs) => xs.filter((z) => z !== x)) }, L('忽略', 'Ignore'))))) : null,
            FieldError({ text: formErrors.rules }),
          ),
            h('div', { style: S.field },
              h('span', { style: S.label }, L('反应表（场景 → 反应）', 'Reactions (scene → response)'), h(Info, { text: '具体到行为：被夸、被冷落、被误解、饿了……比形容词更能让人物稳住。' })),
              (form.reactions ?? []).map((r, idx) => h('div', { key: idx, style: S.row },
                h('input', { style: { ...S.input, width: 130 }, placeholder: L('场景', 'Scene'), value: r.scene, onChange: (ev) => setForm((f) => ({ ...f, reactions: (f.reactions ?? []).map((x, j) => (j === idx ? { ...x, scene: ev.target.value } : x)) })) }),
                h('input', { style: { ...S.input, flex: 1 }, placeholder: L('反应', 'Reaction'), value: r.reaction, onChange: (ev) => setForm((f) => ({ ...f, reactions: (f.reactions ?? []).map((x, j) => (j === idx ? { ...x, reaction: ev.target.value } : x)) })) }),
                h('button', { style: S.ghost, onClick: () => setForm((f) => ({ ...f, reactions: (f.reactions ?? []).filter((_, j) => j !== idx) })) }, L('删', 'Del')))),
              h('button', { style: S.ghost, onClick: () => setForm((f) => ({ ...f, reactions: [...(f.reactions ?? []), { scene: '', reaction: '' }] })) }, L('加一条', 'Add one')),
            ),
            h('div', { style: S.field },
              h('span', { style: S.label }, L('示例对话（只示范语气，不照抄）', 'Example dialogue (tone only)'), h(Info, { text: '给 2–3 组“用户说→她回”，让模型学到接话节奏；不要写成固定台词。' })),
              (form.dialogues ?? []).map((d, idx) => h('div', { key: idx, style: { marginBottom: 4 } },
                h('input', { style: { ...S.input, marginBottom: 2 }, placeholder: L('用户说', 'User says'), value: d.user, onChange: (ev) => setForm((f) => ({ ...f, dialogues: (f.dialogues ?? []).map((x, j) => (j === idx ? { ...x, user: ev.target.value } : x)) })) }),
                h('div', { style: S.row },
                  h('input', { style: { ...S.input, flex: 1 }, placeholder: L('她回', 'She replies'), value: d.reply, onChange: (ev) => setForm((f) => ({ ...f, dialogues: (f.dialogues ?? []).map((x, j) => (j === idx ? { ...x, reply: ev.target.value } : x)) })) }),
                  h('button', { style: S.ghost, onClick: () => setForm((f) => ({ ...f, dialogues: (f.dialogues ?? []).filter((_, j) => j !== idx) })) }, L('删', 'Del'))))),
              h('button', { style: S.ghost, onClick: () => setForm((f) => ({ ...f, dialogues: [...(f.dialogues ?? []), { user: '', reply: '' }] })) }, L('加一组', 'Add a set')),
            ),
            h('div', { style: S.field },
              h('span', { style: S.label }, L('世界与场景', 'World & scenes'), h(Info, { text: '地点、日常、社会规则、禁忌；可空。空着就不注入。' })),
              h('textarea', { style: { ...S.input, minHeight: 60, resize: 'vertical' }, value: form.world ?? '', onChange: (e) => setForm((f) => ({ ...f, world: e.target.value })) }),
            ),
              h('div', { style: S.field },
                h('span', { style: S.label }, '作息（一行一条：07:00-09:00 起床看手机）', h(Info, { text: '这个点她在做什么。留空就不注入。' })),
                h('textarea', { style: { ...S.input, minHeight: 54 }, value: form.routine ?? '', onChange: (e2) => setForm((f) => ({ ...f, routine: e2.target.value })), 'data-field': 'routine', 'aria-invalid': Boolean(formErrors.routine) }),
                FieldError({ text: formErrors.routine }),
              ),
              h('div', { style: S.field },
                h('span', { style: S.label }, L('判断框架（遇到分歧先看什么）', 'Judgment order'), h(Info, { text: '人/事/规则/关系，写一句就够。' })),
                h('textarea', { style: { ...S.input, minHeight: 48 }, value: form.judgment ?? '', onChange: (e2) => setForm((f) => ({ ...f, judgment: e2.target.value })) }),
              ),
              h('div', { style: S.field },
                h('span', { style: S.label }, '矛盾点（一行一条）', h(Info, { text: '嘴硬心软、懒但认真——写她的张力。' })),
                h('textarea', { style: { ...S.input, minHeight: 48 }, value: form.contradictions ?? '', onChange: (e2) => setForm((f) => ({ ...f, contradictions: e2.target.value })) }),
              ),
              h('div', { style: S.field },
                h('span', { style: S.label }, '对熟人 / 对陌生人', h(Info, { text: '关系分层：对熟人怎么说话，对陌生人怎么说话。' })),
                h('textarea', { style: { ...S.input, minHeight: 44, marginBottom: 4 }, placeholder: '对熟人', value: form.relationClose ?? '', onChange: (e2) => setForm((f) => ({ ...f, relationClose: e2.target.value })) }),
                h('textarea', { style: { ...S.input, minHeight: 44 }, placeholder: '对陌生人', value: form.relationStranger ?? '', onChange: (e2) => setForm((f) => ({ ...f, relationStranger: e2.target.value })) }),
              ),
              h('div', { style: S.field },
                h('span', { style: S.label }, '反例对话（用户 => 别这样回）', h(Info, { text: '一组错误示范，只用于提醒不要这样说。' })),
                h('textarea', { style: { ...S.input, minHeight: 48 }, value: form.antiDialogues ?? '', onChange: (e2) => setForm((f) => ({ ...f, antiDialogues: e2.target.value })) }),
              ),
              ),
            h(
              'div',
              { style: S.field },
            h('span', { style: S.label }, '不主动提 / 不把话题拉回（空格或逗号分隔）', h(Info, { text: '写行为方向，不写禁词清单：例如「不把话题拉回吃饭」「不主动提成绩」。' })),
            h('input', { style: S.input, value: form.banned, onChange: set('banned'), placeholder: '嘛 啦 呀' }),
          ),
          h(
            'div',
            { style: { ...S.field } },
            h('span', { style: S.label }, '关系', h(Info, { text: '每张卡各自的关系视角。对象可以是你、一个人、或另一张卡；对方不存在时先记 pending，建好后自动接上。' })),
            ...(form.relations ?? []).map((r, i) =>
              h(
                'div',
                { key: i, style: { ...S.row, marginBottom: 4 } },
                h('select', { style: { ...S.input, width: 86 }, value: r.subject_kind, onChange: (ev) => setForm((f) => ({ ...f, relations: (f.relations ?? []).map((x, j) => (j === i ? { ...x, subject_kind: ev.target.value } : x)) })) },
                  h('option', { value: 'owner' }, L('你', 'You')),
                  h('option', { value: 'person' }, '一个人'),
                  h('option', { value: 'card' }, '一张卡'),
                ),
                h('input', { style: { ...S.input, flex: 1 }, placeholder: '名字 / 卡 id', value: r.subject_ref, onChange: (ev) => setForm((f) => ({ ...f, relations: (f.relations ?? []).map((x, j) => (j === i ? { ...x, subject_ref: ev.target.value } : x)) })) }),
                h('select', { style: { ...S.input, width: 82 }, value: r.kind, onChange: (ev) => setForm((f) => ({ ...f, relations: (f.relations ?? []).map((x, j) => (j === i ? { ...x, kind: ev.target.value } : x)) })) },
                  ['family', 'beloved', 'partner', 'friend', 'colleague', 'stranger', 'rival'].map((k) => h('option', { key: k, value: k }, RELATION_KIND_LABEL[k] ?? k)),
                ),
                h('input', { style: { ...S.input, width: 58 }, type: 'number', min: 0, max: 1, step: 0.05, value: r.strength, onChange: (ev) => setForm((f) => ({ ...f, relations: (f.relations ?? []).map((x, j) => (j === i ? { ...x, strength: ev.target.value } : x)) })) }),
                h('button', { style: S.dangerBtn, onClick: () => setForm((f) => ({ ...f, relations: (f.relations ?? []).filter((_, j) => j !== i) })) }, L('删', 'Del')),
              ),
            ),
            h('button', { style: S.linkBtn, onClick: () => setForm((f) => ({ ...f, relations: [...(f.relations ?? []), { subject_kind: 'owner', subject_ref: 'person_owner', kind: 'friend', strength: 0.5 }] })) }, L('加一条关系', 'Add a relation')),
            FieldError({ text: formErrors.relations }),
          ),
          form.id
            ? h(
                'div',
                { style: { ...S.card, marginBottom: 8 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, 'Token（按天）'),
                tokenEdit
                  ? h(
                      'div',
                      null,
                      kv(L('今日', 'Today'), `${tokenEdit.stats?.today?.total ?? 0} tokens`),
                      kv(L('累计', 'Total'), `${tokenEdit.stats?.total?.total ?? 0} tokens`),
                      kv(L('预算', 'Budget'), tokenEdit.budget > 0 ? `${tokenEdit.budget} tokens/天` : L('不限', 'No limit')),
            tokenEdit.warn && !tokenEdit.muted ? h('div', { style: { ...S.hint, color: '#9a6700' } }, '已用掉预算的 80%。') : null,
                      tokenEdit.muted ? h('div', { style: { ...S.hint, color: C.danger } }, L('今日额度已用完：她会被禁言，直到明天。', 'Daily budget used: muted until tomorrow.')) : null,
                      h(
                        'div',
                        { style: { ...S.row, marginTop: 6 } },
                        h('input', {
                          style: { ...S.input, flex: 1 },
                          type: 'number',
                          min: 0,
                          placeholder: '每日 token 预算（0 = 不限）',
                          value: tokenEdit.budgetInput,
                          onChange: (ev) => setTokenEdit((x) => (x ? { ...x, budgetInput: ev.target.value } : x)),
                        }),
                        h('button', { style: S.ghost, onClick: saveTokenBudget }, '保存预算'),
                      ),
                      (tokenEdit.stats?.daily ?? []).length
                        ? h('div', { style: { ...S.hint, marginTop: 4 } }, '最近：' + tokenEdit.stats.daily.slice(0, 7).map((d) => `${d.day} ${d.total}`).join(' · '))
                        : null,
                    )
                  : SkeletonBlock({ rows: 2 }),
              )
            : null,
          notice ? h('div', { style: { fontSize: 12, color: C.dim, marginTop: 4 } }, notice) : null,
        )

      const agoOf = (iso) => {
        if (!iso) return '—'
        const ms = Date.now() - Date.parse(iso)
        if (!Number.isFinite(ms) || ms < 0) return '—'
        if (ms < 60_000) return '刚刚'
        if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} 分钟前`
        if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} 小时前`
        return `${Math.floor(ms / 86_400_000)} 天前`
      }

      const doPurge = async () => {
        if (busy) return
        setBusy(true)
        setListNote(null)
        try {
          const r = await call('api/dsh-mind/cards', { op: 'purge' })
          if (!r.ok) throw new Error(r.error ?? 'unknown')
          setListNote(`已清理 ${r.removed} 张${(r.failed ?? []).length ? `，${r.failed.length} 张失败` : ''}`)
          await loadCards()
        } catch (e) {
          setError(String(e.message ?? e))
        } finally {
          setBusy(false)
        }
      }

      const doCancelDelete = async (card) => {
        if (busy) return
        setBusy(true)
        setListNote(null)
        try {
          const r = await call('api/dsh-mind/cards', { op: 'cancel', id: card.id })
          if (!r.ok) throw new Error(r.error ?? 'unknown')
          setListNote('已取消删除标记')
          await loadCards()
        } catch (e) {
          setError(String(e.message ?? e))
        } finally {
          setBusy(false)
        }
      }

      // ── 列表 ────────────────────────────────────────────
        const cardDetailView = () => {
          if (!cardDetailData) return SkeletonDetail()
          const d = cardDetailData
          const c = d.card
          const stats = d.token.stats
          const daily = [...(stats.daily ?? [])].reverse()
          const max = Math.max(1, ...daily.map((x) => Number(x.total) || 0))
          const W = 280
          const H = 64
          const PAD = 4
          const pts = daily
            .map((x, i) => {
              const px = PAD + (i * (W - 2 * PAD)) / Math.max(1, daily.length - 1)
              const py = H - PAD - ((Number(x.total) || 0) / max) * (H - 2 * PAD)
              return `${px.toFixed(1)},${py.toFixed(1)}`
            })
            .join(' ')
          const openMemoryTab = (id) => { loadMemLayers(id); let v = 'all'; try { v = localStorage.getItem('dsh-mind.memView.' + id) || 'all' } catch { v = 'all' } setMemView(v); if (v === 'temp') loadMemTemp(id); else if (v === 'quar') loadMemQuar(id); else loadCardMemories(id, 1, memQuery) }
          async function loadMemLayers(id) { try { const r = await call('api/dsh-mind/cards', { op: 'memoryLayers', id }); if (r.ok) setMemLayers(r) } catch { /* ignore */ } }
          async function loadChannels() { try { const [l, h, o, i] = await Promise.all([call('api/dsh-mind/channels', { op: 'list' }), call('api/dsh-mind/channels', { op: 'health' }), call('api/dsh-mind/channels', { op: 'outbox', limit: 10 }), call('api/dsh-mind/channels', { op: 'inbox', limit: 10 })]); if (l.ok) setChannelData({ ...l, health: h.adapters ?? [], outbox: o.items ?? [], inbox: i.items ?? [] }) } catch { /* ignore */ } }
          async function saveQqAllow(list) { try { const c = channelData.config?.channels?.qq ?? {}; const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { ...c, allowlist: list } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); setAllowDraft(''); await loadChannels() } catch (e2) { setRelNotice('白名单保存失败：' + (e2.message ?? e2)) } }
          async function loadRetention(id) { try { const r = await call('api/dsh-mind/cards', { op: 'retentionPlan', id }); if (r.ok) setRetentionPlan(r) } catch { /* ignore */ } }
          async function loadExpression(id) { try { const r = await call('api/dsh-mind/cards', { op: 'expression', id }); if (r.ok) setExpressionData(r) } catch { /* ignore */ } }
          async function loadSchedule(id) { try { const r = await call('api/dsh-mind/cards', { op: 'schedule', id }); if (r.ok) setScheduleData(r) } catch { /* ignore */ } }
          async function loadInner(id) { try { const r = await call('api/dsh-mind/diagnostics', { op: 'inner' }); if (r.ok) setInnerData(r) } catch { /* ignore */ } }
          async function loadCardGraph(id) { try { const r = await call('api/dsh-mind/cards', { op: 'graph', id, ego: true, depth: 2 }); if (r.ok) { setCardGraph(r); setRelError(null) } else throw new Error(r.error ?? '图谱加载失败') } catch (e2) { setRelError(String(e2.message ?? e2)) } }
          const selectTab = (key) => {
            setCardTab(key)
            if (key === 'memory') openMemoryTab(c.id)
            if (key === 'album') loadMedia()
            if (key === 'interest') loadCardGraph(c.id)
            if (key === 'inner') loadInner(c.id)
            if (key === 'schedule') loadSchedule(c.id)
            if (key === 'expression') loadExpression(c.id)
            if (key === 'learn' && !cardLearn) loadCardLearn(c.id)
            loadTeaching(c.id)
            if (key === 'presence' && !cardPresence) loadCardPresence()
            if (key === 'growth') { loadValues(); loadLife(); loadJournals(c.id); loadTimeline(c.id); loadLearn(c.id); loadFeed(c.id); loadQuestion(); loadStatus(); loadReminders(); loadDrafts(); loadOutbox(); loadCalendar(); loadCapsules(); loadCommands() }
            if (key === 'learn') loadStudy()
            if ((key === 'growth' || key === 'learn') && !goals.length) loadGoals()
            if (key === 'persona' || key === 'more') setCardRulesEdit([...(c.rules ?? [])])
            if (key === 'relations') { setRelList([...(d.relations ?? [])]); if (!personsList) loadCardPersons(); setRelNotice('') }
          }
          const tabBtn = (key, label) => h('button', { key, 'data-card-tab': key, style: S.tab(cardTab === key), onClick: () => selectTab(key) }, label)
          const openMoreTab = (key) => {
            setMoreTab(key)
            setCardTab('more')
            if (key === 'persona') setCardRulesEdit([...(c.rules ?? [])])
            if (key === 'settings') { loadRetention(c.id); loadChannels() }
            if (key === 'growth') { loadLife(); loadJournals(c.id); loadTimeline(c.id); loadFeed(c.id); loadQuestion(); loadStatus(); loadReminders(); loadCalendar(); loadCapsules(); loadCommands() }
            if (key === 'learn') { loadCardLearn(c.id); loadTeaching(c.id) }
            if (key === 'outing' && !outingData) loadOuting(c.id)
          }
          async function loadOuting(id) {
            try {
              const s = await call('api/dsh-mind/cards', { op: 'outingSettings', id })
              const it = await call('api/dsh-mind/cards', { op: 'outingItems', id })
              const dr = await call('api/dsh-mind/cards', { op: 'outingDrafts', id })
              setOutingData({ settings: s.ok ? s : null, items: it.ok ? it.items ?? [] : [], drafts: dr.ok ? dr.drafts ?? [] : [] })
              if (s.ok && s.forum) setOutingForum(s.forum)
    if (s.ok && s.cookie) setOutingCookie(s.cookie)
            } catch (e2) { setRelNotice('外出加载失败：' + (e2.message ?? e2)) }
          }
          const saveOuting = async (patch) => { if (!cardDetailData) return; try { const cur = outingData?.settings ?? {}; const r = await call('api/dsh-mind/cards', { op: 'setOutingSettings', id: cardDetailData.card.id, enabled: patch.enabled ?? cur.enabled, posting: patch.posting ?? cur.posting, review: patch.review ?? cur.review, forum: patch.forum ?? outingForum, forums: String(patch.forum ?? outingForum).split(/[,，;；]/).map((x) => x.trim()).filter(Boolean), cookie: patch.cookie ?? outingCookie }); if (!r.ok) throw new Error(r.error ?? L('保存失败', 'Save failed')); await loadOuting(cardDetailData.card.id) } catch (e2) { setRelNotice('外出保存失败：' + (e2.message ?? e2)) } }
          const refreshOuting = async () => { if (!cardDetailData) return; setOutingBusy(true); try { const r = await call('api/dsh-mind/cards', { op: 'outingRefresh', id: cardDetailData.card.id, forum: outingForum }); if (!r.ok) throw new Error(r.error ?? '刷帖失败'); await loadOuting(cardDetailData.card.id) } catch (e2) { setRelNotice('刷帖失败：' + (e2.message ?? e2)) } finally { setOutingBusy(false) } }
          const draftOuting = async (item) => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'outingDraft', id: cardDetailData.card.id, itemId: item.id, forum: item.forum, title: item.title, url: item.url, excerpt: item.excerpt }); if (!r.ok) throw new Error(r.error ?? '生成失败'); await loadOuting(cardDetailData.card.id) } catch (e2) { setRelNotice('生成失败：' + (e2.message ?? e2)) } }
          const checkOutingLogin = async () => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'outingLoginCheck', id: cardDetailData.card.id }); setOutingLoginState(r) } catch (e2) { setRelNotice('检测失败：' + (e2.message ?? e2)) } }
          const loadMyThreads = async () => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'outingMyThreads', id: cardDetailData.card.id }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setOutingMyThreads(r.threads ?? []) } catch (e2) { setRelNotice('我的帖子失败：' + (e2.message ?? e2)) } }
          const sendOutingPost = async () => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'outingPost', id: cardDetailData.card.id, content: outingPostText }); if (!r.ok) throw new Error(r.error ?? '发帖失败'); setOutingPostText(''); setRelNotice('已发帖') } catch (e2) { setRelNotice('发帖失败：' + (e2.message ?? e2)) } }
          const readOutingReplies = async (item) => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'outingReplies', id: cardDetailData.card.id, tid: item.tid }); if (!r.ok) throw new Error(r.error ?? L('读取失败', 'Read failed')); setOutingRepliesData(r.replies ?? []) } catch (e2) { setRelNotice('读回复失败：' + (e2.message ?? e2)) } }
          const readOutingItem = async (item) => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'outingRead', id: cardDetailData.card.id, tid: item.tid }); if (!r.ok) throw new Error(r.error ?? L('读取失败', 'Read failed')); setOutingReading({ title: r.title || item.title, body: r.body || '', url: r.url, item }) } catch (e2) { setRelNotice(L('读取失败：', 'Read failed: ') + (e2.message ?? e2)) } }
          const decideOuting = async (id, status) => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'outingDecide', id: cardDetailData.card.id, draftId: id, status }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadOuting(cardDetailData.card.id) } catch (e2) { setRelNotice(L('审核失败：', 'Review failed: ') + (e2.message ?? e2)) } }

          const outingPanel = h('div', null,
            h('div', { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '出门（贴吧）'),
              h('div', { style: S.hint }, '默认只读；审核开启时回复只存本地，不发帖。'),
              h('label', { style: { fontSize: 12, display: 'block', marginTop: 4 } }, h('input', { type: 'checkbox', checked: Boolean(outingData?.settings?.enabled), onChange: () => saveOuting({ enabled: !outingData?.settings?.enabled }) }), ' 允许出门'),
              h('label', { style: { fontSize: 12, display: 'block' } }, h('input', { type: 'checkbox', checked: Boolean(outingData?.settings?.posting), onChange: () => saveOuting({ posting: !outingData?.settings?.posting }) }), ' 允许发言'),
              h('label', { style: { fontSize: 12, display: 'block' } }, h('input', { type: 'checkbox', checked: outingData?.settings?.review !== false, onChange: () => saveOuting({ review: !(outingData?.settings?.review !== false) }) }), ' 审核（只存草稿）'),
              h('div', { style: { ...S.row, marginTop: 6 } },
                h('input', { style: { ...S.input, flex: 1 }, placeholder: '贴吧吧名（多个用逗号，默认：大肥鱼吧）', value: outingForum, onChange: (e2) => setOutingForum(e2.target.value) }),
                h('button', { style: S.ghost, onClick: () => saveOuting({ forum: outingForum }) }, '存吧名'),
                h('button', { style: S.primary, disabled: outingBusy, onClick: refreshOuting }, outingBusy ? '刷帖中…' : '刷帖'), h('button', { style: S.ghost, onClick: () => (outingReading ? readOutingReplies(outingReading.item) : setRelNotice('先读一篇正文，再看回复')) }, L('看回复', 'View reply'))),
    h('div', { style: { ...S.row, marginTop: 4 } },
      h('input', { style: { ...S.input, flex: 1 }, type: 'password', placeholder: '登录 Cookie（BDUSS，可选；不填只能读公开页）', value: outingCookie, onChange: (e2) => setOutingCookie(e2.target.value) }),
      h('button', { style: S.ghost, onClick: () => saveOuting({ cookie: outingCookie }) }, '存 Cookie')),
    h('div', { style: { ...S.row, marginTop: 4 } },
      h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'outingLogin', id: cardDetailData.card.id }); if (!r.ok) throw new Error(r.error === 'playwright_missing' ? '未安装 playwright-core' : r.error); setRelNotice('登录窗口已打开，请在 Edge 里登录贴吧') } catch (e2) { setRelNotice('打开登录窗口失败：' + (e2.message ?? e2)) } } }, '打开登录窗口（Edge）'),
      h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'outingLoginCapture', id: cardDetailData.card.id }); if (!r.ok) throw new Error(r.error === 'no_login_cookie' ? '没有读到登录 Cookie：确认已登录且窗口还开着' : (r.error ?? L('失败', 'Failed'))); setRelNotice('已读取登录 Cookie'); await checkOutingLogin() } catch (e2) { setRelNotice('读取登录失败：' + (e2.message ?? e2)) } } }, '读取登录'),
      h('button', { style: S.ghost, onClick: async () => { try { await call('api/dsh-mind/cards', { op: 'outingBrowserClose', id: cardDetailData.card.id }); setRelNotice('浏览器已关闭') } catch (e2) { setRelNotice('关闭失败：' + (e2.message ?? e2)) } } }, '关闭浏览器')),
    h('div', { style: { ...S.row, marginTop: 4 } },
      h('button', { style: S.ghost, onClick: checkOutingLogin }, '检测登录'),
      h('button', { style: S.ghost, onClick: loadMyThreads }, '我的帖子'),
      outingLoginState ? h('span', { style: S.hint }, outingLoginState.loggedIn ? '已登录' : (outingLoginState.reason === 'no_cookie' ? '未填 Cookie' : outingLoginState.hasCookie ? 'Cookie 未通过贴吧登录校验（可能过期/缺 STOKEN）' : '未登录')) : null),
    (outingData?.settings?.posting && outingData?.settings?.review === false) ? h('div', { style: { ...S.row, marginTop: 4 } },
      h('input', { style: { ...S.input, flex: 1 }, placeholder: '发一条新帖（真实发布）', value: outingPostText, onChange: (e2) => setOutingPostText(e2.target.value) }),
      h('button', { style: S.dangerBtn, onClick: sendOutingPost }, '发新帖')) : null,
    outingMyThreads.length ? h('div', { style: S.card }, outingMyThreads.map((x) => h('div', { key: x.tid, style: S.kv }, h('span', null, x.title), h('a', { href: x.url, target: '_blank', rel: 'noreferrer', style: { fontSize: 12 } }, '打开')))) : null,
            ),
            outingReading ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, outingReading.title), h('div', { style: { fontSize: 12, whiteSpace: 'pre-wrap', marginBottom: 6 } }, outingReading.body || '（没读到正文）'), h('button', { style: S.ghost, onClick: () => draftOuting({ ...outingReading.item, title: outingReading.title, excerpt: outingReading.body, url: outingReading.url }) }, '就这篇生成回复'), h('button', { style: S.ghost, onClick: () => readOutingReplies(outingReading.item) }, L('看回复', 'View reply'))) : null,
            outingRepliesData ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '帖子回复'), outingRepliesData.length ? outingRepliesData.map((x) => h('div', { key: x.id, style: { fontSize: 12, marginBottom: 4 } }, h('span', { style: S.hint }, (x.tone === 'aggressive' ? '⚠ ' : x.tone === 'friendly' ? '☺ ' : '') + (x.author || '匿名')), ' ', x.text)) : EmptyState({ title: '没有回复。', inline: true })) : null,
            (outingData?.items ?? []).length ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '看到的帖子'), (outingData.items ?? []).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.title), h('button', { style: S.ghost, onClick: () => draftOuting(x) }, '生成回复')))) : EmptyState({ title: '暂无刷到帖子。', inline: true }),
            (outingData?.drafts ?? []).length ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '待审回复'), (outingData.drafts ?? []).map((x) => h('div', { key: x.id, style: { fontSize: 12, marginBottom: 6 } }, h('div', { style: S.hint }, x.title), h('div', null, x.reply), h('button', { style: S.ghost, onClick: () => decideOuting(x.id, 'approved') }, L('通过', 'Pass')), h('button', { style: S.ghost, onClick: () => decideOuting(x.id, 'rejected') }, '拒绝')))) : EmptyState({ title: '没有待审回复。', inline: true }),
          )
          const kpi = (label, value, sub) => h('div', { style: { ...S.card, minWidth: 120, flex: 1 } }, h('div', { style: { fontSize: 11, color: C.dim, marginBottom: 2 } }, label), h('div', { style: { fontSize: 20, fontWeight: 700 } }, String(value)), sub ? h('div', { style: { ...S.hint, marginTop: 2 } }, sub) : null)
          const todayPct = d.token.budget > 0 ? Math.min(100, Math.round((Number(stats.today.total) || 0) / d.token.budget * 100)) : 0
          const lastAt = d.db.lastAt ? String(d.db.lastAt).slice(0, 16).replace('T', ' ') : '—'
          const recentOne = (d.db.recent ?? [])[0]
          const historyTop = (d.db.history ?? []).slice(0, 3)
          // v42 F44 最近对话入口：只展示真实的会话绑定与最后活动；没有就说明下一步，不伪造会话。
          const listCard = cards.find((x) => x.id === c.id) ?? {}
          const sessionId = c.session ?? ''
          const boundAt = (() => {
            if (!listCard.boundAt) return ''
            const dt = new Date(listCard.boundAt)
            return isNaN(dt.getTime()) ? '' : `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
          })()
          const copyText = async (text, okMsg) => {
            try {
              if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(String(text))
                setNotice(okMsg)
              } else setNotice(okMsg + '：' + text)
            } catch {
              setNotice('复制失败，会话 ID：' + text)
            }
          }
          const canJumpSession = typeof HOST_OPEN_SESSION === 'function'
          const jumpToSession = (id) => {
            if (!canJumpSession) { setNotice('宿主未提供跳转接口：只能复制会话 ID 或先看最近记忆。'); return }
            try { HOST_OPEN_SESSION(id); setNotice('已请求宿主打开会话') } catch (e) { setNotice('跳转失败：' + (e.message ?? e)) }
          }
          const recentConversation = h(
            'div',
            { style: S.card, 'data-section': 'recent-conversation', 'data-session-jump': canJumpSession ? 'available' : 'unavailable' },
            h('div', { style: S.sectionTitle }, h(Icon, { name: 'clock', size: 12, color: C.faint }), '最近对话'),
            sessionId
              ? h(
                  'div',
                  null,
                  h('div', { style: { fontSize: TYPE.sm } }, `已绑定会话 · ${String(sessionId).slice(0, 12)}${String(sessionId).length > 12 ? '…' : ''}`),
                  h('div', { style: S.hint }, `最后活动 ${lastAt}${boundAt ? ` · 绑定于 ${boundAt}` : ''} · 记忆 ${d.db.memories ?? 0} 条`),
                  h(
                    'div',
                    { style: { ...S.row, marginTop: 6, flexWrap: 'wrap' } },
                    canJumpSession
                      ? h('button', { style: S.primary, onClick: () => jumpToSession(sessionId) }, '跳到会话')
                      : h('span', { style: { ...S.hint, 'data-host-session-jump': 'unavailable' } }, '宿主未提供跳转接口'),
                    h('button', { style: S.ghost, onClick: () => selectTab('memory') }, '看最近记忆'),
                    h('button', { style: S.ghost, onClick: () => copyText(sessionId, '会话 ID 已复制') }, '复制会话 ID'),
                  ),
                )
              : EmptyState({
                  icon: 'clock',
                  title: '暂无最近对话',
                  hint: '在会话里选中这张卡后，这里会出现会话入口。',
                  action: h('button', { style: S.ghost, onClick: () => selectTab('memory') }, '先看她的记忆'),
                }),
          )
          // v42 F50 数据可视化扩展：token 趋势 / 关系构成 / 习惯 / 维度变化，全部用真实字段。
          const relKindCounts = (d.relations ?? []).reduce((m, r) => {
            const k = RELATION_KIND_LABEL[r.kind] ?? r.kind ?? '其他'
            m[k] = (m[k] ?? 0) + 1
            return m
          }, {})
          const habitItems = (d.db.habits ?? []).map((x) => ({ id: `${x.kind}:${x.key}`, label: String(x.key ?? x.kind ?? '—'), value: Number(x.count) || 0 }))
          const historyValues = [...(d.db.history ?? [])].reverse()
          const charts = h(
            'div',
            { style: { ...S.grid2, marginBottom: SPACE.sm } },
            ChartCard({ title: '用量趋势', caption: `近 ${daily.length} 天 · 数据来自本卡 token 账本`, children: daily.length >= 2 ? h(Sparkline, { values: daily.map((x) => Number(x.total) || 0), width: 220, height: 40 }) : chartEmpty('最近没有用量。') }),
            ChartCard({ title: '关系构成', caption: `共 ${(d.relations ?? []).length} 条关系`, children: (d.relations ?? []).length ? DonutChart({ items: Object.entries(relKindCounts).map(([label, value]) => ({ label, value })), size: 128, unit: '关系数' }) : chartEmpty('暂无关系数据。') }),
            ChartCard({ title: '习惯记录', caption: '口径：习惯表按次数排序（最多 8 条）', children: habitItems.length ? BarChart({ items: habitItems.slice(0, 8), width: 260, unit: ' 次' }) : chartEmpty('暂无习惯数据。') }),
            ChartCard({ title: '维度变化', caption: `近 ${historyValues.length} 次变化`, children: historyValues.length >= 2 ? LineChart({ values: historyValues.map((x) => Number(x.to_value)), labels: historyValues.map((x) => String(x.at ?? '').slice(5, 10)), width: 260, height: 96 }) : chartEmpty('还不够画趋势。') }),
          )
          const dashboard = h('div', null,
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 } },
              kpi(L('记忆', 'Memories'), d.db.memories ?? 0, L('最后活动 ', 'Last ') + lastAt),
              kpi(L('关系', 'Relations'), (d.relations ?? []).length, (d.relations ?? [])[0]?.label ?? L('暂无关系', 'No relations yet')),
              kpi(L('今日 token', 'Today tokens'), stats.today.total ?? 0, d.token.budget > 0 ? `预算 ${d.token.budget}` : L('不限', 'No limit')),
              kpi(L('今日预算', 'Budget'), d.token.budget > 0 ? todayPct + '%' : '—', d.token.budget > 0 ? `${stats.today.total} / ${d.token.budget}` : L('未设预算', 'Not set'))),
            h('div', { style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('此刻', 'Right now')), h('div', { style: { fontSize: 13, marginBottom: 2 } }, c.bound ? L('已绑定会话', 'Bound to a session') : L('未绑定', 'Not bound')), h('div', { style: S.hint }, recentOne ? L('最近：', 'Latest: ') + String(recentOne.gist ?? recentOne.title ?? '').slice(0, 90) : L('暂无记忆', 'No memories yet'))),
            d.token.budget > 0 ? h('div', { style: { ...S.card, display: 'flex', alignItems: 'center', gap: 10 } }, h(RingGauge, { value: todayPct / 100, label: '今日预算' }), h('div', { style: { flex: 1 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('今日花费', 'Today spend')), h('div', { style: { height: 8, borderRadius: 4, background: C.bg3, overflow: 'hidden' } }, h('div', { style: { width: todayPct + '%', height: '100%', background: todayPct >= 100 ? C.danger : todayPct >= 80 ? '#9a6700' : C.accent } })), h('div', { style: { ...S.hint, marginTop: 3 } }, `${stats.today.total} / ${d.token.budget} tokens`))) : null,
            historyTop.length ? h('div', { style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('最近变化', 'Recent changes')), historyTop.map((x, i) => h('div', { key: i, style: S.kv }, h('span', null, x.dim), h('span', null, `${Number(x.from_value).toFixed(1)} → ${Number(x.to_value).toFixed(1)}`)))) : null,
            charts)
          const albumCard = mediaItems.length ? h('div', { style: { ...S.card } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('相册', 'Album')),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } }, mediaItems.slice(0, 12).map((m) => h('div', { key: m.id, style: { width: 92, fontSize: 10, color: C.dim } }, m.kind === 'image' && /^https?:/i.test(String(m.ref ?? '')) ? h('img', { src: m.ref, alt: m.desc ?? '', style: { width: 92, height: 92, objectFit: 'cover', borderRadius: 6 } }) : h('div', { style: { width: 92, height: 92, borderRadius: 6, background: C.bg3, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, m.kind ?? 'media'), h('div', { style: { marginTop: 2 } }, String(m.desc ?? m.ref ?? '').slice(0, 30)))))
          ) : null
          const moodCard = cardMood && (cardMood.values ?? []).length ? h('div', { style: { ...S.card } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('心情', 'Mood')),
            h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '2px 10px' } },
              (cardMood.values ?? []).map((v) => h('div', { key: v.name, style: S.kv }, h('span', null, v.name), h('span', null, String(v.value))))),
            (cardMood.trivia ?? []).length ? h('div', { style: { ...S.hint, marginTop: 3 } }, '旁边：' + (cardMood.trivia ?? []).join('；')) : null
          ) : null
          const infoTab = h(
            'div',
            null,
            h('div', { style: S.card }, h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 2 } }, String(d.card.name || '') + (c.bound ? ' · 已绑定' : ' · 未绑定')), h('div', { style: S.hint }, String(c.oneLine || '暂无一句话简介')), h('div', { style: { ...S.row, marginTop: 6 } }, h('span', { style: S.hint }, L('记忆 ', 'Memory ') + (d.db.memories ?? 0)), h('span', { style: S.hint }, '关系 ' + ((d.relations ?? []).length)), h('span', { style: S.hint }, d.token.budget > 0 ? ('预算 ' + d.token.budget + '/天') : '预算不限'))),
            recentConversation,
            dashboard,
            h('div', { style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('此刻在做', 'Current activity')), h('div', { style: S.hint }, activityFocus?.current ? (activityFocus.current.kind + (activityFocus.current.ref ? ' · ' + activityFocus.current.ref : '') + (activityFocus.busy ? ' · 忙' : ' · 空闲')) : '空闲'), h('div', { style: S.hint }, '队列 ' + (activityFocus?.queue?.length ?? 0) + ' 件'), h('div', { style: { ...S.row, marginTop: 4 } }, h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'activityNext', id: c.id }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadCardDetail(c.id) } catch (e2) { setRelNotice('下一个失败：' + (e2.message ?? e2)) } } }, '下一个'), h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'activityAutoCheckpoint', id: c.id }); if (!r.ok) throw new Error(r.error ?? '失败'); setRelNotice('检查点：' + r.summary); await loadCardDetail(c.id) } catch (e2) { setRelNotice('总结失败：' + (e2.message ?? e2)) } } }, '自动总结'), h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'activityEnd', id: c.id, note: '手动结束' }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadCardDetail(c.id) } catch (e2) { setRelNotice('结束失败：' + (e2.message ?? e2)) } } }, '结束'))),
            h('div', { style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('记忆容量', 'Memory capacity')), h('div', { style: S.hint }, L('当前 ', 'Now ') + (d.db.memories ?? 0) + L(' 条 · 最近 ', ' · latest ') + lastAt + L(' · 最近列表 ', ' · recent ') + ((d.db.recent ?? []).length) + L(' 条', ''))),
            albumCard,
            h('div', { style: S.card, 'data-card-media': 'editor' },
              h('div', { style: S.sectionTitle }, h(Icon, { name: 'gallery', size: 12, color: C.faint }), '封面 / 头像'),
              h('div', { style: S.hint }, mediaSourceOf(c) === 'card'
                ? '来源：卡的 cover/avatar 字段（真实字段）。'
                : mediaSourceOf(c) === 'local'
                  ? '来源：本机设置（后端没有封面/头像字段，没有假装有）。'
                  : '来源：首字回退。后端没有 cover/avatar 字段；可在这里存本机地址。'),
              h('div', { style: { ...S.row, marginTop: 6, flexWrap: 'wrap' } },
                h('input', { style: { ...S.input, flex: 1, minWidth: 140 }, placeholder: '封面 URL / data URI（只存本机）', value: mediaCover, onChange: (ev) => setMediaCover(ev.target.value), 'aria-label': '封面地址' }),
                h('input', { style: { ...S.input, flex: 1, minWidth: 140 }, placeholder: '头像 URL / data URI（只存本机）', value: mediaAvatar, onChange: (ev) => setMediaAvatar(ev.target.value), 'aria-label': '头像地址' })),
              h('div', { style: { ...S.row, marginTop: 6, flexWrap: 'wrap' } },
                h('button', { style: S.primary, onClick: () => { writeCardMedia(c.id, { cover: mediaCover, avatar: mediaAvatar }); setMediaMsg('已保存到本机；刷新后仍显示。'); } }, '保存本机卡面'),
                h('button', { style: S.ghost, onClick: () => { writeCardMedia(c.id, { cover: '', avatar: '' }); setMediaCover(''); setMediaAvatar(''); setMediaMsg('已清除本机卡面，回退首字。'); } }, '清除并回退首字'),
                mediaMsg ? h('span', { style: S.hint }, mediaMsg) : null),
              h('div', { style: { ...S.hint, marginTop: 4 } }, '图片地址由你提供，面板不伪造图片；空着就显示姓名首字。')),
            moodCard,
            bookHtml ? h('div', { style: { position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,.5)', padding: 20 } }, h('div', { style: { background: C.bg, borderRadius: 8, height: '100%', display: 'flex', flexDirection: 'column' } }, h('div', { style: { ...S.row, padding: 8, borderBottom: '1px solid ' + C.border } }, h('div', { style: { flex: 1, fontWeight: 600 } }, '记忆书预览'), h('button', { style: S.ghost, onClick: () => setBookHtml('') }, L('关闭', 'Close'))), h('iframe', { srcDoc: bookHtml, style: { flex: 1, border: 'none', width: '100%' }, title: 'memory-book' }))) : null,
            h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('一致性检查', 'Consistency')), h('button', { style: S.ghost, onClick: () => runConsistency(c.id) }, '运行检查'), consistency ? h('div', { style: S.hint }, consistency.ok ? '没有明显矛盾。' : consistency.issues.map((x) => x.code + '：' + x.detail).slice(0, 5).join('；')) : null),
            h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('记忆健康', 'Memory health')), healthData ? h('div', { style: S.hint }, `热 ${healthData.hot} / 温 ${healthData.warm} / 冷 ${healthData.cold} · 活跃 ${healthData.active} · 休眠 ${healthData.dormant} · 隔离 ${healthData.quarantine}`) : null, h('button', { style: S.ghost, onClick: () => loadHealth(c.id) }, healthData ? L('刷新', 'Refresh') : '查看健康'), h('button', { style: S.ghost, onClick: runAudit }, '加密审计'), h('button', { style: S.ghost, onClick: () => openMemoryBook(c.id) }, L('记忆书', 'Memory book')), h('button', { style: S.ghost, onClick: showPrivacy }, '隐私报告')),
            h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('最近', 'Recent')),
              (d.db.recent ?? []).length ? (d.db.recent ?? []).slice(0, 3).map((m, i) => h('div', { key: m.id ?? i, style: { fontSize: 12, marginBottom: 3 } }, '· ' + String(m.gist ?? m.title ?? L('(无摘要)', '(no summary)')).slice(0, 60) + (m.origin ? ' · ' + (ORIGIN_LABEL[m.origin] ?? m.origin) : ''))) : EmptyState({ title: '暂无记忆。聊几句就有了。', inline: true }),
              h('div', { style: S.hint }, '最后活动：' + (d.db.lastAt ? String(d.db.lastAt).slice(0, 16).replace('T', ' ') : '—'))),
            h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '时间锚点'), h('div', { style: { fontSize: 12 } }, Object.entries(c.timeAnchor ?? {}).map(([k, v]) => `${k}：${v}`).join('；') || '—')),
            (c.rules ?? []).length ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('行为规则', 'Rules')), (c.rules ?? []).map((r, i) => h('div', { key: i, style: { fontSize: 12, lineHeight: 1.7 } }, `${i + 1}. ${r}`))) : null,
            (d.relations ?? []).length
              ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '关系'), (d.relations ?? []).map((r, i) => h('div', { key: i, style: S.kv }, h('span', null, r.label ?? r.subject_ref), h('span', null, `${RELATION_KIND_LABEL[r.kind] ?? r.kind} ${Number(r.strength ?? 0).toFixed(2)}`))))
              : null,
          )

          // v42 F51：回复级解释。宿主管线没有暴露「某一条聊天回复」的回合钩子，
          // 所以这里只解释真实拿得到的两类数据：最近回复的聚合诊断 + 本轮注入预览；不假装逐句归因。
          const replySummaryText = () => {
            const lines = [`人物卡：${c.name}（${c.id}）`, `回复样本：${diagResult?.stats?.replies ?? 0} 条`, `诊断评分：${diagResult?.score ?? '未跑'}`]
            for (const x of (diagResult?.issues ?? []).slice(0, 8)) lines.push(`· [${x.level ?? 'info'}] ${x.text ?? x.code ?? ''}${x.next ? ' → ' + x.next : ''}`)
            if (explainRes) lines.push(`注入预览：约 ${explainRes.used ?? '—'} tokens`, String(explainRes.tail ?? '').slice(0, 200))
            else lines.push('注入预览：还没跑')
            lines.push('口径：面板不读取聊天原文；逐条回复归因需要宿主回合钩子。')
            return lines.join('\n')
          }
          const replyExplainPanel = h('div', { 'data-reply-explain': '1' },
            h('div', { style: S.card },
              h('div', { style: S.sectionTitle }, h(Icon, { name: 'spark', size: 12, color: C.faint }), '回复级解释'),
              h('div', { style: S.hint }, '这里解释「她这条回复大概受什么影响」：逐轮记录 + 最近回复的聚合诊断 + 本轮注入预览。'),
              h('button', { style: S.ghost, onClick: () => loadReplyTrace(c.id) }, '加载逐轮记录'),
              replyTraces.length ? h('div', { style: { marginTop: SPACE.sm } }, replyTraces.slice(0, 5).map((x) => h('div', { key: x.id, style: { ...S.card, padding: '6px 8px', marginBottom: 4 } }, h('div', { style: S.hint }, '你：' + String(x.user_text ?? '').slice(0, 80)), h('div', { style: { fontSize: 12 } }, '她：' + String(x.assistant_text ?? '').slice(0, 160)), h('div', { style: S.hint }, String(x.at ?? '').slice(0, 19).replace('T', ' '))))) : null,
              h('div', { style: { ...S.row, marginTop: SPACE.sm, flexWrap: 'wrap' } },
                h('button', { style: S.primary, onClick: () => runDiagnose(c.id), disabled: busy }, '诊断最近回复'),
                h('button', { style: S.ghost, onClick: () => copyValue(replySummaryText(), '解释摘要已复制') }, '复制解释摘要'),
                h('button', { style: S.ghost, onClick: () => setCardTab('relations') }, '看关系背景')),
              diagResult
                ? h('div', { style: { marginTop: SPACE.sm } },
                  h('div', { style: S.kv }, h('span', null, '评分'), h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, String(diagResult.score ?? '—'))),
                  h('div', { style: S.kv }, h('span', null, '回复样本'), h('span', null, String(diagResult.stats?.replies ?? 0) + ' 条')),
                  (diagResult.stats?.replies ?? 0) === 0
                    ? EmptyState({ icon: 'memory', title: '暂无回复样本', hint: '先和她聊几句；样本只存在她自己的库里，面板读不到聊天原文。' })
                    : (diagResult.issues ?? []).length
                      ? (diagResult.issues ?? []).slice(0, 10).map((x, i) => h('div', { key: i, style: { ...S.hint, color: x.level === 'warn' ? C.warn : x.level === 'error' ? C.danger : C.dim, marginTop: 3 } },
                        `[${x.level ?? 'info'}] ${x.text ?? x.code ?? ''}`,
                        x.next ? h('span', { style: { color: C.faint } }, ' → ' + x.next) : null))
                      : h('div', { style: { ...S.hint, color: C.ok } }, '没有发现明显问题。'))
                : h('div', { style: { ...S.hint, marginTop: SPACE.sm } }, '还没跑诊断。')),
            h('div', { style: { ...S.card, marginTop: SPACE.sm } },
              h('div', { style: S.sectionTitle }, h(Icon, { name: 'memory', size: 12, color: C.faint }), '本轮注入预览'),
              h('div', { style: { ...S.row, marginTop: SPACE.xs } },
                h('input', { style: { ...S.input, flex: 1 }, placeholder: '问一句，看她会带入什么（真实拼装）', value: explainQ, onChange: (ev) => setExplainQ(ev.target.value), onKeyDown: (ev) => { if (ev.key === 'Enter') runExplain() }, 'aria-label': '注入预览的问题' }),
                h('button', { style: S.ghost, onClick: runExplain }, '预览')),
              explainRes
                ? h('div', { style: { marginTop: SPACE.xs } },
                  h('div', { style: S.hint }, `约 ${explainRes.used ?? '—'} tokens；下面是提示词尾部（截断）。`),
                  h('pre', { style: { ...S.hint, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 200, overflow: 'auto', margin: 0 } }, String(explainRes.tail ?? '').slice(0, 1500) || '（空）'))
                : h('div', { style: { ...S.hint, marginTop: SPACE.xs } }, '还没预览。')),
            h('div', { style: { ...S.card, marginTop: SPACE.sm } },
              h('div', { style: S.sectionTitle }, h(Icon, { name: 'spark', size: 12, color: C.faint }), '口径与限制'),
              h('div', { style: S.hint }, '逐条回复解释需要宿主暴露「本轮用户消息 → 回复」的回合钩子；当前宿主没有提供，面板也读不到聊天原文。'),
              h('div', { style: S.hint }, '因此这里不显示「某一条回复因为某条记忆才这么说」这种逐句归因，避免编造；聚合诊断与注入预览都是真实接口返回。')))
          const tokenTab = h(
            'div',
            null,
            h('div', { style: S.card }, kv(L('今日', 'Today'), `${stats.today.total} tokens`), kv(L('累计', 'Total'), `${stats.total.total} tokens`), kv(L('预算', 'Budget'), d.token.budget > 0 ? `${d.token.budget} tokens/天` : L('不限', 'No limit')), d.token.muted ? h('div', { style: { ...S.hint, color: C.danger } }, L('今日额度已用完：她会被禁言，直到明天。', 'Daily budget used: muted until tomorrow.')) : null),
            d.token.warn && !d.token.muted ? h('div', { style: { ...S.hint, color: '#9a6700' } }, '今日用量已到预算的 80%。') : null,
            h(
              'div',
              { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '用量趋势'),
              h('div', { style: S.row }, ['7', '14', '30'].map((n) => h('button', { key: n, style: S.tab(String(chartDays) === n), onClick: () => loadCardDetail(c.id, n) }, `${n} 天`))),
              h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, style: { display: 'block', marginTop: 6 } }, daily.length ? h('polyline', { points: pts, fill: 'none', stroke: C.accent, strokeWidth: 2 }) : h('line', { x1: PAD, y1: H - PAD, x2: W - PAD, y2: H - PAD, stroke: C.border, strokeWidth: 1 })),
              daily.length ? h('div', { style: { ...S.hint, marginTop: 2 } }, `${daily[0].day} 至 ${daily[daily.length - 1].day}，峰值 ${max}`) : h('div', { style: { ...S.hint, marginTop: 4 } }, '这段时间没有用量。'),
              (d.token.stats.byModel ?? []).length ? h('div', { style: S.card },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '按模型'),
                (d.token.stats.byModel ?? []).map((x) => h('div', { key: x.model, style: S.kv }, h('span', null, x.model), h('span', null, String(x.total)))),
              ) : null,
            ),
          )

          const albumPanel = h('div', null,
            h('div', { style: { ...S.card } },
              h('div', { style: { ...S.sectionTitle, justifyContent: 'space-between' } },
                h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(Icon, { name: 'gallery', size: 12, color: C.faint }), L('相册', 'Album')),
                h('span', { style: S.hint }, `${mediaItems.length} 张`),
                h('div', { style: { flex: 1 } }),
                h('button', { style: S.ghost, onClick: loadMedia }, '刷新相册')),
              mediaItems.length
                ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: SPACE.sm } },
                    mediaItems.map((m) => {
                      const isImage = m.kind === 'image' && /^(https?:|data:image\/)/i.test(String(m.ref ?? ''))
                      return h('button', {
                        key: m.id,
                        type: 'button',
                        style: { padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', color: C.dim, fontSize: 10 },
                        onClick: () => setAlbumPreview(m),
                        title: m.desc || m.ref || '媒体',
                      },
                        isImage
                          ? h('img', { src: m.ref, alt: m.desc ?? '', loading: 'lazy', style: { width: '100%', height: 96, objectFit: 'cover', borderRadius: RADIUS.md, border: `1px solid ${C.border}` } })
                          : h('div', { style: { width: '100%', height: 96, borderRadius: RADIUS.md, background: C.bg3, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 4 } },
                              h(Icon, { name: 'gallery', size: 18, color: C.faint }), m.kind ?? 'media'),
                        h('div', { style: { marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, String(m.desc ?? m.ref ?? '').slice(0, 30)))
                    }))
                : EmptyState({
                    icon: 'gallery',
                    title: '相册还是空的',
                    hint: '到「记忆」页把图片挂到一条记忆上，这里就会出现。',
                    action: h('button', { style: S.ghost, onClick: () => selectTab('memory') }, '去记忆页挂图'),
                  }),
            ),
            albumPreview
              ? h('div', {
                  role: 'dialog',
                  'aria-modal': 'true',
                  'aria-label': '图片预览',
                  style: { position: 'fixed', inset: 0, zIndex: TOKENS.z.portal, background: C.overlay, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 },
                  onClick: () => setAlbumPreview(null),
                },
                  h('div', { style: { maxWidth: '90vw', maxHeight: '86vh', overflow: 'auto', background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.xl, padding: 12, boxShadow: TOKENS.shadow.pop }, onClick: (ev) => ev.stopPropagation() },
                    h('div', { style: { ...S.row, marginBottom: 6 } },
                      h('div', { style: { flex: 1, fontWeight: 600, fontSize: TYPE.sm } }, albumPreview.desc || albumPreview.kind || '媒体'),
                      h('button', { style: S.ghost, onClick: () => setAlbumPreview(null) }, '关闭')),
                    /^(https?:|data:image\/)/i.test(String(albumPreview.ref ?? '')) && albumPreview.kind === 'image'
                      ? h('img', { src: albumPreview.ref, alt: albumPreview.desc ?? '', style: { maxWidth: '80vw', maxHeight: '70vh', objectFit: 'contain', borderRadius: RADIUS.md } })
                      : h('div', { style: S.hint }, String(albumPreview.ref ?? '（没有可预览的地址）')),
                    h('div', { style: { ...S.hint, marginTop: 6 } }, '来源：记忆附件 · 只读')))
              : null,
          )
          const admissionCard = cardAdmissions ? h('div', { style: { ...S.card } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('准入状态', 'Admission')),
            h('select', { style: { ...S.input, width: '100%', marginTop: 4 }, value: admissionDim, onChange: (e) => openAdmission(e.target.value) }, Object.keys(cardAdmissions.traits ?? {}).map((dim) => h('option', { key: dim, value: dim }, dim))),
            h('textarea', { style: { ...S.input, width: '100%', minHeight: 100, marginTop: 4 }, placeholder: '八项准入 JSON', value: admissionJson, onChange: (e) => setAdmissionJson(e.target.value) }),
            h('div', { style: { ...S.row, marginTop: 4 } }, h('button', { style: S.ghost, onClick: () => saveAdmission(d.card.id) }, '保存准入'), h('button', { style: S.ghost, onClick: () => openAdmission(admissionDim) }, '重载'), admissionMsg ? h('span', { style: S.hint }, admissionMsg) : null)
          ) : null
          const personaTab = h(
            'div',
            null,
            h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '六维'), Object.entries(c.traits ?? {}).map(([k, v]) => h('div', { key: k, style: S.kv }, h('span', null, TRAIT_LABEL[k] ?? k), h('span', null, Number(v).toFixed(0))))),
            h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '说话方式'), h('div', { style: { fontSize: 12, lineHeight: 1.8 } }, Object.entries(c.voice ?? {}).map(([k, v]) => `${VOICE_LABEL[k] ?? k}：${v}`).join('；') || '—')),
            (c.likes ?? []).length ? kv2('喜欢', (c.likes ?? []).join('、')) : null,
            (c.dislikes ?? []).length ? kv2('讨厌', (c.dislikes ?? []).join('、')) : null,
            (c.banned ?? []).length ? kv2('不说', (c.banned ?? []).join('、')) : null,
          h('div', { style: S.card },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('行为规则', 'Rules')),
            cardRulesEdit === null
              ? h('div', { style: S.hint }, '点开这个页签后可编辑。')
              : h('div', null,
                  cardRulesEdit.map((rule, idx) => h('div', { key: idx, style: { ...S.row, marginBottom: 3 } },
                    h('input', { style: { ...S.input, flex: 1 }, value: rule, onChange: (ev) => setCardRulesEdit((xs) => (xs ?? []).map((x, j) => (j === idx ? ev.target.value : x))) }),
                    h('button', { style: S.ghost, onClick: () => setCardRulesEdit((xs) => (xs ?? []).filter((_, j) => j !== idx)) }, L('删', 'Del')))),
                  h('div', { style: { ...S.row, marginTop: 4 } },
                    h('button', { style: S.ghost, onClick: () => setCardRulesEdit((xs) => [...(xs ?? []), '']) }, L('加一条', 'Add one')),
                    h('button', { style: S.ghost, onClick: () => saveCardRules(c.id, cardRulesEdit ?? []) }, '保存规则'))),
          ),
          )

          async function loadReplyTrace(id) { try { const r = await call('api/dsh-mind/cards', { op: 'replyTrace', id }); if (!r.ok) throw new Error(r.error ?? '失败'); setReplyTraces(r.items ?? []) } catch (e2) { setRelNotice('逐轮记录加载失败：' + (e2.message ?? e2)) } }
          async function runDiagnose(id) {
            try {
              const r = await call('api/dsh-mind/cards', { op: 'diagnose', id, limit: 50 })
              if (!r.ok) throw new Error(r.error ?? '诊断失败')
              setDiagResult({ score: r.score, issues: r.issues ?? [], stats: r.stats ?? {} })
            } catch (e) { setRelNotice('诊断失败：' + (e.message ?? e)) }
          }
                      const loadProbeHist = async (id) => { try { const r = await call('api/dsh-mind/cards', { op: 'probeHistory', id }); if (r.ok) setProbeHist(r.history ?? []) } catch { /* ignore */ } }
          async function runProbe(id) { try { const r = await call('api/dsh-mind/cards', { op: 'probe', id }); if (!r.ok) throw new Error(r.error ?? '探针失败'); setProbeResult(r) } catch (e2) { setRelNotice('探针失败：' + (e2.message ?? e2)) } }
          const retentionBox = retentionPlan ? h('div', null,
            h('div', { style: S.hint }, '冷记忆 ' + retentionPlan.coldCount + ' / 保留 ' + retentionPlan.keepCount + ' / 总计 ' + retentionPlan.total),
            h('div', { style: S.hint }, '事实不候选：' + (retentionPlan.policy?.neverDeleteFacts ? '是' : '否')),
            h('div', { style: { ...S.row, marginTop: 4 } },
              h('input', { style: { ...S.input, width: 80 }, type: 'number', value: retentionPlan.policy?.coldAfterDays ?? 90, onChange: async (e) => { try { const r = await call('api/dsh-mind/cards', { op: 'retentionSet', id: c.id, policy: { coldAfterDays: Number(e.target.value) } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadRetention(c.id) } catch (e2) { setRelNotice('保留设置失败：' + (e2.message ?? e2)) } } }),
              h('span', { style: S.hint }, '天后算冷记忆'),
              h('button', { style: S.ghost, onClick: () => loadRetention(c.id) }, '重新计算'))) : SkeletonBlock({ rows: 2 })
          const channelBox = channelData ? h('div', { style: { ...S.card, marginBottom: 6 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '外部通道'),
            h('div', { style: S.hint }, '默认全关；开启后仍默认干跑。'),
            ['bili', 'qq', 'wechat', 'tieba', 'nga', 'douyin'].map((id) => {
              const c = channelData.config?.channels?.[id] ?? {}
              const adapter = (channelData.adapters ?? []).find((a) => a.id === id)
              return h('div', { key: id, style: { ...S.kv, alignItems: 'center' } },
                h('label', { style: { fontSize: 11 } }, h('input', { type: 'checkbox', checked: c.enabled === true, onChange: async (e) => { try { const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { [id]: { ...c, enabled: e.target.checked } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('通道设置失败：' + (e2.message ?? e2)) } } }), ' ' + id),
                h('span', { style: { ...S.hint, marginLeft: 6 } }, c.dryRun !== false ? '干跑' : '真发'),
                h('span', { style: { ...S.hint, marginLeft: 6 } }, adapter?.capabilities?.send ? '可发' : '只读'),
                h('input', { style: { ...S.input, width: 46 }, type: 'number', min: 0, title: '每日上限', value: c.dailyCap ?? 20, onChange: async (e) => { try { const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { [id]: { ...c, dailyCap: Number(e.target.value) } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); } catch (e2) { setRelNotice('通道设置失败：' + (e2.message ?? e2)) } } }),
                (id === 'qq'
                  ? h('div', { style: { ...S.row, gap: 3, flexWrap: 'wrap', maxWidth: 280 } },
                    (c.allowlist ?? []).map((x) => h('span', { key: x, style: { ...S.hint, border: '1px solid ' + C.border, borderRadius: 10, padding: '1px 6px', display: 'inline-flex', gap: 3, alignItems: 'center' } }, String(x).replace(/^(private|group):/, ''), h('button', { style: { ...S.ghost, fontSize: 10, padding: '0 2px' }, title: '移除', onClick: () => saveQqAllow((c.allowlist ?? []).filter((v) => v !== x)) }, '×'))),
                    h('input', { style: { ...S.input, width: 110 }, placeholder: '加 private:/group:', value: allowDraft, onChange: (e) => setAllowDraft(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && allowDraft.trim()) saveQqAllow([...(c.allowlist ?? []), allowDraft.trim()]) } }),
                    h('button', { style: S.ghost, onClick: () => { if (allowDraft.trim()) saveQqAllow([...(c.allowlist ?? []), allowDraft.trim()]) } }, '加'))
                  : h('input', { style: { ...S.input, width: 90 }, placeholder: '白名单，逗号', value: (c.allowlist ?? []).join(','), onBlur: async (e) => { try { const list = String(e.target.value).split(/[,，\s]+/).filter(Boolean); const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { [id]: { ...c, allowlist: list } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('通道设置失败：' + (e2.message ?? e2)) } } })))
            }),
            h('div', { style: { ...S.row, gap: 4, marginTop: 4 } },
              h('span', { style: { ...S.hint, width: 90 } }, 'B站 Cookie'),
              h('input', { style: { ...S.input, width: 240 }, type: 'password', placeholder: 'SESSDATA=...; bili_jct=...', value: '', onBlur: async (e) => { try { const v = String(e.target.value).trim(); if (!v) return; const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { bili: { ...(channelData.config?.channels?.bili ?? {}), cookie: v } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('B站 Cookie 保存失败：' + (e2.message ?? e2)) } } })),
            h('div', { style: { ...S.row, gap: 4, marginTop: 4 } },
              h('span', { style: { ...S.hint, width: 90 } }, '入站 webhook token'),
              h('input', { style: { ...S.input, width: 180 }, type: 'password', placeholder: channelData.config?.channels?.qq?.webhookTokenSet ? '已设置（留空不改）' : '也可用 DSH_MIND_NAPCAT_TOKEN', value: '', onBlur: async (e) => { try { const v = String(e.target.value).trim(); if (!v) return; const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { ...(channelData.config?.channels?.qq ?? {}), webhookToken: v } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('token 保存失败：' + (e2.message ?? e2)) } } })),
            h('div', { style: { ...S.row, gap: 4, marginTop: 4 } },
              h('span', { style: { ...S.hint, width: 90 } }, 'NapCat API 地址'),
              h('input', { style: { ...S.input, width: 240 }, placeholder: 'http://127.0.0.1:3000', defaultValue: channelData.config?.channels?.qq?.baseUrl ?? '', onBlur: async (e) => { try { const v = String(e.target.value).trim(); const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { ...(channelData.config?.channels?.qq ?? {}), baseUrl: v } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('NapCat 地址保存失败：' + (e2.message ?? e2)) } } })),
            h('div', { style: { ...S.row, gap: 4, marginTop: 2 } },
              h('span', { style: { ...S.hint, width: 90 } }, 'NapCat API Token'),
              h('input', { style: { ...S.input, width: 180 }, type: 'password', placeholder: channelData.config?.channels?.qq?.napcatTokenSet ? '已设置（留空不改）' : '也可用 DSH_MIND_NAPCAT_API_TOKEN', value: '', onBlur: async (e) => { try { const v = String(e.target.value).trim(); if (!v) return; const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { ...(channelData.config?.channels?.qq ?? {}), napcatToken: v } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('NapCat API token 保存失败：' + (e2.message ?? e2)) } } })),
            h('div', { style: { ...S.row, gap: 4, marginTop: 2 } },
              h('label', { style: { ...S.hint } }, h('input', { type: 'checkbox', checked: channelData.config?.channels?.qq?.autoReply === true, onChange: async (e) => { try { const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { ...(channelData.config?.channels?.qq ?? {}), autoReply: e.target.checked } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('自动回复设置失败：' + (e2.message ?? e2)) } } }), 'QQ 自动回复（仅入站 new，默认干跑）')),
            h('div', { style: { ...S.row, gap: 4, marginTop: 2 } },
              h('label', { style: { ...S.hint } }, h('input', { type: 'checkbox', checked: channelData.config?.channels?.qq?.blockFabrication === true, onChange: async (e) => { try { const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { ...(channelData.config?.channels?.qq ?? {}), blockFabrication: e.target.checked } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('编造拦截设置失败：' + (e2.message ?? e2)) } } }), 'QQ 编造风险拦截（命中则不发送）')),
            h('div', { style: { ...S.row, gap: 4, marginTop: 2 } },
              h('label', { style: { ...S.hint } }, h('input', { type: 'checkbox', checked: channelData.config?.channels?.qq?.qualityGate === true, onChange: async (e) => { try { const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { qq: { ...(channelData.config?.channels?.qq ?? {}), qualityGate: e.target.checked } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('质量闸门设置失败：' + (e2.message ?? e2)) } } }), 'QQ 质量闸门（太短/多问句/助手腔不发送）')),
            h('div', { style: { ...S.hint, marginTop: 4 } }, '静默时段（每通道，HH:MM-HH:MM）'),
            ['bili', 'qq', 'wechat', 'tieba', 'nga', 'douyin'].map((id) => {
              const c = channelData.config?.channels?.[id] ?? {}
              return h('div', { key: 'q' + id, style: { ...S.row, gap: 4, marginTop: 2 } },
                h('span', { style: { fontSize: 11, width: 52 } }, id),
                h('input', { style: { ...S.input, width: 110 }, value: (c.quiet?.start ?? '') + '-' + (c.quiet?.end ?? ''), onBlur: async (e) => { try { const parts = String(e.target.value).split('-'); if (parts.length !== 2) return; const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { [id]: { ...c, quiet: { start: parts[0].trim(), end: parts[1].trim() } } } } }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('静默设置失败：' + (e2.message ?? e2)) } } }))
            }),
            h('div', { style: { ...S.hint, marginTop: 4 } }, '健康：' + (channelData.health ?? []).map((x) => x.id + (x.health?.ok ? '✓' : '×')).join(' ')),
            h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('div', { style: { ...S.hint, flex: 1 } }, '发件箱：'), ['all', 'sent', 'dry_run', 'failed'].map((k) => h('button', { key: k, style: { ...S.ghost, fontSize: 10, ...(channelBoxFilter === k ? { color: C.accent, borderColor: C.accent } : {}) }, onClick: () => setChannelBoxFilter(k) }, k === 'all' ? '全部' : k))),
            (channelData.outbox ?? []).filter((x) => channelBoxFilter === 'all' || x.status === channelBoxFilter).length ? (channelData.outbox ?? []).filter((x) => channelBoxFilter === 'all' || x.status === channelBoxFilter).map((x) => h('div', { key: x.id, style: { paddingTop: 3, borderTop: '1px solid ' + C.border } }, h('div', { style: { ...S.row, gap: 4 } }, h('span', { style: { fontSize: 10, flex: 1, cursor: 'pointer' }, onClick: () => setChannelExpand(channelExpand === x.id ? '' : x.id) }, x.channel + ' / ' + x.status + ' / ' + String(x.text).slice(0, 32)), (x.status === 'failed' || x.status === 'dry_run') ? h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: async () => { try { const r = await call('api/dsh-mind/channels', { op: 'retry', id: x.id }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadChannels() } catch (e2) { setRelNotice('重试失败：' + (e2.message ?? e2)) } } }, '重试') : null), channelExpand === x.id ? h('div', { style: { fontSize: 10, color: C.dim, whiteSpace: 'pre-wrap', marginTop: 2 } }, String(x.text ?? '')) : null)) : h('div', { style: S.hint }, '空'),
            h('div', { style: { ...S.row, gap: 4, marginTop: 4 } }, h('div', { style: { ...S.hint, flex: 1 } }, '收件箱：'), ['all', 'new', 'replied', 'dry_run', 'failed'].map((k) => h('button', { key: k, style: { ...S.ghost, fontSize: 10, ...(channelInboxFilter === k ? { color: C.accent, borderColor: C.accent } : {}) }, onClick: () => setChannelInboxFilter(k) }, k === 'all' ? '全部' : k))),
            (channelData.inbox ?? []).filter((x) => channelInboxFilter === 'all' || x.status === channelInboxFilter).length ? (channelData.inbox ?? []).filter((x) => channelInboxFilter === 'all' || x.status === channelInboxFilter).map((x) => h('div', { key: x.id, style: { fontSize: 10, color: C.dim, paddingTop: 3, borderTop: '1px solid ' + C.border } }, h('div', { style: { cursor: 'pointer' }, onClick: () => setChannelExpand(channelExpand === x.id ? '' : x.id) }, x.channel + ' / ' + x.status + ' / ' + String(x.text).slice(0, 32)), channelExpand === x.id ? h('div', { style: { fontSize: 10, color: C.dim, whiteSpace: 'pre-wrap', marginTop: 2 } }, String(x.text ?? '')) : null)) : h('div', { style: S.hint }, '空'),
            h('button', { style: S.ghost, onClick: () => loadChannels() }, '刷新通道'),
            h('button', { style: S.ghost, onClick: async () => { const s = window.prompt('绑定格式：channel:senderId=personId'); if (!s) return; const [left, personId] = String(s).split('='); const [channel, senderId] = String(left ?? '').split(':'); try { const r = await call('api/dsh-mind/channels', { op: 'identityBind', channel, senderId, personId }); setRelNotice(r.ok ? '已绑定 ' + channel + ':' + senderId : '绑定失败：' + (r.reason ?? r.error ?? '未知')) } catch (e2) { setRelNotice('绑定失败：' + (e2.message ?? e2)) } } }, '绑定通道身份'),
            h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/channels', { op: 'identityList', limit: 50 }); setRelNotice('已绑定身份：' + (r.count ?? r.items?.length ?? 0) + ' 条') } catch (e2) { setRelNotice('身份查询失败：' + (e2.message ?? e2)) } } }, '查看身份'),
            h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/channels', { op: 'retryDue' }); setRelNotice('重试到期：' + (r.ran ?? 0) + ' 条') } catch (e2) { setRelNotice('重试失败：' + (e2.message ?? e2)) } } }, '重试到期')) : null

function PersonaCausalityPanel({ call }) {
  const [data, setData] = React.useState(null)
  const [msg, setMsg] = React.useState('')
  const [filter, setFilter] = React.useState('all')
  const [expanded, setExpanded] = React.useState('')
  const [showAll, setShowAll] = React.useState(false)
  const load = async () => { try { let r = await call('api/dsh-mind/cards', { op: 'personaCausality', limit: 30 }); if (!r.ok && /unknown op/i.test(String(r.error ?? ''))) r = await call('api/dsh-mind/diagnostics', { op: 'personaCausality', limit: 30 }); setData(r); setMsg(r.ok ? '' : (r.error ?? '加载失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [])
  const fmt = (text) => String(text ?? '').replace(/\d+\.\d{4,}/g, (m) => Number(m).toFixed(2))
  const all = data?.items ?? []
  const kinds = [...new Set(all.map((x) => String(x.kind || '其他')))]
  const items = filter === 'all' ? all : all.filter((x) => String(x.kind || '其他') === filter)
  const visible = showAll ? items : items.slice(0, 10)
  return h('div', { style: { ...S.card, marginTop: 8 }, 'data-persona-causality': '1' },
    h('div', { style: S.row }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '人格因果链'), h('button', { style: S.ghost, onClick: load }, '刷新')),
    h('div', { style: S.hint }, data?.coverage ? `共 ${data.coverage.total} 条，有证据 ${data.coverage.withEvidence} 条，缺证据 ${data.coverage.missing} 条` : (msg || '加载中')),
    kinds.length > 1 ? h('div', { style: { ...S.row, gap: 4, flexWrap: 'wrap', marginTop: 4 } }, ['all', ...kinds].map((k) => h('button', { key: k, 'aria-pressed': filter === k, style: { ...S.ghost, fontSize: 10, ...(filter === k ? { borderColor: C.accent, color: C.accent } : {}) }, onClick: () => { setFilter(k); setShowAll(false) } }, k === 'all' ? '全部' : k))) : null,
    visible.length ? visible.map((x) => h('div', { key: x.id, style: { borderTop: '1px solid ' + C.border, paddingTop: 5, marginTop: 5, cursor: 'pointer' }, onClick: () => setExpanded(expanded === x.id ? '' : x.id) },
      h('div', { style: { ...S.row, gap: 4 } }, h('span', { style: { fontSize: 10, color: C.faint } }, String(x.kind || '其他')), h('span', { style: { fontSize: 12, flex: 1 } }, fmt(x.text).slice(0, 100)), h('span', { style: { ...S.hint, fontSize: 10 } }, '证据 ' + (x.evidence_count ?? 0) + (expanded === x.id ? ' ▲' : ' ▼'))),
      expanded === x.id ? h('div', { style: { ...S.hint, marginTop: 3 } }, (Array.isArray(x.evidence) && x.evidence.length ? x.evidence : ['没有逐条证据']).slice(0, 5).map((e, i) => h('div', { key: i }, '· ' + fmt(e).slice(0, 140)))) : null)) : h('div', { style: S.hint }, msg || (data ? '没有符合条件的记录' : '加载中')),
    items.length > 10 ? h('button', { style: { ...S.ghost, marginTop: 5 }, onClick: () => setShowAll((v) => !v) }, showAll ? '收起' : `显示全部 ${items.length} 条`) : null)
}



function TraitCandidatePanel({ call }) {
  const [items, setItems] = React.useState([])
  const [msg, setMsg] = React.useState('')
  const load = async () => { try { let r = await call('api/dsh-mind/cards', { op: 'traitCandidates', status: 'pending', limit: 10 }); if (!r.ok && /unknown op/i.test(String(r.error ?? ''))) r = await call('api/dsh-mind/diagnostics', { op: 'traitCandidates', status: 'pending', limit: 10 }); setItems(r.items ?? []); setMsg(r.ok ? '' : (r.error ?? '加载失败')) } catch (e) { setMsg(String(e.message ?? e)) } }
  React.useEffect(() => { load() }, [])
  const commit = async (id) => { try { let r = await call('api/dsh-mind/cards', { op: 'traitCommit', id }); if (!r.ok && /unknown op/i.test(String(r.error ?? ''))) r = await call('api/dsh-mind/diagnostics', { op: 'traitCommit', id }); setMsg(r.ok ? '已提交' : '提交失败：' + (r.reason ?? r.error ?? '未知')); await load() } catch (e) { setMsg(String(e.message ?? e)) } }
  return h('div', { style: { ...S.card, marginTop: 8 }, 'data-trait-candidates': '1' },
    h('div', { style: S.row }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '特质候选'), h('button', { style: S.ghost, onClick: load }, '刷新')),
    items.length ? items.map((x) => h('div', { key: x.id, style: { ...S.row, gap: 4, marginTop: 3 } }, h('span', { style: { fontSize: 10, flex: 1 } }, x.dim + ' ' + x.delta + ' · ' + String(x.reason || '').slice(0, 30)), h('button', { style: S.ghost, onClick: () => commit(x.id) }, '提交'))) : h('div', { style: S.hint }, '没有待处理候选'),
    msg ? h('div', { style: S.hint }, msg) : null)
}

          const settingsGroups = [
            ['persona', '人格与诊断', h('div', null,
              h(PersonaCausalityPanel, { call }),
              h(TraitCandidatePanel, { call }),
              h(PersonaDiagView, { call }),
              h(DialogueImportPanel, { call, id: c.id }),
              h(DeepSearchPanel, { call, id: c.id }),
              h(MemoryGraphPanel, { call, id: c.id }),
              h(MemoryTimelinePanel, { call, id: c.id }),
              h(StyleProfilePanel, { call, id: c.id }),
              h(StyleFeedbackPanel, { call, id: c.id }),
              h(EmojiPanel, { call }),
              h(MemePanel, { call }))],
            ['channel', '频道与外出', h('div', null,
              h(ChannelReviewPanel, { call }),
              h(BiliPanel, { call }),
              h(TiebaPanel, { call, id: c.id }),
              h(DouyinPanel, { call }),
              channelBox,
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '通道状态与令牌'), h('div', { style: S.hint }, '配置/健康/收发箱/令牌版本在一个面板里；令牌明文只在轮换时显示一次。'), h('div', { style: { ...S.row, marginTop: 4 } }, h('button', { style: S.ghost, onClick: () => { setAdvanced(true); setTab('channel') } }, '打开通道状态面板'), h('button', { style: S.ghost, onClick: () => { setAdvanced(true); setTab('channel'); loadTokenPanel('qq') } }, '通道令牌'))))],
            ['relation', '关系与提醒', h('div', null,
              h(RelationshipPanel, { call, id: c.id }),
              h(AffectBodyPanel, { call, id: c.id }),
              h(NoticePanel, { call }),
              h(ScheduledTasksPanel, { call, id: c.id }))],
            ['system', '系统与数据', h('div', null,
              h(PersonaPackPanel, { call }),
              h(BackupDiagPanel, { call }),
              h(CardContextPanel, { call, id: c.id }),
              h(TaskReceiptPanel, { call }),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '记忆保留'), retentionBox),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '隐私'), h('div', { style: S.hint }, '秘密访问：' + (privacySettings?.secretAccess ?? 'owner') + ' · 敏感脱敏：' + (privacySettings?.redactSensitive !== false ? '开' : '关'))),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '注意力'), h('div', { style: S.hint }, '单线程：一次只做一件；忙时暂停自动任务。')))],
          ]
          const settingsTab = h('div', null,
            h('div', { style: { ...S.tabs, marginBottom: 8 }, role: 'tablist', 'aria-label': '设置分组' }, settingsGroups.map(([key, label]) => h('button', { key, style: S.tab(settingsView === key), onClick: () => { setSettingsView(key); setSettingsSeen((xs) => ({ ...xs, [key]: true })) } }, label))),
            settingsGroups.map(([key, label, body]) => settingsSeen[key] ? h('div', { key, style: { display: settingsView === key ? 'contents' : 'none' } }, body) : null))

          const growthTab = h('div', null,
            h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '这里是什么'), h('div', { style: S.hint }, '这个页面是她这段时间的变化。用下面的三个页签分开看，不用一屏翻到底。')),
            h('div', { style: { ...S.tabs, marginBottom: 8 } },
              h('button', { style: S.tab(growthView === 'long'), onClick: () => setGrowthView('long') }, '长期的事'),
              h('button', { style: S.tab(growthView === 'today'), onClick: () => setGrowthView('today') }, '今天'),
              h('button', { style: S.tab(growthView === 'maint'), onClick: () => setGrowthView('maint') }, '维护工具')),
            h('div', { style: { display: growthView === 'long' ? 'contents' : 'none' } },
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '她自己的目标（' + goals.filter((g) => g.done).length + '/' + goals.length + '）'),
                goals.length ? goals.slice(0, 5).map((g) => h('div', { key: g.id, style: S.kv }, h('span', null, (g.done ? '✓ ' : '') + g.text + (g.dueAt ? ' · 截止 ' + String(g.dueAt).slice(0, 10) : '')), g.done ? null : h('button', { style: S.ghost, onClick: () => doneGoal(g.id) }, L('完成', 'Done')))) : EmptyState({ title: '暂无目标。', inline: true }),
                h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '她想做的一件小事', value: goalText, onChange: (e) => setGoalText(e.target.value) }), h('input', { style: { ...S.input, width: 150 }, type: 'datetime-local', value: goalDue, onChange: (e) => setGoalDue(e.target.value) }), h('button', { style: S.ghost, onClick: addGoalUi }, '加目标'))),
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '一起在做'),
                acts.length ? acts.slice(0, 5).map((a) => h('div', { key: a.id, style: S.kv }, h('span', null, (a.status === 'done' ? '✓ ' : '') + a.title))) : EmptyState({ icon: 'spark', title: '暂无。', compact: true }),
                h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '想一起看/听/读什么', value: actText, onChange: (e) => setActText(e.target.value) }), h('button', { style: S.ghost, onClick: addActUi }, L('加', 'Add')))),
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '边界'),
                bds.filter((x) => x.active).length ? bds.filter((x) => x.active).slice(0, 5).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.text))) : EmptyState({ icon: 'spark', title: '暂无边界。', compact: true }),
                h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '她不该做的事，比如别问体重', value: bdText, onChange: (e) => setBdText(e.target.value) }), h('button', { style: S.ghost, onClick: addBdUi }, L('加', 'Add')))),
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '隐私'),
                h('div', { style: S.hint }, '秘密访问：'),
                h('select', { style: { ...S.input, width: '100%' }, value: privacySettings?.secretAccess ?? 'owner', onChange: async (e) => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'privacySet', settings: { ...(privacySettings ?? {}), secretAccess: e.target.value } }); if (!r.ok) throw new Error(r.reason ?? '失败'); setPrivacySettings(r.settings) } catch (e2) { setRelNotice('隐私设置失败：' + (e2.message ?? e2)) } } }, h('option', { value: 'owner' }, '只有主人'), h('option', { value: 'ask' }, '先问'), h('option', { value: 'all' }, '可展示')),
                h('label', { style: { ...S.hint, display: 'block', marginTop: 4 } }, h('input', { type: 'checkbox', checked: privacySettings?.redactSensitive !== false, onChange: async (e) => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'privacySet', settings: { ...(privacySettings ?? {}), redactSensitive: e.target.checked } }); if (!r.ok) throw new Error(r.reason ?? '失败'); setPrivacySettings(r.settings) } catch (e2) { setRelNotice('隐私设置失败：' + (e2.message ?? e2)) } } }), ' 敏感内容默认脱敏'),
                h('label', { style: { ...S.hint, display: 'block' } }, h('input', { type: 'checkbox', checked: privacySettings?.showBoundaries !== false, onChange: async (e) => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'privacySet', settings: { ...(privacySettings ?? {}), showBoundaries: e.target.checked } }); if (!r.ok) throw new Error(r.reason ?? '失败'); setPrivacySettings(r.settings) } catch (e2) { setRelNotice('隐私设置失败：' + (e2.message ?? e2)) } } }), ' 显示边界提示')),
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '她自己的章节'),
                chapters.length ? chapters.slice(0, 3).map((x) => h('div', { key: x.id, style: { fontSize: 12, marginBottom: 3 } }, String(x.summary).slice(0, 90))) : EmptyState({ icon: 'spark', title: '暂无章节。', compact: true }),
                h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '这段时间她在变成什么样', value: chapterText, onChange: (e) => setChapterText(e.target.value) }), h('button', { style: S.ghost, onClick: addChapterUi }, L('加', 'Add')))),
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('她看重的', 'Values')), valuesList.length ? valuesList.slice(0, 5).map((v) => h('div', { key: v.id, style: S.kv }, h('span', null, v.value), h('span', null, Number(v.weight ?? 0).toFixed(2)))) : EmptyState({ title: '暂无记录。', inline: true }), h('button', { style: S.ghost, marginTop: 4, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const v = window.prompt('她看重什么'); if (!v) return; const r = await call('api/dsh-mind/diagnostics', { op: 'valueAdd', value: v }); if (!r.ok) throw new Error(r.reason ?? '失败'); await loadValues() } catch (e2) { setRelNotice('价值失败：' + (e2.message ?? e2)) } } }, '加价值')),
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '她的日记'),
                journals.length ? h('div', null,
                  h('div', { style: S.hint }, '发生了什么'),
                  (journals[0].events ?? []).slice(0, 4).map((x, i) => h('div', { key: x.id ?? i, style: S.hint }, String(x.text ?? '—').slice(0, 100))),
                  h('div', { style: S.hint }, '我做了什么'),
                  (journals[0].choices ?? []).slice(0, 4).map((x, i) => h('div', { key: x.id ?? i, style: S.hint }, String(x.text ?? x.kind ?? '—').slice(0, 100))),
                  h('div', { style: S.hint }, '我当时'),
                  (journals[0].feelings ?? []).slice(0, 4).map((x, i) => h('div', { key: i, style: S.hint }, String(x.text ?? '—').slice(0, 100))),
                  (journals[0].refs ?? []).length ? h('div', { style: S.hint }, '门牌：' + journals[0].refs.slice(0, 3).join(' / ')) : null
                ) : EmptyState({ icon: 'spark', title: '暂无日记。', compact: true }),
                h('div', { style: { ...S.row, marginTop: 4 } }, h('button', { style: S.ghost, onClick: () => writeJournal(d.card.id) }, '写一篇'), h('button', { style: S.ghost, onClick: () => loadJournals(d.card.id) }, L('刷新', 'Refresh')))),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '本周摘要'), digestData ? h('div', { style: { fontSize: 12 } }, digestData.text) : h('div', { style: S.hint }, '还没生成。'), h('button', { style: S.ghost, onClick: () => loadDigest(d.card.id) }, '看摘要')),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '共同回忆'), collectionsData.length ? collectionsData.slice(0, 3).map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, x.person + '：' + ((x.memories ?? []).length + (x.episodes ?? []).length) + ' 条')) : h('div', { style: S.hint }, '还没加载。'), h('button', { style: S.ghost, onClick: () => loadCollections(d.card.id) }, '看回忆')),
              features?.learn === false ? h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: S.hint }, '学习已关闭')) : h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('她的学习', 'Learning')), h('div', { style: S.hint }, learnData ? (L('兴趣', 'Interests') + ' ' + ((learnData.learned?.interests ?? []).length) + ' · 表达 ' + ((learnData.learned?.styles ?? []).length) + ' · 变更 ' + ((learnData.audit ?? []).length) + ' · 候选 ' + ((learnData.candidates ?? []).length) + ' · 素材 ' + (learnData.articles ?? 0) + ' · token ' + (learnData.tokens ?? 0) + (learnData.lastBrowse ? ' · 上次 ' + (learnData.lastBrowse.ms ?? 0) + 'ms' : '') + (learnData.lastScanMs ? ' · scan ' + new Date(learnData.lastScanMs).toLocaleTimeString() : '') + (learnData.auto && learnData.lastScanMs && learnData.intervalMinutes ? ' · next ' + new Date(learnData.lastScanMs + learnData.intervalMinutes * 60000).toLocaleTimeString() : '') + (learnData.lastFailure ? ' · 上次失败 ' + String(learnData.lastFailure.error ?? '').slice(0, 40) : '') + (learnData.sourceWeights ? ' · 权重 ' + Object.entries(learnData.sourceWeights).map(([k, v]) => k + ':' + v).join(' / ') : '')) : L('还没加载。', 'Not loaded.')), h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '给她一个网址，让她去看看', value: learnUrl, onChange: (e) => setLearnUrl(e.target.value) }), h('button', { style: S.ghost, disabled: learnBusy, onClick: () => browseLearn(d.card.id) }, learnBusy ? L('学习中…', 'Learning…') : L('出去逛逛', 'Browse')), h('button', { style: S.ghost, disabled: learnBusy || !learnUrl, onClick: () => addLearnQueue(d.card.id) }, L('加入队列', 'Queue'))), h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '从哪个吧找（如 李毅吧）', value: learnForum, onChange: (e) => setLearnForum(e.target.value) }), h('button', { style: S.ghost, disabled: learnBusy || !learnForum, onClick: () => discoverLearn(d.card.id) }, L('自己找', 'Discover')), h('button', { style: S.ghost, disabled: learnBusy, onClick: () => discoverBili(d.card.id) }, L('B站找', 'Bilibili'))), h('div', { style: { ...S.row, marginTop: 4 } }, h('span', { style: S.hint }, L('队列', 'Queue') + ' ' + learnQueue.filter((x) => x.status === 'pending').length + L(' 条', ' pending') + (learnPaused ? ' · ' + L('已暂停', 'paused') : '')), h('button', { style: S.ghost, onClick: () => toggleLearnAuto(d.card.id) }, learnAuto ? L('自动学习：开', 'Auto: on') : L('自动学习：关', 'Auto: off')), h('select', { style: { ...S.input, width: 90 }, value: learnInterval, onChange: (e) => changeLearnInterval(d.card.id, Number(e.target.value)) }, [1, 5, 30].map((m) => h('option', { key: m, value: m }, m + L(' 分钟', ' min')))), h('button', { style: S.ghost, onClick: () => toggleLearnPause(d.card.id) }, learnPaused ? L('恢复自主', 'Resume') : L('暂停自主', 'Pause')), h('button', { style: S.ghost, onClick: () => decayLearnKit(d.card.id) }, L('清理30天', 'Clean 30d')), h('input', { style: { ...S.input, width: 180 }, placeholder: '来源白名单 host,逗号分隔', value: learnAllow, onChange: (e) => setLearnAllow(e.target.value) }), h('button', { style: S.ghost, onClick: () => saveLearnAllow(d.card.id) }, '存白名单'), h('button', { style: S.ghost, onClick: () => exportLearn(d.card.id) }, L('导出学习', 'Export')), h('button', { style: S.ghost, onClick: () => importLearn(d.card.id) }, L('导入学习', 'Import')), h('button', { style: S.ghost, onClick: () => approveAllLearn(d.card.id) }, L('全部采纳', 'Approve all')), h('button', { style: S.dangerBtn, onClick: () => clearLearn(d.card.id) }, L('清空学习', 'Clear learning')), h('button', { style: S.ghost, disabled: learnBusy || learnPaused, onClick: () => runLearnQueue(d.card.id) }, L('跑一条', 'Run one')), h('button', { style: S.ghost, disabled: learnBusy || learnPaused, onClick: () => runLearnAuto(d.card.id) }, L('立即自动', 'Auto now'))), (learnData?.learned?.interests ?? []).slice(0, 5).map((x) => h('div', { key: x.topic, style: { ...S.row, fontSize: 12, marginTop: 2 } }, h('span', null, '· ' + x.topic), h('button', { style: S.ghost, onClick: () => rollbackLearn(d.card.id, 'interest', x.topic) }, L('回滚', 'Rollback')))), (learnData?.learned?.styles ?? []).slice(0, 3).map((x) => h('div', { key: x.pattern, style: { ...S.row, fontSize: 12, marginTop: 2 } }, h('span', null, '· ' + x.pattern), h('button', { style: S.ghost, onClick: () => rollbackLearn(d.card.id, 'style', x.pattern) }, L('回滚', 'Rollback')))), (learnData?.history ?? []).length ? (() => {
            const hs = [...(learnData.history ?? [])].reverse()
            const max = Math.max(1, ...hs.map((x) => Number(x.interests ?? 0)), ...hs.map((x) => Number(x.styles ?? 0)), ...hs.map((x) => Number(x.stances ?? 0)))
            const pts = (key) => hs.map((x, i) => { const px = 3 + (i * 254) / Math.max(1, hs.length - 1); const py = 57 - (Number(x[key] ?? 0) / max) * 50; return px.toFixed(1) + ',' + py.toFixed(1) }).join(' ')
            return h('div', { style: { ...S.card, marginTop: 3 } }, h('div', { style: { ...S.hint } }, L('学习历史', 'Learning history')), h('svg', { width: 260, height: 60, viewBox: '0 0 260 60' }, h('polyline', { points: pts('interests'), fill: 'none', stroke: C.accent, strokeWidth: 1.5 }), h('polyline', { points: pts('styles'), fill: 'none', stroke: '#9a6700', strokeWidth: 1.2 }), h('polyline', { points: pts('stances'), fill: 'none', stroke: C.dim, strokeWidth: 1 })))
          })() : null, (learnData?.learned?.stances ?? []).length ? h('div', { style: { marginTop: 3 } }, (learnData.learned.stances ?? []).slice(0, 5).map((x, i) => h('div', { key: i, style: { ...S.hint, fontSize: 11 } }, '观点：' + x.topic + ' · ' + x.view))) : null, h('div', { style: { ...S.row, marginTop: 3 } }, [['','全部'],['interest','兴趣'],['style','表达'],['stance','观点']].map(([k,label]) => h('button', { key: k, style: S.tab(learnCandKind === k), onClick: () => { setLearnCandKind(k); setLearnCandOffset(0); loadLearn(d.card.id, k, 0) } }, label))), h('button', { style: S.ghost, onClick: () => { const o = Math.max(0, learnCandOffset - 50); setLearnCandOffset(o); loadLearn(d.card.id, learnCandKind, o) } }, '上一页'), h('button', { style: S.ghost, onClick: () => { const o = learnCandOffset + 50; setLearnCandOffset(o); loadLearn(d.card.id, learnCandKind, o) } }, '下一页'), (learnData?.candidates ?? []).slice(0, 10).map((x) => h('div', { key: x.id, style: { ...S.row, fontSize: 11, opacity: 0.8, marginTop: 2 } }, h('span', null, '候选：' + (x.topic ?? x.pattern ?? '') + ' · ' + x.status), h('button', { style: S.ghost, onClick: () => approveLearn(d.card.id, x.kind, x.topic ?? x.pattern) }, L('采纳', 'Adopt')))), (learnData?.audit ?? []).slice(0, 2).map((x) => h('div', { key: x.id, style: { ...S.row, fontSize: 11, opacity: 0.75, marginTop: 2 } }, h('span', null, '变更：' + x.action), h('button', { style: S.ghost, onClick: () => rollbackAudit(d.card.id, x.id) }, '回滚此变更')))),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '考考她'), quizItems.length ? quizItems.slice(0, 4).map((q, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, q.question + (quizShow[i] ? ' → ' + q.answer : ''), h('button', { style: S.ghost, onClick: () => setQuizShow((x) => ({ ...x, [i]: !x[i] })) }, quizShow[i] ? '藏答案' : '看答案'))) : EmptyState({ title: '暂无可出的题。', inline: true }), h('button', { style: S.ghost, onClick: () => loadQuiz(d.card.id) }, '出题')),
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '关系时间轴'),
                timelineItems.length ? timelineItems.slice(0, 6).map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, h('span', { style: S.hint }, String(x.at).slice(0, 10)), ' ', String(x.text).slice(0, 60))) : EmptyState({ title: '暂无事件。', inline: true }),
                h('button', { style: S.ghost, onClick: () => loadTimeline(d.card.id) }, '刷新时间轴')),
              h('div', { style: { ...S.card, marginTop: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '去年今天'),
                todayItems.length ? todayItems.map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, String(x.text).slice(0, 100))) : h('div', { style: S.hint }, '去年今天没有记录。'))
            ), h('div', { style: { display: growthView === 'today' ? 'contents' : 'none' } },
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '她的动态（只给你看）'), feedItems.length ? feedItems.slice(0, 4).map((x) => h('div', { key: x.id, style: { fontSize: 12, marginBottom: 3 } }, String(x.text).slice(0, 120))) : EmptyState({ title: '暂无动态。', inline: true }), h('div', { style: { ...S.row, marginTop: 4 } }, h('button', { style: S.ghost, onClick: () => writeFeed(d.card.id) }, '写一条'), h('button', { style: S.ghost, onClick: () => loadFeed(d.card.id) }, L('刷新', 'Refresh')))),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '每日一问'), dailyQ ? h('div', { style: { fontSize: 12 } }, dailyQ) : h('div', { style: S.hint }, '今天的问题还没取。'), h('button', { style: S.ghost, onClick: loadQuestion }, '看今天的问题')),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '她的状态'), h('div', { style: S.hint }, statusData ? ('现在：' + (statusData.state === 'busy' ? L('在忙', 'Busy') : statusData.state === 'sleep' ? L('困了', 'Sleepy') : statusData.state === 'away' ? L('在外面', 'Out') : L('有空', 'Free'))) : '未设置'), h('div', { style: { ...S.row, marginTop: 4 } }, h('button', { style: S.ghost, onClick: () => saveStatus('free') }, L('有空', 'Free')), h('button', { style: S.ghost, onClick: () => saveStatus('busy') }, L('在忙', 'Busy')), h('button', { style: S.ghost, onClick: () => saveStatus('sleep') }, L('困了', 'Sleepy')), h('button', { style: S.ghost, onClick: () => saveStatus('away') }, L('在外面', 'Out'))), h('div', { style: { fontSize: 12, fontWeight: 600, margin: '6px 0 4px' } }, '最近状态'), statusHist.length ? statusHist.slice(0, 4).map((x, i) => h('div', { key: i, style: S.hint }, String(x.at).slice(11, 16) + ' · ' + x.state + (x.note ? ' · ' + x.note : ''))) : EmptyState({ title: '暂无记录。', inline: true })),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '提醒'), reminderItems.length ? reminderItems.slice(0, 5).map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, (x.due ? '⏰ ' : '') + x.text)) : EmptyState({ title: '没有提醒。', inline: true }), h('button', { style: S.ghost, onClick: loadReminders }, '刷新提醒')),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '主动消息草稿'), draftItems.length ? draftItems.slice(0, 4).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, String(x.text).slice(0, 50) + (x.status === 'pending' ? '' : '（' + x.status + '）')), x.status === 'pending' ? h('span', null, h('button', { style: S.ghost, onClick: () => decideDraftUi(x.id, 'approve') }, L('发送', 'Send')), h('button', { style: S.ghost, onClick: () => decideDraftUi(x.id, 'discard') }, '丢弃')) : null)) : EmptyState({ title: '没有草稿。', inline: true }), h('button', { style: S.ghost, onClick: loadDrafts }, '加载草稿')),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '投递队列'), h('div', { style: { ...S.row } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '她要说的话', value: outboxText, onChange: (e) => setOutboxText(e.target.value) }), h('button', { style: S.ghost, onClick: addOutboxUi }, L('加入', 'Add'))), outboxItems.length ? outboxItems.slice(0, 4).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, String(x.text).slice(0, 40) + ' · ' + x.status))) : h('div', { style: S.hint }, '队列是空的。')),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '共享日历'), calendarItems.length ? calendarItems.slice(0, 5).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, (x.done ? '✓ ' : '') + x.date + ' ' + x.title), x.done ? null : h('button', { style: S.ghost, onClick: () => doneCal(x.id) }, L('完成', 'Done')))) : h('div', { style: S.hint }, '日历是空的。'), h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '今天/明天要做的事', value: calTitle, onChange: (e) => setCalTitle(e.target.value) }), h('button', { style: S.ghost, onClick: addCalUi }, L('加', 'Add')))),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '时间胶囊'), capsItems.length ? capsItems.slice(0, 3).map((x) => h('div', { key: x.id, style: { fontSize: 12, marginBottom: 3 } }, (x.opened ? '已打开：' : '未到时间：') + String(x.text).slice(0, 40))) : EmptyState({ title: '暂无胶囊。', inline: true }), h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '写给明天的话', value: capsText, onChange: (e) => setCapsText(e.target.value) }), h('button', { style: S.ghost, onClick: addCapsuleUi }, '封存'))),
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '快捷指令'), h('div', { style: { ...S.row } }, (cmdItems ?? []).map((x) => h('button', { key: x.id, style: S.ghost, onClick: () => { try { navigator.clipboard?.writeText(x.text) } catch { /* ignore */ } setNotice('已复制：' + x.text) } }, x.label))))
            ), h('div', { style: { display: growthView === 'maint' ? 'contents' : 'none' } },
              h('div', { style: { ...S.card, marginTop: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '注入预览（维护）'), h('div', { style: { ...S.row } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '问一句，看她会带入什么', value: explainQ, onChange: (e) => setExplainQ(e.target.value) }), h('button', { style: S.ghost, onClick: runExplain }, '预览')), explainRes ? h('div', { style: S.hint }, '约 ' + explainRes.used + ' tokens；' + String(explainRes.tail ?? '').slice(0, 200)) : null),
              h('div', { style: { ...S.row, marginTop: 6 } }, h('button', { style: S.ghost, onClick: () => runDiagnose(d.card.id) }, '诊断最近回复'), diagResult ? h('span', { style: S.hint }, '评分 ' + diagResult.score + '，样本 ' + (diagResult.stats.replies ?? 0)) : null),
              diagResult && diagResult.issues.length ? h('div', { style: S.card }, diagResult.issues.map((x, idx) => h('div', { key: idx, style: { fontSize: 12, marginBottom: 3, color: x.level === 'warn' ? '#9a6700' : C.danger } }, x.text))) : null,
              (d.db.traits ?? []).length ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '当前维度'), (d.db.traits ?? []).map((t) => h('div', { key: t.dim, style: S.kv }, h('span', null, t.dim), h('span', { style: { color: C.dim } }, String(t.value))))) : h('div', { style: S.card }, h('div', { style: S.hint, marginBottom: 6 }, '这张卡暂无自己的成长数据（绑定会话并产生对话后才会出现）。'), h('button', { style: S.ghost, onClick: () => loadCardMemories(d.card.id, 1, memQuery) }, L('刷新', 'Refresh'))),
              (d.db.history ?? []).length ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('最近变化', 'Recent changes')), (d.db.history ?? []).map((x, i) => h('div', { key: i, style: S.kv }, h('span', null, x.dim), h('span', { style: { color: C.dim } }, String(x.from_value) + ' → ' + String(x.to_value))))) : null,
              (d.db.habits ?? []).length ? h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('习惯', 'Habits')), (d.db.habits ?? []).map((x, i2) => h('div', { key: i2, style: S.kv }, h('span', null, (x.kind === 'time' ? '常来：' : '常聊：') + String(x.key)), h('span', { style: { color: C.dim } }, String(x.count))))) : h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('习惯', 'Habits')), EmptyState({ title: '暂无习惯记录（多聊几次会出现）。', inline: true }))
            )
          )


          // v42 F52：关系网交互（缩放/平移/节点选择/按类型过滤）；数据只来自 relationGraph。
          const relInteractive = () => RelationGraphView({
            nodes: relGraph?.nodes ?? [],
            edges: relGraph?.edges ?? [],
            selected: graphSelected,
            zoom: graphZoom,
            pan: graphPan,
            kindFilter: graphKind,
            focusNode: graphFocus,
            onFocusNode: (n) => setGraphFocus(n),
            pinchRef: graphPinch,
            onSelect: (id) => setGraphSelected(id),
            onZoom: (z) => setGraphZoom(Math.max(0.6, Math.min(2.4, Number(z) || 1))),
            onPan: (ev) => graphPanMove(ev),
            onPanStart: (ev) => graphPanStart(ev),
            onPanEnd: () => graphPanEnd(),
            onKindFilter: (k) => setGraphKind(k ?? 'all'),
            onReload: () => { setGraphSelected(''); loadRelationGraph(c.id) },
            onOpenRelations: () => { setCardTab('relations'); setRelList([...(d.relations ?? [])]) },
            onRollback: (ref) => rollbackRelAuto(c.id, ref),
            onCopy: async (sel, edges, labelOf) => {
              const lines = [`关系网：${c.name}`, `节点：${sel.label}（${sel.kind ?? 'person'}）`]
              for (const e of edges) lines.push(`· 与 ${labelOf(e.from === sel.id ? e.to : e.from)}：${RELATION_KIND_LABEL[e.kind] ?? e.kind}，强度 ${Number(e.strength ?? 0).toFixed(2)}`)
              if (!edges.length) lines.push('（没有连线）')
              await copyValue(lines.join('\n'), '关系摘要已复制')
            },
          })
          const relSvg = relGraph && (relGraph.nodes ?? []).length > 1 ? relInteractive() : null
          const expressionPanel = (() => {
            const v = expressionData?.voice ?? {}; const st = expressionData?.stats ?? {}
            return h('div', null,
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('说话方式', 'Voice')), Object.keys(v).length ? Object.entries(v).map(([k, x]) => h('div', { key: k, style: S.kv }, h('span', null, VOICE_LABEL[k] ?? k), h('span', null, String(x)))) : EmptyState({ title: '暂无设定。', inline: true })),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('句长分布', 'Sentence length')), st.total ? BarChart({ items: Object.entries(st.buckets ?? {}).map(([label, value]) => ({ label, value })) }) : chartEmpty('暂无原话。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('标点习惯', 'Punctuation')), st.total ? DonutChart({ items: Object.entries(st.punct ?? {}).filter(([, n]) => n > 0).map(([label, value]) => ({ label, value })), unit: '出现条数' }) : chartEmpty('暂无原话。'), h('div', { style: S.hint }, 'emoji 条数 ' + (st.emoji ?? 0) + ' / ' + (st.total ?? 0))),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('例句', 'Examples')), h('div', { style: { fontSize: 11, whiteSpace: 'pre-wrap' } }, expressionData?.examples || '暂无例句。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('示例对话', 'Dialogues')), (expressionData?.dialogues ?? []).length ? expressionData.dialogues.slice(0, 5).map((d, i) => h('div', { key: i, style: { fontSize: 11, marginBottom: 3 } }, (d.user ?? '') + ' → ' + (d.assistant ?? d.her ?? ''))) : EmptyState({ title: '暂无示例对话。', inline: true })),
              h('button', { style: S.ghost, onClick: () => loadExpression(c.id) }, '刷新表达'))
          })()
          const schedulePanel = (() => {
            const f = scheduleData?.focus; const e = scheduleData?.energy
            return h('div', null,
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('此刻', 'Now')), h('div', { style: S.hint }, f?.current ? f.current.kind + (f.current.ref ? ' · ' + f.current.ref : '') : '空闲'), h('div', { style: S.hint }, '队列 ' + (f?.queue?.length ?? 0) + ' 件')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('精力', 'Energy')), e ? BarChart({ items: [{ label: '精力', value: Number(e.energy ?? 0), color: '#f5a524' }, { label: '门槛', value: Number(e.breakdown?.threshold ?? 0.8), color: '#6b7280' }] }) : chartEmpty('暂无精力数据。'), e ? h('div', { style: S.hint }, '门槛 ' + Number(e.breakdown?.threshold ?? 0.8).toFixed(2) + ' · ' + (e.ready ? '可主动' : '还不到')) : null),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('社交电量', 'Social battery')), scheduleData?.socialBattery ? h('div', null, BarChart({ items: [{ label: '电量', value: Number(scheduleData.socialBattery.value ?? 0), color: '#27c499' }] }), (scheduleData.socialBattery.log ?? []).length > 1 ? LineChart({ values: (scheduleData.socialBattery.log ?? []).map((x) => Number(x.value ?? 0)), labels: (scheduleData.socialBattery.log ?? []).map((x) => String(x.at ?? '').slice(5, 10)), unit: '' }) : null, h('div', { style: S.hint }, '互动消耗，时间恢复；当前 ' + Number(scheduleData.socialBattery.value ?? 0).toFixed(2))) : chartEmpty('暂无电量数据。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('活动日历', 'Activity calendar')), (scheduleData?.days ?? []).length ? Heatmap({ days: scheduleData.days }) : chartEmpty('暂无活动记录。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('作息', 'Routine')), (scheduleData?.routine ?? []).length ? scheduleData.routine.map((r, i) => h('div', { key: i, style: { fontSize: 11 } }, String(r.from ?? '') + '–' + String(r.to ?? '') + ' ' + String(r.doing ?? ''))) : EmptyState({ title: '暂无作息。', inline: true })),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('下次主动', 'Next proactive')), h('div', { style: S.hint }, scheduleData?.nextProactive?.ok ? '现在可以主动。' : '暂时不主动：' + (scheduleData?.nextProactive?.reason ?? '未启用'))),
              h('button', { style: S.ghost, onClick: () => loadSchedule(c.id) }, '刷新日程'))
          })()
          const innerPanel = (() => {
            const v = innerData?.values ?? []; const gs = innerData?.goals ?? []; const cs = innerData?.conflicts ?? []; const ch = innerData?.chapters ?? []; const un = innerData?.uncertainties ?? []
            return h('div', null,
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('她看重的', 'Values')), v.length ? BarChart({ items: v.map((x) => ({ id: x.id, label: x.value, value: Number(x.weight ?? 0.5) })) }) : chartEmpty('暂无价值观。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('依恋', 'Attachment')), innerData?.attachment ? h('div', null, h('div', { style: S.hint }, '风格：' + innerData.attachment.style + ' · 间隔 ' + innerData.attachment.gapHours + ' 小时 · ' + innerData.attachment.mood), h('div', { style: { ...S.row, marginTop: 4 } }, ['secure','anxious','avoidant'].map((s) => h('button', { key: s, style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'attachmentSet', style: s }); if (!r.ok) throw new Error(r.reason ?? '失败'); await loadInner(c.id) } catch (e2) { setRelNotice('依恋失败：' + (e2.message ?? e2)) } } }, s === 'secure' ? '安全' : s === 'anxious' ? '焦虑' : '回避')), h('button', { style: S.ghost, onClick: async () => { try { await call('api/dsh-mind/diagnostics', { op: 'attachmentRepair' }); await loadInner(c.id) } catch { /* ignore */ } } }, '修复'))) : chartEmpty('暂无依恋数据。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('内心独白', 'Inner monologue')), (innerData?.monologue ?? []).length ? (innerData.monologue ?? []).slice(0, 5).map((x) => h('div', { key: x.id, style: { fontSize: 11, marginBottom: 2 } }, (x.spoken ? '已说：' : '没说：') + String(x.text).slice(0, 50))) : EmptyState({ title: '暂无独白。', inline: true }), h('button', { style: S.ghost, marginTop: 4, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const text = window.prompt('没说出口的念头'); if (!text) return; const r = await call('api/dsh-mind/diagnostics', { op: 'monologueAdd', text }); if (!r.ok) throw new Error(r.reason ?? '失败'); await loadInner(c.id) } catch (e2) { setRelNotice('独白失败：' + (e2.message ?? e2)) } } }, '记一句')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('此刻的需要', 'Needs')), innerData?.needs?.needs ? BarChart({ items: Object.entries(innerData.needs.needs).map(([k, x]) => ({ label: x.label, value: x.value })) }) : chartEmpty('暂无需要数据。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('目标进度', 'Goals')), gs.length ? gs.map((x) => h('div', { key: x.id, style: { marginBottom: 4 } }, h('div', { style: { fontSize: 11 } }, (x.done ? '✓ ' : '') + String(x.text).slice(0, 40)), h('div', { style: { height: 6, background: C.bg2, borderRadius: 3 } }, h('div', { style: { width: (x.done ? 100 : 35) + '%', height: 6, background: x.done ? '#27c499' : C.accent, borderRadius: 3 } })))) : chartEmpty('暂无目标。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('冲突', 'Conflicts')), cs.length ? cs.slice(0, 8).map((x) => h('div', { key: x.id, style: { fontSize: 11, marginBottom: 2 } }, String(x.created_at).slice(0, 10) + ' · ' + (x.person_name ?? '') + '：' + String(x.note).slice(0, 40) + (x.status === 'open' ? ' · 未修复' : ' · 已修复'))) : EmptyState({ title: '没有冲突。', inline: true })),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('她怎么讲自己', 'Self narrative')), ch.length ? ch.map((x) => h('div', { key: x.id, style: { fontSize: 11, marginBottom: 3 } }, String(x.title ?? '') + '：' + String(x.summary ?? '').slice(0, 80))) : EmptyState({ title: '暂无章节。', inline: true })),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('不确定的事', 'Uncertain')), un.length ? un.map((x) => h('div', { key: x.id, style: { fontSize: 11, marginBottom: 2 } }, x.topic + '：' + x.belief + '（' + Number(x.confidence ?? 0).toFixed(2) + '）')) : EmptyState({ title: '没有明显不确定。', inline: true })),
              h('button', { style: S.ghost, onClick: () => loadInner(c.id) }, '刷新内心'))
          })()
          const interestPanel = (() => {
            const nodes = cardGraph?.nodes ?? []
            const edges = cardGraph?.edges ?? []
            const interests = nodes.filter((n) => n.type === 'interest')
            const events = nodes.filter((n) => n.type === 'event').slice().sort((a, b) => String(b.meta?.at ?? '').localeCompare(String(a.meta?.at ?? '')))
            const center = nodes.find((n) => n.type === 'card')?.id ?? 'self'
            const others = nodes.filter((n) => n.id !== center)
            const pos = {}; pos[center] = { x: 150, y: 110 }
            others.forEach((n, i) => { const a = (Math.PI * 2 * i) / Math.max(1, others.length); pos[n.id] = { x: 150 + Math.cos(a) * 92, y: 110 + Math.sin(a) * 78 } })
            const colorOf = (n) => n.type === 'person' ? C.accent : n.type === 'interest' ? '#27c499' : n.type === 'event' ? '#f5a524' : n.type === 'value' ? '#9b7bff' : C.dim
            const svg = cardGraph && others.length ? h('svg', { width: 300, height: 220, viewBox: '0 0 300 220', style: { display: 'block', maxWidth: '100%' } },
              edges.map((e, i) => { const a = pos[e.from]; const b = pos[e.to]; if (!a || !b) return null; return h('line', { key: 'e' + i, x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: e.type === 'conflict' || e.type === 'dislike' ? '#ef5b7a' : e.type === 'like' ? '#27c499' : C.border, strokeWidth: Math.max(0.5, Number(e.weight ?? 0.5) * 2), opacity: 0.7 }) }),
              nodes.map((n) => { const p2 = pos[n.id]; if (!p2) return null; return h('g', { key: n.id }, h('circle', { cx: p2.x, cy: p2.y, r: n.id === center ? 16 : 7, fill: n.id === center ? C.accent : colorOf(n), opacity: 0.9 }), h('text', { x: p2.x, y: p2.y + (n.id === center ? 4 : 18), fontSize: n.id === center ? 9 : 7, fill: C.dim, textAnchor: 'middle' }, String(n.label ?? '').slice(0, 6))) })
            ) : null
            const polar = interests.reduce((m, n) => { const k = n.meta?.polarity === 'dislike' ? '不喜欢' : n.meta?.polarity === 'neutral' ? '中性' : '喜欢'; m[k] = (m[k] ?? 0) + 1; return m }, {})
            return h('div', null,
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '兴趣图谱'), svg ?? h('div', { style: S.hint }, cardGraph ? '暂无连接。' : '点「加载图谱」看她的兴趣、人物、经历。'), h('button', { style: S.ghost, onClick: () => loadCardGraph(c.id) }, '加载图谱')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '兴趣强度'), interests.length ? BarChart({ items: interests.slice(0, 8).map((n) => ({ id: n.id, label: n.label, value: Number(n.weight ?? 0.5) })) }) : chartEmpty('暂无兴趣。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '喜欢 / 不喜欢'), interests.length ? DonutChart({ items: Object.entries(polar).map(([label, value]) => ({ label, value })), unit: '兴趣条目' }) : chartEmpty('暂无兴趣。')),
              h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '共同经历'), events.length ? events.slice(0, 10).map((e, i) => h('div', { key: e.id ?? i, style: { fontSize: 11, marginBottom: 2 } }, String(e.meta?.at ?? '').slice(0, 10) + ' · ' + String(e.label ?? '').slice(0, 40))) : EmptyState({ title: '暂无经历。', inline: true })))
          })()
          const relUnifiedSvg = (() => {
            if (!cardGraph) return null
            const nodes = (cardGraph.nodes ?? []).filter((n) => ['card', 'person', 'event'].includes(n.type))
            const ids = new Set(nodes.map((n) => n.id))
            const edges = (cardGraph.edges ?? []).filter((e) => ids.has(e.from) && ids.has(e.to))
            if (nodes.length < 2) return h('div', { style: S.hint }, '统一图谱里暂无人物/事件。')
            const center = nodes.find((n) => n.type === 'card')?.id ?? nodes[0].id
            const others = nodes.filter((n) => n.id !== center)
            const pos = {}; pos[center] = { x: 150, y: 110 }
            others.forEach((n, i) => { const a = (Math.PI * 2 * i) / Math.max(1, others.length); pos[n.id] = { x: 150 + Math.cos(a) * 95, y: 110 + Math.sin(a) * 80 } })
            return h('svg', { width: 300, height: 220, viewBox: '0 0 300 220', style: { display: 'block', maxWidth: '100%', marginTop: 4 } },
              edges.map((e, i) => { const a = pos[e.from]; const b = pos[e.to]; if (!a || !b) return null; return h('line', { key: 'ue' + i, x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: e.type === 'conflict' || e.type === 'dislike' ? '#ef5b7a' : e.type === 'like' ? '#27c499' : C.border, strokeWidth: 1.2, opacity: 0.7 }) }),
              nodes.map((n) => { const p2 = pos[n.id]; return h('g', { key: 'un' + n.id }, h('circle', { cx: p2.x, cy: p2.y, r: n.id === center ? 16 : 9, fill: n.type === 'event' ? '#f5a524' : C.accent, opacity: 0.9 }), h('text', { x: p2.x, y: p2.y + 20, fontSize: 8, fill: C.dim, textAnchor: 'middle' }, String(n.label ?? '').slice(0, 7))) })
            )
          })()
          const relPanel = h('div', null,
            RetryNotice({ label: '关系', error: relError, onRetry: () => { setRelError(null); loadRelationGraph(c.id); loadTimeline(c.id); loadRepair(c.id); loadRelationHealth(c.id) }, testId: 'retry-relations' }),
            h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '关系网'), DeferredPanel({ name: 'relation-graph', open: Boolean(relGraph), label: '关系网', hint: '按需渲染：展开后才画节点与连线；同 bundle 降级，不假装已分包。', actionLabel: '看关系网', onOpen: () => loadRelationGraph(c.id), render: relInteractive }), h('button', { style: S.ghost, onClick: () => loadCardGraph(c.id) }, '统一图谱'), relUnifiedSvg, h('button', { style: S.ghost, onClick: () => autoRelation(c.id, false) }, '试算关系'), h('button', { style: S.ghost, onClick: () => autoRelation(c.id, true) }, '按互动调整'), h('button', { style: S.ghost, onClick: () => toggleRelationAuto(c.id) }, relAutoOn ? '每日调整：开' : '每日调整：关')),
            h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('关系强度', 'Relation strength')),
              relList.length ? BarChart({ items: relList.slice(0, 8).map((r) => ({ id: r.subject_ref, label: r.label ?? r.subject_ref, value: Number(r.strength ?? 0.5) })), unit: '' }) : chartEmpty('暂无关系。'),
              relList.length ? DonutChart({ items: Object.entries(relList.reduce((m, r) => { const k = RELATION_KIND_LABEL[r.kind] ?? r.kind ?? '朋友'; m[k] = (m[k] ?? 0) + 1; return m }, {})).map(([label, value]) => ({ label, value })), unit: '人数' }) : null),
            h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('关系时间轴', 'Relationship timeline')),
              timelineItems.length ? timelineItems.slice(0, 20).map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, String(x.at).slice(0, 10) + ' ' + String(x.text).slice(0, 50))) : h('div', { style: S.hint }, '还没加载。'),
              h('button', { style: S.ghost, onClick: () => loadTimeline(c.id) }, '看时间轴')),
            h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('修复建议', 'Repair tips')), repairItems.length ? repairItems.slice(0, 3).map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, (x.subject ? x.subject + '：' : '') + x.text)) : h('div', { style: S.hint }, '还没加载。'), h('button', { style: S.ghost, onClick: () => loadRepair(c.id) }, '看建议')),
            h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('关系健康度', 'Relationship health')), healthRelItems.length ? healthRelItems.slice(0, 4).map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, (x.label || x.subject) + '：' + x.score + '（' + x.band + '）')) : h('div', { style: S.hint }, '还没加载。'), h('button', { style: S.ghost, onClick: () => loadRelationHealth(c.id) }, '看健康度')),
            (d.relationHistory ?? []).length ? h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('关系变化', 'Relationship changes')), (d.relationHistory ?? []).slice(-5).reverse().map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 2 } }, String(x.at ?? '').slice(0, 10) + ' · ' + String(x.label ?? x.subject_ref ?? '') + ' → ' + (x.from != null ? Number(x.from).toFixed(2) + ' → ' : '') + Number(x.to ?? 0).toFixed(2))), h('div', { style: { marginTop: 4 } }, LineChart({ values: (d.relationHistory ?? []).slice(-20).map((x) => Number(x.to ?? 0)), labels: (d.relationHistory ?? []).slice(-20).map((x) => String(x.at ?? '').slice(5, 10)) }))) : null,
    h('div', { style: { ...S.hint, marginBottom: 6 } }, '关系边：她和某个人/某张卡的关系类型与强度。事实、印象、共同经历、相关记忆属于左侧【人物】档案，不在这里编辑。'),
            relNotice ? h('div', { style: { ...S.hint, color: C.accent, marginBottom: 6 } }, relNotice) : null,
            relList.length
              ? relList.map((r, idx) => h('div', { key: (r.subject_ref || r.label || idx) + '_' + idx, style: { ...S.card, padding: '6px 10px' } },
                  h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, (r.label || r.subject_ref || '（未命名）') + (r.subject_kind === 'card' ? '（卡）' : '')),
                h('div', { style: S.hint }, (() => { const im = (d.relationMeta ?? []).find((x) => String(x.subject_ref) === String(r.subject_ref))?.impressions ?? {}; return '信任 ' + Number(im.trust ?? 0).toFixed(2) + ' · 亲密 ' + Number(im.closeness ?? 0).toFixed(2) })()),
                  h('div', { style: S.row },
                    h('select', { style: { ...S.input, width: 90 }, value: r.kind ?? 'friend', onChange: (ev) => setRelList((xs) => xs.map((x, j) => j === idx ? { ...x, kind: ev.target.value } : x)) },
                      ['family', 'beloved', 'partner', 'friend', 'colleague', 'stranger', 'rival'].map((k) => h('option', { key: k, value: k }, RELATION_KIND_LABEL[k] ?? k))),
                    h('input', { style: { ...S.input, width: 72 }, type: 'number', min: 0, max: 1, step: 0.05, value: r.strength ?? 0.5, onChange: (ev) => setRelList((xs) => xs.map((x, j) => j === idx ? { ...x, strength: Number(ev.target.value) } : x)) }),
                    h('button', { style: S.ghost, onClick: () => saveCardRelations(c.id, relList) }, L('保存', 'Save')),
                    h('button', { style: S.ghost, onClick: async () => {
                      try {
                        const ref = r.subject_ref
                        if (relArchive[ref]) {
                          setRelArchive((x) => { const y = { ...x }; delete y[ref]; return y })
                          return
                        }
                        await loadRelArchive(ref)
                      } catch (e) { setRelNotice(`档案载入失败：${e.message ?? e}`) }
                    } }, relArchive[r.subject_ref] ? '收起档案' : '档案'),
                    relArchive[r.subject_ref]
                      ? h('div', { style: { marginTop: 6 } }, ...personArchiveBlocks(relArchive[r.subject_ref], relArchiveMem[r.subject_ref] ?? null, () => loadRelArchive(r.subject_ref)))
                      : null,
                    h('button', { style: S.ghost, onClick: () => rollbackRelAuto(c.id, r.subject_ref) }, '回滚自动'), h('button', { style: S.ghost, onClick: () => setRelList(relList.filter((_, j) => j !== idx)) }, L('删除', 'Delete')),
                  )))
              : h('div', { style: S.card }, h('div', { style: S.hint, marginBottom: 6 }, '暂无关系。'), h('button', { style: S.ghost, onClick: () => openEdit(c), disabled: busy }, '去编辑关系')),
            h('div', { style: { ...S.card, marginTop: 8 } },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('加一条关系', 'Add a relation')),
              h('div', { style: S.row },
                h('select', { style: { ...S.input, flex: 1 }, value: relPick, onChange: (ev) => setRelPick(ev.target.value) },
                  h('option', { value: '' }, '选一个人或卡…'),
                  (personsList ?? []).filter((p) => !relList.some((r) => r.subject_ref === p.id)).map((p) => h('option', { key: p.id, value: p.id }, p.name))),
                h('select', { style: { ...S.input, width: 90 }, value: relKind, onChange: (ev) => setRelKind(ev.target.value) },
                  ['family', 'beloved', 'partner', 'friend', 'colleague', 'stranger', 'rival'].map((k) => h('option', { key: k, value: k }, RELATION_KIND_LABEL[k] ?? k))),
                h('input', { style: { ...S.input, width: 72 }, type: 'number', min: 0, max: 1, step: 0.05, value: relStrength, onChange: (ev) => setRelStrength(ev.target.value) }),
              ),
              h('button', { style: { ...S.ghost, marginTop: 6 }, disabled: !relPick, onClick: () => {
                const p = (personsList ?? []).find((x) => x.id === relPick)
                if (!p) return
                const next = [...relList, { subject_kind: 'person', subject_ref: p.id, label: p.name, kind: relKind, strength: Number(relStrength) || 0 }]
                setRelList(next)
                setRelPick('')
                saveCardRelations(c.id, next)
              } }, L('加入', 'Add')),
            ),
          )
          const learnPanel = h(
            'div',
            null,
            h('div', { style: { ...S.card, marginBottom: 6 } },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '学习笔记'),
              studyNotes.length ? studyNotes.slice(0, 4).map((n) => h('div', { key: n.id, style: { fontSize: 12, marginBottom: 3 } }, h('span', { style: S.hint }, n.topic), '：', String(n.note).slice(0, 80))) : EmptyState({ title: '暂无笔记。', inline: true }),
              h('div', { style: { ...S.row, marginTop: 4 } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '看到什么，记一句', value: studyText, onChange: (e) => setStudyText(e.target.value) }), h('button', { style: S.ghost, onClick: addStudyUi }, '记'))),
            h('div', { style: { ...S.hint, marginBottom: 4 } }, '学习数据按卡读取；在场仍是全局状态。'),
            RetryNotice({ label: '学习', error: cardLearnError, onRetry: () => loadCardLearn(c.id), testId: 'retry-card-learn' }),
            h('div', { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '教学'),
              h('label', { style: { fontSize: 12 } }, h('input', { type: 'checkbox', checked: Boolean(cardTeach?.allowTeach), onChange: () => saveTeach({ allowTeach: !cardTeach?.allowTeach }) }), ' 愿意教别人'),
              h('label', { style: { fontSize: 12, marginLeft: 10 } }, h('input', { type: 'checkbox', checked: Boolean(cardTeach?.acceptTeach), onChange: () => saveTeach({ acceptTeach: !cardTeach?.acceptTeach }) }), ' 愿意学别人教的'),
              h('div', { style: { ...S.row, marginTop: 6 } },
                h('select', { style: { ...S.input, flex: 1 }, value: teachTarget, onChange: (e2) => setTeachTarget(e2.target.value) },
                  h('option', { value: '' }, '选一张卡接收…'),
                  (cards ?? []).filter((x) => x.id !== cardDetailData.card.id).map((x) => h('option', { key: x.id, value: x.id }, x.name))),
                h('button', { style: S.ghost, disabled: !teachTarget, onClick: doTeach }, '教给她')),
              (cardTaught ?? []).length ? (cardTaught ?? []).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.trigger + '→' + x.action), h('span', null, (x.taught_by || '') + ' 教的'))) : EmptyState({ title: '暂无人教过她。', inline: true }),
            ),
            cardLearn
              ? h('div', null,
                  h('div', { style: S.card },
                    h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('来源', 'Source')),
                      (cardLearn.sources ?? []).length ? (cardLearn.sources ?? []).map((s) => h('div', { key: s.status, style: S.kv }, h('span', null, s.status), h('span', null, String(s.count)))) : EmptyState({ title: '暂无学习来源。', inline: true })),
                    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '兴趣'),
                    (cardLearn.interests ?? []).length
                      ? (cardLearn.interests ?? []).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.topic), h('span', null, x.status)))
                       : h('div', { style: S.card }, h('div', { style: S.hint, marginBottom: 6 }, '暂无兴趣。多聊几次，或刷新看看。'), h('button', { style: S.ghost, onClick: () => loadCardLearn(c.id) }, '刷新学习数据'))),
                  h('div', { style: S.card },
                    h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '候选'),
                    (cardLearn.candidates ?? []).length
                      ? (cardLearn.candidates ?? []).slice(0, 20).map((x) => h('div', { key: x.id, style: { fontSize: 12, lineHeight: 1.7 } }, (x.kind === 'fact' ? '事实：' : '主题：') + x.text))
                      : EmptyState({ title: '没有候选。', inline: true })),
                )
              : SkeletonCard({ lines: 3 }),
          )
          const presencePanel = h(
            'div',
            null,
            h('div', { style: { ...S.hint, marginBottom: 4 } }, '在场是全局状态：能量、醒着时段、能否自己开口；不是聊天可用。'),
            cardPresence
              ? h('div', { style: S.card },
                  kv(L('能量', 'Energy'), cardPresence.energy != null ? Number(cardPresence.energy).toFixed(2) : '—'),
                  kv(L('可开口', 'Can speak'), cardPresence.allowed === true ? L('是', 'Yes') : cardPresence.allowed === false ? L('否', 'No') : '—'),
                  kv(L('醒着时段', 'Awake hours'), Array.isArray(cardPresence.window) ? cardPresence.window.join(' 至 ') : '—'),
                  kv(L('最小间隔', 'Min interval'), cardPresence.minGapMs != null ? Math.round(Number(cardPresence.minGapMs) / 60000) + L(' 分钟', ' min') : '—'))
              : SkeletonBlock({ rows: 3 }),
          )
          async function loadRelationHealth(id) { try { const r = await call('api/dsh-mind/cards', { op: 'relationHealth', id }); if (r.ok) { setHealthRelItems(r.items ?? []); setRelError(null) } else throw new Error(r.error ?? '健康度加载失败') } catch (e2) { setRelError(String(e2.message ?? e2)) } }
          async function loadRepair(id) { try { const r = await call('api/dsh-mind/cards', { op: 'repairTips', id }); if (r.ok) { setRepairItems(r.items ?? []); setRelError(null) } else throw new Error(r.error ?? '修复建议加载失败') } catch (e2) { setRelError(String(e2.message ?? e2)) } }
          async function rollbackRelAuto(id, ref) { try { const r = await call('api/dsh-mind/cards', { op: 'relationRollback', id, subject_ref: ref }); if (!r.ok) throw new Error(r.error ?? '失败'); setRelNotice('已回滚该关系的自动调整'); await loadCardDetail(id); await loadRelationGraph(id) } catch (e2) { setRelNotice('回滚失败：' + (e2.message ?? e2)) } }
          async function autoRelation(id, apply) { try { const r = await call('api/dsh-mind/cards', { op: 'relationAuto', id, apply }); if (!r.ok) throw new Error(r.error ?? '失败'); setRelNotice(apply ? ('已调整 ' + (r.proposals ?? []).length + ' 条关系') : ('可调整 ' + (r.proposals ?? []).length + ' 条：' + (r.proposals ?? []).map((x) => x.label + ' +' + Number(x.delta ?? 0).toFixed(3)).join('，'))); await loadCardDetail(id); await loadRelationGraph(id) } catch (e2) { setRelNotice('关系调整失败：' + (e2.message ?? e2)) } }
          async function toggleRelationAuto(id) { try { const r = await call('api/dsh-mind/cards', { op: 'relationAuto', id, auto: !relAutoOn }); if (!r.ok) throw new Error(r.error ?? '失败'); setRelAutoOn(Boolean(r.auto)); setRelNotice(r.auto ? '已开启每日关系调整' : '已关闭每日关系调整') } catch (e2) { setRelNotice('关系自动开关失败：' + (e2.message ?? e2)) } }
          async function loadRelationGraph(id) { try { const r = await call('api/dsh-mind/cards', { op: 'relationGraph', id }); if (r.ok) { setRelGraph(r); setRelError(null) } else throw new Error(r.error ?? '关系网加载失败') } catch (e2) { setRelError(String(e2.message ?? e2)) } }
          async function loadConflicts(id) { try { const r = await call('api/dsh-mind/cards', { op: 'conflicts', id }); if (r.ok) setConflicts(r.items ?? []) } catch { /* ignore */ } }
          async function pinMemUi(id, memoryId, pinned) { try { const r = await call('api/dsh-mind/cards', { op: 'memoryPin', id, memoryId, pinned }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadCardMemories(id, memData?.page ?? 1, memQuery); setNotice(pinned ? '已置顶' : '已取消置顶') } catch (e2) { setNotice('置顶失败：' + (e2.message ?? e2)) } }
        async function muteMemUi(id, memoryId) { try { const r = await call('api/dsh-mind/cards', { op: 'memoryMute', id, memoryId }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadCardMemories(id, memData?.page ?? 1, memQuery); setNotice('已静音，不再主动提') } catch (e2) { setNotice('静音失败：' + (e2.message ?? e2)) } }
          async function loadMemTemp(id) { try { const r = await call('api/dsh-mind/cards', { op: 'memoryTemperature', id }); if (r.ok) setMemTemp(r) } catch { /* ignore */ } }
          async function loadMemQuar(id) { try { const r = await call('api/dsh-mind/cards', { op: 'cardQuarantineList', id }); if (r.ok) setMemQuar(r.items ?? []) } catch { /* ignore */ } }
          const forgetMem = async (id, memoryId) => {
            const item = (memData?.items ?? []).find((x) => x.id === memoryId) ?? {}
            const title = String(item.gist ?? item.title ?? memoryId).slice(0, 60)
            const diff = [{ label: '记忆', before: title || memoryId, after: '已忘记（不可恢复）' }, { label: '保护', before: Number(item.protected) === 1 ? '已保护' : '普通', after: '删除后不可恢复' }]
            const run = async (override) => {
              try {
                const r = await call('api/dsh-mind/cards', { op: 'memoryForget', id, memoryId, override })
                if (!r.ok && r.error === 'protected' && !override) {
                  askConfirm('这条记忆已保护', '受保护记忆需要显式确认才能忘记。', () => run(true), { okLabel: '仍然忘记', diff })
                  return
                }
                if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                await loadCardMemories(id, memPage, memQuery)
                setNotice('已忘记这条记忆')
              } catch (e2) { setRelNotice('忘记失败：' + (e2.message ?? e2)) }
            }
            askConfirm('忘记这条记忆', '忘记后这条记忆会从她的记忆库删除，不可恢复。', () => run(false), { okLabel: '忘记', diff })
          }
          const protectMemUi = async (id, memoryId, protect) => { try { let r = await call('api/dsh-mind/cards', { op: 'memoryProtect', id, memoryId, protect }); if (!r.ok && r.error === 'needs_override') { askConfirm('取消保护', '取消保护会让这条记忆可被普通删除。', async () => { const r2 = await call('api/dsh-mind/cards', { op: 'memoryProtect', id, memoryId, protect: false, override: true }); if (!r2.ok) throw new Error(r2.error ?? '失败'); await loadCardMemories(id, memPage, memQuery); setNotice('已取消保护', { undoLabel: '撤销', onUndo: async () => { try { await call('api/dsh-mind/cards', { op: 'memoryProtect', id, memoryId, protect: true, override: true }); await loadCardMemories(id, memPage, memQuery); setNotice('已恢复保护') } catch (e3) { setNotice('撤销失败：' + (e3.message ?? e3)) } } }) }); return } if (!r.ok) throw new Error(r.error ?? '失败'); await loadCardMemories(id, memPage, memQuery); setNotice(protect ? '已保护这条记忆' : '已取消保护', { undoLabel: '撤销', onUndo: async () => { try { const back = await call('api/dsh-mind/cards', { op: 'memoryProtect', id, memoryId, protect: !protect, override: true }); if (!back.ok) throw new Error(back.error ?? '撤销失败'); await loadCardMemories(id, memPage, memQuery); setNotice(protect ? '已取消保护' : '已恢复保护') } catch (e3) { setNotice('撤销失败：' + (e3.message ?? e3)) } } }) } catch (e2) { setRelNotice('保护设置失败：' + (e2.message ?? e2)) } }
          const archiveMem = async (id, memoryId) => { try { await call('api/dsh-mind/cards', { op: 'memoryArchive', id, memoryId }); await loadMemTemp(id) } catch (e2) { setRelNotice('归档失败：' + (e2.message ?? e2)) } }
          const decideQuarBatch = async (action) => { if (!cardDetailData) return; try { const r = await call('api/dsh-mind/cards', { op: 'cardQuarantineBatch', id: cardDetailData.card.id, action }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadMemQuar(cardDetailData.card.id) } catch (e2) { setRelNotice('批量审核失败：' + (e2.message ?? e2)) } }
          const decideQuar = async (id, qid, action) => { try { const r = await call('api/dsh-mind/cards', { op: 'cardQuarantineDecide', id, qid, action }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadMemQuar(id) } catch (e2) { setRelNotice(L('审核失败：', 'Review failed: ') + (e2.message ?? e2)) } }
          async function loadVersions(id) { try { const r = await call('api/dsh-mind/cards', { op: 'versions', id }); if (r.ok) setVersions(r.items ?? []) } catch { /* ignore */ } }
          async function rollbackVersionUi(id, file) { const current = cardDetailData?.card?.name ?? id; askConfirm('回滚版本', `把「${current}」回滚到 ${file}？当前卡内容会被覆盖，回滚后只能再找更早版本。`, async () => { try { const r = await call('api/dsh-mind/cards', { op: 'rollback', id, file }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); const d2 = await call('api/dsh-mind/cards', { op: 'detail', id }); if (d2.ok) setCardDetailData(d2); await loadVersions(id); setRelNotice('已回滚') } catch (e2) { setRelNotice(L('回滚失败：', 'Rollback failed: ') + (e2.message ?? e2)) } }, { okLabel: '回滚', diff: [{ label: '版本', before: '当前卡内容', after: String(file) }, { label: '可逆性', before: '—', after: '不可直接撤回（需再找旧版本）' }] }) }
          async function loadRules(id) { try { const r = await call('api/dsh-mind/cards', { op: 'rulesHistory', id }); if (r.ok) setRuleHist(r.history ?? []) } catch { /* ignore */ } }
          const rollbackRule = async (id, index) => { try { const r = await call('api/dsh-mind/cards', { op: 'rulesRollback', id, index }); if (!r.ok) throw new Error(r.error ?? '回滚失败'); setForm((f) => ({ ...f, rules: (r.rules ?? []).join('\n') })); setRuleHist((h) => h.slice(1)) } catch (e2) { setNotice(L('回滚失败：', 'Rollback failed: ') + (e2.message ?? e2)) } }
          async function runConsistency(id) { try { const r = await call('api/dsh-mind/cards', { op: 'consistencyCheck', id }); if (!r.ok) throw new Error(r.error ?? '失败'); setConsistency(r) } catch (e2) { setRelNotice('一致性检查失败：' + (e2.message ?? e2)) } }
          async function loadValues() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'values' }); if (r.ok) setValuesList(r.values ?? []) } catch { /* ignore */ } }
          async function loadGoals() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'goals' }); if (r.ok) setGoals(r.goals ?? []) } catch { /* ignore */ } }
          async function addGoalUi() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'goalAdd', text: goalText, dueAt: goalDue ? new Date(goalDue).toISOString() : null }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setGoalText(''); await loadGoals() } catch (e2) { setNotice('加目标失败：' + (e2.message ?? e2)) } }
          async function doneGoal(id) { try { await call('api/dsh-mind/diagnostics', { op: 'goalDone', id }); await loadGoals() } catch (e2) { setNotice(L('完成失败：', 'Complete failed: ') + (e2.message ?? e2)) } }
          async function openMemoryBook(id) { try { const r = await call('api/dsh-mind/cards', { op: 'memoryBook', id }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); const opener = typeof window !== 'undefined' ? window.open : null; const w = typeof opener === 'function' ? opener.call(window, '', '_blank') : null; if (w) { w.document.write(r.html); w.document.close() } else setBookHtml(r.html) } catch (e2) { setNotice('记忆书失败：' + (e2.message ?? e2)) } }
          async function showPrivacy() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'privacyReport' }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setNotice(L('记忆 ', 'Memory ') + r.memories + ' 条，敏感 ' + r.sensitive + ' 条，人物 ' + r.persons) } catch (e2) { setNotice('隐私报告失败：' + (e2.message ?? e2)) } }
          async function runAudit() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'encryptionAudit' }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setNotice('敏感明文 ' + (r.issues ?? []).length + ' 条') } catch (e2) { setNotice('审计失败：' + (e2.message ?? e2)) } }
          async function loadMedia() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'mediaList' }); if (r.ok) setMediaItems(r.items ?? []) } catch { /* ignore */ } }
          const attachMediaUi = async (memoryId) => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'mediaAttach', memoryId, kind: 'image', ref: mediaRef, desc: mediaDesc }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setMediaRef(''); setMediaDesc(''); await loadMedia(); setRelNotice('已挂到最近一条记忆') } catch (e2) { setRelNotice('挂图失败：' + (e2.message ?? e2)) } }
          async function loadHealth(id) { try { const r = await call('api/dsh-mind/cards', { op: 'memoryHealth', id }); if (r.ok) setHealthData(r) } catch { /* ignore */ } }
          async function loadLife() { try { const [a, bd, ch] = await Promise.all([call('api/dsh-mind/diagnostics', { op: 'activities' }), call('api/dsh-mind/diagnostics', { op: 'boundaries' }), call('api/dsh-mind/diagnostics', { op: 'selfChapters' })]); if (a.ok) setActs(a.activities ?? []); if (bd.ok) setBds(bd.boundaries ?? []); if (ch.ok) setChapters(ch.chapters ?? []) } catch { /* ignore */ } }
          async function addActUi() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'activityAdd', title: actText }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setActText(''); await loadLife() } catch (e2) { setNotice('加活动失败：' + (e2.message ?? e2)) } }
          async function loadFeed(id) { try { const r = await call('api/dsh-mind/cards', { op: 'feedList', id }); if (r.ok) setFeedItems(r.items ?? []) } catch { /* ignore */ } }
          async function writeFeed(id) { try { const r = await call('api/dsh-mind/cards', { op: 'feedGen', id }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadFeed(id) } catch (e2) { setNotice('写动态失败：' + (e2.message ?? e2)) } }
          async function loadCommands() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'commands' }); if (r.ok) setCmdItems(r.items ?? []) } catch { /* ignore */ } }
          async function loadCapsules() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'capsules' }); if (r.ok) setCapsItems(r.items ?? []) } catch { /* ignore */ } }
          async function addCapsuleUi() { try { const openAt = new Date(Date.now() + 86400000).toISOString(); const r = await call('api/dsh-mind/diagnostics', { op: 'capsuleAdd', text: capsText, openAt }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setCapsText(''); await loadCapsules(); setNotice('胶囊写好了（明天可打开）') } catch (e2) { setNotice('写胶囊失败：' + (e2.message ?? e2)) } }
          async function loadCalendar() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'calendarList' }); if (r.ok) setCalendarItems(r.items ?? []) } catch { /* ignore */ } }
          async function addCalUi() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'calendarAdd', title: calTitle, date: new Date().toISOString().slice(0, 10) }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setCalTitle(''); await loadCalendar() } catch (e2) { setNotice('加日历失败：' + (e2.message ?? e2)) } }
          async function doneCal(id) { try { await call('api/dsh-mind/diagnostics', { op: 'calendarDone', id }); await loadCalendar() } catch (e2) { setNotice(L('完成失败：', 'Complete failed: ') + (e2.message ?? e2)) } }
          async function loadStatus() { try { const [r, h] = await Promise.all([call('api/dsh-mind/diagnostics', { op: 'statusGet' }), call('api/dsh-mind/diagnostics', { op: 'statusHistory', limit: 5 })]); if (r.ok) setStatusData(r); if (h.ok) setStatusHist(h.items ?? []) } catch { /* ignore */ } }
          async function saveStatus(state) { try { const r = await call('api/dsh-mind/diagnostics', { op: 'statusSet', state }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadStatus() } catch (e2) { setNotice('状态失败：' + (e2.message ?? e2)) } }
          async function runExplain() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'explain', q: explainQ }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setExplainRes(r) } catch (e2) { setNotice('预览失败：' + (e2.message ?? e2)) } }
          async function loadOutbox() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'outbox' }); if (r.ok) setOutboxItems(r.items ?? []) } catch { /* ignore */ } }
          async function addOutboxUi() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'outboxAdd', text: outboxText, hour: new Date().getHours() }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setOutboxText(''); await loadOutbox(); setNotice('已加入投递队列（需宿主发送）') } catch (e2) { setNotice(L('入队失败：', 'Queue failed: ') + (e2.message ?? e2)) } }
          async function markOutbox(id, status) { try { await call('api/dsh-mind/diagnostics', { op: 'outboxStatus', id, status }); await loadOutbox() } catch { /* ignore */ } }
          async function loadDrafts() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'drafts' }); if (r.ok) setDraftItems(r.items ?? []) } catch { /* ignore */ } }
          async function decideDraftUi(id, action) { try { const r = await call('api/dsh-mind/diagnostics', { op: 'draftDecide', id, action }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadDrafts(); setNotice(action === 'approve' ? '已批准，等待发送（需宿主）' : '已丢弃') } catch (e2) { setNotice(L('操作失败：', 'Operation failed: ') + (e2.message ?? e2)) } }
          async function loadReminders() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'reminders' }); if (r.ok) setReminderItems(r.items ?? []) } catch { /* ignore */ } }
          async function loadQuestion() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'dailyQuestion' }); if (r.ok) setDailyQ(r.question ?? '') } catch { /* ignore */ } }
          async function loadTimeline(id) { try { const [a, b] = await Promise.all([call('api/dsh-mind/cards', { op: 'timelineFor', id, limit: 8 }), call('api/dsh-mind/cards', { op: 'onThisDay', id })]); if (a.ok) setTimelineItems(a.items ?? []); if (b.ok) setTodayItems(b.items ?? []); setRelError(null) } catch (e2) { setRelError(String(e2.message ?? e2)) } }
          async function loadQuiz(id) { try { const r = await call('api/dsh-mind/cards', { op: 'quiz', id }); if (r.ok) setQuizItems(r.items ?? []) } catch { /* ignore */ } }
          async function loadCollections(id) { try { const r = await call('api/dsh-mind/cards', { op: 'collections', id }); if (r.ok) setCollectionsData(r.items ?? []) } catch { /* ignore */ } }
          async function loadDigest(id) { try { const r = await call('api/dsh-mind/cards', { op: 'digest', id }); if (r.ok) setDigestData(r) } catch { /* ignore */ } }
          async function loadLearn(id, kind = learnCandKind, offset = learnCandOffset) { try { const r = await call('api/dsh-mind/cards', { op: 'learnState', id, kind, offset }); if (r.ok) { setLearnData(r); setLearnPaused(Boolean(r.paused)); setLearnAuto(Boolean(r.auto)); setLearnAllow((r.sourceAllow ?? []).join(',')); setLearnInterval(Number(r.intervalMinutes) || 30) } const q = await call('api/dsh-mind/cards', { op: 'learnQueueList', id }); if (q.ok) setLearnQueue(q.queue ?? []) } catch { /* ignore */ } }
          async function toggleLearnAuto(id) { try { const r = await call('api/dsh-mind/cards', { op: 'learnAuto', id, auto: !learnAuto }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setLearnAuto(Boolean(r.auto)); setNotice(r.auto ? '已开启自动学习（定时器每 30 分钟）' : '已关闭自动学习') } catch (e2) { setNotice(L('操作失败：', 'Operation failed: ') + (e2.message ?? e2)) } }
          async function changeLearnInterval(id, minutes) { try { setLearnInterval(minutes); const r = await call('api/dsh-mind/cards', { op: 'learnAuto', id, auto: learnAuto, intervalMinutes: minutes }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setNotice('自动间隔：' + minutes + L(' 分钟', ' min')) } catch (e2) { setNotice('设置失败：' + (e2.message ?? e2)) } }
          async function toggleLearnPause(id) { try { const r = await call('api/dsh-mind/cards', { op: 'learnPause', id, paused: !learnPaused }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setLearnPaused(Boolean(r.paused)); setNotice(r.paused ? '已暂停自主学习' : '已恢复自主学习') } catch (e2) { setNotice(L('操作失败：', 'Operation failed: ') + (e2.message ?? e2)) } }
          async function discoverBili(id) { setLearnBusy(true); try { const r = await call('api/dsh-mind/cards', { op: 'learnDiscover', id, source: 'bilibili' }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadLearn(id); setNotice('B站找到 ' + (r.added ?? 0) + L(' 条，已入队', ' queued')) } catch (e2) { setNotice('B站发现失败：' + (e2.message ?? e2)) } finally { setLearnBusy(false) } }
          async function discoverLearn(id) { setLearnBusy(true); try { const r = await call('api/dsh-mind/cards', { op: 'learnDiscover', id, forum: learnForum }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadLearn(id); setNotice('自己找到 ' + (r.added ?? 0) + L(' 条，已入队', ' queued')) } catch (e2) { setNotice('发现失败：' + (e2.message ?? e2)) } finally { setLearnBusy(false) } }
          async function addLearnQueue(id) { try { const r = await call('api/dsh-mind/cards', { op: 'learnQueueAdd', id, url: learnUrl }); if (!r.ok) throw new Error(r.error ?? r.reason ?? L('失败', 'Failed')); setLearnUrl(''); await loadLearn(id); setNotice('已加入学习队列') } catch (e2) { setNotice(L('入队失败：', 'Queue failed: ') + (e2.message ?? e2)) } }
          async function runLearnAuto(id) { setLearnBusy(true); try { const r = await call('api/dsh-mind/cards', { op: 'learnAutoRun', id }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadLearn(id); setNotice('自动一轮：' + (r.done ?? 0) + ' 条') } catch (e2) { setNotice('自动失败：' + (e2.message ?? e2)) } finally { setLearnBusy(false) } }
          async function runLearnQueue(id) { setLearnBusy(true); try { const r = await call('api/dsh-mind/cards', { op: 'learnQueueRun', id, limit: 1 }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadLearn(id); setNotice('队列处理：' + (r.done ?? 0) + ' 条') } catch (e2) { setNotice('队列失败：' + (e2.message ?? e2)) } finally { setLearnBusy(false) } }
          async function rollbackAudit(id, auditId) { try { const r = await call('api/dsh-mind/cards', { op: 'learnRollbackAudit', id, auditId }); if (!r.ok) throw new Error(r.reason ?? L('失败', 'Failed')); await loadLearn(id); setNotice('已回滚到该次变更前') } catch (e2) { setNotice(L('回滚失败：', 'Rollback failed: ') + (e2.message ?? e2)) } }
          async function approveLearn(id, kind, key) { try { const r = await call('api/dsh-mind/cards', { op: 'learnApprove', id, kind, key }); if (!r.ok) throw new Error(r.reason ?? L('失败', 'Failed')); await loadLearn(id); setNotice('已采纳：' + key, { undoLabel: '撤销', onUndo: async () => { try { const back = await call('api/dsh-mind/cards', { op: 'learnRollback', id, kind, key }); if (!back.ok) throw new Error(back.reason ?? '撤销失败'); await loadLearn(id); setNotice('已撤销采纳：' + key) } catch (e3) { setNotice('撤销失败：' + (e3.message ?? e3)) } } }) } catch (e2) { setNotice('采纳失败：' + (e2.message ?? e2)) } }
          function openAdmission(dim) { setAdmissionDim(dim); const a = cardAdmissions?.traits?.[dim]?.admission; setAdmissionJson(a ? JSON.stringify(a, null, 2) : ''); setAdmissionMsg('') }
          async function saveAdmission(id) { try { let a = null; try { a = JSON.parse(admissionJson || '{}') } catch { throw new Error('JSON 格式不对') } const r = await call('api/dsh-mind/cards', { op: 'traitAdmission', id, dim: admissionDim, admission: a }); if (!r.ok) throw new Error((r.missing ?? []).join(',') || r.reason || '失败'); setAdmissionMsg('已保存'); const ta = await call('api/dsh-mind/cards', { op: 'traitAdmissions', id }); if (ta.ok) setCardAdmissions(ta) } catch (e2) { setAdmissionMsg('保存失败：' + (e2.message ?? e2)) } }
          async function saveLearnAllow(id) { try { const allow = learnAllow.split(',').map((x) => x.trim()).filter(Boolean); const r = await call('api/dsh-mind/cards', { op: 'learnSourceAllow', id, allow }); if (!r.ok) throw new Error(r.reason ?? '失败'); setNotice(allow.length ? '来源白名单已保存' : '已清空白名单') } catch (e2) { setNotice('白名单失败：' + (e2.message ?? e2)) } }
          async function approveAllLearn(id) { try { const r = await call('api/dsh-mind/cards', { op: 'learnApproveAll', id }); if (!r.ok) throw new Error(r.reason ?? '失败'); await loadLearn(id); setNotice('已采纳 ' + (r.approved ?? 0) + ' / ' + (r.total ?? 0)) } catch (e2) { setNotice('全部采纳失败：' + (e2.message ?? e2)) } }
          async function exportLearn(id) { try { const r = await call('api/dsh-mind/cards', { op: 'learnExport', id }); if (!r.ok) throw new Error(r.reason ?? '失败'); const text = JSON.stringify({ version: r.version, learned: r.learned }, null, 2); try { await navigator.clipboard.writeText(text); setNotice('学习档案已复制') } catch { setNotice('导出内容：' + text.slice(0, 120) + '…') } } catch (e2) { setNotice('导出失败：' + (e2.message ?? e2)) } }
          async function importLearn(id) { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const raw = window.prompt('粘贴学习档案 JSON'); if (!raw) return; const data = JSON.parse(raw); const r = await call('api/dsh-mind/cards', { op: 'learnImport', id, data, merge: true }); if (!r.ok) throw new Error(r.reason ?? '失败'); await loadLearn(id); setNotice('学习档案已导入') } catch (e2) { setNotice('导入失败：' + (e2.message ?? e2)) } }
          async function clearLearn(id) { const interests = (learnData?.learned?.interests ?? cardLearn?.interests ?? []).length; const styles = (learnData?.learned?.styles ?? cardLearn?.learned?.styles ?? []).length; const candidates = (learnData?.candidates ?? cardLearn?.candidates ?? []).length; askConfirm('清空学习层', '清空这张卡已学到的兴趣、表达与候选；不可恢复。', async () => { try { const r = await call('api/dsh-mind/cards', { op: 'learnClear', id }); if (!r.ok) throw new Error(r.reason ?? L('失败', 'Failed')); await loadLearn(id); setNotice('已清空学习层') } catch (e2) { setNotice(L('清空失败：', 'Clear failed: ') + (e2.message ?? e2)) } }, { okLabel: '清空学习', diff: [{ label: '兴趣', before: `${interests} 条`, after: '0 条（不可恢复）' }, { label: '表达', before: `${styles} 条`, after: '0 条（不可恢复）' }, { label: '候选', before: `${candidates} 条`, after: '0 条（不可恢复）' }] }) }
          async function decayLearnKit(id) { try { const r = await call('api/dsh-mind/cards', { op: 'learnDecay', id }); if (!r.ok) throw new Error(r.reason ?? L('失败', 'Failed')); await loadLearn(id); setNotice('已清理 ' + (r.removed ?? 0) + ' 条 30 天未用') } catch (e2) { setNotice('清理失败：' + (e2.message ?? e2)) } }
          async function rollbackLearn(id, kind, key) { try { const r = await call('api/dsh-mind/cards', { op: 'learnRollback', id, kind, key }); if (!r.ok) throw new Error(r.reason ?? r.error ?? L('失败', 'Failed')); await loadLearn(id); setNotice('已回滚：' + key) } catch (e2) { setNotice(L('回滚失败：', 'Rollback failed: ') + (e2.message ?? e2)) } }
          async function browseLearn(id) { setLearnBusy(true); try { const r = await call('api/dsh-mind/cards', { op: 'learnBrowse', id, url: learnUrl }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setLearnUrl(''); await loadLearn(id); setNotice('学习完成：候选 ' + (r.stored ?? 0) + '，升级 ' + (r.promoted ?? 0)) } catch (e2) { setNotice('学习失败：' + (e2.message ?? e2)) } finally { setLearnBusy(false) } }
          async function loadJournals(id) { try { const r = await call('api/dsh-mind/cards', { op: 'journals', id }); if (r.ok) setJournals(r.items ?? []) } catch { /* ignore */ } }
          async function writeJournal(id) { try { const r = await call('api/dsh-mind/cards', { op: 'journalGen', id }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); await loadJournals(id); setNotice('日记写好了') } catch (e2) { setNotice('写日记失败：' + (e2.message ?? e2)) } }
          async function addChapterUi() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'selfChapterAdd', title: '这周', summary: chapterText }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setChapterText(''); await loadLife() } catch (e2) { setNotice('加章节失败：' + (e2.message ?? e2)) } }
          async function addBdUi() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'boundaryAdd', text: bdText }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setBdText(''); await loadLife() } catch (e2) { setNotice('加边界失败：' + (e2.message ?? e2)) } }
          async function removeBdUi(id) { try { await call('api/dsh-mind/diagnostics', { op: 'boundaryRemove', id }); await loadLife() } catch (e2) { setNotice('移除失败：' + (e2.message ?? e2)) } }
          async function loadStudy() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'studyNotes' }); if (r.ok) setStudyNotes(r.notes ?? []) } catch { /* ignore */ } }
          async function addStudyUi() { try { const r = await call('api/dsh-mind/diagnostics', { op: 'studyAdd', topic: '随手记', note: studyText }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setStudyText(''); await loadStudy() } catch (e2) { setNotice('记笔记失败：' + (e2.message ?? e2)) } }
          // v42 F47：卡内记忆搜索 + 命中高亮（只高亮真实返回的字段）
          const renderMemory = (m) => {
            const title = m.gist ?? m.title ?? L('(无摘要)', '(no summary)')
            return h(
              'div',
              { key: m.id, style: { ...S.cardTight, contentVisibility: 'auto' } },
              h(
                'div',
                { style: { fontSize: TYPE.sm, lineHeight: TOKENS.line.base } },
                h('span', { style: { fontSize: 10, padding: '1px 5px', marginRight: 5, borderRadius: 4, background: C.bg3, color: Number(m.confidence ?? 0) >= 0.65 ? C.text : C.dim } }, Number(m.confidence ?? 0) >= 0.8 ? L('确定', 'OK') : Number(m.confidence ?? 0) >= 0.5 ? '较确定' : '她猜的'),
                highlightText(title, memQuery, 'g' + m.id),
              ),
              h(
                'div',
                { style: { ...S.hint, marginTop: 2 } },
                `${String(m.created_at ?? '').slice(0, 16).replace('T', ' ')} · 来源 ${ORIGIN_LABEL[m.origin] ?? (m.origin ?? '—')} · 重要 ${Number(m.importance ?? 0).toFixed(1)} · 置信 ${Number(m.confidence ?? 0).toFixed(1)}${m.sensitivity && m.sensitivity !== 'normal' ? ' · ' + (SENSITIVITY_LABEL[m.sensitivity] ?? m.sensitivity) : ''}`,
                m.quote ? h('span', null, ' · 原文：', highlightText(String(m.quote).slice(0, 60), memQuery, 'q' + m.id)) : null,
                        m.evidence_missing ? h('span', { style: { ...S.hint, color: C.danger } }, ' · 原话已删除/无证据') : null,
                        String(m.source_ref ?? '').startsWith('session:') ? h('span', { style: S.hint }, ' · 旧格式门牌') : null,
                        m.source_ref ? h('button', { style: { ...S.linkBtn, fontSize: 10 }, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'archiveFind', sourceRef: m.source_ref, quote: m.quote, days: 30 }); setDoor({ ref: m.source_ref, items: r.items ?? [] }) } catch (e2) { setRelNotice('找原话失败：' + (e2.message ?? e2)) } } }, ' · 门牌：' + String(m.source_ref).slice(0, 60) + '（看原话）') : null,
                        String(m.source_ref ?? '').startsWith('arc:') ? h('button', { style: { ...S.linkBtn, fontSize: 10 }, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'memorySegments', sourceRef: m.source_ref, sessionId: c.sessionId ?? c.session_id ?? '' }); setSegDetail({ ref: m.source_ref, items: r.items ?? [] }) } catch (e2) { setRelNotice('找片段失败：' + (e2.message ?? e2)) } } }, ' · 片段') : null,
              ),
              h('div', { style: { display: 'flex', gap: 4, marginTop: 4 } },
                h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: () => muteMemUi(c.id, m.id) }, '别再提'),
                h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: () => pinMemUi(c.id, m.id, Number(m.pinned) !== 1) }, Number(m.pinned) === 1 ? '取消置顶' : '置顶'),
                h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: () => protectMemUi(c.id, m.id, Number(m.protected) !== 1) }, Number(m.protected) === 1 ? '取消保护' : '保护'),
                h('button', { style: { ...S.dangerBtn, fontSize: 10 }, onClick: () => forgetMem(c.id, m.id) }, '忘记')),
            )
          }
          const memItems = memData?.items ?? []
          const memoryTab = h(
            'div',
            null,
            h('details', { style: { ...S.card, marginBottom: 6 } },
              h('summary', { style: { fontSize: 12, fontWeight: 600, cursor: 'pointer' } }, '本子：自检 / 流水 / 收藏 / 归档'),
              h(MemoryDigestPanel, { call }),
              h(WakeCheckPanel, { call }),
              h(ActionLogPanel, { call }),
              h(FavoritesPanel, { call }),
              h(ArchiveUnifiedPanel, { call, sessionId: c.sessionId ?? c.session_id ?? '' })),
            h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('记忆分层', 'Memory layers')), memLayers ? h('div', null, h('div', { style: S.hint }, '当前想起：' + (memLayers.current ?? []).slice(0, 3).map((x) => String(x.gist ?? '').slice(0, 12)).join('、')), h('div', { style: S.hint }, '重要：' + (memLayers.important ?? []).length + ' 条'), h('div', { style: S.hint }, '记得但没说：' + (memLayers.unspoken ?? []).length + ' 条'), h('div', { style: { marginTop: 4 } }, Heatmap({ days: memLayers.heatmap ?? [] })), (memLayers.current ?? []).slice(0, 3).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, String(x.gist ?? '').slice(0, 24)), h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: async () => { try { const r = await call('api/dsh-mind/cards', { op: 'memoryUnspoken', id: c.id, memoryId: x.id, note: '手动标记' }); if (!r.ok) throw new Error(r.error ?? '失败'); await loadMemLayers(c.id) } catch (e2) { setRelNotice('标记失败：' + (e2.message ?? e2)) } } }, '标为没说')))) : SkeletonBlock({ rows: 2 }), h('button', { style: S.ghost, onClick: () => loadMemLayers(c.id) }, '刷新分层')),
            h('div', { style: { ...S.row, marginBottom: 6 } }, h('button', { style: S.ghost, onClick: () => openMemoryBook(c.id) }, L('记忆书', 'Memory book'))),
            h('div', { style: { ...S.row, marginBottom: 6 } }, h('button', { style: S.ghost, onClick: () => loadConflicts(c.id) }, '查冲突'), conflicts.length ? h('span', { style: S.hint }, '发现 ' + conflicts.length + ' 组矛盾') : null),
            conflicts.length ? h('div', { style: { ...S.card, marginBottom: 6 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '记忆冲突'), conflicts.map((x, i) => h('div', { key: i, style: { fontSize: 12, marginBottom: 3 } }, String(x.factKey) + '：' + (x.values ?? []).join(' / ')))) : null,
            h(
              'div',
              { style: { ...S.row, marginBottom: 8 } },
              h('input', { style: { ...S.input, flex: 1 }, placeholder: '搜记忆内容…', value: memQuery, onChange: (ev) => setMemQuery(ev.target.value), onKeyDown: (ev) => { if (ev.key === 'Enter') loadCardMemories(c.id, 1, memQuery) } }),
              h('button', { style: S.ghost, onClick: () => loadCardMemories(c.id, 1, memQuery, { person: memPerson, from: memFrom, to: memTo }) }, '搜索'),
              h('input', { style: { ...S.input, width: 110 }, placeholder: '按人', value: memPerson, onChange: (ev) => setMemPerson(ev.target.value) }),
              h('input', { style: { ...S.input, width: 130 }, type: 'date', value: memFrom, onChange: (ev) => setMemFrom(ev.target.value) }),
              h('input', { style: { ...S.input, width: 130 }, type: 'date', value: memTo, onChange: (ev) => setMemTo(ev.target.value) }),
            ),
            memQuery.trim() ? h('div', { style: { ...S.hint, marginBottom: 6 } }, `高亮命中：${memQuery.trim()}（未命中则不标）`) : null,
            segDetail ? h('div', { style: { ...S.card, marginBottom: 6 }, 'data-memory-seg': '1' }, h('div', { style: { ...S.row } }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '所在片段：' + String(segDetail.ref).slice(0, 30)), h('button', { style: S.ghost, onClick: () => setSegDetail(null) }, '关闭')), segDetail.items.length ? segDetail.items.map((s) => h('div', { key: s.id, style: S.hint }, String(s.start_ref).slice(0, 22) + ' → ' + String(s.end_ref).slice(0, 22))) : h('div', { style: S.hint }, '没有对应片段。')) : null,
            door ? h('div', { style: { ...S.card, marginBottom: 6 }, 'data-doorplate': '1' }, h('div', { style: { ...S.row } }, h('div', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, '门牌：' + door.ref), h('button', { style: S.ghost, onClick: () => setDoor(null) }, '关闭')), door.items.length ? door.items.map((r, i) => h('div', { key: r.id ?? i, style: { ...S.hint, marginTop: 3 } }, String(r.at).slice(11, 16) + ' ' + (r.role === 'assistant' ? '她' : '你') + '：' + String(r.text ?? '').slice(0, 300))) : h('div', { style: S.hint }, '没有找到对应原话。')) : null,
            h('div', { style: { ...S.row, marginBottom: 6 } },
              h('button', { style: memView === 'all' ? S.primary : S.ghost, onClick: () => setMemView('all') }, '全部'),
              h('button', { style: memView === 'temp' ? S.primary : S.ghost, onClick: () => { setMemView('temp'); loadMemTemp(c.id) } }, L('温度', 'Temperature')),
              h('button', { style: S.ghost, onClick: loadMedia }, '相册'),
              h('button', { style: memView === 'quar' ? S.primary : S.ghost, onClick: () => { setMemView('quar'); loadMemQuar(c.id) } }, '隔离区')),
            memView === 'temp' && memTemp ? h('div', { style: S.card },
              h('div', { style: S.hint, marginBottom: 4 }, `热 ${memTemp.hot} / 温 ${memTemp.warm} / 冷 ${memTemp.cold}`),
              (memTemp.coldest ?? []).slice(0, 5).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.gist), h('button', { style: S.ghost, onClick: () => archiveMem(c.id, x.id) }, '归档'))),
              (memTemp.coldest ?? []).length ? null : EmptyState({ title: '没有冷记忆。', inline: true })) : null,
            h('div', { style: S.card }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '给最近一条记忆挂图'), h('div', { style: { ...S.row } }, h('input', { style: { ...S.input, flex: 1 }, placeholder: '图片 URL/路径', value: mediaRef, onChange: (e2) => setMediaRef(e2.target.value) }), h('input', { style: { ...S.input, width: 120 }, placeholder: '描述', value: mediaDesc, onChange: (e2) => setMediaDesc(e2.target.value) }), h('button', { style: S.ghost, onClick: () => attachMediaUi((memData?.items ?? [])[0]?.id ?? '') }, '挂图')), mediaItems.length ? mediaItems.slice(0, 4).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.desc || x.ref))) : EmptyState({ title: '暂无图片。', inline: true })),
            memView === 'quar' ? h('div', { style: S.card },
              h('div', { style: { ...S.row, marginBottom: 4 } },
                h('button', { style: S.ghost, onClick: () => decideQuarBatch('approve') }, '全部放行'),
                h('button', { style: S.ghost, onClick: () => decideQuarBatch('reject') }, '全部忽略')),
              (memQuar ?? []).length ? (memQuar ?? []).map((x) => h('div', { key: x.id, style: { fontSize: 12, marginBottom: 6 } }, h('div', null, x.payload?.text ?? x.payload?.title ?? x.reason), h('button', { style: S.ghost, onClick: () => decideQuar(c.id, x.id, 'approve') }, '放行'), h('button', { style: S.ghost, onClick: () => decideQuar(c.id, x.id, 'reject') }, L('忽略', 'Ignore')))) : h('div', { style: S.hint }, '隔离区是空的。')) : null,
            !memData ? (memLoading ? SkeletonList({ count: 2 }) : EmptyState({ icon: 'memory', title: '还没开始查', hint: '点这里搜索或翻页。', compact: true })) : null,
            memItems.length && memQuery.trim() ? h('div', { style: { ...S.hint, marginBottom: 6 } }, `命中 ${memItems.length} 条，关键词已高亮。`) : null,
            memItems.length
              ? memItems.length > 40
                ? h(VirtualRows, { count: memItems.length, estimatedRowHeight: 92, height: 480, overscan: 4, ariaLabel: '记忆列表', renderRow: (i) => renderMemory(memItems[i]) })
                : memItems.map(renderMemory)
              : memData
                ? EmptyState({
                    icon: 'memory',
                    title: memQuery.trim() ? '没有符合条件的记忆' : '暂无记忆',
                    hint: memQuery.trim() ? '换个关键词，或清空搜索看全部。' : '聊几句，或到「记忆书」里回顾。',
                    action: memQuery.trim() ? h('button', { style: S.ghost, onClick: () => loadCardMemories(c.id, 1, '') }, '清空搜索并重试') : null,
                  })
                : null,
            memData
              ? h(
                  'div',
                  { style: { ...S.row, marginTop: 6 } },
                  h('button', { style: S.ghost, onClick: () => loadCardMemories(c.id, Math.max(1, memData.page - 1), memQuery), disabled: memData.page <= 1 }, '上一页'),
                  h('span', { style: S.hint }, `第 ${memData.page} 页 / 共 ${Math.max(1, Math.ceil(memData.total / memData.size))} 页 · ${memData.total} 条`),
                  h('button', { style: S.ghost, onClick: () => loadCardMemories(c.id, memData.page + 1, memQuery), disabled: memData.page * memData.size >= memData.total }, '下一页'),
                )
              : null,
          )

          const quickList = [
            { icon: 'memory', label: L('记忆', 'Memory'), run: () => selectTab('memory') },
            { icon: 'relation', label: L('关系', 'Relations'), run: () => selectTab('relations') },
            { icon: 'gallery', label: L('相册', 'Album'), run: () => selectTab('album') },
            { icon: 'chart', label: L('成长', 'Growth'), run: () => openMoreTab('growth') },
            { icon: 'spark', label: L('人格', 'Persona'), run: () => openMoreTab('persona') },
            { icon: 'edit', label: L('编辑', 'Edit'), run: () => openEdit(d.card) },
            { icon: 'memory', label: '打印', run: () => printView() },
            { icon: 'memory', label: '导出 JSON', run: () => exportCardJson(d) },
          ]
          const quickAction = (item, index) =>
            h('button', {
              key: 'q' + index,
              style: { ...S.ghost, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px' },
              tabIndex: index === Math.min(quickFocus, quickList.length - 1) ? 0 : -1,
              'data-roving': 'quickbar',
              'data-roving-index': String(index),
              onKeyDown: roveKey('quickbar', index, quickList.length, setQuickFocus),
              onClick: item.run,
            }, h(Icon, { name: item.icon, size: 12, color: C.dim }), item.label)
          const quickBar = h(
            'div',
            { style: S.quickBar, role: 'toolbar', 'aria-label': '快捷操作', 'data-roving-group': 'quickbar' },
            quickList.map(quickAction),
            h('div', { style: { flex: 1 } }),
            sessionId ? h('button', { style: { ...S.linkBtn, fontSize: 10 }, onClick: () => copyText(sessionId, '会话 ID 已复制'), title: '复制最近对话的会话 ID' }, '最近对话') : null,
          )
          const detailTabKeys = ['info', 'explain', 'memory', 'relations', 'interest', 'inner', 'schedule', 'expression', 'more']
          const swipeToTab = (dir) => {
            const i = detailTabKeys.indexOf(cardTab)
            const next = detailTabKeys[Math.max(0, Math.min(detailTabKeys.length - 1, i + dir))]
            if (next !== cardTab) selectTab(next)
          }
          return h(
            'div',
            { className: 'dsh-mind-enter', 'data-card-detail': c.id, 'data-swipe': 'back', ...swipeHandlers(() => { setCardDetail(null); setCardDetailData(null); setMemData(null) }, () => swipeToTab(1)) },
            h(
              'div',
              { style: { ...S.row, marginBottom: 8 } },
              h('button', { style: S.ghost, onClick: () => { setCardDetail(null); setCardDetailData(null); setMemData(null) } }, L('← 返回', '← Back')),
              h('div', { style: { flex: 1 } }),
              h('button', { style: S.linkBtn, onClick: () => openEdit(d.card) }, L('编辑', 'Edit')),
            ),
            h(
              'div',
              { style: { ...S.card, display: 'flex', alignItems: 'center', gap: 10, background: C.bg2 } },
              coverOf(c) ? h('img', { src: coverOf(c), alt: '', 'data-cover-source': mediaSourceOf(c), style: { width: 64, height: 64, objectFit: 'cover', borderRadius: RADIUS.md } }) : null,
              h(Avatar, { card: c, size: 46, radius: RADIUS.lg }),
              h(
                'div',
                { style: { flex: 1, minWidth: 0 } },
                h('div', { style: { ...S.h1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${c.name}${c.bound ? '' : L('（未绑定）', '(unbound)')}`),
                h('div', { style: S.hint }, String(c.oneLine || '暂无一句话简介')),
                h(
                  'div',
                  { style: { ...S.metaRow, marginTop: 3 } },
                  h('span', { style: S.badge(c.bound) }, c.bound ? '已绑定' : '未绑定'),
                  h('span', null, `${c.chars ?? 0} 字`),
                  h('span', null, `记忆 ${d.db.memories ?? 0}`),
                  h('span', null, `关系 ${(d.relations ?? []).length}`),
                ),
              ),
            ),
            quickBar,
            h('div', { style: { ...S.tabs, marginBottom: 8 }, role: 'tablist', 'aria-label': '人物卡详情页签' }, tabBtn('info', L('概览', 'Overview')), tabBtn('memory', L('记忆册', 'Memory')), tabBtn('relations', L('关系', 'Relations')), tabBtn('more', L('更多', 'More'))),
            h('div', { style: { display: 'none' } }, tabBtn('info', L('详情', 'Details'))),
            h('div', { style: { display: (cardTab === 'more' || ['explain','interest','inner','schedule','expression'].includes(cardTab)) ? 'flex' : 'none', gap: 6, marginBottom: 8, flexWrap: 'wrap' }, role: 'tablist', 'aria-label': '更多子页签' },
              h('button', { style: S.tab(moreTab === 'persona'), onClick: () => openMoreTab('persona') }, L('人格', 'Persona')),
              h('button', { style: S.tab(cardTab === 'explain'), onClick: () => setCardTab('explain') }, L('解释', 'Explain')), h('button', { style: S.tab(cardTab === 'interest'), onClick: () => setCardTab('interest') }, L('兴趣', 'Interests')), h('button', { style: S.tab(cardTab === 'inner'), onClick: () => setCardTab('inner') }, L('内心', 'Inner')), h('button', { style: S.tab(cardTab === 'schedule'), onClick: () => setCardTab('schedule') }, L('日程', 'Schedule')), h('button', { style: S.tab(cardTab === 'expression'), onClick: () => setCardTab('expression') }, L('表达', 'Voice')),
              h('button', { style: S.tab(moreTab === 'growth'), onClick: () => openMoreTab('growth') }, L('成长状态', 'Growth')),
              h('button', { style: S.tab(moreTab === 'learn'), onClick: () => openMoreTab('learn') }, L('学习', 'Learning')),
              h('button', { style: S.tab(moreTab === 'outing'), onClick: () => openMoreTab('outing') }, L('外出', 'Outing')), h('button', { style: S.tab(moreTab === 'settings'), onClick: () => openMoreTab('settings') }, L('设置', 'Settings'))),
            cardTab === 'album' ? albumPanel : cardTab === 'explain' ? replyExplainPanel : cardTab === 'memory' ? memoryTab : cardTab === 'relations' ? relPanel : cardTab === 'interest' ? interestPanel : cardTab === 'inner' ? innerPanel : cardTab === 'schedule' ? schedulePanel : cardTab === 'expression' ? expressionPanel : cardTab === 'more' ? h('div', null,
              moreTab === 'persona' ? personaTab : moreTab === 'growth' ? growthTab : moreTab === 'learn' ? learnPanel : moreTab === 'settings' ? settingsTab : outingPanel,
              h('div', { style: { ...S.card, marginTop: 8 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '版本历史'), h('button', { style: S.ghost, onClick: () => loadVersions(c.id) }, '加载版本'), versions.length ? versions.slice(0, 5).map((v) => h('div', { key: v.file, style: S.row }, h('span', { style: S.hint }, String(v.at).slice(0, 16).replace('T', ' ')), h('button', { style: S.ghost, onClick: () => rollbackVersionUi(c.id, v.file) }, L('回滚', 'Rollback')))) : EmptyState({ title: '暂无保存过旧版本。', inline: true }))
            ) : h('div', null, infoTab, tokenTab, presencePanel),
          )
        }

        const kv2 = (k, v) => h('div', { style: { ...S.card, padding: '6px 10px' } }, h('div', { style: S.kv }, h('span', null, k), h('span', { style: { color: C.dim } }, String(v))))

      const listView = () => {
        const q = listQ.trim().toLowerCase()
        const filtered = cards.filter((c) => {
          if (q) {
            const hay = `${String(c.name ?? '')} ${String(c.oneLine ?? '')} ${String(c.id ?? '')}`.toLowerCase()
            if (!hay.includes(q)) return false
          }
          if (listFilter === 'bound') return Boolean(c.bound)
          if (listFilter === 'free') return !c.bound && !pending[c.id]
          if (listFilter === 'pending') return Boolean(pending[c.id])
          return true
        })
        const sorted = [...filtered]
        if (listSort === 'name') sorted.sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'zh-Hans-CN'))
        else if (listSort === 'chars') sorted.sort((a, b) => (Number(b.chars) || 0) - (Number(a.chars) || 0))
        else if (listSort === 'memory') sorted.sort((a, b) => (Number(cardStats[b.id]?.memoryCount) || 0) - (Number(cardStats[a.id]?.memoryCount) || 0))
        else if (listSort === 'recent') sorted.sort((a, b) => String(cardStats[b.id]?.lastActivityAt ?? '').localeCompare(String(cardStats[a.id]?.lastActivityAt ?? '')))

        const activeCardIndex = Math.min(rovingCard, Math.max(0, sorted.length - 1))
        const renderCard = (c, cardIndex = 0) =>
          h(
            'div',
            { key: c.id, className: 'dsh-mind-card', 'data-card-id': c.id, 'data-compact': narrow ? '1' : undefined, 'data-roving': 'cards', 'data-roving-index': String(cardIndex), tabIndex: cardIndex === activeCardIndex ? 0 : -1, onKeyDown: roveKey('cards', cardIndex, sorted.length, setRovingCard), style: { ...S.card, padding: narrow ? '8px 9px' : S.card.padding }, ...swipeHandlers(() => { if (!busy) openCardDetail(c.id) }) },
            narrow ? null : coverOf(c)
              ? h('img', { src: coverOf(c), alt: '', 'data-cover-source': mediaSourceOf(c), style: { width: '100%', height: 120, objectFit: 'cover', borderRadius: RADIUS.md, marginBottom: SPACE.sm } })
              : null,
            h(
              'div',
              { style: { display: 'flex', gap: 10, alignItems: 'flex-start' } },
              h(Avatar, { card: c, size: 36, radius: RADIUS.md }),
              h(
                'div',
                { style: { flex: 1, minWidth: 0 } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                  h('div', { style: { fontSize: TYPE.md, fontWeight: 650, lineHeight: TOKENS.line.tight } }, c.name),
                  h('span', { style: S.badge(c.bound) }, c.bound ? '已绑定' : '可选'),
                  pending[c.id] ? h('span', { style: { ...S.badge(false), color: C.warn } }, L('待删', 'Pending delete')) : null,
                  c.bound && c.boundAt
                    ? h(
                        'span',
                        { style: { fontSize: 10, color: C.faint } },
                        (() => {
                          const d = new Date(c.boundAt)
                          return isNaN(d.getTime()) ? '' : `绑定于 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
                        })(),
                      )
                    : null,
                ),
                c.oneLine && !narrow
                  ? h('div', { style: { fontSize: TYPE.xs, color: C.dim, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 240 } }, c.oneLine)
                  : narrow ? null : EmptyState({ title: '暂无一句话简介', inline: true }),
                h(
                  'div',
                  { style: { ...S.metaRow, marginTop: 3 } },
                  h('span', null, `${c.chars} 字`),
                  (() => {
                    const st = cardStats[c.id]
                    if (!st) return null
                    const n = st.memoryCount < 0 ? '读不到' : `${st.memoryCount} 条`
                    return h('span', null, `记忆 ${n} · 最后活动 ${agoOf(st.lastActivityAt)}`)
                  })(),
                  c.detachedSession && !c.bound ? h('span', null, '已解绑') : null,
                ),
              ),
            ),
            h(
              'div',
              { className: 'dsh-mind-card-actions', style: { ...S.row, flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: SPACE.sm } },
              h('button', { key: 'd', style: S.linkBtn, onClick: () => openCardDetail(c.id), disabled: busy }, L('详情', 'Details')),
              h('button', { key: 'e', style: S.linkBtn, onClick: () => openEdit(c), disabled: busy }, L('编辑', 'Edit')),
              h('button', { key: 'g', style: S.linkBtn, onClick: () => openWizard(c), disabled: busy }, L('用向导编辑', 'Edit with guide')),
              c.bound ? h('button', { key: 'r', style: S.linkBtn, onClick: () => doRelease(c), disabled: busy }, L('解绑', 'Unbind')) : null,
              pending[c.id] ? h('button', { key: 'cd', style: S.linkBtn, onClick: () => doCancelDelete(c), disabled: busy }, L('取消删除', 'Cancel delete')) : null,
              confirmId === c.id
                ? h('button', { key: 'del', style: S.dangerBtn, onClick: () => doDelete(c), disabled: busy }, L('确认删除', 'Confirm delete'))
                : h(
                    'button',
                    {
                      key: 'ask-del',
                      style: S.linkBtn,
                      onClick: () =>
                        askConfirm(
                          '删除人物卡',
                          (() => {
                            const n = cardStats[c.id]?.memoryCount
                            return L('确定删除「', 'Delete "') + c.name + '」？' + (Number(n) >= 0 ? '她记得的 ' + n + ' 条记忆和' : '聊天与记忆') + '会一起删除，不可恢复。'
                          })(),
                          () => doDelete(c),
                          {
                            okLabel: '确认删除',
                            diff: [
                              { label: '记忆', before: `${(cardStats[c.id]?.memoryCount ?? 0) < 0 ? '读不到' : (cardStats[c.id]?.memoryCount ?? 0) + ' 条'}`, after: '0 条（不可恢复）' },
                              { label: '人物卡', before: c.name, after: '已删除' },
                            ],
                          },
                        ),
                      disabled: busy || c.bound,
                      title: c.bound ? '已绑定的卡不能删，先解绑' : '删除这张卡',
                    },
                    L('删除', 'Delete'),
                  ),
            ),
            c.bound
              ? h('div', { className: 'dsh-mind-card-note', style: { ...S.hint, marginTop: 4 } }, L('已绑定到某个会话；删不了，只能先解绑。', 'Bound to a session; unbind before deleting.'))
              : c.detachedSession
                ? h(
                    'div',
                    { style: { ...S.hint, marginTop: 4, display: 'flex', alignItems: 'center', gap: 8 } },
                    L('已解绑：这个窗口不会再自动领回它。', 'Unbound: this window will not reclaim it.'),
                    h('button', { style: S.linkBtn, onClick: () => doAttach(c), disabled: busy }, L('允许重新领回', 'Allow reclaim')),
                  )
                : null,
          )

        return h(
          'div',
          null,
          !onboarded
            ? h('div', { style: { ...S.card, marginBottom: 8, background: C.bg2 }, 'data-guide-banner': '1' },
                h('div', { style: { ...S.h2, marginBottom: 4 } }, '第一次用？三步开始'),
                h('div', { style: S.hint }, '1. 建一张人物卡（或从模板开始）'),
                h('div', { style: S.hint }, '2. 在会话里选中她，开始聊'),
                h('div', { style: S.hint }, '3. 隔天回来，看她的记忆和成长'),
                h('div', { style: { ...S.row, marginTop: 6, flexWrap: 'wrap' } },
                  h('button', { style: S.primary, onClick: openWizard }, '用向导开始'),
                  h('button', { style: S.ghost, onClick: () => { setGuideOpen(true); setGuideStep(1) } }, '开始 4 步引导'),
                  h('button', { style: S.ghost, onClick: () => { try { localStorage.setItem('dsh-mind.onboarded', '1') } catch { /* ignore */ } setOnboarded(true) } }, '知道了')))
            : null,
          personaMode && cards.length && !listQ.trim() && listFilter === 'all'
            ? h('div', { style: { ...S.card, marginBottom: 10, background: C.bg2 }, 'data-persona-home': '1' },
                h('div', { style: { fontSize: 12, fontWeight: 650, marginBottom: 4 } }, '人物首页'),
                h('div', { style: S.hint }, cards.find((x) => x.bound) ? '当前窗口已绑定：' + cards.find((x) => x.bound).name : '当前没有绑定人物；先选一张卡进入详情。'),
                h('div', { style: { ...S.row, marginTop: 6, flexWrap: 'wrap' } },
                  cards.slice(0, 6).map((x) => h('button', { key: x.id, style: S.ghost, onClick: () => openCardDetail(x.id) }, x.name)),
                  h('button', { style: S.ghost, onClick: () => setTab('rooms') }, '房间'),
                  h('button', { style: S.ghost, onClick: () => setPersonaMode(false) }, '管理模式')))
            : null,
          guideOpen
            ? h('div', { style: { ...S.card, marginBottom: 8, borderColor: C.accent }, 'data-guide': 'steps' },
                h('div', { style: { ...S.row } },
                  h('div', { style: { ...S.h2, flex: 1 } }, `首次使用引导 · 第 ${guideStep} / 4 步`),
                  h('button', { style: S.linkBtn, onClick: () => { setGuideOpen(false); setGuideDone(true); try { localStorage.setItem('dsh-mind.guide.v42', '1') } catch { /* ignore */ } } }, '跳过')),
                h('div', { style: { ...S.row, gap: 4, margin: '6px 0' } },
                  [1, 2, 3, 4].map((n) => h('span', { key: n, 'aria-hidden': 'true', style: { width: 22, height: 5, borderRadius: 3, background: guideStep >= n ? C.accent : C.bg3 } })),
                  h('span', { style: { ...S.hint, marginLeft: 6 } }, ['认识面板', '建一张卡', '绑定会话', '隐私与数据'][guideStep - 1])),
                guideStep === 1
                  ? h('div', null, h('div', { style: S.hint }, '左侧「心智中心」是唯一入口；「高级」里才有运行状态、体检、数据、插件、导入、首启。'), h('div', { style: { ...S.row, marginTop: 6 } }, h('button', { style: S.ghost, onClick: () => { setAdvanced((v) => !v) } }, '展开/收起高级页签')))
                  : guideStep === 2
                    ? h('div', null, h('div', { style: S.hint }, '向导会用模板帮你补齐身份、说话方式与规则；也可以直接「新建」手填。'), h('div', { style: { ...S.row, marginTop: 6 } }, h('button', { style: S.primary, onClick: openWizard }, '打开向导'), h('button', { style: S.ghost, onClick: openCreate }, '手填新建')))
                    : guideStep === 3
                      ? h('div', null, h('div', { style: S.hint }, '在聊天窗口选中一张卡后，它会绑定到那个会话；一个窗口只绑一张卡。房间模式可把多张已绑定的卡拉到一起。'), h('div', { style: { ...S.row, marginTop: 6 } }, h('button', { style: S.ghost, onClick: () => setTab('rooms') }, '去看房间模式')))
                      : h('div', null, h('div', { style: S.hint }, '备份/诊断包都不含记忆正文、Cookie、KEK；参数页可导出设置；隐私报告在卡详情的「概览」里。'), h('div', { style: { ...S.row, marginTop: 6 } }, h('button', { style: S.ghost, onClick: () => { setAdvanced(true); setTab('data') } }, '去数据页'), h('button', { style: S.ghost, onClick: () => setTab('params') }, '去参数页'))),
                h('div', { style: { ...S.row, marginTop: 8 } },
                  h('button', { style: S.ghost, disabled: guideStep <= 1, onClick: () => setGuideStep((s) => Math.max(1, s - 1)) }, '上一步'),
                  h('div', { style: { flex: 1 } }),
                  guideStep < 4
                    ? h('button', { style: S.primary, onClick: () => setGuideStep((s) => Math.min(4, s + 1)) }, '下一步')
                    : h('button', { style: S.primary, onClick: () => { setGuideOpen(false); setGuideDone(true); setOnboarded(true); try { localStorage.setItem('dsh-mind.guide.v42', '1'); localStorage.setItem('dsh-mind.onboarded', '1') } catch { /* ignore */ } setNotice('引导完成，可随时按 ? 看快捷键与术语') } }, '完成引导')))
            : null,
          h('details', { style: { ...S.card, marginBottom: 8 } },
            h('summary', { style: { ...S.h2, cursor: 'pointer' } }, '这张卡怎么用？'),
            h('div', { style: S.hint }, '详情：看她是谁、记得什么、最近怎么变。'),
            h('div', { style: S.hint }, '编辑：改人设与规则；用向导编辑：一步步改。'),
            h('div', { style: S.hint }, '外出：让她去贴吧看帖、写回复（默认只存草稿）。'),
            h('div', { style: S.hint }, '绑定：一个窗口一张卡；解绑后才能删。'),
            h('div', { style: { ...S.hint, marginTop: 4 } }, '记忆温度：热=最近常想起，冷=很久没提；隔离=来源可疑，先不用；L-Sem=她自己的分层记忆。')),
          h('div', { style: { ...S.card, marginBottom: 10, borderColor: C.accent }, 'data-quick-create': '1' },
            h('div', { style: { ...S.h2, marginBottom: 3 } }, '快速新建'),
            h('div', { style: S.hint }, '只填名字也能开始；一句话描述可后补。完整设定再用「向导」。'),
            h('div', { style: { ...S.row, gap: 4, marginTop: 6, flexWrap: 'wrap' } },
              h('input', { style: { ...S.input, flex: '1 1 160px' }, value: quickName, onChange: (e) => setQuickName(e.target.value), placeholder: '名字，例如 小澄', 'data-quick-field': 'name' }),
              h('input', { style: { ...S.input, flex: '2 1 240px' }, value: quickOne, onChange: (e) => setQuickOne(e.target.value), placeholder: '一句话，例如 话少，句短，只说自己确定的事', 'data-quick-field': 'one_line' }),
              h('button', { style: S.primary, disabled: quickBusy || !quickName.trim(), onClick: quickCreate }, quickBusy ? '创建中…' : '创建')),
            h('div', { style: { ...S.hint, marginTop: 3 } }, '想控制语气、规则、世界和关系？用下面的「向导」。')),
          h(
            'div',
            { style: { ...S.row, marginBottom: 10 } },
            h('div', { style: { fontSize: TYPE.sm, color: C.dim, display: 'flex', alignItems: 'center', gap: 6 } }, stats ? `共 ${stats.total} 张 · 可用 ${stats.free} · 已绑定 ${stats.bound}` : SkeletonRow({ height: 10, width: 150 })),
            h('div', { style: { flex: 1 } }),
            h('button', { style: S.primary, onClick: openCreate, disabled: busy }, L('新建', 'New')),
            h('button', { style: S.ghost, onClick: openWizard, disabled: busy }, L('向导', 'Guide')),
          ),
          h(
            'div',
            { style: S.toolbar, role: 'group', 'aria-label': '卡列表筛选与排序' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 150 } },
              h(Icon, { name: 'filter', size: 13, color: C.faint }),
              h('input', { style: { ...S.input, flex: 1 }, placeholder: '筛选卡名…', value: listQ, onChange: (ev) => { setListQ(ev.target.value); setListLimit(24) }, 'aria-label': '筛选卡名' })),
            h('select', { style: { ...S.input, width: 92 }, 'aria-label': '筛选', value: listFilter, onChange: (ev) => { setListFilter(ev.target.value); setListLimit(24) } },
              h('option', { value: 'all' }, '全部'),
              h('option', { value: 'bound' }, '已绑定'),
              h('option', { value: 'free' }, '未绑定'),
              h('option', { value: 'pending' }, '已标记删除')),
            h('select', { style: { ...S.input, width: 104 }, 'aria-label': '排序', value: listSort, onChange: (ev) => { setListSort(ev.target.value); setListLimit(24) } },
              h('option', { value: 'default' }, '默认顺序'),
              h('option', { value: 'recent' }, '最近活动'),
              h('option', { value: 'name' }, '按名字'),
              h('option', { value: 'memory' }, '按记忆数'),
              h('option', { value: 'chars' }, '按字数')),
            h('span', { style: S.hint }, `${sorted.length}/${cards.length} 张`),
          ),
          Object.keys(pending).length > 0
            ? h(
                'div',
                { style: { ...S.card, marginTop: 8, background: C.bg2 } },
                h(
                  'div',
                  { style: { ...S.h2, marginBottom: 4 } },
                  `待删除：${Object.keys(pending).length} 张`,
                  h(Info, { text: '删除时目录可能被占用（Windows EBUSY），所以先标记；这里可以立即清理，或取消标记。' }),
                ),
                h(
                  'div',
                  { style: S.row },
                  h('button', { style: S.dangerBtn, onClick: doPurge, disabled: busy }, '立即清理'),
                  listNote ? h('span', { style: { fontSize: 11, color: C.dim } }, listNote) : null,
                ),
              )
            : null,
          recentCards.length
            ? h(
                'div',
                { style: { ...S.card, background: C.bg2 } },
                h('div', { style: S.sectionTitle }, h(Icon, { name: 'clock', size: 12, color: C.faint }), '最近访问',
                  h('div', { style: { flex: 1 } }),
                  h('button', { style: { ...S.linkBtn, fontSize: 10 }, onClick: () => { setRecentCards([]); try { localStorage.removeItem('dsh-mind.recentCards') } catch { /* ignore */ } } }, '清空')),
                h('div', { style: { ...S.row, flexWrap: 'wrap', gap: 6 } },
                  recentCards.map((id) => {
                    const rc = cards.find((x) => x.id === id)
                    if (!rc) return null
                    return h('button', { key: id, style: { ...S.ghost, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 8px 2px 2px' }, onClick: () => openCardDetail(id), title: '最近访问' },
                      h(Avatar, { card: rc, size: 18, radius: 9 }),
                      rc.name)
                  })),
              )
            : null,
          cards.length === 0 && !stats
            ? h('div', { 'data-loading-cards': '1' }, SkeletonList({ count: 3 }))
            : cards.length === 0
            ? EmptyState({
                icon: 'cards',
                title: '暂无人物卡',
                hint: '先建一张，再在会话里选中她开始聊。',
                action: h('button', { style: S.primary, onClick: openWizard, disabled: busy }, '用向导建第一张'),
              })
            : sorted.length === 0
              ? EmptyState({
                  icon: 'search',
                  title: '没有符合条件的卡',
                  hint: '换个关键词或把筛选改回「全部」。',
                  action: h('button', { style: S.ghost, onClick: () => { setListQ(''); setListFilter('all'); setListSort('default') } }, '清空筛选'),
                })
              : sorted.length > 30
                ? h(VirtualRows, { count: sorted.length, estimatedRowHeight: 112, height: 520, overscan: 4, ariaLabel: '人物卡列表', renderRow: (i) => renderCard(sorted[i], i) })
                : sorted.length > listLimit
                  ? h('div', { 'data-lazy': 'list' },
                      sorted.slice(0, listLimit).map((c, i) => renderCard(c, i)),
                      h('div', { style: { ...S.row, justifyContent: 'center', marginTop: 8 } },
                        h('button', { style: S.ghost, onClick: () => setListLimit((n) => n + 24) }, `显示更多（还剩 ${sorted.length - listLimit} 张）`)))
                  : sorted.map((c, i) => renderCard(c, i)),
          notice ? h('div', { style: { fontSize: 12, color: C.dim, marginTop: 8 } }, notice) : null,
          h(
            'div',
            { style: { ...S.hint, marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.border}` } },
            L('一张卡只能绑一个聊天窗口；被领走后会从 DSH 的模式列表里消失。', 'One card can bind to one chat window; once claimed it disappears from the DSH mode list.'),
          ),
        )
      }

      // ── 查记忆（§9.2 落选原因可见）──────────────────────
      const submitRecall = async () => {
        setRqBusy(true)
        setRqResult(null)
        setRqError(null)
        try {
          const q = rqQuery.trim()
          if (!q) throw new Error('请输入查询内容')
          const r = await call('api/dsh-mind/recall', { query: q, cardId: rqCardId || undefined })
          if (!r.ok) throw new Error(r.error?.message ?? r.error?.reason_code ?? '查询失败')
          setRqResult(r)
        } catch (e) {
          setRqError(String(e.message ?? e))
        } finally {
          setRqBusy(false)
        }
      }

      const recallView = () =>
        h(
          'div',
          null,
          h(
            'div',
            { style: S.field },
            h(
              'span',
              { style: S.label },
              '查一句，看她会想起什么',
              h(Info, {
                text: '这是只读的：不会记进访问日志，也不影响她自己的召回。落选条目会给出人话原因（§9.2）。',
              }),
            ),
            h('input', {
              style: S.input,
              value: rqQuery,
              placeholder: '例如：樱花 绕远路',
              onChange: (e) => setRqQuery(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter') submitRecall()
              },
            }),
          ),
          h(
            'div',
            { style: { ...S.field, marginTop: 8 } },
            h('span', { style: S.label }, '查哪张卡'),
            h(
              'select',
              { style: S.input, value: rqCardId, onChange: (e) => setRqCardId(e.target.value) },
              h('option', { value: '' }, L('默认记忆', 'Default memory')),
              ...cards.map((c) => h('option', { key: c.id, value: c.id }, `人物卡：${c.name}`)),
            ),
          ),
          h('button', { style: { ...S.primary, opacity: rqBusy ? 0.6 : 1 }, disabled: rqBusy, onClick: submitRecall }, rqBusy ? '查询中…' : '查询'),
          rqError ? h('div', { style: { ...S.error, marginTop: 10 } }, rqError) : null,
          rqResult
            ? h(
                'div',
                { style: { marginTop: 12 } },
                h(
                  'div',
                  { style: { ...S.card, background: C.bg2 } },
                  kv('查询范围', rqResult.card ? `人物卡：${rqResult.card.name}` : L('默认记忆', 'Default memory')),
                  kv('门槛', rqResult.summary?.threshold ?? '—'),
                  kv('候选 / 合格', `${rqResult.summary?.candidates ?? 0} / ${rqResult.summary?.eligible ?? 0}`),
                  kv('名额', rqResult.summary?.quota ?? 0),
                  kv('最高 C', rqResult.summary?.maxC ?? 0),
                  kv('意图门', rqResult.summary?.gated ?? '—', 'chitchat 表示这句被判成闲聊，不检索。'),
                ),
                h(
                  'div',
                  { style: { ...S.card, marginTop: 8 } },
                  h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, `命中 ${(rqResult.hits ?? []).length} 条`),
                  (rqResult.hits ?? []).length === 0
                    ? h('div', { style: { fontSize: 11, color: C.faint } }, '没有命中。')
                    : (rqResult.hits ?? []).map((h2, i) =>
                        h(
                          'div',
                          { key: i, style: { padding: '4px 0', borderBottom: `1px dashed ${C.border}` } },
                          h('div', { style: { fontSize: 12 } }, h2.gist ?? h2.id, h2.weak ? h('span', { style: { color: C.faint, marginLeft: 6 } }, '（不太确定）') : null),
                          h(
                            'div',
                            { style: { fontSize: 10, color: C.faint } },
                            `P=${h2.P} C=${h2.C} A=${h2.A} I=${h2.I}`,
                            h2.fade?.tier
                              ? h(
                                  'span',
                                  { style: { marginLeft: 6 } },
                                  h2.fade.tier === 'detail'
                                    ? '细节'
                                    : h2.fade.tier === 'gist'
                                      ? '只剩摘要'
                                      : '细节模糊了',
                                )
                              : null,
                          ),
                        ),
                      ),
                ),
                h(
                  'div',
                  { style: { ...S.card, marginTop: 8 } },
                  h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, `落选 ${(rqResult.rejects ?? []).length} 条`),
                  (rqResult.rejects ?? []).length === 0
                    ? h('div', { style: { fontSize: 11, color: C.faint } }, '没有落选的候选。')
                    : (rqResult.rejects ?? []).map((x, i) =>
                        h(
                          'div',
                          { key: i, style: { padding: '4px 0', borderBottom: `1px dashed ${C.border}` } },
                          h('div', { style: { fontSize: 12 } }, x.gist ?? x.id ?? '（无摘要）'),
                          h('div', { style: { fontSize: 10, color: C.dim } }, `${x.human}（${x.reason}）`),
                        ),
                      ),
                ),
              )
            : null,
        )

      // ── 首启（§8.1）──────────────────────────────────────
      const submitOnboard = async () => {
        setObBusy(true)
        setObResult(null)
        setObError(null)
        try {
          const r = await call('api/dsh-mind/onboard', { name: obName.trim(), address: obAddr.trim() })
          if (!r.ok) throw new Error(r.error?.message ?? r.error?.reason_code ?? L('保存失败', 'Save failed'))
          setObResult(r.data)
        } catch (e) {
          setObError(String(e.message ?? e))
        } finally {
          setObBusy(false)
        }
      }

      const submitRemember = async () => {
        setRtBusy(true)
        setRtReceipt(null)
        setRtError(null)
        try {
          const r = await call('api/dsh-mind/remember', { text: rtText.trim() })
          if (!r.ok) throw new Error(r.error?.message ?? r.error?.reason_code ?? '没记住')
          setRtReceipt(r.receipt)
          setRtText('')
        } catch (e) {
          setRtError(String(e.message ?? e))
        } finally {
          setRtBusy(false)
        }
      }

      const onboardView = () =>
        h(
          'div',
          null,
          h(
            'div',
            { style: { ...S.card, background: C.bg2, marginBottom: 12 } },
            h(
              'div',
              { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } },
              '首启三件事',
              h(Info, {
                text: '起名与称呼只写用户配置和审计事件，不会冒充她自己的话。导入只写起点材料。三件事都可以之后再改。',
              }),
            ),
            h('div', { style: { fontSize: 11, color: C.faint, lineHeight: 1.7 } }, '1. 给她起个名字　2. 定她怎么称呼你　3. 可选：导入起点材料'),
          ),
          h(
            'div',
            { style: S.grid2 },
            h('div', { style: S.field }, h('span', { style: S.label }, L('她的名字', 'Her name')), h('input', { style: S.input, value: obName, placeholder: '小澄', onChange: (e) => setObName(e.target.value) })),
            h('div', { style: S.field }, h('span', { style: S.label }, L('她怎么称呼你', 'What she calls you')), h('input', { style: S.input, value: obAddr, placeholder: L('你', 'You'), onChange: (e) => setObAddr(e.target.value) })),
          ),
          h('button', { style: { ...S.primary, opacity: obBusy ? 0.6 : 1 }, disabled: obBusy, onClick: submitOnboard }, obBusy ? L('保存中…', 'Saving…') : '保存名字与称呼'),
          obError ? h('div', { style: { ...S.error, marginTop: 10 } }, obError) : null,
          obResult
            ? h(
                'div',
                { style: { ...S.card, marginTop: 12 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, L('已保存', 'Saved')),
                kv(L('她的名字', 'Her name'), obResult.name ?? '—'),
                kv('称呼你', obResult.address ?? '—'),
                kv('时间', String(obResult.setAt ?? '').replace('T', ' ').slice(0, 19)),
                kv('写入者', obResult.writtenBy ?? 'user', '写的是用户配置，不是她自己的话。'),
              )
            : null,
          h(
            'div',
            { style: { ...S.card, marginTop: 12 } },
            h(
              'div',
              { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } },
              '对她说一句',
              h(Info, { text: '这是闭环①的终点：写成功才回执，回执里的原话片段来自真实写入结果；写入失败不会出现回执。' }),
            ),
            h('input', {
              style: { ...S.input, marginBottom: 8 },
              value: rtText,
              placeholder: '例如：我叫小澄，请多指教',
              onChange: (e) => setRtText(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter') submitRemember()
              },
            }),
            h('button', { style: { ...S.ghost, opacity: rtBusy ? 0.6 : 1 }, disabled: rtBusy, onClick: submitRemember }, rtBusy ? '写入中…' : '让她记住'),
            rtError ? h('div', { style: { ...S.error, marginTop: 8 } }, rtError) : null,
            rtReceipt
              ? h(
                  'div',
                  { style: { ...S.card, marginTop: 8, background: C.bg2 } },
                  h('div', { style: { fontSize: 13, fontWeight: 600, lineHeight: 1.7 } }, rtReceipt.sentence),
                  rtReceipt.first ? h('div', { style: { fontSize: 10, color: C.faint, marginTop: 2 } }, '这是她第一次记住东西。') : null,
                )
              : null,
          ),
          h(
            'div',
            { style: { ...S.card, marginTop: 12 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, L('下一步', 'Next')),
            h('div', { style: { ...S.hint, marginBottom: 8 } }, '可选：导入起点材料（交接单或旧聊天记录）。没有起点时才能导入。'),
            h('button', { style: S.ghost, onClick: () => setTab('import') }, '去导入'),
          ),
          h(
            'div',
            { style: { ...S.hint, marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.border}` } },
            '第一句回执会在你第一次让她记住东西时出现，形如「我记住了：<原话片段>（<时间>）」。那是可核对的，来自真实写入。',
          ),
        )

      // ── 导入（§8）────────────────────────────────────────
      const IMP_LIMIT = 2000
      const submitImport = async (preview = false) => {
        setImpBusy(true)
        setImpResult(null)
        setImpError(null)
        try {
          const r = await call('api/dsh-mind/import', {
            mode: impMode,
            text: impText,
            preview,
            localFallback: impLocalFallback,
            acknowledgeExternal: impAck,
            cardId: impCardId || undefined,
          })
          if (!r.ok) {
            setImpError(r.error?.message ?? r.error?.reason_code ?? '导入失败')
            if (r.data) setImpResult(r.data)
            return
          }
          setImpResult(r.data)
        } catch (e) {
          setImpError(String(e.message ?? e))
        } finally {
          setImpBusy(false)
        }
      }

      const importView = () => {
        const chars = [...impText].length
        const overflow = impMode === 'A' && chars > IMP_LIMIT
        const modeBtn = (m, label, tip) =>
          h(
            'span',
            {
              role: 'button',
              tabIndex: 0,
              onClick: () => setImpMode(m),
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '3px 8px',
                borderRadius: 6,
                cursor: 'pointer',
                fontSize: 12,
                border: `1px solid ${impMode === m ? C.border : 'transparent'}`,
                background: impMode === m ? C.bg : 'transparent',
                color: impMode === m ? C.text : C.dim,
              },
            },
            h('span', { 'aria-hidden': true }, impMode === m ? '●' : '○'),
            label,
            tip ? h(Info, { text: tip }) : null,
          )
        return h(
          'div',
          null,
          h(
            'div',
            { style: S.field },
            h('span', { style: S.label }, '导入到'),
            h(
              'select',
              { style: S.input, value: impCardId, onChange: (e) => setImpCardId(e.target.value) },
              h('option', { value: '' }, L('默认记忆', 'Default memory')),
              ...cards.map((c) => h('option', { key: c.id, value: c.id }, `人物卡：${c.name}`)),
            ),
          ),
          h(
            'div',
            { style: { ...S.label, marginBottom: 6 } },
            L('模式', 'Mode'),
            h(Info, {
              text: 'A 交接单：已整理好的文本，超过 2000 字符整份拒收。B1 全量：本地规则抽取，不联网。B2 模型蒸馏：必须确认内容会外发。',
            }),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 4, marginBottom: 10, flexWrap: 'wrap' } },
            modeBtn('A', 'A 交接单', '已整理好的文本，校验结构与长度'),
            modeBtn('B1', 'B1 本地抽取', '本地规则抽取称呼/口癖/喜好，不联网'),
            modeBtn('B2', 'B2 模型蒸馏', '内容会发送给模型，必须显式确认'),
          ),
          h(
            'div',
            { style: S.field },
            h(
              'span',
              { style: S.label },
              `内容（${chars}${impMode === 'A' ? ` / ${IMP_LIMIT}` : ''} 字符）`,
              overflow ? h('span', { style: { color: C.danger, marginLeft: 6 } }, '超过上限，会被整份拒收') : null,
            ),
            h('textarea', {
              style: { ...S.input, minHeight: 120, resize: 'vertical' },
              value: impText,
              placeholder: impMode === 'A' ? '把整理好的交接单贴在这里' : '把聊天记录贴在这里',
              onChange: (e) => setImpText(e.target.value),
            }),
          ),
          impMode === 'B2'
            ? h(
                'label',
                { style: { ...S.hint, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 } },
                h('input', { type: 'checkbox', checked: impAck, onChange: (e) => setImpAck(e.target.checked) }),
                '我确认：这段内容会发送给模型做蒸馏',
              )
            : null,
          impMode === 'B2'
            ? h(
                'label',
                { style: { ...S.hint, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 } },
                h('input', { type: 'checkbox', checked: impLocalFallback, onChange: (e) => setImpLocalFallback(e.target.checked) }),
                '没有蒸馏器时，用本地规则近似（不是模型蒸馏，结果质量不同）',
              )
            : null,
          h(
            'div',
            { style: S.row },
            h('button', { style: { ...S.primary, opacity: impBusy ? 0.6 : 1 }, disabled: impBusy, onClick: () => submitImport(false) }, impBusy ? '导入中…' : '开始导入'),
            h('button', { style: { ...S.ghost, opacity: impBusy ? 0.6 : 1 }, disabled: impBusy, onClick: () => submitImport(true) }, '只看预览'),
          ),
          impError ? h('div', { style: { ...S.error, marginTop: 10 } }, impError) : null,
          impResult
            ? h(
                'div',
                { style: { ...S.card, marginTop: 12 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, impResult.preview ? '导入预览（未落盘）' : '导入报告'),
                kv(L('模式', 'Mode'), impResult.mode ?? '—'),
                impResult.distillation
                  ? kv(
                      '抽取方式',
                      impResult.distillation.isModelDistillation ? '模型蒸馏' : '本地规则近似（不是蒸馏）',
                      impResult.distillation.note,
                    )
                  : null,
                kv('读入 / 跳过', `${impResult.read ?? 0} / ${impResult.skipped ?? 0}`),
                kv('成为种子', (impResult.seeds ?? []).length),
                kv('判断候选', (impResult.candidates ?? []).length),
                kv(
                  '丢弃分布',
                  `无引用 ${impResult.discarded?.no_quote ?? 0} / 太短 ${impResult.discarded?.too_short ?? 0} / 重复 ${impResult.discarded?.duplicate ?? 0} / 疑似隐私 ${impResult.discarded?.suspected_private ?? 0}`,
                ),
                kv(
                  '未迁移',
                  `天数 ${impResult.notMigrated?.days ?? 0} / 疤 ${impResult.notMigrated?.scars ?? 0} / 拒绝 ${impResult.notMigrated?.refusals ?? 0} / 日记 ${impResult.notMigrated?.diary ?? 0}`,
                ),
                (impResult.seeds ?? []).length
                  ? h(
                      'div',
                      { style: { marginTop: 8 } },
                      h('div', { style: { ...S.label, marginBottom: 4 } }, '种子片段'),
                      ...(impResult.seeds ?? []).slice(0, 20).map((s, i) =>
                        h('div', { key: i, style: { fontSize: 11, color: C.dim, lineHeight: 1.6 } }, `#${s.position ?? i + 1} ${s.text}`),
                      ),
                    )
                  : null,
              )
            : null,
          h(
            'div',
            { style: { ...S.hint, marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.border}` } },
            '导入只在尚未有起点时生效；已有起点会被拒绝。导入只写种子与待审候选，不写配置，也不带成长结果。',
          ),
        )
      }

        const makeDiagPack = async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'diagPack' }); if (r.file) setDiagPackFile(r.file); setDiagNote(r.file ? '诊断包：' + r.file : '诊断包已生成（无文件）') } catch (e) { setDiagError(String(e.message ?? e)) } }
          const loadDiag = React.useCallback(async (kind) => {
          try {
            const r = await call('api/dsh-mind/diagnostics', { op: kind })
            if (!r.ok) throw new Error(r.error ?? 'unknown')
            if (kind === 'persona') setDiagPersona(r.persona)
            else if (kind === 'presence') setDiagPresence(r.presence)
            else if (kind === 'selfcheck') setDiagCheck(r.report)
            else if (kind === 'backups') setDiagBackups(r.items ?? [])
            else if (kind === 'exports') setDiagExports(r.items ?? [])
            else if (kind === 'plugin') setDiagPlugin(r.info ?? null)
    else if (kind === 'errorBudget') setDiagBudget(r)
            setDiagError(null)
          } catch (e) {
            setDiagError(String(e.message ?? e))
          }
        }, [])
        const verifyBackupUi = async (name) => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'backupVerify', dir: String(name) }); setBackupVerified((m) => ({ ...m, [name]: Boolean(r.ok) })); setDiagNote(r.ok ? L('备份校验通过', 'Backup verified') : L('校验失败：', 'Validation failed: ') + (r.errors ?? []).join('; ')) } catch (e) { setDiagNote(L('校验失败：', 'Validation failed: ') + (e.message ?? e)) } }
        const restoreBackupUi = (name) => { setRestoreTarget(String(name)); setRestoreDest(''); setRestoreMerge(true) }
    const doRestore = async () => { try { if (!restoreTarget || !restoreDest.trim()) throw new Error('请填目标目录'); const r = await call('api/dsh-mind/diagnostics', { op: 'restoreFull', dir: restoreTarget, dest: restoreDest.trim(), mergeLedger: restoreMerge, confirm: true }); if (!r.ok || r.overall === 'blocked') throw new Error([...(r.errors ?? []), r.error, r.overall].filter(Boolean).join('; ')); setDiagNote('已恢复到 ' + (r.targetDir ?? restoreDest) + '（' + (r.overall ?? 'restored') + '）'); setRestoreTarget(null) } catch (e) { setDiagNote('恢复失败：' + (e.message ?? e)) } }
        const makeBackup = React.useCallback(async () => {
          setDiagBusy(true)
          try {
            const r = await call('api/dsh-mind/diagnostics', { op: 'backup' })
            if (!r.ok) throw new Error(r.error ?? L('备份失败', 'Backup failed'))
            setDiagNote(`已备份：${String(r.dir ?? '').split(/[\\\\/]/).pop()}`)
            await loadDiag('backups')
          } catch (e) {
            setDiagError(String(e.message ?? e))
          } finally {
            setDiagBusy(false)
          }
        }, [loadDiag])
        const loadHandover = React.useCallback(async () => {
          setDiagBusy(true)
          try {
            const r = await call('api/dsh-mind/diagnostics', { op: 'handover' })
            if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
            setDiagHand(r.text)
          } catch (e) {
            setDiagError(String(e.message ?? e))
          } finally {
            setDiagBusy(false)
          }
        }, [])
        const doExport = React.useCallback(async () => {
          setDiagBusy(true)
          try {
            const r = await call('api/dsh-mind/diagnostics', { op: 'exportIdentity' })
            if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
            setDiagExport({ digest: r.digest, json: r.json })
          } catch (e) {
            setDiagError(String(e.message ?? e))
          } finally {
            setDiagBusy(false)
          }
        }, [])
        const writeHandoverFile = React.useCallback(async () => {
          setDiagBusy(true)
          try {
            const r = await call('api/dsh-mind/diagnostics', { op: 'writeHandover' })
            if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
            setDiagNote('交接页已写入：' + String(r.file ?? '').split(/[\\/]/).slice(-2).join('/'))
            setDiagExports(r.exports ?? [])
          } catch (e) {
            setDiagError(String(e.message ?? e))
          } finally {
            setDiagBusy(false)
          }
        }, [])
        const writeIdentityFile = React.useCallback(async () => {
          setDiagBusy(true)
          try {
            const r = await call('api/dsh-mind/diagnostics', { op: 'writeIdentity' })
            if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
            setDiagNote('身份包已写入：' + String(r.file ?? '').split(/[\\/]/).slice(-2).join('/'))
            setDiagExports(r.exports ?? [])
          } catch (e) {
            setDiagError(String(e.message ?? e))
          } finally {
            setDiagBusy(false)
          }
        }, [])
        React.useEffect(() => {
          if (tab === 'persona' && diagPersona === null) loadDiag('persona')
          else if (tab === 'presence' && diagPresence === null) loadDiag('presence')
          else if (tab === 'checkup' && diagCheck === null) loadDiag('selfcheck')
          else if (tab === 'data' && diagBackups === null) loadDiag('backups')
          else if (tab === 'plugin' && diagPlugin === null) loadDiag('plugin')
          else if (tab === 'growth' && growData === null) loadGrowth()
          else if (tab === 'learn' && learnData === null) loadLearn()
          else if (tab === 'people' && peopleData === null) loadPeople()
        }, [tab, diagPersona, diagPresence, diagCheck, diagBackups, loadDiag])

        const diagPersonaView = () => {
          if (!diagPersona) return diagError ? RetryNotice({ label: '人格诊断', error: diagError, onRetry: () => loadDiag('persona'), testId: 'diag-persona' }) : SkeletonBlock({ rows: 4 })
          const traits = diagPersona.traits ?? {}
          const stage = diagPersona.stage ?? {}
          return h(
            'div',
            null,
            h(Info, { text: '这里只读展示当前 19 维与成长阶段；改数值走参数页或让她在证据累积后自己漂移。' }),
            h('div', { style: { ...S.card, marginTop: 8 } }, kv(L('成长阶段', 'Growth stage'), stage.current ?? '—'), kv(L('已完成', 'Completed'), stage.completed ?? '—'), kv('人格文档', `${diagPersona.doc?.chars ?? '—'} 字符`)),
            Object.entries(traits).map(([dim, t]) =>
              h(
                'div',
                { key: dim, style: S.kv },
                h('span', null, dim),
                h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, `${Number(t.value ?? 0).toFixed(0)}${t.injectionEnabled ? ' · 注入' : ''}`),
              ),
            ),
          )
        }

        const diagPresenceView = () => {
          if (!diagPresence) return diagError ? RetryNotice({ label: '在场诊断', error: diagError, onRetry: () => loadDiag('presence'), testId: 'diag-presence' }) : SkeletonBlock({ rows: 3 })
          const p = diagPresence
          return h(
            'div',
            null,
            h(Info, { text: '在场只影响她能否自己开口，不影响安全与召回。主动性默认关闭。' }),
            h(
              'div',
              { style: { ...S.card, marginTop: 8 } },
              kv(L('能量', 'Energy'), p.energy != null ? Number(p.energy).toFixed(2) : '—'),
              kv(L('可开口', 'Can speak'), p.allowed === true ? L('是', 'Yes') : p.allowed === false ? L('否', 'No') : '—'),
              kv(L('醒着时段', 'Awake hours'), Array.isArray(p.window) ? p.window.join(' – ') : p.wakeWindow ?? '—'),
              kv(L('最小间隔', 'Min interval'), p.minGapMs != null ? `${Math.round(Number(p.minGapMs) / 60000)} 分钟` : '—'),
            ),
          )
        }

        const diagCheckupView = () => {
          if (!diagCheck) return diagError ? RetryNotice({ label: '记忆体检', error: diagError, onRetry: () => loadDiag('selfcheck'), testId: 'diag-checkup' }) : SkeletonCard({ lines: 4 })
          const r = diagCheck
          const sc = r.selfCheck ?? {}
          const checks = Array.isArray(sc.checks) ? sc.checks : []
          return h(
            'div',
            null,
            h(Info, { text: '记忆体检是只读自检：事件流/账本/数据库是否一致。发现问题不会自动修，先看清楚再处置。' }),
            h(
              'div',
              { style: { ...S.card, marginTop: 8 } },
              kv('结论', r.line ?? (sc.ok === false ? '有问题' : L('通过', 'Pass'))),
              kv('写模式', r.writeMode ?? '—'),
              kv('数据库', r.db?.ok === false ? '异常' : `${r.db?.memories ?? '—'} 条记忆 / ${r.db?.bytes ?? '—'} 字节`),
              h('div', { style: { ...S.row, marginTop: 6, flexWrap: 'wrap' } },
                h('button', { style: S.ghost, onClick: () => loadDiag('selfcheck'), disabled: diagBusy }, '重新自检'),
                h('button', { style: S.ghost, onClick: () => loadDiag('errorBudget') }, '错误预算'),
                h('button', { style: S.primary, onClick: downloadDiagPack, disabled: diagBusy }, diagBusy ? '生成中…' : '下载诊断包'),
                h('button', { style: S.ghost, onClick: makeDiagPack, disabled: diagBusy }, '只生成到数据目录')),
              diagPackFile ? h('div', { style: S.hint }, '数据目录里的文件：' + diagPackFile) : null,
              diagNote ? h('div', { style: { ...S.hint, color: C.accent } }, diagNote) : null,
              h('div', { style: { ...S.hint, marginTop: 4 } }, '诊断包含版本/计数/最近失败；不含记忆正文、原文、Cookie、KEK。'),
              diagBudget ? h('div', { style: { ...S.hint, marginTop: 4 } }, '错误预算：' + diagBudget.count + ' / ' + diagBudget.max + ' · ' + diagBudget.status) : null,
            ),
            checks.length
              ? checks.slice(0, 20).map((c, i) =>
                  h(
                    'div',
                    { key: i, style: { ...S.kv, color: c.ok === false ? C.danger : C.dim } },
                    h('span', null, `${c.id ?? i} ${c.name ?? ''}`),
                    h('span', null, c.ok === false ? 'fail' : c.not_applicable ? 'n/a' : 'ok'),
                  ),
                )
              : null,
          )
        }

        const diagDataView = () => {
          const items = diagBackups ?? []
          return h(
            'div',
            null,
            h(Info, { text: '备份是只读快照，不含 KEK、不含明文载荷；恢复前应先用 verify-backup 校验。' }),
            RetryNotice({ label: '备份', error: diagError, onRetry: () => loadDiag('backups'), testId: 'retry-backup' }),
            diagNote ? h('div', { style: { ...S.hint, color: C.accent } }, diagNote) : null,
            h(
              'div',
              { style: { ...S.row, marginTop: 8 } },
              h('button', { style: S.primary, onClick: makeBackup, disabled: diagBusy }, L('立即备份', 'Back up now')),
              h('button', { style: S.ghost, onClick: () => loadDiag('backups'), disabled: diagBusy }, L('刷新列表', 'Refresh list')),
            ),
            h('div', { style: { ...S.card, marginTop: 8 } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('备份健康', 'Backup health')), h('div', { style: S.hint }, L('备份 ', 'Backups ') + items.length + ' · ' + L('最近 ', 'latest ') + (items[0]?.created ? String(items[0].created).slice(0, 19).replace('T', ' ') : '—') + ' · ' + L('已校验 ', 'verified ') + Object.values(backupVerified).filter(Boolean).length)),
            items.length
              ? items.map((b) =>
                  h(
                    'div',
                    { key: b.name, style: S.kv },
                    h('span', null, String(b.name).replace('mind-backup-', '')),
                    h('span', null, h('button', { style: S.ghost, onClick: () => verifyBackupUi(b.name) }, L('验证', 'Verify')), h('button', { style: S.ghost, onClick: () => restoreBackupUi(b.name) }, L('恢复', 'Restore'))),
                    h('span', { style: { color: C.dim } }, b.created ? String(b.created).slice(0, 19).replace('T', ' ') : '—'),
                    h('span', { style: { color: backupVerified[b.name] ? C.accent : C.dim, fontSize: 11 } }, backupVerified[b.name] ? L('已校验', 'verified') : L('未校验', 'unverified')),
                  ),
                )
              : h('div', { style: S.hint }, L('暂无本地备份。', 'No local backups yet.')),
            restoreTarget ? h('div', { style: { ...S.card, marginTop: 8 } },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('恢复到新目录', 'Restore to a new folder')),
              h('div', { style: S.hint }, L('不会覆盖现有数据；账本并集可防止旧备份覆盖新记忆。', 'Existing data is not overwritten; ledger merge prevents an old backup from hiding newer memories.')),
              h('input', { style: { ...S.input, width: '100%', marginTop: 4 }, placeholder: 'C:\\path\\to\\new-folder', value: restoreDest, onChange: (e) => setRestoreDest(e.target.value) }),
              h('label', { style: { fontSize: 12, display: 'flex', gap: 4, marginTop: 4 } }, h('input', { type: 'checkbox', checked: restoreMerge, onChange: (e) => setRestoreMerge(e.target.checked) }), L('账本并集', 'Merge ledger')),
              h('div', { style: { ...S.row, marginTop: 6 } }, h('button', { style: S.primary, onClick: doRestore }, L('开始恢复', 'Restore')), h('button', { style: S.ghost, onClick: () => setRestoreTarget(null) }, L('取消', 'Cancel')))
            ) : null,
            h('div', { style: { ...S.card, marginTop: 8 } },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('导出 / 导入', 'Export / Import')),
              h('textarea', { style: { ...S.input, minHeight: 60, width: '100%' }, placeholder: '导出包 JSON', value: bundleText, onChange: (e) => setBundleText(e.target.value) }),
              h('div', { style: { ...S.row, marginTop: 4 } },
                h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'exportBundle' }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setBundleText(JSON.stringify(r.bundle)); setDiagNote('已导出到框内') } catch (e2) { setDiagNote(L('导出失败：', 'Export failed: ') + (e2.message ?? e2)) } } }, '导出到框'),
                h('button', { style: S.ghost, onClick: async () => { try { const b = JSON.parse(bundleText); const r = await call('api/dsh-mind/diagnostics', { op: 'importBundle', bundle: b }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setDiagNote('已导入：' + JSON.stringify(r.counts)) } catch (e2) { setDiagNote(L('导入失败：', 'Import failed: ') + (e2.message ?? e2)) } } }, '从框导入'))),
            h(
              'div',
              { style: { ...S.row, marginTop: 10 } },
              h('button', { style: S.ghost, onClick: loadHandover, disabled: diagBusy }, '生成交接页'),
              h('button', { style: S.ghost, onClick: writeHandoverFile, disabled: diagBusy }, '写交接页文件'),
              h('button', { style: S.ghost, onClick: writeIdentityFile, disabled: diagBusy }, '写身份包文件'),
              h('button', { style: S.ghost, onClick: doExport, disabled: diagBusy }, '导出身份包'),
            ),
              (diagExports ?? []).length
                ? h(
                    'div',
                    { style: { marginTop: 8 } },
                    h('div', { style: { fontSize: 11, color: C.dim, marginBottom: 4 } }, '已写出的文件'),
                    (diagExports ?? []).map((f) =>
                      h('div', { key: f.name, style: S.kv }, h('span', null, f.name), h('span', { style: { color: C.dim } }, String(f.bytes) + ' 字节')),
                    ),
                  )
                : null,
            diagHand
              ? h('textarea', { readOnly: true, value: diagHand, style: { ...S.input, marginTop: 8, height: 160, resize: 'vertical' } })
              : null,
            diagExport
              ? h('div', { style: { ...S.card, marginTop: 8 } }, kv('身份包摘要', String(diagExport.digest ?? '').slice(0, 16)), h('div', { style: S.hint }, '完整 JSON 只显示前 300 字；真正迁移请用 CLI 写文件。'), h('textarea', { readOnly: true, value: String(diagExport.json ?? '').slice(0, 300), style: { ...S.input, marginTop: 6, height: 100, resize: 'vertical' } }))
              : null,
          )
        }

      const diagPluginView = () => {
        if (!diagPlugin) return h('div', null, h(CapabilityCenterPanel, { call, onOpenChannels: () => setTab('channel') }), diagError ? RetryNotice({ label: '插件诊断', error: diagError, onRetry: () => loadDiag('plugin'), testId: 'diag-plugin' }) : SkeletonBlock({ rows: 3 }))
        const i = diagPlugin
        return h(
          'div',
          null,
          h(Info, { text: '这里只展示本插件的挂载状态，不是宿主插件市场；装/卸插件请走宿主设置。' }),
          h(CapabilityCenterPanel, { call, onOpenChannels: () => setTab('channel') }),
          h(MentalStatePanel, { call }),
          h(OnboardingPanel, { call }),
          h(
            'div',
            { style: { ...S.card, marginTop: 8 } },
            kv('接口版本', i.interfaceVersion ?? '—'),
            kv(L('schema 版本', 'Schema version'), i.schemaVersion ?? '—'),
            kv('注册路由', i.routes ?? '—'),
            kv('工具数', i.tools ?? '—'),
            kv('人物卡', i.cards ?? '—'),
            kv('卡模式', i.cardsEnabled ? '已启用' : '未启用（需要 profile 配置）'),
          ),
          h('div', { style: { ...S.hint, marginTop: 6 } }, '数据目录：' + String(i.dataDir ?? '—')),
        )
      }

      const growView = () => {
        if (!growData) return growError ? RetryNotice({ label: '成长', error: growError, onRetry: loadGrowth, testId: 'retry-growth' }) : SkeletonBlock({ rows: 4 })
        const traits = growData.traits ?? {}
        const history = growData.history ?? []
        const habits = growData.habits ?? []
        return h(
          'div',
          null,
          RetryNotice({ label: '成长', error: growError, onRetry: loadGrowth, testId: 'retry-growth' }),
          h(Info, { text: '成长页只读：19 维当前值、最近漂移、习惯累计。漂移自动生效（不弹确认），回滚走 growth 接口。' }),
          h(
            'div',
            { style: { ...S.card, marginTop: 8 } },
            h('div', { style: { ...S.row, justifyContent: 'space-between', marginBottom: 4 } }, h('div', { style: { fontSize: 12, fontWeight: 600 } }, L('最近变化', 'Recent changes')), history.length ? h('button', { style: S.linkBtn, onClick: revertLatest }, '撤销最近一次') : null),
            history.length
              ? history.map((x, i) => h('div', { key: i, style: S.kv }, h('span', null, `${x.dim} ${Number(x.from_value).toFixed(0)} → ${Number(x.to_value).toFixed(0)}`), h('span', { style: { color: C.dim } }, String(x.at ?? '').slice(0, 16).replace('T', ' '))))
              : EmptyState({ icon: 'chart', title: '暂无漂移。', compact: true }),
          ),
          h(
            'div',
            { style: { ...S.card } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '19 维'),
            Object.entries(traits).map(([dim, t]) => h('div', { key: dim, style: S.kv }, h('span', null, dim), h('span', null, Number(t.value ?? 0).toFixed(0)))),
          ),
          habits.length
            ? h('div', { style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('习惯', 'Habits')), habits.map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, `${x.kind}: ${x.key}`), h('span', null, `${x.count} 次`))))
            : null,
        )
      }

      const learnView = () => {
        if (!learnData) return learnError ? RetryNotice({ label: '学习', error: learnError, onRetry: loadLearn, testId: 'retry-learn' }) : SkeletonBlock({ rows: 4 })
        const interests = learnData.interests ?? []
        const candidates = learnData.candidates ?? []
        const facts = candidates.filter((c) => c.kind === 'fact' && c.status !== 'promoted')
        return h(
          'div',
          null,
          RetryNotice({ label: '学习', error: learnError, onRetry: loadLearn, testId: 'retry-learn' }),
          h(Info, { text: '学习内容先隔离；同主题累计 ≥3 次且来源 ≥2 才升为兴趣。事实候选可以提升为隔离记忆（不进召回）。' }),
          h(
            'div',
            { style: { ...S.card, marginTop: 8 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '兴趣'),
            interests.length
              ? interests.map((it) => h('div', { key: it.id, style: S.kv }, h('span', null, `${it.topic}（${it.status}）`), h('button', { style: S.linkBtn, onClick: () => confirmInterest(it.topic) }, '确认为兴趣')))
              : EmptyState({ icon: 'spark', title: '暂无兴趣。', compact: true }),
          ),
          h(
            'div',
            { style: { ...S.card } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '待提升的事实'),
            facts.length
              ? facts.map((c) => h('div', { key: c.id, style: S.kv }, h('span', null, c.text), h('button', { style: S.linkBtn, onClick: () => promoteFact(c.id) }, '提升')))
              : EmptyState({ icon: 'spark', title: '没有待提升的候选。', compact: true }),
          ),
        )
      }

        const loadHostArchive = React.useCallback(async () => {
          try {
            const r = await call('api/dsh-mind/persons', { op: 'get', id: 'person_owner' })
            if (!r.ok) throw new Error(r.error ?? L('载入失败', 'Load failed'))
            setHostPerson(r.person)
            const m = await call('api/dsh-mind/persons', { op: 'memories', person: 'person_owner' })
            if (m.ok) setHostMemories(m.memories ?? [])
            const pp = await call('api/dsh-mind/params', {})
            if (pp.ok) setArchiveAllow(Number((pp.descriptors ?? []).find((d) => d.key === 'archive.allowEdit')?.value ?? 0) >= 0.5)
            try {
              const bl = await call('api/dsh-mind/diagnostics', { op: 'beliefsList' })
              if (bl.ok) setHostBeliefs(bl.beliefs ?? [])
              const ex = await call('api/dsh-mind/diagnostics', { op: 'experienceList' })
              if (ex.ok) setHostExperience({ experiences: ex.experiences ?? [], dispositions: ex.dispositions ?? [] })
            } catch { /* ignore */ }
          } catch (e) { setError(String(e.message ?? e)) }
        }, [])
        const traitsCard = (p, onSaved) => h('div', { key: 'traits', style: { ...S.card } },
          h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('相处特征', 'Interaction traits')),
          ['reaction', 'habit', 'boundary'].map((kind) => h('div', { key: kind, style: { marginTop: 2 } }, h('div', { style: { fontSize: 11, color: C.dim } }, kind === 'reaction' ? '场景反应' : kind === 'habit' ? '习惯' : '边界'), (p.traits ?? []).filter((x) => x.kind === kind).slice(0, 5).map((x) => h('div', { key: x.key, style: S.kv }, h('span', null, x.key), h('span', null, x.value))), h('button', { style: { ...S.ghost, fontSize: 10, marginTop: 2 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const key = window.prompt('触发/场景'); if (!key) return; const value = window.prompt('她的反应/做法'); if (!value) return; const r = await call('api/dsh-mind/persons', { op: 'traitSet', person: p.id, kind, key, value }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('特征失败：' + (e2.message ?? e2)) } } }, '加'))),
          h('div', { style: { fontSize: 11, color: C.dim, marginTop: 6 } }, '冲突'),
          (p.conflicts ?? []).slice(0, 5).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, String(x.created_at).slice(0, 10) + ' · ' + x.note), x.status === 'open' ? h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: async () => { try { const r = await call('api/dsh-mind/persons', { op: 'conflictRepair', id: x.id }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('修复失败：' + (e2.message ?? e2)) } } }, '修复') : h('span', { style: { color: C.dim } }, '已修复'))),
          h('button', { style: { ...S.ghost, fontSize: 10, marginTop: 2 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const note = window.prompt('发生了什么冲突'); if (!note) return; const r = await call('api/dsh-mind/persons', { op: 'conflictAdd', person: p.id, note }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('冲突失败：' + (e2.message ?? e2)) } } }, '记冲突')
        )
        const personArchiveBlocks = (p, memories, onSaved) => [
          h('div', { key: 'profile', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('人物档案', 'Profile')), (() => { try { const pr = JSON.parse(p.profile_json || '{}'); const bits = []; if (pr.identity) bits.push('身份：' + Object.values(pr.identity).join(' / ')); if ((pr.family ?? []).length) bits.push('家庭：' + pr.family.map((x) => x.name ?? x).join('、')); if ((pr.friends ?? []).length) bits.push('朋友：' + pr.friends.map((x) => x.name ?? x).join('、')); if ((pr.boundaries ?? []).length) bits.push('边界：' + pr.boundaries.join('、')); return h('div', null, h('div', { style: S.hint }, bits.length ? bits.join('；') : '暂无分类档案。'), h('button', { style: { ...S.ghost, marginTop: 4 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const raw = window.prompt('编辑人物档案 JSON（身份/家庭/朋友/边界）', JSON.stringify(pr, null, 2)); if (!raw) return; const r = await call('api/dsh-mind/persons', { op: 'profileSet', person: p.id, profile: JSON.parse(raw) }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('档案失败：' + (e2.message ?? e2)) } } }, '编辑档案')) } catch { return h('div', { style: S.hint }, '档案解析失败。') } })()),
          h('div', { key: 'prefs', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('偏好', 'Preferences')), (p.preferences ?? []).length ? (p.preferences ?? []).slice(0, 8).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, (x.polarity === 'dislike' ? '不喜欢 ' : x.polarity === 'neutral' ? '中性 ' : '喜欢 ') + x.item), h('span', null, Number(x.intensity ?? 0).toFixed(2)))) : EmptyState({ title: '暂无偏好。', inline: true }), h('button', { style: { ...S.ghost, marginTop: 4 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const item = window.prompt('偏好对象（如 旧书）'); if (!item) return; const polarity = window.prompt('like / dislike / neutral', 'like') ?? 'like'; const r = await call('api/dsh-mind/persons', { op: 'preferenceAdd', person: p.id, item, polarity }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('偏好失败：' + (e2.message ?? e2)) } } }, '加偏好')),
          traitsCard(p, onSaved),
          h('div', { key: 'proactive', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('主动联系', 'Proactive contact')), h('div', { style: S.hint }, p.proactive?.enabled ? (p.proactive.should ? '现在可以找她。' : '暂时不找：' + p.proactive.reason) : '未开启。'), h('select', { style: { ...S.input, width: '100%', marginTop: 4 }, value: p.proactive?.target?.kind === 'card' ? 'card:' + p.proactive.target.ref : (p.proactive?.target?.kind ?? 'none'), onChange: async (e) => { try { const v = e.target.value; const kind = v === 'none' ? 'none' : v === 'current' ? 'current' : 'card'; const ref = kind === 'card' ? v.slice(5) : null; const r = await call('api/dsh-mind/persons', { op: 'proactiveSet', person: p.id, enabled: Boolean(p.proactive?.enabled), targetKind: kind, targetRef: ref }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('目标失败：' + (e2.message ?? e2)) } } }, h('option', { value: 'none' }, '不投递'), h('option', { value: 'current' }, '当前会话'), (cards ?? []).filter((c) => c.bound).map((c) => h('option', { key: c.id, value: 'card:' + c.id }, '卡：' + c.name))), h('button', { style: { ...S.ghost, marginTop: 4, marginLeft: 4 }, onClick: async () => { try { const sid = (() => { try { return localStorage.getItem('dsh-mind.lastSession') || '' } catch { return '' } })(); const r = await call('api/dsh-mind/persons', { op: 'proactiveSend', person: p.id, sessionId: sid || undefined }); if (!r.ok) throw new Error(r.error ?? '失败'); setRelNotice('已投递到会话'); onSaved?.() } catch (e2) { setRelNotice('投递失败：' + (e2.message ?? e2)) } } }, '现在找她'), h('button', { style: { ...S.ghost, marginTop: 4 }, onClick: async () => { try { const r = await call('api/dsh-mind/persons', { op: 'proactiveSet', person: p.id, enabled: !p.proactive?.enabled }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('主动开关失败：' + (e2.message ?? e2)) } } }, p.proactive?.enabled ? '关闭主动' : '开启主动'), h('button', { style: { ...S.ghost, marginLeft: 4 }, onClick: async () => { try { const r = await call('api/dsh-mind/persons', { op: 'contactNote', person: p.id }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('记录失败：' + (e2.message ?? e2)) } } }, '记为已联系')),
          h('div', { key: 'beliefs', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('她猜你怎么想', 'Theory of mind')), (p.beliefs ?? []).length ? (p.beliefs ?? []).slice(0, 5).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.topic + '：' + x.belief), h('span', { style: { color: C.dim } }, Number(x.confidence ?? 0).toFixed(2)))) : EmptyState({ title: '暂无推测。', inline: true }), h('button', { style: { ...S.ghost, marginTop: 4 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const topic = window.prompt('关于什么（如 对工作的看法）'); if (!topic) return; const belief = window.prompt('她猜你怎么想'); if (!belief) return; const r = await call('api/dsh-mind/persons', { op: 'beliefSet', person: p.id, topic, belief }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('推测失败：' + (e2.message ?? e2)) } } }, '加推测')),
          h('div', { key: 'secrets', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('秘密（仅你们知道）', 'Secrets (between you)')), (p.secrets ?? []).length ? (p.secrets ?? []).slice(0, 5).map((x) => h('div', { key: x.id, style: S.hint }, String(x.text ?? '').slice(0, 80))) : EmptyState({ title: '暂无秘密。', inline: true }), h('button', { style: { ...S.ghost, marginTop: 4 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const text = window.prompt('只属于你们的秘密'); if (!text) return; const r = await call('api/dsh-mind/diagnostics', { op: 'secretAdd', text, withName: p.name }); if (!r.ok) throw new Error(r.reason ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('秘密失败：' + (e2.message ?? e2)) } } }, '记秘密')),
          h('div', { key: 'places', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('常去的地方', 'Places')), (p.places ?? []).length ? (p.places ?? []).slice(0, 6).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, x.name), h('span', { style: { color: C.dim } }, (x.polarity === 'dislike' ? '不喜欢' : '喜欢') + ' ' + Number(x.intensity ?? 0).toFixed(2)))) : EmptyState({ title: '暂无地点。', inline: true }), h('button', { style: { ...S.ghost, marginTop: 4 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const name = window.prompt('地点名（如 城南旧书店）'); if (!name) return; const r = await call('api/dsh-mind/persons', { op: 'placeAdd', person: p.id, name }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('地点失败：' + (e2.message ?? e2)) } } }, '加地点')),
          h('div', { key: 'promises', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('答应过', 'Promises')), (p.promises ?? []).length ? (p.promises ?? []).slice(0, 6).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, (x.state === 'open' ? '' : x.state === 'kept' ? '✓ ' : '× ') + String(x.text).slice(0, 30) + (x.due_at ? ' · ' + String(x.due_at).slice(0, 10) : '')), x.state === 'open' ? h('span', null, h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: async () => { try { const r = await call('api/dsh-mind/persons', { op: 'promiseSettle', promiseId: x.id, state: 'kept' }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('承诺失败：' + (e2.message ?? e2)) } } }, '做到'), h('button', { style: { ...S.ghost, fontSize: 10 }, onClick: async () => { try { const r = await call('api/dsh-mind/persons', { op: 'promiseSettle', promiseId: x.id, state: 'broken' }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('承诺失败：' + (e2.message ?? e2)) } } }, '没做到')) : null)) : EmptyState({ title: '暂无承诺。', inline: true }), h('button', { style: { ...S.ghost, marginTop: 4 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const text = window.prompt('答应过什么'); if (!text) return; const r = await call('api/dsh-mind/persons', { op: 'promiseAdd', person: p.id, text }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('承诺失败：' + (e2.message ?? e2)) } } }, '加承诺')),
          h('div', { key: 'alias', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('别名', 'Aliases')), h('div', { style: S.hint }, (() => { try { const a = JSON.parse(p.aliases_json || '[]'); return a.length ? a.join('、') : '暂无别名。' } catch { return '暂无别名。' } })(), h('button', { style: { ...S.ghost, marginLeft: 6 }, onClick: async () => { try { if (typeof window === 'undefined' || typeof window.prompt !== 'function') return; const v = window.prompt('加一个别名（网名/真名/昵称）'); if (!v) return; let cur = []; try { cur = JSON.parse(p.aliases_json || '[]') } catch { cur = [] } const r = await call('api/dsh-mind/persons', { op: 'aliasSet', person: p.id, aliases: [...cur, v] }); if (!r.ok) throw new Error(r.error ?? '失败'); onSaved?.() } catch (e2) { setRelNotice('别名失败：' + (e2.message ?? e2)) } } }, '加别名'))),
          h('div', { key: 'facts', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `事实（${(p.facts ?? []).length}）`),
            (p.facts ?? []).length ? (p.facts ?? []).map((f) => h('div', { key: f.id, style: S.kv }, h('span', null, f.fact_key), h('span', { style: { color: C.dim } }, (String(f.value ?? '') + (f.quote ? L('（证据：', '(evidence: ') + String(f.quote).slice(0, 60) + '）' : ''))))) : h('div', { style: S.hint }, L('暂无事实。', 'No facts yet.'))),
          (p.factHistory ?? []).length ? h('div', { key: 'factHistory', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('历史事实', 'Fact history')), (p.factHistory ?? []).slice(0, 8).map((f) => h('div', { key: f.id, style: S.kv }, h('span', null, f.fact_key + '：' + (f.value ?? '')), h('span', { style: { color: C.dim } }, String(f.last_seen ?? '').slice(0, 10) + ' · ' + f.status)))) : null,
          h('div', { key: 'imp', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('印象', 'Impression')),
            Object.keys(p.impressions ?? {}).length ? Object.entries(p.impressions).map(([d, v]) => h('div', { key: d, style: S.kv }, h('span', null, DIM_LABEL[d] ?? d), h('span', null, Number(v).toFixed(2)))) : h('div', { style: S.hint }, L('暂无印象。', 'No impressions yet.'))),
          h('div', { key: 'implog', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('印象变化', 'Impression changes')),
            (p.impressionLog ?? []).length ? (p.impressionLog ?? []).slice(0, 8).map((x, i) => h('div', { key: i, style: S.kv }, h('span', null, String(x.at ?? '').slice(0, 10) + ' · ' + (DIM_LABEL[x.dim] ?? x.dim)), h('span', { style: { color: Number(x.delta) >= 0 ? C.accent : C.danger } }, (Number(x.delta) >= 0 ? '+' : '') + Number(x.delta).toFixed(2)))) : h('div', { style: S.hint }, L('暂无变化。', 'No changes yet.'))),
          h('div', { key: 'ep', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `共同经历（${(p.episodes ?? []).length}）`),
            (p.episodes ?? []).length ? (p.episodes ?? []).map((e) => h('div', { key: e.id, style: { fontSize: 12, lineHeight: 1.7 } }, String(e.at ?? '').slice(0, 10) + ' · ' + (e.summary ?? e.text ?? ''))) : h('div', { style: S.hint }, L('暂无经历。', 'No episodes yet.'))),
          h('div', { key: 'mem', style: { ...S.card } }, h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `相关记忆（${(memories ?? []).length}）`),
            memories === null ? SkeletonBlock({ rows: 2 }) : (memories ?? []).length ? (memories ?? []).map((m) => h('div', { key: m.id, style: { fontSize: 12, lineHeight: 1.7 } }, '· ' + (m.gist ?? m.title ?? L('(无摘要)', '(no summary)')))) : EmptyState({ title: '暂无相关记忆。', inline: true })),
          h('div', { key: 'lessons', style: S.card },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '她自己的领悟（课程）'),
            (p.lessons ?? []).length ? (p.lessons ?? []).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, String(x.text).slice(0, 80)), h('button', { style: S.ghost, disabled: !archiveAllow, onClick: () => { setArchLessonEditId(x.id); setArchLesson(String(x.text)) } }, L('改', 'Edit')), h('button', { style: S.ghost, disabled: !archiveAllow, onClick: () => askConfirm('删除课程', '确定删除这条课程？删了就没了。', async () => { try { const r = await call('api/dsh-mind/persons', { op: 'lessonDelete', person: p.id, lessonId: x.id }); if (!r.ok) throw new Error(r.error); onSaved?.() } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) } } ) }, L('删', 'Del')))) : EmptyState({ title: '暂无课程。', inline: true }),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('input', { style: { ...S.input, flex: 1 }, placeholder: '用她的口吻写一条（2–4 句）', value: archLesson, onChange: (ev) => setArchLesson(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archLesson.trim(), onClick: async () => { try { const op = archLessonEditId ? 'lessonUpdate' : 'lessonAdd'; const payload = archLessonEditId ? { op, person: p.id, lessonId: archLessonEditId, text: archLesson.trim() } : { op, person: p.id, text: archLesson.trim() }; const r = await call('api/dsh-mind/persons', payload); if (!r.ok) throw new Error(r.error); setArchLesson(''); setArchLessonEditId(null); onSaved?.() } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) } } }, archLessonEditId ? '保存课程' : '加课程'),
            ),
            h('div', { style: { ...S.row, marginTop: 4 } },
              h('select', { style: { ...S.input, flex: 1 }, value: archTemplate, onChange: (ev) => setArchTemplate(ev.target.value) },
                h('option', { value: '' }, '从模板选一条…'),
                ['分寸：同一件事提醒一遍就够，说过了就翻篇', '说话自觉：开口前先过自家筛子，不是真心话就咽回去', '表情品味：一场聊天里换着花样来，不逮着一张脸猛甩', '聊天观：聊人的事，花里胡哨的怪东西不进眼', '感官：看到的图片、听到的语音都看得清听得明'].map((x, idx) => h('option', { key: idx, value: x }, x.slice(0, 24))),
              ),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archTemplate, onClick: async () => { try { const r = await call('api/dsh-mind/persons', { op: 'lessonAdd', person: p.id, text: archTemplate, source: 'template' }); if (!r.ok) throw new Error(r.error); setArchTemplate(''); onSaved?.() } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) } } }, '加模板'),
            ),
          ),
          h('div', { key: 'editor', style: { ...S.card, background: C.bg2 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('编辑档案', 'Edit profile')),
            archMsg ? h('div', { style: { ...S.hint, color: C.accent, marginBottom: 4 } }, archMsg) : null,
            h('div', { style: S.row },
              h('input', { style: { ...S.input, flex: 1 }, placeholder: L('事实键（如 头发颜色）', 'Fact key (e.g. hair color)'), value: archKey, onChange: (ev) => setArchKey(ev.target.value) }),
              h('input', { style: { ...S.input, flex: 1 }, placeholder: L('值', 'Value'), value: archValue, onChange: (ev) => setArchValue(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow, onClick: async () => {
                try {
                  if (!archKey.trim()) throw new Error(L('先填键', 'Fill key first'))
                  const r = await call('api/dsh-mind/persons', { op: 'fact', person: p.id, factKey: archKey.trim(), value: archValue, quote: L('面板手动添加', 'Add manually') })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('事实已写入', 'Fact saved'))
                  setArchKey('')
                  setArchValue('')
                  onSaved?.()
                } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) }
              } }, L('加事实', 'Add fact')),
            ),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('select', { style: { ...S.input, width: 96 }, value: archDim, onChange: (ev) => setArchDim(ev.target.value) },
                Object.keys(IMPRESSION_LABEL).map((k) => h('option', { key: k, value: k }, IMPRESSION_LABEL[k]))),
              h('input', { style: { ...S.input, width: 72 }, type: 'number', step: 0.05, value: archDelta, onChange: (ev) => setArchDelta(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'impression', person: p.id, dim: archDim, delta: Number(archDelta), evidenceRef: L('面板手动调整', 'Adjust manually') })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg('印象已更新：' + (IMPRESSION_LABEL[archDim] ?? archDim) + ' → ' + Number(r.value).toFixed(2))
                  onSaved?.()
                } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) }
              } }, L('记印象', 'Record impression')),
            ),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('input', { style: { ...S.input, flex: 1 }, placeholder: L('共同经历摘要', 'Shared memory summary'), value: archSummary, onChange: (ev) => setArchSummary(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow, onClick: async () => {
                try {
                  if (!archSummary.trim()) throw new Error(L('先写摘要', 'Write summary first'))
                  const r = await call('api/dsh-mind/persons', { op: 'episode', person: p.id, summary: archSummary.trim() })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('经历已写入', 'Episode saved'))
                  setArchSummary('')
                  onSaved?.()
                } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) }
              } }, L('加经历', 'Add episode')),
            ),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('select', { style: { ...S.input, flex: 1 }, value: archFactDel, onChange: (ev) => setArchFactDel(ev.target.value) },
                h('option', { value: '' }, L('选一条事实…', 'Select a fact…')),
                (p.facts ?? []).map((f) => h('option', { key: f.id, value: f.fact_key }, f.fact_key))),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archFactDel, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'factDelete', person: p.id, factKey: archFactDel })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('事实已删除', 'Fact deleted'))
                  setArchFactDel('')
                  onSaved?.()
                } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) }
              } }, L('删事实', 'Delete fact')),
            ),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('input', { style: { ...S.input, width: 72 }, type: 'number', step: 0.05, value: archImpVal, onChange: (ev) => setArchImpVal(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'impressionSet', person: p.id, dim: archDim, value: Number(archImpVal), evidenceRef: L('面板手动校正', 'Correct manually') })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg('印象已设为 ' + Number(r.value).toFixed(2))
                  onSaved?.()
                } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) }
              } }, L('设为', 'Set to')),
            ),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('select', { style: { ...S.input, flex: 1 }, value: archEpId, onChange: (ev) => { setArchEpId(ev.target.value); const ep = (p.episodes ?? []).find((x) => x.id === ev.target.value); setArchEpText(ep?.summary ?? '') } },
                h('option', { value: '' }, L('选一条共同经历…', 'Select an episode…')),
                (p.episodes ?? []).map((ep) => h('option', { key: ep.id, value: ep.id }, String(ep.summary ?? '').slice(0, 30)))),
              h('input', { style: { ...S.input, flex: 1 }, placeholder: L('改后的经历', 'Edited episode'), value: archEpText, onChange: (ev) => setArchEpText(ev.target.value) }),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archEpId, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'episodeUpdate', person: p.id, episodeId: archEpId, summary: archEpText })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('经历已修改', 'Episode updated'))
                  onSaved?.()
                } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) }
              } }, L('保存经历', 'Save episode')),
              h('button', { style: S.ghost, disabled: !archiveAllow || !archEpId, onClick: async () => {
                try {
                  const r = await call('api/dsh-mind/persons', { op: 'episodeDelete', person: p.id, episodeId: archEpId })
                  if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                  setArchMsg(L('经历已删除', 'Episode deleted'))
                  setArchEpId('')
                  setArchEpText('')
                  onSaved?.()
                } catch (e) { setArchMsg(L('失败：', 'Failed: ') + (e.message ?? e)) }
              } }, L('删经历', 'Delete episode')),
            ),
          ),
        ]
        const exportPersonArchive = (p, memories) => {
          try {
            const out = ['# ' + (p.name ?? p.id), '', '## 事实']
            for (const f of p.facts ?? []) out.push('- ' + f.fact_key + '：' + String(f.value ?? '') + (f.quote ? L('（证据：', '(evidence: ') + String(f.quote) + '）' : ''))
            out.push('', '## 印象')
            for (const [d, v] of Object.entries(p.impressions ?? {})) out.push('- ' + d + '：' + Number(v).toFixed(2))
            out.push('', '## 共同经历')
            for (const e of p.episodes ?? []) out.push('- ' + String(e.at ?? '').slice(0, 10) + ' ' + (e.summary ?? ''))
            out.push('', '## 相关记忆')
            for (const m of memories ?? []) out.push('- ' + (m.gist ?? m.title ?? ''))
            const text = out.join('\n')
            if (typeof document === 'undefined' || typeof Blob === 'undefined') return
            const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
            const a = document.createElement('a')
            a.href = url
            a.download = (p.name ?? 'person') + '.md'
            a.click()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
          } catch {
            /* ignore */
          }
        }
        const hostView = () => h('div', null,
          h('div', { style: { ...S.title, fontSize: 13, marginBottom: 6 } }, '宿主档案（你）'),
          h('button', { style: S.ghost, onClick: () => exportPersonArchive(hostPerson, hostMemories) }, '导出档案'),
          h('div', { style: { ...S.hint, marginBottom: 6 } }, '这是你自己那条档案（role=owner）。卡的关系页里看到的是对方的档案。'),
          hostPerson ? h('div', null, ...personArchiveBlocks(hostPerson, hostMemories, loadHostArchive),
            h('div', { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '她的看法'),
              (hostBeliefs ?? []).length ? (hostBeliefs ?? []).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, `${x.text}（${Number(x.confidence).toFixed(2)}）`), h('button', { style: S.ghost, onClick: async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'beliefDelete', id: x.id }); if (!r.ok) throw new Error(r.error); await loadHostArchive(); setTab('host') } catch (e) { setError(String(e.message ?? e)) } } }, L('删', 'Del')))) : EmptyState({ title: '暂无看法。', inline: true }),
              h('div', { style: { ...S.row, marginTop: 6 } },
                h('input', { style: { ...S.input, flex: 1 }, placeholder: '加一条看法（可给依据）', value: newBelief, onChange: (e) => setNewBelief(e.target.value) }),
                h('button', { style: S.ghost, disabled: !newBelief.trim(), onClick: async () => { try { const r = await call('api/dsh-mind/diagnostics', { op: 'beliefAdd', text: newBelief.trim(), confidence: 0.7 }); if (!r.ok) throw new Error(r.error); setNewBelief(''); await loadHostArchive(); setTab('host') } catch (e) { setError(String(e.message ?? e)) } } }, '加看法'),
              ),
            ),
            h('div', { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '经验（L3）'),
              (hostExperience.experiences ?? []).length ? (hostExperience.experiences ?? []).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, `${x.trigger} → ${x.action} → ${x.outcome}`), h('button', { style: S.ghost, onClick: () => { setExpEditId(x.id); setExpDraft({ trigger: x.trigger ?? '', action: x.action ?? '', outcome: x.outcome ?? '', evidence: (x.evidence ?? []).join('\n'), counter: (x.counter ?? []).join('\n') }) } }, L('改', 'Edit')))) : EmptyState({ title: '暂无经验。', inline: true }),
            ),
            h('div', { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '加经验（L3，门槛：2 证据 + 1 反证）'),
              ['trigger', 'action', 'outcome', 'evidence', 'counter'].map((k) => h('input', { key: k, style: { ...S.input, marginBottom: 3 }, placeholder: ({ trigger: '触发场景', action: '我做了什么', outcome: '结果', evidence: '证据（一行一条，至少 2）', counter: '反证（至少 1）' })[k], value: expDraft[k], onChange: (e) => setExpDraft((d) => ({ ...d, [k]: e.target.value })) })),
              h('button', { style: S.ghost, disabled: !expDraft.trigger.trim() || !expDraft.action.trim() || !expDraft.outcome.trim(), onClick: async () => { try { const split = (s) => String(s).split(/\n|；/).map((x) => x.trim()).filter(Boolean); const r = await call('api/dsh-mind/diagnostics', expEditId ? { op: 'experienceUpdate', id: expEditId, trigger: expDraft.trigger.trim(), action: expDraft.action.trim(), outcome: expDraft.outcome.trim(), evidence: split(expDraft.evidence), counter: split(expDraft.counter) } : { op: 'experienceAdd', trigger: expDraft.trigger.trim(), action: expDraft.action.trim(), outcome: expDraft.outcome.trim(), evidence: split(expDraft.evidence), counter: split(expDraft.counter) }); if (!r.ok) throw new Error(r.error); setExpDraft({ trigger: '', action: '', outcome: '', evidence: '', counter: '' }); setExpEditId(null); await loadHostArchive(); setTab('host') } catch (e) { setError(String(e.message ?? e)) } } }, '加经验'),
            ),

            h('div', { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '看事的路子（L4）'),
            h('div', { style: S.card },
              h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '加路子（L4，门槛：3 证据 + because + limit）'),
              ['text', 'because', 'limit', 'evidence'].map((k) => h('input', { key: k, style: { ...S.input, marginBottom: 3 }, placeholder: ({ text: '她看事的路子', because: '为什么（经历）', limit: '什么时候不适用', evidence: '证据（一行一条，至少 3）' })[k], value: dispDraft[k], onChange: (e) => setDispDraft((d) => ({ ...d, [k]: e.target.value })) })),
              h('button', { style: S.ghost, disabled: !dispDraft.text.trim() || !dispDraft.because.trim() || !dispDraft.limit.trim(), onClick: async () => { try { const split = (s) => String(s).split(/\n|；/).map((x) => x.trim()).filter(Boolean); const r = await call('api/dsh-mind/diagnostics', dispEditId ? { op: 'dispositionUpdate', id: dispEditId, text: dispDraft.text.trim(), because: dispDraft.because.trim(), limit: dispDraft.limit.trim(), evidence: split(dispDraft.evidence) } : { op: 'dispositionAdd', text: dispDraft.text.trim(), because: dispDraft.because.trim(), limit: dispDraft.limit.trim(), evidence: split(dispDraft.evidence) }); if (!r.ok) throw new Error(r.error); setDispDraft({ text: '', because: '', limit: '', evidence: '' }); setDispEditId(null); await loadHostArchive(); setTab('host') } catch (e) { setError(String(e.message ?? e)) } } }, '加路子'),
            ),

              (hostExperience.dispositions ?? []).length ? (hostExperience.dispositions ?? []).map((x) => h('div', { key: x.id, style: S.kv }, h('span', null, `${x.text}（不适用：${x.limit}）`), h('button', { style: S.ghost, onClick: () => { setDispEditId(x.id); setDispDraft({ text: x.text ?? '', because: x.because ?? '', limit: x.limit ?? '', evidence: (x.evidence ?? []).join('\n') }) } }, L('改', 'Edit')))) : EmptyState({ title: '暂无路子。', inline: true }),
            ),
          ) : SkeletonBlock({ rows: 3 }),
        )
        const peopleView = () => {
          if (!peopleData) return SkeletonList({ count: 2 })
          if (personDetail) {
            const p = personDetail
            return h(
              'div',
              null,
              h(
                'div',
                { style: { ...S.row, marginBottom: 8 } },
                h('button', { style: S.ghost, onClick: () => { setPersonDetail(null); setPersonMemories(null) } }, L('← 返回', '← Back')),
                h('div', { style: { flex: 1 } }),
                p.role === 'owner' ? null : h('button', { style: S.dangerBtn, onClick: () => removePerson(p.id) }, '删除这个人'),
              ),
              h('div', { style: { ...S.title, fontSize: 13, marginBottom: 6 } }, `${p.name ?? p.id}${p.role === 'owner' ? L('（你）', '(you)') : ''}`),
              h(
                'div',
                { style: { ...S.card } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `事实（${(p.facts ?? []).length}）`),
                (p.facts ?? []).length
                  ? (p.facts ?? []).map((f) => h('div', { key: f.id, style: S.kv }, h('span', null, f.fact_key), h('span', null, f.value ?? '—')))
                  : h('div', { style: S.hint }, L('暂无事实。', 'No facts yet.')),
              ),
              h(
                'div',
                { style: { ...S.card } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('印象', 'Impression')),
                Object.keys(p.impressions ?? {}).length
                  ? Object.entries(p.impressions).map(([d, v]) => h('div', { key: d, style: S.kv }, h('span', null, d), h('span', null, Number(v.value).toFixed(2))))
                  : h('div', { style: S.hint }, L('暂无印象。', 'No impressions yet.')),
              ),
              h(
                'div',
                { style: { ...S.card } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `共同经历（${(p.episodes ?? []).length}）`),
                (p.episodes ?? []).length
                  ? (p.episodes ?? []).map((e) => h('div', { key: e.id, style: { fontSize: 12, lineHeight: 1.7 } }, `· ${String(e.at ?? '').slice(0, 10)} ${e.summary}`))
                  : h('div', { style: S.hint }, L('暂无经历。', 'No episodes yet.')),
              ),
              h(
                'div',
                { style: { ...S.card } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, `相关记忆（${(personMemories ?? []).length}）`),
                personMemories === null
                  ? SkeletonBlock({ rows: 2 })
                  : (personMemories ?? []).length
                    ? (personMemories ?? []).map((m) =>
                        h(
                          'div',
                          { key: m.id, style: { fontSize: 12, lineHeight: 1.7, padding: '3px 0' } },
                          h('span', { style: { color: C.dim, marginRight: 6 } }, String(m.at ?? '').slice(0, 10)),
                          m.gist ?? m.title ?? m.quote ?? L('(无摘要)', '(no summary)'),
                          m.sensitivity && m.sensitivity !== 'normal' ? h('span', { style: { ...S.hint, marginLeft: 6 } }, `（${m.sensitivity}）`) : null,
                        ),
                      )
                    : EmptyState({ icon: 'memory', title: '暂无关联记忆。', compact: true }),
              ),
            )
          }
          const list = peopleData ?? []
          return h(
            'div',
            null,
            h(Info, { text: '人物档案：点开一个人看事实、印象、共同经历和相关记忆。删除是硬删（owner 不可删）。' }),
            list.length
              ? list.map((p) =>
                  h(
                    'div',
                    { key: p.id, style: { ...S.card, marginTop: 8, cursor: 'pointer' }, onClick: () => openPerson(p.id) },
                    h(
                      'div',
                      { style: { ...S.row, justifyContent: 'space-between' } },
                      h('div', { style: { fontSize: 12, fontWeight: 600 } }, `${p.name ?? p.id}${p.role === 'owner' ? L('（你）', '(you)') : ''}`),
                      h('div', { style: S.hint }, `${p.facts ?? 0} 条事实 · 详情 →`),
                    ),
                  ),
                )
              : EmptyState({ icon: 'cards', title: '暂无人物。', compact: true }),
          )
        }

      // ── 通道（v42 F54/F55）：状态 + 令牌；都按需加载，不预取 ──
      const channelView = () => h('div', { 'data-view': 'channel', 'data-code-split': CODE_SPLIT.available ? 'chunk' : 'unavailable', 'data-split-mode': CODE_SPLIT.mode },
        h(Info, { text: '通道是对外收发消息的适配器。默认全关、默认干跑；令牌明文只在轮换时显示一次，配置里只存哈希。' }),
        channelStatusError
          ? h('div', { style: S.error, role: 'alert', display: 'flex', gap: SPACE.sm, alignItems: 'center', flexWrap: 'wrap' }, '通道状态加载失败：' + channelStatusError + ' ', h('button', { style: S.linkBtn, onClick: loadChannelStatus, 'data-retry': 'retry-channel' }, '就地重试'))
          : null,
        ChannelStatusView({
          data: channelStatus,
          busy: channelStatusBusy,
          onRefresh: loadChannelStatus,
          onToggle: async (id, cfg, enabled) => {
            try {
              const r = await call('api/dsh-mind/channels', { op: 'setConfig', config: { channels: { [id]: { ...cfg, enabled } } } })
              if (!r.ok) throw new Error(r.error ?? '失败')
              await loadChannelStatus()
            } catch (e) { setChannelStatusError('开关失败：' + (e.message ?? e)) }
          },
          onRetry: async (id) => {
            try {
              const r = await call('api/dsh-mind/channels', { op: 'retry', id })
              if (!r.ok) throw new Error(r.error ?? '重试失败')
              await loadChannelStatus()
            } catch (e) { setChannelStatusError('重试失败：' + (e.message ?? e)) }
          },
          onToken: () => loadTokenPanel(tokenChannel),
          onOpenChannels: () => setCardTab('more'),
        }),
        tokenError ? h('div', { style: S.error, role: 'alert', display: 'flex', gap: SPACE.sm, alignItems: 'center', flexWrap: 'wrap' }, '令牌操作失败：' + tokenError, h('button', { style: S.linkBtn, onClick: () => loadTokenPanel(tokenChannel), 'data-retry': 'retry-token' }, '就地重试')) : null,
        TokenPanelView({
          channel: tokenChannel,
          channels: ['qq', 'bili', 'wechat', 'douyin'],
          status: tokenStatus,
          items: tokenItems,
          plain: tokenPlain,
          busy: tokenBusy,
          open: tokenOpen,
          onOpen: () => loadTokenPanel(tokenChannel),
          onChannel: (ch) => { setTokenChannel(ch); setTokenPlain(''); loadTokenPanel(ch) },
          onRotate: () => rotateTokenUi(tokenChannel),
          onRevoke: (v) => revokeTokenUi(v),
          onCopy: (t) => copyValue(t, 'token 已复制，请保存到 NapCat 配置'),
          onDismissPlain: () => setTokenPlain(''),
        }),
        h('div', { style: { ...S.hint, marginTop: SPACE.sm } }, '安全口径：撤销立即失效；轮换后旧 token 在宽限期内仍可用，到期自动过期。诊断包与日志都不含 token 明文。'))

      // ── 运行状态（§9.1 观测台）────────────────────────────
      const statusView = () => {
        if (!status) return SkeletonCard({ lines: 3 })
        const g = status.growth ?? {}
        const pj = status.projection ?? {}
        const led = status.ledger ?? {}
        const cards = status.cards ?? {}
        return h(
          'div',
          { 'data-code-split': CODE_SPLIT.available ? 'chunk' : 'unavailable', 'data-split-mode': CODE_SPLIT.mode },
          h(
            'div',
            { style: { ...S.card, background: C.bg2, marginBottom: 12 } },
            kv(L('成长阶段', 'Growth stage'), g.stage ?? '—', '她当前处在哪一阶。阶段由证据累积推进，不是我们手写的。'),
            kv(L('已完成', 'Completed'), g.completed ?? '—'),
            kv('状态脏标记', g.dirty ? 'dirty' : 'clean', 'dirty 表示派生数据落后于事件真源，需要一次重算。'),
            pj.lag !== undefined
              ? kv('投影 lag', pj.lag, '事件真源已提交、派生索引还没跟上的条数。lag 为 0 才算一致。')
              : null,
            kv('投影状态', pj.ok === false ? `不一致（${pj.note ?? ''}）` : '一致'),
            status.mood
              ? kv(
                  '心情',
                  `${status.mood.band === 'low' ? '低落' : status.mood.band === 'high' ? '不错' : '平静'}（主动性×${status.mood.initiative ?? 1}）`,
                  '情绪从 7 天内的事件推导，只影响句长/语气词/主动性，不影响安全与召回。',
                )
              : null,
          ),
          h(
            'div',
            { style: { ...S.card, marginBottom: 12 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, '账本与存储'),
            kv('账本条数', led.entries ?? 0, '撤回/再授权等操作都写在这里，带链式校验。'),
            kv('最后一条', led.lastAt ? `${led.lastAction ?? '?'} · ${String(led.lastAt).slice(0, 19).replace('T', ' ')}` : L('（空）', '(empty)')),
            kv(L('schema 版本', 'Schema version'), status.schemaVersion ?? '—'),
            kv(
              '回合 trace',
              status.traces ? `${status.traces.count ?? 0} 条${status.traces.lastAt ? ` · 最近 ${String(status.traces.lastAt).slice(5, 16).replace('T', ' ')}` : ''}` : '—',
              '每轮一条，只存查询哈希与计数，不存原文；可在 traces 路由里读回或清理。',
            ),
            kv('算法 / 配置版本', `${status.params?.algorithmVersion ?? '—'} / ${status.params?.configVersion ?? '—'}`),
          ),
          h(
            'div',
            { style: S.card },
            h(
              'div',
              { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } },
              '最近失败',
              h(Info, { text: '面板调接口时返回 ok:false 的记录（最多 20 条，这里显示最近 5 条）。只记位置、错误码和一句话，不记正文。' }),
            ),
            (status.recentFailures ?? []).length
              ? (status.recentFailures ?? []).map((f, i) =>
                  h(
                    'div',
                    { key: i, style: { fontSize: 11, color: C.dim, lineHeight: 1.7 } },
                    `${String(f.at ?? '').slice(11, 19)} · ${f.where} · ${f.code}`,
                    f.message ? h('span', { style: { color: C.faint } }, ` — ${f.message}`) : null,
                  ),
                )
              : h('div', { style: { fontSize: 11, color: C.faint } }, L('无', 'None')),
          ),
          h(
            'div',
            { style: S.card },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, L('人物卡', 'Cards')),
            kv('总 / 可用 / 已绑定', `${cards.total ?? 0} / ${cards.free ?? 0} / ${cards.bound ?? 0}`),
            kv(
              '待删除',
              (status.pendingDeletes ?? []).length
                ? `${(status.pendingDeletes ?? []).length} 张（待清理）`
                : L('无', 'None'),
              '被标记删除的卡记忆目录；句柄空闲时会立即清理，否则下次启动再清。',
            ),
          ),
          h(
            'div',
            { style: S.card },
            h(
              'div',
              { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } },
              '待采集指标（不作发布门）',
              h(Info, { text: '这七项需要外部基线或人工标注，当前一律 blocked；这里只说明怎么采，不给假数值。代理指标见 npm run metrics:proxy。' }),
            ),
            (status.pendingMetrics ?? []).length
              ? (status.pendingMetrics ?? []).map((m, i) =>
                  h('div', { key: i, style: { fontSize: 11, color: C.dim, lineHeight: 1.7 } }, `${m.id} · ${m.name}：${m.how}`),
                )
              : h('div', { style: { fontSize: 11, color: C.faint } }, '（接口未返回清单）'),
          ),
          h(
            'div',
            { style: { ...S.row, marginTop: 10, flexWrap: 'wrap' } },
            h('button', { style: S.ghost, onClick: () => { setAdvanced(true); setTab('channel'); if (!channelStatus) loadChannelStatus() } }, '打开通道状态面板'),
            h('span', { style: S.hint }, '配置 / 健康 / 收发箱 / 令牌版本；都按需加载。')),
          h(
            'div',
            { style: { ...S.hint, marginTop: 10 } },
            '这些数据是只读的：观测台不修改任何状态。',
          ),
        )
      }

      // ── 参数 ────────────────────────────────────────────
      const paramsView = () => {
        if (!params) return SkeletonBlock({ rows: 4 })
        const groups = { scoring: [], presence: [], archive: [] }
        const all = params.descriptors ?? []
        const q = paramQ.trim().toLowerCase()
        for (const d of all) {
          // v42 F63：设置页搜索（名称 / key / 说明都能匹配）
          if (q && !`${d.key} ${d.label} ${d.desc}`.toLowerCase().includes(q)) continue
          const g = d.key.startsWith('scoring.') ? 'scoring' : d.key.startsWith('archive.') ? 'archive' : 'presence'
          groups[g].push(d)
        }
        const shown = groups.scoring.length + groups.presence.length + groups.archive.length
        const fmt = (d) => {
          if (d.key.endsWith('Ms')) return `${d.value}（${Math.round(d.value / 60000)} 分钟）`
          if (d.key.endsWith('Min')) {
            const m = Number(d.value)
            return `${m}（${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}）`
          }
          return d.value
        }
        const rangeError = (d) => {
          const raw = paramEdit[d.key]
          if (raw === undefined || raw === '') return ''
          const v = Number(raw)
          if (!Number.isFinite(v) || v < d.min || v > d.max) return `超出范围 ${d.min} – ${d.max}`
          return ''
        }
        const group = (title, list) =>
          list.length === 0
            ? null
            : h(
                'div',
                { style: { marginBottom: 14 }, 'data-param-group': title },
                h('div', { style: { fontSize: 12, fontWeight: 600, margin: '2px 0 6px' } }, title),
                ...list.map((d) => {
                  const err = rangeError(d)
                  return h('div', { key: d.key, style: { ...S.row, padding: '4px 0', alignItems: 'center', borderBottom: `1px solid ${C.border}`, flexWrap: 'wrap' } },
                    h('div', { style: { flex: 1, minWidth: 0 } },
                      h('div', { style: { fontSize: 12 } }, d.label, ' ', h(Info, { text: d.desc + '\n可填范围：' + d.min + ' – ' + d.max })),
                      h('div', { style: S.hint }, `当前 ${fmt(d)}；范围 ${d.min} – ${d.max}`),
                      FieldError({ text: err })),
                    (d.min === 0 && d.max === 1)
                      ? h('input', { type: 'checkbox', 'aria-label': d.label, checked: Number(paramEdit[d.key] ?? d.value) === 1, onChange: (ev) => saveParam(d, ev.target.checked ? '1' : '0') })
                      : h('input', { style: { ...S.input, width: 84 }, type: 'number', 'aria-label': d.label, 'aria-invalid': Boolean(err), value: paramEdit[d.key] ?? String(d.value), onChange: (ev) => setParamEdit((x) => ({ ...x, [d.key]: ev.target.value })) }),
                    h('button', { style: S.ghost, onClick: () => saveParam(d), disabled: Boolean(err) }, L('保存', 'Save')),
                  )
                }),
              )
        return h(
          'div',
          null,
          h(
            'div',
            { style: { ...S.card, background: C.bg2, marginBottom: 12 } },
            kv(L('算法版本', 'Algorithm version'), params.versions.algorithmVersion, '参数 + 算法版本一起算出来的指纹；参数一变它就变。'),
            kv(L('配置版本', 'Config version'), params.versions.configVersion, '只反映"覆盖来源"（params.json / 环境变量）的内容指纹。'),
            kv(L('来源', 'Source'), (params.sources ?? []).join(' → '), '默认值 ← 数据根/params.json ← 环境变量 DSH_MIND_PARAMS。'),
            (params.warnings ?? []).length
              ? h('div', { style: { ...S.hint, color: '#9a6700', marginTop: 6 } }, ...params.warnings.map((w, i) => h('div', { key: i }, `· ${w}`)))
              : h('div', { style: { ...S.hint, marginTop: 6 } }, L('无告警', 'No warnings')),
          ),
          paramNotice ? h('div', { style: { ...S.hint, marginBottom: 8, color: C.accent } }, paramNotice) : null,
          h('div', { style: { ...S.row, marginBottom: 8, flexWrap: 'wrap' } },
            h(Icon, { name: 'search', size: 13, color: C.faint }),
            h('input', { style: { ...S.input, flex: 1, minWidth: 140 }, placeholder: '搜索设置：名称 / key / 说明', value: paramQ, onChange: (ev) => setParamQ(ev.target.value), 'aria-label': '搜索设置项' }),
            h('span', { style: S.hint, 'data-param-count': shown }, `${shown} / ${all.length} 项`),
            q ? h('button', { style: S.ghost, onClick: () => setParamQ('') }, '清空搜索') : null),
          h('div', { style: S.sectionTitle }, '数据与导出'),
          h('div', { style: { ...S.row, marginBottom: 8 } }, h('button', { style: S.ghost, onClick: exportSettings }, L('导出设置', 'Export settings')), h('button', { style: S.ghost, onClick: importSettings }, L('导入设置', 'Import settings'))),
          shown === 0
            ? EmptyState({ icon: 'search', title: '没有匹配的设置项', hint: '换个关键词，或清空搜索看全部参数。', action: h('button', { style: S.ghost, onClick: () => setParamQ('') }, '清空搜索') })
            : h('div', null,
                group(L('检索与排序（scoring）', 'Search & ranking (scoring)'), groups.scoring),
                group(L('在场与主动性（presence）', 'Presence & initiative (presence)'), groups.presence),
                group(L('档案与编辑（archive）', 'Archive & editing (archive)'), groups.archive)),
          h(
            'div',
            { style: { ...S.hint, paddingTop: 10, borderTop: `1px solid ${C.border}` } },
            '改参数：在上面直接填数字保存（写入 <数据根>/params.json）；环境变量 DSH_MIND_PARAMS 优先级更高，会盖过面板。',
          ),
          GlossaryCard({}),
        )
      }

      const themeAttr = themeMode
      CURRENT_THEME = themeAttr
      const commandItems = commandList().filter((x) => !commandQ.trim() || x.label.includes(commandQ.trim()))
      const commandPalette = commandOpen
        ? portal(
            h(
              'div',
              {
                className: 'dsh-mind-page',
                'data-theme': themeAttr,
                style: { position: 'fixed', inset: 0, zIndex: TOKENS.z.portal, background: C.overlay, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '12vh' },
                onClick: () => setCommandOpen(false),
                role: 'presentation',
              },
              h(
                'div',
                {
                  role: 'dialog',
                  'aria-modal': 'true',
                  'aria-label': '命令面板',
                  style: { width: 'min(520px, 92vw)', maxHeight: '70vh', overflow: 'auto', background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.xl, boxShadow: TOKENS.shadow.pop, padding: 12 },
                  onClick: (ev) => ev.stopPropagation(),
                },
                h(
                  'div',
                  { style: { ...S.row, marginBottom: 8 } },
                  h(Icon, { name: 'command', size: 15, color: C.accent }),
                  h('div', { style: { ...S.h2, flex: 1 } }, '命令面板'),
                  h('span', { style: S.hint }, 'Ctrl+K'),
                ),
                h('input', {
                  ref: commandInputRef,
                  autoFocus: true,
                  style: S.input,
                  placeholder: '输入命令…（Enter 执行第一个，Esc 关闭）',
                  value: commandQ,
                  onChange: (ev) => setCommandQ(ev.target.value),
                  'aria-label': '命令输入',
                  onKeyDown: (ev) => {
                    if (ev.key === 'Escape') setCommandOpen(false)
                    if (ev.key === 'Enter') {
                      const first = commandItems[0]
                      if (first) {
                        setCommandOpen(false)
                        setCommandQ('')
                        first.run()
                      }
                    }
                  },
                }),
                h('div', { style: { ...S.hint, margin: '6px 0' } }, `${commandItems.length} 个命令`),
                commandItems.length
                  ? commandItems.map((x) => h(
                      'button',
                      {
                        key: x.label,
                        className: 'dsh-mind-palette-item',
                        style: { ...S.ghost, display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', marginBottom: 2 },
                        onClick: () => { setCommandOpen(false); setCommandQ(''); x.run() },
                      },
                      h(Icon, { name: x.icon ?? 'spark', size: 13, color: C.faint }),
                      h('span', null, x.label),
                    ))
                  : EmptyState({ icon: 'search', title: '没有匹配的命令。', compact: true }),
                h('div', { style: { ...S.hint, marginTop: 8, borderTop: `1px solid ${C.border}`, paddingTop: 6 } }, '提示：先点「高级」再搜索，能直达运行状态 / 数据 / 导入等页。'),
              ),
            ),
          )
        : null

      return h(
        'div',
{ id: 'dsh-mind-main', className: 'dsh-mind-page', 'data-theme': themeAttr, 'data-view': tab, 'data-layout': narrow ? 'narrow' : 'wide', 'data-breakpoint': 'js', role: 'region', 'aria-label': '心智中心', style: S.page },
        // v42 F65：键盘用户可跳过的第一项
        h('a', { href: '#dsh-mind-main', className: 'dsh-mind-skip' }, '跳到主要内容'),
        h(
          'div',
          { style: S.header, className: 'dsh-mind-header' },
          h('div', { style: S.title }, L('心智中心', 'Mind Center')),
          h('input', { ref: searchRef, style: { ...S.input, width: 180, marginLeft: 8 }, className: 'dsh-mind-search', placeholder: '搜索卡/记忆/人物（/）', value: searchQ, onChange: (e) => runSearch(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') rememberSearch(e.target?.value ?? searchQ) }, 'aria-label': '全局搜索' }),
          h('button', { style: S.iconBtn, 'aria-label': '命令面板', title: '命令面板 (Ctrl+K)', onClick: () => { setCommandOpen(true); setCommandQ('') } }, h(Icon, { name: 'command', size: 15, color: C.text })),
          h('button', { style: { ...S.ghost, fontSize: 11 }, onClick: () => setPersonaMode((v) => !v), title: '隐藏/显示管理页签' }, personaMode ? '管理模式' : '人物模式'),
          h('button', { style: { ...S.ghost, display: 'inline-flex', alignItems: 'center', gap: 4 }, 'aria-label': '主题', title: '切换主题：自动 / 浅色 / 深色', onClick: cycleTheme },
            h(Icon, { name: 'theme', size: 13, color: C.dim }), '主题：' + THEME_LABEL[themeMode]),
          h('button', { style: S.iconBtn, 'aria-label': '快捷键与帮助', title: '快捷键与术语（?）', onClick: () => setHelpOpen(true) }, '?'),
          features?.notices !== false ? h('button', { style: S.ghost, onClick: () => { setNoticeOpen((v) => !v); loadNotices() } }, L('通知', 'Notices') + (notices?.due ? ' (' + notices.due + ')' : '')) : null,
          noticeOpen ? h('div', { style: { position: 'fixed', top: 52, right: 20, width: 300, maxHeight: '60vh', overflow: 'auto', zIndex: 51, background: C.bg, border: '1px solid ' + C.border, borderRadius: 8, padding: 10, boxShadow: '0 8px 24px rgba(0,0,0,.18)' } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, L('通知', 'Notices')),
            h('button', { style: S.ghost, onClick: enableSystemNotify }, sysNotify === 'granted' ? '系统通知已开启（去浏览器关闭）' : sysNotify === 'denied' ? '系统通知被拒绝' : '开启系统通知'),
            h('div', { style: { ...S.row, marginBottom: 4 } }, h('label', { style: { display: 'flex', gap: 4, alignItems: 'center' } }, h('input', { type: 'checkbox', checked: quietPrefs?.enabled === true, onChange: (e) => saveQuiet({ enabled: e.target.checked }) }), '免打扰'), h('input', { style: { ...S.input, width: 64 }, type: 'number', min: 0, max: 23, value: quietPrefs?.start ?? 23, onChange: (e) => saveQuiet({ start: Number(e.target.value) }) }), h('span', { style: S.hint }, '至'), h('input', { style: { ...S.input, width: 64 }, type: 'number', min: 0, max: 23, value: quietPrefs?.end ?? 7, onChange: (e) => saveQuiet({ end: Number(e.target.value) }) })), notices?.quiet ? h('div', { style: S.hint }, '夜间静默：只显示到期通知。') : null,
            (notices?.items ?? []).length ? (notices.items ?? []).map((x, i) => h('div', { key: i, style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '4px 0', color: x.urgent ? C.text : C.dim } }, h('span', { style: { flex: 1 } }, (x.urgent ? '⏰ ' : '') + x.kind + '：' + String(x.text).slice(0, 50)), h('button', { style: S.ghost, onClick: () => snoozeNoticeUi(x.key) }, '稍后'), h('button', { style: S.ghost, onClick: () => dismissNoticeUi(x.key) }, L('忽略', 'Ignore')))) : EmptyState({ title: '没有新通知。', inline: true })) : null,
          searchOpen ? h('div', { style: { position: 'fixed', top: 52, left: 20, right: 20, maxHeight: '60vh', overflow: 'auto', zIndex: 50, background: C.bg, border: '1px solid ' + C.border, borderRadius: 8, padding: 10, boxShadow: '0 8px 24px rgba(0,0,0,.18)' } },
            !searchQ.trim() && (recentSearches.length || favSearches.length) ? h('div', { style: { marginBottom: 6 } },
              recentSearches.length ? h('div', null, h('div', { style: S.hint }, '最近搜索'), recentSearches.map((s) => h('button', { key: 'r' + s, style: S.ghost, onClick: () => { setSearchQ(s); runSearch(s) } }, s))) : null,
              favSearches.length ? h('div', null, h('div', { style: S.hint }, '收藏'), favSearches.map((s) => h('button', { key: 'f' + s, style: S.ghost, onClick: () => { setSearchQ(s); runSearch(s) } }, s))) : null) : null,
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 4 } }, '命令'),
            commandList().filter((x) => !searchQ.trim() || x.label.includes(searchQ.trim())).map((x) => h('button', { key: x.label, style: { ...S.ghost, display: 'block', width: '100%', textAlign: 'left', marginBottom: 2 }, onClick: () => { setSearchOpen(false); setSearchQ(''); x.run() } }, x.label)),
            searchQ.trim() ? h('button', { style: { ...S.ghost, marginBottom: 4 }, onClick: () => toggleFavSearch(searchQ) }, favSearches.includes(searchQ) ? '取消收藏' : '收藏当前') : null,
            searchRes ? h('div', { style: S.hint }, '卡 ' + (searchRes.cards?.length ?? 0) + ' · 记忆 ' + (searchRes.memories?.length ?? 0) + ' · 人物 ' + (searchRes.persons?.length ?? 0)) : null,
            (searchRes?.cards ?? []).map((x) => h('button', { key: 'c' + x.id, style: { ...S.ghost, display: 'block', width: '100%', textAlign: 'left', marginBottom: 2 }, onClick: () => { setSearchOpen(false); setSearchQ(''); openCardDetail(x.id) } }, '卡：' + x.name + (x.oneLine ? ' · ' + x.oneLine : ''))),
            (searchRes?.memories ?? []).map((x) => h('div', { key: 'm' + x.id, style: { fontSize: 12, padding: '4px 0' } }, '记忆：' + (x.cardName ? '[' + x.cardName + '] ' : '') + String(x.gist).slice(0, 80))),
            (searchRes?.persons ?? []).map((x) => h('div', { key: 'p' + x.id, style: { fontSize: 12, padding: '4px 0' } }, '人物：' + x.name))) : null,
          I18N_ENABLED ? h('button', { style: { ...S.ghost, marginLeft: 8, fontSize: 11 }, 'aria-label': 'switch-language', onClick: () => { const next = lang === 'en' ? 'zh' : 'en'; setLang(next); try { localStorage.setItem('dsh-mind.lang', next) } catch { /* ignore */ } } }, lang === 'en' ? '中文' : 'EN') : null,
          h(
            'div',
            { style: S.tabs, className: 'dsh-mind-tabs', role: 'tablist', 'aria-label': '主页面切换' },
              h('div', { className: 'dsh-mind-nav-group', style: { ...S.tabs, flexWrap: 'wrap', gap: 4, marginBottom: 2 } },
                h('button', { style: { ...S.ghost, fontSize: 10, width: 18, padding: 0 }, 'aria-label': '折叠人物', onClick: () => setNavCollapsed((v) => ({ ...v, people: !v.people })) }, navCollapsed.people ? '▸' : '▾'),
                h('span', { className: 'dsh-mind-nav-label', style: { ...S.hint, width: narrow ? '100%' : 34, whiteSpace: 'nowrap' } }, '人物'),
                h('span', { style: { display: navCollapsed.people ? 'none' : 'contents' } }, h('button', { style: S.tab(tab === 'cards'), onClick: () => setTab('cards') }, '人物卡'),
                h('button', { style: S.tab(tab === 'rooms'), onClick: () => setTab('rooms') }, '房间模式'))),
              h('div', { className: 'dsh-mind-nav-group', style: { ...S.tabs, flexWrap: 'wrap', gap: 4, marginBottom: 2 } },
                h('button', { style: { ...S.ghost, fontSize: 10, width: 18, padding: 0 }, 'aria-label': '折叠内心', onClick: () => setNavCollapsed((v) => ({ ...v, inner: !v.inner })) }, navCollapsed.inner ? '▸' : '▾'),
                h('span', { className: 'dsh-mind-nav-label', style: { ...S.hint, width: narrow ? '100%' : 34, whiteSpace: 'nowrap' } }, '内心'),
                h('span', { style: { display: navCollapsed.inner ? 'none' : 'contents' } }, h('button', { style: S.tab(tab === 'emotion'), onClick: () => setTab('emotion') }, '情绪'),
                h('button', { style: S.tab(tab === 'style'), onClick: () => setTab('style') }, '风格'))),
              h('div', { className: 'dsh-mind-nav-group', style: { ...S.tabs, flexWrap: 'wrap', gap: 4, marginBottom: 2 } },
                h('button', { style: { ...S.ghost, fontSize: 10, width: 18, padding: 0 }, 'aria-label': '折叠记忆', onClick: () => setNavCollapsed((v) => ({ ...v, memory: !v.memory })) }, navCollapsed.memory ? '▸' : '▾'),
                h('span', { className: 'dsh-mind-nav-label', style: { ...S.hint, width: narrow ? '100%' : 34, whiteSpace: 'nowrap' } }, '记忆'),
                h('span', { style: { display: navCollapsed.memory ? 'none' : 'contents' } }, h('button', { style: S.tab(tab === 'host'), onClick: () => { setTab('host'); if (!hostPerson) loadHostArchive() } }, '宿主档案'),
                h('button', { style: S.tab(tab === 'import'), onClick: () => setTab('import') }, '学习'))),
              h('div', { className: 'dsh-mind-nav-group', style: { ...S.tabs, flexWrap: 'wrap', gap: 4, marginBottom: 2 } },
                h('button', { style: { ...S.ghost, fontSize: 10, width: 18, padding: 0 }, 'aria-label': '折叠频道', onClick: () => setNavCollapsed((v) => ({ ...v, channel: !v.channel })) }, navCollapsed.channel ? '▸' : '▾'),
                h('span', { className: 'dsh-mind-nav-label', style: { ...S.hint, width: narrow ? '100%' : 34, whiteSpace: 'nowrap' } }, '频道'),
                h('span', { style: { display: navCollapsed.channel ? 'none' : 'contents' } }, h('button', { style: S.tab(tab === 'channel'), onClick: () => { setTab('channel'); if (!channelStatus) loadChannelStatus() } }, '频道配置'),
                h('button', { style: S.tab(tab === 'review'), onClick: () => setTab('review') }, '审核'))),
              h('div', { className: 'dsh-mind-nav-group', style: { ...S.tabs, flexWrap: 'wrap', gap: 4, marginBottom: 2 } },
                h('span', { className: 'dsh-mind-nav-label', style: { ...S.hint, width: narrow ? '100%' : 34, whiteSpace: 'nowrap' } }, '系统'),
                h('button', { style: S.tab(advanced), onClick: () => setAdvanced((v) => !v) }, '高级')),
            ),
          h('div', { style: { ...S.tabs, marginTop: 4, display: advanced ? 'flex' : 'none' } },
            h('button', { style: S.tab(tab === 'rooms'), onClick: () => setTab('rooms') }, '房间模式'),
            personaMode ? null : h('button', { style: S.tab(tab === 'params'), onClick: () => setTab('params') }, '参数'),
            h('button', { style: S.tab(tab === 'status'), onClick: () => setTab('status') }, '运行状态'),
            h('button', { style: S.tab(tab === 'checkup'), onClick: () => setTab('checkup') }, '体检'),
            h('button', { style: S.tab(tab === 'data'), onClick: () => setTab('data') }, '数据'),
            h('button', { style: S.tab(tab === 'plugin'), onClick: () => setTab('plugin') }, '插件'),
            h('button', { style: S.tab(tab === 'onboard'), onClick: () => setTab('onboard') }, '首启'),
          ),
          h('div', { style: { flex: 1 } }),
          h('button', { style: { ...S.ghost, display: 'inline-flex', alignItems: 'center', gap: 4 }, onClick: () => (tab === 'cards' ? loadCards() : tab === 'rooms' ? loadRooms() : loadParams()), disabled: busy },
            h(Icon, { name: 'refresh', size: 13, color: C.dim }), L('刷新', 'Refresh')),
        ),
        commandPalette,
        helpOpen
          ? portal(h('div', { className: 'dsh-mind-page', 'data-theme': themeAttr, style: { position: 'fixed', inset: 0, zIndex: TOKENS.z.portal, background: C.overlay, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '10vh' }, onClick: () => setHelpOpen(false), role: 'presentation' },
            h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '快捷键与术语帮助', style: { width: 'min(560px, 92vw)', maxHeight: '76vh', overflow: 'auto', background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.xl, boxShadow: TOKENS.shadow.pop, padding: 14 }, onClick: (ev) => ev.stopPropagation() },
              h('div', { style: { ...S.row, marginBottom: 8 } }, h(Icon, { name: 'command', size: 15, color: C.accent }), h('div', { style: { ...S.h2, flex: 1 } }, '帮助'), h('button', { style: S.ghost, onClick: () => setHelpOpen(false) }, '关闭')),
              ShortcutHelp({}),
              ShortcutSettings({ shortcuts, onChange: updateShortcut, onSave: saveShortcuts, onReset: resetShortcuts }),
              h('div', { 'data-code-split': CODE_SPLIT.available ? 'chunk' : 'unavailable', 'data-split-mode': CODE_SPLIT.mode, style: { ...S.hint, marginTop: 8, borderTop: `1px solid ${C.border}`, paddingTop: 6 } },
                CODE_SPLIT.available ? '重型面板已按 chunk 动态加载。' : '代码分包：不可用（' + CODE_SPLIT.reason + '）。已改为同 bundle 按需渲染，不假装已分包。'),
              h('div', { style: { ...S.hint, marginTop: 8 } }, '提示：按 Esc 关闭；g 开头连按可以跳页。'))))
          : null,
        h(
          'div',
          { style: S.body, className: 'dsh-mind-body', id: 'dsh-mind-body' },
          error
            ? h('div', { style: S.error, role: 'alert' }, `请求失败：${error}`, ' ',
              h('button', { style: S.linkBtn, onClick: () => { setError(null); if (cardDetail) loadCardDetail(cardDetail); else if (tab === 'params') loadParams(); else if (tab === 'rooms') loadRooms(); else if (tab === 'channel') loadChannelStatus(); else if (tab === 'status') loadStatus(); else loadCards() } }, '就地重试'))
            : null,
            // v42 F60：Toast 栈，可撤销（撤销动作走真实反向接口）
            ToastStack({ items: toasts, onDismiss: dismissToast, onUndo: undoToast }),
            // v42 F65：常驻读屏播报区（没有 toast 时也存在，保证 aria-live 不丢）
            h('div', { className: 'dsh-mind-sr', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-live': '1' }, notice ? String(notice) : ''),
            confirmBox ? h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': confirmBox.title, style: { position: 'absolute', inset: 0, background: 'rgba(0,0,0,.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 } },
              h('div', { style: { background: C.bg, borderRadius: 12, padding: 16, width: 340, border: `1px solid ${C.border}`, boxShadow: '0 12px 40px rgba(0,0,0,.2)' } },
                h('div', { style: { fontSize: 14, fontWeight: 600, marginBottom: 6 } }, confirmBox.title),
                h('div', { style: { fontSize: 12, color: C.dim, marginBottom: 12, lineHeight: 1.6 } }, confirmBox.message),
                ConfirmDiff({ rows: confirmBox.diff ?? [] }),
                h('div', { style: { ...S.row, justifyContent: 'flex-end' } },
                  h('button', { style: S.ghost, onClick: () => setConfirmBox(null) }, L('取消', 'Cancel')),
                  h('button', { style: confirmBox.okLabel === '撤销' ? S.dangerBtn : S.dangerBtn, onClick: () => { const fn = confirmBox.onOk; setConfirmBox(null); try { fn?.() } catch { /* ignore */ } } }, confirmBox.okLabel ?? L('确认删除', 'Confirm delete'))))) : null,
          tab === 'cards' ? (wizard ? wizardView() : form ? formView() : cardDetail ? cardDetailView() : listView()) : tab === 'emotion' ? h(EmotionHubView, { call, cards }) : tab === 'style' ? h(StyleHubView, { call, cards }) : tab === 'review' ? h(ChannelReviewPanel, { call }) : tab === 'params' ? paramsView() : tab === 'rooms' ? roomsView() : tab === 'checkup' ? diagCheckupView() : tab === 'data' ? diagDataView() : tab === 'plugin' ? diagPluginView() : tab === 'host' ? hostView() : tab === 'status' ? statusView() : tab === 'channel' ? channelView() : tab === 'recall' ? recallView() : tab === 'import' ? importView() : onboardView(),
        ),
      )
    }

    /** 侧栏入口图标（v42 F39：与面板内图标同一套线性风格） */
    function MindIcon() {
      return h(
        'span',
        { 'aria-hidden': true, style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 18, color: C.dim } },
        h(Icon, { name: 'flower', size: 16, color: C.dim }),
        h('span', { style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } }, '心智中心'),
      )
    }

    /** 输入区小面板 */
    function CardDock({ sessionId }) {
      // v43 F37：dock 不在面板 DOM 里，自己订阅主题；切换后浮层不会再留浅色块。
      const [themeMode, setThemeMode] = React.useState(readThemeMode)
      React.useEffect(() => {
        const sync = (ev) => setThemeMode(ev?.detail && THEME_MODES.includes(ev.detail) ? ev.detail : readThemeMode())
        try {
          if (typeof window !== 'undefined' && typeof (window.addEventListener) === 'function') {
            window.addEventListener('storage', sync)
            window.addEventListener('dsh-mind:theme', sync)
          }
        } catch { /* ignore */ }
        return () => {
          try {
            if (typeof window !== 'undefined' && typeof (window.removeEventListener) === 'function') {
              window.removeEventListener('storage', sync)
              window.removeEventListener('dsh-mind:theme', sync)
            }
          } catch { /* ignore */ }
        }
      }, [])
      const narrow = useNarrow()
  React.useEffect(() => { try { if (sessionId) localStorage.setItem('dsh-mind.lastSession', String(sessionId)) } catch { /* ignore */ } }, [sessionId])
      const [open, setOpen] = React.useState(false)
      const [cardName, setCardName] = React.useState(null)
      const [myCard, setMyCard] = React.useState(null)
      const [cardsAll, setCardsAll] = React.useState([])
      const [citation, setCitation] = React.useState(null)
      const [room, setRoom] = React.useState(null)
      const [mode, setMode] = React.useState(null) // null=普通聊天（不显示）/ card / room
      const [roomName, setRoomName] = React.useState('')
      const [picker, setPicker] = React.useState(false)
      const [picked, setPicked] = React.useState([])
      const [busy, setBusy] = React.useState(false)
      const [settingsOpen, setSettingsOpen] = React.useState(false)
      const [rf, setRf] = React.useState({ auto: false, cap: 0, cooldownMs: 0, stopWords: '' })
      const [newMember, setNewMember] = React.useState('')
      React.useEffect(() => { if (!room) return; setRf({ auto: Boolean(room.auto), cap: Number(room.cap ?? 0), cooldownMs: Number(room.cooldown_ms ?? 0), stopWords: (room.stop_words ?? []).join('，') }) }, [room])
      const saveRoomSettings = async () => { setBusy(true); try { const r = await call('api/dsh-mind/rooms', { op: 'setOptions', id: room.id, auto: rf.auto, cap: Number(rf.cap) || 0, cooldownMs: Number(rf.cooldownMs) || 0, stopWords: String(rf.stopWords).split(/[，,]/).map((x) => x.trim()).filter(Boolean) }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setRoom(r.room); setSettingsOpen(false) } catch (e) { setCardName('房间设置失败：' + String(e.message ?? e)) } finally { setBusy(false) } }
      const saveMembers = async (ids) => { setBusy(true); try { const r = await call('api/dsh-mind/rooms', { op: 'setParticipants', id: room.id, participants: ids }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setRoom(r.room) } catch (e) { setCardName('加人失败：' + String(e.message ?? e)) } finally { setBusy(false) } }
      const clearRoomMessages = async () => { setBusy(true); try { const r = await call('api/dsh-mind/rooms', { op: 'clearMessages', id: room.id }); if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed')); setSettingsOpen(false) } catch (e) { setCardName(L('清空失败：', 'Clear failed: ') + String(e.message ?? e)) } finally { setBusy(false) } }
      React.useEffect(() => {
        let alive = true
        ;(async () => {
          if (!myCard?.id) { setCitation(null); return }
          try { const r = await call('api/dsh-mind/cards', { op: 'lastCitation', id: myCard.id }); if (alive && r.ok) setCitation(r.citation) } catch { /* ignore */ }
        })()
        return () => { alive = false }
      }, [myCard?.id])

      React.useEffect(() => {
        let alive = true
        ;(async () => {
          if (!sessionId) return
          try {
            const r = await call('api/dsh-mind/cards', { op: 'list' })
            if (!alive || !r.ok) return
            const all = r.cards ?? []
            const mine = all.find((c) => c.session && c.session === sessionId)
            setMyCard(mine ?? null)
            setCardName(mine ? mine.name : null)
            setCardsAll(all.filter((c) => c.bound))
            const rm = await call('api/dsh-mind/rooms', { op: 'bySession', sessionId })
            if (alive && rm.ok) setRoom(rm.room)
            const which = mine ? 'card' : rm.ok && rm.room ? 'room' : null
            if (alive) {
              setRoomName(rm.ok && rm.room ? rm.room.name : '')
              setMode(which)
            }
          } catch {
            /* 取不到就退回「她」 */
          }
        })()
        return () => {
          alive = false
        }
      }, [sessionId])
      const [pos, setPos] = React.useState({ bottom: 0, left: 0 })
      const anchor = React.useRef(null)
      const placePanel = () => {
        const el = anchor.current
        if (!el || typeof el.getBoundingClientRect !== 'function' || typeof window === 'undefined') return
        const r = el.getBoundingClientRect()
        setPos({ bottom: Math.max(8, (window.innerHeight || 768) - r.top + 6), left: Math.max(8, Math.min(r.left, (window.innerWidth || 1024) - 260)) })
      }
      const box = {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '2px 8px',
        borderRadius: 999,
        fontSize: 12,
        lineHeight: '18px',
        color: C.dim,
        background: C.bg2,
        cursor: 'pointer',
        userSelect: 'none',
      }
      const panel = {
        position: 'fixed',
        bottom: pos.bottom,
        left: pos.left,
        width: 240,
        zIndex: 10000,
        padding: '8px 10px',
        borderRadius: 8,
        fontSize: 12,
        lineHeight: '1.6',
        color: C.text,
        background: C.bg,
        border: `1px solid ${C.border}`,
        boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
        whiteSpace: 'normal',
      }
      if (!mode) return null
      return h(
        'div',
        { ref: anchor, className: 'dsh-mind-page dsh-mind-dock', 'data-theme': themeMode, 'data-dock-layout': narrow ? 'narrow' : 'wide', style: { position: 'relative', display: 'inline-block' } },
        h(
          'div',
          {
            style: box,
            role: 'button',
            tabIndex: 0,
            'aria-expanded': open,
            onClick: () => {
              if (room) { setSettingsOpen(true); return } if (!open) placePanel()
              setOpen((v) => !v)
            },
            onKeyDown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                if (room) { setSettingsOpen(true); return } if (!open) placePanel()
                setOpen((v) => !v)
              }
            },
          },
          h('span', { 'aria-hidden': true }, '❀'),
          h('span', null, cardName || (mode === 'room' ? L('房间：', 'Room: ') + (roomName || '') : '她'))
        ),
        open
          ? portal(h(
              'div',
              { className: 'dsh-mind-page', 'data-theme': themeMode, style: { ...panel, width: narrow ? 'min(92vw, 300px)' : panel.width }, role: 'dialog', 'aria-label': '人物卡' },
              h(
                'div',
                { style: { fontWeight: 600, marginBottom: 4 } },
                cardName ? `本窗口：${cardName}` : mode === 'room' ? `房间：${roomName || ''}` : '本窗口暂无绑定人物卡'
              ),
              h('div', null, '左侧「心智中心」面板可查看/新建/编辑/删除；一个窗口绑一张卡。'),
              citation?.used?.length ? h('div', { style: { marginTop: 4, fontSize: 10, opacity: 0.8 } }, '最近依据：' + citation.used.map((x) => String(x.text ?? x.label ?? x.id ?? '')).filter(Boolean).slice(0, 2).join(' · ').slice(0, 120)) : null,
              room ? h('button', { style: { ...S.ghost, marginTop: 6, width: '100%' }, onClick: () => setSettingsOpen(true) }, L('房间设置', 'Room settings')) : null,
              room && (room.participants ?? []).length > 1
                ? h('div', { style: { marginTop: 4 } }, '同聊：' + (room.participants ?? []).map((id) => (cardsAll.find((c) => c.id === id)?.name ?? id)).join('、'))
                : null,
              picker && (myCard || mode === 'room')
                ? h('div', { style: { marginTop: 6 } },
                    cardsAll.filter((c) => c.id !== (myCard?.id ?? '')).length
                      ? cardsAll.filter((c) => c.id !== (myCard?.id ?? '')).map((c) => h('label', { key: c.id, style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '20px' } },
                          h('input', { type: 'checkbox', checked: picked.includes(c.id), onChange: (ev) => setPicked((xs) => ev.target.checked ? [...xs, c.id] : xs.filter((x) => x !== c.id)) }),
                          c.name))
                      : h('div', { style: { opacity: 0.7 } }, '没有其他已绑定的人物卡。'),
                    h('button', { style: { ...S.ghost, marginTop: 6 }, disabled: busy, onClick: async () => {
                      setBusy(true)
                      try {
                        const r = await call('api/dsh-mind/rooms', { op: 'attachRoom', sessionId, cardId: myCard?.id ?? null, participants: myCard ? [myCard.id, ...picked] : picked })
                        if (!r.ok) throw new Error(r.error ?? L('失败', 'Failed'))
                        setRoom(r.room)
                        setPicker(false)
                        setPicked([])
                      } catch (e) {
                        setCardName((myCard ? myCard.name : (roomName || L('房间', 'Room'))) + '（拉人失败：' + String(e.message ?? e) + '）')
                      } finally {
                        setBusy(false)
                      }
                    } }, busy ? L('保存中…', 'Saving…') : L('确定', 'OK')),
                  )
                : null,
              h('div', { style: { marginTop: 4, opacity: 0.75 } }, '也可以对我说：查一下人物卡 / 建一张新卡。'),
            ))
          : null,
        settingsOpen && room ? portal(h('div', { style: { position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' } }, h('div', { className: 'dsh-mind-page', 'data-theme': themeMode, role: 'dialog', 'aria-modal': 'true', 'aria-label': L('房间设置', 'Room settings'), style: { width: narrow ? 'min(92vw, 360px)' : 360, maxHeight: '80vh', overflow: 'auto', background: C.bg, border: '1px solid ' + C.border, borderRadius: 10, padding: 14, fontSize: 12 } }, h('div', { style: { fontWeight: 600, marginBottom: 8 } }, '房间设置（只在这个房间）'), h('div', { style: S.hint }, L('房间：', 'Room: ') + (room.name || '')), h('div', { style: { marginTop: 8, fontWeight: 600 } }, '参与者'), (room.participants ?? []).map((id) => h('div', { key: id, style: S.kv }, h('span', null, cardsAll.find((c) => c.id === id)?.name ?? id), h('button', { style: S.ghost, disabled: busy, onClick: () => saveMembers((room.participants ?? []).filter((x) => x !== id)) }, L('移除', 'Remove')))), h('div', { style: { ...S.row, marginTop: 4 } }, h('select', { style: { ...S.input, flex: 1 }, value: newMember, onChange: (e) => setNewMember(e.target.value) }, h('option', { value: '' }, '选择已绑定卡'), cardsAll.filter((c) => !(room.participants ?? []).includes(c.id)).map((c) => h('option', { key: c.id, value: c.id }, c.name))), h('button', { style: S.ghost, disabled: busy || !newMember, onClick: async () => { await saveMembers([...(room.participants ?? []), newMember]); setNewMember('') } }, L('加入', 'Add'))), h('div', { style: { marginTop: 10, fontWeight: 600 } }, '规则'), h('label', { style: { display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 } }, h('input', { type: 'checkbox', checked: rf.auto, onChange: (e) => setRf((x) => ({ ...x, auto: e.target.checked })) }), '自动接力'), h('div', { style: { ...S.row, marginTop: 4 } }, h('span', { style: S.hint }, '轮次上限'), h('input', { style: { ...S.input, width: 80 }, type: 'number', value: rf.cap, onChange: (e) => setRf((x) => ({ ...x, cap: e.target.value })) })), h('div', { style: { ...S.row, marginTop: 4 } }, h('span', { style: S.hint }, '冷却 ms'), h('input', { style: { ...S.input, width: 100 }, type: 'number', value: rf.cooldownMs, onChange: (e) => setRf((x) => ({ ...x, cooldownMs: e.target.value })) })), h('div', { style: { marginTop: 4 } }, h('div', { style: S.hint }, '停用词（逗号分隔）'), h('input', { style: { ...S.input, width: '100%' }, value: rf.stopWords, onChange: (e) => setRf((x) => ({ ...x, stopWords: e.target.value })) })), h('div', { style: { ...S.row, marginTop: 10 } }, h('button', { style: S.dangerBtn, disabled: busy, onClick: clearRoomMessages }, L('清空消息', 'Clear messages')), h('button', { style: { ...S.ghost, marginLeft: 'auto' }, onClick: () => setSettingsOpen(false) }, L('取消', 'Cancel')), h('button', { style: S.primary, disabled: busy, onClick: saveRoomSettings }, busy ? L('保存中…', 'Saving…') : L('保存', 'Save')))))) : null,
      )
    }

    const Panel = React.Component ? (props) => h(ErrorBoundary, null, h(MindPanel, props)) : MindPanel

    return {
      inject: ['slots'],
      apply(ctx) {
        // 可选依赖：宿主有 uiWorkspace 就跳会话；没有也不会因为缺服务而整个插件不激活。
        let workspace = null
        try { workspace = ctx?.uiWorkspace ?? (typeof ctx?.get === 'function' ? ctx.get('uiWorkspace') : null) } catch { workspace = null }
        HOST_OPEN_SESSION = typeof workspace?.openSession === 'function'
          ? (sessionId) => workspace.openSession(sessionId)
          : null
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'dsh-mind' }, Panel))
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: 'dsh-mind', order: 21, label: () => '心智中心' }, MindIcon),
        )
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'dsh-mind-card-dock',
              order: 5,
              // session 作用域的 slot 支持 inject(sessionId)：组件据此知道自己属于哪个会话
              inject: (sessionId) => ({ sessionId }),
            },
            CardDock,
          ),
        )
      },
    }
  },
})
