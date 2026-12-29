/**
 * Takes the README's pictures from the demo, so they can be made again after a change:
 *   npm run demo              in one terminal
 *   npm run demo:pictures     in another
 */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:4180'
const folder = fileURLToPath(new URL('../docs/tour/', import.meta.url))
mkdirSync(folder, { recursive: true })

const browser = await chromium.launch()
const wide = { width: 1100, height: 700 }

async function visit(viewport = wide) {
  const context = await browser.newContext({ baseURL: base, viewport, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const open = async (button) => {
    await page.goto('/demo')
    await page.getByRole('button', { name: button }).click()
    await page.getByRole('navigation', { name: 'Main' }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.dash-loading'))
  }
  const shoot = async (name, options) => {
    await page.evaluate(() => document.fonts.ready)
    await page.mouse.move(0, 0)
    await page.screenshot({ path: `${folder}${name}.png`, ...options })
  }
  return { context, page, open, shoot }
}

const pay = (page) => page.getByRole('button', { name: /^Pay KES/ }).click()

{
  const { context, page, open, shoot } = await visit()
  await open('Open the policy')
  await shoot('upcoming')
  await open('Compare two plans')
  await page.getByRole('rowgroup').filter({ hasText: 'Who can join' }).last().evaluate((row) => row.nextElementSibling.scrollIntoView())
  await page.evaluate(() => scrollBy(0, -96))
  await shoot('compare')
  await open('Open the claim')
  await shoot('claim')
  await page.getByLabel('File', { exact: true }).click()
  await page.getByRole('button', { name: /^Upload \d/ }).click()
  await page.getByRole('button', { name: 'Send response' }).click()
  await page.getByText('Response sent').waitFor()
  await open('Open it as the adjuster')
  await page.getByRole('radio', { name: 'Approve' }).check()
  await page.getByRole('radio', { name: 'The full payable amount' }).check()
  await page.getByRole('heading', { name: 'Documents' }).evaluate((heading) => heading.scrollIntoView())
  await shoot('decision')
  await context.close()
}

/** The two ways a payment can go wrong, and the end of both, each on a phone. */
const phone = { width: 390, height: 1500 }
async function outcome(page, name) {
  await page.evaluate(() => document.activeElement?.blur())
  await page.mouse.move(0, 0)
  await page.waitForTimeout(300)
  const { x, y, width, height } = await page.locator('.dash-pay').evaluate((part) => {
    const { x, y, width, height } = part.getBoundingClientRect()
    return { x: x + scrollX, y: y + scrollY, width, height }
  })
  await page.screenshot({ path: `${folder}${name}.png`, fullPage: true, clip: { x: x - 16, y: y - 16, width: width + 32, height: height + 32 } })
}
{
  const { context, page, open } = await visit(phone)
  await open('Open the payment')
  await page.getByLabel('Make this test payment fail').check()
  await pay(page)
  await page.getByRole('heading', { name: 'Payment declined' }).waitFor()
  await outcome(page, 'declined')
  await context.close()
}
{
  const { context, page, open, shoot } = await visit(phone)
  await open('Open the payment')
  await page.getByRole('button', { name: 'Lose the next answer' }).click()
  await page.getByText('will be lost').waitFor()
  await pay(page)
  await page.getByRole('heading', { name: 'We could not confirm your payment' }).waitFor()
  await outcome(page, 'unconfirmed')
  await page.getByRole('button', { name: 'Repeat the same payment' }).click()
  await page.getByRole('heading', { name: 'Payment complete' }).waitFor()
  await page.goto('/demo')
  await page.setViewportSize(wide)
  await page.getByRole('heading', { name: 'What the payment provider saw' }).evaluate((heading) => heading.scrollIntoView({ block: 'center' }))
  await shoot('ledger', { clip: await around(page) })
  await context.close()
}

/** What someone who is signed in sees when the app's code does not arrive. */
{
  const { context, page, open, shoot } = await visit({ width: 760, height: 420 })
  await open('Open as Amina')
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) => route.abort())
  await page.goto('/')
  await page.reload()
  await page.getByRole('heading', { name: 'Miale did not load' }).waitFor()
  await shoot('recovery')
  await context.close()
}
await browser.close()
console.log(`The pictures are in ${folder}`)

/** The provider's list with its heading. */
async function around(page) {
  const top = await page.getByRole('heading', { name: 'What the payment provider saw' }).boundingBox()
  const list = await page.locator('dl').boundingBox()
  return { x: top.x - 16, y: top.y - 16, width: top.width + 32, height: list.y + list.height - top.y + 28 }
}
