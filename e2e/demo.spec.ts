/** The demo as a visitor meets it: its own server, the same production build, and nothing answered by these tests. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test as base, type Page } from '@playwright/test'
import { expectFocusInView } from './fixtures'

const CUSTOMER = 'amina.demo@example.com'
const PASSWORD = 'fictional-demo-only'
const UPCOMING = '00000000-0000-4000-8000-000000001002'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Every test fails if the browser asked for another site, met a server error or the page broke. */
const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ context, page, baseURL }, use) => {
      const problems: string[] = []
      context.on('request', (request) => {
        const { origin } = new URL(request.url())
        if (origin !== baseURL) problems.push(`asked for ${origin}`)
      })
      context.on('response', (response) => {
        if (response.status() === 500) problems.push(`server error at ${new URL(response.url()).pathname}`)
      })
      page.on('pageerror', (error) => problems.push(error.message))
      await use()
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

const stop = async (page: Page, button: string) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: button }).click()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(page.locator('.dash-loading')).toHaveCount(0)
}
const note = (page: Page) => page.locator('#demo-note')
const ledger = (page: Page) => page.locator('dl dd').allInnerTexts()

test('a visitor starts at the guide, and every page says that it is a demo', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL('/demo')
  await expect(page.getByRole('heading', { name: 'See Miale in two minutes' })).toBeVisible()
  await stop(page, 'Open the policy')
  await expect(page.getByRole('region', { name: 'Demo' })).toContainText('The people, insurers and money here are made up.')
  await expect(page.getByRole('heading', { name: 'Baobab Lite', level: 1 })).toBeVisible()
  await expect(page.getByText('Upcoming', { exact: true })).toBeVisible()
  await expect(page.getByText(/Cover starts in \d+ days/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Start a claim' })).toHaveCount(0)
  await expect(page).toHaveTitle('Policy details | Miale')
})

test('a declined premium charges nothing, and the next try charges once', async ({ page }) => {
  await stop(page, 'Open the payment')
  await page.getByLabel('Make this test payment fail').check()
  await page.getByRole('button', { name: 'Pay KES 32,130' }).click()
  await expect(page.getByRole('heading', { name: 'Payment declined' })).toBeVisible()
  await page.getByLabel('Make this test payment fail').uncheck()
  await page.getByRole('button', { name: 'Try again: KES 32,130' }).click()
  await expect(page.getByRole('heading', { name: 'Payment complete' })).toBeVisible()
  await page.getByRole('link', { name: 'Guide and roles' }).click()
  expect(await ledger(page)).toEqual(['Declined, nothing charged', 'Charged once'])
})

test('a lost answer is not called a failure, and sending it again charges once', async ({ page }) => {
  const keys: (string | undefined)[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/pay') && request.method() === 'POST') keys.push(request.headers()['idempotency-key'])
  })
  // The guide's second stop, in its own words.
  await stop(page, 'Open the payment')
  await page.getByLabel('Make this test payment fail').check()
  await page.getByRole('button', { name: 'Pay KES 32,130' }).click()
  await expect(page.getByRole('heading', { name: 'Payment declined' })).toBeVisible()
  await page.getByLabel('Make this test payment fail').uncheck()
  await page.getByRole('button', { name: 'Lose the next answer' }).click()
  await expect(note(page)).toContainText('will be lost')
  await page.getByRole('button', { name: 'Try again: KES 32,130' }).click()
  await expect(page.getByRole('heading', { name: 'We could not confirm your payment' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Payment declined' })).toHaveCount(0)
  await expect(page.getByText('Not confirmed')).toBeVisible()
  await page.getByRole('button', { name: 'Repeat the same payment' }).click()
  await expect(page.getByRole('heading', { name: 'Payment complete' })).toBeVisible()

  // A settled refusal frees its key. An unknown result keeps it, so the provider can tell that it is the same payment.
  expect(keys).toHaveLength(3)
  expect(keys[1]).toBeTruthy()
  expect(keys[1]).not.toBe(keys[0])
  expect(keys[2]).toBe(keys[1])
  await page.goto('/demo')
  expect(await ledger(page)).toEqual(['Declined, nothing charged', 'Charged once', 'Recognised, so not charged again'])
})

test('a claim goes from the customer to the adjuster and comes back paid', async ({ page }) => {
  test.slow()
  await stop(page, 'Open the claim')
  await expect(page.getByText('Please add a receipt that lists')).toBeVisible()
  await page.getByLabel('File', { exact: true }).click()
  await expect(note(page)).toContainText('made-up receipt')
  await page.getByRole('button', { name: /^Upload \d+ KB file$/ }).click()
  await expect(page.getByText('1 document added since the request.')).toBeVisible()
  await page.getByRole('button', { name: 'Send response' }).click()
  await expect(page.getByText('Response sent')).toBeVisible()

  await stop(page, 'Open it as the adjuster')
  await expect(page.getByRole('button', { name: /sample-receipt\.pdf/ })).toBeVisible()
  const [paper] = await Promise.all([
    page.context().waitForEvent('response', (response) => response.url().endsWith('/demo/sample.pdf')),
    page.getByRole('button', { name: /sample-receipt\.pdf/ }).click(),
  ])
  expect(paper.headers()['content-type']).toBe('application/pdf')
  await page.bringToFront()
  await page.getByRole('radio', { name: 'Approve' }).check()
  await page.getByRole('radio', { name: 'The full payable amount' }).check()
  await page.getByRole('button', { name: 'Review decision' }).click()
  await page.getByRole('button', { name: 'Approve and pay' }).click()
  await expect(page.getByText('Approved KES 3,690. The payout has been requested.')).toBeVisible()

  await stop(page, 'Open the claim')
  await expect(async () => {
    await page.reload()
    await expect(page.locator('.dash-head').getByText('Paid', { exact: true })).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 20_000 })
  await page.getByRole('link', { name: 'Payments', exact: true }).click()
  await expect(page.getByRole('link', { name: /Claim payout/ }).first()).toContainText('3,690')
})

test('visitors do not see each other, and starting again puts everything back', async ({ page, browser, baseURL }) => {
  await stop(page, 'Open the payment')
  await page.getByRole('button', { name: 'Pay KES 32,130' }).click()
  await expect(page.getByRole('heading', { name: 'Payment complete' })).toBeVisible()

  const other = await browser.newContext({ baseURL })
  const second = await other.newPage()
  await stop(second, 'Open the payment')
  await expect(second.getByRole('button', { name: 'Pay KES 32,130' })).toBeVisible()
  await other.close()

  await page.goto('/demo')
  expect(await ledger(page)).toHaveLength(1)
  await page.getByRole('button', { name: 'Start again' }).click()
  await expect(page.getByText('No payments yet.')).toBeVisible()
  await stop(page, 'Open the payment')
  await expect(page.getByRole('button', { name: 'Pay KES 32,130' })).toBeVisible()
})

test('one browser has one role at a time, and signing out ends it', async ({ page, context }) => {
  await stop(page, 'Open as Amina')
  const staff = await context.newPage()
  await stop(staff, 'Open as Baraka')
  await expect(staff).toHaveTitle('Claims queue | Miale')
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible()
  await expect(note(page)).toContainText('Do not enter real details.')
  await staff.reload()
  await expect(staff).toHaveTitle('Claims queue | Miale')
  await staff.getByRole('button', { name: 'Sign out' }).click()
  await expect(staff.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible()
  await staff.reload()
  await expect(staff.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible()
})

test('the sign-in form takes only the demo’s own accounts, and nobody can register', async ({ page }) => {
  await stop(page, 'Open as Amina')
  await page.getByRole('button', { name: 'Sign out' }).click()
  const signIn = async (email: string) => {
    await page.getByLabel('Email address').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
  }
  await signIn('someone@example.com')
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(note(page)).toContainText('New accounts and password reset are off here.')
  await page.getByLabel('First name').fill('Test')
  await page.getByLabel('Last name').fill('Person')
  await page.getByLabel('Email address').fill('someone@example.com')
  await page.getByLabel('Password', { exact: true }).fill('another-made-up-one')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toContainText('unavailable')
  await page.locator('.switch').getByRole('button', { name: 'Sign in' }).click()
  await signIn(CUSTOMER)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(note(page)).toBeHidden()
})

test('steps that ask for personal details are left out, by link and by address', async ({ page }) => {
  await stop(page, 'Open the policy')
  await page.getByRole('link', { name: 'Claims', exact: true }).click()
  await page.getByRole('link', { name: 'Start a claim' }).click()
  await expect(note(page)).toContainText('New claim: It asks for personal details')
  await expect(page).toHaveURL('/#/claims')
  const plan = '#/plans/00000000-0000-4000-8000-000000000011'
  for (const [address, stay] of [
    [`${plan}/quote`, plan],
    ['#/account/edit', '#/account'],
    ['#/claims/new', '#/claims'],
    [`#/policies/${UPCOMING}/cancel`, `#/policies/${UPCOMING}`],
  ] as const) {
    await page.goto(`/${address}`)
    await expect(page).toHaveURL(`/${stay}`)
    await expect(note(page)).toBeVisible()
    await expect(page.locator('main form')).toHaveCount(0)
  }
})

test('no file of the visitor’s gets in, whatever sends it', async ({ page, baseURL }) => {
  await stop(page, 'Open the claim')
  // Past the page's own guard, as if someone had switched it off.
  await page.getByLabel('File', { exact: true }).setInputFiles({ name: 'mine.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 mine') })
  await page.getByRole('button', { name: /^Upload/ }).click()
  await expect(page.getByText('Choose a PDF, JPEG or PNG file.')).toBeVisible()
  await expect(page.getByRole('button', { name: /mine\.pdf/ })).toHaveCount(0)

  // One larger than any form of the app is cut off.
  const status = await page.evaluate(async () => {
    const { accessToken } = await (await fetch('/api/v1/auth/session/refresh', { method: 'POST' })).json()
    const body = new FormData()
    body.append('docType', 'RECEIPT')
    body.append('file', new File([new Uint8Array(200_000)], 'large.pdf'))
    const id = location.hash.split('/')[2]
    const sent = await fetch(`/api/v1/claims/${id}/documents`, { method: 'POST', body, headers: { Authorization: `Bearer ${accessToken}` } })
      .then((answer) => answer.status, () => 0)
    const list = await fetch(`/api/v1/claims/${id}/documents`, { headers: { Authorization: `Bearer ${accessToken}` } })
    return { sent, documents: (await list.json()).totalElements }
  })
  expect([0, 413]).toContain(status.sent)
  expect(status.documents).toBe(1)
  expect(baseURL).toContain('127.0.0.1')
})

test('nobody without a visit or a session gets a record', async ({ request }) => {
  expect((await request.get('/api/v1/policies')).status()).toBe(401)
  expect((await request.post('/api/v1/auth/session/refresh')).status()).toBe(401)
  expect((await request.post('/demo/start', { form: { stop: '//example.com' } })).status()).toBe(400)
  expect((await request.get('/demo/gateway.mjs')).status()).toBe(404)
  expect((await request.get('/..%2fpackage.json')).status()).toBe(404)
})

test('the demo serves the production build unchanged, apart from what it adds to the page', async ({ page, request }) => {
  await stop(page, 'Open as Amina')
  const files = readdirSync('dist', { recursive: true, encoding: 'utf8' }).filter((file) => statSync(join('dist', file)).isFile())
  for (const file of files.filter((name) => name !== 'index.html')) {
    const served = await (await request.get(`/${file.split(sep).join('/')}`)).body()
    expect(served.equals(readFileSync(join('dist', file))), file).toBe(true)
  }
  const served = await (await page.request.get('/')).text()
  const own = served
    .replace(/<link rel="stylesheet" href="\/demo\/bar\.css"><script src="\/demo\/bar\.js" defer><\/script>/, '')
    .replace(/<section id="demo-bar"[\s\S]*?<\/section>/, '')
  expect(own).toBe(readFileSync('dist/index.html', 'utf8'))
})

for (const width of [1280, 320]) {
  test(`the guide and the demo’s pages pass axe and do not scroll sideways, ${width} pixels wide`, async ({ page }) => {
    test.slow()
    await page.setViewportSize({ width, height: 820 })
    const scan = async (state: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      expect.soft(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`), state).toEqual([])
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect.soft(over, `${state}: pixels wider than the screen`).toBe(0)
    }
    await page.goto('/demo')
    await scan('guide')
    for (const button of ['Open the policy', 'Open the payment', 'Open the claim', 'Open it as the adjuster', 'Compare two plans']) {
      await stop(page, button)
      await scan(button)
    }
    await stop(page, 'Open the payment')
    await page.getByRole('button', { name: 'Lose the next answer' }).click()
    await page.getByRole('button', { name: 'Pay KES 32,130' }).click()
    await expect(page.getByRole('heading', { name: 'We could not confirm your payment' })).toBeVisible()
    await scan('lost answer')
    await page.goto('/demo')
    await scan('guide with payments')
  })
}

test('nothing covers what has the focus in a comparison, at 200% zoom', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 410 })
  await stop(page, 'Compare two plans')
  await expect(page).toHaveTitle('Compare plans | Miale')
  await expectFocusInView(page)
})

test('the tour can start with the keyboard alone', async ({ page }) => {
  await page.goto('/demo')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Open the policy' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Baobab Lite', level: 1 })).toBeFocused()
  await page.getByRole('link', { name: 'Guide and roles' }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
})
