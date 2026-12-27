/** Customer dashboard data: API types, a small caching client, and the rules that turn records into words. */

export type PolicySummary = {
  id: string
  policyNumber: string
  status: string
  insurerCode: string
  planCode: string
  startDate: string
  endDate: string
  annualPremium: number | null
  currency: string
}
export type Limit = {
  amount: number | null
  period: string | null
  scope: string | null
  maxPerVisit: number | null
  maxCount: number | null
}
export type Benefit = {
  code: string
  limit: Limit | null
  copay: { type: string; value: number } | null
  requiredDocuments: string[] | null
  children: Benefit[] | null
}
export type WaitingRule = { code: string; days: number }
export type Cancellation = { noticeDays: number | null }
export type Member = {
  memberNumber: string
  relationship: string
  firstName: string
  lastName: string
  dateOfBirth: string | null
}
export type Charge = { code: string; amount: number }
export type PolicyDetail = {
  id: string
  policyNumber: string
  status: string
  insurerCode: string
  planCode: string
  coverType: string
  startDate: string
  endDate: string
  premium: {
    modules: { module: string; option: string; amount: number }[]
    adjustments: Charge[] | null
    levies: Charge[] | null
    annualPremium: number
    currency: string
  } | null
  members: Member[]
  termsSnapshot: {
    currency: string
    modules: { module: string; option: string; benefits: Benefit | null }[]
    waitingRules: WaitingRule[] | null
    exclusions: string[] | null
    filingDeadlineDays: number | null
    cancellation: Cancellation | null
  } | null
  cancelEffectiveDate: string | null
  cancelReason: string | null
  refundAmount: number | null
}
export type Claim = {
  id: string
  claimNumber: string | null
  policyId: string
  memberId: string
  moduleCode: string
  benefitCode: string
  cause: string | null
  incidentDate: string | null
  providerName: string | null
  description: string | null
  amountClaimed: number | null
  amountApproved: number | null
  currency: string
  status: string
  rejectionReason: string | null
  decisionReason: string | null
  assessments: { ruleCode: string; result: string; detail: string | null }[] | null
  createdAt: string
  submittedAt: string | null
}
export type StatusChange = { from: string | null; to: string; reason: string | null; changedAt: string }
export type ClaimDocument = {
  id: string
  fileName: string
  docType: string
  sizeBytes: number
  uploadedAt: string
}
export type Payment = {
  id: string
  status: string
  referenceType: string
  referenceId: string
  referenceNumber: string
  amount: number
  currency: string
  createdAt: string
}
export type Payments = { items: Payment[]; partial: boolean }
export type Insurer = { id: string; code: string; name: string }
export type Plan = {
  id: string
  insurerCode: string
  productName: string
  code: string
  name: string
  currency: string
  saleTo: string | null
  modules: { code: string; mandatory: boolean; options: string[] }[]
}
export type Catalogue = { insurers: Insurer[]; plans: Plan[] }
export type PlanDetail = {
  id: string
  insurerCode: string
  insurerName: string
  name: string
  currency: string
  eligibility: {
    coverTypes: string[] | null
    principalAge: { min: number; max: number } | null
    spouseAge: { min: number; max: number } | null
    childAge: { min: number; max: number; maxIfStudent: number | null } | null
    maxChildren: number | null
  } | null
  modules: { code: string; mandatory: boolean; options: { code: string; benefits: Benefit | null }[] }[]
  waitingRules: WaitingRule[] | null
  exclusions: string[] | null
  filingDeadlineDays: number | null
  cancellation: Cancellation | null
}
export type Profile = {
  firstName: string
  lastName: string
  dateOfBirth: string | null
  nationalIdMasked: string | null
  phone: string | null
}

/* ---------- Client ---------- */

export type Fetcher = (path: string, init?: RequestInit) => Promise<Response>

/** The message is always ours, never server text. */
export class DashboardError extends Error {
  readonly status: number
  constructor(status: number) {
    super(
      status === 0
        ? 'We could not reach the service. Check your connection and try again.'
        : status === 401
          ? 'Your session has ended. Please sign in again.'
          : status === 403 || status === 404
            ? 'We could not find this on your account.'
            : status === 429
              ? 'Too many requests. Wait a minute, then try again.'
              : 'The service is unavailable right now. Please try again shortly.',
    )
    this.name = 'DashboardError'
    this.status = status
  }
}

type Page<T> = { content: T[]; totalPages: number }

/** The gateway allows a burst of 100 requests, and payments need one request per reference. */
export const PAYMENT_LOOKUPS = 30
const LOOKUPS_AT_ONCE = 5
const PAID_OUT = ['APPROVED', 'PAYOUT_PENDING', 'PAID', 'PAYOUT_FAILED']

export type Api = ReturnType<typeof createApi>

/** Caches each successful read until clear(), so moving between views does not refetch. */
export function createApi(fetcher: Fetcher) {
  const cache = new Map<string, Promise<unknown>>()

  async function read<T>(path: string): Promise<T> {
    let response: Response
    try {
      response = await fetcher(path)
    } catch {
      throw new DashboardError(0)
    }
    if (!response.ok) throw new DashboardError(response.status)
    try {
      return (await response.json()) as T
    } catch {
      throw new DashboardError(502)
    }
  }

  function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key)
    if (hit) return hit as Promise<T>
    const pending = load()
    cache.set(key, pending)
    pending.catch(() => {
      if (cache.get(key) === pending) cache.delete(key)
    })
    return pending
  }

  const get = <T>(path: string) => cached(path, () => read<T>(path))

  const all = <T>(path: string) =>
    cached(path, async () => {
      const items: T[] = []
      for (let page = 0; ; page++) {
        const body = await read<Page<T> | null>(`${path}?page=${page}&size=100`)
        if (!body || !Array.isArray(body.content)) throw new DashboardError(502)
        items.push(...body.content)
        if (!body.content.length || page + 1 >= body.totalPages) return items
      }
    })

  const id = encodeURIComponent
  const policies = () => all<PolicySummary>('/api/v1/policies')
  const claims = () => all<Claim>('/api/v1/claims')

  return {
    clear: () => cache.clear(),
    policies,
    claims,
    policy: (policyId: string) => get<PolicyDetail>(`/api/v1/policies/${id(policyId)}`),
    claim: (claimId: string) => get<Claim>(`/api/v1/claims/${id(claimId)}`),
    history: (claimId: string) => all<StatusChange>(`/api/v1/claims/${id(claimId)}/history`),
    documents: (claimId: string) => all<ClaimDocument>(`/api/v1/claims/${id(claimId)}/documents`),
    plan: (planId: string) => get<PlanDetail>(`/api/v1/plans/${id(planId)}`),
    /** Never cached: the link expires after five minutes. */
    documentUrl: async (claimId: string, documentId: string) => {
      const { url } = await read<{ url: string }>(
        `/api/v1/claims/${id(claimId)}/documents/${id(documentId)}/download-url`,
      )
      if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new DashboardError(502)
      return url
    },
    /** Null when the customer has not filled one in yet. */
    profile: () =>
      cached('profile', () =>
        read<Profile>('/api/v1/me/profile').catch((error: unknown) => {
          if (error instanceof DashboardError && error.status === 404) return null
          throw error
        }),
      ),
    catalogue: () =>
      cached('catalogue', async (): Promise<Catalogue> => {
        const insurers = await all<Insurer>('/api/v1/insurers')
        const plans = await Promise.all(
          insurers.map((insurer) => all<Plan>(`/api/v1/insurers/${id(insurer.code)}/plans`)),
        )
        return { insurers, plans: plans.flat() }
      }),
    /** Premiums and refunds are filed under the policy id, claim payouts under the claim id. */
    payments: () =>
      cached('payments', async (): Promise<Payments> => {
        const [ownPolicies, ownClaims] = await Promise.all([policies(), claims()])
        const references = [
          ...sortPolicies(ownPolicies, today()).map((policy) => policy.id),
          ...ownClaims.filter((claim) => PAID_OUT.includes(claim.status)).map((claim) => claim.id),
        ]
        const wanted = references.slice(0, PAYMENT_LOOKUPS)
        const items: Payment[] = []
        for (let i = 0; i < wanted.length; i += LOOKUPS_AT_ONCE) {
          const batch = await Promise.all(
            wanted
              .slice(i, i + LOOKUPS_AT_ONCE)
              .map((reference) => get<Payment[]>(`/api/v1/payments?referenceId=${id(reference)}`)),
          )
          items.push(...batch.flat())
        }
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        return { items, partial: references.length > wanted.length }
      }),
  }
}

/* ---------- Words, money and dates ---------- */

const ZONE = 'Africa/Nairobi'
const DAY = 86_400_000

/** The insurer's business date, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return 'Not set'
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const date = new Date(dateOnly ? value + 'T00:00:00Z' : value)
  if (Number.isNaN(date.getTime())) return 'Not set'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: dateOnly ? 'UTC' : ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

export function money(amount: number | null | undefined, currency = 'KES'): string {
  if (amount == null) return 'Not set'
  const digits = Number.isInteger(amount) ? 0 : 2
  const value = new Intl.NumberFormat('en-GB', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount)
  return `${currency}\u00a0${value}`
}

export function humanise(code: string | null | undefined): string {
  if (!code) return ''
  const words = code.replace(/[_-]+/g, ' ').trim().toLowerCase()
  if (words === 'op consult') return 'Outpatient consultation'
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function count(n: number, one: string, many = one + 's'): string {
  return `${n} ${n === 1 ? one : many}`
}

export function fileSize(bytes: number): string {
  return bytes < 1_048_576
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1_048_576).toFixed(1)} MB`
}

const PERIODS: Record<string, string> = { PER_YEAR: 'a year', PER_CLAIM: 'per claim' }

export function limitText(limit: Limit | null | undefined, currency: string): string {
  if (!limit) return ''
  const parts: string[] = []
  if (limit.amount != null) {
    const period = limit.period ? (PERIODS[limit.period] ?? humanise(limit.period).toLowerCase()) : ''
    const scope =
      limit.scope === 'SHARED' ? 'shared by all members' : limit.scope === 'PER_MEMBER' ? 'for each member' : ''
    parts.push([money(limit.amount, currency), period, scope].filter(Boolean).join(' '))
  }
  if (limit.maxPerVisit != null) parts.push(`up to ${money(limit.maxPerVisit, currency)} a visit`)
  if (limit.maxCount != null) parts.push(`maximum ${limit.maxCount}`)
  return parts.join(', ')
}

export function copayText(copay: Benefit['copay'], currency: string): string {
  if (!copay) return ''
  if (copay.type === 'PERCENT') return `You pay ${Number((copay.value * 100).toFixed(2))}%`
  return `You pay ${money(copay.value, currency)}${copay.type === 'FIXED_PER_VISIT' ? ' a visit' : ''}`
}

export type Tone = 'good' | 'wait' | 'bad' | 'quiet'
export type Label = { text: string; tone: Tone }

const CLAIM_LABELS: Record<string, Label> = {
  DRAFT: { text: 'Draft', tone: 'quiet' },
  SUBMITTED: { text: 'Submitted', tone: 'wait' },
  UNDER_REVIEW: { text: 'In review', tone: 'wait' },
  INFO_REQUESTED: { text: 'More information needed', tone: 'bad' },
  REJECTED: { text: 'Not approved', tone: 'bad' },
  APPROVED: { text: 'Approved', tone: 'good' },
  PAYOUT_PENDING: { text: 'Payout on its way', tone: 'good' },
  PAID: { text: 'Paid', tone: 'good' },
  PAYOUT_FAILED: { text: 'Payout delayed', tone: 'bad' },
  WITHDRAWN: { text: 'Withdrawn', tone: 'quiet' },
}
export const claimLabel = (status: string): Label =>
  CLAIM_LABELS[status] ?? { text: humanise(status), tone: 'quiet' }

const CLOSED_CLAIMS = ['PAID', 'REJECTED', 'WITHDRAWN']
export const isOpenClaim = (claim: Claim) => !CLOSED_CLAIMS.includes(claim.status)

export function paymentLabel(payment: Payment): Label {
  const incoming = payment.referenceType !== 'POLICY'
  switch (payment.status) {
    case 'SUCCEEDED':
      return { text: incoming ? 'Paid to you' : 'Paid', tone: 'good' }
    case 'PENDING':
      return { text: incoming ? 'Processing' : 'Due', tone: 'wait' }
    case 'FAILED':
      return { text: incoming ? 'Delayed' : 'Payment failed', tone: 'bad' }
    default:
      return { text: humanise(payment.status), tone: 'quiet' }
  }
}
const PAYMENT_KINDS: Record<string, string> = {
  POLICY: 'Premium',
  CLAIM: 'Claim payout',
  REFUND: 'Premium refund',
}
export const paymentKind = (payment: Payment) =>
  PAYMENT_KINDS[payment.referenceType] ?? humanise(payment.referenceType)

/* ---------- Policy phases ---------- */

export type Phase = 'active' | 'upcoming' | 'pending' | 'ended' | 'cancelled' | 'unknown'
type Dated = Pick<PolicySummary, 'status' | 'startDate' | 'endDate'>

/** ACTIVE means paid, which can be before cover starts, or after it ends until the expiry job runs. */
export function phaseOf(policy: Dated, day: string): Phase {
  switch (policy.status) {
    case 'ACTIVE':
      return policy.startDate > day ? 'upcoming' : policy.endDate < day ? 'ended' : 'active'
    case 'PENDING_PAYMENT':
      return 'pending'
    case 'EXPIRED':
      return 'ended'
    case 'CANCELLED':
      return 'cancelled'
    default:
      return 'unknown'
  }
}

export function policyLabel(policy: Dated, day: string): Label {
  switch (phaseOf(policy, day)) {
    case 'active':
      return { text: 'Active', tone: 'good' }
    case 'upcoming':
      return { text: 'Upcoming', tone: 'wait' }
    case 'pending':
      return { text: 'Awaiting payment', tone: 'wait' }
    case 'ended':
      return { text: 'Ended', tone: 'quiet' }
    case 'cancelled':
      return { text: 'Cancelled', tone: 'quiet' }
    default:
      return { text: humanise(policy.status), tone: 'quiet' }
  }
}

const RANK: Phase[] = ['active', 'upcoming', 'pending', 'unknown', 'cancelled', 'ended']

/** Most relevant first: cover in force, then cover to come, then the past, newest first. */
export function sortPolicies<T extends Dated>(policies: T[], day: string): T[] {
  return [...policies].sort((a, b) => {
    const phase = phaseOf(a, day)
    return (
      RANK.indexOf(phase) - RANK.indexOf(phaseOf(b, day)) ||
      (phase === 'upcoming'
        ? a.startDate.localeCompare(b.startDate)
        : b.endDate.localeCompare(a.endDate))
    )
  })
}

/** Whole days from one YYYY-MM-DD date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY)
}

/** How far through the cover year we are. The end date is itself a covered day. */
export function coverProgress(policy: Dated, day: string) {
  const total = Math.max(1, daysBetween(policy.startDate, policy.endDate) + 1)
  const elapsed = daysBetween(policy.startDate, day)
  return {
    total,
    day: Math.min(total, Math.max(0, elapsed + 1)),
    remaining: Math.max(0, daysBetween(day, policy.endDate)),
    fraction: Math.min(1, Math.max(0, elapsed / total)),
  }
}

/** One line about where cover stands. The detail adds what the list does not carry. */
export function coverLine(policy: PolicySummary, day: string, detail?: PolicyDetail | null): string {
  switch (phaseOf(policy, day)) {
    case 'active': {
      const left = coverProgress(policy, day).remaining
      return left === 0 ? 'Today is the last day of cover' : `${count(left, 'day')} of cover left after today`
    }
    case 'upcoming': {
      const wait = daysBetween(day, policy.startDate)
      return wait === 1 ? 'Cover starts tomorrow' : `Cover starts in ${count(wait, 'day')}`
    }
    case 'pending':
      return 'Cover has not started. The premium is still to be paid'
    case 'ended':
      return `Cover ended on ${formatDate(policy.endDate)}`
    case 'cancelled': {
      const from = detail?.cancelEffectiveDate
      if (!from) {
        return detail?.cancelReason === 'UNPAID'
          ? 'Cancelled because the premium was not paid'
          : 'This policy was cancelled'
      }
      return from > day
        ? `Cancelled. Members stay covered until ${formatDate(shiftDay(from, -1))}`
        : `Cancelled. Cover stopped on ${formatDate(from)}`
    }
    default:
      return humanise(policy.status)
  }
}

export function shiftDay(value: string, days: number): string {
  return new Date(Date.parse(value) + days * DAY).toISOString().slice(0, 10)
}

export function planName(
  policy: Pick<PolicySummary, 'insurerCode' | 'planCode'>,
  catalogue?: Catalogue | null,
): string {
  const plan = catalogue?.plans.find(
    (entry) => entry.insurerCode === policy.insurerCode && entry.code === policy.planCode,
  )
  return plan?.name ?? `${humanise(policy.insurerCode)} ${humanise(policy.planCode)}`
}

export function insurerName(code: string, catalogue?: Catalogue | null): string {
  return catalogue?.insurers.find((insurer) => insurer.code === code)?.name ?? humanise(code)
}

/** The overview's opening line, from the most relevant policy. */
export function headline(firstName: string, policies: PolicySummary[], day: string): { title: string; text: string } {
  const lead = sortPolicies(policies, day)[0]
  if (!lead) {
    return {
      title: `Welcome, ${firstName}.`,
      text: 'Compare plans to find cover for you and your family.',
    }
  }
  const active = policies.filter((policy) => phaseOf(policy, day) === 'active').length
  switch (phaseOf(lead, day)) {
    case 'active':
      return {
        title: `You’re covered, ${firstName}.`,
        text:
          active > 1
            ? `You have ${active} policies in force today.`
            : `Your policy is in force until ${formatDate(lead.endDate)}.`,
      }
    case 'upcoming':
      return {
        title: `Hello, ${firstName}.`,
        text: `Your cover starts on ${formatDate(lead.startDate)}.`,
      }
    case 'pending':
      return {
        title: `Almost there, ${firstName}.`,
        text: 'Your premium is due. Payments are not available in this app yet.',
      }
    default:
      return {
        title: `Hello, ${firstName}.`,
        text: 'Check your policy details for cover dates and cancellation notices.',
      }
  }
}

/* ---------- Routes ---------- */

export type Section = 'overview' | 'policies' | 'claims' | 'payments' | 'plans' | 'account'
export type Route = { section: Section; id?: string }
const DETAILS = ['policies', 'claims', 'plans']

export function parseRoute(hash: string): Route {
  const [section = '', id] = hash.replace(/^#\/?/, '').split('/')
  if (!['policies', 'claims', 'payments', 'plans', 'account'].includes(section)) {
    return { section: 'overview' }
  }
  const route: Route = { section: section as Section }
  if (id && DETAILS.includes(section)) {
    try {
      route.id = decodeURIComponent(id)
    } catch {
      // A malformed link falls back to the list.
    }
  }
  return route
}
export const link = (section: Section, id?: string) =>
  section === 'overview' ? '#/' : `#/${section}${id ? '/' + encodeURIComponent(id) : ''}`
