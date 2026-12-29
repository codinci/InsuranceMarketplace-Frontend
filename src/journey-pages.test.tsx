// @vitest-environment happy-dom
import { Storage } from 'happy-dom'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dashboard from './Dashboard'
import { shiftDay, today } from './dashboard-data'
import { asksBeforeReload, pageOf } from './test-pages'
import { CHECK_EVERY_MS, CHECKS } from './pay-page'

const net = vi.hoisted(() => ({ fetch: (_path: string, _init?: RequestInit): Promise<Response> => Promise.reject() }))
vi.mock('./auth', () => ({ authFetch: (path: string, init?: RequestInit) => net.fetch(path, init) }))

const user = { id: 'u1', email: 'amina@example.com', firstName: 'Amina', lastName: 'Otieno', roles: ['CUSTOMER'], insurerId: null }
const START = shiftDay(today(), 10)
const benefit = (code: string, amount: number) => ({
  code,
  limit: { amount, period: 'PER_YEAR', scope: 'PER_MEMBER', maxPerVisit: null, maxCount: null },
  copay: null,
  requiredDocuments: [],
  children: [],
})
const PLAN = {
  id: 'plan1',
  insurerCode: 'ACACIA',
  insurerName: 'Acacia Assurance',
  code: 'STANDARD',
  name: 'Acacia Standard',
  currency: 'KES',
  ageBasis: 'NEXT_BIRTHDAY',
  eligibility: {
    coverTypes: ['INDIVIDUAL', 'FAMILY'],
    principalAge: { min: 18, max: 70 },
    spouseAge: { min: 18, max: 70 },
    childAge: { min: 0, max: 21, maxIfStudent: null },
    maxChildren: 5,
  },
  modules: [
    { code: 'INPATIENT', mandatory: true, options: [{ code: 'IP-200K', benefits: benefit('INPATIENT', 200000) }] },
    { code: 'OUTPATIENT', mandatory: false, options: [{ code: 'OP-40K', benefits: benefit('OUTPATIENT', 40000) }] },
  ],
  waitingRules: [{ code: 'GENERAL_ILLNESS', days: 30 }],
  exclusions: ['Cosmetic treatment'],
  filingDeadlineDays: 90,
  cancellation: { noticeDays: 30 },
}
const PROFILE = {
  firstName: 'Amina',
  lastName: 'Otieno',
  dateOfBirth: '1990-06-15',
  sex: 'FEMALE',
  nationalIdMasked: '***567',
  phone: '+254700000000',
}

type Call = { method: string; path: string; body: any; key: string | null }

/** Keeps the server's rules that matter here: one policy per quote, one charge per payment. */
function backend() {
  const db = {
    calls: [] as Call[],
    profile: null as any,
    quote: null as any,
    policy: null as any,
    payment: null as any,
    attempts: new Map<string, string>(),
    /** Whether a paid policy becomes active by itself. */
    activates: true,
    /** Return a Response, or throw, to replace an answer. Runs after the change with `late`. */
    before: undefined as undefined | ((call: Call) => Response | undefined),
    after: undefined as undefined | ((call: Call) => void),
    writes: (path: string) => db.calls.filter((call) => call.method !== 'GET' && call.path.includes(path)),
  }
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const refuse = (status: number, code: string) => reply({ code, detail: 'SERVER TEXT' }, status)
  const page = (content: unknown[]) => reply(pageOf(content))

  function answer({ method, path, body, key }: Call): Response {
    switch (`${method} ${path.split('?')[0]}`) {
      case 'GET /api/v1/me/profile':
        return db.profile ? reply(db.profile) : refuse(404, 'PROFILE_NOT_FOUND')
      case 'PUT /api/v1/me/profile': {
        const { nationalId, ...rest } = body
        db.profile = { ...rest, nationalIdMasked: '***' + nationalId.slice(-3) }
        return reply(db.profile)
      }
      case 'GET /api/v1/insurers':
        return page([{ id: 'i1', code: 'ACACIA', name: 'Acacia Assurance' }])
      case 'GET /api/v1/plans':
        return page([{ ...PLAN, productName: 'Medical', saleTo: null, modules: [] }])
      case 'GET /api/v1/plans/plan1':
        return reply(PLAN)
      case 'POST /api/v1/quotes':
        db.quote = {
          ...body,
          id: 'q1',
          insurerCode: 'ACACIA',
          planCode: 'STANDARD',
          premium: {
            modules: [{ module: 'INPATIENT', option: 'IP-200K', amount: 12000 }],
            adjustments: [],
            levies: [{ code: 'STAMP_DUTY', amount: 40 }],
            annualPremium: 12040,
            currency: 'KES',
          },
          validUntil: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          status: 'OPEN',
        }
        return reply(db.quote, 201)
      case 'GET /api/v1/quotes/q1':
        return db.quote ? reply(db.quote) : refuse(404, 'QUOTE_NOT_FOUND')
      case 'POST /api/v1/policies':
        if (db.quote.status !== 'OPEN') return refuse(409, 'QUOTE_NOT_OPEN')
        db.quote = { ...db.quote, status: 'USED' }
        db.payment = {
          id: 'y1',
          status: 'PENDING',
          referenceType: 'POLICY',
          referenceId: 'p1',
          referenceNumber: 'POL-1',
          amount: 12040,
          currency: 'KES',
          createdAt: new Date().toISOString(),
        }
        db.policy = {
          id: 'p1',
          policyNumber: 'POL-1',
          status: 'PENDING_PAYMENT',
          paymentId: 'y1',
          insurerCode: 'ACACIA',
          planCode: 'STANDARD',
          coverType: db.quote.coverType,
          startDate: db.quote.startDate,
          endDate: shiftDay(db.quote.startDate, 364),
          premium: db.quote.premium,
          members: body.members.map((member: any, i: number) => ({ ...member, memberNumber: `M-${i}` })),
          termsSnapshot: null,
          cancelEffectiveDate: null,
          cancelReason: null,
          refundAmount: null,
        }
        return reply(db.policy, 201)
      case 'GET /api/v1/policies':
        return page(db.policy ? [{ ...db.policy, annualPremium: 12040, currency: 'KES' }] : [])
      case 'GET /api/v1/policies/p1':
        return db.policy ? reply(db.policy) : refuse(404, 'POLICY_NOT_FOUND')
      case 'GET /api/v1/claims':
        return page([])
      case 'GET /api/v1/payments/mine':
        return page(db.payment ? [db.payment] : [])
      case 'GET /api/v1/payments':
        return reply(db.payment ? [db.payment] : [])
      case 'GET /api/v1/payments/y1':
        return reply(db.payment)
      case 'POST /api/v1/payments/y1/pay': {
        const known = db.attempts.get(key!)
        if (known) return reply({ ...db.payment, status: known })
        if (db.payment.status === 'SUCCEEDED') return refuse(409, 'PAYMENT_ALREADY_PAID')
        const status = body?.simulate === 'FAIL' ? 'FAILED' : 'SUCCEEDED'
        db.attempts.set(key!, status)
        db.payment = { ...db.payment, status }
        if (status === 'SUCCEEDED' && db.activates) db.policy = { ...db.policy, status: 'ACTIVE' }
        return reply(db.payment)
      }
    }
    return refuse(404, 'NOT_FOUND')
  }

  net.fetch = async (path, init) => {
    const headers = new Headers(init?.headers)
    const call: Call = {
      method: init?.method ?? 'GET',
      path,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      key: headers.get('Idempotency-Key'),
    }
    db.calls.push(call)
    const instead = db.before?.(call)
    if (instead) return instead
    const response = answer(call)
    db.after?.(call)
    return response
  }
  return { db, refuse }
}

/** Puts the backend at a bought but unpaid policy. */
async function bought(db: ReturnType<typeof backend>['db']) {
  db.profile = PROFILE
  const member = { relationship: 'PRINCIPAL', sex: 'FEMALE', dateOfBirth: '1990-06-15', student: false }
  await net.fetch('/api/v1/quotes', {
    method: 'POST',
    body: JSON.stringify({
      planId: 'plan1',
      coverType: 'INDIVIDUAL',
      startDate: START,
      members: [member],
      selectedModules: { INPATIENT: 'IP-200K' },
    }),
  })
  if (window.location.hash.includes('quotes')) return
  await net.fetch('/api/v1/policies', {
    method: 'POST',
    body: JSON.stringify({ quoteId: 'q1', members: [{ ...member, firstName: 'Amina', lastName: 'Otieno' }] }),
  })
  db.calls.length = 0
}

const show = (hash: string) => {
  window.history.replaceState(null, '', hash)
  return render(<Dashboard user={user} onLogout={() => {}} />)
}
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const heading = (name: string) => screen.findByRole('heading', { name })
const date = (input: HTMLElement, value: string) => fireEvent.input(input, { target: { value } })

let db: ReturnType<typeof backend>['db']
let refuse: ReturnType<typeof backend>['refuse']
beforeEach(() => {
  // Node 26 can expose unconfigured storage in place of the browser's.
  vi.stubGlobal('localStorage', new Storage())
  vi.stubGlobal('sessionStorage', new Storage())
  ;({ db, refuse } = backend())
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('takes a new customer from a plan to paid family cover', async () => {
  const ui = userEvent.setup()
  show('#/plans/plan1')
  await ui.click((await screen.findAllByRole('link', { name: 'Get a quote' }))[0]!)

  // Unanswered questions are marked, focused and never sent.
  await ui.click(await button('Get my quote'))
  expect(db.writes('/quotes')).toHaveLength(0)
  expect(document.activeElement).toBe(screen.getByLabelText('Cover start date'))

  await ui.click(screen.getByRole('radio', { name: /Family/ }))
  date(screen.getByLabelText('Cover start date'), START)
  const main = within(screen.getByRole('group', { name: 'Main member (you)' }))
  date(main.getByLabelText('Date of birth'), '1990-06-15')
  await ui.click(main.getByRole('radio', { name: 'Female' }))
  await ui.click(screen.getByRole('button', { name: 'Add child' }))
  const child = within(screen.getByRole('group', { name: 'Child' }))
  await waitFor(() => expect(document.activeElement).toBe(child.getByLabelText('Date of birth')))
  date(child.getByLabelText('Date of birth'), '2015-01-01')
  await ui.click(child.getByRole('radio', { name: 'Male' }))
  expect(asksBeforeReload()).toBe(true)
  await ui.dblClick(screen.getByRole('button', { name: 'Get my quote' }))

  // The price is the server's, and a profile is needed before buying.
  await heading('Add your insurance profile')
  expect(window.location.hash).toBe('#/quotes/q1')
  // The answers are on the quote now.
  expect(asksBeforeReload()).toBe(false)
  expect(db.writes('/quotes')).toHaveLength(1)
  expect(screen.getAllByText(/12,040/).length).toBeGreaterThan(1)
  expect(screen.getByText('Price held until')).toBeTruthy()
  expect(db.quote.selectedModules).toEqual({ INPATIENT: 'IP-200K' })
  await ui.type(screen.getByLabelText('National ID or passport number'), 'a1234567')
  await ui.type(screen.getByLabelText('Phone number'), '+254700000000')
  await ui.click(screen.getByRole('button', { name: 'Save profile' }))

  // Nothing is confirmed on the customer's behalf.
  await heading('Confirm everyone’s name')
  for (const box of [...screen.getAllByRole('checkbox'), ...screen.getAllByRole('radio')]) {
    expect((box as HTMLInputElement).checked).toBe(false)
  }
  await ui.click(screen.getByRole('button', { name: 'Buy policy' }))
  expect(db.writes('/policies')).toHaveLength(0)
  const kid = within(screen.getByRole('group', { name: /^Child/ }))
  await ui.type(kid.getByLabelText('First name'), 'Juma')
  await ui.type(kid.getByLabelText('Last name'), 'Otieno')
  expect(asksBeforeReload()).toBe(true)
  await ui.click(screen.getByRole('checkbox', { name: /these names are correct/ }))
  await ui.click(screen.getByRole('radio', { name: 'No' }))
  await ui.click(screen.getByRole('checkbox', { name: /I accept/ }))
  const replaced = vi.spyOn(window.history, 'replaceState')
  await ui.dblClick(screen.getByRole('button', { name: 'Buy policy' }))

  await ui.click(await button(/^Pay KES/))
  // The used quote gave its place in the history to this page.
  expect(replaced).toHaveBeenCalledWith({ at: expect.any(Number) }, '', '#/policies/p1/pay')
  expect(asksBeforeReload()).toBe(false)
  await heading('Payment complete')
  expect(db.writes('/policies')).toHaveLength(1)
  expect(db.writes('/policies')[0]!.body).toEqual({
    quoteId: 'q1',
    members: [
      { relationship: 'PRINCIPAL', sex: 'FEMALE', dateOfBirth: '1990-06-15', student: false, firstName: 'Amina', lastName: 'Otieno' },
      { relationship: 'CHILD', sex: 'MALE', dateOfBirth: '2015-01-01', student: false, firstName: 'Juma', lastName: 'Otieno' },
    ],
    declaration: { preExistingConditions: false, accepted: true },
  })
  expect(db.writes('/pay')).toHaveLength(1)

  // Lists loaded before the purchase are read again.
  await ui.click(screen.getByRole('link', { name: 'Policies' }))
  expect(await screen.findByText('Upcoming')).toBeTruthy()
  expect(localStorage.length + sessionStorage.length).toBe(0)
})

describe('profile', () => {
  it('asks for the full ID again instead of sending the masked one', async () => {
    const ui = userEvent.setup()
    db.profile = PROFILE
    show('#/account')
    await ui.click(await screen.findByRole('link', { name: 'Edit profile' }))
    const id = await screen.findByLabelText('National ID or passport number')
    expect((id as HTMLInputElement).value).toBe('')
    await ui.clear(screen.getByLabelText('Phone number'))
    await ui.type(screen.getByLabelText('Phone number'), '0711111111')
    await ui.click(screen.getByRole('button', { name: 'Save profile' }))
    expect(db.writes('/profile')).toHaveLength(0)
    expect(document.activeElement).toBe(id)
    await ui.type(id, 'B7654321')
    await ui.click(screen.getByRole('button', { name: 'Save profile' }))
    expect(await screen.findByText('0711111111')).toBeTruthy()
    expect(screen.getByText('***321')).toBeTruthy()
  })
})

describe('quote', () => {
  it('lists the choices made so far beside the form', async () => {
    const ui = userEvent.setup()
    show('#/plans/plan1/quote')
    const start = await screen.findByLabelText('Cover start date')
    const choices = screen.getByRole('region', { name: 'Your choices so far' })
    expect(choices.textContent).toContain('StartsNot chosen')
    date(start, START)
    await ui.click(screen.getByRole('radio', { name: /^Family/ }))
    await ui.click(screen.getByRole('button', { name: 'Add spouse' }))
    expect(choices.textContent).not.toContain('StartsNot chosen')
    expect(choices.textContent).toContain('CoverFamily')
    expect(choices.textContent).toMatch(/MembersYou.*, Spouse/)
  })

  it('keeps the answers while other pages are open, and forgets them when asked', async () => {
    const ui = userEvent.setup()
    show('#/plans/plan1/quote')
    await ui.click(await screen.findByRole('radio', { name: /Family/ }))
    await ui.click(screen.getByRole('link', { name: 'Policies' }))
    await ui.click(await screen.findByRole('link', { name: 'Continue' }))
    expect(((await screen.findByRole('radio', { name: /Family/ })) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('group', { name: 'Not saved yet' })).toBeNull()

    await ui.click(screen.getByRole('link', { name: 'Policies' }))
    await ui.click(await button('Discard'))
    await ui.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }))
    expect(screen.queryByRole('group', { name: 'Not saved yet' })).toBeNull()
    expect(asksBeforeReload()).toBe(false)
    act(() => void (window.location.hash = '#/plans/plan1/quote'))
    expect(((await screen.findByRole('radio', { name: /Family/ })) as HTMLInputElement).checked).toBe(false)
  })

  it('keeps the answers and marks the member the insurer refused', async () => {
    const ui = userEvent.setup()
    show('#/plans/plan1/quote')
    date(await screen.findByLabelText('Cover start date'), START)
    date(screen.getByLabelText('Date of birth'), '1940-01-01')
    await ui.click(screen.getByRole('radio', { name: 'Male' }))
    db.before = ({ method }) =>
      method === 'POST'
        ? new Response(
            JSON.stringify({ code: 'NOT_ELIGIBLE', errors: [{ code: 'AGE_NOT_ELIGIBLE', memberIndex: 0, message: 'SERVER TEXT' }] }),
            { status: 422 },
          )
        : undefined
    await ui.click(screen.getByRole('button', { name: 'Get my quote' }))
    const birth = screen.getByLabelText('Date of birth') as HTMLInputElement
    await waitFor(() => expect(birth.getAttribute('aria-invalid')).toBe('true'))
    expect(birth.value).toBe('1940-01-01')
    expect(document.body.textContent).not.toContain('SERVER TEXT')
  })

  it.each([
    ['EXPIRED', 'This quote has expired'],
    ['USED', 'You already bought a policy with this quote'],
  ])('offers no purchase on a quote that is %s', async (status, text) => {
    window.history.replaceState(null, '', '#/quotes/q1')
    await bought(db)
    db.quote.status = status
    show('#/quotes/q1')
    await screen.findByText(text)
    expect(screen.queryByRole('button', { name: 'Buy policy' })).toBeNull()
  })

  async function fillPurchase(ui: ReturnType<typeof userEvent.setup>) {
    window.history.replaceState(null, '', '#/quotes/q1')
    await bought(db)
    db.calls.length = 0
    show('#/quotes/q1')
    await ui.click(await screen.findByRole('checkbox', { name: /this name is correct/ }))
    await ui.click(screen.getByRole('radio', { name: 'Yes' }))
    await ui.click(screen.getByRole('checkbox', { name: /I accept/ }))
  }

  it('finds out what happened when a purchase gets no answer', async () => {
    const ui = userEvent.setup()
    await fillPurchase(ui)
    db.after = ({ method }) => {
      if (method === 'POST') throw new Error('connection lost')
    }
    await ui.click(screen.getByRole('button', { name: 'Buy policy' }))
    await screen.findByText('You already bought a policy with this quote')
    expect(db.writes('/policies')).toHaveLength(1)
  })

  it('keeps the form when payments are down, because nothing was bought', async () => {
    const ui = userEvent.setup()
    await fillPurchase(ui)
    db.before = ({ method }) => (method === 'POST' ? refuse(503, 'PAYMENT_UNAVAILABLE') : undefined)
    await ui.click(screen.getByRole('button', { name: 'Buy policy' }))
    await screen.findByText(/no policy was created/)
    expect((screen.getByRole('radio', { name: 'Yes' }) as HTMLInputElement).checked).toBe(true)
    expect(db.writes('/policies')).toHaveLength(1)
  })

  it('stops a purchase that the profile no longer matches', async () => {
    window.history.replaceState(null, '', '#/quotes/q1')
    await bought(db)
    db.profile = { ...PROFILE, dateOfBirth: '1991-01-01' }
    show('#/quotes/q1')
    await screen.findByText('This quote does not match your profile')
    expect(screen.queryByRole('button', { name: 'Buy policy' })).toBeNull()
  })
})

describe('payment', () => {
  it('resumes from a pending policy, shows a decline, then pays with a new key', async () => {
    const ui = userEvent.setup()
    await bought(db)
    show('#/policies/p1')
    await ui.click(await screen.findByRole('link', { name: 'Pay premium' }))
    await ui.click(await screen.findByRole('checkbox', { name: 'Make this test payment fail' }))
    await ui.click(await button(/^Pay KES/))
    await heading('Payment declined')
    await ui.click(screen.getByRole('checkbox', { name: 'Make this test payment fail' }))
    await ui.click(await button(/^Try again/))
    await heading('Payment complete')
    const [first, second] = db.writes('/pay')
    expect(first!.body).toEqual({ simulate: 'FAIL' })
    expect(second!.body).toBeUndefined()
    expect(second!.key).not.toBe(first!.key)
  })

  it('repeats an unconfirmed payment with the same key, even after leaving the page', async () => {
    const ui = userEvent.setup()
    await bought(db)
    show('#/policies/p1/pay')
    db.before = ({ method }) => {
      if (method === 'POST') throw new Error('connection lost')
      return undefined
    }
    await ui.click(await button(/^Pay KES/))
    await heading('We could not confirm your payment')
    expect(db.writes('/pay')).toHaveLength(1)

    await ui.click(screen.getByRole('link', { name: 'Payments' }))
    await heading('Payments')
    db.before = undefined
    act(() => void (window.location.hash = '#/policies/p1/pay'))
    await ui.click(await button('Repeat the same payment'))
    await heading('Payment complete')
    const [first, second] = db.writes('/pay')
    expect(second!.key).toBe(first!.key)
  })

  it('believes the records when the answer to a payment was lost', async () => {
    const ui = userEvent.setup()
    await bought(db)
    show('#/policies/p1/pay')
    db.after = ({ method }) => {
      if (method === 'POST') throw new Error('connection lost')
    }
    await ui.click(await button(/^Pay KES/))
    await heading('Payment complete')
    expect(db.writes('/pay')).toHaveLength(1)
  })

  it('does not call a paid policy active until it is, and never asks for the money twice', async () => {
    await bought(db)
    db.activates = false
    db.payment.status = 'SUCCEEDED'
    vi.useFakeTimers()
    show('#/policies/p1/pay')
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(screen.getByRole('heading', { name: 'Payment received' })).toBeTruthy()
    expect(screen.queryByText('Payment complete')).toBeNull()
    expect(screen.queryByRole('button', { name: /Pay|Try again/ })).toBeNull()

    for (let i = 0; i < CHECKS; i++) await act(() => vi.advanceTimersByTimeAsync(CHECK_EVERY_MS))
    expect(screen.getByText(/longer than usual/)).toBeTruthy()
    const settled = db.calls.length
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(db.calls).toHaveLength(settled)

    db.policy.status = 'ACTIVE'
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(screen.getByRole('heading', { name: 'Payment complete' })).toBeTruthy()
  })

  it('takes no payment for a policy cancelled as unpaid', async () => {
    await bought(db)
    Object.assign(db.policy, { status: 'CANCELLED', cancelReason: 'UNPAID' })
    show('#/policies/p1/pay')
    await heading('This policy was cancelled')
    expect(screen.queryByRole('button', { name: /Pay/ })).toBeNull()
  })
})
