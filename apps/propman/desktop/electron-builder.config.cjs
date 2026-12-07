// electron-builder configuration. The CLI is staged into build/cli by scripts/stage-cli.mjs
// (propman.mjs plus its production node_modules) and copied to resources/cli by
// scripts/after-pack.cjs (extraResources drops node_modules folders).
const name = 'PropertyManager-${version}-${os}-${arch}.${ext}'

module.exports = {
  appId: 'world.pit.property',
  productName: 'Property Manager',
  executableName: 'propman-desktop',
  copyright: 'Copyright (c) 2026 Profullstack, Inc.',
  directories: {output: 'dist', buildResources: 'resources'},
  files: ['src/**/*', 'package.json'],
  extraResources: [
    {from: 'resources/icon.png', to: 'icon.png'},
  ],
  protocols: [{name: 'Property Manager', schemes: ['propman']}],
  artifactName: name,
  npmRebuild: false,
  // CI uploads the files itself (--publish never); this only names where update info points.
  // Without it electron-builder 26 crashes on CI ("Cannot read properties of null (reading 'channel')").
  publish: [{provider: 'github', owner: 'moshcoder', repo: 'pit.world', releaseType: 'release'}],
  afterPack: './scripts/after-pack.cjs',
  linux: {
    target: ['AppImage', 'deb'],
    category: 'Office;Finance',
    synopsis: 'Rentals and commercial property in one place',
    description: 'Properties, units, tenants, leases, rent and repairs, with public market data. Includes the propman command line tool.',
    icon: 'resources/icon.png',
    maintainer: 'Profullstack <hello@profullstack.com>',
    vendor: 'Profullstack',
    mimeTypes: ['x-scheme-handler/propman'],
    desktop: {entry: {Keywords: 'rent;landlord;lease;tenant;property;real estate;'}},
  },
  deb: {depends: ['libgtk-3-0', 'libnotify4', 'libnss3', 'libxss1', 'libxtst6', 'xdg-utils', 'libatspi2.0-0', 'libsecret-1-0']},
  mac: {
    target: [{target: 'dmg', arch: ['universal']}],
    category: 'public.app-category.finance',
    icon: 'resources/icon.png',
    // No Developer ID certificate yet: the dmg is unsigned (right-click, Open on first launch).
    identity: null,
  },
  win: {target: [{target: 'nsis', arch: ['x64']}], icon: 'resources/icon.png'},
  nsis: {oneClick: true, perMachine: false, shortcutName: 'Property Manager'},
}
