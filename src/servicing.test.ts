import { describe, expect, it, vi } from 'vitest'
import { DashboardError, type Benefit, type Claim, type Payment, type PlanDetail, type PolicyDetail } from './dashboard-data'
import {
  addMonths,
  benefitLevels,
  cancelPolicy,
  cancelUncertain,
  canResume,
  compareLink,
  comparisonRows,
  parseCompare,
  paymentHref,
  paymentStory,
  refundOutlook,
  refundRule,
  reviewCancellation,
  type CancellationTerms,
} from './servicing'

const payment = (referenceType: string, status: string): Payment => ({
  id: 'y1', status, referenceType, referenceId: 'r1', referenceNumber: 'N-1', amount: 100, currency: 'KES', createdAt: '2026-01-01T08:00:00Z',
})
const PRO_RATA: CancellationTerms = { noticeDays: 30, refundModel: 'PRO_RATA', noRefundAfterMonths: 6, noRefundIfClaims: true }
const policy = (terms: CancellationTerms | null, more: Partial<PolicyDetail> = {}) =>
  ({
    id: 'p1', status: 'ACTIVE', startDate: '2026-01-01', endDate: '2026-12-31',
    termsSnapshot: { currency: 'KES', modules: [], waitingRules: [], exclusions: [], filingDeadlineDays: 90, cancellation: terms },
    ...more,
  }) as unknown as PolicyDetail
const claim = (more: Partial<Claim>) => ({ policyId: 'p1', submittedAt: null, status: 'DRAFT', ...more }) as Claim

describe('payments', () => {
  it('sends an owed premium to the pay page and everything else to its detail', () => {
    expect(paymentHref(payment('POLICY', 'PENDING'))).toBe('#/policies/r1/pay')
    expect(paymentHref(payment('POLICY', 'FAILED'))).toBe('#/policies/r1/pay')
    for (const entry of [payment('POLICY', 'SUCCEEDED'), payment('POLICY', 'EXPIRED'), payment('REFUND', 'FAILED'), payment('CLAIM', 'PENDING')]) {
      expect(paymentHref(entry)).toBe('#/payments/y1')
      expect(canResume(entry)).toBe(false)
    }
  })
  it('stops offering payment once the policy no longer waits for it', () => {
    expect(canResume(payment('POLICY', 'PENDING'), 'PENDING_PAYMENT')).toBe(true)
    expect(canResume(payment('POLICY', 'PENDING'), 'CANCELLED')).toBe(false)
  })
  it('tells a payout from a refund', () => {
    expect(paymentStory(payment('CLAIM', 'SUCCEEDED'))).toContain('claim payout')
    expect(paymentStory(payment('REFUND', 'FAILED'))).toContain('premium refund')
    expect(paymentStory(payment('POLICY', 'NEW'))).toContain('do not recognise')
  })
})

describe('cancellation review', () => {
  const at = (day: string, terms: CancellationTerms | null = PRO_RATA, more = {}) => reviewCancellation(policy(terms, more), undefined, day)
  it('ends cover after the notice, and refuses a notice past the end like the server', () => {
    expect(at('2026-02-01')).toMatchObject({ state: 'active', effective: '2026-03-03' })
    // The effective date may be the last day of cover, but no later.
    expect(at('2026-12-01').state).toBe('active')
    expect(at('2026-12-02').state).toBe('late')
    expect(at('2027-01-01').state).toBe('ended')
  })
  it('reads missing terms as no notice, and does not guess at terms it does not know', () => {
    expect(at('2026-02-01', null)).toMatchObject({ state: 'active', noticeDays: 0, effective: '2026-02-01' })
    expect(at('2026-02-01', { noticeDays: 30, refundModel: 'HALF' }).state).toBe('unclear')
    expect(at('2026-02-01', PRO_RATA, { termsSnapshot: null }).state).toBe('unclear')
  })
  it('waits while a received premium is being confirmed', () => {
    const pending = policy(PRO_RATA, { status: 'PENDING_PAYMENT' })
    expect(reviewCancellation(pending, payment('POLICY', 'SUCCEEDED'), '2026-01-01').state).toBe('confirming')
    expect(reviewCancellation(pending, payment('POLICY', 'FAILED'), '2026-01-01').state).toBe('unpaid')
  })

  const outlook = (day: string, claims?: Claim[], terms = PRO_RATA, more = {}) => {
    const own = policy(terms, more)
    const review = reviewCancellation(own, undefined, day)
    if (review.state !== 'active') throw new Error(review.state)
    return refundOutlook(own, review, day, claims)
  }
  it('applies the refund cut-off on its exact day', () => {
    expect(outlook('2026-06-30', []).possible).toBe(true)
    expect(outlook('2026-07-01', []).possible).toBe(false)
  })
  it('counts submitted claims, even withdrawn ones, and never drafts or other policies', () => {
    expect(outlook('2026-02-01', [claim({}), claim({ policyId: 'p2', submittedAt: 'x' })]).possible).toBe(true)
    expect(outlook('2026-02-01', [claim({ status: 'WITHDRAWN', submittedAt: 'x' })]).possible).toBe(false)
    expect(outlook('2026-02-01').checks.join()).toContain('could not check your claims')
  })
  it('never states an amount', () => {
    expect(outlook('2026-02-01', []).text).not.toMatch(/KES/)
    expect(outlook('2026-02-01', [], { noticeDays: 14, refundModel: 'NONE' })).toMatchObject({ possible: false })
  })
  it('adds months like the server', () => {
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28')
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28')
    expect(addMonths('2026-01-05', 6)).toBe('2026-07-05')
  })
  it('puts the rule in words', () => {
    expect(refundRule({ noticeDays: 14, refundModel: 'NONE' })).toBe('No refund when you cancel')
    expect(refundRule(PRO_RATA)).toBe(
      'Part refund for unused days. No refund from 6 months after cover starts, or once a claim is submitted',
    )
  })
})

describe('cancelPolicy', () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }))
  it('posts once and returns the cancelled policy', async () => {
    const fetcher = answer(200, { id: 'a b', status: 'CANCELLED', refundAmount: 10 })
    expect((await cancelPolicy(fetcher, 'a b')).refundAmount).toBe(10)
    expect(fetcher.mock.calls).toEqual([['/api/v1/policies/a%20b/cancel', { method: 'POST' }]])
  })
  it('separates certain refusals from lost answers', async () => {
    const error = (fetcher: () => Promise<Response>) => cancelPolicy(fetcher, 'p1').catch((e: DashboardError) => e) as Promise<DashboardError>
    expect(cancelUncertain(await error(answer(503, { code: 'CLAIMS_UNAVAILABLE' })))).toBe(false)
    expect(cancelUncertain(await error(answer(409, { code: 'CONFLICT' })))).toBe(false)
    expect(cancelUncertain(await error(answer(504, null)))).toBe(true)
    expect(cancelUncertain(await error(answer(200, { id: 'p1', status: 'ACTIVE' })))).toBe(true)
    expect(cancelUncertain(await error(() => Promise.reject(new Error('lost'))))).toBe(true)
  })
})

describe('comparison', () => {
  const benefit = (code: string, amount: number | null, children: Benefit[] = []): Benefit => ({
    code, copay: null, requiredDocuments: [], children,
    limit: amount == null ? null : { amount, period: 'PER_YEAR', scope: 'SHARED', maxPerVisit: null, maxCount: null },
  })
  const module = {
    code: 'OUTPATIENT', mandatory: false,
    options: [
      { code: 'A', benefits: benefit('OUTPATIENT', 40, [benefit('CHRONIC', 20, [benefit('MENTAL', null)]), benefit('OPTICAL', 5)]) },
      { code: 'B', benefits: benefit('OUTPATIENT', 80, [benefit('CHRONIC', 20, [benefit('MENTAL', null)])]) },
    ],
  }
  it('round-trips the link, without repeats and up to three plans', () => {
    expect(parseCompare(compareLink(['a/1', 'b']))).toEqual(['a/1', 'b'])
    expect(parseCompare('#/plans/compare/a,a,b,c,d')).toEqual(['a', 'b', 'c'])
    expect(parseCompare('#/plans/compare')).toEqual([])
    expect(parseCompare('#/plans/compare/%')).toEqual([])
    expect(parseCompare('#/plans/plan1')).toBeUndefined()
  })
  it('lists nested benefits, and names the limit they fall under', () => {
    expect(comparisonRows([{ modules: [module] } as unknown as PlanDetail])).toEqual([
      { module: 'OUTPATIENT', benefits: ['CHRONIC', 'MENTAL', 'OPTICAL'] },
    ])
    expect(benefitLevels(module, 'MENTAL', 'KES')).toMatchObject([{ name: 'Every level', value: { within: 'CHRONIC' } }])
  })
  it('keeps levels separate when a nested benefit inherits different co-payments', () => {
    const options = module.options.map((option, i) => ({
      ...option, benefits: { ...option.benefits, copay: { type: 'FIXED', value: 100 + i } },
    }))
    const levels = benefitLevels({ ...module, options }, 'MENTAL', 'KES')
    expect(levels.map((level) => level.value?.benefit.copay?.value)).toEqual([100, 101])
  })
  it('shows which level leaves a benefit out', () => {
    const [low, high] = benefitLevels(module, 'OPTICAL', 'KES')
    expect(low!.name).toMatch(/40/)
    expect(low!.value).toBeTruthy()
    expect(high!.value).toBeUndefined()
  })
})
