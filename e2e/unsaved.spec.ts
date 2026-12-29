/** What happens to answers that are not saved: by a link, with Back, on a reload and when the session ends. */
import type { Page } from '@playwright/test'
import { expect, fillSignIn, isWebKit, signIn, test } from './fixtures'
import { ADJUSTER, CLAIM, DRAFT, POLICY } from './gateway'

const ID_NUMBER = 'MADEUP12345'
const ILLNESS = 'A made-up illness'

const menu = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 })
const question = (page: Page) => page.getByRole('dialog', { name: 'Leave without saving?' })
const waiting = (page: Page) => page.getByRole('group', { name: 'Not saved yet' })
const place = (page: Page) => page.evaluate(() => location.hash)

/** Reloads, and says whether the browser asked first. */
async function reload(page: Page, answer: 'stay' | 'leave' = 'leave') {
  let asked = false
  const onDialog = (dialog: import('@playwright/test').Dialog) => {
    asked = dialog.type() === 'beforeunload'
    return answer === 'stay' ? dialog.dismiss() : dialog.accept()
  }
  page.on('dialog', onDialog)
  if (answer === 'stay') {
    await page.evaluate(() => void setTimeout(() => location.reload()))
    await expect.poll(() => asked).toBe(true)
  } else await page.reload()
  page.off('dialog', onDialog)
  return asked
}

/** Nothing that was typed may reach storage, the address or the title. */
async function expectNothingKept(page: Page) {
  const kept = await page.evaluate(async () =>
    JSON.stringify([
      { ...localStorage }, { ...sessionStorage }, document.cookie, location.href, document.title, history.state,
      await indexedDB.databases(), await caches.keys(),
    ]),
  )
  for (const secret of [ID_NUMBER, ILLNESS]) expect(kept).not.toContain(secret)
}

async function openProfile(page: Page) {
  await signIn(page)
  await page.getByRole('link', { name: /^Your account/ }).click()
  await page.locator('a[href="#/account/edit"]').click()
  await expect(heading(page, 'Insurance profile')).toBeVisible()
}

async function editDraft(page: Page) {
  await signIn(page)
  await menu(page, 'Claims').click()
  await page.getByRole('link', { name: 'Continue this draft' }).click()
  await page.getByRole('link', { name: 'Edit details' }).click()
  await page.getByLabel('Describe what happened').click()
  await page.getByLabel('Describe what happened').fill(ILLNESS)
}

test('a form that would be lost stays until the customer agrees to leave it', async ({ page }) => {
  await openProfile(page)
  // Untouched, it lets go at once.
  await page.goBack()
  await expect(heading(page, 'Account')).toBeVisible()
  await page.goForward()

  const number = page.getByLabel('National ID or passport number')
  await number.click()
  await number.fill(ID_NUMBER)
  const form = await place(page)
  const steps = await page.evaluate(() => history.length)

  for (const leave of [
    () => page.goBack(),
    () => menu(page, 'Plans').click(),
    () => page.getByRole('link', { name: 'Cancel' }).click(),
    () => page.evaluate(() => void (location.hash = '#/payments')),
    () => page.evaluate(() => history.go(-2)),
  ]) {
    await leave()
    await expect(question(page)).toContainText('Your insurance profile is not saved.')
    await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
    await question(page).getByRole('button', { name: 'Keep editing' }).click()
    await expect(question(page)).toHaveCount(0)
    await expect.poll(() => place(page)).toBe(form)
    await expect(number).toHaveValue(ID_NUMBER)
  }
  // Staying has gone back to the same place, so the way back is as long as before.
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(steps + 1)
  await expectNothingKept(page)

  await page.goBack()
  await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect.poll(() => place(page)).toBe(form)
  await page.goBack()
  await question(page).getByRole('button', { name: 'Leave and discard' }).click()
  await expect(heading(page, 'Account')).toBeVisible()
  expect(await place(page)).toBe('#/account')
  expect(await reload(page)).toBe(false)
  await expect(heading(page, 'Account')).toBeVisible()
})

test('a reload asks first while a form has answers, and not after they are saved', async ({ page, gateway }) => {
  await openProfile(page)
  const number = page.getByLabel('National ID or passport number')
  await number.click()
  await number.fill(ID_NUMBER)
  expect(await reload(page, 'stay')).toBe(true)
  await expect(number).toHaveValue(ID_NUMBER)

  await page.getByLabel('Date of birth').fill('1990-06-15')
  await page.getByRole('radio', { name: 'Female' }).check()
  await page.getByLabel('Phone number').fill('+254700000000')
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(heading(page, 'Account')).toBeVisible()
  await expect(question(page)).toHaveCount(0)
  expect(gateway.sent('PUT', '/me/profile')).toHaveLength(1)
  await expectNothingKept(page)
  expect(await reload(page)).toBe(false)
})

test('a changed draft waits while other pages are open, and says when the saved one was saved', async ({ page, gateway }) => {
  gateway.draft.updatedAt = '2026-12-01T08:15:00Z'
  await editDraft(page)
  await expect(page.getByText('The draft that you saved on 1 Dec 2026, 11:15 stays as it is.')).toBeVisible()

  // Nothing is lost by leaving, so nothing asks.
  await page.goBack()
  await expect(page.getByText('This draft was last saved on 1 Dec 2026, 11:15.')).toBeVisible()
  await expect(waiting(page)).toContainText('The changes to your claim are not saved.')
  await menu(page, 'Payments').click()
  await expect(waiting(page)).not.toContainText(ILLNESS)
  await expectNothingKept(page)
  expect(await reload(page, 'stay')).toBe(true)

  await waiting(page).getByRole('link', { name: 'Continue' }).click()
  await expect(page.getByLabel('Describe what happened')).toHaveValue(ILLNESS)
  await page.getByRole('button', { name: 'Save draft and continue' }).click()
  await expect(page.getByText('This draft was last saved on')).toBeVisible()
  await expect(page.getByText('1 Dec 2026, 11:15')).toHaveCount(0)
  await expect(waiting(page)).toHaveCount(0)
  expect(gateway.sent('PUT', `/claims/${DRAFT.id}`).map((call) => call.body.description)).toEqual([ILLNESS])
  expect(await reload(page)).toBe(false)
})

test('discarding a changed draft asks first and leaves the saved one alone', async ({ page, gateway }) => {
  await editDraft(page)
  const discard = page.getByRole('link', { name: 'Discard changes' })
  const asked = page.getByRole('dialog', { name: 'Discard your answers?' })
  // A click in Safari leaves the focus where it was, so there is nothing to give back. With a key there is.
  await (isWebKit(page) ? discard.press('Enter') : discard.click())
  await asked.getByRole('button', { name: 'Keep them' }).click()
  await expect(page.getByLabel('Describe what happened')).toHaveValue(ILLNESS)
  await expect(discard).toBeFocused()
  await discard.click()
  await asked.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(page.getByText('This draft was last saved on')).toBeVisible()
  await expect(waiting(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Edit details' }).click()
  await expect(page.getByLabel('Describe what happened')).toHaveValue(DRAFT.description)
  // Without a change there is nothing to ask about.
  await discard.click()
  await expect(page.getByText('This draft was last saved on')).toBeVisible()
  expect(gateway.calls.filter((call) => call.method === 'PUT')).toEqual([])
})

test('a new claim can be discarded from another page', async ({ page }) => {
  await signIn(page, 'customer', `/#/policies/${POLICY.id}/claim`)
  await page.getByLabel('Describe what happened').click()
  await page.getByLabel('Describe what happened').fill(ILLNESS)
  await menu(page, 'Policies').click()
  await waiting(page).getByRole('button', { name: 'Discard' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(waiting(page)).toHaveCount(0)
  expect(await reload(page)).toBe(false)
})

test('a chosen file is not lost to a link or to Refresh', async ({ page }) => {
  await signIn(page, 'customer', `/#/claims/${DRAFT.id}`)
  const file = page.getByLabel('File')
  await file.setInputFiles({ name: 'receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') })
  for (const button of [page.getByRole('button', { name: 'Refresh' }), menu(page, 'Policies')]) {
    await button.click()
    await expect(question(page)).toContainText('The file you chose is not uploaded.')
    await question(page).getByRole('button', { name: 'Keep editing' }).click()
    await expect(page.getByRole('button', { name: /^Upload \d/ })).toBeVisible()
  }
})

for (const [how, end] of [
  ['signing out', (page: Page) => page.getByRole('button', { name: 'Sign out' }).first().click()],
  ['a session that ended', (page: Page) => page.getByRole('button', { name: 'Save profile' }).click()],
  [
    'someone else signing in from another tab',
    async (page: Page) => {
      const other = await page.context().newPage()
      await other.goto('/')
      await other.getByRole('button', { name: 'Sign out' }).first().click()
      await fillSignIn(other, ADJUSTER)
      await other.getByRole('button', { name: 'Sign in' }).click()
      await expect(heading(other, 'Claims queue')).toBeVisible()
    },
  ],
] as const) {
  test(`${how} closes an unfinished form without a question and forgets it`, async ({ page, gateway }) => {
    await openProfile(page)
    await page.getByLabel('National ID or passport number').click()
    await page.getByLabel('National ID or passport number').fill(ID_NUMBER)
    await page.getByLabel('Date of birth').fill('1990-06-15')
    await page.getByRole('radio', { name: 'Female' }).check()
    await page.getByLabel('Phone number').fill('+254700000000')
    if (how === 'a session that ended') gateway.session = null
    await end(page)
    await expect(heading(page, 'Sign in')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await place(page)).toBe('')
    await expectNothingKept(page)
    expect(await reload(page)).toBe(false)
  })
}

test('signing out works while the question is open', async ({ page, context }) => {
  await openProfile(page)
  await page.getByLabel('Phone number').click()
  await page.getByLabel('Phone number').fill('+254700000000')
  await page.goBack()
  await expect(question(page)).toBeVisible()
  const other = await context.newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Sign out' }).first().click()
  await expect(heading(page, 'Sign in')).toBeVisible()
  await expect(question(page)).toHaveCount(0)
})

test('an adjuster is asked before a decision is lost, and not after it is sent', async ({ page }) => {
  await signIn(page, 'staff')
  await page.getByRole('link', { name: CLAIM.claimNumber }).click()
  await page.getByRole('radio', { name: 'Ask for information' }).check()
  await page.getByLabel('What do you need?').fill('Please add the receipt.')
  await page.goBack()
  await expect(question(page)).toContainText('Your decision is not sent.')
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  await expect(page.getByLabel('What do you need?')).toHaveValue('Please add the receipt.')
  await page.getByRole('button', { name: 'Review decision' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText('Your request was sent.')).toBeVisible()
  await page.goBack()
  await expect(heading(page, 'Claims queue')).toBeVisible()
  expect(await reload(page)).toBe(false)
})
