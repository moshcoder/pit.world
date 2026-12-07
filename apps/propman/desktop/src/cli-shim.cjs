// Installs the `propman` command that runs the CLI bundled inside this app, on Electron's own
// Node (ELECTRON_RUN_AS_NODE=1), so the desktop install gives the CLI with no system Node.
const {mkdir, readFile, writeFile, chmod} = require('node:fs/promises')
const {existsSync} = require('node:fs')
const path = require('node:path')
const {homedir} = require('node:os')
const {execFile} = require('node:child_process')

const MARK = 'propman-desktop shim'

/** Where the shim goes and what it says, for this platform and this install. */
function plan({platform = process.platform, execPath = process.execPath, resourcesPath = process.resourcesPath, appImage = process.env.APPIMAGE, home = homedir(), env = process.env} = {}) {
  const {join} = platform === 'win32' ? path.win32 : path.posix
  const cli = join(resourcesPath, 'cli', 'propman.mjs')
  if (platform === 'win32') {
    const dir = join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'PropertyManager', 'bin')
    return {dir, file: join(dir, 'propman.cmd'), text: `@echo off\r\nrem ${MARK}\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${execPath}" "${cli}" %*\r\n`}
  }
  const dir = join(home, '.local', 'bin')
  // An AppImage is mounted at a new path every run, so its shim calls the AppImage itself,
  // which hands --cli straight to the bundled CLI (see main.cjs).
  const run = appImage ? `exec "${appImage}" --cli "$@"` : `ELECTRON_RUN_AS_NODE=1 exec "${execPath}" "${cli}" "$@"`
  return {dir, file: join(dir, 'propman'), text: `#!/bin/sh\n# ${MARK}: the propman CLI bundled in the Property Manager app\n${run}\n`}
}

/**
 * Write the shim. A `propman` that is not ours (from npm, say) is never overwritten unless
 * `force` is set. Returns what happened, for the menu to tell the user.
 */
async function install({force = false, ...o} = {}) {
  const p = plan(o)
  const current = await readFile(p.file, 'utf8').catch(() => null)
  if (current === p.text) return {...p, status: 'current'}
  if (current !== null && !current.includes(MARK) && !force) return {...p, status: 'exists'}
  await mkdir(p.dir, {recursive: true})
  await writeFile(p.file, p.text)
  if ((o.platform ?? process.platform) !== 'win32') await chmod(p.file, 0o755)
  const onPath = (o.env ?? process.env).PATH?.split((o.platform ?? process.platform) === 'win32' ? ';' : ':').includes(p.dir) ?? false
  return {...p, status: current === null ? 'installed' : 'updated', onPath}
}

/** Windows: add the shim folder to the user's PATH once (takes effect in new terminals). */
function addToUserPath(dir) {
  return new Promise(ok => {
    const ps = `$p=[Environment]::GetEnvironmentVariable('Path','User'); if (-not ($p -split ';' | Where-Object { $_ -eq '${dir.replace(/'/g, "''")}' })) { [Environment]::SetEnvironmentVariable('Path', (($p, '${dir.replace(/'/g, "''")}') -ne '' -join ';'), 'User') }`
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {windowsHide: true}, err => ok(!err))
  })
}

const bundled = (resourcesPath = process.resourcesPath) => existsSync(path.join(resourcesPath, 'cli', 'propman.mjs'))

module.exports = {plan, install, addToUserPath, bundled, MARK}
