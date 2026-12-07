// Property Manager desktop: the property.pit.world web app in a window (the same build as the
// PWA), plus what a desktop app adds: remembered window size, a menu, propman:// links,
// notifications for rent due and urgent repairs, an offline screen, the workspace key in the
// OS keychain, and the propman CLI bundled inside (resources/cli).
const {app, BrowserWindow, Menu, shell, ipcMain, Notification, dialog, net, screen} = require('electron')
const {spawn} = require('node:child_process')
const {join} = require('node:path')
const {readFile, writeFile, mkdir} = require('node:fs/promises')
const {homedir} = require('node:os')
const {ORIGIN, deepLink, inApp, alerts} = require('./links.cjs')

const argv = process.argv.slice(app.isPackaged ? 1 : 2)

// `propman-desktop --cli <args>` runs the bundled CLI and exits, with no window. The AppImage
// shim uses this, because an AppImage's files move to a new mount path every run.
const cliAt = argv.indexOf('--cli')
if (cliAt !== -1) {
  const child = spawn(process.execPath, [join(process.resourcesPath, 'cli', 'propman.mjs'), ...argv.slice(cliAt + 1)], {stdio: 'inherit', env: {...process.env, ELECTRON_RUN_AS_NODE: '1'}})
  child.on('exit', code => app.exit(code ?? 1))
  child.on('error', () => app.exit(1))
  return
}

const keystore = require('./keystore.cjs')
const cliShim = require('./cli-shim.cjs')

const smoke = argv.find(a => a.startsWith('--smoke='))?.slice(8)
if (smoke) app.setPath('userData', join(require('node:os').tmpdir(), 'propman-desktop-smoke-' + process.pid))
if (!smoke && !app.requestSingleInstanceLock()) { app.quit(); return }

if (process.defaultApp) app.setAsDefaultProtocolClient('propman', process.execPath, [require('node:path').resolve(process.argv[1])])
else app.setAsDefaultProtocolClient('propman')

let win = null
let pending = argv.map(a => deepLink(a)).find(Boolean) ?? null
const state = (name) => join(app.getPath('userData'), name)
const readJson = async (name, fallback) => { try { return JSON.parse(await readFile(state(name), 'utf8')) } catch { return fallback } }
const writeJson = async (name, v) => { await mkdir(app.getPath('userData'), {recursive: true}); await writeFile(state(name), JSON.stringify(v)) }

/* ---------- window ---------- */

async function windowBounds() {
  const s = await readJson('window-state.json', null)
  const fallback = {width: 1280, height: 860}
  if (!s || !s.width || !s.height) return fallback
  // Only reuse a position that is still on a connected display.
  const visible = screen.getAllDisplays().some(d => s.x >= d.bounds.x - 50 && s.y >= d.bounds.y - 50 && s.x < d.bounds.x + d.bounds.width - 100 && s.y < d.bounds.y + d.bounds.height - 100)
  return visible ? s : {width: s.width, height: s.height, maximized: s.maximized}
}

function rememberWindow(w) {
  let t = null
  const save = () => { clearTimeout(t); t = setTimeout(() => { if (w.isDestroyed()) return; const b = w.getNormalBounds(); writeJson('window-state.json', {...b, maximized: w.isMaximized()}).catch(() => {}) }, 400) }
  for (const e of ['resize', 'move', 'maximize', 'unmaximize']) w.on(e, save)
  w.on('close', () => { const b = w.getNormalBounds(); writeJson('window-state.json', {...b, maximized: w.isMaximized()}).catch(() => {}) })
}

const offline = url => win.loadFile(join(__dirname, 'offline.html'), {query: {to: url}})

async function createWindow() {
  const b = await windowBounds()
  win = new BrowserWindow({
    ...b, minWidth: 420, minHeight: 500, show: false, backgroundColor: '#f4f6f3', title: 'Property Manager',
    icon: join(__dirname, '..', 'resources', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true,
      additionalArguments: [`--propman-origin=${new URL(ORIGIN).origin}`, `--propman-version=${app.getVersion()}`],
    },
  })
  if (b.maximized) win.maximize()
  rememberWindow(win)
  win.once('ready-to-show', () => win.show())
  const wc = win.webContents
  // Links off the app open in the default browser; the window stays on property.pit.world.
  wc.setWindowOpenHandler(({url}) => {
    if (inApp(url)) { win.loadURL(url); return {action: 'deny'} }
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
    return {action: 'deny'}
  })
  wc.on('will-navigate', (e, url) => {
    if (inApp(url) || url.startsWith('file:')) return
    e.preventDefault()
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url)
  })
  // No network: show the offline screen, which retries by itself. (Once the app has been
  // opened online, its service worker also serves the workspace shell offline.)
  wc.on('did-fail-load', (_e, code, _desc, url, main) => {
    if (main && code !== -3 && (code <= -100 || code === -7 || code === -21) && !url.startsWith('file:')) offline(url)
  })
  win.on('closed', () => { win = null })
  const start = pending ?? ORIGIN + '/'
  pending = null
  await win.loadURL(start).catch(() => {})
  return win
}

function open(url) {
  if (!win) { pending = url; if (app.isReady()) createWindow(); return }
  if (win.isMinimized()) win.restore()
  win.show(); win.focus()
  win.loadURL(url)
}

app.on('second-instance', (_e, args) => { const url = args.map(a => deepLink(a)).find(Boolean); url ? open(url) : win && (win.isMinimized() && win.restore(), win.focus()) })
app.on('open-url', (e, url) => { e.preventDefault(); const to = deepLink(url); if (to) open(to) })

/* ---------- keychain ---------- */

const fromApp = e => inApp(e.senderFrame?.url ?? '')
ipcMain.handle('key:get', e => fromApp(e) ? keystore.get() : '')
ipcMain.handle('key:set', async (e, k) => { if (!fromApp(e)) throw new Error('Not allowed.'); const saved = await keystore.set(k); setTimeout(checkAlerts, 3000); return saved })
ipcMain.handle('key:clear', async e => { if (!fromApp(e)) throw new Error('Not allowed.'); await keystore.clear(); return true })

/* ---------- notifications ---------- */

async function tool(name, args, key) {
  const r = await net.fetch(ORIGIN + '/api/v1/tools/' + name, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + key}, body: JSON.stringify(args)})
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`)
  return (await r.json()).result
}

let checking = false
async function checkAlerts() {
  if (checking || !Notification.isSupported()) return
  checking = true
  try {
    const key = await keystore.get()
    if (!key) return
    const [roll, tickets] = await Promise.all([tool('rent_roll', {}, key), tool('list_tickets', {priority: 'urgent'}, key)])
    const seenList = await readJson('notified.json', [])
    const seen = new Set(seenList)
    const found = alerts({roll, tickets, seen})
    for (const a of found.slice(0, 6)) {
      const n = new Notification({title: a.title, body: a.body, icon: join(__dirname, '..', 'resources', 'icon.png')})
      n.on('click', () => open(ORIGIN + (a.kind === 'ticket' ? '/#maintenance' : '/#money')))
      n.show()
    }
    if (found.length > 6) new Notification({title: 'Property Manager', body: `${found.length - 6} more reminders in the app.`}).show()
    if (found.length) await writeJson('notified.json', [...seenList, ...found.map(a => a.key)].slice(-1000))
  } catch { /* offline or key revoked: try again next round */ } finally { checking = false }
}

/* ---------- CLI ---------- */

async function installCli(interactive) {
  if (!cliShim.bundled()) { if (interactive) dialog.showMessageBox(win, {type: 'info', message: 'The command line tool is part of the installed app.', detail: 'Running from source? Use: node ../cli/propman.mjs'}); return }
  let r = await cliShim.install()
  if (r.status === 'exists' && interactive) {
    const {response} = await dialog.showMessageBox(win, {type: 'question', buttons: ['Replace', 'Keep it'], defaultId: 1, message: `${r.file} already exists`, detail: 'It is another copy of propman (from npm, probably). Replace it with the one in this app?'})
    if (response === 0) r = await cliShim.install({force: true})
  }
  if (process.platform === 'win32' && (r.status === 'installed' || r.status === 'updated')) await cliShim.addToUserPath(r.dir)
  if (!interactive) return r
  const path = process.platform === 'win32' ? 'It is on your PATH in new terminals.' : r.onPath === false ? `Add ${r.dir} to your PATH, e.g. echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.profile` : 'Open a new terminal and run: propman summary'
  dialog.showMessageBox(win, {type: 'info', message: r.status === 'exists' ? 'Kept your existing propman.' : 'The propman command is installed.', detail: `${r.file}\n\n${path}\n\nIt is the same CLI as npm i -g https://property.pit.world/propman-cli.tgz, running on this app's built-in Node.`})
  return r
}

async function signInCli() {
  const key = await keystore.get()
  if (!key) return dialog.showMessageBox(win, {type: 'info', message: 'Open your workspace in the app first.', detail: 'Then the command line can use the same key.'})
  const file = process.env.PROPMAN_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'propman', 'config.json')
  const {response} = await dialog.showMessageBox(win, {type: 'question', buttons: ['Save key for the CLI', 'Cancel'], defaultId: 0, cancelId: 1, message: 'Use this workspace in the command line?', detail: `The CLI keeps its key in ${file} (readable only by you). Anyone who can read that file can open the workspace.`})
  if (response !== 0) return
  const saved = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}))
  await mkdir(join(file, '..'), {recursive: true, mode: 0o700})
  await writeFile(file, JSON.stringify({...saved, key}, null, 2) + '\n', {mode: 0o600})
  dialog.showMessageBox(win, {type: 'info', message: 'Saved. Try: propman summary'})
}

/* ---------- menu ---------- */

function menu() {
  const go = path => () => open(ORIGIN + path)
  const mac = process.platform === 'darwin'
  const template = [
    ...(mac ? [{role: 'appMenu'}] : []),
    {label: 'File', submenu: [
      {label: 'Manage rentals', accelerator: 'CmdOrCtrl+Shift+H', click: go('/')},
      {type: 'separator'},
      {label: 'Install command line tool…', click: () => installCli(true)},
      {label: 'Use this workspace in the command line…', click: signInCli},
      {label: 'Check reminders now', click: checkAlerts},
      {type: 'separator'},
      mac ? {role: 'close'} : {role: 'quit'},
    ]},
    {role: 'editMenu'},
    {label: 'Go', submenu: [
      {label: 'Overview', accelerator: 'CmdOrCtrl+1', click: go('/#overview')},
      {label: 'Properties', accelerator: 'CmdOrCtrl+2', click: go('/#properties')},
      {label: 'Tenants and leases', accelerator: 'CmdOrCtrl+3', click: go('/#leases')},
      {label: 'Money', accelerator: 'CmdOrCtrl+4', click: go('/#money')},
      {label: 'Maintenance', accelerator: 'CmdOrCtrl+5', click: go('/#maintenance')},
      {label: 'Market data', accelerator: 'CmdOrCtrl+6', click: go('/#market')},
      {type: 'separator'},
      {label: 'Homes for sale', click: go('/homes-for-sale')},
      {label: 'Rentals', click: go('/rentals')},
      {label: 'Recently sold', click: go('/listings?status=sold')},
      {label: 'Commercial', click: go('/commercial')},
      {label: 'Largest metros', click: go('/metros')},
      {type: 'separator'},
      {label: 'Back', accelerator: mac ? 'Cmd+[' : 'Alt+Left', click: () => win?.webContents.navigationHistory.canGoBack() && win.webContents.navigationHistory.goBack()},
      {label: 'Forward', accelerator: mac ? 'Cmd+]' : 'Alt+Right', click: () => win?.webContents.navigationHistory.canGoForward() && win.webContents.navigationHistory.goForward()},
    ]},
    {label: 'View', submenu: [{role: 'reload'}, {role: 'forceReload'}, {role: 'toggleDevTools'}, {type: 'separator'}, {role: 'resetZoom'}, {role: 'zoomIn'}, {role: 'zoomOut'}, {type: 'separator'}, {role: 'togglefullscreen'}]},
    {role: 'windowMenu'},
    {role: 'help', submenu: [
      {label: 'User guide', click: go('/help.html')},
      {label: 'Download apps', click: go('/download')},
      {label: 'API and MCP', click: go('/help.html#api')},
      {type: 'separator'},
      {label: 'About Property Manager', click: () => dialog.showMessageBox(win, {type: 'info', message: `Property Manager ${app.getVersion()}`, detail: `Electron ${process.versions.electron}, Node ${process.versions.node}\nServer: ${ORIGIN}\nKey storage: ${keystore.backend()}${process.platform === 'linux' && keystore.backend() === 'basic_text' ? ' (no keychain found: the key is kept for this session only)' : ''}\nCommand line: ${cliShim.plan().file}`})},
    ]},
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/* ---------- start ---------- */

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('world.pit.property')
  menu()
  await createWindow()
  if (smoke) return runSmoke(smoke)
  if (app.isPackaged) installCli(false).then(r => {
    if (r?.status === 'installed' && Notification.isSupported()) new Notification({title: 'propman command installed', body: `${r.file}. Help menu > About shows where.`}).show()
  }).catch(() => {})
  setTimeout(checkAlerts, 10_000)
  setInterval(checkAlerts, 30 * 60_000)
})
app.on('activate', () => { if (!win) createWindow() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || smoke) app.quit() })

/** --smoke=<file.png>: load the app, check the keychain bridge, screenshot, exit. Used by CI. */
async function runSmoke(png) {
  const out = {electron: process.versions.electron, origin: ORIGIN}
  try {
    await new Promise(ok => setTimeout(ok, 4000))
    const wc = win.webContents
    out.url = wc.getURL()
    out.title = await wc.executeJavaScript('document.title')
    out.bridge = await wc.executeJavaScript('typeof window.propmanDesktop === "object" && typeof window.propmanDesktop.getKey === "function"')
    out.keyBackend = keystore.backend()
    try {
      const k = 'pm_' + 'A'.repeat(43)
      out.keyInKeychain = await keystore.set(k); out.keyRoundTrip = (await keystore.get()) === k; await keystore.clear()
    } catch (e) { out.keyRoundTrip = 'unavailable: ' + e.message }
    out.deepLink = deepLink('propman://homes/n1')
    win.setSize(1280, 860)
    await writeFile(png, (await wc.capturePage()).toPNG())
    await wc.executeJavaScript(`location.href = ${JSON.stringify(ORIGIN + '/rentals')}`)
    await new Promise(ok => setTimeout(ok, 5000))
    out.rentalsTitle = await wc.executeJavaScript('document.title')
    const second = png.replace(/\.png$/, '') + '-rentals.png'
    await writeFile(second, (await wc.capturePage()).toPNG())
    out.screenshots = [png, second]
    out.ok = out.bridge === true && /Property Manager/i.test(out.title + out.rentalsTitle)
  } catch (e) { out.error = String(e) }
  console.log('SMOKE ' + JSON.stringify(out))
  // Also as a file: a Windows GUI executable's stdout does not always reach the caller.
  await writeFile(png.replace(/\.png$/, '') + '.json', JSON.stringify(out, null, 2)).catch(() => {})
  app.exit(out.ok ? 0 : 1)
}
