/** The workflows that matter most, through the production build, each against its own fictional gateway. */
import { expect, fillSignIn, signIn, test } from './fixtures'
import { CLAIM, PASSWORD, POLICY, PREMIUM, UNPAID } from './gateway'

test('a customer mistypes the password, signs in, opens a policy and signs out', async ({ page, gateway }) => {
  await page.goto('/')
  await fillSignIn(page, undefined, 'not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  const nav = page.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'Policies' }).click()
  await page.locator(`a[href="#/policies/${POLICY.id}"]`).first().click()
  await expect(page.getByText(POLICY.policyNumber).first()).toBeVisible()
  await expect(page.getByRole('tabpanel')).toContainText('200,000')

  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible()
  await expect.poll(() => gateway.session).toBeNull()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible()
  await expect(page.getByText(POLICY.policyNumber)).toHaveCount(0)
})

test('a long payment history says that it is partial, then loads the rest', async ({ page, gateway }) => {
  gateway.older = 120
  await signIn(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Payments' }).click()
  await expect(page.getByText('These are your 100 newest payments.')).toBeVisible()
  const rows = page.locator('main .dash-list a')
  await expect(rows).toHaveCount(100)
  await page.getByRole('button', { name: 'Load more payments' }).click()
  // The premium, the three payments of the benchmark's customer and the older ones.
  await expect(rows).toHaveCount(124)
  await expect(rows.nth(100)).toBeFocused()
  await expect(page.getByRole('button', { name: 'Load more payments' })).toHaveCount(0)
  await expect(page.getByText('newest payments')).toHaveCount(0)
})

test('a declined premium charges nothing, and trying again pays it once', async ({ page, gateway }) => {
  await signIn(page, 'customer', `/#/policies/${UNPAID}/pay`)
  await page.getByLabel('Make this test payment fail').check()
  await page.getByRole('button', { name: 'Pay KES 32,130' }).click()
  await expect(page.getByRole('heading', { name: 'Payment declined' })).toBeVisible()
  await expect(page.getByText('Nothing was charged')).toBeVisible()

  await page.getByLabel('Make this test payment fail').uncheck()
  await page.getByRole('button', { name: 'Try again: KES 32,130' }).click()
  await expect(page.getByRole('heading', { name: 'Payment complete' })).toBeVisible()

  const [declined, paid, ...more] = gateway.sent('POST', `/payments/${PREMIUM}/pay`)
  expect(more).toEqual([])
  expect(declined!.body).toEqual({ simulate: 'FAIL' })
  expect(paid!.body).toBeUndefined()
  // The first attempt is settled, so its key must not be used for a new charge.
  expect(paid!.key).toBeTruthy()
  expect(paid!.key).not.toBe(declined!.key)
})

test('an adjuster asks the customer for information', async ({ page, gateway }) => {
  await signIn(page, 'staff')
  await page.getByRole('link', { name: CLAIM.claimNumber }).click()
  await page.getByRole('radio', { name: 'Ask for information' }).check()
  await page.getByRole('button', { name: 'Review decision' }).click()
  await expect(page.getByText('Enter what you need from the customer.')).toBeVisible()

  await page.getByLabel('What do you need?').fill('Please add the receipt.')
  await page.getByRole('button', { name: 'Review decision' }).click()
  const dialog = page.getByRole('dialog', { name: 'Send this request?' })
  await expect(dialog).toContainText('Please add the receipt.')
  const path = `/claims/${CLAIM.id}/request-info`
  expect(gateway.sent('POST', path)).toEqual([])
  await dialog.getByRole('button', { name: 'Send request' }).click()

  await expect(page.getByText('Your request was sent.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Waiting for the customer' })).toBeVisible()
  expect(gateway.sent('POST', path).map((call) => call.body)).toEqual([{ message: 'Please add the receipt.' }])
})
