/** A market of twenty insurers and hundreds of plans: what is on screen first, what a search promises, and what is chosen. */
import type { Page } from '@playwright/test'
import { MARKET, manyPlans } from '../benchmark/fixtures.mjs'
import { expect, expectFocusInView, signIn, tabTo, test } from './fixtures'
import type { Gateway } from './gateway'

const rows = (page: Page) => page.locator('.dash-plans > li')
/** The line above the list. A status with the same words is read aloud. */
const line = (page: Page, words: string) => expect(page.locator('.plan-count p').first()).toHaveText(words)
const insurer = (page: Page) => page.getByRole('combobox', { name: 'Insurer' })
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search by plan, insurer or cover' })
const compare = (page: Page, name: string) => page.getByRole('checkbox', { name: `Compare ${name}`, exact: true })
const lists = (gateway: Gateway) => gateway.calls.filter(({ path }) => /plans$/.test(path)).map(({ path, query }) => path + query.replace(/&size=\d+/, ''))

const PLANS = manyPlans(500)
const LAST = PLANS.at(-1)!
const [FIRST, SECOND] = PLANS as [(typeof PLANS)[number], (typeof PLANS)[number]]
/** The longest name, which is from the middle of the market. */
const LONG = [...PLANS].sort((a, b) => b.name.length - a.name.length)[0]!

async function open(page: Page, gateway: Gateway, plans = 500) {
  gateway.plans = plans
  await signIn(page, 'customer', '/#/plans')
}

test('the first plans and the choice of an insurer do not wait for the rest of the market', async ({ page, gateway }) => {
  gateway.hold = 'page=1'
  await open(page, gateway)
  await line(page, 'Showing 50 of 500 plans.')
  await expect(rows(page)).toHaveCount(50)
  expect(lists(gateway)).toEqual(['/plans?page=0'])
  await expect(insurer(page).locator('option')).toHaveCount(21)

  // The last insurer's plans are on a page that never arrives, and in a list of their own.
  await insurer(page).selectOption(LAST.insurerCode)
  const own = PLANS.filter(({ insurerCode }) => insurerCode === LAST.insurerCode)
  await line(page, `${own.length} plans.`)
  await expect(page.getByRole('heading', { name: LAST.name, exact: true })).toBeVisible()
  expect(lists(gateway)).toEqual(['/plans?page=0', `/insurers/${LAST.insurerCode}/plans?page=0`])
})

test('a search covers a market longer than twenty pages, and says when it has', async ({ page, gateway }) => {
  const plans = manyPlans(2504)
  gateway.hold = 'page=25'
  await open(page, gateway, 2504)
  await line(page, 'Showing 50 of 2504 plans.')
  await search(page).fill(`${plans.at(-1)!.name} signature`)
  await line(page, '0 matching plans so far. 2500 of 2504 plans searched…')
  await expect(page.getByText(/No plans match/)).toHaveCount(0)
  // Leaving ends the request, and coming back asks for that page again.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Claims' }).click()
  await expect(page.getByRole('heading', { name: 'Claims', level: 1 })).toBeVisible()
  gateway.hold = undefined
  await page.goBack()
  await line(page, '1 matching plan.')
  await expect(rows(page)).toHaveCount(1)
  expect(new Set(lists(gateway)).size).toBe(26)
  await search(page).fill('no such cover')
  await expect(page.getByText('No plans match “no such cover”')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(insurer(page)).toBeFocused()
  await line(page, 'Showing 50 of 2504 plans.')
  expect(new Set(lists(gateway)).size).toBe(26)
})

test('a search that stops halfway keeps what it found and offers to go on', async ({ page, gateway }) => {
  await open(page, gateway)
  await line(page, 'Showing 50 of 500 plans.')
  await page.route('**/api/v1/plans?page=3*', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }))
  await search(page).fill('student')
  await expect(page.getByRole('alert')).toContainText('We couldn’t load the rest of the plans')
  const found = PLANS.slice(0, 300).filter(({ name }) => /student/i.test(name)).length
  await line(page, `${found} matching plans so far. 300 of 500 plans searched`)
  await expect(rows(page)).toHaveCount(found)
  await page.unroute('**/api/v1/plans?page=3*')
  await tabTo(page, 'button', 'Try again', 40)
  await page.keyboard.press('Enter')
  const all = PLANS.filter(({ name }) => /student/i.test(name)).length
  await line(page, `${all} matching plans.`)
  await expect(page.locator('.plan-count p').first()).toBeFocused()
  expect(lists(gateway).filter((path) => path === '/plans?page=0')).toHaveLength(1)
})

for (const width of [1280, 320]) {
  test(`plans can be found, ticked and compared with the keyboard alone, ${width} pixels wide`, async ({ page, gateway }) => {
    await page.setViewportSize({ width, height: 820 })
    await open(page, gateway)
    await line(page, 'Showing 50 of 500 plans.')
    await tabTo(page, 'checkbox', `Compare ${FIRST.name}`)
    await page.keyboard.press('Space')
    await expect(page.getByText('Tick one more plan to compare it with.')).toBeVisible()
    await search(page).focus()
    await page.keyboard.type(LONG.name)
    await expect(page.locator('.plan-count p').first()).toHaveText(/^\d+ matching plans?\.$/)
    // The first choice is not on this list, and still says so.
    await expect(page.getByText('1 ticked plan is not in this list')).toBeVisible()
    await tabTo(page, 'checkbox', `Compare ${LONG.name}`, 10)
    await page.keyboard.press('Space')
    await expect(compare(page, LONG.name)).toBeChecked()
    await tabTo(page, 'link', 'Compare 2 plans', 10)
    await page.keyboard.press('Enter')
    const table = page.getByRole('region', { name: 'Plan comparison' })
    for (const { name } of [FIRST, LONG]) await expect(table.getByRole('link', { name, exact: true })).toBeVisible()

    // Back finds the search and both choices.
    await page.goBack()
    await expect(search(page)).toHaveValue(LONG.name)
    await expect(page.getByRole('link', { name: 'Compare 2 plans' })).toBeVisible()
  })
}

test('more plans go on at the first new one', async ({ page, gateway }) => {
  await open(page, gateway)
  const more = page.getByRole('button', { name: 'Show more plans' })
  for (const count of [50, 100]) {
    await more.focus()
    await page.keyboard.press('Enter')
    await expect(rows(page)).toHaveCount(count + 50)
    await expect(page.getByRole('heading', { name: PLANS[count]!.name, exact: true })).toBeFocused()
  }
  expect(lists(gateway)).toEqual(['/plans?page=0', '/plans?page=1'])
})

test('a comparison link reads its own plans and their insurers, and offers others to choose', async ({ page, gateway }) => {
  gateway.plans = 500
  await signIn(page, 'customer', `/#/plans/compare/${LAST.id},${SECOND.id},00000000-0000-4000-8000-000000999999`)
  await expect(page.getByText('1 plan from this link is not on sale and not shown.')).toBeVisible()
  const table = page.getByRole('region', { name: 'Plan comparison' })
  for (const { name } of [LAST, SECOND]) await expect(table.getByRole('link', { name, exact: true })).toBeVisible()
  await line(page, 'Showing 50 of 500 plans.')
  expect(lists(gateway).sort()).toEqual([`/insurers/${LAST.insurerCode}/plans?page=0`, `/insurers/${SECOND.insurerCode}/plans?page=0`, '/plans?page=0'].sort())
  // The one from the end of the market is ticked, although the list below does not reach it.
  await expect(page.getByText('1 ticked plan is not in this list')).toBeVisible()
  await search(page).fill(LONG.name)
  await page.getByRole('checkbox', { name: LONG.name }).check()
  await page.getByRole('link', { name: 'Compare 3 plans' }).click()
  await expect(table.getByRole('link', { name: LONG.name, exact: true })).toBeVisible()
})

for (const [size, viewport] of Object.entries({ '320 pixels wide': { width: 320, height: 820 }, 'at 200% zoom': { width: 640, height: 410 } })) {
  test(`nothing covers what has the focus on a filtered list, ${size}`, async ({ page, gateway }) => {
    await page.setViewportSize(viewport)
    await open(page, gateway)
    // The insurer with the longest name, and enough of its plans to scroll.
    const longest = [...MARKET].sort((a, b) => b.name.length - a.name.length)[0]!
    await insurer(page).selectOption(longest.code)
    await search(page).fill('optical')
    await expect(page.locator('.plan-count p').first()).toHaveText(/^\d+ matching plans\.$/)
    for (const box of [0, 1]) await page.getByRole('checkbox').nth(box).check()
    await page.getByRole('heading', { name: 'Plans', level: 1 }).focus()
    await expectFocusInView(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })
}
