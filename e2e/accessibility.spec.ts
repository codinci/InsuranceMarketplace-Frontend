/** Automatic WCAG A and AA checks, and no sideways scrolling, on a wide and a narrow screen. Not a conformance claim. */
import { AxeBuilder } from '@axe-core/playwright'
import { type Page } from '@playwright/test'
import { ENTRY, expect, signIn, test } from './fixtures'
import { CLAIM, POLICY, RESET_TOKEN, UNPAID } from './gateway'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function scan(page: Page, state: string) {
  await expect(page.locator('.dash-loading')).toHaveCount(0)
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const found = violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`)
  expect.soft(found, `${state}: accessibility`).toEqual([])
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect.soft(over, `${state}: pixels wider than the screen`).toBe(0)
}

const heading = (page: Page, name: string | RegExp) => expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()

for (const width of [1280, 320]) {
  test.describe(`${width} pixels wide`, () => {
    test.use({ viewport: { width, height: 820 } })

    test('before signing in', async ({ page }) => {
      await page.goto('/')
      await heading(page, 'Sign in')
      await scan(page, 'sign in')
      await page.getByRole('button', { name: 'Need help?' }).click()
      await scan(page, 'help')
      await page.getByRole('button', { name: 'Close' }).click()
      await page.getByRole('button', { name: 'Create account' }).click()
      await heading(page, 'Create account')
      await scan(page, 'create account')
      await page.goto(`/#/reset-password?token=${RESET_TOKEN}`)
      await heading(page, 'Choose a new password')
      await scan(page, 'new password')
    })

    test('when the app does not load', async ({ page }) => {
      await page.route(ENTRY, (route) => route.abort())
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'Miale did not load' })).toBeVisible()
      await scan(page, 'above the form')
      await page.goto(`/#/reset-password?token=${RESET_TOKEN}`)
      await page.reload()
      await expect(page.getByLabel('Email address')).toBeHidden()
      await scan(page, 'reset link')
    })

    test('a customer’s pages', async ({ page, gateway }) => {
      gateway.older = 120
      await signIn(page)
      const pages: [string, string | RegExp][] = [
        ['', /./],
        ['policies', 'Policies'],
        [`policies/${POLICY.id}`, /./],
        [`policies/${UNPAID}/pay`, 'Pay your premium'],
        ['claims', 'Claims'],
        ['payments', 'Payments'],
        ['plans', 'Plans'],
        ['inbox', 'Inbox'],
      ]
      for (const [place, name] of pages) {
        await page.goto(`/#/${place}`)
        await heading(page, name)
        await scan(page, place || 'overview')
      }
    })

    test('answers that are not saved', async ({ page }) => {
      await signIn(page, 'customer', `/#/policies/${POLICY.id}/claim`)
      await page.getByLabel('Describe what happened').fill('Made up')
      await page.goto('/#/account')
      await heading(page, 'Account')
      await expect(page.getByRole('group', { name: 'Not saved yet' })).toBeVisible()
      await scan(page, 'notice')
      await page.goto('/#/account/edit')
      await page.getByLabel('Phone number').fill('+254700000000')
      await page.goBack()
      await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toBeVisible()
      await scan(page, 'question')
    })

    test('a claim decision', async ({ page }) => {
      await signIn(page, 'staff')
      await heading(page, /queue|claims/i)
      await scan(page, 'queue')
      await page.getByRole('link', { name: CLAIM.claimNumber }).click()
      await heading(page, CLAIM.claimNumber)
      await page.getByRole('radio', { name: 'Ask for information' }).check()
      await page.getByRole('button', { name: 'Review decision' }).click()
      await expect(page.getByText('Enter what you need from the customer.')).toBeVisible()
      await scan(page, 'claim with a form error')
      await page.getByLabel('What do you need?').fill('Please add the receipt.')
      await page.getByRole('button', { name: 'Review decision' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await scan(page, 'confirmation')
    })
  })
}

test('a policy can be reached and signed out of with the keyboard alone', async ({ page }) => {
  const tabTo = async (name: string | RegExp, role: 'link' | 'button') => {
    const target = page.getByRole(role, { name }).first()
    for (let i = 0; i < 40; i++) {
      if (await target.evaluate((element) => element === document.activeElement)) return
      await page.keyboard.press('Tab')
    }
    throw new Error(`Tab never reached ${name}`)
  }
  await page.goto('/')
  await page.getByLabel('Email address').focus()
  await page.keyboard.type('acacia@example.com')
  await page.keyboard.press('Tab')
  await page.keyboard.type('a-made-up-password')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await tabTo('Policies', 'link')
  await page.keyboard.press('Enter')
  await heading(page, 'Policies')
  await expect(page.getByRole('heading', { name: 'Policies', level: 1 })).toBeFocused()
  await tabTo('Sign out', 'button')
  await page.keyboard.press('Enter')
  await heading(page, 'Sign in')
})
