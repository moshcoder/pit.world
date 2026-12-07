// Stages the propman CLI for the desktop build: ../cli/propman.mjs plus its production
// dependencies in build/cli, which electron-builder ships as resources/cli. The desktop app
// and the CLI are then the same build, and the CLI needs no system Node (it runs on
// Electron's own Node through ELECTRON_RUN_AS_NODE=1).
import {cp, mkdir, rm, readFile, writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'

const here = fileURLToPath(new URL('..', import.meta.url))
const src = join(here, '..', 'cli'), out = join(here, 'build', 'cli')
await rm(out, {recursive: true, force: true})
await mkdir(out, {recursive: true})
await cp(join(src, 'propman.mjs'), join(out, 'propman.mjs'))
const pkg = JSON.parse(await readFile(join(src, 'package.json'), 'utf8'))
await writeFile(join(out, 'package.json'), JSON.stringify({name: pkg.name, version: pkg.version, type: 'module', private: true, dependencies: pkg.dependencies}, null, 2) + '\n')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
execFileSync(npm, ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', '--no-bin-links'], {cwd: out, stdio: 'inherit', shell: process.platform === 'win32'})
console.log('CLI staged in', out)
