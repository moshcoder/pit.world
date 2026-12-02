/** URL helpers shared by web.fetch.pit.world and `pit fetch|shot|live`. No dependencies, so the CLI can load it. */

export const LIVE_BROWSER = 'https://c0mpute.com/browse'

/** A URL a visitor typed, made absolute: `example.com/x` reads as https. Null when it is not a web address. */
export function normalizeTarget(raw: string | undefined | null): string | null {
  const value = (raw ?? '').trim()
  if (!value || value.length > 2048) return null
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`)
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return null
    return url.href
  } catch {
    return null
  }
}

/** The live-browser hand-off: c0mpute.com/browse fills its address bar from `?u=` and asks before starting. */
export function liveBrowserUrl(target: string): string {
  return `${LIVE_BROWSER}?u=${encodeURIComponent(target)}`
}
