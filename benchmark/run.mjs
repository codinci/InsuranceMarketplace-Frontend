/**
 * Compares production builds as a phone on a slow connection would load them. See README.md in this folder. These are
 * lab times from one computer. They say which of two builds is faster, and not how long a real customer waits.
 *
 *   node benchmark/run.mjs --out results.json before=path/to/dist after=dist
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readdirSync, readFileSync, existsSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { answer, CUSTOMERS, MARKET } from './fixtures.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i < 0 ? fallback : args.splice(i, 2)[1]
}
const RUNS = Number(option('runs', 9))
const ENCODING = option('encoding', 'gzip')
const OUT = option('out', 'benchmark-results.json')
const ONLY = option('only', '')
const SHOTS = option('shots', '')
const builds = args.map((entry) => entry.split('='))
if (!builds.length) throw new Error('Name at least one build: before=path/to/dist')
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '@playwright/test')

/** Lighthouse's mobile preset, applied by the browser: Moto G Power size, slow 4G, and a processor four times slower. */
const PHONE = { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true }
const NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }
const CPU = 4
const API_DELAY = 40
const QUIET = 2000
/** A change in weight that needs an explanation before anyone accepts it. */
const HEAVIER = 0.1

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2' }
const squeeze = { gzip: (body) => gzipSync(body, { level: 9 }), br: (body) => brotliCompressSync(body), none: (body) => body }[ENCODING]

/** Text is compressed, images and fonts already are, and API answers are not because the gateway does not compress them. */
function serve(dist) {
  const files = new Map()
  const load = (path) => {
    const file = join(dist, path === '/' ? 'index.html' : path)
    if (!files.has(path) && existsSync(file) && statSync(file).isFile()) {
      const text = /\.(html|js|css|svg)$/.test(file)
      const body = readFileSync(file)
      files.set(path, {
        body: text ? squeeze(body) : body,
        headers: {
          'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
          'Cache-Control': path === '/' ? 'no-cache' : 'public, max-age=31536000, immutable',
          ...(text && ENCODING !== 'none' ? { 'Content-Encoding': ENCODING } : {}),
        },
      })
    }
    return files.get(path)
  }
  load('/')
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    if (url.pathname.startsWith('/api/')) {
      let body = ''
      for await (const chunk of request) body += chunk
      // The refresh cookie holds the name of the customer here, and lets a reload reopen the session.
      const signIn = url.pathname.endsWith('/auth/session')
      const reopen = url.pathname.endsWith('/auth/session/refresh')
      const who = /refresh_session=(\w+)/.exec(request.headers.cookie)?.[1]
      const [status, value] = reopen
        ? who
          ? answer('POST', new URL('/api/v1/auth/session', url), {}, JSON.stringify({ email: `${who}@` }))
          : [401, { code: 'INVALID_REFRESH_TOKEN' }]
        : answer(request.method, url, request.headers, body)
      if (signIn && request.method === 'POST' && status === 200) {
        response.setHeader('Set-Cookie', `refresh_session=${JSON.parse(body).email.split('@')[0]}; Path=/api/v1/auth/session; HttpOnly; SameSite=Strict`)
      }
      await new Promise((done) => setTimeout(done, API_DELAY))
      const text = value === undefined ? '' : JSON.stringify(value)
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(text) }).end(text)
      return
    }
    const found = load(url.pathname)
    if (!found) return void response.writeHead(404).end()
    response.writeHead(200, { ...found.headers, 'Content-Length': found.body.length }).end(found.body)
  })
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ server, origin: `http://127.0.0.1:${server.address().port}` })))
}

/** Runs in the page before its own code. Times are milliseconds since navigation began, taken after the frame was drawn. */
function observe() {
  const seen = (window.__bench = { lcp: 0, lcpOf: '', cls: 0, blocked: 0 })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      seen.lcp = entry.startTime
      seen.lcpOf = `${entry.element?.tagName ?? ''} ${entry.url ? entry.url.split('/').pop() : 'text'}`
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) if (!entry.hadRecentInput) seen.cls += entry.value
  }).observe({ type: 'layout-shift', buffered: true })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) seen.blocked += Math.max(0, entry.duration - 50)
  }).observe({ type: 'longtask', buffered: true })
  const visible = (selector) => {
    const box = document.querySelector(selector)?.getBoundingClientRect()
    return !!box && box.width > 0 && box.height > 0
  }
  const checks = {
    // The form is drawn and the app has taken it over, whichever library drew it.
    interactive: () => {
      const root = document.getElementById('root')
      return visible('form') && Object.getOwnPropertyNames(root).some((key) => /^(__react|_?_k|_children)/.test(key))
    },
    // Real data on screen: the policy card, on a policy's page its limits too, and on Payments the first rows.
    content: () => location.hash === '#/payments' ? visible('.dash-list a') : visible('.dash-policy') && visible(location.hash.startsWith('#/policies/') ? '.dash-tabs [role=tabpanel]' : '.dash-policy h2'),
    // Nothing on the page is still loading, and plans have their proper names.
    complete: () => seen.content && !document.querySelector('.dash-loading') && (location.hash === '#/payments' || /\(fictional\)/.test(document.querySelector('.dash-policy')?.textContent)),
    // What a click asks for.
    claimOpen: () => location.hash.startsWith('#/claims/') && visible('.dash-steps'),
    plansOpen: () => location.hash === '#/plans' && visible('.dash-plans > li'),
    // What a customer looks for is here, and no more of the list is on its way.
    insurerPlans: () => seen.steps && shows(seen.steps.insurer, '.dash-insurer'),
    lastPlan: () => seen.steps && shows(seen.steps.plan, 'h3') && !/so far/.test(document.querySelector('.plan-count')?.textContent),
    morePayments: () => document.querySelectorAll('.dash-list a').length > 100,
  }
  /** Every insurer on the list is this one, or the last plan on it is. */
  function shows(name, part) {
    const found = [...document.querySelectorAll(`.dash-plans ${part}`)].map((entry) => entry.textContent)
    return found.at(-1)?.endsWith(name) && (part === 'h3' || found[0].endsWith(name))
  }
  const channel = new MessageChannel()
  const drawn = []
  channel.port1.onmessage = () => drawn.splice(0).forEach((name) => (seen[name] ??= performance.now()))
  const look = () => {
    for (const [name, check] of Object.entries(checks)) if (seen[name] === undefined && check()) drawn.push(name)
    if (drawn.length) channel.port2.postMessage(0)
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

/** What a password manager does: fill both fields and press the button. */
function signIn(email) {
  const field = document.getElementById('email')
  field.focus()
  field.value = email
  document.getElementById('password').value = 'a-made-up-password'
  window.__bench.pressed = performance.now()
  document.querySelector('form button.primary').click()
}

const photoAt = () =>
  document.querySelector('.dash-photo') && Math.max(
    window.__bench.content,
    ...performance.getEntriesByType('resource').filter((entry) => getComputedStyle(document.querySelector('.dash-photo')).backgroundImage.includes(entry.name)).map((entry) => entry.responseEnd),
  )

/** The end of the market, which is the last to arrive. */
const LAST = { insurer: MARKET.at(-1).name, code: MARKET.at(-1).code, plan: CUSTOMERS.large.plans.at(-1).name }

/**
 * What a customer does next on the plan list, at once and without a thought. Builds before the search have a button for
 * each insurer, and show every plan when they show any.
 */
function goOn({ goal, last }) {
  window.__bench.steps = last
  const change = (field, value, type) => {
    field.value = value
    field.dispatchEvent(new Event(type, { bubbles: true }))
  }
  const act = () => {
    if (!document.querySelector('.dash-plans > li')) return void requestAnimationFrame(act)
    if (goal === 'insurerPlans') {
      const button = [...document.querySelectorAll('.dash-filter button')].find((entry) => entry.textContent === last.insurer)
      if (button) button.click()
      else change(document.querySelector('.plan-tools select'), last.code, 'change')
    } else {
      const field = document.querySelector('.plan-tools input')
      if (field) change(field, last.plan, 'input')
    }
  }
  act()
}

/** What to click once a page is complete and quiet. */
const CLICKS = {
  claimOpen: '.dash-list a[href^="#/claims/"]',
  plansOpen: 'nav a[href="#/plans"]',
  insurerPlans: 'nav a[href="#/plans"]',
  lastPlan: 'nav a[href="#/plans"]',
  morePayments: '.dash-more + button',
}

async function visit(browser, origin, { who, hash = '', wait, reload, then }, shot) {
  const context = await browser.newContext(PHONE)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) => response.status() >= 400 && errors.push(`${response.status()} ${response.url()}`))
  const cdp = await context.newCDPSession(page)
  const requests = new Map()
  let last = Date.now()
  cdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
    last = Date.now()
    requests.set(requestId, { url: request.url.replace(origin, ''), bytes: 0, decoded: 0 })
  })
  // What the browser already has costs nothing and is not a request.
  cdp.on('Network.requestServedFromCache', ({ requestId }) => requests.delete(requestId))
  cdp.on('Network.responseReceived', ({ requestId, response }) => response.fromDiskCache && requests.delete(requestId))
  cdp.on('Network.dataReceived', ({ requestId, dataLength }) => {
    if (requests.has(requestId)) requests.get(requestId).decoded += dataLength
  })
  cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    last = Date.now()
    if (requests.has(requestId)) requests.get(requestId).bytes = encodedDataLength
  })
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', NETWORK)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
  await page.addInitScript(observe)
  const quiet = async () => {
    while (Date.now() - last < QUIET) await page.waitForTimeout(200)
  }
  await page.goto(`${origin}/${hash}`, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__bench.interactive)
  if (!who || wait) await quiet()
  if (who) {
    await page.evaluate(signIn, `${who}@example.com`)
    await page.waitForFunction(() => window.__bench.complete)
    await quiet()
  }
  if (reload) {
    requests.clear()
    await page.reload({ waitUntil: 'commit' })
    await page.waitForFunction(() => window.__bench?.complete)
    await quiet()
  }
  const seen = await page.evaluate(() => ({ ...window.__bench, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime }))
  if (who) seen.photo = await page.evaluate(photoAt)
  if (shot) await page.screenshot({ path: shot })
  const own = () => [...requests.values()].filter((entry) => entry.url.startsWith('/'))
  const list = own()
  const clicked = {}
  if (then) {
    const from = await page.evaluate((target) => {
      const start = performance.now()
      document.querySelector(target).click()
      return start
    }, CLICKS[then])
    if (['insurerPlans', 'lastPlan'].includes(then)) await page.evaluate(goOn, { goal: then, last: LAST })
    await page.waitForFunction((name) => window.__bench[name], then)
    clicked[then] = (await page.evaluate((name) => window.__bench[name], then)) - from
    await quiet()
  }
  const after = own().slice(list.length)
  await context.close()
  if (errors.length) throw new Error(errors.join('\n'))

  const sum = (kind, field) => list.filter((entry) => kind(entry.url)).reduce((total, entry) => total + entry[field], 0)
  const kinds = {
    html: (url) => /^\/(#.*)?$/.test(url), js: (url) => url.endsWith('.js'), css: (url) => url.endsWith('.css'),
    font: (url) => url.endsWith('.woff2'), image: (url) => /\.(webp|avif|svg)$/.test(url), api: (url) => url.startsWith('/api/'),
  }
  const weight = Object.fromEntries(Object.entries(kinds).map(([name, kind]) => [name, { transferred: sum(kind, 'bytes'), decoded: sum(kind, 'decoded') }]))
  const times = !who
    ? { firstPaint: seen.fcp, largestPaint: seen.lcp, usableForm: seen.interactive, blocked: seen.blocked }
    : Object.fromEntries(
        Object.entries({ content: seen.content, photo: seen.photo, complete: seen.complete })
          .filter(([, time]) => time)
          .map(([name, time]) => [name, time - (wait ? seen.pressed : 0)]),
      )
  return {
    times: { ...times, ...clicked }, afterClick: { requests: after.length, transferred: after.reduce((total, entry) => total + entry.bytes, 0) }, cls: seen.cls, lcpOf: seen.lcpOf, weight, requests: list,
    counts: { page: list.filter((entry) => !kinds.api(entry.url)).length, api: list.filter((entry) => kinds.api(entry.url)).length },
    transferred: sum(() => true, 'bytes'), decoded: sum(() => true, 'decoded'),
  }
}

const policy = (who) => `#/policies/${CUSTOMERS[who].main}`
const SCENARIOS = {
  // Times from navigation.
  'sign-in': {},
  'overview-acacia-cold': { who: 'acacia' },
  'overview-baobab-cold': { who: 'baobab' },
  'policy-acacia-cold': { who: 'acacia', hash: policy('acacia') },
  'policy-baobab-cold': { who: 'baobab', hash: policy('baobab') },
  // Times from pressing Sign in, once the sign-in page has gone quiet.
  // The two clicks afterwards are timed from the click itself.
  'overview-acacia-click': { who: 'acacia', wait: true, then: 'claimOpen' },
  'overview-baobab-click': { who: 'baobab', wait: true, then: 'plansOpen' },
  'policy-acacia-click': { who: 'acacia', hash: policy('acacia'), wait: true },
  'policy-baobab-click': { who: 'baobab', hash: policy('baobab'), wait: true },
  // Times from the reload, with the files of the first visit in the browser's cache and the session in its cookie.
  'overview-acacia-reload': { who: 'acacia', reload: true },
  // 500 plans, 500 claims and 250 payments.
  'overview-large-cold': { who: 'large', then: 'plansOpen' },
  // Both are timed from the click on Plans, like the one above.
  'plans-large-insurer': { who: 'large', wait: true, then: 'insurerPlans' },
  'plans-large-search': { who: 'large', wait: true, then: 'lastPlan' },
  'payments-large-cold': { who: 'large', hash: '#/payments', then: 'morePayments' },
}
/** A computer that sleeps stops this clock. The visit it falls in is measured again, whatever its times were. */
let naps = 0
let tick = Date.now()
setInterval(() => {
  if (Date.now() - tick > 10_000) naps++
  tick = Date.now()
}, 1000).unref()
async function awake(measure) {
  for (;;) {
    const before = naps
    const [result] = await Promise.allSettled([measure()])
    await new Promise((done) => setTimeout(done, 1100))
    if (naps === before) {
      if (result.status === 'rejected') throw result.reason
      return result.value
    }
    results.repeatedAfterSleep++
    console.log('  The computer slept. Measuring this visit again.')
  }
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

/** Git may have changed the line ends of index.html, which would hide that two builds are the same. */
const contents = (file) => (file.endsWith('.html') ? readFileSync(file, 'utf8').replace(/\r+\n/g, '\n') : readFileSync(file))
/** Where a build comes from. The digest is the same whenever the same files are built again. */
function origin(dist) {
  const git = (...words) => {
    try {
      return execFileSync('git', ['-C', join(dist, '..'), ...words], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return undefined
    }
  }
  const digest = createHash('sha256')
  for (const file of readdirSync(dist, { recursive: true }).map(String).sort()) {
    if (statSync(join(dist, file)).isFile()) digest.update(file.replaceAll('\\', '/')).update(contents(join(dist, file)))
  }
  const changes = git('status', '--porcelain', '--untracked-files=no')
  return { commit: git('rev-parse', 'HEAD'), uncommittedChanges: changes === undefined ? undefined : changes !== '', digest: digest.digest('hex').slice(0, 16) }
}

/** How long the slowed processor takes for a fixed piece of work, to tell a slow session from a slow build. */
async function pace(browser) {
  const page = await browser.newPage()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
  const times = []
  for (let i = 0; i < 9; i++) {
    times.push(await page.evaluate(() => {
      const start = performance.now()
      let sum = 0
      for (let n = 0; n < 2e7; n++) sum = (sum * 31 + n) | 0
      return performance.now() - start + (sum && 0)
    }))
  }
  await page.close()
  return Math.round(median(times))
}

const browser = await chromium.launch()
const sites = await Promise.all(builds.map(async ([name, dist]) => ({ name, dist, ...(await serve(resolve(dist))) })))
const results = {
  when: new Date().toISOString(), browser: `Chromium ${browser.version()}`, runs: RUNS, encoding: ENCODING,
  builds: Object.fromEntries(sites.map(({ name, dist }) => [name, origin(resolve(dist))])),
  fixtures: createHash('sha256').update(readFileSync(new URL('./fixtures.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex').slice(0, 16),
  paceMs: { start: await pace(browser) },
  phone: PHONE, network: NETWORK, cpuSlowdown: CPU, apiDelay: API_DELAY, repeatedAfterSleep: 0, scenarios: {},
}
for (const [scenario, steps] of Object.entries(SCENARIOS)) {
  if (ONLY && !scenario.includes(ONLY)) continue
  const all = Object.fromEntries(sites.map((site) => [site.name, []]))
  // Builds take turns, and swap who goes first, so a slow moment on this machine does not fall on one of them.
  for (let run = 0; run < RUNS; run++) {
    for (const site of run % 2 ? [...sites].reverse() : sites) {
      const shot = SHOTS && run === 0 ? join(SHOTS, `${scenario}-${site.name}.png`) : undefined
      all[site.name].push(await awake(() => visit(browser, site.origin, steps, shot)))
    }
  }
  results.scenarios[scenario] = Object.fromEntries(
    Object.entries(all).map(([name, runs]) => {
      const middle = [...runs].sort((a, b) => a.transferred - b.transferred)[Math.floor(runs.length / 2)]
      const times = Object.fromEntries(Object.keys(runs[0].times).map((key) => {
        const values = runs.map((run) => run.times[key])
        return [key, { median: median(values), min: Math.min(...values), max: Math.max(...values), values }]
      }))
      const { transferred, decoded, weight, counts, requests, lcpOf, afterClick } = middle
      return [name, { times, cls: Math.max(...runs.map((run) => run.cls)), lcpOf, afterClick, transferred, transferredRuns: runs.map((run) => run.transferred), decoded, weight, counts, requests }]
    }),
  )
  // After every scenario, so a run that is cut short keeps what it has.
  writeFileSync(OUT, JSON.stringify(results, null, 1))
  console.log(`\n${scenario}`)
  const [first, ...rest] = Object.entries(results.scenarios[scenario])
  const change = (from, to) => (rest.length ? `  ${(((to - from) / from) * 100).toFixed(1)}%` : '')
  const line = (label, pick, show) => {
    const from = pick(first[1])
    console.log(`  ${label.padEnd(13)}${[first, ...rest].map(([name, value]) => `${name} ${show(pick(value))}`).join('  ')}${change(from, pick((rest.at(-1) ?? first)[1]))}`)
  }
  for (const key of Object.keys(first[1].times)) line(key, (value) => value.times[key].median, (ms) => `${Math.round(ms)} ms`)
  line('transferred', (value) => value.transferred, (bytes) => `${(bytes / 1000).toFixed(1)} kB`)
  line('decoded', (value) => value.decoded, (bytes) => `${(bytes / 1000).toFixed(1)} kB`)
  line('requests', (value) => value.counts.page + value.counts.api, String)
  if (SCENARIOS[scenario].then) line('after click', (value) => value.afterClick.requests, (count) => `${count} requests`)
  for (const [name, value] of rest) {
    const more = value.transferred / first[1].transferred - 1
    if (more > HEAVIER) console.log(`  ${name} transfers ${(more * 100).toFixed(0)}% more than ${first[0]}. Find out why before accepting it.`)
  }
}
results.paceMs.end = await pace(browser)
writeFileSync(OUT, JSON.stringify(results, null, 1))
await browser.close()
sites.forEach(({ server }) => server.close())
