/** Finding the way with tab titles, the keyboard, Back and direct links, in both workspaces. */
import { type Page } from '@playwright/test'
import { ENTRY, expect, expectFocusInView, signIn, test } from './fixtures'
import { CLAIM, POLICY, PREMIUM, RESET_TOKEN, UNPAID } from './gateway'

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, level: 1 })
const skip = (page: Page) => page.getByRole('link', { name: 'Skip to main content' })
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' })

/** Tabs forward until this has the focus. Fails if it takes more stops than a person would put up with. */
async function tabTo(page: Page, role: 'link' | 'button' | 'radio' | 'checkbox' | 'textbox', name: string | RegExp, most = 40) {
  const target = page.getByRole(role, { name }).first()
  for (let i = 0; i <= most; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab did not reach ${name} in ${most} stops`)
}

test('every customer page has its own title, which names nobody and nothing on it', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Sign in | Miale')
  await signIn(page)
  const titles: [place: string, title: string][] = [
    ['', 'Overview'],
    ['policies', 'Policies'],
    [`policies/${POLICY.id}`, 'Policy details'],
    [`policies/${UNPAID}/pay`, 'Pay your premium'],
    ['claims', 'Claims'],
    [`claims/${CLAIM.id}`, 'Claim details'],
    ['payments', 'Payments'],
    ['plans', 'Plans'],
    ['inbox', 'Inbox'],
    ['account', 'Account'],
  ]
  for (const [place, title] of titles) {
    await page.goto(`/#/${place}`)
    await expect(page).toHaveTitle(`${title} | Miale`)
    // The title stays the same once the record is here.
    await expect(heading(page, /./)).toBeVisible()
    await expect(page.locator('.dash-loading')).toHaveCount(0)
    await expect(page).toHaveTitle(`${title} | Miale`)
  }
})

test('Back and Forward bring back the title, the page and the focus', async ({ page }) => {
  await signIn(page)
  await menu(page).getByRole('link', { name: 'Policies' }).click()
  await page.locator(`a[href="#/policies/${POLICY.id}"]`).first().click()
  await expect(page).toHaveTitle('Policy details | Miale')
  await page.goBack()
  await expect(page).toHaveTitle('Policies | Miale')
  await expect(heading(page, 'Policies')).toBeFocused()
  await page.goBack()
  await expect(page).toHaveTitle('Overview | Miale')
  await page.goForward()
  await expect(page).toHaveTitle('Policies | Miale')
  await expect(heading(page, 'Policies')).toBeFocused()
})

test('a direct link has its title after signing in, after a reload and after signing out', async ({ page }) => {
  await signIn(page, 'customer', `/#/policies/${POLICY.id}`)
  await expect(page).toHaveTitle('Policy details | Miale')
  await page.reload()
  await expect(page).toHaveTitle('Policy details | Miale')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(heading(page, 'Sign in')).toBeFocused()
  await expect(page).toHaveTitle('Sign in | Miale')
  await expect(page).toHaveURL('/')
})

test('a reset link has its own title over an open session, and the page returns after it', async ({ page }) => {
  await signIn(page, 'customer', '/#/payments')
  await expect(page).toHaveTitle('Payments | Miale')
  await page.evaluate((token) => (location.hash = `/reset-password?token=${token}`), RESET_TOKEN)
  await expect(page).toHaveTitle('Reset password | Miale')
  await page.getByRole('button', { name: 'Back to your account' }).click()
  await expect(page).toHaveTitle('Overview | Miale')
})

test('the title does not say Sign in while a session is being reopened or its page fails', async ({ page, gateway }) => {
  gateway.session = 'customer'
  await page.addInitScript(() => localStorage.setItem('miale.session', 'mark'))
  await page.route(ENTRY, (route) => route.abort())
  await page.goto('/#/claims')
  await expect(page.getByRole('heading', { name: 'Miale did not load' })).toBeVisible()
  await expect(page).toHaveTitle('Opening | Miale')
  await page.unroute(ENTRY)

  await page.route(/\/assets\/inbox-page-[^/]+\.js$/, (route) => route.abort())
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveTitle('Claims | Miale')
  await page.getByRole('link', { name: 'Inbox' }).click()
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toBeVisible()
  await expect(page).toHaveTitle('Page did not load | Miale')
  await menu(page).getByRole('link', { name: 'Claims' }).click()
  await expect(page).toHaveTitle('Claims | Miale')
})

test('staff pages have their own titles, by link, by address and with Back', async ({ page }) => {
  await signIn(page, 'staff')
  await expect(page).toHaveTitle('Claims queue | Miale')
  await page.getByRole('link', { name: CLAIM.claimNumber }).click()
  await expect(page).toHaveTitle('Claim review | Miale')
  await expect(heading(page, CLAIM.claimNumber)).toBeVisible()
  await expect(page).toHaveTitle('Claim review | Miale')
  await page.goBack()
  await expect(page).toHaveTitle('Claims queue | Miale')
  await page.goto(`/#/claims/${CLAIM.id}`)
  await page.reload()
  await expect(page).toHaveTitle('Claim review | Miale')
  // An adjuster has no such page and gets the queue.
  await page.goto('/#/recovery')
  await expect(page).toHaveTitle('Claims queue | Miale')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveTitle('Sign in | Miale')
})

const WORKSPACES = [
  { who: 'customer', address: `/#/policies/${POLICY.id}`, title: 'Policy details', first: 'All policies' },
  { who: 'staff', address: `/#/claims/${CLAIM.id}`, title: 'Claim review', first: 'Claims queue' },
] as const

for (const { who, address, title, first } of WORKSPACES) {
  for (const width of [1280, 320]) {
    test(`the ${who} skip link passes the menu and keeps the page, ${width} pixels wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 820 })
      await signIn(page, who, address)
      await page.reload()
      await expect(page.getByRole('link', { name: first }).last()).toBeVisible()
      await expect(page.locator('.dash-loading')).toHaveCount(0)
      const url = page.url()
      const entries = await page.evaluate(() => history.length)

      // Out of sight until it has the focus, which a page takes to its heading when it opens.
      await expect(skip(page)).toHaveCSS('clip-path', 'inset(50%)')
      await skip(page).focus()
      await expect(skip(page)).toHaveCSS('clip-path', 'none')
      await expect(skip(page)).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Shift+Tab')
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await page.keyboard.press('Tab')
      await expect(skip(page)).toBeFocused()

      await page.keyboard.press('Enter')
      await expect(page.getByRole('main')).toBeFocused()
      expect(page.url()).toBe(url)
      expect(await page.evaluate(() => history.length)).toBe(entries)
      await expect(page).toHaveTitle(`${title} | Miale`)

      await page.keyboard.press('Tab')
      await expect(page.locator('main a').first()).toBeFocused()
      await expect(page.getByRole('main')).not.toHaveAttribute('tabindex')
      await page.keyboard.press('Enter')
      await expect(page).not.toHaveTitle(`${title} | Miale`)
      await page.goBack()
      await expect(page).toHaveTitle(`${title} | Miale`)
      expect(page.url()).toBe(url)
    })
  }
}

test('a premium can be declined and paid with the keyboard alone', async ({ page, gateway }) => {
  await signIn(page, 'customer', `/#/policies/${UNPAID}/pay`)
  await expect(heading(page, 'Pay your premium')).toBeFocused()
  await tabTo(page, 'checkbox', 'Make this test payment fail', 10)
  await page.keyboard.press('Space')
  await tabTo(page, 'button', 'Pay KES 32,130', 2)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Payment declined' })).toBeVisible()
  // The way on is close to where the customer was, and not back at the top of the page.
  await tabTo(page, 'button', 'Try again: KES 32,130', 3)
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByLabel('Make this test payment fail')).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Payment complete' })).toBeVisible()
  expect(gateway.sent('POST', `/payments/${PREMIUM}/pay`)).toHaveLength(2)
  await tabTo(page, 'link', 'View your policy', 3)
})

test('a claim can be decided with the keyboard alone, and an error takes the focus to its field', async ({ page, gateway }) => {
  await signIn(page, 'staff')
  await tabTo(page, 'link', CLAIM.claimNumber)
  await page.keyboard.press('Enter')
  await expect(heading(page, CLAIM.claimNumber)).toBeVisible()
  await tabTo(page, 'radio', 'Approve')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('radio', { name: 'Ask for information' })).toBeChecked()
  await tabTo(page, 'button', 'Review decision', 3)
  await page.keyboard.press('Enter')
  const words = page.getByLabel('What do you need?')
  await expect(words).toBeFocused()
  await expect(words).toHaveAccessibleDescription(/Enter what you need from the customer\./)
  await page.keyboard.type('Please add the receipt.')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Send this request?' })
  await expect(dialog).toBeVisible()
  // Escape closes the question, sends nothing and gives the focus back.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Review decision' })).toBeFocused()
  expect(gateway.sent('POST', `/claims/${CLAIM.id}/request-info`)).toEqual([])
  await page.keyboard.press('Enter')
  await tabTo(page, 'button', 'Send request', 4)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Your request was sent.' })).toBeFocused()
})

test('a loading page says so, and a failed one says what to do', async ({ page, gateway }) => {
  await signIn(page)
  let answer = () => {}
  const held = new Promise<void>((done) => (answer = done))
  await page.route('**/api/v1/plans?*', async (route) => {
    await held
    await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
  })
  await page.getByRole('button', { name: 'Refresh' }).click()
  await menu(page).getByRole('link', { name: 'Plans' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Loading plans' })).toBeAttached()
  answer()
  await expect(page.getByRole('alert')).toContainText('We couldn’t load plans')
  await page.unroute('**/api/v1/plans?*')
  await tabTo(page, 'button', 'Try again', 3)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: 'See cover of Acacia Standard' })).toBeVisible()
  expect(gateway.unanswered).toEqual([])
})

/** 1280 × 820 at 200% zoom leaves this many CSS pixels. The main menu is a bar at the bottom then. */
test.describe('at 200% zoom', () => {
  test.use({ viewport: { width: 640, height: 410 }, deviceScaleFactor: 2 })

  const PAGES = [
    { who: 'customer', place: '' },
    { who: 'customer', place: `policies/${POLICY.id}` },
    { who: 'customer', place: `policies/${UNPAID}/pay` },
    { who: 'customer', place: 'payments' },
    { who: 'customer', place: 'plans', compare: true },
    { who: 'staff', place: `claims/${CLAIM.id}` },
  ] as const
  for (const { who, place, ...more } of PAGES) {
    test(`nothing covers what has the focus, on ${who} /${place.replace(/[\d-]{20,}/g, ':id')}`, async ({ page }) => {
      await signIn(page, who, `/#/${place}`)
      await expect(page.locator('.dash-loading')).toHaveCount(0)
      if ('compare' in more) for (const box of [0, 1]) await page.getByRole('checkbox').nth(box).check()
      await expectFocusInView(page)
    })
  }
})
