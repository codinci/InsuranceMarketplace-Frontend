/** A fictional gateway that keeps the state of one test. Its records come from the benchmark. No real person is in here. */
import type { Route } from '@playwright/test'
import { answer, CUSTOMERS } from '../benchmark/fixtures.mjs'

export const PASSWORD = 'a-made-up-password'
export const RESET_TOKEN = 'Ab_-'.repeat(10) + 'xyz'
export const CUSTOMER = 'acacia@example.com'
export const ADJUSTER = 'adjuster@example.com'

const { user, policies, details, claims, payments, main } = CUSTOMERS.acacia
export const POLICY = policies.find((policy) => policy.id === main)!
export const UNPAID = '00000000-0000-4000-8000-000000001900'
export const PREMIUM = '00000000-0000-4000-8000-000000001901'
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

const list = (content: unknown[], page = 0, size = 100): Answer => [
  200,
  {
    content: content.slice(page * size, (page + 1) * size),
    page,
    size,
    totalElements: content.length,
    totalPages: Math.ceil(content.length / size),
  },
]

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
  premium = 'PENDING'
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
    const [status, body] = this.down ? [503] : this.reply(call, url, headers, text)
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
    return this.session === 'staff' ? this.forStaff(call) : this.forCustomer(call, url, headers, text)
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

  private forCustomer(call: Call, url: URL, headers: Record<string, string>, text: string): Answer {
    const { method, path, body, key } = call
    const status = this.premium === 'SUCCEEDED' ? 'ACTIVE' : 'PENDING_PAYMENT'
    const upcoming = policies.find((policy) => policy.id !== main)!
    const bought = { status, policyNumber: this.due.referenceNumber, insurerCode: 'ACACIA', planCode: 'STANDARD' }
    switch (`${method} ${path}`) {
      case 'GET /me/profile':
        return [404, { code: 'PROFILE_NOT_FOUND' }]
      case 'GET /notifications':
        return list([{ id: 'n1', type: 'ClaimApproved', subject: 'Claim approved', body: 'Your claim was approved.', sentAt: '2026-12-01T08:00:00Z' }])
      case 'GET /policies':
        return list([{ ...upcoming, ...bought, id: UNPAID }, ...policies])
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
      case 'GET /payments/mine': {
        const past = Array.from({ length: this.older }, (_, i) => ({
          ...payments[0],
          id: `00000000-0000-4000-8000-${String(500_000 + i).padStart(12, '0')}`,
          createdAt: new Date(Date.UTC(2025, 0, 1) - i * 86_400_000).toISOString(),
        }))
        return list([this.due, ...payments, ...past], Number(url.searchParams.get('page')))
      }
    }
    const [code, value] = method === 'GET' ? (answer(method, url, headers, text) as Answer) : [404]
    return code === 404 ? [501] : [code, value]
  }

  private forStaff({ method, path, body }: Call): Answer {
    const claim = `/claims/${CLAIM.id}`
    switch (`${method} ${path}`) {
      case 'GET /auth/me':
        return [200, STAFF]
      case 'GET /insurers':
        return list([{ id: STAFF.insurerId, code: 'ACACIA', name: 'Acacia Assurance (fictional)' }])
      case 'GET /claims/queue':
        return list([this.claim])
      case `GET ${claim}`:
        return [200, this.claim]
      case `GET ${claim}/history`:
        return list([{ from: null, to: 'SUBMITTED', reason: null, actorRole: 'CUSTOMER', changedAt: CLAIM.submittedAt }])
      case `GET ${claim}/documents`:
        return list([{ id: 'd1', fileName: 'invoice.pdf', docType: 'INVOICE', sizeBytes: 20480, uploadedAt: CLAIM.submittedAt }])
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
