/** Rules for looking after a policy: payment details, cancelling, and comparing plans. */
import {
  DashboardError,
  formatDate,
  humanise,
  limitText,
  link,
  phaseOf,
  shiftDay,
  type Benefit,
  type Cancellation,
  type Claim,
  type Fetcher,
  type Limit,
  type Payment,
  type Payments,
  type PlanDetail,
  type PolicyDetail,
} from './dashboard-data'

/* ---------- Links ---------- */

export const paymentLink = (paymentId: string) => link('payments', paymentId)
export const cancelLink = (policyId: string) => `${link('policies', policyId)}/cancel`

export const MOST_COMPARED = 3
const COMPARE = '#/plans/compare'
export const compareLink = (planIds: string[]) =>
  planIds.length ? `${COMPARE}/${planIds.map(encodeURIComponent).join(',')}` : COMPARE

/** The plans named in a comparison link, or undefined when the link is for another page. */
export function parseCompare(hash: string): string[] | undefined {
  if (hash !== COMPARE && !hash.startsWith(COMPARE + '/')) return undefined
  try {
    const ids = hash.slice(COMPARE.length + 1).split(',').filter(Boolean).map(decodeURIComponent)
    return [...new Set(ids)].slice(0, MOST_COMPARED)
  } catch {
    return []
  }
}

/* ---------- Payments ---------- */

/** The payment service also returns the provider's reference, once the money has moved. */
export type PaymentRecord = Payment & { providerRef?: string | null }

const isOwed = (payment: Payment) =>
  payment.referenceType === 'POLICY' && ['PENDING', 'FAILED'].includes(payment.status)

/** A premium that is still owed goes straight to the page that takes it. */
export const paymentHref = (payment: Payment) =>
  isOwed(payment) ? link('policies', payment.referenceId, 'pay') : paymentLink(payment.id)

/** Without the policy's status, the pay page itself decides whether there is anything to pay. */
export const canResume = (payment: Payment, policyStatus?: string) =>
  isOwed(payment) && (policyStatus === undefined || policyStatus === 'PENDING_PAYMENT')

export function paymentStory(payment: Payment, policyStatus?: string): string {
  switch (payment.referenceType) {
    case 'POLICY':
      switch (payment.status) {
        case 'SUCCEEDED':
          return 'You paid this premium to your insurer.'
        case 'EXPIRED':
          return 'This premium was not paid before its policy was cancelled. Nothing was charged.'
        case 'PENDING':
        case 'FAILED':
          if (!canResume(payment, policyStatus)) return 'This policy is no longer waiting for a premium, so there is nothing to pay.'
          return payment.status === 'FAILED'
            ? 'The last attempt was declined and nothing was charged. You can try again.'
            : 'This premium is due. The policy is confirmed once it is paid.'
      }
      break
    case 'CLAIM':
    case 'REFUND': {
      const what = payment.referenceType === 'CLAIM' ? 'claim payout' : 'premium refund'
      switch (payment.status) {
        case 'SUCCEEDED':
          return `Your insurer paid this ${what} to you.`
        case 'PENDING':
          return `This ${what} is on its way to you. You do not need to do anything.`
        case 'FAILED':
          return `This ${what} has not reached you yet because the last attempt failed. Your insurer has to send it again.`
      }
    }
  }
  return 'We do not recognise this payment’s status. Refresh the page shortly.'
}

/** Other transactions for the same policy or claim. A premium and its refund share the policy id. */
export const relatedPayments = (payments: Payments, payment: Payment) =>
  payments.items.filter((entry) => entry.referenceId === payment.referenceId && entry.id !== payment.id)

/* ---------- Cancelling ---------- */

export type CancellationTerms = Cancellation

/** Adds calendar months the way the server does: 31 August plus six months is the last day of February. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0))
  last.setUTCDate(Math.min(date, last.getUTCDate()))
  return last.toISOString().slice(0, 10)
}

export type CancelReview =
  | { state: 'cancelled' | 'ended' | 'confirming' | 'unclear' }
  /** The notice would run past the end of cover, which the server refuses. */
  | { state: 'late'; noticeDays: number; effective: string }
  /** Never paid for, so it stops at once. */
  | { state: 'unpaid' }
  | { state: 'active'; terms: CancellationTerms | null; noticeDays: number; effective: string }

/** What cancelling today would mean. The server decides again when the customer confirms. */
export function reviewCancellation(policy: PolicyDetail, payment: Payment | undefined, day: string): CancelReview {
  if (policy.status === 'PENDING_PAYMENT') {
    // The money has arrived and cover is about to be confirmed, so the plan's own rules will apply.
    return { state: payment?.status === 'SUCCEEDED' ? 'confirming' : 'unpaid' }
  }
  switch (phaseOf(policy, day)) {
    case 'cancelled':
      return { state: 'cancelled' }
    case 'ended':
      return { state: 'ended' }
    case 'unknown':
      return { state: 'unclear' }
  }
  if (!policy.termsSnapshot) return { state: 'unclear' }
  const terms = policy.termsSnapshot.cancellation as CancellationTerms | null
  // The server reads missing terms as no notice and no refund. Terms it sent but we cannot read are different.
  if (terms && (terms.noticeDays == null || !['PRO_RATA', 'NONE'].includes(terms.refundModel ?? ''))) {
    return { state: 'unclear' }
  }
  const noticeDays = terms?.noticeDays ?? 0
  const effective = shiftDay(day, noticeDays)
  return effective > policy.endDate
    ? { state: 'late', noticeDays, effective }
    : { state: 'active', terms, noticeDays, effective }
}

/** The plan's refund rule in words, for any plan or policy. */
export function refundRule(terms: CancellationTerms | null | undefined): string {
  if (!terms || terms.refundModel === 'NONE') return 'No refund when you cancel'
  if (terms.refundModel !== 'PRO_RATA') return 'Ask the insurer about refunds'
  const ends: string[] = []
  if (terms.noRefundAfterMonths != null) ends.push(`from ${terms.noRefundAfterMonths} months after cover starts`)
  if (terms.noRefundIfClaims) ends.push('once a claim is submitted')
  return `Part refund for unused days${ends.length ? `. No refund ${ends.join(', or ')}` : ''}`
}

export type RefundOutlook = { possible: boolean; text: string; checks: string[] }

/** Whether a refund can follow. Never an amount: only the server's answer gives one. */
export function refundOutlook(
  policy: PolicyDetail,
  review: Extract<CancelReview, { state: 'active' }>,
  day: string,
  claims: Claim[] | undefined,
): RefundOutlook {
  const { terms, effective } = review
  const none = (text: string) => ({ possible: false, text, checks: [] })
  if (!terms || terms.refundModel === 'NONE') return none('This plan gives no refund when you cancel.')
  if (terms.noRefundAfterMonths != null) {
    const cutoff = addMonths(policy.startDate, terms.noRefundAfterMonths)
    if (day >= cutoff) return none(`This plan gives no refund from ${formatDate(cutoff)}, which has passed.`)
  }
  // A withdrawn claim still counts, because it was submitted.
  const submitted = claims?.some((claim) => claim.policyId === policy.id && claim.submittedAt)
  if (terms.noRefundIfClaims && submitted) {
    return none('This plan gives no refund once a claim has been submitted, and you have submitted one on this policy.')
  }
  const checks: string[] = []
  if (terms.noRefundAfterMonths != null) {
    checks.push(`You must cancel before ${formatDate(addMonths(policy.startDate, terms.noRefundAfterMonths))}.`)
  }
  if (terms.noRefundIfClaims) {
    checks.push(
      claims
        ? 'No claim may have been submitted on this policy. We see none, and your insurer checks again when you cancel.'
        : 'No claim may have been submitted on this policy. We could not check your claims just now. Your insurer checks when you cancel.',
    )
  }
  const from = effective > policy.startDate ? effective : policy.startDate
  return {
    possible: true,
    text: `This plan refunds the share of your premium for unused days, ${formatDate(from)} to ${formatDate(policy.endDate)}. Your insurer works out the amount when you cancel, and we show it here straight after.`,
    checks,
  }
}

/** Changes when something the customer based their decision on changes. */
export const reviewKey = (policy: PolicyDetail, payment: Payment | undefined, day: string) =>
  JSON.stringify([reviewCancellation(policy, payment, day), policy.startDate, policy.endDate])

/** Sends the cancellation once, and returns the policy as the server left it. */
export async function cancelPolicy(fetcher: Fetcher, policyId: string): Promise<PolicyDetail> {
  let response: Response
  try {
    response = await fetcher(`/api/v1/policies/${encodeURIComponent(policyId)}/cancel`, { method: 'POST' })
  } catch {
    throw new DashboardError(0)
  }
  const body = (await response.json().catch(() => null)) as (Partial<PolicyDetail> & { code?: unknown }) | null
  if (!response.ok) throw new DashboardError(response.status, typeof body?.code === 'string' ? body.code : '')
  if (body?.id !== policyId || body.status !== 'CANCELLED') throw new DashboardError(502)
  return body as PolicyDetail
}

/** The server rolls everything back when it cannot check claims, so that failure is certain. */
export const cancelUncertain = (error: DashboardError) => error.uncertain && error.code !== 'CLAIMS_UNAVAILABLE'

const CANCEL_WORDS = new Map([
  ['CLAIMS_UNAVAILABLE', 'Your insurer could not check your claims, so nothing was cancelled. Try again shortly.'],
  ['NOTICE_PAST_END', 'The notice period would end after your cover does, so nothing was cancelled.'],
  ['POLICY_NOT_CANCELLABLE', 'This policy can no longer be cancelled.'],
  ['CONFLICT', 'This policy changed at the same moment, so nothing was cancelled. Review it and try again.'],
])
export const cancelMessage = (error: DashboardError) =>
  CANCEL_WORDS.get(error.code) ??
  (error.status === 401 ? 'Your sign-in was being renewed, so nothing was cancelled. Please try again.' : error.message)

/* ---------- Comparing ---------- */

type Module = PlanDetail['modules'][number]
/** A benefit, and the nearest benefit above it with a limit of its own. */
export type Placed = { benefit: Benefit; within?: string }
/** One level of a module. The name is empty when there is nothing to tell apart. */
export type Level<T> = { name: string; value: T }

export const limitWords = (limit: Limit | null | undefined, currency: string) =>
  limit ? limitText({ ...limit, scope: null }, currency) : ''

function placed(
  benefits: Benefit[] | null,
  within: string | undefined,
  into: Map<string, Placed>,
  inherited: Benefit['copay'],
) {
  for (const benefit of benefits ?? []) {
    const copay = benefit.copay ?? inherited
    into.set(benefit.code, { benefit: { ...benefit, copay }, within })
    placed(benefit.children, benefit.limit ? benefit.code : within, into, copay)
  }
  return into
}

const inside = (option: Module['options'][number]) => {
  const top = option.benefits
  return placed(top?.children ?? null, top?.limit ? top.code : undefined, new Map(), top?.copay ?? null)
}

/** Names levels by their limits, because option codes mean little to a customer. */
function levelNames(module: Module, currency: string): string[] {
  if (module.options.length < 2) return ['']
  const names = module.options.map((option) => limitWords(option.benefits?.limit, currency))
  return new Set(names).size === names.length && names.every(Boolean)
    ? names
    : module.options.map((option) => option.code)
}

export function moduleLevels(module: Module, currency: string): Level<Benefit | null>[] {
  const names = levelNames(module, currency)
  return module.options.map((option, i) => ({ name: names[i]!, value: option.benefits }))
}

/** One benefit at every level of a module. Levels that treat it alike are shown once. */
export function benefitLevels(module: Module, code: string, currency: string): Level<Placed | undefined>[] {
  const names = levelNames(module, currency)
  const levels = module.options.map((option, i) => ({ name: names[i]!, value: inside(option).get(code) }))
  const alike = new Set(levels.map(({ value }) => JSON.stringify(value && [value.benefit.limit, value.benefit.copay, value.benefit.preAuthRequired, value.within])))
  return alike.size === 1 ? [{ name: levels.length > 1 ? 'Every level' : '', value: levels[0]!.value }] : levels
}

/** Every module any of the plans has, with every benefit inside it, in the plans' own order. */
export function comparisonRows(plans: PlanDetail[]): { module: string; benefits: string[] }[] {
  const rows = new Map<string, Set<string>>()
  for (const module of plans.flatMap((plan) => plan.modules)) {
    const benefits = rows.get(module.code) ?? new Set()
    rows.set(module.code, benefits)
    for (const option of module.options) for (const code of inside(option).keys()) benefits.add(code)
  }
  return [...rows].map(([module, benefits]) => ({ module, benefits: [...benefits] }))
}

export const coverTypesText = (plan: PlanDetail) =>
  plan.eligibility?.coverTypes?.map(humanise).join(' or ') || 'Not stated'
