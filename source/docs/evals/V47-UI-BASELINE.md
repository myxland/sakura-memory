
## v47 UI 真机验收

### 移动端 390×844

- 无横向溢出：`scrollWidth = 390`
- `data-layout = narrow`
- 截图：`docs/evals/screenshots/v47-mobile390.png`

### 深色主题

- `data-theme = dark`
- 命令面板 portal 背景：`rgb(15, 20, 25)`
- 截图：`docs/evals/screenshots/v47-dark390.png`

### 无障碍

- 跳过链接存在：`.dsh-mind-skip` → `#dsh-mind-main`
- Toast 容器：`role=status aria-live=polite`
- 常驻读屏区：`aria-live=polite`
- 错误：`role=alert`
- 按钮无文本时会用 `aria-label`

### F44 / F71 复核

- F44：宿主无 `uiWorkspace.openSession`，已确认无法真实跳转
- F71：宿主单 bundle，无 chunk 加载器，已确认无法真分包
