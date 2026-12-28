/**
 * Compares production builds as a phone on a slow connection would load them. See README.md in this folder.
 *
 *   node benchmark/run.mjs --out results.json before=path/to/dist after=dist
 */
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { answer, CUSTOMERS } from './fixtures.mjs'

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
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core')

/** Lighthouse's mobile preset, applied by the browser: Moto G Power size, slow 4G, and a processor four times slower. */
const PHONE = { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true }
const NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }
const CPU = 4
const API_DELAY = 40
const QUIET = 6000 // Longer than the four seconds the app may wait for an idle moment.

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
      const [status, value] = answer(request.method, url, request.headers, body)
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
    // Real data on screen: the policy card, and on a policy's page its limits too.
    content: () => visible('.dash-policy') && visible(location.hash.startsWith('#/policies/') ? '.dash-tabs [role=tabpanel]' : '.dash-policy h2'),
    // Nothing on the page is still loading, and plans have their proper names.
    complete: () => seen.content && !document.querySelector('.dash-loading') && /\(fictional\)/.test(document.querySelector('.dash-policy')?.textContent),
    claim: () => location.hash.startsWith('#/claims/') && visible('.dash-steps'),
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
  Math.max(
    window.__bench.content,
    ...performance.getEntriesByType('resource').filter((entry) => getComputedStyle(document.querySelector('.dash-photo')).backgroundImage.includes(entry.name)).map((entry) => entry.responseEnd),
  )

async function visit(browser, origin, { who, hash = '', wait, claim }, shot) {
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
  const seen = await page.evaluate(() => ({ ...window.__bench, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime }))
  if (who) seen.photo = await page.evaluate(photoAt)
  if (shot) await page.screenshot({ path: shot })
  const list = [...requests.values()].filter((entry) => entry.url.startsWith('/'))
  if (claim) {
    const from = await page.evaluate(() => {
      const start = performance.now()
      document.querySelector('.dash-list a[href^="#/claims/"]').click()
      return start
    })
    await page.waitForFunction(() => window.__bench.claim)
    seen.claimOpen = (await page.evaluate(() => window.__bench.claim)) - from
  }
  await context.close()
  if (errors.length) throw new Error(errors.join('\n'))

  const sum = (kind, field) => list.filter((entry) => kind(entry.url)).reduce((total, entry) => total + entry[field], 0)
  const kinds = {
    html: (url) => /^\/(#.*)?$/.test(url), js: (url) => url.endsWith('.js'), css: (url) => url.endsWith('.css'),
    font: (url) => url.endsWith('.woff2'), image: (url) => /\.(webp|avif|svg)$/.test(url), api: (url) => url.startsWith('/api/'),
  }
  const weight = Object.fromEntries(Object.entries(kinds).map(([name, kind]) => [name, { transferred: sum(kind, 'bytes'), decoded: sum(kind, 'decoded') }]))
  const times = !who
    ? { fcp: seen.fcp, lcp: seen.lcp, interactive: seen.interactive, blocked: seen.blocked }
    : wait
      ? { content: seen.content - seen.pressed, photo: seen.photo - seen.pressed, complete: seen.complete - seen.pressed, ...(claim ? { claimOpen: seen.claimOpen } : {}) }
      : { content: seen.content, photo: seen.photo, complete: seen.complete }
  return {
    times, cls: seen.cls, lcpOf: seen.lcpOf, weight, requests: list,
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
  'overview-acacia-click': { who: 'acacia', wait: true, claim: true },
  'overview-baobab-click': { who: 'baobab', wait: true },
  'policy-acacia-click': { who: 'acacia', hash: policy('acacia'), wait: true },
  'policy-baobab-click': { who: 'baobab', hash: policy('baobab'), wait: true },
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

const browser = await chromium.launch()
const sites = await Promise.all(builds.map(async ([name, dist]) => ({ name, dist, ...(await serve(resolve(dist))) })))
const results = {
  when: new Date().toISOString(), browser: `Chromium ${browser.version()}`, runs: RUNS, encoding: ENCODING,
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
      const { transferred, decoded, weight, counts, requests, lcpOf } = middle
      return [name, { times, cls: Math.max(...runs.map((run) => run.cls)), lcpOf, transferred, transferredRuns: runs.map((run) => run.transferred), decoded, weight, counts, requests }]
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
}
await browser.close()
sites.forEach(({ server }) => server.close())
