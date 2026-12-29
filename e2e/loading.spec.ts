/** How much a page asks for as records grow, and what happens when a list goes wrong or the customer leaves. */
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures'
import { UNPAID, type Gateway } from './gateway'

const menu = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name })
const settled = (page: Page) => expect(page.locator('.dash-loading')).toHaveCount(0)

/** What was asked for since the last call, without the address of a single record. */
function since(gateway: Gateway) {
  const calls = gateway.calls.splice(0)
  return calls.map(({ method, path, query }) => `${method === 'GET' ? '' : method + ' '}${path.replace(/[0-9a-f-]{36}/, ':id')}${query.replace(/&size=\d+/, '')}`).sort()
}
const pages = (path: string, records: number, from = 0) =>
  Array.from({ length: Math.ceil(records / 100) - from }, (_, i) => `${path}?page=${i + from}`)

for (const size of [1, 100, 500]) {
  test(`with ${size} plans and claims, the overview asks for the same few records`, async ({ page, gateway }) => {
    gateway.plans = size
    gateway.claimCount = size
    await signIn(page)
    await expect(page.getByRole('heading', { name: 'Acacia Standard' })).toBeVisible()
    await settled(page)
    const overview = ['/policies?page=0', '/policies/:id', '/payments/mine?page=0', '/claims?page=0', '/insurers?page=0']
    const names = ['/insurers/ACACIA/plans?page=0', '/insurers/BAOBAB/plans?page=0']
    const cold = [...overview, ...names, '/auth/me']
    expect(since(gateway)).toEqual([...cold, 'POST /auth/session'].sort())
    await expect(page.getByText('This page checks your 100 newest claims.')).toHaveCount(size > 100 ? 1 : 0)

    // The lists read what the overview left out, once.
    await menu(page, 'Claims').click()
    await expect(page.locator('main .dash-list a')).toHaveCount(size)
    expect(since(gateway)).toEqual(pages('/claims', size, 1))
    await menu(page, 'Plans').click()
    // Rows for one screen after another, from one page of the market however long it is.
    await expect(page.locator('.dash-plans > li')).toHaveCount(Math.min(size, 50))
    expect(since(gateway)).toEqual(['/plans?page=0'])

    // Everything is here by now.
    for (const name of ['Overview', 'Policies', 'Claims', 'Plans', 'Overview']) await menu(page, name).click()
    await expect(page.getByRole('heading', { name: 'Acacia Standard' })).toBeVisible()
    expect(since(gateway)).toEqual([])

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Acacia Standard' })).toBeVisible()
    await settled(page)
    expect(since(gateway)).toEqual([...cold, 'POST /auth/session/refresh'].sort())
  })
}

test('a page about one policy or one plan does not read every plan', async ({ page, gateway }) => {
  gateway.plans = 500
  await signIn(page, 'customer', `/#/policies/${UNPAID}/pay`)
  await expect(page.getByRole('heading', { name: 'Acacia Standard' })).toBeVisible()
  await settled(page)
  expect(since(gateway).filter((path) => path.includes('plans'))).toEqual(['/insurers/ACACIA/plans?page=0'])
})

test('a payment list whose numbers do not add up is an error to retry, and never a reason to pay', async ({ page, gateway }) => {
  // It holds nothing and says that this is all, but counts four.
  gateway.replace = { 'GET /payments/mine': { content: [], page: 0, size: 100, totalElements: 4, totalPages: 1 } }
  await signIn(page)
  await expect(page.getByRole('alert')).toContainText('We couldn’t load your payments')
  await expect(page.getByRole('link', { name: /^Check payment status for/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Pay KES/ })).toHaveCount(0)
  gateway.replace = {}
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('link', { name: /^Pay KES 32,130 for/ })).toBeVisible()
})

test('leaving a long list stops it, and coming back finishes it', async ({ page, gateway }) => {
  gateway.claimCount = 500
  await signIn(page)
  await settled(page)
  gateway.hold = 'page=2'
  await menu(page, 'Claims').click()
  await expect.poll(() => gateway.calls.at(-1)?.query).toContain('page=2')
  const ended = page.waitForEvent('requestfailed', (request) => request.url().includes('/claims?page=2'))
  await menu(page, 'Policies').click()
  await ended
  await settled(page)
  gateway.hold = undefined
  expect(gateway.calls.some((call) => call.query.includes('page=3'))).toBe(false)
  since(gateway)
  await menu(page, 'Claims').click()
  await expect(page.locator('main .dash-list a')).toHaveCount(500)
  expect(since(gateway)).toEqual(pages('/claims', 500, 2))
})
