// Linux only: put a launcher in front of the Electron binary so the app starts on
// Ubuntu 24.04+, where AppArmor restricts unprivileged user namespaces and Chromium,
// finding neither sandbox usable, aborts before any JavaScript runs:
//   FATAL:setuid_sandbox_host.cc The SUID sandbox helper binary was found, but is not configured correctly.
// app.commandLine.appendSwitch('no-sandbox') is too late for that, so the switch has to be
// on the command line. The real binary becomes <exe>.bin; the launcher takes its name, so the
// AppImage, the .deb and its /usr/bin link all go through it.
//
// Every platform: copy the staged CLI (build/cli, with its node_modules) to resources/cli.
// extraResources silently leaves node_modules folders out, so it cannot do this.
const {rename, writeFile, chmod, cp} = require('node:fs/promises')
const {join} = require('node:path')

const launcher = bin => `#!/bin/bash
# Property Manager launcher: chooses a Chromium sandbox Electron can actually use.
here="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
app="$here/${bin}"
# "--cli ..." runs the bundled propman CLI on Electron's Node: no window, no display needed.
# (An AppImage's AppRun may put --no-sandbox in front of it.)
if [ "\${1:-}" = "--no-sandbox" ] && [ "\${2:-}" = "--cli" ]; then shift; fi
if [ "\${1:-}" = "--cli" ]; then shift; ELECTRON_RUN_AS_NODE=1 exec "$app" "$here/resources/cli/propman.mjs" "$@"; fi
# Inside Flatpak (zypak) the sandbox is handled for us.
[ -f /.flatpak-info ] && exec "$app" "$@"
# A root-owned 4755 chrome-sandbox (some .deb installs) is a working SUID sandbox.
if [ -u "$here/chrome-sandbox" ] && [ "$(stat -c %u "$here/chrome-sandbox" 2>/dev/null)" = "0" ]; then exec "$app" "$@"; fi
# Ubuntu 24.04+: unprivileged user namespaces restricted, so no namespace sandbox either.
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = "1" ]; then exec "$app" --no-sandbox "$@"; fi
if ! unshare --user true >/dev/null 2>&1; then exec "$app" --no-sandbox "$@"; fi
exec "$app" "$@"
`

exports.default = async function afterPack(context) {
  const resources = context.electronPlatformName === 'darwin'
    ? join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : join(context.appOutDir, 'resources')
  // dereference: a .bin symlink copied as-is points somewhere different in each arch build,
  // and the macOS universal merge then refuses the two apps as different.
  await cp(join(__dirname, '..', 'build', 'cli'), join(resources, 'cli'), {recursive: true, dereference: true})
  if (context.electronPlatformName !== 'linux') return
  const exe = context.packager.executableName
  const dir = context.appOutDir
  await rename(join(dir, exe), join(dir, exe + '.bin'))
  await writeFile(join(dir, exe), launcher(exe + '.bin'))
  await chmod(join(dir, exe), 0o755)
}
