import { describe, expect, it, vi } from 'vitest'
import {
  arrivedData,
  copayText,
  coverLine,
  coverProgress,
  createApi,
  formatDate,
  formatTime,
  headline,
  insurerName,
  limitText,
  money,
  premiumState,
  parseRoute,
  paymentLabel,
  phaseOf,
  planName,
  sortPolicies,
  today,
  type Payment,
  type PolicyDetail,
  type PolicySummary,
} from './dashboard-data'

const DAY = '2026-06-15'
const policy = (over: Partial<PolicySummary> = {}): PolicySummary => ({
  id: 'p1',
  policyNumber: 'POL-ACACIA-2026-000001',
  status: 'ACTIVE',
  insurerCode: 'ACACIA',
  planCode: 'PREMIER',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  annualPremium: 25000,
  currency: 'KES',
  ...over,
})
const page = (content: unknown[], totalPages = 1) => ({ content, totalPages })

/** Answers by path, and records what was asked for. */
function server(routes: Record<string, unknown>) {
  return vi.fn(async (path: string) => {
    const reply = path in routes ? routes[path] : 404
    if (reply instanceof Error) throw reply
    if (typeof reply === 'number') return new Response('{"detail":"INTERNAL"}', { status: reply })
    return new Response(JSON.stringify(reply))
  })
}
const POLICIES = '/api/v1/policies?page=0&size=100'
const CLAIMS = '/api/v1/claims?page=0&size=100'
const PAYMENTS = '/api/v1/payments/mine?page=0&size=100'
const OLDER_PAYMENTS = '/api/v1/payments/mine?page=1&size=100'

describe('client', () => {
  it('reads every page and caches the result until cleared', async () => {
    const fetcher = server({
      [POLICIES]: page([policy()], 2),
      '/api/v1/policies?page=1&size=100': page([policy({ id: 'p2' })], 2),
    })
    const api = createApi(fetcher)
    expect((await api.policies()).map((item) => item.id)).toEqual(['p1', 'p2'])
    await api.policies()
    expect(fetcher).toHaveBeenCalledTimes(2)
    api.clear()
    await api.policies()
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('does not cache failures, so a retry can succeed', async () => {
    const routes: Record<string, unknown> = { [POLICIES]: 503 }
    const api = createApi(server(routes))
    await expect(api.policies()).rejects.toThrow('unavailable')
    routes[POLICIES] = page([policy()])
    await expect(api.policies()).resolves.toHaveLength(1)
  })

  it.each([
    [new Error('socket secret'), 'could not reach the service'],
    [404, 'could not find this on your account'],
    [429, 'Too many requests'],
    [{ unexpected: true }, 'unavailable'],
  ])('reports %s in our own words', async (reply, text) => {
    const error = await createApi(server({ [POLICIES]: reply }))
      .policies()
      .catch((cause: Error) => cause)
    expect((error as Error).message).toContain(text)
    expect((error as Error).message).not.toMatch(/secret|INTERNAL/)
  })

  it('reads the whole payment history with one request, in the order the server gives', async () => {
    const fetcher = server({ [PAYMENTS]: page([{ id: 'refund' }, { id: 'payout' }, { id: 'premium' }]) })
    const result = await createApi(fetcher).payments()
    expect(result.items.map((item) => item.id)).toEqual(['refund', 'payout', 'premium'])
    expect(result.partial).toBe(false)
    expect(fetcher.mock.calls).toEqual([[PAYMENTS]])
  })

  it('says when older payments exist, and reads only the next page to show more', async () => {
    const fetcher = server({
      [PAYMENTS]: page([{ id: 'y3' }, { id: 'y2' }], 2),
      // A payment made in between moved y2 to the next page.
      [OLDER_PAYMENTS]: page([{ id: 'y2' }, { id: 'y1' }], 2),
    })
    const api = createApi(fetcher)
    expect(await api.payments()).toMatchObject({ partial: true, items: [{ id: 'y3' }, { id: 'y2' }] })
    fetcher.mockClear()
    const more = await api.payments(2)
    expect(more.items.map((item) => item.id)).toEqual(['y3', 'y2', 'y1'])
    expect(more.partial).toBe(false)
    expect(fetcher.mock.calls).toEqual([[OLDER_PAYMENTS]])
    // Asking for more pages than there are stops at the last one.
    await expect(api.payments(9)).resolves.toMatchObject({ partial: false })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('treats an empty history as complete and a malformed one as a failure', async () => {
    await expect(createApi(server({ [PAYMENTS]: page([], 0) })).payments()).resolves.toEqual({ items: [], partial: false })
    const routes: Record<string, unknown> = { [PAYMENTS]: [] }
    const api = createApi(server(routes))
    await expect(api.payments()).rejects.toThrow('unavailable')
    routes[PAYMENTS] = page([{ id: 'y1' }])
    await expect(api.payments()).resolves.toMatchObject({ items: [{ id: 'y1' }] })
  })

  it.each([
    ['PENDING', 'owed'],
    ['FAILED', 'owed'],
    ['SUCCEEDED', 'received'],
  ])('tells what a %s premium means even when the list is partial', (status, state) => {
    const premium = { id: 'y1', status, referenceType: 'POLICY', referenceId: 'p1' } as Payment
    for (const partial of [true, false]) expect(premiumState({ items: [premium], partial }, 'p1')).toBe(state)
  })

  it('never calls a premium owed when it may be among payments that were not read', () => {
    const refund = { id: 'y2', status: 'SUCCEEDED', referenceType: 'REFUND', referenceId: 'p1' } as Payment
    expect(premiumState(undefined, 'p1')).toBe('unknown')
    expect(premiumState({ items: [refund], partial: true }, 'p1')).toBe('unknown')
    expect(premiumState({ items: [refund], partial: false }, 'p1')).toBe('owed')
  })

  it('reads cover and claims again after a change, and keeps the plans', async () => {
    const fetcher = server({
      [POLICIES]: page([policy()]),
      [CLAIMS]: page([]),
      [PAYMENTS]: page([]),
      '/api/v1/plans/plan1': { id: 'plan1', modules: [] },
    })
    const api = createApi(fetcher)
    const load = () => Promise.all([api.policies(), api.claims(), api.payments(), api.plan('plan1')])
    await load()
    fetcher.mockClear()
    await load()
    expect(fetcher).not.toHaveBeenCalled()
    api.forgetCover()
    api.forgetClaims()
    await load()
    expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual([CLAIMS, PAYMENTS, POLICIES])
  })

  it('forgets the payments alone, every page of them', async () => {
    const fetcher = server({ [POLICIES]: page([policy()]), [PAYMENTS]: page([{ id: 'y2' }], 2), [OLDER_PAYMENTS]: page([{ id: 'y1' }], 2) })
    const api = createApi(fetcher)
    await Promise.all([api.policies(), api.payments(2)])
    fetcher.mockClear()
    api.forgetPayments()
    await Promise.all([api.policies(), api.payments(2)])
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([PAYMENTS, OLDER_PAYMENTS])
  })

  it('reads the plans of every insurer in one list, and still names an insurer that sells none', async () => {
    const insurers = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, code: `INS-${i}`, name: `Insurer ${i}` }))
    const plan = (id: string, insurerCode: string) => ({ id, insurerCode, code: 'STANDARD', name: `Plan ${id}` })
    const fetcher = server({
      '/api/v1/insurers?page=0&size=100': page(insurers),
      '/api/v1/plans?page=0&size=100': page([plan('a', 'INS-0'), plan('b', 'INS-1')], 2),
      '/api/v1/plans?page=1&size=100': page([plan('c', 'INS-1')], 2),
    })
    const catalogue = await createApi(fetcher).catalogue()
    expect(catalogue.plans.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
    expect(fetcher).toHaveBeenCalledTimes(3)
    // Two insurers can use the same plan code.
    expect(planName({ insurerCode: 'INS-1', planCode: 'STANDARD' }, catalogue)).toBe('Plan b')
    expect(insurerName('INS-11', catalogue)).toBe('Insurer 11')
  })

  it('reports a catalogue it could not read in full, and can try again', async () => {
    const routes: Record<string, unknown> = { '/api/v1/insurers?page=0&size=100': page([]), '/api/v1/plans?page=0&size=100': 503 }
    const api = createApi(server(routes))
    await expect(api.catalogue()).rejects.toThrow('unavailable')
    routes['/api/v1/plans?page=0&size=100'] = page([{ id: 'a' }])
    await expect(api.catalogue()).resolves.toMatchObject({ plans: [{ id: 'a' }] })
  })

  it('hands over a read that has arrived without waiting', async () => {
    const api = createApi(server({ [POLICIES]: page([policy()]) }))
    const first = api.policies()
    expect(arrivedData(first)).toBeUndefined()
    await first
    expect(arrivedData(api.policies())?.data).toHaveLength(1)
  })

  it('treats a missing profile as empty, but not a failure', async () => {
    await expect(createApi(server({})).profile()).resolves.toBeNull()
    await expect(createApi(server({ '/api/v1/me/profile': 500 })).profile()).rejects.toThrow()
  })

  it('refuses a document link that is not http', async () => {
    const path = '/api/v1/claims/c1/documents/d1/download-url'
    const open = (url: string) => createApi(server({ [path]: { url } })).documentUrl('c1', 'd1')
    await expect(open('javascript:alert(1)')).rejects.toThrow()
    await expect(open('https://files.example.com/d1')).resolves.toBe('https://files.example.com/d1')
  })
})

describe('policy phases', () => {
  it.each([
    [{}, 'active'],
    [{ endDate: DAY }, 'active'],
    [{ startDate: DAY }, 'active'],
    [{ startDate: '2026-06-16' }, 'upcoming'],
    [{ endDate: '2026-06-14' }, 'ended'],
    [{ status: 'EXPIRED' }, 'ended'],
    [{ status: 'PENDING_PAYMENT' }, 'pending'],
    [{ status: 'CANCELLED' }, 'cancelled'],
    [{ status: 'SOMETHING_NEW' }, 'unknown'],
  ])('%o is %s', (over, phase) => expect(phaseOf(policy(over), DAY)).toBe(phase))

  it('puts cover in force first, then the next to start', () => {
    const sorted = sortPolicies(
      [
        policy({ id: 'old', status: 'EXPIRED' }),
        policy({ id: 'later', startDate: '2026-09-01' }),
        policy({ id: 'soon', startDate: '2026-07-01' }),
        policy({ id: 'now' }),
      ],
      DAY,
    )
    expect(sorted.map((item) => item.id)).toEqual(['now', 'soon', 'later', 'old'])
  })

  it('counts the end date as a covered day', () => {
    expect(coverProgress(policy(), '2026-01-01')).toEqual({ total: 365, day: 1, remaining: 364, fraction: 0 })
    expect(coverProgress(policy(), '2026-12-31')).toMatchObject({ day: 365, remaining: 0 })
    expect(coverProgress(policy(), '2025-12-01')).toMatchObject({ day: 0, fraction: 0 })
    expect(coverProgress(policy(), '2027-03-01')).toMatchObject({ day: 365, remaining: 0, fraction: 1 })
  })

  it('explains cover that continues after a cancellation', () => {
    const line = (over: Partial<PolicyDetail>) =>
      coverLine(policy({ status: 'CANCELLED' }), DAY, over as PolicyDetail)
    expect(line({ cancelEffectiveDate: '2026-07-01' })).toBe('Cancelled. Members stay covered until 30 Jun 2026')
    expect(line({ cancelEffectiveDate: DAY })).toContain('Cover stopped on 15 Jun 2026')
    expect(line({ cancelReason: 'UNPAID' })).toContain('not paid')
    expect(line({})).toBe('This policy was cancelled')
  })

  it('opens with the state of the most relevant policy', () => {
    const title = (...policies: PolicySummary[]) => headline('Amina', policies, DAY).title
    expect(title()).toContain('Welcome')
    expect(title(policy({ status: 'EXPIRED' }), policy())).toContain('covered')
    expect(headline('Amina', [policy({ startDate: '2026-08-01' })], DAY).text).toContain('1 Aug 2026')
    expect(title(policy({ status: 'PENDING_PAYMENT' }))).toContain('Almost')
    expect(title(policy({ status: 'EXPIRED' }))).not.toContain('covered')
  })
})

describe('words', () => {
  it('uses the Nairobi date, not the browser date', () => {
    expect(today(new Date('2026-06-14T21:30:00Z'))).toBe('2026-06-15')
    expect(formatDate('2026-06-14T21:30:00Z')).toBe('15 Jun 2026')
    expect(formatDate('2026-06-14')).toBe('14 Jun 2026')
    expect(formatDate(null)).toBe('Not set')
  })

  it('writes dates and money as the browser would for Kenya', () => {
    const zone = 'Africa/Nairobi'
    const words = (timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' })
    const [utc, local] = [words('UTC'), words(zone)]
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' })
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    // A little over 11 days apart, so months, years, leap days and hours all vary.
    for (let time = Date.UTC(1961, 0, 1); time < Date.UTC(2075, 0, 1); time += 976_543_210) {
      const at = new Date(time)
      const instant = at.toISOString()
      expect(formatDate(instant)).toBe(local.format(at))
      expect(formatDate(instant.slice(0, 10))).toBe(utc.format(at))
      expect(formatTime(instant)).toBe(`${local.format(at)}, ${clock.format(at)}`)
      expect(today(at)).toBe(iso.format(at))
    }
    const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })
    const cents = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    for (let n = 0; n < 4000; n++) {
      const amount = Math.round(1.0071 ** n * 100) / 100
      if (amount > 1e11) break
      expect(money(amount)).toBe('KES\u00a0' + (Number.isInteger(amount) ? whole : cents).format(amount))
    }
    expect(money(1.005)).toBe('KES\u00a01.01')
    expect(money(-2.675)).toBe('\u2212KES\u00a02.68')
    expect(money(-1234.5)).toBe('\u2212KES\u00a01,234.50')
    expect(money(0)).toBe('KES\u00a00')
  })

  it('writes money, limits and co-payments', () => {
    expect(money(12345)).toBe('KES\u00a012,345')
    expect(money(12345.5)).toBe('KES\u00a012,345.50')
    expect(money(0)).toBe('KES\u00a00')
    expect(money(-420)).toBe('−KES\u00a0420')
    const limit = { amount: 50000, period: 'PER_YEAR', scope: 'PER_MEMBER', maxPerVisit: 3000, maxCount: null }
    expect(limitText(limit, 'KES')).toBe('KES\u00a050,000 a year for each member, up to KES\u00a03,000 a visit')
    expect(limitText({ ...limit, maxPerVisit: null, maxCount: 1 }, 'KES')).toBe('KES\u00a050,000 a year for each member, 1 claim a year')
    expect(limitText(null, 'KES')).toBe('')
    expect(copayText({ type: 'PERCENT', value: 0.1 }, 'KES')).toBe('You pay 10%')
  })

  it('separates money owed from money coming in', () => {
    const text = (referenceType: string) => paymentLabel({ status: 'PENDING', referenceType } as Payment).text
    expect(text('POLICY')).toBe('Due')
    expect(text('CLAIM')).toBe('Processing')
    expect(text('REFUND')).toBe('Processing')
  })

  it('names a plan that is no longer on sale from its codes', () => {
    expect(planName(policy(), { insurers: [], plans: [] })).toBe('Acacia Premier')
  })
})

it('parses routes and falls back safely', () => {
  expect(parseRoute('')).toEqual({ section: 'overview' })
  expect(parseRoute('#/claims/c1')).toEqual({ section: 'claims', id: 'c1' })
  expect(parseRoute('#/payments/x')).toEqual({ section: 'payments', id: 'x' })
  expect(parseRoute('#/policies/p1/cancel')).toEqual({ section: 'policies', id: 'p1', action: 'cancel' })
  expect(parseRoute('#/plans/compare/a,b')).toEqual({ section: 'plans', action: 'compare' })
  expect(parseRoute('#/claims/%')).toEqual({ section: 'claims' })
  expect(parseRoute('#/nonsense')).toEqual({ section: 'overview' })
})
