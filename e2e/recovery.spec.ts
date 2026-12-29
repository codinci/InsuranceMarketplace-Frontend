/** What someone sees when the app's code is slow, missing or broken. The tests run in browsers, against the built page. */
import { type Page, type Route } from '@playwright/test'
import { ENTRY, expect, fillSignIn, isWebKit, LIBRARY, signIn, test } from './fixtures'
import { type Gateway, RESET_TOKEN } from './gateway'

const notice = (page: Page) => page.getByRole('alert')
const failed = (page: Page) => page.getByRole('heading', { name: 'Miale did not load' })
const slow = (page: Page) => page.getByRole('heading', { name: 'Miale is taking longer than usual' })

/** A browser that was signed in before this page was opened. */
async function returning(page: Page, gateway: Gateway) {
  gateway.session = 'customer'
  await page.addInitScript(() => localStorage.setItem('miale.session', 'mark'))
}

const VISITS = [
  { who: 'a first visit', address: '/', arrives: 'Sign in' },
  { who: 'a signed-in customer', address: '/#/claims', signedIn: true, arrives: 'Claims' },
  { who: 'a reset link', address: `/#/reset-password?token=${RESET_TOKEN}`, arrives: 'Choose a new password' },
  { who: 'a reset link while signed in', address: `/#/reset-password?token=${RESET_TOKEN}`, signedIn: true, arrives: 'Choose a new password' },
]
const FAILURES: { what: string; file: string; fail: (route: Route) => Promise<void> }[] = [
  { what: 'the connection drops', file: ENTRY, fail: (route) => route.abort('connectionreset') },
  { what: 'the code is no longer there', file: ENTRY, fail: (route) => route.fulfill({ status: 404 }) },
  { what: 'the host answers with a page', file: ENTRY, fail: (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) },
  { what: 'a file it imports is missing', file: LIBRARY, fail: (route) => route.abort() },
  { what: 'the code stops with an error', file: ENTRY, fail: (route) => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("broken")' }) },
]

for (const visit of VISITS) {
  for (const { what, file, fail } of FAILURES) {
    test(`${visit.who}: says so when ${what}, and Try again recovers`, async ({ page, gateway, seen }) => {
      if (visit.signedIn) await returning(page, gateway)
      let broken = true
      await page.route(file, (route) => (broken ? fail(route) : route.fallback()))
      await page.goto(visit.address)

      await expect(failed(page)).toBeVisible()
      await expect(notice(page)).toContainText('Check your connection, then try again.')
      await expect(page.getByText('Opening Miale…')).toBeHidden()
      // The form belongs to a first visit only.
      await expect(page.getByLabel('Email address')).toBeVisible({ visible: visit.address === '/' })
      expect(await page.locator('body').innerText()).not.toContain(RESET_TOKEN)
      expect(gateway.calls).toEqual([])
      // WebKit also reports a script of the wrong type as an error of the page. That is the browser's own message.
      const own = seen.errors.filter((message) => !(isWebKit(page) && /is not a valid JavaScript MIME type/.test(message)))
      expect(own).toEqual(what === 'the code stops with an error' ? ['broken'] : [])
      seen.errors.length = 0

      broken = false
      await page.getByRole('button', { name: 'Try again' }).click()
      await expect(page.getByRole('heading', { name: visit.arrives, level: 1 })).toBeVisible()
      await expect(failed(page)).toHaveCount(0)
      expect(page.url()).not.toContain(RESET_TOKEN)
    })
  }
}

/** Holds the entry until `release`, like a connection that hardly moves. */
async function hold(page: Page, fakeClock = true) {
  let release = () => {}
  const released = new Promise<void>((done) => (release = done))
  await page.route(ENTRY, async (route) => {
    await released
    await route.fallback()
  })
  if (fakeClock) await page.clock.install()
  return release
}

test('a slow start sends one early sign-in exactly once', async ({ page, gateway }) => {
  // Let WebKit paint and handle early input on its own clock.
  const realTime = isWebKit(page)
  const release = await hold(page, !realTime)
  await page.goto('/', { waitUntil: 'commit' })
  await fillSignIn(page)
  const button = page.getByRole('button', { name: 'Sign in' })
  await expect(notice(page)).toBeHidden()
  const submit = () => realTime ? page.getByLabel('Password', { exact: true }).press('Enter') : button.click()
  await submit()
  await submit()
  if (!realTime) await expect(notice(page)).toBeHidden()

  if (!realTime) await page.clock.fastForward(8000)
  await expect(slow(page)).toBeVisible({ timeout: 12000 })
  await expect(notice(page)).toContainText('Your details will be sent once, as soon as it is ready.')
  // Pressing again only points at the notice.
  await submit()
  await expect(slow(page)).toBeFocused()
  expect(gateway.calls).toEqual([])

  release()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(slow(page)).toHaveCount(0)
  expect(gateway.sent('POST', '/auth/session')).toHaveLength(1)
})

test('a slow start reopens a session without the sign-in form in between', async ({ page, gateway }) => {
  await returning(page, gateway)
  const release = await hold(page)
  await page.goto('/#/claims', { waitUntil: 'commit' })
  await expect(page.getByRole('status')).toHaveText('Opening Miale…')
  await expect(page.getByLabel('Email address')).toBeHidden()
  await page.clock.fastForward(8000)
  await expect(slow(page)).toBeVisible()
  release()
  await expect(page.getByRole('heading', { name: 'Claims', level: 1 })).toBeVisible()
  await expect(slow(page)).toHaveCount(0)
})

test('an early sign-in is not sent when the app never starts', async ({ page, gateway }) => {
  let drop = () => {}
  const dropped = new Promise<void>((done) => (drop = done))
  await page.route(ENTRY, async (route) => {
    await dropped
    await route.abort()
  })
  await page.goto('/', { waitUntil: 'commit' })
  await fillSignIn(page)
  await page.getByRole('button', { name: 'Sign in' }).click()
  drop()
  await expect(failed(page)).toBeVisible()
  await expect(notice(page)).toContainText('Your details were not sent.')
  await page.getByLabel('Password', { exact: true }).press('Enter')
  await expect(failed(page)).toBeFocused()
  await expect(page).toHaveURL('/')
  expect(gateway.calls).toEqual([])
})

test('the browser cannot send the form itself, even without the page’s script', async ({ page, seen }) => {
  await page.route('/', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/<script>[\s\S]*?<\/script>/, '')
    await route.fulfill({ response, body })
  })
  await page.route(ENTRY, (route) => route.abort())
  const refused = page.waitForEvent('console', (message) => message.text().includes('form-action'))
  await page.goto('/')
  await fillSignIn(page)
  // Without this, Playwright waits for the page that was refused.
  await page.getByRole('button', { name: 'Sign in' }).click({ noWaitAfter: true })
  await refused
  expect(seen.requests.filter(({ method }) => method !== 'GET')).toEqual([])
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  for (const address of ['/', `/#/reset-password?token=${RESET_TOKEN}`]) {
    test(`says what is needed and offers no form, at ${address.split('?')[0]}`, async ({ page }) => {
      await page.goto(address)
      await expect(page.getByRole('heading', { name: 'Miale needs JavaScript' })).toBeVisible()
      await expect(page.locator('#password')).toBeHidden()
      await expect(page.locator('#startup')).toBeHidden()
      await expect(page.getByText('Opening Miale…')).toBeHidden()
    })
  }
})

test('a workspace that does not load can be reloaded without signing in again', async ({ page, gateway }) => {
  await returning(page, gateway)
  let broken = true
  await page.route(/\/assets\/Dashboard-[^/]+\.js$/, (route) => (broken ? route.abort() : route.fallback()))
  await page.goto('/#/claims')
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toBeVisible()
  broken = false
  await page.getByRole('button', { name: 'Reload Miale' }).click()
  await expect(page.getByRole('heading', { name: 'Claims', level: 1 })).toBeVisible()
  expect(gateway.sent('POST', '/auth/session')).toHaveLength(0)
})

test('a session that cannot be reached is kept, and a reload reopens it', async ({ page, gateway }) => {
  await returning(page, gateway)
  gateway.down = true
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('We could not reopen your account.')
  gateway.down = false
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
})

test('a reload after a normal sign-in reopens the same page', async ({ page, gateway }) => {
  await signIn(page)
  await page.getByRole('link', { name: 'Payments', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Payments', level: 1 })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Payments', level: 1 })).toBeVisible()
  expect(gateway.sent('POST', '/auth/session')).toHaveLength(1)
})
