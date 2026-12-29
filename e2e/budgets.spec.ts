/**
 * What each main page may download and ask for, on a phone. Sizes and counts are the same on every computer, so they
 * can stop a pull request, and times are not, so they cannot (see benchmark/README.md). A new number has to be written
 * into budgets.json on purpose, where a reviewer sees it:
 *
 *   npm run build && npm run budgets:update
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { manyPlans } from '../benchmark/fixtures.mjs'
import { expect, fillSignIn, test } from './fixtures'
import { ADJUSTER, CLAIM, CUSTOMER, DRAFT, POLICY } from './gateway'

/** Bytes with gzip for text, and what the gateway sends as it is, because it does not compress. */
type Budget = { bytes: Record<string, number>; files: number; api: number }
const FILE = 'benchmark/budgets.json'
/** The same change in weight that the benchmark asks to explain. zlib versions differ by far less. */
const SPARE = 1.1
const budgets: Record<string, Budget> = JSON.parse(readFileSync(FILE, 'utf8'))
const measured: Record<string, Budget> = {}
let update = false

// One after another in one process, so that an update writes all of them.
test.describe.configure({ mode: 'default' })
test.use({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true })

const KINDS: Record<string, string> = { '.js': 'js', '.css': 'css', '.woff2': 'font', '.avif': 'image', '.webp': 'image', '.svg': 'image' }

/** Counts what the page asks for. A file counts once, because browsers keep it and its name changes with its contents. */
function meter(page: Page) {
  const had = new Set<string>()
  let paths = new Set<string>()
  let open = 0
  let last = Date.now()
  let answers: Promise<number>[] = []
  page.on('request', (request) => {
    open++
    last = Date.now()
    const { pathname } = new URL(request.url())
    if (!pathname.startsWith('/api/')) paths.add(pathname)
  })
  const done = () => {
    open--
    last = Date.now()
  }
  page.on('requestfinished', done)
  page.on('requestfailed', done)
  page.on('response', (response) => {
    if (new URL(response.url()).pathname.startsWith('/api/')) answers.push(response.body().then((body) => body.length, () => 0))
  })
  return {
    /** Everything since the last call. */
    async take(name: string) {
      await expect(page.locator('.dash-loading')).toHaveCount(0)
      await expect.poll(() => open === 0 && Date.now() - last > 500, { intervals: [100] }).toBe(true)
      const files = [...paths].filter((path) => path === '/' || !had.has(path))
      files.forEach((path) => had.add(path))
      const bytes: Record<string, number> = { html: 0, js: 0, css: 0, font: 0, image: 0, api: 0 }
      for (const path of files) {
        const kind = path === '/' ? 'html' : KINDS[extname(path)]
        if (!kind) throw new Error(`${path} has no budget. Add its kind.`)
        const body = readFileSync(join('dist', path === '/' ? 'index.html' : path))
        bytes[kind]! += /\.(js|css|svg)$/.test(path) || path === '/' ? gzipSync(body, { level: 9 }).length : body.length
      }
      const data = await Promise.all(answers)
      bytes.api = data.reduce((sum, size) => sum + size, 0)
      measured[name] = { bytes, files: files.length, api: data.length }
      paths = new Set()
      answers = []
      if (!update) check(name)
    },
  }
}

const total = ({ bytes }: Budget) => Object.values(bytes).reduce((sum, size) => sum + size, 0)

function check(name: string) {
  const now = measured[name]!
  const budget = budgets[name]
  if (!budget) throw new Error(`${name} has no budget. Run "npm run budgets:update".`)
  const story = `${name}: ${JSON.stringify(now)}, budget ${JSON.stringify(budget)}`
  expect.soft(now.api, `gateway requests on ${story}`).toBeLessThanOrEqual(budget.api)
  expect.soft(now.files, `files on ${story}`).toBeLessThanOrEqual(budget.files)
  expect.soft(now.bytes.js, `scripts on ${story}`).toBeLessThanOrEqual(budget.bytes.js! * SPARE)
  expect.soft(total(now), `all bytes on ${story}`).toBeLessThanOrEqual(total(budget) * SPARE)
}

test.beforeAll(({}, info) => {
  update = info.config.updateSnapshots === 'all'
  if (update && process.env.CI) throw new Error('CI compares with the budgets and never writes them.')
})
test.afterAll(() => {
  if (update) writeFileSync(FILE, JSON.stringify(measured, null, 2) + '\n')
})

/** With the keyboard and without a pointer, because pointing at a link fetches the page behind it. */
async function enter(page: Page, email = CUSTOMER) {
  await fillSignIn(page, email)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}
const click = (page: Page, selector: string) => page.locator(selector).first().dispatchEvent('click')
const heading = (page: Page, name: string | RegExp) => expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()

test('a customer’s first visit, the pages they open next and a reload', async ({ page }) => {
  const use = meter(page)
  await page.goto('/')
  await use.take('sign-in')
  await enter(page)
  await expect(page.getByRole('heading', { name: 'Acacia Standard' })).toBeVisible()
  await use.take('overview, after sign-in')
  await click(page, `a[href="#/policies/${POLICY.id}"]`)
  await expect(page.getByRole('tabpanel')).toBeVisible()
  await use.take('a policy, next')
  await click(page, 'nav a[href="#/claims"]')
  await heading(page, 'Claims')
  await use.take('claims, next')
  await click(page, `a[href="#/claims/${DRAFT.id}"]`)
  await expect(page.getByRole('heading', { name: 'Supporting documents' })).toBeVisible()
  await use.take('a claim, next')
  await click(page, 'nav a[href="#/plans"]')
  await heading(page, 'Plans')
  await use.take('plans, next')
  await click(page, 'nav a[href="#/"]')
  await heading(page, /./)
  await use.take('overview, again')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Acacia Standard' })).toBeVisible()
  await use.take('overview, reload')
})

test('a customer with 500 plans, 500 claims and 250 payments', async ({ page, gateway }) => {
  gateway.plans = 500
  gateway.claimCount = 500
  gateway.older = 246
  const use = meter(page)
  await page.goto('/')
  await enter(page)
  await expect(page.getByRole('heading', { name: 'Acacia Standard' })).toBeVisible()
  await use.take('long lists: overview, with sign-in')
  await click(page, 'nav a[href="#/payments"]')
  await expect(page.locator('main .dash-list a')).toHaveCount(100)
  await use.take('long lists: payments, next')
  await click(page, '.dash-more + button')
  await expect(page.locator('main .dash-list a')).toHaveCount(200)
  await use.take('long lists: more payments')
  await click(page, 'nav a[href="#/plans"]')
  await expect(page.locator('.dash-plans > li')).toHaveCount(50)
  await use.take('long lists: plans, next')
  await page.getByRole('searchbox').fill(manyPlans(500).at(-1)!.name)
  await expect(page.locator('.plan-count p').first()).toHaveText('1 matching plan.')
  await use.take('long lists: a search of every plan')
})

test('an adjuster’s queue and a claim', async ({ page }) => {
  const use = meter(page)
  await page.goto('/')
  await enter(page, ADJUSTER)
  await expect(page.getByRole('link', { name: CLAIM.claimNumber })).toBeVisible()
  await use.take('staff: queue, with sign-in')
  await click(page, `a[href="#/claims/${CLAIM.id}"]`)
  await expect(page.getByRole('heading', { name: 'Your decision' })).toBeVisible()
  await use.take('staff: a claim, next')
})
