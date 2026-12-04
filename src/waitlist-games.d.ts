declare module '@profullstack/waitlist/games' {
  export type GamesPageOptions = {
    title?: string
    site?: string
    topic?: string
    look?: string
    api?: string
    assetBase?: string
    assetVersion?: string
    homeUrl?: string
    footer?: string
  }
  export function gamesPageHtml(options?: GamesPageOptions): string
  export function gamesAsset(name: 'js' | 'css'): Promise<string>
}
