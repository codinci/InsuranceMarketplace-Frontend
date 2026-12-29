import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test as base, expect, type Page, type TestInfo } from '@playwright/test'
import { ADJUSTER, CUSTOMER, Gateway, PASSWORD, PEOPLE, SECRETS } from './gateway'

export { expect }

const html = readFileSync('dist/index.html', 'utf8')
const built = (pattern: RegExp) => {
  const found = pattern.exec(html)?.[1]
  if (!found) throw new Error(`dist/index.html has no ${pattern}`)
  return '**' + found
}
/** The two files that the first page needs, as addresses to intercept. */
export const ENTRY = built(/<script type="module"[^>]* src="([^"]+)"/)
export const LIBRARY = built(/<link rel="modulepreload"[^>]* href="([^"]+)"/)

type Seen = { requests: { method: string; url: string }[]; outside: string[]; errors: string[] }
type Fixtures = {
  gateway: Gateway
  /** What the browser did. A test that breaks the app on purpose empties `errors` itself. */
  seen: Seen
}

export const test = base.extend<Fixtures>({
  gateway: async ({}, use) => use(new Gateway()),
  seen: [
    async ({ context, page, gateway, baseURL }, use, info) => {
      const seen: Seen = { requests: [], outside: [], errors: [] }
      context.on('request', (request) => seen.requests.push({ method: request.method(), url: request.url() }))
      page.on('pageerror', (error) => seen.errors.push(error.message))
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (url.origin !== baseURL) {
          seen.outside.push(url.origin)
          return route.abort()
        }
        return url.pathname.startsWith('/api/') ? gateway.handle(route) : route.continue()
      })

      await use(seen)

      const problems = {
        'requests to other sites': seen.outside,
        'requests without a fixture': gateway.unanswered,
        'uncaught errors': seen.errors,
        'forms the browser sent itself': seen.requests.filter((r) => r.method !== 'GET' && !new URL(r.url).pathname.startsWith('/api/')),
        'secrets in an address': seen.requests.filter((r) => SECRETS.some((secret) => decodeURIComponent(r.url).includes(secret))),
      }
      const found = Object.fromEntries(Object.entries(problems).filter(([, list]) => list.length))
      if (info.status !== info.expectedStatus || Object.keys(found).length) await keepEvidence(page, info, seen, gateway, found)
      expect(found).toEqual({})
    },
    { auto: true },
  ],
})

/** All that CI uploads: a picture with emptied fields, and the requests without their bodies, headers and queries. */
async function keepEvidence(page: Page, info: TestInfo, seen: Seen, gateway: Gateway, problems: object) {
  const folder = join(info.project.outputDir, 'evidence')
  const file = join(folder, `${info.titlePath.join(' ').replace(/[^\w]+/g, '-')}-${info.project.name}`)
  mkdirSync(folder, { recursive: true })
  const report = {
    test: info.titlePath.join(' > '),
    status: info.status,
    errors: info.errors.map((error) => error.message),
    problems,
    requests: seen.requests.map(({ method, url }) => `${method} ${new URL(url).pathname}`),
    answered: gateway.calls.length,
  }
  writeFileSync(`${file}.json`, redact(JSON.stringify(report, null, 2)))
  try {
    await page.evaluate(() => document.querySelectorAll<HTMLInputElement>('input, textarea').forEach((field) => (field.value = '')))
    await page.screenshot({ path: `${file}.png`, timeout: 5000 })
  } catch {
    // The page may be gone. The report above is still there.
  }
}

export const redact = (text: string) =>
  [...SECRETS, ...PEOPLE]
    .reduce((rest, secret) => rest.replaceAll(secret, '[redacted]'), text)
    .replace(/[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '[token]')

/** Safari's engine. Its Tab key passes links by unless a person asks for them, and a click does not focus what it hits. */
export const isWebKit = (page: Page) => page.context().browser()!.browserType().name() === 'webkit'

/**
 * Tabs forward until this has the focus. Fails if it takes more stops than a person would put up with. In Safari that is
 * so for everything but links. Those take Option and Tab, which Playwright's WebKit does not know, so there this checks
 * that a link can have the focus, and gives it.
 */
export async function tabTo(page: Page, role: 'link' | 'button' | 'radio' | 'checkbox' | 'textbox', name: string | RegExp, most = 40) {
  const target = page.getByRole(role, { name }).first()
  if (role === 'link' && isWebKit(page) && process.platform !== 'linux') {
    await target.focus()
    return expect(target).toBeFocused()
  }
  for (let i = 0; i <= most; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab did not reach ${name} in ${most} stops`)
}

/** Goes through the page with Tab and back, and expects to see each thing that gets the focus. */
export async function expectFocusInView(page: Page) {
  const stops = await page.locator('main :is(a[href], button, input, textarea, select, summary, [tabindex="0"])').count()
  expect(stops).toBeGreaterThan(1)
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < stops + 2; i++) {
      await page.keyboard.press(key)
      const covered = await page.evaluate(async () => {
        // Firefox glides to what has the focus, so wait until the page stands still.
        for (let before = NaN, still = 0; still < 3; before = scrollY) {
          await new Promise(requestAnimationFrame)
          still = scrollY === before ? still + 1 : 0
        }
        const focused = document.activeElement!
        if (!focused.closest('main')) return ''
        const { left, right, top, bottom } = focused.getBoundingClientRect()
        // Something as tall as the screen only has to show a part.
        if (bottom - top > innerHeight / 2) return bottom > 40 && top < innerHeight - 40 ? '' : focused.tagName
        const seen = (y: number) => {
          const there = document.elementFromPoint((left + right) / 2, y)
          return !!there && (focused.contains(there) || there.contains(focused))
        }
        return seen(top + 2) && seen(bottom - 2) ? '' : `${focused.tagName} ${focused.textContent?.slice(0, 40)} at ${Math.round(top)}–${Math.round(bottom)}`
      })
      expect.soft(covered, `${key}, stop ${i + 1}`).toBe('')
    }
  }
}

export async function fillSignIn(page: Page, email = CUSTOMER, password = PASSWORD) {
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
}

export async function signIn(page: Page, who: 'customer' | 'staff' = 'customer', address = '/') {
  await page.goto(address)
  await fillSignIn(page, who === 'staff' ? ADJUSTER : CUSTOMER)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}
