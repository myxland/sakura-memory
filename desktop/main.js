// dsh-mind 独立壳：加载本机 DSH Web GUI。
// 这不是完整发行版：还需要 DSH 在后台运行，Electron 只负责窗口与菜单。
const { app, BrowserWindow, shell } = require('electron')

const DEFAULT_URL = 'http://127.0.0.1:56500'

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: 'dsh-mind',
    webPreferences: {
      preload: require('node:path').join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  const url = process.env.DSH_WEB_URL || DEFAULT_URL
  win.loadURL(url)
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target)
    return { action: 'deny' }
  })
  return win
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
