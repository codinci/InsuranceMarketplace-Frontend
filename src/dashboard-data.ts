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
  preAuthRequired?: boolean
  requiredDocuments: string[] | null
  children: Benefit[] | null
}
/** Quotes and plans list only the first two. The terms of a sold policy also say when a rule applies. */
export type WaitingRule = {
  code: string
  days: number
  precedence?: number
  cause?: string | null
  surgical?: boolean | null
  conditionTags?: string[] | null
  benefits?: string[] | null
}
export type Cancellation = {
  noticeDays: number | null
  refundModel?: string | null
  noRefundAfterMonths?: number | null
  noRefundIfClaims?: boolean | null
}
export type Member = {
  memberNumber: string
  relationship: string
  firstName: string
  lastName: string
  dateOfBirth: string | null
}
export type Charge = { code: string; amount: number }
export type Premium = {
  modules: { module: string; option: string; amount: number }[]
  adjustments: Charge[] | null
  levies: Charge[] | null
  annualPremium: number
  currency: string
}
export type PolicyDetail = {
  id: string
  policyNumber: string
  status: string
  /** The premium payment, created with the policy. */
  paymentId: string | null
  insurerCode: string
  planCode: string
  coverType: string
  startDate: string
  endDate: string
  premium: Premium | null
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
  surgical?: boolean
  conditionTags?: string[] | null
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
export type ClaimDetails = {
  memberId: string
  moduleCode: string
  benefitCode: string
  cause: 'ACCIDENT' | 'ILLNESS'
  surgical: boolean
  conditionTags: string[]
  incidentDate: string
  providerName: string
  description: string
  amountClaimed: number
}
export type ClaimInput = { policyId: string; claim: ClaimDetails }
/** A policy as the claims service knows it. Its automatic checks read these same records. */
export type ClaimPolicy = {
  policyId: string
  policyNumber: string
  status: string
  coverStart: string | null
  coverEnd: string | null
  cancelEffectiveDate: string | null
  members: Member[]
  termsSnapshot: (NonNullable<PolicyDetail['termsSnapshot']> & { insurerCode: string; planCode: string }) | null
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
export type Payments = {
  items: Payment[]
  partial: boolean
  /** Policies and claims left out of a partial list, so having no payment here says nothing about them. */
  unchecked?: string[]
}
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
  /** AT_START, or NEXT_BIRTHDAY when members are rated at the age they turn next. */
  ageBasis: string
  eligibility: {
    coverTypes: string[] | null
    principalAge: { min: number; max: number } | null
    spouseAge: { min: number; max: number } | null
    childAge: { min: number; max: number; maxIfStudent: number | null; studentEvidenceRequired?: boolean | null } | null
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
  sex: Sex | null
  nationalIdMasked: string | null
  phone: string | null
}
export type Sex = 'FEMALE' | 'MALE'
export type ProfileInput = {
  firstName: string
  lastName: string
  dateOfBirth: string
  sex: Sex
  nationalId: string
  phone: string
}
export type Relationship = 'PRINCIPAL' | 'SPOUSE' | 'CHILD'
export type QuoteMember = { relationship: Relationship; sex: Sex; dateOfBirth: string; student: boolean }
export type QuoteInput = {
  planId: string
  coverType: string
  startDate: string
  members: QuoteMember[]
  /** Module code to option code. */
  selectedModules: Record<string, string>
}
export type Quote = QuoteInput & {
  id: string
  insurerCode: string
  planCode: string
  premium: Premium
  validUntil: string
  status: string
}
export type PurchaseInput = {
  quoteId: string
  members: (QuoteMember & { firstName: string; lastName: string })[]
  declaration: { preExistingConditions: boolean; accepted: boolean }
}

/* ---------- Client ---------- */

export type Fetcher = (path: string, init?: RequestInit) => Promise<Response>

export type Issue = { code?: string; field?: string; memberIndex?: number }

/** Failures of a service the server asks before it changes anything. */
const REFUSED_EARLY = ['PAYMENT_UNAVAILABLE', 'POLICY_UNAVAILABLE']

/** The message is always ours, never server text. The code and issues help pages choose better words. */
export class DashboardError extends Error {
  readonly status: number
  readonly code: string
  readonly issues: Issue[]
  constructor(status: number, code = '', issues: Issue[] = []) {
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
    this.code = code
    this.issues = issues
  }

  /** Whether a change that failed like this may still have been carried out. */
  get uncertain(): boolean {
    return this.status === 0 || this.status === 408 || (this.status >= 500 && !REFUSED_EARLY.includes(this.code))
  }
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** Keeps the stable codes of a problem response and drops its text. */
async function failure(response: Response): Promise<DashboardError> {
  const body = record(await response.json().catch(() => null))
  const errors = Array.isArray(body.errors) ? body.errors.map(record) : []
  return new DashboardError(
    response.status,
    typeof body.code === 'string' ? body.code : '',
    errors.map(({ code, field, memberIndex }) => ({
      code: typeof code === 'string' ? code : undefined,
      field: typeof field === 'string' ? field : undefined,
      memberIndex: typeof memberIndex === 'number' ? memberIndex : undefined,
    })),
  )
}

type Page<T> = { content: T[]; totalPages: number }

/** The gateway allows a burst of 100 requests, and payments need one request per reference. */
export const PAYMENT_LOOKUPS = 30
const LOOKUPS_AT_ONCE = 5
/** The overview shows only a few payments, so it looks up only the policies and claims that matter most. */
export const OVERVIEW_LOOKUPS = 8
const HISTORY = '/api/v1/payments#'
const PAID_OUT = ['APPROVED', 'PAYOUT_PENDING', 'PAID', 'PAYOUT_FAILED']

/** One try at paying a premium. The key makes a repeat return the first result, not charge again. */
export type PayAttempt = {
  key: string
  decline: boolean
  /** The payment's status before this try, to tell a new failure from an old one. */
  from: string
}

export type Api = ReturnType<typeof createApi>

/** Results of cached reads that have arrived, so a page seen before is drawn at once and not as a loading state. */
const arrived = new WeakMap<Promise<unknown>, { data: unknown }>()
export const arrivedData = <T,>(pending: Promise<T>) => arrived.get(pending) as { data: T } | undefined

/** Caches each successful read until clear(), so moving between views does not refetch. */
export function createApi(fetcher: Fetcher) {
  const cache = new Map<string, Promise<unknown>>()

  async function read<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response
    try {
      response = init ? await fetcher(path, init) : await fetcher(path)
    } catch {
      throw new DashboardError(0)
    }
    if (!response.ok) throw await failure(response)
    try {
      return (await response.json()) as T
    } catch {
      throw new DashboardError(502)
    }
  }

  /** Sends a change once. Only the customer decides whether to send it again. */
  const write = <T>(method: 'POST' | 'PUT', path: string, body?: unknown, headers?: Record<string, string>) =>
    read<T>(path, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key)
    if (hit) return hit as Promise<T>
    const pending = load()
    cache.set(key, pending)
    pending.then(
      (data) => arrived.set(pending, { data }),
      () => {
        if (cache.get(key) === pending) cache.delete(key)
      },
    )
    return pending
  }

  const get = <T>(path: string) => cached(path, () => read<T>(path))

  async function pages<T>(path: string): Promise<T[]> {
    const items: T[] = []
    for (let page = 0; ; page++) {
      const body = await read<Page<T> | null>(`${path}?page=${page}&size=100`)
      if (!body || !Array.isArray(body.content)) throw new DashboardError(502)
      items.push(...body.content)
      if (!body.content.length || page + 1 >= body.totalPages) return items
    }
  }

  const all = <T>(path: string) => cached(path, () => pages<T>(path))

  const id = encodeURIComponent
  const policies = () => all<PolicySummary>('/api/v1/policies')
  const claims = () => all<Claim>('/api/v1/claims')

  /** Forgets everything that buying or paying changes. */
  function forgetCover() {
    for (const key of [...cache.keys()]) {
      if (/^\/api\/v1\/(policies|payments|quotes)/.test(key)) cache.delete(key)
    }
  }

  /** Forgets the claim list, and what one claim has paid out. */
  function forgetClaims(claimId?: string) {
    cache.delete('/api/v1/claims')
    for (const key of [...cache.keys()]) if (key.startsWith(HISTORY)) cache.delete(key)
    if (claimId) cache.delete(`/api/v1/payments?referenceId=${id(claimId)}`)
  }

  /** Changes one claim and returns it as the server now has it. */
  async function changeClaim(method: 'POST' | 'PUT', path: string, body?: unknown): Promise<Claim> {
    try {
      const claim = await write<Claim>(method, `/api/v1/claims${path}`, body)
      if (!claim?.id || typeof claim.status !== 'string') throw new DashboardError(502)
      return claim
    } finally {
      forgetClaims()
    }
  }

  return {
    clear: () => cache.clear(),
    forgetCover,
    forgetClaims,
    /**
     * Pay attempts whose result is unknown, by payment id. Trying again must reuse the same key and
     * choice. They outlive clear() on purpose, and are gone when the customer signs out.
     */
    unresolved: new Map<string, PayAttempt>(),
    saveProfile: async (input: ProfileInput) => {
      cache.delete('profile')
      const saved = await write<Profile>('PUT', '/api/v1/me/profile', input)
      cache.set('profile', Promise.resolve(saved))
      return saved
    },
    createQuote: async (input: QuoteInput) => {
      const quote = await write<Quote>('POST', '/api/v1/quotes', input)
      if (!quote?.id || !quote.premium) throw new DashboardError(502)
      return quote
    },
    quote: (quoteId: string) => get<Quote>(`/api/v1/quotes/${id(quoteId)}`),
    /** The server accepts one purchase per quote, so sending it twice cannot buy two policies. */
    purchase: async (input: PurchaseInput) => {
      try {
        const policy = await write<PolicyDetail>('POST', '/api/v1/policies', input)
        if (!policy?.id) throw new DashboardError(502)
        return policy
      } finally {
        forgetCover()
      }
    },
    /** Never cached: these two decide whether to ask for money. */
    policyNow: (policyId: string) => read<PolicyDetail>(`/api/v1/policies/${id(policyId)}`),
    paymentNow: (paymentId: string) => read<Payment>(`/api/v1/payments/${id(paymentId)}`),
    pay: async (paymentId: string, attempt: PayAttempt) => {
      try {
        const payment = await write<Payment>(
          'POST',
          `/api/v1/payments/${id(paymentId)}/pay`,
          attempt.decline ? { simulate: 'FAIL' } : undefined,
          { 'Idempotency-Key': attempt.key },
        )
        if (typeof payment?.status !== 'string') throw new DashboardError(502)
        return payment
      } finally {
        forgetCover()
      }
    },
    policies,
    claims,
    policy: (policyId: string) => get<PolicyDetail>(`/api/v1/policies/${id(policyId)}`),
    /** Never cached: a reviewer can move a claim at any time, and these decide what is offered next. */
    claim: (claimId: string) => read<Claim>(`/api/v1/claims/${id(claimId)}`),
    claimsNow: () => pages<Claim>('/api/v1/claims'),
    history: (claimId: string) => pages<StatusChange>(`/api/v1/claims/${id(claimId)}/history`),
    documents: (claimId: string) => pages<ClaimDocument>(`/api/v1/claims/${id(claimId)}/documents`),
    claimPolicies: () => pages<ClaimPolicy>('/api/v1/claims/policies'),
    claimPolicy: (policyId: string) => read<ClaimPolicy>(`/api/v1/claims/policies/${id(policyId)}`),
    /** The server has no key to recognise a repeat, so callers must look for the draft before resending. */
    createClaim: (input: ClaimInput) => changeClaim('POST', '', input),
    updateClaim: (claimId: string, details: ClaimDetails) => changeClaim('PUT', `/${id(claimId)}`, details),
    submitClaim: (claimId: string) => changeClaim('POST', `/${id(claimId)}/submit`),
    withdrawClaim: (claimId: string) => changeClaim('POST', `/${id(claimId)}/withdraw`),
    respondToClaim: (claimId: string) => changeClaim('POST', `/${id(claimId)}/respond`),
    uploadDocument: async (claimId: string, docType: string, file: File) => {
      const body = new FormData()
      body.append('docType', docType)
      body.append('file', file, file.name)
      const saved = await read<ClaimDocument>(`/api/v1/claims/${id(claimId)}/documents`, { method: 'POST', body })
      if (!saved?.id) throw new DashboardError(502)
      return saved
    },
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
    paymentsFor: async (referenceId: string): Promise<Payments> => ({
      items: await read<Payment[]>(`/api/v1/payments?referenceId=${id(referenceId)}`),
      partial: false,
    }),
    payments: (limit = PAYMENT_LOOKUPS) =>
      cached(HISTORY + limit, async (): Promise<Payments> => {
        const [ownPolicies, ownClaims] = await Promise.all([policies(), claims()])
        // Unpaid policies first: whether their premium has arrived decides what the customer is asked to do.
        const sorted = sortPolicies(ownPolicies, today())
        const unpaid = (policy: PolicySummary) => policy.status === 'PENDING_PAYMENT'
        const references = [
          ...[...sorted.filter(unpaid), ...sorted.filter((policy) => !unpaid(policy))].map((policy) => policy.id),
          ...ownClaims.filter((claim) => PAID_OUT.includes(claim.status)).map((claim) => claim.id),
        ]
        const wanted = references.slice(0, limit)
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
        return { items, partial: references.length > wanted.length, unchecked: references.slice(limit) }
      }),
  }
}

/* ---------- Words, money and dates ---------- */

const DAY = 86_400_000
/** Nairobi is three hours ahead of UTC all year. */
const NAIROBI = 3 * 3_600_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']

// Written out because the browser's own formatters take a phone a fifth of a second to set up, before anything is
// drawn. dashboard-data.test.ts checks that both give the same text.
const inWords = (date: Date) => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`
const inNairobi = (date: Date) => new Date(date.getTime() + NAIROBI)

/** The insurer's business date, as YYYY-MM-DD. */
export const today = (now = new Date()): string => inNairobi(now).toISOString().slice(0, 10)

export function formatDate(value: string | null | undefined): string {
  if (!value) return 'Not set'
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const date = new Date(dateOnly ? value + 'T00:00:00Z' : value)
  if (Number.isNaN(date.getTime())) return 'Not set'
  return inWords(dateOnly ? date : inNairobi(date))
}

/** An instant in Nairobi time, for deadlines where the hour matters. */
export function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not set'
  return `${formatDate(value)}, ${inNairobi(date).toISOString().slice(11, 16)}`
}

export function money(amount: number | null | undefined, currency = 'KES'): string {
  if (amount == null) return 'Not set'
  const absolute = Math.abs(amount)
  const fixed = absolute.toFixed(Number.isInteger(amount) ? 0 : 2)
  // Fractional cents use decimal rounding. Binary toFixed alone rounds 1.005 down.
  if (Number(fixed) !== absolute) {
    const rounded = absolute.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return `${amount < 0 ? '\u2212' : ''}${currency}\u00a0${rounded}`
  }
  const [whole, cents] = fixed.split('.')
  const value = whole!.replace(/\B(?=(\d{3})+$)/g, ',') + (cents ? '.' + cents : '')
  return `${amount < 0 ? '\u2212' : ''}${currency}\u00a0${value}`
}

/** Codes that do not read as English once the underscores are gone. */
const KNOWN_WORDS: Record<string, string> = {
  'op consult': 'Outpatient consultation',
  'pre existing': 'Pre-existing conditions',
  'illness surgery': 'Surgery for an illness',
}

export function humanise(code: string | null | undefined): string {
  if (!code) return ''
  const words = code.replace(/[_-]+/g, ' ').trim().toLowerCase()
  if (Object.hasOwn(KNOWN_WORDS, words)) return KNOWN_WORDS[words]!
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
  // Only yearly limits have a count, and it counts approved claims.
  if (limit.maxCount != null) parts.push(`${count(limit.maxCount, 'claim')} a year`)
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

/**
 * Whether the premium of an unconfirmed policy has arrived, leaving out any refund filed under the same policy.
 * Unknown until its payments were really looked up, so nobody is asked to pay twice.
 */
export function premiumState(payments: Payments | undefined, policyId: string): 'received' | 'owed' | 'unknown' {
  if (!payments || payments.unchecked?.includes(policyId)) return 'unknown'
  const premium = payments.items.find((payment) => payment.referenceType === 'POLICY' && payment.referenceId === policyId)
  return premium?.status === 'SUCCEEDED' ? 'received' : 'owed'
}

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
      return 'Not active yet. Cover needs a paid and confirmed premium'
    case 'ended':
      return `Cover ended on ${formatDate(policy.endDate)}`
    case 'cancelled': {
      const from = detail?.cancelEffectiveDate
      if (!from) {
        return detail?.cancelReason === 'UNPAID'
          ? 'Cancelled because the premium was not paid'
          : 'This policy was cancelled'
      }
      if (from <= policy.startDate) return 'Cancelled. Cover never starts'
      if (day < policy.startDate) {
        return `Cancelled. Cover runs from ${formatDate(policy.startDate)} to ${formatDate(shiftDay(from, -1))}`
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
      text: 'Compare plans, then get a quote for yourself or your family.',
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
        text: 'Pay your premium before the payment window closes to avoid cancellation.',
      }
    default:
      return {
        title: `Hello, ${firstName}.`,
        text: 'Check your policy details for cover dates and cancellation notices.',
      }
  }
}

/* ---------- Routes ---------- */

export type Section = 'overview' | 'policies' | 'claims' | 'payments' | 'plans' | 'quotes' | 'account' | 'inbox'
export type Action = 'quote' | 'pay' | 'edit' | 'new' | 'claim' | 'cancel' | 'compare'
export type Route = { section: Section; id?: string; action?: Action }
const DETAILS = ['policies', 'claims', 'payments', 'plans', 'quotes']

export function parseRoute(hash: string): Route {
  const [section = '', id, action] = hash.replace(/^#\/?/, '').split('/')
  if (!['policies', 'claims', 'payments', 'plans', 'quotes', 'account', 'inbox'].includes(section)) {
    return { section: 'overview' }
  }
  const route: Route = { section: section as Section }
  if (section === 'account' && id === 'edit') route.action = 'edit'
  if (section === 'claims' && id === 'new') return { section, action: 'new' }
  if (section === 'plans' && id === 'compare') return { section, action: 'compare' }
  if (id && DETAILS.includes(section)) {
    try {
      route.id = decodeURIComponent(id)
    } catch {
      // A malformed link falls back to the list.
    }
  }
  if (route.id && section === 'plans' && action === 'quote') route.action = 'quote'
  if (route.id && section === 'policies' && (action === 'pay' || action === 'claim' || action === 'cancel')) route.action = action
  if (route.id && section === 'claims' && action === 'edit') route.action = 'edit'
  // Quotes have no list of their own.
  return section === 'quotes' && !route.id ? { section: 'plans' } : route
}
export const link = (section: Section, id?: string, action?: Action) =>
  section === 'overview'
    ? '#/'
    : `#/${section}${id ? '/' + encodeURIComponent(id) : ''}${action ? '/' + action : ''}`
