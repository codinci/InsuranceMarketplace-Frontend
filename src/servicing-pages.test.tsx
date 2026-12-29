// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApi, DashboardError, shiftDay, today, type Benefit, type Claim, type Payment, type PlanDetail, type PolicyDetail } from './dashboard-data'
import { CoverPart, Tabs, type Resource } from './dashboard-parts'
import { CancelEntry } from './dashboard-views'
import { CancelPage } from './servicing-cancel'
import { ComparePage } from './servicing-compare'
import { PaymentDetailPage } from './servicing-payment'
import { pageOf } from './test-pages'

afterEach(cleanup)
const ready = <T,>(data: T): Resource<T> => ({ state: 'ready', data })
const DAY = today()
const LOST = new DashboardError(0)

const POLICY = {
  id: 'p1', policyNumber: 'POL-1', status: 'ACTIVE', paymentId: 'y1', insurerCode: 'ACACIA', planCode: 'STANDARD', coverType: 'INDIVIDUAL',
  startDate: shiftDay(DAY, -10), endDate: shiftDay(DAY, 354),
  premium: { modules: [], adjustments: [], levies: [], annualPremium: 12000, currency: 'KES' },
  members: [{ memberNumber: 'M-1', relationship: 'PRINCIPAL', firstName: 'Amina', lastName: 'Otieno', dateOfBirth: null }],
  termsSnapshot: {
    currency: 'KES', modules: [], waitingRules: [], exclusions: [], filingDeadlineDays: 90,
    cancellation: { noticeDays: 30, refundModel: 'PRO_RATA', noRefundAfterMonths: 6, noRefundIfClaims: true },
  },
  cancelEffectiveDate: null, cancelReason: null, refundAmount: null,
} as PolicyDetail
const CANCELLED: PolicyDetail = {
  ...POLICY, status: 'CANCELLED', cancelReason: 'CUSTOMER', cancelEffectiveDate: shiftDay(DAY, 30), refundAmount: 10684.93,
}
const PREMIUM: Payment = {
  id: 'y1', status: 'SUCCEEDED', referenceType: 'POLICY', referenceId: 'p1', referenceNumber: 'POL-1', amount: 12000, currency: 'KES', createdAt: '2026-01-01T08:00:00Z',
}
const REFUND: Payment = { ...PREMIUM, id: 'y2', referenceType: 'REFUND', amount: 500 }

const noNames = async () => ({ insurers: [], plans: [] })

describe('payment detail', () => {
  const show = (payment: object, { partial = false, status = 'ACTIVE', unresolved = false } = {}) =>
    render(
      <PaymentDetailPage
        paymentId="y1"
        api={{
          paymentsFor: async () => ({ items: [PREMIUM, REFUND], partial }),
          paymentNow: async () => payment as Payment,
          policy: async () => ({ ...POLICY, status }),
          claim: () => Promise.reject(new DashboardError(404)),
          names: noNames,
          unresolved: new Map(unresolved ? [['y1', { key: 'k', decline: false, from: 'PENDING' }]] : []),
        }}
      />,
    )
  it('shows the reference and links a premium to its policy and refund', async () => {
    show({ ...PREMIUM, providerRef: 'MOCK-9' })
    expect(await screen.findByText('MOCK-9')).toBeTruthy()
    expect((await screen.findByRole('link', { name: 'Acacia Standard' })).getAttribute('href')).toBe('#/policies/p1')
    expect((await screen.findByRole('link', { name: /Premium refund/ })).getAttribute('href')).toBe('#/payments/y2')
    expect(screen.queryByRole('link', { name: /Pay premium/ })).toBeNull()
    expect(screen.queryByText(/history is incomplete/)).toBeNull()
  })
  it('keeps the way back to an owed premium, and marks partial history', async () => {
    show({ ...PREMIUM, status: 'PENDING' }, { partial: true, status: 'PENDING_PAYMENT' })
    expect((await screen.findByRole('link', { name: /Pay premium/ })).getAttribute('href')).toBe('#/policies/p1/pay')
    expect(await screen.findByText(/history is incomplete/)).toBeTruthy()
  })
  it('sends an unconfirmed attempt to be checked first', async () => {
    show({ ...PREMIUM, status: 'PENDING' }, { status: 'PENDING_PAYMENT', unresolved: true })
    expect(await screen.findByRole('link', { name: 'Check this payment' })).toBeTruthy()
  })
  it('links a payout to its claim and never asks for money', async () => {
    show({ ...PREMIUM, referenceType: 'CLAIM', referenceId: 'c1', status: 'FAILED' })
    expect(await screen.findByRole('heading', { name: 'Claim payout' })).toBeTruthy()
    expect(screen.getByText('To be paid to you')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'View claim' }).getAttribute('href')).toBe('#/claims/c1')
    expect(screen.queryByRole('link', { name: /Pay premium/ })).toBeNull()
  })
})

describe('cancelling', () => {
  function setup(policy: PolicyDetail = POLICY, payment: Payment = PREMIUM) {
    const db = { policy }
    const api = { policyNow: vi.fn(async () => db.policy), paymentNow: vi.fn(async () => payment), forgetCover: vi.fn(), names: noNames }
    // Both presses of a double press come before the answer, as they would over a network.
    const cancel = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      return (db.policy = CANCELLED)
    })
    const onChanged = vi.fn()
    const view = render(<CancelPage policyId="p1" {...{ api, cancel, onChanged }} claims={ready([] as Claim[])} />)
    return { db, api, cancel, onChanged, view, ui: userEvent.setup() }
  }
  it('does not imply that future cover is already in force during notice', async () => {
    setup({ ...CANCELLED, startDate: shiftDay(DAY, 5), cancelEffectiveDate: shiftDay(DAY, 30) })
    // On the policy card and in the outcome beside it.
    expect(await screen.findAllByText(/Cover runs from/)).toHaveLength(2)
    expect(screen.queryByText(/Members stay covered/)).toBeNull()
  })

  const tick = async (ui: ReturnType<typeof userEvent.setup>) => ui.click(await screen.findByRole('checkbox'))
  const send = () => screen.getByRole('button', { name: 'Cancel this policy' })

  it('needs an explicit yes, sends once, then shows what the server returned', async () => {
    const { ui, cancel, api, onChanged, view } = setup()
    await screen.findByText('30 days')
    expect(document.body.textContent).not.toContain('10,684.93')
    await ui.click(send())
    expect(cancel).not.toHaveBeenCalled()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('checkbox')))
    await tick(ui)
    await ui.dblClick(send())
    const heading = await screen.findByRole('heading', { name: 'This policy is cancelled' })
    expect(cancel).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.getByText(/10,684\.93/)).toBeTruthy()
    expect(api.forgetCover).toHaveBeenCalled()
    expect(onChanged).toHaveBeenCalledTimes(1)
    // Leaving reads the records again, because the refund is filed a moment later.
    view.unmount()
    expect(onChanged).toHaveBeenCalledTimes(2)
  })
  it('sends nothing when the policy changed after the review', async () => {
    const { ui, cancel, db } = setup({ ...POLICY, status: 'PENDING_PAYMENT' }, { ...PREMIUM, status: 'PENDING' })
    await tick(ui)
    db.policy = POLICY
    await ui.click(send())
    await screen.findByText(/changed since you opened/)
    expect(cancel).not.toHaveBeenCalled()
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
    expect(screen.getByText('30 days')).toBeTruthy()
  })
  it('believes the policy when the answer was lost', async () => {
    const { ui, cancel, db } = setup()
    cancel.mockImplementation(async () => {
      db.policy = CANCELLED
      throw LOST
    })
    await tick(ui)
    await ui.click(send())
    await screen.findByRole('heading', { name: 'This policy is cancelled' })
    expect(screen.queryByText(/could not confirm/)).toBeNull()
  })
  it('claims nothing while the outcome is unknown, and lets the customer check', async () => {
    const { ui, cancel, db } = setup()
    cancel.mockRejectedValue(LOST)
    await tick(ui)
    await ui.click(send())
    await screen.findByText('We could not confirm the cancellation')
    expect(screen.getByRole('button', { name: 'Send the cancellation again' })).toBeTruthy()
    db.policy = CANCELLED
    await ui.click(screen.getByRole('button', { name: 'Check the policy' }))
    await screen.findByRole('heading', { name: 'This policy is cancelled' })
    expect(cancel).toHaveBeenCalledTimes(1)
  })
  it('says nothing was cancelled when claims cannot be checked', async () => {
    const { ui, cancel } = setup()
    cancel.mockRejectedValue(new DashboardError(503, 'CLAIMS_UNAVAILABLE'))
    await tick(ui)
    await ui.click(send())
    await screen.findByText(/nothing was cancelled/)
    expect(screen.queryByText('We could not confirm the cancellation')).toBeNull()
  })
  it('offers no confirmation when the notice outlasts the cover', async () => {
    setup({ ...POLICY, endDate: shiftDay(DAY, 5) })
    await screen.findByText('It is too late to cancel')
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
  it('shows the way in only while there is something to cancel', () => {
    const { container, rerender } = render(<CancelEntry policy={POLICY} day={DAY} />)
    expect(screen.getByRole('link', { name: /Review cancellation/ }).getAttribute('href')).toBe('#/policies/p1/cancel')
    rerender(<CancelEntry policy={CANCELLED} day={DAY} />)
    expect(container.textContent).toBe('')
  })
})

describe('comparing', () => {
  const plan = (id: string, name: string, scope: string, mandatory: boolean) =>
    ({
      id, name, insurerCode: 'ACACIA', insurerName: 'Acacia Assurance', currency: 'KES', ageBasis: 'AT_START',
      eligibility: { coverTypes: ['FAMILY'], principalAge: null, spouseAge: null, childAge: null, maxChildren: 4 },
      modules: [{
        code: 'OUTPATIENT', mandatory,
        options: [{
          code: 'OP',
          benefits: { code: 'OUTPATIENT', copay: null, requiredDocuments: [], children: [], limit: { amount: 40000, period: 'PER_YEAR', scope, maxPerVisit: null, maxCount: null } },
        }],
      }],
      waitingRules: [], exclusions: [], filingDeadlineDays: 90, cancellation: { noticeDays: 14, refundModel: 'NONE' },
    }) as unknown as PlanDetail
  const plans = [plan('a', 'Plan A', 'SHARED', true), plan('b', 'Plan B', 'PER_MEMBER', false), plan('c', 'Plan C', 'SHARED', true), plan('d', 'Plan D', 'SHARED', true)]
  const listed = plans.map((entry) => ({ ...entry, code: entry.id, productName: '', saleTo: null, modules: [] }))
  /** `more` are plans that have a page of their own and are not on sale. */
  const show = (ids: string[], more: PlanDetail[] = [], down = () => false) =>
    render(
      <ComparePage
        ids={ids}
        api={createApi(async (path) => {
          const found = [...plans, ...more].find((entry) => path === `/api/v1/plans/${entry.id}`)
          if (found) return new Response(JSON.stringify(found))
          if (!path.includes('?page=')) return new Response('{}', { status: 404 })
          if (down()) return new Response('{}', { status: 503 })
          const insurers = [{ id: 'i', code: 'ACACIA', name: 'Acacia Assurance' }]
          return new Response(JSON.stringify(pageOf(path.includes('/plans?') ? listed : insurers)))
        })}
      />,
    )

  it('tells shared from per-member limits and included from optional, with a quote link each', async () => {
    show(['a', 'b'])
    const table = within(await screen.findByRole('table'))
    const cells = table.getAllByText(/40,000/).map((entry) => entry.closest('td')!.textContent)
    expect(cells[0]).toMatch(/Included.*Shared limit/)
    expect(cells[1]).toMatch(/Optional extra.*Per member/)
    expect(table.getByRole('link', { name: 'Get a quote for Plan B' }).getAttribute('href')).toBe('#/plans/b/quote')
  })
  it('says when a plan in the link is gone, and stops at three choices', async () => {
    const ui = userEvent.setup()
    show(['a', 'old'])
    expect(await screen.findByText(/1 plan from this link is not on sale/)).toBeTruthy()
    expect(screen.getByText('Choose at least two plans')).toBeTruthy()
    await ui.click(await screen.findByRole('checkbox', { name: /Plan B/ }))
    await ui.click(screen.getByRole('checkbox', { name: /Plan C/ }))
    expect((screen.getByRole('checkbox', { name: /Plan D/ }) as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByRole('link', { name: 'Compare 3 plans' }).getAttribute('href')).toBe('#/plans/compare/a,b,c')
  })
  it('leaves out a plan that still has its page and is no longer sold', async () => {
    show(['a', 'b', 'past'], [plan('past', 'Plan Past', 'SHARED', true)])
    expect(await screen.findByText(/1 plan from this link is not on sale/)).toBeTruthy()
    expect(within(screen.getByRole('table')).queryByRole('link', { name: 'Plan Past' })).toBeNull()
    expect(within(screen.getByRole('table')).getByRole('link', { name: 'Plan B' })).toBeTruthy()
  })
  it('does not call plans unsold when the lists cannot be read', async () => {
    let down = true
    show(['a', 'b'], [], () => down)
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn’t load these plans')
    expect(screen.queryByText(/not on sale/)).toBeNull()
    down = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeTruthy()
  })
})

describe('grouped pages', () => {
  const benefit = (code: string, amount: number | null, scope: string, children: unknown[] = [], more = {}) => ({
    code, copay: null, requiredDocuments: ['INVOICE'], children,
    limit: amount && { amount, period: 'PER_YEAR', scope, maxPerVisit: null, maxCount: null }, ...more,
  })
  const copay = { type: 'PERCENT', value: 0.1 }
  const cover = benefit('OUTPATIENT', 50000, 'PER_MEMBER', [
    benefit('CONSULTATION', null, 'PER_MEMBER', [], { copay }),
    benefit('OPTICAL', 10000, 'PER_MEMBER', [], { copay: { type: 'PERCENT', value: 0.2 } }),
    benefit('IMAGING', 25000, 'SHARED'),
  ], { copay }) as unknown as Benefit

  it('says once what a part of the cover has in common, and shows what differs on its line', () => {
    const { container } = render(<CoverPart benefit={cover} currency="KES" named open />)
    const lines = [...container.querySelectorAll('li')].map((line) => line.textContent!.replaceAll('\u00a0', ' '))
    expect(container.querySelector('details > p')!.textContent).toBe(
      'Limits below are for each member unless a line says otherwise.',
    )
    expect(container.querySelector('summary')!.textContent).toContain('You pay 10%')
    expect(lines).toEqual([
      'ConsultationWithin the outpatient limit',
      'OpticalKES 10,000 a yearYou pay 20%',
      'ImagingKES 25,000 a year shared by all members',
    ])
    expect(container.textContent).not.toContain('To claim')
  })
  it('shows one group at a time, by mouse or arrow key, and finds it again after Back', async () => {
    window.history.replaceState(null, '')
    const ui = userEvent.setup()
    const tabs = ['One', 'Two', 'Three'].map((title) => ({ id: title, title, content: <p>{title} text</p> }))
    const first = render(<Tabs label="Details" tabs={tabs} />)
    expect(screen.getByRole('tabpanel').textContent).toBe('One text')
    await ui.click(screen.getByRole('tab', { name: 'Two' }))
    await ui.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Three', selected: true }))
    expect(screen.getByRole('tabpanel', { name: 'Three' }).textContent).toBe('Three text')
    first.unmount()
    render(<Tabs label="Details" tabs={tabs} />)
    expect(screen.getByRole('tabpanel').textContent).toBe('Three text')
    window.history.replaceState(null, '')
  })
})
