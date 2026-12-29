import { afterEach, describe, expect, it, vi } from 'vitest'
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
  type Api,
  type Catalogue,
  type Payment,
  type Plan,
  type PolicyDetail,
  type PolicySummary,
} from './dashboard-data'
import { MOST_PAGES } from './paging'
import { pageOf } from './test-pages'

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
const paid = (id: string) => ({ id, status: 'SUCCEEDED', referenceType: 'CLAIM', referenceId: 'c-' + id, amount: 100, currency: 'KES' })
const plan = (id: string, insurerCode = 'ACACIA') => ({ id, insurerCode, code: 'STANDARD', name: `Plan ${id}`, modules: [] })

/** Every plan and insurer there is. No page waits for all of this. */
async function wholeMarket(api: Api): Promise<Catalogue> {
  let plans: Plan[] = []
  const [insurers] = await Promise.all([api.insurers(), api.followPlans(undefined, Infinity, ({ items }) => (plans = items))])
  return { insurers, plans }
}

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
      [POLICIES]: pageOf([policy()], { size: 1, total: 2 }),
      '/api/v1/policies?page=1&size=100': pageOf([policy({ id: 'p2' })], { page: 1, size: 1 }),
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
    routes[POLICIES] = pageOf([policy()])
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
    const fetcher = server({ [PAYMENTS]: pageOf(['refund', 'payout', 'premium'].map(paid)) })
    const result = await createApi(fetcher).payments()
    expect(result.items.map((item) => item.id)).toEqual(['refund', 'payout', 'premium'])
    expect(result.partial).toBe(false)
    expect(fetcher.mock.calls).toEqual([[PAYMENTS]])
  })

  it('says when older payments exist, and reads only the next page to show more', async () => {
    const fetcher = server({
      [PAYMENTS]: pageOf([paid('y3'), paid('y2')], { size: 2, total: 3 }),
      // A payment made in between moved y2 to the next page.
      [OLDER_PAYMENTS]: pageOf([paid('y2'), paid('y1')], { page: 1, size: 2 }),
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
    await expect(createApi(server({ [PAYMENTS]: pageOf([]) })).payments()).resolves.toEqual({ items: [], partial: false })
    const routes: Record<string, unknown> = { [PAYMENTS]: [] }
    const api = createApi(server(routes))
    await expect(api.payments()).rejects.toThrow('unavailable')
    routes[PAYMENTS] = pageOf([paid('y1')])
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

  it.each(['EXPIRED', 'SOMETHING_NEW'])('does not ask for a premium that is %s', (status) => {
    const premium = { id: 'y1', status, referenceType: 'POLICY', referenceId: 'p1' } as Payment
    expect(premiumState({ items: [premium], partial: false }, 'p1')).toBe('unknown')
  })

  it('reads cover and claims again after a change, and keeps the plans', async () => {
    const fetcher = server({
      [POLICIES]: pageOf([policy()]),
      [CLAIMS]: pageOf([]),
      [PAYMENTS]: pageOf([]),
      '/api/v1/plans/plan1': plan('plan1'),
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
    const fetcher = server({
      [POLICIES]: pageOf([policy()]),
      [PAYMENTS]: pageOf([paid('y2')], { size: 1, total: 2 }),
      [OLDER_PAYMENTS]: pageOf([paid('y1')], { page: 1, size: 1 }),
    })
    const api = createApi(fetcher)
    await Promise.all([api.policies(), api.payments(2)])
    fetcher.mockClear()
    api.forgetPayments()
    await Promise.all([api.policies(), api.payments(2)])
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([PAYMENTS, OLDER_PAYMENTS])
  })

  it('reads the plans of every insurer in one list, and still names an insurer that sells none', async () => {
    const insurers = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, code: `INS-${i}`, name: `Insurer ${i}` }))
    const fetcher = server({
      '/api/v1/insurers?page=0&size=100': pageOf(insurers),
      '/api/v1/plans?page=0&size=100': pageOf([plan('a', 'INS-0'), plan('b', 'INS-1')], { size: 2, total: 3 }),
      '/api/v1/plans?page=1&size=100': pageOf([plan('c', 'INS-1')], { page: 1, size: 2 }),
    })
    const catalogue = await wholeMarket(createApi(fetcher))
    expect(catalogue.plans.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
    expect(fetcher).toHaveBeenCalledTimes(3)
    // Two insurers can use the same plan code.
    expect(planName({ insurerCode: 'INS-1', planCode: 'STANDARD' }, catalogue)).toBe('Plan b')
    expect(insurerName('INS-11', catalogue)).toBe('Insurer 11')
  })

  describe('names for policies', () => {
    const INSURERS = '/api/v1/insurers?page=0&size=100'
    const of = (code: string) => `/api/v1/insurers/${code}/plans?page=0&size=100`
    const insurer = (code: string) => ({ id: code, code, name: `Insurer ${code}` })
    const every = '/api/v1/plans?page=0&size=100'

    it('come from the lists of their own insurers, each read once', async () => {
      const fetcher = server({ [INSURERS]: pageOf([insurer('A')]), [of('A')]: pageOf([plan('a', 'A')]), [of('GONE')]: 404 })
      const api = createApi(fetcher)
      const names = await api.names(['GONE', 'A', 'A'])
      expect(planName({ insurerCode: 'A', planCode: 'STANDARD' }, names)).toBe('Plan a')
      expect(planName({ insurerCode: 'GONE', planCode: 'LITE' }, names)).toBe('Gone Lite')
      await api.names(['A', 'GONE'])
      await api.names(['A'])
      // The insurer that is gone is not in the last one. The others were here already.
      expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual([of('A'), of('GONE'), INSURERS].sort())
    })

    it('come from the whole list when it is here already, or when there are many insurers', async () => {
      const codes = ['A', 'B', 'C', 'D', 'E']
      const fetcher = server({ [INSURERS]: pageOf(codes.map(insurer)), [every]: pageOf(codes.map((code) => plan(code, code))) })
      const api = createApi(fetcher)
      expect((await api.names(codes)).plans).toHaveLength(5)
      expect(planName({ insurerCode: 'A', planCode: 'STANDARD' }, await api.names(['A']))).toBe('Plan A')
      expect(fetcher).toHaveBeenCalledTimes(2)
    })

    it('are tried again after a failure', async () => {
      const routes: Record<string, unknown> = { [INSURERS]: pageOf([insurer('A')]), [of('A')]: 503 }
      const api = createApi(server(routes))
      await expect(api.names(['A'])).rejects.toThrow('unavailable')
      routes[of('A')] = pageOf([plan('a', 'A')])
      await expect(api.names(['A'])).resolves.toMatchObject({ plans: [{ id: 'a' }] })
    })
  })

  it('reports a catalogue it could not read in full, and can try again', async () => {
    const routes: Record<string, unknown> = { '/api/v1/insurers?page=0&size=100': pageOf([]), '/api/v1/plans?page=0&size=100': 503 }
    const api = createApi(server(routes))
    await expect(wholeMarket(api)).rejects.toThrow('unavailable')
    routes['/api/v1/plans?page=0&size=100'] = pageOf([plan('a')])
    await expect(wholeMarket(api)).resolves.toMatchObject({ plans: [{ id: 'a' }] })
  })

  it('hands over a read that has arrived without waiting', async () => {
    const api = createApi(server({ [POLICIES]: pageOf([policy()]) }))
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

describe('lists that do not add up', () => {
  const full = (page: number, total: number) =>
    pageOf(Array.from({ length: Math.min(100, total - page * 100) }, (_, i) => paid(`y${page * 100 + i}`)), { page, total })
  const whole = full(0, 250)
  const without = (name: string) => Object.fromEntries(Object.entries(whole).filter(([key]) => key !== name))

  it.each([
    ['no page count', without('totalPages')],
    ['no record count', without('totalElements')],
    ['no page number', without('page')],
    ['no page size', without('size')],
    ['a negative page count', { ...whole, totalPages: -1 }],
    ['a fractional page count', { ...whole, totalPages: 2.5 }],
    ['a page count in text', { ...whole, totalPages: '3' }],
    ['a page count without an end', { ...whole, totalPages: 1e999 }],
    ['a page size of nothing', { ...whole, size: 0, totalPages: 0 }],
    ['fewer pages than its records need', { ...whole, totalPages: 1 }],
    ['more pages than its records need', { ...whole, totalPages: 9 }],
    ['another page than the one asked for', { ...whole, page: 1 }],
    ['a short page with more to come', { ...whole, content: whole.content.slice(1) }],
    ['an empty list that counts records', { ...pageOf([]), totalElements: 1, totalPages: 1 }],
    ['a record that is nothing', pageOf([null])],
    ['a payment without a status', pageOf([{ ...paid('y1'), status: undefined }])],
    ['a payment without an amount', pageOf([{ ...paid('y1'), amount: null }])],
  ])('refuses %s after one request, says nothing about money, and can try again', async (_what, reply) => {
    const routes: Record<string, unknown> = { [PAYMENTS]: reply }
    const fetcher = server(routes)
    const api = createApi(fetcher)
    const error = await api.payments().catch((cause: Error) => cause)
    expect((error as Error).message).toContain('unavailable')
    expect(fetcher).toHaveBeenCalledTimes(1)
    // The page then has no payments to go by.
    expect(premiumState(undefined, 'p1')).toBe('unknown')
    routes[PAYMENTS] = pageOf([paid('y1')])
    await expect(api.payments()).resolves.toMatchObject({ items: [{ id: 'y1' }], partial: false })
  })

  it('stops when the server sends an earlier page again, and starts over on a retry', async () => {
    let broken = true
    const fetcher = vi.fn(async (path: string) => {
      const page = Number(/page=(\d+)/.exec(path)![1])
      return new Response(JSON.stringify(broken ? { ...full(0, 250), page } : full(page, 250)))
    })
    const api = createApi(fetcher)
    await expect(api.payments(3)).rejects.toThrow('unavailable')
    expect(fetcher).toHaveBeenCalledTimes(2)
    broken = false
    await expect(api.payments(3)).resolves.toMatchObject({ partial: false })
    expect(fetcher).toHaveBeenCalledTimes(5)
  })

  it('refuses a list that is too long after its first page', async () => {
    const total = MOST_PAGES * 100 + 1
    const claims = Array.from({ length: 100 }, (_, i) => ({ id: `c${i}`, policyId: 'p1', status: 'PAID', benefitCode: 'X' }))
    const fetcher = server({ [CLAIMS]: pageOf(claims, { total }) })
    await expect(createApi(fetcher).claims()).rejects.toThrow('unavailable')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('never reads more than the allowed pages, although the list keeps growing', async () => {
    const fetcher = vi.fn(async (path: string) => {
      const page = Number(/page=(\d+)/.exec(path)![1])
      const { content, ...rest } = full(page, (page + 2) * 100)
      const claims = content.map((entry) => ({ ...(entry as object), policyId: 'p1', benefitCode: 'X' }))
      return new Response(JSON.stringify({ ...rest, content: claims }))
    })
    await expect(createApi(fetcher).claims()).rejects.toThrow('unavailable')
    expect(fetcher).toHaveBeenCalledTimes(MOST_PAGES)
  })

  it('accepts a list that got shorter while it was read', async () => {
    const fetcher = server({
      [PAYMENTS]: full(0, 101),
      [OLDER_PAYMENTS]: { ...pageOf([], { page: 1 }), totalElements: 100, totalPages: 1 },
    })
    await expect(createApi(fetcher).payments(2)).resolves.toMatchObject({ partial: false })
  })

  it('goes on where a page timed out, without reading the ones before it again', async () => {
    const routes: Record<string, unknown> = {
      [PAYMENTS]: full(0, 250),
      [OLDER_PAYMENTS]: new DOMException('The operation timed out.', 'TimeoutError'),
      '/api/v1/payments/mine?page=2&size=100': full(2, 250),
    }
    const fetcher = server(routes)
    const api = createApi(fetcher)
    await expect(api.payments(3)).rejects.toThrow('could not reach the service')
    routes[OLDER_PAYMENTS] = full(1, 250)
    expect((await api.payments(3)).items).toHaveLength(250)
    expect(fetcher.mock.calls.map(([path]) => /page=(\d)/.exec(path)![1])).toEqual(['0', '1', '1', '2'])
  })

  it.each([
    ['an object', { content: [] }],
    ['nothing', null],
    ['a payment without a status', [{ ...paid('y1'), status: 7 }]],
  ])('refuses %s in place of the payments of a policy', async (_what, reply) => {
    const api = createApi(server({ '/api/v1/payments?referenceId=p1': reply }))
    await expect(api.paymentsFor('p1')).rejects.toThrow('unavailable')
  })

  it('refuses a policy, a quote and a payment without what their pages need', async () => {
    const api = createApi(
      server({ '/api/v1/policies/p1': { id: 'p1' }, '/api/v1/quotes/q1': { id: 'q1' }, '/api/v1/payments/y1': { id: 'y1' } }),
    )
    for (const read of [api.policy('p1'), api.policyNow('p1'), api.quote('q1'), api.paymentNow('y1')]) {
      await expect(read).rejects.toMatchObject({ status: 502 })
    }
  })
})

describe('a catalogue of any length', () => {
  const market = (count: number) => Array.from({ length: count }, (_, i) => plan(`a${i}`, `INS-${i % 7}`))
  /** Serves the plans as they are at that moment. */
  const seller = (plans: () => Plan[], meddle: (page: number) => Response | void = () => {}) =>
    vi.fn(async (path: string, _init?: RequestInit) => {
      const [, code, n] = /^\/api\/v1\/(?:insurers\/([^/]+)\/)?plans\?page=(\d+)/.exec(path)!
      const page = Number(n)
      const instead = meddle(page)
      const own = plans().filter((entry) => !code || entry.insurerCode === code)
      return instead ?? new Response(JSON.stringify(pageOf(own.slice(page * 100, page * 100 + 100), { page, total: own.length })))
    })
  const asked = (fetcher: ReturnType<typeof seller>) => fetcher.mock.calls.map(([path]) => path.replace('/api/v1/', '').replace('&size=100', ''))
  /** What was handed over after each page: how many plans, of how many, and whether that is all. */
  async function follow(api: Api, enough: number, insurer?: string, signal?: AbortSignal) {
    const steps: [number, number, boolean][] = []
    await api.followPlans(insurer, enough, ({ items, total, whole }) => steps.push([items.length, total, whole]), signal)
    return steps
  }
  const busy = () => new Response('{}', { status: 429 })
  afterEach(() => void vi.useRealTimers())

  it('hands over the first page and reads no further until more is needed', async () => {
    const plans = market(500) as unknown as Plan[]
    const fetcher = seller(() => plans)
    const api = createApi(fetcher)
    expect(await follow(api, 50)).toEqual([[100, 500, false]])
    expect(await follow(api, 150)).toEqual([[100, 500, false], [200, 500, false]])
    expect((await follow(api, Infinity)).at(-1)).toEqual([500, 500, true])
    expect(asked(fetcher)).toEqual([0, 1, 2, 3, 4].map((n) => `plans?page=${n}`))
    // Every plan is here, so the list of one insurer needs no request.
    expect(await follow(api, 50, 'INS-3')).toEqual([[71, 71, true]])
    expect(fetcher).toHaveBeenCalledTimes(5)
  })

  it('reads more pages than other lists may have, at a pace that leaves the gateway room', async () => {
    vi.useFakeTimers()
    const plans = market(MOST_PAGES * 300) as unknown as Plan[]
    const fetcher = seller(() => plans)
    const reading = follow(createApi(fetcher), Infinity)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledTimes(50)
    await vi.advanceTimersByTimeAsync(3000)
    expect(fetcher).toHaveBeenCalledTimes(53)
    await vi.advanceTimersByTimeAsync(7000)
    expect((await reading).at(-1)).toEqual([6000, 6000, true])
    expect(fetcher).toHaveBeenCalledTimes(60)
  })

  it('waits when the gateway has had too many requests, and gives up after a while', async () => {
    vi.useFakeTimers()
    let refusals = 2
    const plans = market(300) as unknown as Plan[]
    const fetcher = seller(() => plans, (page) => (page === 1 && refusals-- > 0 ? busy() : undefined))
    const api = createApi(fetcher)
    const reading = follow(api, Infinity)
    await vi.advanceTimersByTimeAsync(3000)
    expect((await reading).at(-1)).toEqual([300, 300, true])
    expect(asked(fetcher)).toEqual([0, 1, 1, 1, 2].map((n) => `plans?page=${n}`))
    api.clear()
    refusals = Infinity
    const failing = follow(api, Infinity).catch((error: Error) => error.message)
    await vi.advanceTimersByTimeAsync(7000)
    expect(await failing).toContain('Too many requests')
  })

  it('stops when the customer leaves while it waits to try again', async () => {
    vi.useFakeTimers()
    const plans = market(300) as unknown as Plan[]
    const fetcher = seller(() => plans, (page) => (page === 1 ? busy() : undefined))
    const page = new AbortController()
    const reading = follow(createApi(fetcher), Infinity, undefined, page.signal).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(500)
    expect(fetcher).toHaveBeenCalledTimes(2)
    page.abort()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await reading).toMatchObject({ name: 'AbortError' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  const added = plan('new') as unknown as Plan
  it.each<[string, (plans: Plan[]) => Plan[]]>([
    // The plans after it move up by one, so the one that was first on page two would never be seen.
    ['a plan is taken off sale', (plans) => plans.slice(1)],
    ['a plan is added', (plans) => [added, ...plans]],
    // The totals say nothing about this one. A plan that comes twice does.
    ['one is added and the last is taken off', (plans) => [added, ...plans.slice(0, -1)]],
  ])('starts over when %s meanwhile, and misses nothing', async (_what, change) => {
    let plans = market(250) as unknown as Plan[]
    let changed = false
    const fetcher = seller(() => plans, (page) => {
      if (page !== 1 || changed) return
      changed = true
      plans = change(plans)
    })
    let items: Plan[] = []
    const sizes: number[] = []
    await createApi(fetcher).followPlans(undefined, Infinity, (soFar) => {
      items = soFar.items
      sizes.push(items.length)
    })
    expect(items.map(({ id }) => id)).toEqual(plans.map(({ id }) => id))
    // What was on screen never got shorter meanwhile.
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b))
  })

  it('gives up on a list that changes every time, instead of calling it whole', async () => {
    let round = 0
    const fetcher = seller(() => market(250 + round) as unknown as Plan[], (page) => void (page === 1 && round++))
    const steps: boolean[] = []
    await expect(createApi(fetcher).followPlans(undefined, Infinity, ({ whole }) => steps.push(whole))).rejects.toThrow('unavailable')
    expect(steps).not.toContain(true)
    expect(fetcher).toHaveBeenCalledTimes(6)
  })

  it('goes on after a failed page, and asks for that one alone', async () => {
    let down = true
    const plans = market(300) as unknown as Plan[]
    const fetcher = seller(() => plans, (page) => (page === 1 && down ? new Response('{}', { status: 503 }) : undefined))
    const api = createApi(fetcher)
    await expect(follow(api, Infinity)).rejects.toThrow('unavailable')
    down = false
    expect((await follow(api, Infinity)).at(-1)).toEqual([300, 300, true])
    expect(asked(fetcher)).toEqual([0, 1, 1, 2].map((n) => `plans?page=${n}`))
  })

  it('names the policies of many insurers from their own lists when the list of every plan is longer', async () => {
    const codes = Array.from({ length: 6 }, (_, i) => `INS-${i}`)
    const plans = market(5000) as unknown as Plan[]
    const lists = seller(() => plans)
    const names = await createApi(async (path) =>
      path.startsWith('/api/v1/insurers?') ? new Response(JSON.stringify(pageOf([]))) : lists(path),
    ).names(codes)
    expect(names.plans).toHaveLength(plans.filter(({ insurerCode }) => codes.includes(insurerCode)).length)
    // The first page of all fifty, and no other.
    expect(asked(lists).filter((path) => path.startsWith('plans'))).toEqual(['plans?page=0'])
  })
})

describe('leaving while records load', () => {
  /** Holds each answer until it is released, and ends a request whose signal says so. */
  function slow(answers: (path: string) => unknown) {
    const waiting: { path: string; signal?: AbortSignal; release: () => void }[] = []
    const fetcher = vi.fn(
      (path: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const signal = init?.signal ?? undefined
          signal?.addEventListener('abort', () => reject(signal.reason))
          waiting.push({ path, signal, release: () => resolve(new Response(JSON.stringify(answers(path)))) })
        }),
    )
    return { fetcher, waiting }
  }
  const claim = (id: number) => ({ id: `c${id}`, policyId: 'p1', status: 'PAID', benefitCode: 'X' })
  const claims = (path: string) => {
    const page = Number(/page=(\d+)/.exec(path)![1])
    return pageOf(Array.from({ length: 100 }, (_, i) => claim(page * 100 + i)), { page, total: 500 })
  }
  const soon = () => new Promise((resolve) => setTimeout(resolve, 5))

  it('does not start a request for a page that has already been left', async () => {
    const { fetcher } = slow(claims)
    const api = createApi(fetcher)
    const controller = new AbortController()
    controller.abort()
    await expect(api.claims(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('ends the request and asks for no further page', async () => {
    const { fetcher, waiting } = slow(claims)
    const api = createApi(fetcher)
    const page = new AbortController()
    const read = api.claims(page.signal).catch((error: Error) => error)
    waiting[0]!.release()
    await soon()
    expect(waiting).toHaveLength(2)
    page.abort()
    // Cancellation passes through both the list and page caches on separate event-loop turns.
    expect(await read).toBeInstanceOf(Error)
    expect(waiting[1]!.signal!.aborted).toBe(true)
    expect(fetcher).toHaveBeenCalledTimes(2)
    // Coming back goes on from the page that had arrived.
    void api.claims().catch(() => {})
    await soon()
    expect(waiting.map(({ path }) => /page=(\d)/.exec(path)![1])).toEqual(['0', '1', '1'])
  })

  it('keeps a read that the next page asks for as well', async () => {
    const { fetcher, waiting } = slow(() => pageOf([policy()]))
    const api = createApi(fetcher)
    const [first, second] = [new AbortController(), new AbortController()]
    const read = api.policies(first.signal)
    first.abort()
    expect(api.policies(second.signal)).toBe(read)
    await soon()
    expect(waiting[0]!.signal!.aborted).toBe(false)
    waiting[0]!.release()
    await expect(read).resolves.toHaveLength(1)
    // Leaving after it has arrived takes nothing away.
    second.abort()
    await soon()
    await api.policies()
    expect(fetcher).toHaveBeenCalledTimes(1)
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
