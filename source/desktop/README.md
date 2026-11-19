# dsh-mind 独立壳（A+B 第一步）

## 它是什么

一个 Electron 窗口，加载本机 DSH Web GUI：

- 默认 `http://127.0.0.1:56500`
- 可用 `DSH_WEB_URL` 覆盖
- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`
- 外链交给系统浏览器

## 它不是什么

- 不是完整发行版：DSH 仍需在后台运行
- 不内置模型、不内置登录、不绕过任何验证
- 没有安装器/自动更新（下一步）

## 运行

```bash
cd desktop
npm install
npm start
```

需要先启动 DSH（`dsh web` 或桌面版）。
