import {test} from 'node:test'
import assert from 'node:assert/strict'
import {latestApps, downloadBody, platformOf, resetCache} from '../src/download.ts'

const O = 'https://property.pit.world'
const asset = (name: string) => ({name, size: 104857600, browser_download_url: `https://github.com/moshcoder/pit.world/releases/download/propman-v0.1.0/${name}`})
const releases = [
  {tag_name: 'v0.23.2', draft: false, prerelease: false, published_at: '2026-12-08T00:00:00Z', html_url: 'x', assets: [asset('pit.tgz')]},
  {tag_name: 'propman-v0.2.0', draft: true, prerelease: false, published_at: '2026-12-09T00:00:00Z', html_url: 'x', assets: [asset('PropertyManager-0.2.0-win-x64.exe')]},
  {tag_name: 'propman-v0.1.0', draft: false, prerelease: false, published_at: '2026-12-07T00:00:00Z', html_url: 'https://github.com/moshcoder/pit.world/releases/tag/propman-v0.1.0',
    assets: ['PropertyManager-0.1.0-win-x64.exe', 'PropertyManager-0.1.0-mac-universal.dmg', 'PropertyManager-0.1.0-linux-x86_64.AppImage', 'PropertyManager-0.1.0-linux-amd64.deb', 'PropertyManager-0.1.0-android.apk'].map(asset)},
]

test('the newest published propman release is used, never a draft or the pit.world release', async () => {
  resetCache()
  const rel = await latestApps((async () => new Response(JSON.stringify(releases))) as any)
  assert.equal(rel?.tag, 'propman-v0.1.0')
  assert.equal(rel?.assets.length, 5)
  const html = downloadBody(rel, O, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')
  for (const ext of ['.exe', '.dmg', '.AppImage', '.deb', '.apk']) assert.match(html, new RegExp(`href="[^"]+${ext.replace('.', '\\.')}"`))
  assert.match(html, /Windows <span class="muted small">\(this device\)/)
  assert.match(html, /npm i -g https:\/\/property\.pit\.world\/propman-cli\.tgz/)
  assert.match(html, /claude mcp add --transport http propman https:\/\/property\.pit\.world\/mcp/)
  assert.match(html, /Add to Home Screen/)
})

test('with GitHub unreachable the page still renders and points at the releases page', async () => {
  resetCache()
  const rel = await latestApps((async () => { throw new Error('offline') }) as any)
  assert.equal(rel, null)
  assert.match(downloadBody(null, O), /href="https:\/\/github\.com\/moshcoder\/pit\.world\/releases"/)
})

test('the visitor platform is recognised', () => {
  assert.equal(platformOf('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android')
  assert.equal(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'ios')
  assert.equal(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac')
  assert.equal(platformOf('Mozilla/5.0 (X11; Linux x86_64)'), 'linux')
  assert.equal(platformOf(''), '')
})
