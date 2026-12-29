/** Customer dashboard data: API types, a small caching client, and the rules that turn records into words. */
import { followPages, PAGE_SIZE, parsePage, readPages, record, withText, type Page, type SoFar } from './paging'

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
  updatedAt?: string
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
  /** Older payments exist that are not in `items`, so a missing payment says nothing about its policy. */
  partial: boolean
}
/** The newest claims. While `partial`, a claim that is not in `items` may still exist. */
export type RecentClaims = { items: Claim[]; partial: boolean }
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

/* What each kind of record needs before a page can use it. Text alone, except where a list or an amount is counted on. */
type Check = (value: unknown) => boolean
const both =
  (text: Check, more: (value: Record<string, unknown>) => boolean): Check =>
  (value) =>
    text(value) && more(record(value))
const isPolicy = withText('id', 'policyNumber', 'status', 'insurerCode', 'planCode', 'startDate', 'endDate')
const isPolicyDetail = both(isPolicy, ({ members }) => Array.isArray(members))
const isClaim = withText('id', 'policyId', 'status', 'benefitCode')
const isClaimPolicy = both(withText('policyId', 'policyNumber', 'status'), ({ members }) => Array.isArray(members))
const isDocument = withText('id', 'docType', 'fileName', 'uploadedAt')
const isStep = withText('to', 'changedAt')
const isInsurer = withText('id', 'code', 'name')
const isPlan = both(withText('id', 'insurerCode', 'code', 'name'), ({ modules }) => Array.isArray(modules))
const isPlanDetail = both(withText('id', 'insurerCode', 'name'), ({ modules }) => Array.isArray(modules))
const isProfile = withText('firstName', 'lastName')
const isQuote = both(
  withText('id', 'planId', 'status'),
  ({ premium, members }) => typeof record(premium).annualPremium === 'number' && Array.isArray(members),
)
/** Whether a premium is owed is read from these, so a payment without them must not pass for an unpaid one. */
const isPayment = both(withText('id', 'status', 'referenceType', 'referenceId', 'currency'), ({ amount }) =>
  Number.isFinite(amount),
)

const HISTORY = '/api/v1/payments/mine'
const CLAIMS = '/api/v1/claims'
const INSURERS = '/api/v1/insurers'
const PLANS = '/api/v1/plans'
/** With policies of more insurers than this, one list of every plan may take fewer requests than a list of each. */
const FEW_INSURERS = 4
/** How many plans a customer without a policy is shown first. */
const SAMPLE = 3
/**
 * The gateway takes 100 requests at once and two a second after that. A long search uses half of the first and then half
 * of the rest, so the customer's other pages still open meanwhile.
 */
const QUICK_PAGES = 50
const SLOW_DOWN = 1000
/** How long to wait each time the gateway says that there were too many requests. */
const WAITS = [1000, 2000, 4000]

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const leave = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', leave)
      resolve()
    }, ms)
    signal?.addEventListener('abort', leave, { once: true })
  })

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

/** A read in the cache. Whoever waits for it may leave, and the last to leave ends it. */
type Read = { pending: Promise<unknown>; stop?: AbortController; waiting: number }

/**
 * Caches each successful read until clear(), so moving between views does not refetch. A read takes the signal of
 * whoever asks. It ends once all of them have left, and goes on if anyone asked without a signal.
 */
export function createApi(fetcher: Fetcher) {
  const cache = new Map<string, Read>()

  async function read<T>(path: string, init?: RequestInit, fits?: Check): Promise<T> {
    let response: Response
    try {
      response = init ? await fetcher(path, init) : await fetcher(path)
    } catch {
      throw new DashboardError(0)
    }
    if (!response.ok) throw await failure(response)
    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw new DashboardError(502)
    }
    if (fits && !fits(body)) throw new DashboardError(502)
    return body as T
  }

  /** A read that nothing remembers. */
  const now = <T>(path: string, fits: Check, signal?: AbortSignal) => read<T>(path, signal && { signal }, fits)

  /** Sends a change once. Only the customer decides whether to send it again. */
  const write = <T>(method: 'POST' | 'PUT', path: string, body?: unknown, headers?: Record<string, string>) =>
    read<T>(path, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  function cached<T>(key: string, load: (signal?: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    const entry = cache.get(key) ?? begin(key, load, signal && new AbortController())
    if (!signal) entry.stop = undefined
    else if (entry.stop) {
      entry.waiting++
      const leave = () => {
        entry.waiting--
        // The next page may ask for the same record in the same moment.
        setTimeout(() => {
          if (entry.waiting || !entry.stop) return
          if (cache.get(key) === entry) cache.delete(key)
          entry.stop.abort()
        })
      }
      signal.addEventListener('abort', leave, { once: true })
    }
    return entry.pending as Promise<T>
  }

  function begin<T>(key: string, load: (signal?: AbortSignal) => Promise<T>, stop?: AbortController): Read {
    const pending = load(stop?.signal)
    const entry: Read = { pending, stop, waiting: 0 }
    cache.set(key, entry)
    pending.then(
      (data) => {
        entry.stop = undefined
        arrived.set(pending, { data })
      },
      () => {
        entry.stop = undefined
        if (cache.get(key) === entry) cache.delete(key)
      },
    )
    return entry
  }

  const get = <T>(path: string, fits: Check, signal?: AbortSignal) => cached(path, (stop) => now<T>(path, fits, stop), signal)

  async function readPage<T>(path: string, fits: Check, page: number, signal?: AbortSignal, size = PAGE_SIZE): Promise<Page<T>> {
    const found = parsePage<T>(await now(`${path}?page=${page}&size=${size}`, () => true, signal), page, fits)
    if (!found) throw new DashboardError(502)
    return found
  }

  /** Every record of a list, read afresh. */
  const pages = async <T>(path: string, fits: Check, signal?: AbortSignal): Promise<T[]> =>
    (await readPages((n) => readPage<T>(path, fits, n, signal), () => new DashboardError(502))).items

  const forget = (path: string) => {
    for (const key of [...cache.keys()]) if (key.startsWith(path)) cache.delete(key)
  }

  /** Remembers each page, so asking for more reads only the rest, and a retry goes on where the last try failed. */
  const remembered = <T>(path: string, fits: Check, signal?: AbortSignal, most?: number) =>
    readPages(
      (n) => cached(`${path}?page=${n}`, (stop) => readPage<T>(path, fits, n, stop), signal),
      () => {
        // The page at fault may be a remembered one, so a retry has to ask for all of them again.
        forget(`${path}?page=`)
        return new DashboardError(502)
      },
      most,
    )
  /** The whole of a list. */
  const all = <T>(path: string, fits: Check, signal?: AbortSignal): Promise<T[]> =>
    cached(`${path}#all`, async (stop) => (await remembered<T>(path, fits, stop)).items, signal)
  /** The first pages of a list, and whether more follow. */
  const first = <T>(path: string, fits: Check, most: number, signal?: AbortSignal) =>
    cached(`${path}#${most}`, (stop) => remembered<T>(path, fits, stop, most), signal)

  const id = encodeURIComponent
  const policies = (signal?: AbortSignal) => all<PolicySummary>('/api/v1/policies', isPolicy, signal)
  const claims = (signal?: AbortSignal) => all<Claim>(CLAIMS, isClaim, signal)
  const insurers = (signal?: AbortSignal) => all<Insurer>(INSURERS, isInsurer, signal)

  /** The list of every plan on sale, or of those of one insurer. */
  const plansOf = (insurer?: string) => (insurer ? `${INSURERS}/${id(insurer)}/plans` : PLANS)
  const planPage = (path: string, n: number, signal?: AbortSignal) =>
    cached(`${path}?page=${n}`, (stop) => readPage<Plan>(path, isPlan, n, stop), signal)
  const planPageHere = (path: string, n: number) => {
    const entry = cache.get(`${path}?page=${n}`)
    return entry && (arrivedData(entry.pending)?.data as Page<Plan> | undefined)
  }
  /** Every plan on sale, if all of them have been read. Then nobody needs the list of one insurer. */
  function everyPlanHere(): Plan[] | undefined {
    const found = new Map<string, Plan>()
    for (let n = 0; ; n++) {
      const page = planPageHere(PLANS, n)
      if (!page) return undefined
      for (const plan of page.content) found.set(plan.id, plan)
      // Pages from before and after a change do not make a whole list.
      if (n + 1 >= page.totalPages) return found.size === page.totalElements ? [...found.values()] : undefined
    }
  }

  /**
   * Reads plans until there are enough, and hands over what there is after each page. Pages are remembered, so asking for
   * more or trying again reads only the rest.
   */
  async function followPlans(insurer: string | undefined, enough: number, onMore: (soFar: SoFar<Plan>) => void, signal?: AbortSignal) {
    const path = plansOf(insurer)
    const known = insurer && everyPlanHere()
    if (known) {
      const items = known.filter((plan) => plan.insurerCode === insurer)
      return onMore({ items, total: items.length, whole: true })
    }
    let asked = 0
    async function read(n: number) {
      if (asked++ >= QUICK_PAGES) await pause(SLOW_DOWN, signal)
      for (let tries = 0; ; tries++) {
        try {
          return await planPage(path, n, signal)
        } catch (error) {
          const wait = WAITS[tries]
          if (!(error instanceof DashboardError) || error.status !== 429 || !wait) throw error
          await pause(wait, signal)
        }
      }
    }
    try {
      await followPages<Plan>({
        here: (n) => planPageHere(path, n),
        read,
        forget: () => forget(`${path}?page=`),
        refuse: () => new DashboardError(502),
        enough,
        onMore,
      })
    } catch (error) {
      // An insurer that has left the market.
      if (!insurer || !(error instanceof DashboardError) || error.status !== 404) throw error
      onMore({ items: [], total: 0, whole: true })
    }
  }
  /** All the plans on sale, or all those of one insurer. */
  const plans = (insurer?: string, signal?: AbortSignal) =>
    cached(
      `${plansOf(insurer)}#all`,
      async (stop) => {
        let found: Plan[] = []
        await followPlans(insurer, Infinity, ({ items }) => (found = items), stop)
        return found
      },
      signal,
    )

  /** Forgets everything that buying or paying changes. */
  function forgetCover() {
    for (const key of [...cache.keys()]) {
      if (/^\/api\/v1\/(policies|payments|quotes)/.test(key)) cache.delete(key)
    }
  }

  const forgetPayments = () => forget(HISTORY)

  /** Forgets the claim list, and the payments, because a claim can pay out. */
  function forgetClaims() {
    forget(CLAIMS)
    forgetPayments()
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
    forgetPayments,
    /**
     * Pay attempts whose result is unknown, by payment id. Trying again must reuse the same key and
     * choice. They outlive clear() on purpose, and are gone when the customer signs out.
     */
    unresolved: new Map<string, PayAttempt>(),
    saveProfile: async (input: ProfileInput) => {
      cache.delete('profile')
      const saved = await write<Profile>('PUT', '/api/v1/me/profile', input)
      cache.set('profile', { pending: Promise.resolve(saved), waiting: 0 })
      return saved
    },
    createQuote: async (input: QuoteInput) => {
      const quote = await write<Quote>('POST', '/api/v1/quotes', input)
      if (!quote?.id || !quote.premium) throw new DashboardError(502)
      return quote
    },
    quote: (quoteId: string, signal?: AbortSignal) => get<Quote>(`/api/v1/quotes/${id(quoteId)}`, isQuote, signal),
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
    policyNow: (policyId: string, signal?: AbortSignal) =>
      now<PolicyDetail>(`/api/v1/policies/${id(policyId)}`, isPolicyDetail, signal),
    paymentNow: (paymentId: string, signal?: AbortSignal) =>
      now<Payment>(`/api/v1/payments/${id(paymentId)}`, isPayment, signal),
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
    /** The first page of the claim list, for a page that shows only a few of them. */
    recentClaims: (signal?: AbortSignal): Promise<RecentClaims> => first<Claim>(CLAIMS, isClaim, 1, signal),
    /** The status of a claim in the lists that were read, which other pages may still show. */
    listedStatus: (claimId: string): string | undefined => {
      for (const [key, { pending }] of cache) {
        const page = key.startsWith(`${CLAIMS}?page=`) && (arrivedData(pending)?.data as Page<Claim> | undefined)
        const claim = page && page.content.find((entry) => entry.id === claimId)
        if (claim) return claim.status
      }
    },
    policy: (policyId: string, signal?: AbortSignal) =>
      get<PolicyDetail>(`/api/v1/policies/${id(policyId)}`, isPolicyDetail, signal),
    /** Never cached: a reviewer can move a claim at any time, and these decide what is offered next. */
    claim: (claimId: string, signal?: AbortSignal) => now<Claim>(`${CLAIMS}/${id(claimId)}`, isClaim, signal),
    claimsNow: () => pages<Claim>(CLAIMS, isClaim),
    history: (claimId: string, signal?: AbortSignal) => pages<StatusChange>(`${CLAIMS}/${id(claimId)}/history`, isStep, signal),
    documents: (claimId: string, signal?: AbortSignal) =>
      pages<ClaimDocument>(`${CLAIMS}/${id(claimId)}/documents`, isDocument, signal),
    claimPolicies: (signal?: AbortSignal) => pages<ClaimPolicy>(`${CLAIMS}/policies`, isClaimPolicy, signal),
    claimPolicy: (policyId: string, signal?: AbortSignal) =>
      now<ClaimPolicy>(`${CLAIMS}/policies/${id(policyId)}`, isClaimPolicy, signal),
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
    plan: (planId: string, signal?: AbortSignal) => get<PlanDetail>(`${PLANS}/${id(planId)}`, isPlanDetail, signal),
    /** Never cached: the link expires after five minutes. */
    documentUrl: async (claimId: string, documentId: string) => {
      const { url } = await read<{ url: string }>(
        `/api/v1/claims/${id(claimId)}/documents/${id(documentId)}/download-url`,
      )
      if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new DashboardError(502)
      return url
    },
    /** Null when the customer has not filled one in yet. */
    profile: (signal?: AbortSignal) =>
      cached(
        'profile',
        (stop) =>
          now<Profile>('/api/v1/me/profile', isProfile, stop).catch((error: unknown) => {
            if (error instanceof DashboardError && error.status === 404) return null
            throw error
          }),
        signal,
      ),
    /** Insurers have their own list, because a customer can hold a policy of one that sells nothing today. */
    insurers,
    followPlans,
    /**
     * The terms of the plans that a comparison link names, without those that are not on sale. A plan's own page also
     * shows a plan before and after its sale, so the insurer's list decides.
     */
    plansToCompare: (planIds: string[], signal?: AbortSignal): Promise<{ plans: PlanDetail[]; gone: number }> =>
      cached(
        `compare:${planIds.join()}`,
        async (stop) => {
          const found = await Promise.all(
            planIds.map(async (planId) => {
              try {
                const plan = await get<PlanDetail>(`${PLANS}/${id(planId)}`, isPlanDetail, stop)
                return (await plans(plan.insurerCode, stop)).some((entry) => entry.id === planId) ? plan : undefined
              } catch (error) {
                // No such plan, or an address that never was one.
                if (error instanceof DashboardError && [400, 404].includes(error.status)) return undefined
                throw error
              }
            }),
          )
          const onSale = found.filter((plan) => plan !== undefined)
          return { plans: onSale, gone: planIds.length - onSale.length }
        },
        signal,
      ),
    /**
     * Names for the policies of these insurers. A policy holds codes only, so the names come from the lists of its own
     * insurer and not from the plans of the whole market. A plan that is no longer on sale is missing, as in every list.
     */
    names: (codes: string[], signal?: AbortSignal): Promise<Catalogue> => {
      const own = [...new Set(codes)].sort()
      return cached(
        `names:${own.join()}`,
        async (stop) => {
          const found = async () => {
            // Its first page tells how long the list of every plan is.
            const short = own.length > FEW_INSURERS && (await planPage(PLANS, 0, stop)).totalPages <= own.length
            return short ? plans(undefined, stop) : (await Promise.all(own.map((code) => plans(code, stop)))).flat()
          }
          const [sellers, onSale] = await Promise.all([insurers(stop), found()])
          return { insurers: sellers, plans: onSale }
        },
        signal,
      )
    },
    /** The first few plans on sale, for a customer who has no policy yet. */
    somePlans: (signal?: AbortSignal): Promise<Catalogue> =>
      cached(
        'sample',
        async (stop) => {
          const [sellers, some] = await Promise.all([insurers(stop), readPage<Plan>(PLANS, isPlan, 0, stop, SAMPLE)])
          return { insurers: sellers, plans: some.content }
        },
        signal,
      ),
    /** Premiums and refunds are filed under the policy id, claim payouts under the claim id. */
    paymentsFor: async (referenceId: string, signal?: AbortSignal): Promise<Payments> => ({
      items: await now<Payment[]>(
        `/api/v1/payments?referenceId=${id(referenceId)}`,
        (body) => Array.isArray(body) && body.every(isPayment),
        signal,
      ),
      partial: false,
    }),
    /** The newest payments, up to this many pages. Pages that were read before are not asked for again. */
    payments: (pages = 1, signal?: AbortSignal): Promise<Payments> => first<Payment>(HISTORY, isPayment, pages, signal),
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

/** When a draft was last saved. An older backend tells only when it was made. */
export const savedAt = (claim: Claim) => formatTime(claim.updatedAt ?? claim.createdAt)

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
 * Unknown when it could be among older payments that were not read, so nobody is asked to pay twice.
 */
export function premiumState(payments: Payments | undefined, policyId: string): 'received' | 'owed' | 'unknown' {
  const premium = payments?.items.find((payment) => payment.referenceType === 'POLICY' && payment.referenceId === policyId)
  if (!premium) return payments?.partial === false ? 'owed' : 'unknown'
  if (premium.status === 'SUCCEEDED') return 'received'
  // Expired, or a status that this app does not know. The payment's own page says which.
  return ['PENDING', 'FAILED'].includes(premium.status) ? 'owed' : 'unknown'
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
