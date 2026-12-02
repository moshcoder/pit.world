/**
 * /build by invoice, billed through pay.agent. Two plans:
 *
 *   monthly  $9 now (the build and the first 30 days), then $2 a month from
 *            day 31 (a second invoice CoinPay repeats monthly).
 *   yearly   $20 now: the build free and the first year online, then $20 a
 *            year (one invoice CoinPay repeats yearly). Most popular, and 35%
 *            under the monthly plan's first year ($9 + 11 x $2 = $31).
 *
 * pay.agent sends real CoinPay invoices as profullstack (its API key lives in
 * the pit.world vault). We keep nothing; the order goes to the builder by
 * email and the buyer goes to the invoice due now.
 */
import { scoreSubmission, substance } from '@profullstack/form-guard'
import type { Mailer } from './newsletter.js'

export const BUILD_USD = 9
export const HOSTING_USD = 2
export const YEARLY_USD = 20

export type BuildPlan = 'monthly' | 'yearly'
/** The monthly plan's first year: the build month plus 11 more months. */
export const MONTHLY_FIRST_YEAR_USD = BUILD_USD + 11 * HOSTING_USD
/** How much less the yearly plan costs than the monthly plan's first year, in whole percent. */
export const YEARLY_SAVE_PCT = Math.round((1 - YEARLY_USD / MONTHLY_FIRST_YEAR_USD) * 100)

export type BuildInvoicing = {
  /** https://pay.agent.pit.world, or a local instance. */
  payAgentUrl: string
  /** profullstack's pay.agent key (pa_…). */
  key: string
  mailer?: Mailer | null
  /** Who hears about each order. */
  notifyTo?: string
  fetch?: typeof fetch
  /**
   * The form's proof-of-render token (@profullstack/form-guard). The secret
   * defaults to the pay.agent key, which is already stable and server-only;
   * minAgeMs is the fill-time floor (tests set 0).
   */
  guard?: { secret?: string; minAgeMs?: number }
}

export type BuildOrder = { email: string; name: string; idea: string; plan: BuildPlan }

export class OrderError extends Error {}

type Invoice = { id: string; number: string; url: string; warning?: string }

const day = (d: Date) => d.toISOString().slice(0, 10)

/** Form fields to an order, or the reason they are not one. */
export function readOrder(form: Record<string, unknown>): BuildOrder {
  const str = (k: string, max: number) => String(form[k] ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max)
  const email = str('email', 254).toLowerCase()
  const idea = str('idea', 2000)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new OrderError('Which email should the invoice go to?')
  if (idea.length < 10) throw new OrderError('Tell us what the app should do, in a sentence or two.')
  // A page cached from before the plans existed posts no plan: that was the monthly offer.
  const plan: BuildPlan = str('plan', 10) === 'yearly' ? 'yearly' : 'monthly'
  return { email, name: str('name', 80), idea, plan }
}

/** Selling to us, not buying: no idea that mentions these is an app. */
const SELLING = /\b(guest post|backlinks?|seo services|rank (your|on) (website|google))\b/i
/** Stock enquiry sentences form-guard does not know (it knows the pricing/availability/process one). */
const CANNED = [/interested in (scheduling|booking) a (brief|quick|short) (consultation|call)/i]

/**
 * Contact-form spam: the stock "questions about pricing, availability, and the
 * general process of working with you" note sent to every form on the web.
 * It is spam only when nothing is left once its stock sentences and
 * pleasantries are taken out (form-guard's substance()), so a real buyer who
 * opens with the same line and then describes an app still gets an invoice.
 */
export function looksLikeSpam(order: Pick<BuildOrder, 'idea'>): boolean {
  if (SELLING.test(order.idea)) return true
  const canned = scoreSubmission({ message: order.idea }).signals.includes('contentless_request') || CANNED.some((re) => re.test(order.idea))
  if (!canned) return false
  const rest = substance(order.idea)
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !CANNED.some((re) => re.test(s)))
    .join(' ')
  return rest.length < 20
}

export async function orderByInvoice(cfg: BuildInvoicing, order: BuildOrder, now = new Date()): Promise<{ build: Invoice; hosting: Invoice | null }> {
  const doFetch = cfg.fetch ?? fetch
  const base = cfg.payAgentUrl.replace(/\/+$/, '')
  const send = async (body: Record<string, unknown>): Promise<Invoice> => {
    const res = await doFetch(`${base}/api/v1/invoices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({ to_email: order.email, ...(order.name ? { to_name: order.name } : {}), ...body }),
      signal: AbortSignal.timeout(45_000),
    })
    const data = (await res.json().catch(() => ({}))) as Partial<Invoice> & { error?: string }
    if (!res.ok || !data.id || !data.url) throw new OrderError(data.error ? `pay.agent: ${data.error}` : `pay.agent answered ${res.status}`)
    return { id: data.id, number: data.number ?? '', url: data.url, ...(data.warning ? { warning: data.warning } : {}) }
  }
  const summary = order.idea.split('\n')[0]!.slice(0, 120)
  let build: Invoice
  let hosting: Invoice | null = null
  let lines: string
  let dueNow: number
  if (order.plan === 'yearly') {
    // One invoice: the build is free with a year paid up front; CoinPay sends the next one a year on.
    build = await send({
      amount_usd: YEARLY_USD,
      description: `App build (free with the year) and the first year online, then $${YEARLY_USD} a year: ${summary}`,
      due_date: day(now),
      recurrence: 'yearly',
    })
    lines = `Plan: yearly, $${YEARLY_USD} a year, build free.\n$${YEARLY_USD} now, repeats yearly: ${build.url} (${build.number})`
    dueNow = YEARLY_USD
  } else {
    build = await send({ amount_usd: BUILD_USD, description: `App build, including the first 30 days online: ${summary}`, due_date: day(now) })
    hosting = await send({
      amount_usd: HOSTING_USD,
      description: `Hosting, $${HOSTING_USD} a month after the first 30 days: ${summary}`,
      due_date: day(new Date(now.getTime() + 30 * 86_400_000)),
      recurrence: 'monthly',
    })
    lines = `Plan: monthly, $${BUILD_USD} then $${HOSTING_USD}/mo.\n$${BUILD_USD} build: ${build.url} (${build.number})\n$${HOSTING_USD}/mo hosting from day 31: ${hosting.url} (${hosting.number})`
    dueNow = BUILD_USD
  }
  if (cfg.mailer && cfg.notifyTo) {
    const text = `New pit.world build, by invoice.\n\nFrom: ${order.name || '(no name)'} <${order.email}>\n\nIdea:\n${order.idea}\n\n${lines}\n\nStart the build on chovy.com once the $${dueNow} is paid.`
    await cfg.mailer({ to: cfg.notifyTo, subject: `pit.world build (${order.plan}): ${summary.slice(0, 60)}`, text, html: `<pre>${text.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!)}</pre>`, replyTo: order.email }).catch((e) => console.error('build order email:', e instanceof Error ? e.message : e))
  }
  return { build, hosting }
}
