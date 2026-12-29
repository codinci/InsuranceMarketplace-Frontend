import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import Dashboard from './Dashboard'
import type { Catalogue, Claim, Payment, PolicyDetail, PolicySummary } from './dashboard-data'
import { CoverTimeline, type Resource } from './dashboard-parts'
import { ClaimPage } from './claim-view'
import { Overview, PlanList, PlanPage, PolicyPage, type OverviewProps } from './dashboard-views'

const DAY = '2026-06-15'
const user = {
  id: 'u1',
  email: 'amina@example.com',
  firstName: 'Amina',
  lastName: 'Otieno',
  roles: ['CUSTOMER'],
  insurerId: null,
}
const policy: PolicySummary = {
  id: 'p1',
  policyNumber: 'POL-1',
  status: 'ACTIVE',
  insurerCode: 'ACACIA',
  planCode: 'PREMIER',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  annualPremium: 25000,
  currency: 'KES',
}
const detail: PolicyDetail = {
  ...policy,
  paymentId: 'y1',
  coverType: 'INDIVIDUAL',
  premium: {
    modules: [{ module: 'INPATIENT', option: 'IP-500K', amount: 24000 }],
    adjustments: [],
    levies: [{ code: 'STAMP_DUTY', amount: 1000 }],
    annualPremium: 25000,
    currency: 'KES',
  },
  members: [
    { memberNumber: 'POL-1-01', relationship: 'PRINCIPAL', firstName: 'Amina', lastName: 'Otieno', dateOfBirth: null },
  ],
  termsSnapshot: {
    currency: 'KES',
    modules: [
      {
        module: 'INPATIENT',
        option: 'IP-500K',
        benefits: {
          code: 'INPATIENT',
          limit: { amount: 500000, period: 'PER_YEAR', scope: 'PER_MEMBER', maxPerVisit: null, maxCount: null },
          copay: null,
          requiredDocuments: null,
          children: [
            { code: 'CHRONIC', preAuthRequired: true, limit: null, copay: null, requiredDocuments: ['MEDICAL_REPORT'], children: null },
          ],
        },
      },
    ],
    waitingRules: [{ code: 'GENERAL_ILLNESS', days: 30 }],
    exclusions: ['Cosmetic treatment'],
    filingDeadlineDays: 90,
    cancellation: { noticeDays: 30 },
  },
  cancelEffectiveDate: null,
  cancelReason: null,
  refundAmount: null,
}
const claim: Claim = {
  id: 'c1',
  claimNumber: 'CLM-1',
  policyId: 'p1',
  memberId: 'POL-1-01',
  moduleCode: 'INPATIENT',
  benefitCode: 'CHRONIC',
  cause: 'ILLNESS',
  incidentDate: '2026-05-01',
  providerName: 'Example Clinic',
  description: null,
  amountClaimed: 8000,
  amountApproved: null,
  currency: 'KES',
  status: 'INFO_REQUESTED',
  rejectionReason: null,
  decisionReason: null,
  assessments: [{ ruleCode: 'BENEFIT_COVERED', result: 'PASS', detail: 'The benefit is covered by the policy.' }],
  createdAt: '2026-05-02T08:00:00Z',
  submittedAt: null,
}
const payment: Payment = {
  id: 'y1',
  status: 'SUCCEEDED',
  referenceType: 'POLICY',
  referenceId: 'p1',
  referenceNumber: 'POL-1',
  amount: 25000,
  currency: 'KES',
  createdAt: '2026-01-01T08:00:00Z',
}
const catalogue: Catalogue = {
  insurers: [{ id: 'i1', code: 'ACACIA', name: 'Acacia Assurance' }],
  plans: [
    {
      id: 'plan1',
      insurerCode: 'ACACIA',
      productName: 'Acacia Medical',
      code: 'PREMIER',
      name: 'Acacia Premier',
      currency: 'KES',
      saleTo: null,
      modules: [
        { code: 'INPATIENT', mandatory: true, options: ['IP-500K'] },
        { code: 'MATERNITY', mandatory: false, options: ['MAT-60K'] },
      ],
    },
  ],
}

const ready = <T,>(data: T): Resource<T> => ({ state: 'ready', data })
const loading = { state: 'loading' } as const
const failed = { state: 'error', message: 'Service down.', retry: () => {} } as const
const html = (view: ReactElement) => renderToStaticMarkup(view).replaceAll('\u00a0', ' ')
const overview = (over: Partial<OverviewProps> = {}) =>
  html(
    <Overview
      user={user}
      policies={ready([policy])}
      claims={ready({ items: [claim], partial: false })}
      payments={ready({ items: [payment], partial: false })}
      catalogue={ready(catalogue)}
      detail={ready(detail)}
      onSelect={() => {}}
      day={DAY}
      {...over}
    />,
  )

describe('overview', () => {
  it('shows the policy, members, limits, claims and payments', () => {
    const page = overview()
    for (const text of [
      'You’re covered, Amina.',
      'Acacia Assurance',
      'Acacia Premier',
      '31 Dec 2026',
      'Active',
      'Amina Otieno',
      'KES 25,000',
      'KES 500,000 a year for each member',
      'more information for claim CLM-1',
      'Example Clinic',
      'Paid',
      'href="#/policies/p1"',
      'href="#/claims/c1"',
    ]) {
      expect(page).toContain(text)
    }
    expect(page).not.toContain('Choose a policy')
  })

  it('offers real plans to a new customer and hides empty activity', () => {
    const page = overview({ policies: ready([]), claims: ready({ items: [], partial: false }), payments: ready({ items: [], partial: false }) })
    expect(page).toContain('Welcome, Amina.')
    expect(page).toContain('href="#/plans/plan1"')
    expect(page).not.toContain('Recent claims')
  })

  it('shows the policy a customer chose, including one that has not started', () => {
    const second = { ...policy, id: 'p2', policyNumber: 'POL-2', startDate: '2026-08-01', endDate: '2027-07-31' }
    const page = overview({ policies: ready([second, policy]), selectedId: 'p2' })
    expect(page.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(page).toContain('Your cover starts on 1 Aug 2026.')
    expect(page).toContain('Cover starts in 47 days')
    expect(page).toContain('href="#/policies/p2"')
  })

  it('asks for a premium only once it knows none has arrived', () => {
    const pending = { ...policy, status: 'PENDING_PAYMENT' }
    const show = (payments: OverviewProps['payments']) => overview({ policies: ready([pending]), payments })
    expect(show(ready({ items: [], partial: false }))).toMatch(/Pay KES [\d,]+ for Acacia Premier/)
    for (const unknown of [loading, failed, ready({ items: [], partial: true })]) {
      const page = show(unknown)
      expect(page).toContain('Check payment status for Acacia Premier')
      expect(page).not.toContain('Pay KES')
      const own = html(
        <PolicyPage
          detail={ready({ ...detail, status: 'PENDING_PAYMENT' })}
          claims={ready([])}
          payments={unknown}
          catalogue={catalogue}
          day={DAY}
        />,
      )
      expect(own).toContain('Check payment status')
      expect(own).not.toContain('Pay premium')
    }
  })

  it('keeps working sections when one fails', () => {
    const page = overview({ claims: failed })
    expect(page).toContain('We couldn’t load your claims')
    expect(page).toContain('Try again')
    expect(page).toContain('Acacia Premier')
  })

  it.each([loading, failed])('says nothing about cover it has not loaded', (policies) => {
    const page = overview({ policies })
    expect(page).toContain('Hello, Amina.')
    expect(page).not.toMatch(/covered|no cover/)
  })
})

it('shows premium lines, nested benefits, terms and only its own claims on a policy', () => {
  const page = html(
    <PolicyPage
      detail={ready(detail)}
      claims={ready([claim, { ...claim, id: 'c9', policyId: 'other' }])}
      payments={ready({ items: [], partial: true })}
      catalogue={catalogue}
      day={DAY}
    />,
  )
  for (const text of ['Stamp duty', 'Prior approval required', 'To claim: medical report', '30 days', 'Cosmetic treatment', 'aren’t shown']) {
    expect(page).toContain(text)
  }
  expect(page).toContain('#/claims/c1')
  expect(page).not.toContain('#/claims/c9')
})

it('shows a claim with its member, checks and newest step first', () => {
  const page = html(
    <ClaimPage
      claim={ready(claim)}
      history={ready([
        { from: null, to: 'SUBMITTED', reason: null, changedAt: '2026-05-02T08:00:00Z' },
        { from: 'SUBMITTED', to: 'INFO_REQUESTED', reason: 'Please add the invoice.', changedAt: '2026-05-03T08:00:00Z' },
      ])}
      documents={ready([
        { id: 'd1', fileName: 'invoice.pdf', docType: 'INVOICE', sizeBytes: 2048, uploadedAt: '2026-05-02T08:00:00Z' },
      ])}
      policy={detail}
      documentUrl={vi.fn()}
    />,
  )
  for (const text of ['Amina Otieno', 'Passed: ', 'invoice.pdf', '2 KB', 'Please add the invoice.']) {
    expect(page).toContain(text)
  }
  expect(page.indexOf('Please add the invoice.')).toBeLessThan(page.indexOf('Submitted'))
  expect(page).not.toContain('Approved')
})

describe('insurer themes', () => {
  const cases = [
    ['ACACIA', 'PREMIER', 'acacia'],
    ['BAOBAB', 'FAMILY', 'baobab'],
    ['BAOBAB', 'LITE', 'baobab'],
    ['ZEBRA', 'BASIC', 'neutral'],
  ] as const

  it.each(cases)('themes the %s %s policy card on both pages', (insurerCode, planCode, theme) => {
    const own = { insurerCode, planCode }
    const onOverview = overview({ policies: ready([{ ...policy, ...own }]) })
    const onPolicy = html(
      <PolicyPage
        detail={ready({ ...detail, ...own })}
        claims={ready([])}
        payments={ready({ items: [], partial: false })}
        day={DAY}
      />,
    )
    for (const page of [onOverview, onPolicy]) {
      expect(page.match(/<article[^>]*>/)?.[0]).toContain(`data-insurer="${theme}"`)
      expect(page.includes('https://creativecommons.org/licenses/by/2.0/')).toBe(theme === 'baobab')
    }
  })

  it('marks each plan with its insurer, or an initial when the insurer has no theme', () => {
    const plans = cases.map(([insurerCode, code]) => ({ ...catalogue.plans[0]!, id: insurerCode + code, insurerCode, code }))
    const page = html(<PlanList plans={plans} catalogue={{ insurers: [], plans }} />)
    expect([...page.matchAll(/data-insurer="(\w+)"/g)].map((match) => match[1])).toEqual(cases.map((entry) => entry[2]))
    expect(page).toContain('<i aria-hidden="true">Z</i>Zebra')
    expect(page).toContain('<i aria-hidden="true"></i>Baobab')
    expect(page.match(/licenses\/by\/2\.0/g)).toHaveLength(1)
  })

  it('marks the insurer on a plan page', () => {
    const page = html(
      <PlanPage
        plan={ready({
          id: 'plan2',
          insurerCode: 'BAOBAB',
          insurerName: 'Baobab Cover',
          name: 'Baobab Lite',
          currency: 'KES',
          ageBasis: 'AT_START',
          eligibility: null,
          modules: [],
          waitingRules: null,
          exclusions: null,
          filingDeadlineDays: null,
          cancellation: null,
        })}
      />,
    )
    expect(page).toContain('data-insurer="baobab"')
    expect(page).toContain('Baobab Cover')
    expect(page).toContain('licenses/by/2.0')
  })
})

describe('cover timeline', () => {
  it('shows elapsed cover days for an active policy', () => {
    const bar = html(<CoverTimeline policy={policy} day={DAY} />)
    expect(bar).toContain('Day 166 of 365 of cover')
    expect(bar).toContain('value="166"')
    expect(bar).toContain('max="365"')
  })

  it('omits the timeline outside active cover', () => {
    expect(html(<CoverTimeline policy={{ ...policy, status: 'CANCELLED' }} day={DAY} />)).toBe('')
    expect(html(<CoverTimeline policy={policy} day="2025-12-01" />)).toBe('')
  })
})

it('renders the shell with navigation and sign out before any data arrives', () => {
  const page = html(<Dashboard user={user} onLogout={() => {}} />)
  for (const name of ['policies', 'claims', 'payments', 'plans', 'account']) {
    expect(page).toContain(`href="#/${name}"`)
  }
  expect(page.match(/aria-current="page"/g)).toHaveLength(1)
  expect(page).toContain('aria-label="Sign out"')
  expect(page).toContain('Loading your policies')
})
