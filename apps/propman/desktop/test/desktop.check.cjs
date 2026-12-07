// node --test: the parts of the desktop app that do not need Electron.
const test = require('node:test')
const assert = require('node:assert/strict')
const {mkdtemp, readFile, writeFile, stat} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join} = require('node:path')
const {deepLink, inApp, alerts} = require('../src/links.cjs')
const shim = require('../src/cli-shim.cjs')

const O = 'https://property.pit.world'

test('propman:// links open pages of the app and nothing else', () => {
  assert.equal(deepLink('propman://homes/n945106382', O), O + '/homes/n945106382')
  assert.equal(deepLink('propman://rentals/ca/oakland?beds=2', O), O + '/rentals/ca/oakland?beds=2')
  assert.equal(deepLink('propman://money', O), O + '/#money')
  assert.equal(deepLink('propman:///maintenance', O), O + '/#maintenance')
  assert.equal(deepLink('propman://', O), O + '/')
  assert.equal(deepLink('https://evil.example/x', O), null)
  assert.equal(deepLink('--no-sandbox', O), null)
  assert.ok(deepLink('propman://a/../../etc', O)?.startsWith(O + '/'))
})

test('only the app origin stays in the window', () => {
  assert.equal(inApp(O + '/rentals', O), true)
  assert.equal(inApp('https://property.pit.world.evil.example/', O), false)
  assert.equal(inApp('https://github.com/moshcoder/pit.world', O), false)
})

test('rent due, late rent and urgent tickets are each said once', () => {
  const roll = [
    {lease_id: 'a', tenant: 'Ana', property: 'Pine', unit: 'Main', rent: 3200, due_day: 7, balance: 0, status: 'active'},
    {lease_id: 'b', tenant: 'Bo', property: 'Oak', unit: '2', rent: 1800, due_day: 1, balance: 1800, status: 'active'},
    {lease_id: 'c', tenant: 'Cy', property: 'Oak', unit: '3', rent: 1700, due_day: 8, balance: 0, status: 'active'},
  ]
  const tickets = [{id: 't1', title: 'No heat', priority: 'urgent', status: 'open'}, {id: 't2', title: 'Fixed', priority: 'urgent', status: 'done'}]
  const now = new Date(2026, 11, 7, 9)
  const a = alerts({roll, tickets, now})
  assert.deepEqual(a.map(x => x.title).sort(), ['Rent due today', 'Rent due tomorrow', 'Rent is late', 'Urgent repair'])
  assert.match(a.find(x => x.title === 'Rent is late').body, /\$1,800/)
  assert.equal(alerts({roll, tickets, now, seen: new Set(a.map(x => x.key))}).length, 0)
})

test('the CLI shim runs the bundled CLI on Electron\'s Node, and never clobbers another propman', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pm-shim-'))
  const o = {platform: 'linux', execPath: '/opt/Property Manager/propman-desktop.bin', resourcesPath: '/opt/Property Manager/resources', home, env: {PATH: '/usr/bin'}}
  const r = await shim.install(o)
  assert.equal(r.status, 'installed')
  const text = await readFile(r.file, 'utf8')
  assert.match(text, /ELECTRON_RUN_AS_NODE=1 exec "\/opt\/Property Manager\/propman-desktop.bin" "\/opt\/Property Manager\/resources\/cli\/propman.mjs" "\$@"/)
  if (process.platform !== 'win32') assert.equal((await stat(r.file)).mode & 0o777, 0o755)
  assert.equal((await shim.install(o)).status, 'current')
  await writeFile(r.file, '#!/bin/sh\nexec node /usr/lib/node_modules/propman/propman.mjs "$@"\n')
  assert.equal((await shim.install(o)).status, 'exists')
  assert.equal((await shim.install({...o, force: true})).status, 'updated')
  assert.match(shim.plan({...o, appImage: '/home/me/PropertyManager.AppImage'}).text, /exec "\/home\/me\/PropertyManager.AppImage" --cli "\$@"/)
  const w = shim.plan({platform: 'win32', execPath: 'C:\\P\\Property Manager.exe', resourcesPath: 'C:\\P\\resources', home, env: {LOCALAPPDATA: 'C:\\L'}})
  assert.match(w.file, /propman\.cmd$/)
  assert.match(w.text, /set ELECTRON_RUN_AS_NODE=1\r\n"C:\\P\\Property Manager.exe" ".*propman\.mjs" %\*/)
})
