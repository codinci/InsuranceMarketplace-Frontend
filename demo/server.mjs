/**
 * The demo: the production build as it is, in front of a made-up gateway. What is special about the demo is added here,
 * to the page on its way out, so the build itself holds no demo code, account or token.
 *
 * It listens on this computer only, keeps each visitor's records in memory and forgets them after an hour without use.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { readBuild } from '../tools/build-files.mjs'
import { CLAIM, SAMPLE, UNPAID, UPCOMING, Visit } from './gateway.mjs'
import { guide } from './guide.mjs'

const port = Number(process.argv[2] ?? process.env.PORT ?? 4180)
const IDLE_MS = 3_600_000
const MOST_VISITS = 50
/** Room for the sample document and any form in the app. */
const MOST_BYTES = 64 * 1024
const COOKIE = 'miale_demo'

const STOPS = {
  policy: ['customer', `/policies/${UPCOMING}`],
  payment: ['customer', `/policies/${UNPAID}/pay`],
  claim: ['customer', `/claims/${CLAIM}`],
  review: ['adjuster', `/claims/${CLAIM}`],
  compare: ['customer', '/plans/compare/00000000-0000-4000-8000-000000000011,00000000-0000-4000-8000-000000000013'],
  customer: ['customer', '/'],
  adjuster: ['adjuster', '/'],
}

/* ---------- Visitors ---------- */

/** Everything one browser has seen and changed, by the random id in its cookie. Least recently used first. */
const visits = new Map()

function visitOf(request) {
  const id = new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(request.headers.cookie ?? '')?.[1]
  const visit = visits.get(id)
  if (!visit) return undefined
  visits.delete(id)
  if (Date.now() - visit.seen > IDLE_MS) return undefined
  visit.seen = Date.now()
  visits.set(id, visit)
  return visit
}

function newVisit() {
  const id = randomUUID()
  const visit = Object.assign(new Visit(), { id, seen: Date.now(), entering: false })
  visits.set(id, visit)
  for (const [old, { seen }] of visits) if (visits.size > MOST_VISITS || Date.now() - seen > IDLE_MS) visits.delete(old)
  return visit
}

/* ---------- Answers ---------- */

const policy = (forms) =>
  [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    `form-action ${forms}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join('; ')
/** The browser itself refuses to load or send anything elsewhere. */
const page = (forms = "'none'") => ({
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': policy(forms),
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
})

async function read(request) {
  const parts = []
  let size = 0
  for await (const part of request) {
    size += part.length
    if (size > MOST_BYTES) throw new RangeError('too large')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

const BAR = `<section id="demo-bar" aria-label="Demo">
      <p><strong>Demo.</strong> The people, insurers and money here are made up. <a href="/demo">Guide and roles</a></p>
      <p id="demo-note" role="status"></p>
      <button type="button" id="demo-lose" hidden>Lose the next answer</button>
    </section>`

/** The built page with the label on top. After a role is chosen in the guide, the app finds a session to reopen. */
function app(visit) {
  const mark = visit.entering ? `<script>localStorage.setItem('miale.session', '${visit.entering}')</script>` : ''
  visit.entering = false
  const html = readBuild('/').body.toString()
  const parts = [
    ['<head>', `<head>${mark}`],
    ['</head>', '<link rel="stylesheet" href="/demo/bar.css"><script src="/demo/bar.js" defer></script></head>'],
    [/<body[^>]*>/, (body) => `${body}${BAR}`],
  ]
  return parts.reduce((text, [find, put]) => {
    if (text.search(find) < 0) throw new Error(`The build has no ${find}`)
    return text.replace(find, typeof put === 'string' ? () => put : put)
  }, html)
}

const FILES = {
  '/demo/bar.js': ['text/javascript', readFileSync(new URL('./bar.js', import.meta.url))],
  '/demo/bar.css': ['text/css', readFileSync(new URL('./bar.css', import.meta.url))],
  '/demo/guide.css': ['text/css', readFileSync(new URL('./guide.css', import.meta.url))],
  '/demo/font.woff2': ['font/woff2', readFileSync(new URL('../src/assets/atkinson-hyperlegible-next-english.woff2', import.meta.url))],
  '/demo/sample.pdf': ['application/pdf', SAMPLE],
}

async function respond(request, response) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? `127.0.0.1:${port}`}`)
  const { method = 'GET' } = request
  const path = url.pathname
  const visit = visitOf(request)
  const go = (to, headers = {}) => response.writeHead(303, { Location: to, 'Cache-Control': 'no-store', ...headers }).end()

  if (path.startsWith('/api/')) {
    const body = { bytes: () => read(request), json: async () => JSON.parse((await read(request)).toString() || 'null') }
    const [status, answer] = visit ? await visit.handle(method, url, request.headers, body) : [401, { code: 'UNAUTHENTICATED' }]
    // A refused body may still be on its way. Closing the connection stops it.
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(!request.complete && { Connection: 'close' }) }
    return response.writeHead(status, headers).end(answer === undefined ? undefined : JSON.stringify(answer))
  }

  if (method === 'POST') {
    if (path === '/demo/start') {
      const stop = new URLSearchParams((await read(request)).toString()).get('stop')
      if (!Object.hasOwn(STOPS, stop)) return response.writeHead(400).end()
      const [role, place] = STOPS[stop]
      const now = visit ?? newVisit()
      now.signIn(role)
      now.entering = randomUUID()
      return go(`/#${place}`, { 'Set-Cookie': `${COOKIE}=${now.id}; Path=/; HttpOnly; SameSite=Strict` })
    }
    if (path === '/demo/reset') {
      if (visit) visits.delete(visit.id)
      return go('/demo', { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` })
    }
    if (path === '/demo/lose' && visit) {
      visit.loseNext = true
      return response.writeHead(204).end()
    }
    return response.writeHead(404).end()
  }

  if (method !== 'GET') return response.writeHead(405).end()
  if (path === '/demo') {
    visit?.settle()
    return response.writeHead(200, page("'self'")).end(guide(visit))
  }
  if (Object.hasOwn(FILES, path)) {
    const [type, body] = FILES[path]
    return response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }).end(body)
  }
  if (path === '/') return visit ? response.writeHead(200, page()).end(app(visit)) : go('/demo')
  const file = readBuild(path)
  return file && path !== '/index.html' ? response.writeHead(200, file.headers).end(file.body) : response.writeHead(404).end()
}

const server = createServer((request, response) => {
  respond(request, response).catch((error) => {
    const status = error instanceof RangeError ? 413 : error instanceof SyntaxError ? 400 : 500
    // Never the request: only where the demo itself went wrong.
    if (status === 500) console.error(error)
    if (!response.headersSent) response.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' })
    response.end('{}')
  })
})
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Choose another one: npm run demo -- ${port + 1}` : error)
  process.exit(1)
})
server.listen(port, '127.0.0.1', () => {
  console.log(`\nThe Miale demo is ready. Open http://127.0.0.1:${port}/demo\nIt runs on this computer only. Press Ctrl+C to stop it.\n`)
})
