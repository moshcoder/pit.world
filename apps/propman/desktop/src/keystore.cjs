// The workspace key, encrypted with the OS keychain through Electron's safeStorage
// (Keychain on macOS, DPAPI on Windows, libsecret/kwallet on Linux). Never in localStorage.
// With no keychain (a bare Linux desktop) the key is held in memory for this session only.
const {app, safeStorage} = require('electron')
const {readFile, writeFile, rm, mkdir} = require('node:fs/promises')
const {join} = require('node:path')

const file = () => join(app.getPath('userData'), 'workspace-key.bin')
const KEY = /^pm_[\w-]{43}$/
let session = ''

// On Linux with no secret service Electron falls back to 'basic_text', a fixed built-in key:
// that is obfuscation, not a keychain, so the key is then kept for the session only.
const available = async () => (await safeStorage.isAsyncEncryptionAvailable().catch(() => false)) && backend() !== 'basic_text'

async function persist(k) {
  await mkdir(app.getPath('userData'), {recursive: true})
  await writeFile(file(), await safeStorage.encryptStringAsync(k), {mode: 0o600})
}

async function get() {
  if (session) return session
  try {
    const buf = await readFile(file())
    if (!(await available())) return ''
    const {result, shouldReEncrypt} = await safeStorage.decryptStringAsync(buf)
    if (!KEY.test(result)) return ''
    if (shouldReEncrypt) await persist(result).catch(() => {})
    return (session = result)
  } catch { return '' }
}

/** Returns whether the key was saved in the keychain (false: kept for this session only). */
async function set(k) {
  if (typeof k !== 'string' || !KEY.test(k)) throw new Error('That is not a workspace key.')
  session = k
  if (!(await available())) return false
  await persist(k)
  return true
}

async function clear() { session = ''; await rm(file(), {force: true}) }

/** Which backend protects the key, for the About box (Linux may only have basic_text). */
function backend() {
  try { return process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : process.platform === 'darwin' ? 'keychain' : 'dpapi' } catch { return 'unknown' }
}

module.exports = {get, set, clear, backend, available}
