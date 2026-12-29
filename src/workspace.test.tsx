// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseRoute } from './dashboard-data'
import { parseStaffRoute } from './staff-data'
import StaffDashboard from './staff-dashboard'
import { customerTitle, staffTitle } from './workspace'

vi.mock('./auth', () => ({
  authFetch: async () => new Response(JSON.stringify({ content: [], page: 0, size: 100, totalPages: 0, totalElements: 0 })),
}))

const ID = '6f1d2c3e-2222-4a2b-9c3d-000000000001'
const admin = { id: 's1', email: 'sam@example.com', firstName: 'Sam', lastName: 'Mwangi', roles: ['ADMIN'], insurerId: null }

const CUSTOMER_PAGES = [
  ['', 'Overview'],
  ['#/', 'Overview'],
  ['#/nonsense', 'Overview'],
  ['#/policies', 'Policies'],
  [`#/policies/${ID}`, 'Policy details'],
  [`#/policies/${ID}/pay`, 'Pay your premium'],
  [`#/policies/${ID}/cancel`, 'Cancel a policy'],
  [`#/policies/${ID}/claim`, 'New claim'],
  ['#/claims', 'Claims'],
  ['#/claims/new', 'New claim'],
  [`#/claims/${ID}`, 'Claim details'],
  [`#/claims/${ID}/edit`, 'Edit your claim'],
  ['#/payments', 'Payments'],
  [`#/payments/${ID}`, 'Payment details'],
  ['#/plans', 'Plans'],
  [`#/plans/${ID}`, 'Plan details'],
  [`#/plans/${ID}/quote`, 'Get a quote'],
  [`#/plans/compare/${ID}`, 'Compare plans'],
  [`#/quotes/${ID}`, 'Your quote'],
  ['#/account', 'Account'],
  ['#/account/edit', 'Insurance profile'],
  ['#/inbox', 'Inbox'],
] as const
const STAFF_PAGES = [
  ['', 'Claims queue'],
  [`#/claims/${ID}`, 'Claim review'],
  ['#/plans', 'Manage plans'],
  ['#/plans/import', 'Import a plan'],
  ['#/insurers', 'Insurers'],
  ['#/team', 'Team'],
  ['#/recovery', 'Payment recovery'],
  [`#/recovery/${ID}`, 'Recover a payout'],
] as const

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

describe('page titles', () => {
  it.each(CUSTOMER_PAGES)('calls %s what it is', (hash, title) => {
    expect(customerTitle(parseRoute(hash))).toBe(title)
  })
  it.each(STAFF_PAGES)('calls the staff page %s what it is', (hash, title) => {
    expect(staffTitle(parseStaffRoute(hash, admin))).toBe(title)
  })
  it('never repeats what an address says', () => {
    // Someone could put anything after the section of a link.
    for (const section of ['policies', 'claims', 'payments', 'plans', 'quotes', 'account', 'inbox']) {
      expect(customerTitle(parseRoute(`#/${section}/Amina-CLM-1`))).not.toMatch(/Amina|CLM|\d/)
    }
  })
})

it('names an admin’s pages in the tab, and passes their menu without changing the page', async () => {
  window.scrollTo = () => undefined
  render(<StaffDashboard user={admin} onLogout={() => {}} />)
  for (const [hash, title] of STAFF_PAGES) {
    act(() => {
      window.history.replaceState(null, '', hash || '/')
      window.dispatchEvent(new Event('hashchange'))
    })
    expect(document.title).toBe(`${title} | Miale`)
  }
  const { href } = window.location
  const skip = screen.getByRole('link', { name: 'Skip to main content' })
  // WebKit can skip ordinary anchors when tabbing with its default keyboard settings.
  expect(skip.getAttribute('tabindex')).toBe('0')
  await userEvent.click(skip)
  expect(document.activeElement).toBe(screen.getByRole('main'))
  expect(window.location.href).toBe(href)
})
