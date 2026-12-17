import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto'
import {pkce, randomToken, authorizeUrl, finishSignIn, sameState, userinfo} from '@profullstack/coinpay-onboard/oauth'
import {Fault, sha} from './core.ts'
import type {Run} from './db.ts'

/**
 * Accounts: Sign in with CoinPay (OAuth 2.1, authorization code with PKCE for the browser, the device
 * flow for the command line). A closet is bound to the CoinPay `sub` and to nothing else: CoinPay does
 * not verify email addresses, so an email is never used to find or link an account.
 */
export type Config = {clientId: string; clientSecret: string; secret: string; base?: string; house?: string[]}
export const isSession = (s: unknown): s is string => typeof s === 'string' && /^wds_[\w-]{43}$/.test(s)
const SCOPES = ['openid', 'profile'], DAYS = 90
type Ticket = {k: 'oauth' | 'signup' | 'link' | 'device'; exp: number; [key: string]: unknown}

export class Accounts {
  run: Run; cfg: Config; origin: string; base: string
  constructor(run: Run, cfg: Config, origin: string) { this.run = run; this.cfg = cfg; this.origin = origin; this.base = cfg.base ?? 'https://coinpayportal.com' }
  get redirectUri() { return this.origin + '/api/v1/coinpay/oauth/callback' }
  /** House closets (the AI starter looks) may build without a CoinPay account. */
  exempt(handle: string) { return (this.cfg.house ?? []).includes(handle) }

  // Short-lived values handed to the browser or the CLI and trusted when they come back: signed, not stored.
  seal(kind: Ticket['k'], data: Record<string, unknown>, seconds: number) {
    const body = Buffer.from(JSON.stringify({...data, k: kind, exp: Math.floor(Date.now() / 1000) + seconds})).toString('base64url')
    return body + '.' + createHmac('sha256', this.cfg.secret).update(body).digest('base64url')
  }
  open(token: unknown, kind: Ticket['k']): Ticket | null {
    if (typeof token !== 'string' || token.length > 4000) return null
    const [body, mac] = token.split('.')
    if (!body || !mac) return null
    const want = createHmac('sha256', this.cfg.secret).update(body).digest()
    let got: Buffer; try { got = Buffer.from(mac, 'base64url') } catch { return null }
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null
    let t: Ticket; try { t = JSON.parse(Buffer.from(body, 'base64url').toString()) } catch { return null }
    return t.k === kind && t.exp > Date.now() / 1000 ? t : null
  }

  // Sessions: what a signed-in browser or CLI sends as its Bearer token. Only the hash is kept.
  async session(closet: string) {
    const token = 'wds_' + randomBytes(32).toString('base64url')
    await this.run(`INSERT INTO wd_sessions(hash, closet, expires) VALUES ($1, $2, now() + ($3::int * interval '1 day'))`, [sha(token), closet, DAYS])
    return token
  }
  async signOut(token: string) { await this.run('DELETE FROM wd_sessions WHERE hash = $1', [sha(token)]); return {signed_out: true} }
  private async bySub(sub: string) { return (await this.run('SELECT id, handle FROM wd_closets WHERE coinpay_sub = $1', [sub]))[0] ?? null }
  /** After CoinPay says who this is: sign them in, or hand back a ticket to pick a handle with. */
  private async arrive(sub: string, name: string | null) {
    const closet = await this.bySub(sub)
    if (closet) return {kind: 'session' as const, token: await this.session(closet.id), handle: closet.handle as string}
    return {kind: 'signup' as const, ticket: this.seal('signup', {sub, name: name?.slice(0, 60) ?? null}, 1800)}
  }

  // Browser: authorization code + PKCE. The state, verifier and nonce ride in a signed cookie for ten minutes.
  start(link?: string) {
    const {verifier, challenge} = pkce(), state = randomToken(), nonce = randomToken()
    return {url: authorizeUrl({clientId: this.cfg.clientId, redirectUri: this.redirectUri, state, challenge, nonce, scopes: SCOPES, base: this.base}),
      cookie: `wd_oauth=${this.seal('oauth', {state, verifier, nonce, link: link ?? null}, 600)}; Path=/api/v1/coinpay/oauth; Max-Age=600; HttpOnly; Secure; SameSite=Lax`}
  }
  async finish(q: {code?: string; state?: string; error?: string}, cookieHeader: string | undefined) {
    const t = this.open(cookieHeader?.match(/(?:^|;\s*)wd_oauth=([^;]+)/)?.[1], 'oauth')
    if (q.error) throw new Fault(400, q.error === 'access_denied' ? 'You did not approve the sign-in at CoinPay.' : 'CoinPay could not sign you in. Try again.')
    if (!t || !q.code || !sameState(t.state as string, q.state)) throw new Fault(400, 'That sign-in link has expired. Start again from the closet page.')
    let who
    try { who = await finishSignIn({code: q.code, verifier: t.verifier as string, nonce: t.nonce as string, clientId: this.cfg.clientId, clientSecret: this.cfg.clientSecret, redirectUri: this.redirectUri, base: this.base}) }
    catch (e) { console.error('coinpay sign-in failed', String(e).slice(0, 200)); throw new Fault(502, 'CoinPay did not confirm the sign-in. Try again in a moment.') }
    if (t.link) {
      // Connecting CoinPay to a closet the person is already in (they proved it with the closet's key a moment ago).
      const l = this.open(t.link, 'link')
      if (!l) throw new Fault(400, 'That connect link has expired. Start again from your closet.')
      if (await this.bySub(who.sub)) throw new Fault(409, 'That CoinPay account already has a closet. Sign in with it instead, or use a different CoinPay account.')
      const rows = await this.run('UPDATE wd_closets SET coinpay_sub = $2 WHERE id = $1 AND coinpay_sub IS NULL RETURNING id', [l.closet, who.sub])
      if (!rows.length) throw new Fault(409, 'This closet is already connected to a CoinPay account.')
      return {kind: 'linked' as const}
    }
    return this.arrive(who.sub, who.name)
  }
  /** A link that connects CoinPay to the closet whose key or session asked for it. */
  linkUrl(closet: string) { return `${this.origin}/auth/coinpay?link=${encodeURIComponent(this.seal('link', {closet}, 900))}` }

  // Command line: the device flow, run from here so the client secret never leaves the server.
  private async post(path: string, form: Record<string, string>) {
    const r = await fetch(this.base + path, {method: 'POST', signal: AbortSignal.timeout(9000), headers: {'content-type': 'application/x-www-form-urlencoded', accept: 'application/json'},
      body: new URLSearchParams({client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, ...form})})
    return {status: r.status, body: (await r.json().catch(() => ({}))) as any}
  }
  async deviceStart() {
    const {status, body} = await this.post('/api/oauth/device_authorization', {scope: SCOPES.join(' ')})
    if (status !== 200 || !body.device_code) { console.error('device start failed', status, String(body.error ?? '')); throw new Fault(502, 'CoinPay did not start the sign-in. Try again in a moment.') }
    return {user_code: body.user_code as string, verification_uri: body.verification_uri as string, interval: Number(body.interval) || 5, expires_in: Number(body.expires_in) || 600,
      ticket: this.seal('device', {device_code: body.device_code}, Number(body.expires_in) || 600)}
  }
  async devicePoll(ticket: unknown) {
    const t = this.open(ticket, 'device')
    if (!t) throw new Fault(400, 'That sign-in has expired. Run the login again.')
    const {status, body} = await this.post('/api/oauth/token', {grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: t.device_code as string})
    if (body.error === 'authorization_pending' || body.error === 'slow_down') return {kind: 'pending' as const, slower: body.error === 'slow_down'}
    if (body.error === 'access_denied') throw new Fault(403, 'The sign-in was refused at CoinPay.')
    if (status !== 200 || !body.access_token) throw new Fault(400, 'That sign-in has expired or was already used. Run the login again.')
    const who = await userinfo({accessToken: body.access_token, base: this.base}).catch(() => null)
    if (!who?.sub) throw new Fault(502, 'CoinPay did not say who signed in. Try again in a moment.')
    return this.arrive(who.sub, who.name ?? null)
  }
}
