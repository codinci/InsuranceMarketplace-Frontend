import { describe, expect, it, vi } from 'vitest'
import {
  createApi,
  DashboardError,
  link,
  parseRoute,
  type Payment,
  type PlanDetail,
  type PolicyDetail,
  type Profile,
  type Quote,
} from './dashboard-data'
import {
  cleanProfile,
  draftErrors,
  draftFromQuote,
  levelText,
  memberTitles,
  newDraft,
  newKey,
  payStage,
  principalMatches,
  profileErrors,
  quoteBlock,
  quoteFailure,
  quoteInput,
  roomFor,
  startWindow,
  type Person,
  type ProfileDraft,
} from './journey'

const DAY = '2026-06-15'
const limit = (amount: number) => ({ amount, period: 'PER_YEAR', scope: 'SHARED', maxPerVisit: null, maxCount: null })
const option = (code: string, amount: number) => ({
  code,
  benefits: { code, limit: limit(amount), copay: null, requiredDocuments: null, children: null },
})
const plan: PlanDetail = {
  id: 'plan1',
  insurerCode: 'BAOBAB',
  insurerName: 'Baobab Cover',
  name: 'Baobab Family',
  currency: 'KES',
  ageBasis: 'AT_START',
  eligibility: {
    coverTypes: ['INDIVIDUAL', 'FAMILY'],
    principalAge: { min: 18, max: 65 },
    spouseAge: { min: 18, max: 65 },
    childAge: { min: 0, max: 18, maxIfStudent: 24 },
    maxChildren: 2,
  },
  modules: [
    { code: 'INPATIENT', mandatory: true, options: [option('IP-150K', 150000)] },
    { code: 'OUTPATIENT', mandatory: false, options: [option('OP-35K', 35000), option('OP-70K', 70000)] },
  ],
  waitingRules: null,
  exclusions: null,
  filingDeadlineDays: null,
  cancellation: null,
}
const profile: Profile = {
  firstName: 'Amina',
  lastName: 'Otieno',
  dateOfBirth: '1990-06-15',
  sex: 'FEMALE',
  nationalIdMasked: '***567',
  phone: '+254700000000',
}
const person = (key: number, relationship: Person['relationship'], over: Partial<Person> = {}): Person => ({
  key,
  relationship,
  dateOfBirth: '2015-01-01',
  sex: 'MALE',
  student: false,
  ...over,
})

describe('profile', () => {
  const draft: ProfileDraft = {
    firstName: ' Amina ',
    lastName: 'Otieno',
    dateOfBirth: '1990-06-15',
    sex: 'FEMALE',
    nationalId: 'a 123-4567',
    phone: '+254 700 000 000',
  }

  it('tidies the ID and phone into the form the server accepts', () => {
    expect(cleanProfile(draft)).toMatchObject({ firstName: 'Amina', nationalId: 'A1234567', phone: '+254700000000' })
    expect(profileErrors(draft, DAY)).toEqual({})
  })

  it('rejects a masked ID, a future birthday and missing answers', () => {
    const errors = profileErrors({ ...draft, firstName: ' ', dateOfBirth: DAY, sex: '', nationalId: '***567', phone: '12' }, DAY)
    expect(Object.keys(errors)).toEqual(['firstName', 'dateOfBirth', 'sex', 'nationalId', 'phone'])
  })
})

describe('quote details', () => {
  it('answers only what the plan leaves no choice about', () => {
    expect(newDraft(plan)).toMatchObject({ coverType: 'INDIVIDUAL', startDate: '', modules: { INPATIENT: 'IP-150K' } })
    const twoLevels = { ...plan, modules: [{ ...plan.modules[1]!, mandatory: true }] }
    expect(newDraft(twoLevels).modules).toEqual({})
    expect(draftErrors(newDraft(twoLevels), twoLevels, profile, DAY)).toHaveProperty('module:OUTPATIENT')
  })

  it('accepts start dates from tomorrow to 60 days ahead', () => {
    expect(startWindow(DAY)).toEqual({ min: '2026-06-16', max: '2026-08-14' })
    const error = (startDate: string) => draftErrors({ ...newDraft(plan), startDate }, plan, profile, DAY).startDate
    expect(error(DAY)).toBeTruthy()
    expect(error('2026-06-16')).toBeUndefined()
    expect(error('2026-08-14')).toBeUndefined()
    expect(error('2026-08-15')).toBeTruthy()
  })

  it('stops adding members at the plan’s limits', () => {
    expect(roomFor(plan, [])).toEqual({ spouse: true, child: true })
    const full = [person(1, 'SPOUSE'), person(2, 'CHILD'), person(3, 'CHILD')]
    expect(roomFor(plan, full)).toEqual({ spouse: false, child: false })
    expect(memberTitles([{ relationship: 'PRINCIPAL' }, ...full])).toEqual(['Main member', 'Spouse', 'Child 1', 'Child 2'])
  })

  it('sends the profile’s main member, and dependants only for a family', () => {
    const draft = {
      ...newDraft(plan),
      startDate: '2026-07-01',
      dependants: [person(1, 'SPOUSE', { student: true }), person(2, 'CHILD', { student: true })],
      modules: { INPATIENT: 'IP-150K', OUTPATIENT: '' },
    }
    const principal = { relationship: 'PRINCIPAL', sex: 'FEMALE', dateOfBirth: '1990-06-15', student: false }
    expect(quoteInput(draft, plan, profile)).toEqual({
      planId: 'plan1',
      coverType: 'INDIVIDUAL',
      startDate: '2026-07-01',
      members: [principal],
      selectedModules: { INPATIENT: 'IP-150K' },
    })
    const family = quoteInput({ ...draft, coverType: 'FAMILY' }, plan, profile)
    expect(family.members.map((member) => member.student)).toEqual([false, false, true])
    expect(draftErrors({ ...draft, coverType: 'FAMILY', dependants: [] }, plan, profile, DAY)).toHaveProperty('members')
  })

  it('puts server problems beside the member they concern, in our own words', () => {
    const { fields, message } = quoteFailure(
      new DashboardError(422, 'NOT_ELIGIBLE', [
        { code: 'AGE_NOT_ELIGIBLE', memberIndex: 1 },
        { code: 'TOO_MANY_CHILDREN' },
        { code: 'constructor' },
      ]),
    )
    expect(fields['member:1:dateOfBirth']).toContain('age on the start date')
    expect(message).toBe('This is more children than the plan covers.')
    expect(quoteFailure(new DashboardError(422, 'START_DATE_OUT_OF_RANGE')).fields.startDate).toBeTruthy()
  })

  it('names a level by its limit and falls back to the code', () => {
    expect(levelText(plan, 'OUTPATIENT', 'OP-70K')).toContain('70,000')
    expect(levelText(undefined, 'OUTPATIENT', 'OP-70K')).toBe('OP-70K')
  })
})

describe('a quote before buying', () => {
  const quote: Quote = {
    id: 'q1',
    planId: 'plan1',
    insurerCode: 'BAOBAB',
    planCode: 'FAMILY',
    coverType: 'FAMILY',
    startDate: '2026-07-01',
    members: [
      { relationship: 'PRINCIPAL', sex: 'FEMALE', dateOfBirth: '1990-06-15', student: false },
      { relationship: 'CHILD', sex: 'MALE', dateOfBirth: '2015-01-01', student: false },
    ],
    selectedModules: { INPATIENT: 'IP-150K' },
    premium: { modules: [], adjustments: [], levies: [], annualPremium: 8400, currency: 'KES' },
    validUntil: '2026-07-15T08:00:00Z',
    status: 'OPEN',
  }
  const now = new Date('2026-06-15T08:00:00Z')

  it.each([
    [{}, now, null],
    [{ status: 'USED' }, now, 'used'],
    [{ status: 'EXPIRED' }, now, 'expired'],
    [{}, new Date('2026-07-15T08:00:00Z'), 'expired'],
    [{ startDate: DAY }, now, 'started'],
  ])('%o at %s is %s', (over, at, block) => expect(quoteBlock({ ...quote, ...over }, DAY, at)).toBe(block))

  it('refills the form and compares the main member with the profile', () => {
    expect(quoteInput(draftFromQuote(quote), plan, null).members).toEqual(quote.members)
    expect(principalMatches(quote.members, profile)).toBe(true)
    expect(principalMatches(quote.members, { ...profile, sex: 'MALE' })).toBe(false)
  })
})

describe('payment', () => {
  it.each([
    ['PENDING_PAYMENT', 'PENDING', 'due'],
    ['PENDING_PAYMENT', 'FAILED', 'due'],
    ['PENDING_PAYMENT', 'SUCCEEDED', 'confirming'],
    ['PENDING_PAYMENT', 'EXPIRED', 'expired'],
    ['PENDING_PAYMENT', 'NEW_STATUS', 'unknown'],
    ['ACTIVE', 'SUCCEEDED', 'active'],
    ['CANCELLED', 'PENDING', 'cancelled'],
    ['EXPIRED', 'PENDING', 'unknown'],
  ])('policy %s with payment %s is %s', (policy, payment, stage) => {
    expect(payStage({ status: policy } as PolicyDetail, { status: payment } as Payment)).toBe(stage)
  })

  it('makes a different key for each attempt, within the server’s limit', () => {
    expect(newKey()).toMatch(/^[0-9a-f]{32}$/)
    expect(newKey()).not.toBe(newKey())
  })

  it('sends the key, and asks for a failure only when told to', async () => {
    const fetcher = vi.fn(async (_path: string, _init?: RequestInit) => new Response('{"status":"SUCCEEDED"}'))
    const api = createApi(fetcher)
    await api.pay('y1', { key: 'k1', decline: false, from: 'PENDING' })
    await api.pay('y1', { key: 'k2', decline: true, from: 'PENDING' })
    const [first, second] = fetcher.mock.calls.map(([, init]) => init!)
    expect(first).toMatchObject({ method: 'POST', headers: { 'Idempotency-Key': 'k1' }, body: undefined })
    expect(second).toMatchObject({ headers: { 'Idempotency-Key': 'k2' }, body: '{"simulate":"FAIL"}' })
  })
})

describe('writes', () => {
  it('sends a failed change once and keeps codes but not server text', async () => {
    const body = { code: 'NOT_ELIGIBLE', detail: 'secret', errors: [{ code: 'AGE_NOT_ELIGIBLE', memberIndex: 0, message: 'secret' }] }
    const fetcher = vi.fn(async () => new Response(JSON.stringify(body), { status: 422 }))
    const error = await createApi(fetcher)
      .createQuote({} as Quote)
      .catch((cause: DashboardError) => cause)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(error).toMatchObject({ code: 'NOT_ELIGIBLE', uncertain: false, issues: [{ memberIndex: 0 }] })
    expect(JSON.stringify(error) + (error as Error).message).not.toContain('secret')
  })

  it.each([
    [0, '', true],
    [502, '', true],
    [503, 'PAYMENT_UNAVAILABLE', false],
    [409, 'QUOTE_NOT_OPEN', false],
    [429, 'RATE_LIMITED', false],
  ])('a %s %s response is uncertain: %s', (status, code, uncertain) =>
    expect(new DashboardError(status, code).uncertain).toBe(uncertain),
  )
})

it('routes each step and falls back safely', () => {
  for (const [hash, route] of [
    [link('plans', 'a', 'quote'), { section: 'plans', id: 'a', action: 'quote' }],
    [link('quotes', 'q'), { section: 'quotes', id: 'q' }],
    [link('policies', 'p', 'pay'), { section: 'policies', id: 'p', action: 'pay' }],
    [link('account', undefined, 'edit'), { section: 'account', action: 'edit' }],
    ['#/quotes', { section: 'plans' }],
    ['#/claims/c/pay', { section: 'claims', id: 'c' }],
  ] as const) {
    expect(parseRoute(hash)).toEqual(route)
  }
})
