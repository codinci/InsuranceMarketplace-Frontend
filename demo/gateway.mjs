/**
 * The demo's stand-in for the real gateway. One `Visit` holds everything that one visitor sees and changes, in memory
 * only. The records come from the benchmark's fixtures. Every person, insurer, number and amount is made up.
 */
import { createHash, randomUUID } from 'node:crypto'
import { createCustomers, INSURERS, PLANS } from '../benchmark/fixtures.mjs'

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString()

export const PASSWORD = 'fictional-demo-only'
export const CUSTOMER_EMAIL = 'amina.demo@example.com'
export const ADJUSTER_EMAIL = 'baraka.demo@example.com'
export const UPCOMING = uuid(1002)
export const UNPAID = uuid(1900)
export const PREMIUM = uuid(1901)
export const CLAIM = uuid(1022)

const ADJUSTER = {
  id: uuid(9000), email: ADJUSTER_EMAIL, firstName: 'Baraka', lastName: 'Mwangi', roles: ['ADJUSTER'], insurerId: uuid(1),
}

/** How long the pretend provider takes when its answer is lost, and how long a payout takes. */
export const LANDS_AFTER_MS = 15_000
const PAYOUT_AFTER_MS = 6_000

/* ---------- The one document ---------- */

function pdf(lines) {
  const text = lines.map((line, i) => `BT /F1 ${i ? 13 : 20} Tf 60 ${740 - i * 30} Td (${line}) Tj ET`).join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let file = '%PDF-1.4\n'
  const at = objects.map((object, i) => {
    const start = file.length
    file += `${i + 1} 0 obj\n${object}\nendobj\n`
    return start
  })
  const table = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
  return Buffer.from(`${file}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`, 'latin1')
}

export const SAMPLE_NAME = 'sample-receipt.pdf'
export const SAMPLE = pdf([
  'Sample document for the Miale demo',
  'Example Clinic. Fictional. Not a real document.',
  'Consultation: KES 2,600',
  'Laboratory test: KES 1,500',
  'Total: KES 4,100',
])
const SAMPLE_HASH = createHash('sha256').update(SAMPLE).digest('hex')

/** Whether an upload holds the demo's own sample and nothing else. Anything else is refused without being kept. */
async function isSample(headers, bytes) {
  try {
    const form = await new Response(bytes, { headers: { 'content-type': headers['content-type'] } }).formData()
    const file = form.get('file')
    const hash = createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex')
    return hash === SAMPLE_HASH && { docType: String(form.get('docType')).replace(/[^A-Z_]/g, '').slice(0, 40) }
  } catch {
    return false
  }
}

/* ---------- Plans ---------- */

const benefit = (code, amount, more = {}) => ({
  code,
  limit: amount == null ? null : { amount, period: 'PER_YEAR', scope: 'PER_MEMBER', maxPerVisit: null, maxCount: null },
  copay: null, requiredDocuments: [], preAuthRequired: false, children: [], ...more,
})
const shared = (amount) => ({ limit: { amount, period: 'PER_YEAR', scope: 'SHARED', maxPerVisit: null, maxCount: null } })
const percent = (value) => ({ copay: { type: 'PERCENT', value } })

const inpatient = (option, amount, chronic, more) => ({
  code: option,
  benefits: benefit('INPATIENT', amount, {
    children: [
      benefit('GENERAL_INPATIENT', null, { preAuthRequired: true }),
      benefit('CHRONIC', chronic),
      benefit('ACCIDENT_EMERGENCY', chronic / 2),
    ],
    ...more,
  }),
})
const outpatient = (option, amount, optical, more) => ({
  code: option,
  benefits: benefit('OUTPATIENT', amount, { children: [benefit('CONSULTATION', null), benefit('OPTICAL', optical)], ...more }),
})
const maternity = (option, amount) => ({ code: option, benefits: benefit('MATERNITY', amount, shared(amount)) })

/** Four plans that differ in ways a customer would weigh: limits, who shares them, co-payment, waiting and refunds. */
const TERMS = {
  [uuid(11)]: {
    IN: [inpatient('IP-200K', 200_000, 80_000), inpatient('IP-500K', 500_000, 150_000)],
    OUT: [outpatient('OP-40K', 40_000, 5_000, percent(0.1)), outpatient('OP-80K', 80_000, 10_000, percent(0.1))],
    MAT: [maternity('MAT-60K', 60_000)], waits: [30, 280], notice: 30, refund: 'PRO_RATA', children: 4,
  },
  [uuid(12)]: {
    IN: [inpatient('IP-1M', 1_000_000, 300_000), inpatient('IP-2M', 2_000_000, 500_000)],
    OUT: [outpatient('OP-100K', 100_000, 20_000), outpatient('OP-150K', 150_000, 30_000)],
    MAT: [maternity('MAT-120K', 120_000)], waits: [30, 280], notice: 30, refund: 'PRO_RATA', children: 5,
  },
  [uuid(13)]: {
    IN: [inpatient('IP-500K', 500_000, 200_000, shared(500_000)), inpatient('IP-1M', 1_000_000, 400_000, shared(1_000_000))],
    OUT: [outpatient('OP-80K', 80_000, 15_000, shared(80_000))],
    MAT: [maternity('MAT-100K', 100_000)], waits: [30, 300], notice: 14, refund: 'PRO_RATA', children: 6,
  },
  [uuid(14)]: {
    IN: [inpatient('IP-150K', 150_000, 40_000)],
    OUT: [outpatient('OP-20K', 20_000, 3_000, percent(0.2))],
    waits: [60], notice: 30, refund: 'NONE', children: 3,
  },
}

function planDetail(plan) {
  const { IN, OUT, MAT, waits, notice, refund, children } = TERMS[plan.id]
  return {
    ...plan,
    insurerName: INSURERS.find((insurer) => insurer.code === plan.insurerCode).name,
    ageBasis: 'NEXT_BIRTHDAY',
    eligibility: {
      coverTypes: ['INDIVIDUAL', 'FAMILY'], principalAge: { min: 18, max: 65 }, spouseAge: { min: 18, max: 65 },
      childAge: { min: 0, max: 18, maxIfStudent: 25, studentEvidenceRequired: true }, maxChildren: children,
    },
    modules: [
      { code: 'INPATIENT', mandatory: true, options: IN },
      { code: 'OUTPATIENT', mandatory: false, options: OUT },
      ...(MAT ? [{ code: 'MATERNITY', mandatory: false, options: MAT }] : []),
    ],
    waitingRules: [
      { code: 'GENERAL_ILLNESS', days: waits[0] },
      { code: 'PRE_EXISTING', days: 365 },
      ...(waits[1] ? [{ code: 'MATERNITY', days: waits[1] }] : []),
    ],
    exclusions: ['Cosmetic treatment', 'Experimental treatment'],
    filingDeadlineDays: 90,
    cancellation: { noticeDays: notice, refundModel: refund, noRefundAfterMonths: refund === 'NONE' ? null : 6, noRefundIfClaims: refund !== 'NONE' },
  }
}

const DETAILS = Object.values(PLANS).flat().map(planDetail)
/** The short form that lists show. Its levels follow the details, so the two pages agree. */
const SUMMARIES = DETAILS.map(({ id, insurerCode, productCode, productName, code, name, version, currency, saleFrom, saleTo, modules }) => ({
  id, insurerCode, productCode, productName, code, name, version, currency, saleFrom, saleTo,
  modules: modules.map(({ options, ...module }) => ({ ...module, options: options.map((option) => option.code) })),
}))

/* ---------- Records ---------- */

const document = (docType, uploadedAt = ago(0), fileName = SAMPLE_NAME) => ({
  id: randomUUID(), fileName, docType, sizeBytes: SAMPLE.length, uploadedAt,
})
const message = (type, subject, body, daysAgo = 0) => ({ id: randomUUID(), type, subject, body, sentAt: ago(daysAgo) })

/** The steps that brought a claim to the status it starts the demo with. */
function pastOf({ status, submittedAt }) {
  const later = (hours) => new Date(Date.parse(submittedAt) + hours * 3_600_000).toISOString()
  const steps = [{ from: 'DRAFT', to: 'SUBMITTED', actorRole: 'CUSTOMER', reason: 'submitted', changedAt: submittedAt }]
  const add = (to, actorRole, reason, hours) => steps.push({ from: steps.at(-1).to, to, actorRole, reason, changedAt: later(hours) })
  if (status !== 'SUBMITTED') add('UNDER_REVIEW', 'ADJUSTER', 'review started', 20)
  if (status === 'INFO_REQUESTED') add(status, 'ADJUSTER', 'information requested', 26)
  if (status === 'PAID') {
    add('PAYOUT_PENDING', 'ADJUSTER', 'approved', 26)
    add(status, 'SERVICE', 'payout succeeded', 27)
  }
  return steps
}

/* ---------- One visitor ---------- */

const list = (content, query = new URLSearchParams()) => {
  const page = Math.max(0, Number(query.get('page')) || 0)
  const size = Math.min(100, Math.max(1, Number(query.get('size')) || 100))
  return [200, {
    content: content.slice(page * size, (page + 1) * size), page, size,
    totalElements: content.length, totalPages: Math.ceil(content.length / size),
  }]
}
const refuse = (status, code) => [status, { code }]
const MISSING = refuse(404, 'NOT_FOUND')

export class Visit {
  constructor() {
    /** Who is signed in, and the token that this sign-in got. */
    this.role = null
    this.token = null
    this.loseNext = false
    /** What reached the payment provider, for the guide to show: one line for each request, without its key. */
    this.attempts = []
    this.keys = new Map()

    const { user, policies, details, claims, payments, main } = createCustomers().acacia
    this.user = { ...user, email: CUSTOMER_EMAIL }
    this.details = details
    const upcoming = policies.find((policy) => policy.id !== main)
    const lite = DETAILS.find((plan) => plan.insurerCode === upcoming.insurerCode && plan.code === upcoming.planCode)
    const premium = details[UPCOMING].premium
    upcoming.annualPremium = 24630
    Object.assign(details[UPCOMING], {
      planId: lite.id,
      premium: {
        ...premium, subtotal: 24500, adjustedSubtotal: 24500, annualPremium: 24630,
        modules: [{ module: 'INPATIENT', option: 'IP-150K', amount: 14500 }, { module: 'OUTPATIENT', option: 'OP-20K', amount: 10000 }],
      },
      termsSnapshot: {
        ...details[UPCOMING].termsSnapshot, planId: lite.id, waitingRules: lite.waitingRules, cancellation: lite.cancellation,
        modules: lite.modules.map(({ code, options: [option] }) => ({ module: code, option: option.code, benefits: option.benefits })),
      },
    })
    payments.find((payment) => payment.referenceId === UPCOMING).amount = 24630
    const bought = {
      id: UNPAID, policyNumber: 'POL-ACACIA-2026-000009', status: 'PENDING_PAYMENT', insurerCode: 'ACACIA', planCode: 'STANDARD',
      startDate: day(14), endDate: day(378),
    }
    this.details[UNPAID] = {
      ...details[main], ...bought, paymentId: PREMIUM,
      members: details[main].members.map((member, i) => ({ ...member, memberNumber: `M-000009-0${i + 1}` })),
    }
    this.policies = [{ ...upcoming, ...bought }, ...policies]
    this.payments = [
      {
        id: PREMIUM, status: 'PENDING', referenceType: 'POLICY', referenceId: UNPAID, referenceNumber: bought.policyNumber,
        amount: 32130, currency: 'KES', providerRef: null, createdAt: ago(0.05),
      },
      ...payments,
    ]

    const checks = [
      ['POLICY_IN_FORCE', 'The policy was in force on the incident date.'],
      ['BENEFIT_COVERED', 'The benefit is covered by the policy.'],
      ['WAITING_PERIOD_ELAPSED', 'No waiting period applies on the incident date.'],
      ['FILING_DEADLINE', 'The claim was filed in time.'],
    ].map(([ruleCode, detail]) => ({ ruleCode, result: 'PASS', detail }))
    const [paid, review, asked] = claims
    const make = (claim, more) => ({ ...claim, assessments: checks, amountApproved: null, currency: 'KES', updatedAt: claim.submittedAt, ...more })
    const other = (n, more) => make(review, {
      id: uuid(3000 + n), claimNumber: `CLM-ACACIA-2026-00003${n}`, policyId: uuid(3100 + n), memberId: `M-00003${n}-01`, stranger: true,
      incidentDate: day(-6 - n), submittedAt: ago(2 + n), createdAt: ago(3 + n), ...more,
    })
    this.claims = [
      make(asked, {
        id: CLAIM, status: 'INFO_REQUESTED', reviewerId: ADJUSTER.id, amountClaimed: 4100, amountEligible: 3690, version: 3,
        description: 'Consultation and a laboratory test after three days of fever.',
        decisionReason: 'The invoice shows one total. Please add a receipt that lists the consultation and the laboratory test.',
      }),
      make(review, { reviewerId: ADJUSTER.id, amountEligible: 3285 }),
      { ...paid, assessments: checks },
      other(1, { status: 'SUBMITTED', benefitCode: 'OPTICAL', providerName: 'Example Opticians', amountClaimed: 6800, amountEligible: null, description: 'New glasses.', reviewerId: null }),
      other(2, {
        status: 'UNDER_REVIEW', amountClaimed: 38_500, amountEligible: 34_650, flagged: true, description: 'Specialist consultations over two weeks.',
        assessments: [...checks, { ruleCode: 'HIGH_AMOUNT', result: 'FLAG', detail: 'The amount is close to the yearly limit.' }],
      }),
    ]
    this.documents = new Map(this.claims.map((claim) => [claim.id, [document('INVOICE', claim.submittedAt, 'sample-invoice.pdf')]]))
    this.histories = new Map(this.claims.map((claim) => [claim.id, pastOf(claim)]))
    this.messages = [
      message('ClaimInfoRequested', 'More information needed', `Your insurer needs more information for claim ${this.claims[0].claimNumber}.`, 0.4),
      message('PolicyActivated', 'Policy confirmed', `Policy ${upcoming.policyNumber} is confirmed. Cover starts on ${upcoming.startDate}.`, 3),
    ]
  }

  /* ----- Sessions ----- */

  signIn(role) {
    const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const user = role === 'customer' ? this.user : ADJUSTER
    this.role = role
    // Shaped like the real one, because the app reads the role from it. The signature is random and signs nothing.
    this.token = `${part({ alg: 'none', demo: true })}.${part({ sub: user.id, roles: user.roles })}.${randomUUID()}`
    return this.tokens()
  }

  signOut() {
    this.role = this.token = null
  }

  tokens() {
    return [200, { accessToken: this.token, tokenType: 'Bearer', expiresIn: 900 }]
  }

  /* ----- Requests ----- */

  /** Answers one request to /api/v1: [status, body]. `body` reads it when asked, so what is refused is never read. */
  async handle(method, url, headers, body) {
    this.settle()
    const path = url.pathname.replace('/api/v1', '')
    const query = url.searchParams
    switch (`${method} ${path}`) {
      case 'POST /auth/session': {
        const { email, password } = await body.json()
        const role = { [CUSTOMER_EMAIL]: 'customer', [ADJUSTER_EMAIL]: 'adjuster' }[email]
        return role && password === PASSWORD ? this.signIn(role) : refuse(401, 'INVALID_CREDENTIALS')
      }
      case 'POST /auth/session/refresh':
        return this.role ? this.tokens() : refuse(401, 'INVALID_REFRESH_TOKEN')
      case 'DELETE /auth/session':
        this.signOut()
        return [204]
      case 'POST /auth/password-reset/request':
      case 'POST /auth/password-reset/confirm':
        return refuse(503, 'PASSWORD_RESET_UNAVAILABLE')
      case 'POST /auth/register':
        return refuse(503, 'DEMO_ONLY')
    }
    if (!this.token || headers.authorization !== `Bearer ${this.token}`) return refuse(401, 'UNAUTHENTICATED')
    if (path === '/auth/me') return [200, this.role === 'customer' ? this.user : ADJUSTER]
    if (method === 'GET' && path === '/insurers') return list(INSURERS, query)
    return this.role === 'customer' ? this.forCustomer(method, path, url, headers, body) : this.forAdjuster(method, path, url, body)
  }

  async forCustomer(method, path, url, headers, body) {
    const query = url.searchParams
    const [, area, id, more] = path.split('/')
    if (method === 'GET') {
      if (area === 'policies') return id ? found(this.details[id]) : list(this.policies, query)
      if (area === 'notifications') return list(this.messages, query)
      if (area === 'me') return refuse(404, 'PROFILE_NOT_FOUND')
      if (area === 'plans') return id ? found(DETAILS.find((plan) => plan.id === id)) : list(SUMMARIES, query)
      if (path === '/payments/mine') return list([...this.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), query)
      if (area === 'payments') return id ? found(this.payments.find((entry) => entry.id === id)) : [200, this.payments.filter((entry) => entry.referenceId === query.get('referenceId'))]
      if (path === '/claims/policies') return list(Object.keys(this.details).map((key) => this.claimPolicy(key)), query)
      if (area === 'claims' && id === 'policies') return found(this.details[more] && this.claimPolicy(more))
      if (path === '/claims') return list(this.claims.filter((claim) => !claim.stranger).map(forTheCustomer), query)
    }
    if (method === 'POST' && area === 'payments' && id === PREMIUM && more === 'pay') return this.pay(headers['idempotency-key'], await body.json())
    if (area !== 'claims') return this.outside(method)
    const claim = this.claims.find((entry) => entry.id === id && !entry.stranger)
    if (!claim) return id ? MISSING : this.outside(method)
    if (method === 'GET') return this.readClaim(claim, path, url, forTheCustomer)
    if (method === 'POST' && more === 'documents') {
      if (claim.status !== 'INFO_REQUESTED') return refuse(409, 'CLAIM_NOT_EDITABLE')
      const sample = await isSample(headers, await body.bytes())
      if (!sample) return refuse(422, 'DOCUMENT_TYPE_NOT_ALLOWED')
      const saved = document(sample.docType)
      this.documents.get(id).push(saved)
      return [201, saved]
    }
    if (method === 'POST' && more === 'respond' && claim.status === 'INFO_REQUESTED') {
      return [200, forTheCustomer(this.move(claim, 'UNDER_REVIEW', 'CUSTOMER', 'customer responded'))]
    }
    if (method === 'POST' && more === 'withdraw' && ['SUBMITTED', 'INFO_REQUESTED'].includes(claim.status)) {
      return [200, forTheCustomer(this.move(claim, 'WITHDRAWN', 'CUSTOMER', 'withdrawn by the customer'))]
    }
    return more === 'respond' || more === 'withdraw' ? refuse(409, 'INVALID_TRANSITION') : this.outside(method)
  }

  async forAdjuster(method, path, url, body) {
    const query = url.searchParams
    const [, area, id, more] = path.split('/')
    if (area !== 'claims') return refuse(403, 'FORBIDDEN')
    if (method === 'GET' && id === 'queue') {
      const status = query.get('status')
      const open = ['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'PAYOUT_PENDING', 'PAYOUT_FAILED']
      const shown = this.claims.filter((claim) => (status ? claim.status === status : open.includes(claim.status)))
      return list(shown.sort((a, b) => Number(b.flagged) - Number(a.flagged) || a.submittedAt.localeCompare(b.submittedAt)).map(forStaff), query)
    }
    const claim = this.claims.find((entry) => entry.id === id)
    if (!claim) return refuse(404, 'CLAIM_NOT_FOUND')
    if (method === 'GET') return this.readClaim(claim, path, url, forStaff)
    if (method !== 'POST') return MISSING
    if (more === 'start-review') {
      if (claim.status !== 'SUBMITTED') return refuse(409, 'INVALID_TRANSITION')
      return [200, forStaff(this.move(claim, 'UNDER_REVIEW', 'ADJUSTER', 'review started', { amountEligible: 5000, reviewerId: ADJUSTER.id }))]
    }
    if (claim.status !== 'UNDER_REVIEW') return refuse(409, 'INVALID_TRANSITION')
    const input = await body.json()
    const words = String(input.message ?? input.reason ?? '').slice(0, 500)
    const reviewerId = ADJUSTER.id
    switch (more) {
      case 'request-info':
        this.tell(claim, 'ClaimInfoRequested', 'More information needed', `Your insurer needs more information for claim ${claim.claimNumber}.`)
        return [200, forStaff(this.move(claim, 'INFO_REQUESTED', 'ADJUSTER', 'information requested', { decisionReason: words, reviewerId }))]
      case 'reject':
        this.tell(claim, 'ClaimRejected', 'Claim not approved', `Claim ${claim.claimNumber} was not approved.`)
        return [200, forStaff(this.move(claim, 'REJECTED', 'ADJUSTER', 'rejected by the reviewer', { decisionReason: words, rejectionReason: 'REVIEWER_REJECTED', reviewerId }))]
      case 'approve': {
        const payable = claim.amountEligible
        const amount = input.approvedAmount ?? payable
        if (!(amount > 0 && amount <= payable)) return refuse(422, 'APPROVAL_EXCEEDS_PAYABLE')
        if (amount < payable && !words) return refuse(422, 'PARTIAL_APPROVAL_REASON_REQUIRED')
        // Above this an adjuster needs an admin, as with the real service's approval limit.
        if (amount > 30_000) return refuse(403, 'ADMIN_APPROVAL_REQUIRED')
        const payment = {
          id: randomUUID(), status: 'PENDING', referenceType: 'CLAIM', referenceId: claim.id, referenceNumber: claim.claimNumber,
          amount, currency: 'KES', providerRef: null, createdAt: new Date().toISOString(),
        }
        if (!claim.stranger) this.payments.unshift(payment)
        this.tell(claim, 'ClaimApproved', 'Claim approved', `Claim ${claim.claimNumber} was approved for KES ${amount}.`)
        const next = this.move(claim, 'PAYOUT_PENDING', 'ADJUSTER', 'approved', { amountApproved: amount, decisionReason: words || null, reviewerId })
        claim.payout = { payment, at: Date.now() + PAYOUT_AFTER_MS }
        return [200, forStaff(next)]
      }
    }
    return MISSING
  }

  readClaim(claim, path, url, view) {
    const [, , , more, documentId, last] = path.split('/')
    if (!more) return [200, view(claim)]
    if (more === 'history') return list(this.histories.get(claim.id), url.searchParams)
    if (more !== 'documents') return MISSING
    const documents = this.documents.get(claim.id)
    if (!documentId) return list(documents, url.searchParams)
    const known = last === 'download-url' && documents.some((entry) => entry.id === documentId)
    return known ? [200, { url: new URL('/demo/sample.pdf', url).href }] : MISSING
  }

  claimPolicy(id) {
    const { termsSnapshot, startDate, endDate, ...cover } = this.details[id]
    return { ...cover, policyId: id, coverStart: startDate, coverEnd: endDate, termsSnapshot }
  }

  /** The tour leaves these steps out, because they ask for personal details. */
  outside(method) {
    return method === 'GET' ? MISSING : refuse(503, 'DEMO_ONLY')
  }

  tell(claim, type, subject, body) {
    if (!claim.stranger) this.messages.unshift(message(type, subject, body))
  }

  move(claim, status, actorRole, reason, more = {}) {
    const changedAt = new Date().toISOString()
    this.histories.get(claim.id).push({ from: claim.status, to: status, actorRole, reason, changedAt })
    return Object.assign(claim, more, { status, updatedAt: changedAt, version: claim.version + 1 })
  }

  /* ----- Money ----- */

  /** One key makes one charge at most: repeating it returns the first result, whatever else the request says. */
  pay(key, input) {
    if (!key) return refuse(400, 'VALIDATION_FAILED')
    const premium = this.payments.find((entry) => entry.id === PREMIUM)
    const earlier = this.keys.get(key)
    if (earlier) {
      if (earlier.landsAt) this.land(earlier)
      this.attempts.push({ what: 'The same payment, sent again', result: 'Recognised, so not charged again' })
      return [200, { ...premium }]
    }
    if (premium.status === 'SUCCEEDED') return refuse(409, 'PAYMENT_ALREADY_PAID')
    // Another attempt is with the provider. Taking a new one could charge twice.
    if ([...this.keys.values()].some((entry) => entry.landsAt)) return refuse(409, 'CONFLICT')
    const attempt = { what: 'A payment', result: '', declined: input?.simulate === 'FAIL' }
    this.keys.set(key, attempt)
    this.attempts.push(attempt)
    if (this.loseNext) {
      this.loseNext = false
      Object.assign(attempt, { what: 'A payment whose answer was lost', result: 'Still with the provider', landsAt: Date.now() + LANDS_AFTER_MS })
      return refuse(504, 'GATEWAY_TIMEOUT')
    }
    this.land(attempt)
    return [200, { ...premium }]
  }

  /** The provider decides, and the money moves unless it declines. */
  land(attempt) {
    attempt.landsAt = undefined
    attempt.result = attempt.declined ? 'Declined, nothing charged' : 'Charged once'
    const premium = this.payments.find((entry) => entry.id === PREMIUM)
    if (attempt.declined) return void (premium.status = 'FAILED')
    Object.assign(premium, { status: 'SUCCEEDED', providerRef: 'demo-provider-0001' })
    this.details[UNPAID].status = this.policies.find((policy) => policy.id === UNPAID).status = 'ACTIVE'
    this.messages.unshift(message('PolicyActivated', 'Policy confirmed', `Policy ${premium.referenceNumber} is confirmed.`))
  }

  /** What would have happened by now without anyone asking: a lost payment arrives, and payouts reach the customer. */
  settle() {
    for (const attempt of this.keys.values()) if (attempt.landsAt && attempt.landsAt <= Date.now()) this.land(attempt)
    for (const claim of this.claims) {
      if (!claim.payout || claim.payout.at > Date.now()) continue
      Object.assign(claim.payout.payment, { status: 'SUCCEEDED', providerRef: 'demo-provider-0002' })
      claim.payout = undefined
      this.move(claim, 'PAID', 'SERVICE', 'payout succeeded')
    }
  }
}

const found = (record) => (record ? [200, record] : MISSING)

/** Working fields that only a reviewer sees stay with the reviewer, as on the real gateway. */
function forTheCustomer({ stranger, payout, amountEligible, flagged, reviewerId, version, updatedAt, ...claim }) {
  return claim
}
const forStaff = ({ stranger, payout, ...claim }) => claim
