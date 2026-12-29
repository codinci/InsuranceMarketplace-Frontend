/** Staff API client and the rules that turn staff records into words. Nothing here is cached or stored. */
import {
  DashboardError,
  humanise,
  type Claim,
  type ClaimDocument,
  type Fetcher,
  type Insurer,
  type Issue,
  type Label,
  type Payment,
  type StatusChange,
} from './dashboard-data'
import type { User } from './auth'
import { PAGE_SIZE as WHOLE_PAGE, parsePage, readPages, record, withText, type Page } from './paging'

/** The claim as a reviewer sees it: the customer's fields and the working fields. */
export type StaffClaim = Claim & {
  surgical: boolean
  conditionTags: string[]
  /** What the evaluator said was payable when the review started. The server checks again on approval. */
  amountEligible: number | null
  flagged: boolean | null
  reviewerId: string | null
  updatedAt: string
  /** Increases with every change, so it tells whether the claim moved on since it was read. */
  version: number
}
export type StaffStatusChange = StatusChange & { actorRole: string | null }
export type StaffPayment = Payment & { providerRef: string | null }
export type AdminPlan = {
  id: string
  insurerId: string
  code: string
  name: string
  version: number
  status: string
  saleFrom: string | null
  saleTo: string | null
  currency: string
  createdAt: string
  publishedAt: string | null
  retiredAt: string | null
}
export type ImportResult = { outcome: string; plan: AdminPlan | null }
export type StaffRole = 'ADJUSTER' | 'ADMIN'
export type StaffInput = {
  email: string
  password: string
  firstName: string
  lastName: string
  role: StaffRole
  /** Null only for a platform admin made by a platform admin. */
  insurerId: string | null
}
export type Paged<T> = Page<T>

export type Decision =
  | { kind: 'start' }
  | { kind: 'info'; message: string }
  | { kind: 'reject'; reason: string }
  /** Without an amount the server approves everything the policy allows. */
  | { kind: 'approve'; approvedAmount?: number; reason?: string }

/** A problem in a plan document. The path and message come from the validator and show as plain text. */
export type PlanProblem = { code: string; path: string; message: string }

/* ---------- Errors ---------- */

const WORDS: Record<string, string> = {
  FORBIDDEN: 'Your role does not allow this.',
  STAFF_SCOPE_MISSING: 'Your account is not linked to an insurer, so it cannot work on claims. Ask an admin for help.',
  SELF_REVIEW_NOT_ALLOWED: 'You filed this claim, so someone else has to review it.',
  ADMIN_APPROVAL_REQUIRED: 'This amount is above your approval limit. Ask an admin at your insurer to approve it.',
  APPROVAL_EXCEEDS_PAYABLE:
    'That is more than the policy can pay now. Enter a smaller amount, or approve the full payable amount.',
  PARTIAL_APPROVAL_REASON_REQUIRED: 'Give a reason for approving less than the payable amount.',
  COUNT_LIMIT_REACHED: 'The member has used every claim this benefit allows, so nothing can be approved.',
  LIMIT_EXHAUSTED: 'Nothing is left under this benefit’s limit, so nothing can be approved.',
  INVALID_TRANSITION: 'This claim has already moved on, so your decision was not recorded.',
  CLAIM_NOT_FOUND: 'There is no such claim at your insurer.',
  DOCUMENT_NOT_FOUND: 'This document is no longer on the claim.',
  POLICY_UNUSABLE: 'The policy’s terms are not available, so this claim cannot be assessed.',
  POLICY_UNAVAILABLE: 'The policy service is unavailable, so nothing was changed. Try again shortly.',
  CONFLICT: 'Someone else changed this at the same moment, so your change was not made.',
  PLATFORM_ADMIN_REQUIRED: 'Only a platform admin can do this.',
  INSURER_NOT_FOUND: 'There is no such insurer in your scope.',
  INSURER_CODE_TAKEN: 'Another insurer already uses this code.',
  PLAN_NOT_FOUND: 'There is no such plan at your insurer.',
  PLAN_NOT_DRAFT: 'This version is no longer a draft, so it was not published.',
  PLAN_NOT_PUBLISHED: 'This version is not on sale, so there was nothing to retire.',
  NEWER_VERSION_PUBLISHED: 'A newer version of this plan is already published.',
  PLAN_VERSION_IMMUTABLE: 'This version was already published or retired. Raise the version number and import it again.',
  PLAN_INVALID: 'The document has problems. Fix them and choose the file again.',
  INSURER_MISMATCH: 'The document names a different insurer from the one you are importing for.',
  PLAN_TOO_LARGE: 'A plan document can be at most 256 KB.',
  EMAIL_TAKEN: 'An account with this email already exists.',
  INSURER_REQUIRED: 'An adjuster must belong to an insurer.',
  INSURER_SCOPE_VIOLATION: 'You can only create staff for your own insurer.',
  PAYMENT_NOT_FOUND: 'There is no such payment at your insurer.',
  PAYOUT_NOT_RETRYABLE: 'This payout is no longer failed, so nothing was sent.',
  REFUND_NOT_RETRYABLE: 'This refund is no longer failed, so nothing was sent.',
  IDEMPOTENCY_KEY_REUSED: 'That attempt could not be used, so nothing was sent. Try again.',
  VALIDATION_FAILED: 'Some details were not accepted. Check them and try again.',
}

/** Refusals that say nothing was changed, although the status is in the 500s. */
const REFUSED = ['POLICY_UNAVAILABLE', 'PAYMENT_UNAVAILABLE']

/** Shows our words for a stable code. Only plan validation keeps text from the server. */
export class StaffError extends DashboardError {
  readonly problems: PlanProblem[]
  constructor(status: number, code = '', issues: Issue[] = [], problems: PlanProblem[] = []) {
    super(status, code, issues)
    this.name = 'StaffError'
    this.problems = problems
    if (Object.hasOwn(WORDS, code)) this.message = WORDS[code]!
    else if (status === 401) this.message = 'Your sign-in was being renewed, so nothing was sent. Please try again.'
    else if (status === 403) this.message = WORDS.FORBIDDEN!
    else if (status === 404) this.message = 'We could not find this at your insurer.'
    else if (status >= 400 && status < 500 && status !== 429) this.message = WORDS.VALIDATION_FAILED!
  }
  override get uncertain(): boolean {
    return !REFUSED.includes(this.code) && (this.status === 0 || this.status === 408 || this.status >= 500)
  }
}

export const asStaffError = (error: unknown) => (error instanceof StaffError ? error : new StaffError(500))

const text = (value: unknown) => (typeof value === 'string' ? value : '')

async function failure(response: Response): Promise<StaffError> {
  const body = record(await response.json().catch(() => null))
  const errors = Array.isArray(body.errors) ? body.errors.map(record) : []
  const code = text(body.code)
  return new StaffError(
    response.status,
    code,
    errors.map((entry) => ({ code: text(entry.code) || undefined, field: text(entry.field) || undefined })),
    code === 'PLAN_INVALID'
      ? errors.map((entry) => ({ code: text(entry.code), path: text(entry.path), message: text(entry.message) }))
      : [],
  )
}

/* ---------- Client ---------- */

export const PAGE_SIZE = 20
export type StaffApi = ReturnType<typeof createStaffApi>

/**
 * Every read goes to the server, because staff act on what they see. Every change is sent once: only
 * the person decides whether to send it again.
 */
export function createStaffApi(fetcher: Fetcher) {
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response
    try {
      response = init ? await fetcher(path, init) : await fetcher(path)
    } catch (error) {
      throw new StaffError(record(error).status === 401 ? 401 : 0)
    }
    if (!response.ok) throw await failure(response)
    try {
      return (await response.json()) as T
    } catch {
      throw new StaffError(502)
    }
  }

  const post = <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
    call<T>(path, {
      method: 'POST',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  type Query = Record<string, string | number | undefined> & { page: number }
  async function page<T>(path: string, fits: (value: unknown) => boolean, query: Query, signal?: AbortSignal): Promise<Paged<T>> {
    const params = new URLSearchParams()
    for (const [name, value] of Object.entries(query)) if (value !== undefined) params.set(name, String(value))
    const found = parsePage<T>(await call(`${path}?${params}`, signal && { signal }), query.page, fits)
    if (!found) throw new StaffError(502)
    return found
  }

  const all = async <T>(path: string, fits: (value: unknown) => boolean, signal?: AbortSignal): Promise<T[]> =>
    (
      await readPages(
        (n) => page<T>(path, fits, { page: n, size: WHOLE_PAGE }, signal),
        () => new StaffError(502),
      )
    ).items

  async function whole<T extends { id: string; status: string }>(pending: Promise<T>): Promise<T> {
    const body = await pending
    if (!body?.id || typeof body.status !== 'string') throw new StaffError(502)
    return body
  }

  const id = encodeURIComponent
  const claimPath = (claimId: string) => `/api/v1/claims/${id(claimId)}`

  return {
    queue: (status: string | undefined, n: number, signal?: AbortSignal) =>
      page<StaffClaim>('/api/v1/claims/queue', withText('id', 'status'), { status, page: n, size: PAGE_SIZE }, signal),
    claim: (claimId: string, signal?: AbortSignal) => whole(call<StaffClaim>(claimPath(claimId), signal && { signal })),
    history: (claimId: string, signal?: AbortSignal) =>
      all<StaffStatusChange>(`${claimPath(claimId)}/history`, withText('to', 'changedAt'), signal),
    documents: (claimId: string, signal?: AbortSignal) =>
      all<ClaimDocument>(`${claimPath(claimId)}/documents`, withText('id', 'docType', 'fileName', 'uploadedAt'), signal),
    /** The link works for five minutes, so it is fetched on each click. */
    documentUrl: async (claimId: string, documentId: string) => {
      const { url } = record(await call(`${claimPath(claimId)}/documents/${id(documentId)}/download-url`))
      if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new StaffError(502)
      return url
    },
    decide: (claimId: string, decision: Decision) => {
      const path = claimPath(claimId)
      switch (decision.kind) {
        case 'start':
          return whole(post<StaffClaim>(`${path}/start-review`))
        case 'info':
          return whole(post<StaffClaim>(`${path}/request-info`, { message: decision.message }))
        case 'reject':
          return whole(post<StaffClaim>(`${path}/reject`, { reason: decision.reason }))
        case 'approve': {
          const { approvedAmount, reason } = decision
          return whole(post<StaffClaim>(`${path}/approve`, { approvedAmount, reason }))
        }
      }
    },

    insurers: (signal?: AbortSignal) => all<Insurer>('/api/v1/insurers', withText('id', 'code', 'name'), signal),
    createInsurer: async (input: { code: string; name: string }) => {
      const insurer = await post<Insurer>('/api/v1/admin/insurers', input)
      if (!insurer?.id) throw new StaffError(502)
      return insurer
    },
    plans: (filter: { status?: string; insurerId?: string }, n: number, signal?: AbortSignal) =>
      page<AdminPlan>('/api/v1/admin/plans', withText('id', 'name', 'status'), { ...filter, page: n, size: PAGE_SIZE }, signal),
    /** The file's own text is sent, so nothing in it is rounded or reordered on the way. */
    importPlan: async (insurerId: string, document: string, dryRun: boolean) => {
      const result = await call<ImportResult>(
        `/api/v1/admin/insurers/${id(insurerId)}/plans/import?dryRun=${dryRun}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: document },
      )
      if (typeof result?.outcome !== 'string') throw new StaffError(502)
      return result
    },
    publish: (planId: string) => whole(post<AdminPlan>(`/api/v1/admin/plans/${id(planId)}/publish`)),
    retire: (planId: string) => whole(post<AdminPlan>(`/api/v1/admin/plans/${id(planId)}/retire`)),

    createStaff: async (input: StaffInput) => {
      const user = await post<{ id: string }>('/api/v1/admin/users', input)
      if (!user?.id) throw new StaffError(502)
    },

    /** Payouts are filed under the claim, refunds under the policy. */
    findPayment: (kind: RecoveryKind, referenceId: string) =>
      whole(
        call<StaffPayment>(
          kind === 'payout'
            ? `/api/v1/payments/payouts?claimId=${id(referenceId)}`
            : `/api/v1/payments/refunds?policyId=${id(referenceId)}`,
        ),
      ),
    /** The same key returns the first attempt's result, so repeating it cannot pay twice. */
    retryPayment: (kind: RecoveryKind, paymentId: string, key: string) =>
      whole(post<StaffPayment>(`/api/v1/payments/${id(paymentId)}/retry-${kind}`, undefined, { 'Idempotency-Key': key })),
  }
}

export type RecoveryKind = 'payout' | 'refund'

/** Refusals that settle what happened to an earlier attempt whose result was lost. */
export const RECOVERY_SETTLED = [
  'PAYOUT_NOT_RETRYABLE',
  'REFUND_NOT_RETRYABLE',
  'PAYMENT_NOT_FOUND',
  'IDEMPOTENCY_KEY_REUSED',
]

/* ---------- Roles and routes ---------- */

export type StaffSection = 'claims' | 'plans' | 'insurers' | 'team' | 'recovery'
export type StaffRoute = { section: StaffSection; id?: string; action?: 'import' }

export const isAdmin = (user: User) => user.roles.includes('ADMIN')
/** An admin without an insurer looks after the whole marketplace. */
export const isPlatformAdmin = (user: User) => isAdmin(user) && user.insurerId === null

/** The server enforces the same rules. This only keeps people away from pages that would refuse them. */
export function sectionsFor(user: User): StaffSection[] {
  if (isPlatformAdmin(user)) return ['claims', 'plans', 'insurers', 'team', 'recovery']
  return isAdmin(user) ? ['claims', 'plans', 'team', 'recovery'] : ['claims']
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export const isUuid = (value: string) => UUID.test(value)

/** Falls back to the queue for a page the role cannot use, and to the list for an id that cannot exist. */
export function parseStaffRoute(hash: string, user: User): StaffRoute {
  const [name = '', id = ''] = hash.replace(/^#\/?/, '').split('/')
  const section = sectionsFor(user).find((entry) => entry === name)
  if (!section) return { section: 'claims' }
  if (section === 'plans' && id === 'import') return { section, action: 'import' }
  return (section === 'claims' || section === 'recovery') && isUuid(id) ? { section, id } : { section }
}
export const staffLink = (section: StaffSection, id?: string) => `#/${section}${id ? '/' + encodeURIComponent(id) : ''}`

/* ---------- Words ---------- */

const CLAIM_STATUS: Record<string, Label> = {
  DRAFT: { text: 'Draft', tone: 'quiet' },
  SUBMITTED: { text: 'New', tone: 'wait' },
  UNDER_REVIEW: { text: 'In review', tone: 'wait' },
  INFO_REQUESTED: { text: 'Waiting for customer', tone: 'quiet' },
  REJECTED: { text: 'Rejected', tone: 'bad' },
  APPROVED: { text: 'Approved', tone: 'good' },
  PAYOUT_PENDING: { text: 'Approved, payout pending', tone: 'good' },
  PAID: { text: 'Paid', tone: 'good' },
  PAYOUT_FAILED: { text: 'Payout failed', tone: 'bad' },
  WITHDRAWN: { text: 'Withdrawn', tone: 'quiet' },
}
export const staffClaimLabel = (status: string): Label =>
  CLAIM_STATUS[status] ?? { text: humanise(status), tone: 'quiet' }

/** Drafts are left out: a customer has not sent them yet. */
export const QUEUE_FILTERS = [
  { value: '', label: 'All open claims' },
  ...['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'PAYOUT_PENDING', 'PAYOUT_FAILED', 'PAID', 'REJECTED', 'WITHDRAWN'].map(
    (value) => ({ value, label: CLAIM_STATUS[value]!.text }),
  ),
]

export const planStatusLabel = (status: string): Label =>
  status === 'PUBLISHED'
    ? { text: 'Published', tone: 'good' }
    : { text: humanise(status), tone: status === 'DRAFT' ? 'wait' : 'quiet' }

export const recoveryLabel = (status: string): Label =>
  status === 'SUCCEEDED'
    ? { text: 'Sent', tone: 'good' }
    : { text: humanise(status), tone: status === 'FAILED' ? 'bad' : 'wait' }

/** Hides all but the last four characters. Short values are hidden completely. */
export function masked(value: string | null | undefined): string {
  if (!value) return 'Not set'
  return '••••' + (value.length > 6 ? value.slice(-4) : '')
}

/* ---------- Input rules ---------- */

export const REASON_LIMIT = 500

export function reasonError(value: string, what: string): string {
  const length = value.trim().length
  if (!length) return `Enter ${what}.`
  return length > REASON_LIMIT ? `Use at most ${REASON_LIMIT} characters.` : ''
}

/** An amount smaller than the payable estimate, with at most two decimals. */
export function amountError(value: string, payable: number | null): string {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value.trim()) || Number(value) <= 0) return 'Enter an amount such as 2500 or 2500.50.'
  return payable !== null && Number(value) >= payable
    ? 'Enter less than the payable estimate, or choose the full payable amount.'
    : ''
}

export function staffErrors(input: Omit<StaffInput, 'role'> & { role: string }, platform: boolean): Record<string, string> {
  const name = (value: string, which: string) =>
    value.trim() && value.trim().length <= 100 ? '' : `Enter a ${which} name of up to 100 characters.`
  const bytes = new TextEncoder().encode(input.password).length
  const errors: Record<string, string> = {
    firstName: name(input.firstName, 'first'),
    lastName: name(input.lastName, 'last'),
    email: /^[^\s@]+@[^\s@]+$/.test(input.email.trim()) && input.email.trim().length <= 254 ? '' : 'Enter a valid email address.',
    password:
      input.password.length < 12 || input.password.length > 72
        ? 'Use a password of 12 to 72 characters.'
        : bytes > 72
          ? 'This password is too long. Use a shorter one.'
          : '',
    role: input.role ? '' : 'Choose a role.',
    insurerId: input.insurerId || (platform && input.role === 'ADMIN') ? '' : 'Choose an insurer.',
  }
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message))
}

export const PLAN_BYTES = 256 * 1024
export type PlanFile = { text: string; name: string; insurerCode: string; planName: string; planCode: string; version: string }

/** Reads just enough of the document to say what it is. The server decides whether it is valid. */
export function readPlan(fileName: string, content: string): PlanFile | string {
  if (new TextEncoder().encode(content).length > PLAN_BYTES) return WORDS.PLAN_TOO_LARGE!
  let body: unknown
  try {
    body = JSON.parse(content)
  } catch {
    return 'This file is not valid JSON.'
  }
  const { insurer, plan } = record(body)
  const { name, code, version } = record(plan)
  return {
    text: content,
    name: fileName,
    insurerCode: text(record(insurer).code),
    planName: text(name),
    planCode: text(code),
    version: typeof version === 'number' ? String(version) : '',
  }
}
