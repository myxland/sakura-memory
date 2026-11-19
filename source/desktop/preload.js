// 只暴露只读版本信息；不把 Node 能力交给页面。
const { contextBridge } = require('electron')

contextBridge.exposeInMainWorld('dshMindDesktop', {
  version: '0.1.0',
  mode: 'shell',
})
