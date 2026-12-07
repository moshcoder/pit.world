// Gives the web app (and only the web app's own origin) a keychain-backed key store.
// web/app.js uses window.propmanDesktop when it exists instead of localStorage.
const {contextBridge, ipcRenderer} = require('electron')

const origin = process.argv.find(a => a.startsWith('--propman-origin='))?.slice('--propman-origin='.length)
if (origin && location.origin === origin) {
  contextBridge.exposeInMainWorld('propmanDesktop', {
    getKey: () => ipcRenderer.invoke('key:get'),
    setKey: k => ipcRenderer.invoke('key:set', k),
    clearKey: () => ipcRenderer.invoke('key:clear'),
    installCli: () => ipcRenderer.invoke('cli:install'),
    version: process.argv.find(a => a.startsWith('--propman-version='))?.slice('--propman-version='.length) ?? '',
    platform: process.platform,
  })
}
