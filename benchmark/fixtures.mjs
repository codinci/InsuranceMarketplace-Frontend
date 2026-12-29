/** A fictional gateway for the benchmark. Response shapes follow the real gateway, and no real person or insurer is in here. */
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const at = (offset) => `${day(offset)}T08:15:30.264230Z`
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
/** One page of a list, by the same rules as the gateway. */
export const pageOf = (content, query) => {
  const page = Math.max(0, Number(query.get('page')) || 0)
  const size = Math.min(100, Math.max(1, Number(query.get('size')) || 20))
  return {
    content: content.slice(page * size, (page + 1) * size), page, size,
    totalElements: content.length, totalPages: Math.ceil(content.length / size),
  }
}
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

export const INSURERS = [
  { id: uuid(1), code: 'ACACIA', name: 'Acacia Assurance (fictional)' },
  { id: uuid(2), code: 'BAOBAB', name: 'Baobab Cover (fictional)' },
]
const plan = (id, insurerCode, code, name) => ({
  id: uuid(id), insurerCode, productCode: 'MEDICAL', productName: `${insurerCode} Medical`, code, name, version: 1, currency: 'KES',
  saleFrom: '2026-01-01', saleTo: null,
  modules: [
    { code: 'INPATIENT', mandatory: true, options: ['IP-200K', 'IP-500K'] },
    { code: 'OUTPATIENT', mandatory: false, options: ['OP-40K', 'OP-80K'] },
    { code: 'MATERNITY', mandatory: false, options: ['MAT-60K'] },
  ],
})
export const PLANS = {
  ACACIA: [plan(11, 'ACACIA', 'STANDARD', 'Acacia Standard'), plan(12, 'ACACIA', 'PREMIER', 'Acacia Premier')],
  BAOBAB: [plan(13, 'BAOBAB', 'FAMILY', 'Baobab Family'), plan(14, 'BAOBAB', 'LITE', 'Baobab Lite')],
}

const benefit = (code, amount, documents = [], children = [], more = {}) => ({
  code, kind: 'REIMBURSEMENT',
  limit: amount == null ? null : { amount, period: 'PER_YEAR', scope: 'PER_MEMBER', maxPerVisit: null, maxCount: null },
  copay: null, requiredDocuments: documents, preAuthRequired: false, children, ...more,
})
const terms = (insurerCode, planCode, planId) => ({
  snapshotVersion: 1, insurerCode, planId, planCode, planVersion: 1, currency: 'KES', ageBasis: 'NEXT_BIRTHDAY',
  modules: [
    { module: 'INPATIENT', option: 'IP-200K', benefits: benefit('INPATIENT', 200000, [], [
      benefit('GENERAL_INPATIENT', null, ['INVOICE', 'DISCHARGE_SUMMARY']),
      benefit('CHRONIC', 80000, ['INVOICE', 'MEDICAL_REPORT'], [benefit('MENTAL_HEALTH', 30000)]),
      benefit('DENTAL_INPATIENT', 15000, ['INVOICE']),
      benefit('ACCIDENT_EMERGENCY', 20000, ['INVOICE', 'POLICE_ABSTRACT']),
    ]) },
    { module: 'OUTPATIENT', option: 'OP-40K', benefits: benefit('OUTPATIENT', 40000, [], [
      benefit('CONSULTATION', 40000, ['RECEIPT']),
      benefit('OPTICAL', 5000, ['RECEIPT', 'PRESCRIPTION']),
    ], { copay: { type: 'PERCENT', value: 0.1 } }) },
  ],
  waitingRules: [['GENERAL_ILLNESS', 30], ['ILLNESS_SURGERY', 120], ['PRE_EXISTING', 365], ['MATERNITY', 280]].map(([code, days]) => ({
    code, days, precedence: 0, cause: null, surgical: null, conditionTags: [], benefits: [],
  })),
  exclusions: ['Cosmetic treatment', 'Experimental treatment'],
  filingDeadlineDays: 90,
  cancellation: { noticeDays: 30, refundModel: 'PRO_RATA', noRefundAfterMonths: 6, noRefundIfClaims: true },
})

function customer(n, name, insurerCode, planCode, planId, other) {
  const id = (k) => uuid(n * 1000 + k)
  const policy = (k, code, planOf, start) => ({
    id: id(k), policyNumber: `POL-${code}-2026-00000${k}`, status: 'ACTIVE', insurerCode: code, planCode: planOf,
    startDate: day(start), endDate: day(start + 364), annualPremium: 32130, currency: 'KES',
  })
  // One policy in force and one that starts later, so the page has a policy to choose.
  const policies = [policy(2, ...other, 20), policy(1, insurerCode, planCode, -120)]
  const details = Object.fromEntries(policies.map((entry) => [entry.id, {
    ...entry, annualPremium: undefined, currency: undefined, paymentId: id(50), planId: uuid(planId), planVersion: 1, coverType: 'FAMILY',
    premium: {
      modules: [{ module: 'INPATIENT', option: 'IP-200K', amount: 19000 }, { module: 'OUTPATIENT', option: 'OP-40K', amount: 13000 }],
      subtotal: 32000, adjustments: [], adjustedSubtotal: 32000,
      levies: [{ code: 'LEVY_A', amount: 80 }, { code: 'STAMP_DUTY', amount: 50 }], annualPremium: 32130, currency: 'KES',
    },
    members: [['PRINCIPAL', 'FEMALE', 'Amina', '1990-06-15'], ['CHILD', 'MALE', 'Sam', '2018-04-15']].map(([relationship, sex, firstName, dateOfBirth], i) => ({
      memberNumber: `M-00000${n}-0${i + 1}`, relationship, sex, firstName, lastName: 'Otieno', dateOfBirth, student: false,
    })),
    termsSnapshot: terms(entry.insurerCode, entry.planCode, uuid(planId)),
    cancelEffectiveDate: null, cancelReason: null, refundAmount: null,
  }]))
  const claims = ['PAID', 'UNDER_REVIEW', 'APPROVED', 'DRAFT'].map((status, i) => ({
    id: id(20 + i), claimNumber: `CLM-${insurerCode}-2026-00000${i + 1}`, policyId: id(1), memberId: `M-00000${n}-01`,
    moduleCode: 'OUTPATIENT', benefitCode: 'CONSULTATION', cause: 'ILLNESS', surgical: false, conditionTags: [],
    incidentDate: day(-20 - i), providerName: 'Example Clinic', description: 'Consultation', amountClaimed: 3200 + i * 450, currency: 'KES',
    status, rejectionReason: null, amountApproved: i % 2 ? null : 3000, decisionReason: null,
    assessments: [{ ruleCode: 'BENEFIT_COVERED', result: 'PASS', detail: 'The benefit is covered by the policy.' }],
    amountEligible: 3000, flagged: false, reviewerId: null, createdAt: at(-19 - i), submittedAt: at(-18 - i), updatedAt: at(-17 - i), version: 1,
  }))
  const payment = (k, referenceType, referenceId, referenceNumber, amount, when) => ({
    id: id(k), status: 'SUCCEEDED', referenceType, referenceId, referenceNumber, amount, currency: 'KES', providerRef: `mock-${id(k)}`, createdAt: at(when),
  })
  const payments = [
    ...policies.map((entry, i) => payment(50 + i, 'POLICY', entry.id, entry.policyNumber, 32130, -121 + i)),
    ...claims.filter((claim) => claim.status === 'PAID').map((claim) => payment(60, 'CLAIM', claim.id, claim.claimNumber, 3000, -10)),
  ]
  const user = { id: id(0), email: `${name}@example.com`, firstName: 'Amina', lastName: 'Otieno', roles: ['CUSTOMER'], insurerId: null }
  return { user, policies, details, claims, payments, main: id(1) }
}

/** New records each time, dated from today. The demo gives every visitor their own. */
export const createCustomers = () => ({
  acacia: customer(1, 'acacia', 'ACACIA', 'STANDARD', 11, ['BAOBAB', 'LITE']),
  baobab: customer(2, 'baobab', 'BAOBAB', 'FAMILY', 13, ['ACACIA', 'PREMIER']),
})

/** More plans than two insurers sell: the ones above first, then those of twenty more insurers. */
export const manyPlans = (count) => {
  const known = Object.values(PLANS).flat()
  const more = Array.from({ length: Math.max(0, count - known.length) }, (_, i) => ({
    ...known[0], id: uuid(700_000 + i), insurerCode: `INSURER_${i % 20}`, code: `PLAN_${i}`, name: `Plan ${i}`,
  }))
  return [...known, ...more].slice(0, count)
}
export const manyClaims = (claims, count) =>
  Array.from({ length: count }, (_, i) => ({
    ...claims[i % claims.length], id: uuid(800_000 + i), claimNumber: `CLM-ACACIA-2026-${String(i).padStart(6, '0')}`,
  }))
/** Payments from before the ones a customer has. */
export const olderPayments = (payments, count) =>
  Array.from({ length: count }, (_, i) => ({
    ...payments[0], id: uuid(500_000 + i), createdAt: new Date(Date.UTC(2025, 0, 1) - i * 86_400_000).toISOString(),
  }))

/** A customer for whom everything is long. The plans are the market as this customer sees it. */
function large() {
  const who = customer(3, 'large', 'ACACIA', 'STANDARD', 11, ['BAOBAB', 'LITE'])
  return { ...who, plans: manyPlans(500), claims: manyClaims(who.claims, 500), payments: [...who.payments, ...olderPayments(who.payments, 247)] }
}
export const CUSTOMERS = { ...createCustomers(), large: large() }

/** Answers like the gateway: [status, body]. */
export function answer(method, url, headers, body) {
  const { pathname: path, searchParams } = url
  const page = (content) => pageOf(content, searchParams)
  // Builds from before ADR-032 of the backend sign in at /login.
  if (method === 'POST' && ['/api/v1/auth/session', '/api/v1/auth/login'].includes(path)) {
    const who = CUSTOMERS[JSON.parse(body).email.split('@')[0]]
    if (!who) return [401, { code: 'INVALID_CREDENTIALS' }]
    const now = Math.floor(Date.now() / 1000)
    const token = [{ alg: 'RS256', kid: 'bench' }, { iss: 'bench', sub: who.user.id, exp: now + 900, iat: now, jti: uuid(9), roles: who.user.roles }]
    const answer = { accessToken: `${token.map(b64).join('.')}.${'s'.repeat(342)}`, tokenType: 'Bearer', expiresIn: 900 }
    // A browser session has its refresh token in a cookie, not in the answer.
    return [200, path.endsWith('/login') ? { ...answer, refreshToken: 'r'.repeat(43) } : answer]
  }
  if (path === '/api/v1/auth/logout' || path === '/api/v1/auth/session') return [204]
  let who
  try {
    const { sub } = JSON.parse(Buffer.from(headers.authorization.split('.')[1], 'base64url'))
    who = Object.values(CUSTOMERS).find((entry) => entry.user.id === sub)
  } catch {}
  if (!who) return [401, { code: 'UNAUTHENTICATED' }]
  const [, , , area, id, more] = path.split('/')
  if (path === '/api/v1/auth/me') return [200, who.user]
  if (area === 'policies') return id ? (who.details[id] ? [200, who.details[id]] : [404, {}]) : [200, page(who.policies)]
  if (area === 'claims') {
    if (!id) return [200, page(who.claims)]
    if (id === 'policies') {
      const { termsSnapshot, ...cover } = who.details[more]
      return [200, { ...cover, policyId: more, coverStart: cover.startDate, coverEnd: cover.endDate, termsSnapshot }]
    }
    const claim = who.claims.find((entry) => entry.id === id)
    if (more === 'history') return [200, page([{ from: null, to: 'SUBMITTED', reason: null, changedAt: at(-18) }])]
    if (more === 'documents') return [200, page([{ id: uuid(77), fileName: 'invoice.pdf', docType: 'INVOICE', sizeBytes: 20480, uploadedAt: at(-18) }])]
    return claim ? [200, claim] : [404, {}]
  }
  const plans = who.plans ?? Object.values(PLANS).flat()
  if (path === '/api/v1/plans') return [200, page(plans)]
  if (area === 'insurers') return [200, page(id ? plans.filter((entry) => entry.insurerCode === id) : INSURERS)]
  if (path === '/api/v1/payments/mine') return [200, page([...who.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))]
  if (area === 'payments') return [200, who.payments.filter((entry) => entry.referenceId === searchParams.get('referenceId'))]
  return [404, { code: 'NOT_FOUND' }]
}
