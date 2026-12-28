// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import Dashboard from './Dashboard'
import { shiftDay, today } from './dashboard-data'

const net = vi.hoisted(() => ({ fetch: (_path: string, _init?: RequestInit): Promise<Response> => Promise.reject() }))
vi.mock('./auth', () => ({ authFetch: (path: string, init?: RequestInit) => net.fetch(path, init) }))
afterEach(cleanup)

const user = { id: 'u1', email: 'amina@example.com', firstName: 'Amina', lastName: 'Otieno', roles: ['CUSTOMER'], insurerId: null }

it('moves from a payment to its policy, cancels it, and refreshes the lists', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const premium = {
    id: 'y1', status: 'SUCCEEDED', referenceType: 'POLICY', referenceId: 'p1', referenceNumber: 'POL-1', amount: 12000,
    currency: 'KES', providerRef: 'MOCK-9', createdAt: '2026-01-01T08:00:00Z',
  }
  let payments = [premium]
  let policy: Record<string, unknown> = {
    id: 'p1', policyNumber: 'POL-1', status: 'ACTIVE', paymentId: 'y1', insurerCode: 'ACACIA', planCode: 'STANDARD', coverType: 'INDIVIDUAL',
    startDate: shiftDay(today(), -10), endDate: shiftDay(today(), 354), annualPremium: 12000, currency: 'KES',
    premium: { modules: [], adjustments: [], levies: [], annualPremium: 12000, currency: 'KES' }, members: [],
    termsSnapshot: { currency: 'KES', modules: [], waitingRules: [], exclusions: [], filingDeadlineDays: 90,
      cancellation: { noticeDays: 30, refundModel: 'PRO_RATA', noRefundAfterMonths: 6, noRefundIfClaims: true } },
    cancelEffectiveDate: null, cancelReason: null, refundAmount: null,
  }
  net.fetch = async (path, init) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body))
    if (init?.method === 'POST') {
      expect(path).toBe('/api/v1/policies/p1/cancel')
      policy = { ...policy, status: 'CANCELLED', cancelReason: 'CUSTOMER', cancelEffectiveDate: shiftDay(today(), 30), refundAmount: 500 }
      payments = [premium, { ...premium, id: 'y2', referenceType: 'REFUND', amount: 500 }]
      return reply(policy)
    }
    if (path.startsWith('/api/v1/policies/p1')) return reply(policy)
    if (path.startsWith('/api/v1/payments/mine?')) return reply({ content: payments, totalPages: 1 })
    if (path.startsWith('/api/v1/payments/')) return reply(payments.find((entry) => path.endsWith(entry.id)))
    if (path.startsWith('/api/v1/payments')) return reply(payments)
    return reply({ content: path.startsWith('/api/v1/policies') ? [policy] : [], totalPages: 1 })
  }
  const ui = userEvent.setup()
  window.history.replaceState(null, '', '#/payments')
  render(<Dashboard user={user} onLogout={() => {}} />)
  await ui.click(await screen.findByRole('link', { name: /POL-1/ }))
  await screen.findByText('MOCK-9')
  await ui.click(screen.getByRole('link', { name: 'Acacia Standard' }))
  await ui.click(await screen.findByRole('link', { name: 'Review cancellation' }))
  await ui.click(await screen.findByRole('checkbox'))
  await ui.click(screen.getByRole('button', { name: 'Cancel this policy' }))
  await screen.findByRole('heading', { name: 'This policy is cancelled' })
  await ui.click(screen.getByRole('link', { name: 'Go to Payments' }))
  expect(await screen.findByRole('link', { name: /Premium refund/ })).toBeTruthy()
})

it('reaches a payout on an older page and opens its complete history', async () => {
  const payment = (id: string, referenceNumber: string) => ({
    id, referenceType: 'CLAIM', referenceId: 'c-' + id, referenceNumber,
    createdAt: '2026-01-01T00:00:00Z', amount: 1000, currency: 'KES', status: 'SUCCEEDED',
  })
  const payout = payment('payout', 'CLM-31')
  const reads: string[] = []
  net.fetch = async (path) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body))
    if (path.startsWith('/api/v1/payments')) reads.push(path)
    if (path === '/api/v1/payments/payout') return reply(payout)
    if (path.startsWith('/api/v1/payments/mine?')) {
      return reply({ content: [path.includes('page=0') ? payment('newer', 'CLM-99') : payout], totalPages: 2 })
    }
    if (path.startsWith('/api/v1/payments?')) return reply([payout])
    return reply({ content: [], totalPages: 1 })
  }
  window.history.replaceState(null, '', '#/payments')
  render(<Dashboard user={user} onLogout={() => {}} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Load more payments' }))
  const link = await screen.findByRole('link', { name: /CLM-31/ })
  expect(screen.getByRole('link', { name: /CLM-99/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Load more payments' })).toBeNull()
  expect(reads).toEqual(['/api/v1/payments/mine?page=0&size=100', '/api/v1/payments/mine?page=1&size=100'])
  await userEvent.click(link)
  await screen.findByText('There are no others.')
  expect(reads.slice(2).sort()).toEqual(['/api/v1/payments/payout', '/api/v1/payments?referenceId=c-payout'])
})

it('keeps the plans a customer picks while they browse, and leads to the comparison', async () => {
  const plan = (id: string) => ({ id, code: id, name: `Plan ${id}`, productName: '', currency: 'KES', saleTo: null, modules: [] })
  net.fetch = async (path) => {
    const content = path.includes('/insurers/ACACIA/plans')
      ? ['a', 'b', 'c', 'd'].map(plan)
      : path.startsWith('/api/v1/insurers')
        ? [{ id: 'i1', code: 'ACACIA', name: 'Acacia Assurance' }]
        : []
    return new Response(JSON.stringify({ content, totalPages: 1 }))
  }
  const ui = userEvent.setup()
  window.history.replaceState(null, '', '#/plans')
  render(<Dashboard user={user} onLogout={() => {}} />)
  await ui.click(await screen.findByRole('checkbox', { name: 'Compare Plan a' }))
  expect(screen.queryByRole('link', { name: /^Compare \d/ })).toBeNull()
  await ui.click(screen.getByRole('checkbox', { name: 'Compare Plan b' }))
  await ui.click(screen.getByRole('checkbox', { name: 'Compare Plan c' }))
  expect((screen.getByRole('checkbox', { name: 'Compare Plan d' }) as HTMLInputElement).disabled).toBe(true)
  expect(screen.getByRole('link', { name: /^Compare 3/ }).getAttribute('href')).toBe('#/plans/compare/a,b,c')
})

it('returns to the chosen part of a policy when the customer goes back', async () => {
  const policy = {
    id: 'p1', policyNumber: 'POL-1', status: 'ACTIVE', insurerCode: 'ACACIA', planCode: 'STANDARD', coverType: 'INDIVIDUAL',
    startDate: shiftDay(today(), -10), endDate: shiftDay(today(), 354), annualPremium: 12000, currency: 'KES',
    premium: { modules: [], adjustments: [], levies: [], annualPremium: 12000, currency: 'KES' }, members: [], termsSnapshot: null,
  }
  net.fetch = async (path) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body))
    if (path.startsWith('/api/v1/policies/p1')) return reply(policy)
    if (path.startsWith('/api/v1/payments')) return reply([])
    return reply({ content: path.startsWith('/api/v1/policies') ? [policy] : [], totalPages: 1 })
  }
  const ui = userEvent.setup()
  window.history.replaceState(null, '', '#/policies/p1')
  render(<Dashboard user={user} onLogout={() => {}} />)
  await ui.click(await screen.findByRole('tab', { name: 'Claims and payments' }))
  await ui.click(screen.getByRole('link', { name: 'Payments' }))
  await screen.findByRole('heading', { level: 1, name: 'Payments' })
  expect(screen.queryByRole('tab')).toBeNull()
  window.history.back()
  expect(await screen.findByRole('tab', { name: 'Claims and payments', selected: true })).toBeTruthy()
  expect(screen.getByRole('tabpanel').textContent).toContain('No claims on this policy.')
})
