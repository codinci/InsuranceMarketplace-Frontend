/** A fictional gateway that keeps the state of one test. Its records come from the benchmark. No real person is in here. */
import type { Route } from '@playwright/test'
import { answer, CUSTOMERS, INSURERS, manyClaims, manyPlans, MARKET, olderPayments, pageOf, PLANS, termsOf } from '../benchmark/fixtures.mjs'

export const PASSWORD = 'a-made-up-password'
export const RESET_TOKEN = 'Ab_-'.repeat(10) + 'xyz'
export const CUSTOMER = 'acacia@example.com'
export const ADJUSTER = 'adjuster@example.com'

const { user, policies, details, claims, payments, main } = CUSTOMERS.acacia
export const POLICY = policies.find((policy) => policy.id === main)!
export const UNPAID = '00000000-0000-4000-8000-000000001900'
export const PREMIUM = '00000000-0000-4000-8000-000000001901'
/** The claim that the customer has saved and not sent. */
export const DRAFT = claims.find((claim) => claim.status === 'DRAFT')!
export const CLAIM = claims.find((claim) => claim.status === 'UNDER_REVIEW')!

const STAFF = {
  id: '00000000-0000-4000-8000-000000009000',
  email: ADJUSTER,
  firstName: 'Baraka',
  lastName: 'Mwangi',
  roles: ['ADJUSTER'],
  insurerId: '00000000-0000-4000-8000-000000000001',
}

type Answer = [status: number, body?: unknown]
export type Call = { method: string; path: string; query: string; body: any; key?: string }

const list = (content: unknown[], url: URL): Answer => [200, pageOf(content, url.searchParams)]

export class Gateway {
  readonly calls: Call[] = []
  /** Requests that no fixture answers. A test with any of them fails. */
  readonly unanswered: string[] = []
  /** Whose refresh cookie the browser holds. */
  session: 'customer' | 'staff' | null = null
  /** Answers every request like a gateway that is down. */
  down = false
  /** How many older payments the customer has besides the few in the benchmark. */
  older = 0
  /** How many plans are on sale, from twenty insurers, and how many claims the customer has, in place of the few in the benchmark. */
  plans?: number
  claimCount?: number
  /** Answers to give in place of the usual ones, by method and path. */
  replace: Record<string, unknown> = {}
  /** Leaves a request without an answer while its query holds this. */
  hold?: string
  premium = 'PENDING'
  draft = { ...DRAFT }
  claim = { ...CLAIM, amountEligible: 3000, flagged: true }
  private paid = new Map<string, Answer>()

  sent = (method: string, path: string) => this.calls.filter((call) => call.method === method && call.path === path)

  async handle(route: Route): Promise<void> {
    const request = route.request()
    const url = new URL(request.url())
    const headers = request.headers()
    const text = request.postData() ?? ''
    const call: Call = {
      method: request.method(),
      path: url.pathname.replace('/api/v1', ''),
      query: url.search,
      body: text ? JSON.parse(text) : undefined,
      key: headers['idempotency-key'],
    }
    this.calls.push(call)
    if (this.hold && call.query.includes(this.hold)) return
    const instead = this.replace[`${call.method} ${call.path}`]
    const [status, body] = this.down ? [503] : instead ? [200, instead] : this.reply(call, url, headers, text)
    if (status === 501) this.unanswered.push(`${call.method} ${call.path}`)
    await route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) })
  }

  private tokens(): Answer {
    if (this.session === 'customer') {
      return answer('POST', new URL('http://x/api/v1/auth/session'), {}, JSON.stringify({ email: CUSTOMER })) as Answer
    }
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const accessToken = `${part({ alg: 'RS256' })}.${part({ sub: STAFF.id, roles: STAFF.roles })}.${'s'.repeat(342)}`
    return [200, { accessToken, tokenType: 'Bearer', expiresIn: 900 }]
  }

  private reply(call: Call, url: URL, headers: Record<string, string>, text: string): Answer {
    const { method, path, body } = call
    switch (`${method} ${path}`) {
      case 'POST /auth/session':
        if (body.password !== PASSWORD || ![CUSTOMER, ADJUSTER].includes(body.email)) return [401, { code: 'INVALID_CREDENTIALS' }]
        this.session = body.email === CUSTOMER ? 'customer' : 'staff'
        return this.tokens()
      case 'POST /auth/session/refresh':
        return this.session ? this.tokens() : [401, { code: 'INVALID_REFRESH_TOKEN' }]
      case 'DELETE /auth/session':
        this.session = null
        return [204]
    }
    if (!this.session || !headers.authorization) return [401, { code: 'UNAUTHENTICATED' }]
    return this.session === 'staff' ? this.forStaff(call, url) : this.forCustomer(call, url, headers, text)
  }

  private get due() {
    return {
      id: PREMIUM,
      status: this.premium,
      referenceType: 'POLICY',
      referenceId: UNPAID,
      referenceNumber: 'POL-ACACIA-2026-000009',
      amount: 32130,
      currency: 'KES',
      createdAt: new Date().toISOString(),
    }
  }

  private get market() {
    return this.plans === undefined ? Object.values(PLANS).flat() : manyPlans(this.plans)
  }

  private get filed() {
    if (this.claimCount !== undefined) return manyClaims(claims, this.claimCount)
    return claims.map((claim) => (claim.id === DRAFT.id ? this.draft : claim))
  }

  private forCustomer(call: Call, url: URL, headers: Record<string, string>, text: string): Answer {
    const { method, path, body, key } = call
    const status = this.premium === 'SUCCEEDED' ? 'ACTIVE' : 'PENDING_PAYMENT'
    const upcoming = policies.find((policy) => policy.id !== main)!
    const bought = { status, policyNumber: this.due.referenceNumber, insurerCode: 'ACACIA', planCode: 'STANDARD' }
    switch (`${method} ${path}`) {
      case 'GET /me/profile':
        return [404, { code: 'PROFILE_NOT_FOUND' }]
      case 'GET /notifications':
        return list([{ id: 'n1', type: 'ClaimApproved', subject: 'Claim approved', body: 'Your claim was approved.', sentAt: '2026-12-01T08:00:00Z' }], url)
      case 'GET /plans':
        return list(this.market, url)
      case 'GET /insurers':
        return list(this.plans === undefined ? INSURERS : MARKET, url)
      case 'GET /claims':
        return list(this.filed, url)
      case `GET /claims/${DRAFT.id}`:
        return [200, this.draft]
      case `PUT /claims/${DRAFT.id}`:
        this.draft = { ...this.draft, ...body, updatedAt: new Date().toISOString() }
        return [200, this.draft]
      case 'PUT /me/profile':
        return [200, { ...body, nationalId: undefined, nationalIdMasked: '****6789' }]
      case 'GET /policies':
        return list([{ ...upcoming, ...bought, id: UNPAID }, ...policies], url)
      case `GET /policies/${UNPAID}`:
        return [200, { ...details[main], ...bought, id: UNPAID, startDate: upcoming.startDate, endDate: upcoming.endDate, paymentId: PREMIUM }]
      case `GET /payments/${PREMIUM}`:
        return [200, this.due]
      case `POST /payments/${PREMIUM}/pay`: {
        if (!key) return [400, { code: 'VALIDATION_FAILED' }]
        // A repeated key returns the first result, whatever it asks for.
        if (!this.paid.has(key)) {
          this.premium = body?.simulate === 'FAIL' ? 'FAILED' : 'SUCCEEDED'
          this.paid.set(key, [200, this.due])
        }
        return this.paid.get(key)!
      }
      case 'GET /payments/mine':
        return list([this.due, ...payments, ...olderPayments(payments, this.older)], url)
    }
    const insurer = method === 'GET' && /^\/insurers\/(\w+)\/plans$/.exec(path)?.[1]
    if (insurer && MARKET.some(({ code }) => code === insurer)) return list(this.market.filter((plan) => plan.insurerCode === insurer), url)
    const plan = method === 'GET' && this.market.find(({ id }) => path === `/plans/${id}`)
    if (plan) return [200, termsOf(plan)]
    if (/^\/plans\/[0-9a-f-]{36}$/.test(path)) return [404, { code: 'PLAN_NOT_FOUND' }]
    const [code, value] = method === 'GET' ? (answer(method, url, headers, text) as Answer) : [404]
    return code === 404 ? [501] : [code, value]
  }

  private forStaff({ method, path, body }: Call, url: URL): Answer {
    const claim = `/claims/${CLAIM.id}`
    switch (`${method} ${path}`) {
      case 'GET /auth/me':
        return [200, STAFF]
      case 'GET /insurers':
        return list([{ id: STAFF.insurerId, code: 'ACACIA', name: 'Acacia Assurance (fictional)' }], url)
      case 'GET /claims/queue':
        return list([this.claim], url)
      case `GET ${claim}`:
        return [200, this.claim]
      case `GET ${claim}/history`:
        return list([{ from: null, to: 'SUBMITTED', reason: null, actorRole: 'CUSTOMER', changedAt: CLAIM.submittedAt }], url)
      case `GET ${claim}/documents`:
        return list([{ id: 'd1', fileName: 'invoice.pdf', docType: 'INVOICE', sizeBytes: 20480, uploadedAt: CLAIM.submittedAt }], url)
      case `POST ${claim}/request-info`:
        this.claim = { ...this.claim, status: 'INFO_REQUESTED', decisionReason: body.message, version: this.claim.version + 1 }
        return [200, this.claim]
    }
    return [501]
  }
}

/** Everything that must not turn up in an address, on the page or in what a failed run leaves behind. */
export const SECRETS = [PASSWORD, RESET_TOKEN]
export const PEOPLE = [user.email, STAFF.email]
