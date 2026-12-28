/**
 * Customer authentication against auth-service.
 *
 * The access token lives only in this module's memory. The refresh token is in an HttpOnly cookie that no script can
 * read, so the page can ask for a new access token after a reload without holding anything worth stealing. Nothing here
 * is written to storage except a mark that a session exists (see `KEY`). Subscribers receive null when the session ends.
 */

export type User = {
  id: string
  email: string
  firstName: string
  lastName: string
  roles: string[]
  /** Set for insurer staff only. */
  insurerId: string | null
}

/** Insurer staff and platform administrators. */
export const isStaff = (user: User) =>
  user.roles.includes('ADJUSTER') || user.roles.includes('ADMIN')

export type RegisterInput = {
  firstName: string
  lastName: string
  email: string
  password: string
}

type Tokens = { accessToken: string; expiresIn: number }
type Session = {
  accessToken: string
  /** What this login wrote to storage, or null where the browser refuses storage. */
  mark: string | null
  timer?: ReturnType<typeof setTimeout>
  /** Reads sent before the sign-in finished, by path. Each answers one authFetch of this session, if asked soon. */
  early?: { until: number; answers: Map<string, Promise<Response>> }
}
type Listener = (user: User | null) => void
type Problem = { code: string; fields: string[] }

const BASE = '/api/v1/auth'
/**
 * One browser has one session, shared by its tabs. Its mark is a random word per login: it says that there is a session
 * to reopen and lets a tab notice that another one signed out or in. It is no secret and names nobody.
 */
const KEY = 'miale.session'
/** The mark after a sign-out that the server has not confirmed yet. */
const ENDING = 'ending'
const REQUEST_TIMEOUT_MS = 15_000
const REFRESH_LEAD_MS = 60_000
const REFRESH_ATTEMPTS = 4
const RETRY_DELAY_MS = 10_000
/** Long enough for the first page to be drawn, and too short for an answer to be out of date. */
const EARLY_MS = 10_000
const MAX_TIMER_MS = 2_147_483_647

const UNAVAILABLE =
  'The service is unavailable right now. Please try again shortly.'
const UNEXPECTED = 'Something went wrong. Please try again.'
const SUPERSEDED = 'Sign-in was cancelled. Please try again.'
const ENDED = 'Your session ended. Please sign in again.'
const NOT_REOPENED =
  'We could not reopen your account. Check your connection and reload the page, or sign in.'
const SIGN_IN_AFTER_REGISTER =
  'Your account was created, but we could not sign you in. Please sign in.'

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  ACCOUNT_LOCKED:
    'This account is temporarily locked after too many attempts. Please try again later.',
  RATE_LIMITED: 'Too many attempts. Please wait a minute and try again.',
  EMAIL_TAKEN: 'An account with this email already exists.',
  CONFLICT: 'That request clashed with another one. Please try again.',
}

const FIELD_MESSAGES: Record<string, string> = {
  email: 'Enter a valid email address.',
  password: 'Use a password of 12 to 72 characters.',
  firstName: 'Enter a first name of up to 100 characters.',
  lastName: 'Enter a last name of up to 100 characters.',
}

/** The message is always one of ours, never server text, so it is safe to display. */
class AuthError extends Error {
  readonly status: number | null

  constructor(message: string, status: number | null = null) {
    super(message)
    this.name = 'AuthError'
    this.status = status
  }
}

let session: Session | null = null
/** Bumped by each login and logout, so late responses cannot revive or replace a newer session. */
let generation = 0
const listeners = new Set<Listener>()

/** Notifies on login, logout and expiry. Does not call the listener with the current state. */
export function subscribe(listener: (user: User | null) => void): () => void {
  // A wrapper keeps two subscriptions of the same function independent.
  const entry: Listener = (user) => listener(user)
  listeners.add(entry)
  return () => {
    listeners.delete(entry)
  }
}

let earlyPaths: () => string[] = () => []

/** Names the reads to send as soon as a customer's password is accepted, beside the request for their name. */
export function readEarly(paths: () => string[]): void {
  earlyPaths = paths
}

/** Whether a session was open here before the page was loaded. The server decides if it still is. */
export function canRestore(): boolean {
  const mark = readMark()
  return mark !== null && mark !== ENDING
}

/**
 * Reopens the session after a reload and notifies like a login. Does nothing if there is none. Rejects with a message
 * if it ended meanwhile or the server cannot be reached. In the second case another reload may still succeed.
 */
export async function restore(): Promise<void> {
  if (session) return
  if (readMark() === ENDING) return exclusive(() => endCookie(true))
  if (!canRestore()) return
  const current = ++generation
  await exclusive(async () => {
    const mark = readMark()
    if (current !== generation || !canRestore()) return
    try {
      const tokens = parseTokens(
        await request('/session/refresh', { method: 'POST' }),
      )
      if (current === generation) await open(tokens, mark, current)
    } catch (error) {
      if (current !== generation) return
      if (isTransient(error)) throw new AuthError(NOT_REOPENED)
      void retire(mark)
      throw new AuthError(ENDED)
    }
  })
}

export async function login(email: string, password: string): Promise<User> {
  const current = ++generation
  return exclusive(async () => {
    if (current !== generation) throw new AuthError(SUPERSEDED)
    const answer = await request('/session', {
      method: 'POST',
      body: { email: email.trim(), password },
    })
    // The cookie now belongs to this login, and the server has ended the one before it.
    const previous = session
    if (previous) clearTimeout(previous.timer)
    const mark = writeMark(newMark())
    try {
      const tokens = parseTokens(answer)
      if (current !== generation) throw new AuthError(SUPERSEDED)
      return await open(tokens, mark, current)
    } catch (error) {
      if (previous && session === previous) endSession(previous)
      void retire(mark)
      throw error
    }
  })
}

/** Loads the account that the tokens belong to and makes it this tab's session. */
async function open(
  tokens: Tokens,
  mark: string | null,
  current: number,
): Promise<User> {
  const next: Session = { accessToken: tokens.accessToken, mark }
  if (isCustomerToken(next.accessToken)) {
    const answers = new Map<string, Promise<Response>>()
    for (const path of earlyPaths()) {
      const answer = inHand(send(path, next.accessToken))
      // Whoever asks for it handles the failure.
      answer.catch(() => {})
      answers.set(path, answer)
    }
    next.early = { until: Date.now() + EARLY_MS, answers }
  }
  const user = parseUser(
    await request('/me', { method: 'GET', accessToken: tokens.accessToken }),
  )
  // Signed out meanwhile, in this tab or another one.
  if (current !== generation || !isShared(next)) throw new AuthError(SUPERSEDED)
  session = next
  scheduleRefresh(next, tokens.expiresIn)
  emit(user)
  return user
}

export async function register(input: RegisterInput): Promise<User> {
  // Bcrypt's limit is in bytes, which the server reports without naming the field.
  if (new TextEncoder().encode(input.password).length > 72) {
    throw new AuthError('This password is too long. Use a shorter one.')
  }
  parseUser(
    await request('/register', {
      method: 'POST',
      body: {
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        email: input.email.trim(),
        password: input.password,
      },
    }),
  )
  try {
    return await login(input.email, input.password)
  } catch {
    throw new AuthError(SIGN_IN_AFTER_REGISTER)
  }
}

/**
 * Signs out locally at once, then asks the server to end the login and remove the cookie. Never rejects: if the server
 * cannot be reached, the session stays closed here and the request is made again when the connection or the page is back.
 */
export async function logout(): Promise<void> {
  generation++
  const ended = session
  if (ended) endSession(ended)
  // Without a session here, one may still be reopening.
  else if (!canRestore()) return
  await retire(ended ? ended.mark : readMark())
}

/** Ends the login that wrote this mark, unless another tab has signed in or out since. */
async function retire(mark: string | null): Promise<void> {
  if (mark !== null) {
    if (readMark() !== mark) return
    writeMark(ENDING)
  }
  await exclusive(() => endCookie(mark !== null))
}

async function endCookie(marked: boolean): Promise<void> {
  // Whoever signed in while this waited owns the cookie now.
  if (marked && readMark() !== ENDING) return
  try {
    await request('/session', { method: 'DELETE' })
  } catch (error) {
    if (isTransient(error)) return
  }
  if (marked) clearMark()
}

/**
 * Tabs share the cookie, so only one at a time may change it. Browsers without locks still work: the server accepts a
 * cookie again for a moment when two tabs use it at once.
 */
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks as LockManager | undefined
  return locks ? (locks.request(KEY, work) as Promise<T>) : work()
}

function readMark(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** Returns the mark, or null if the browser refuses to store it. The session then ends with a reload. */
function writeMark(mark: string): string | null {
  try {
    localStorage.setItem(KEY, mark)
    return mark
  } catch {
    return null
  }
}

function clearMark(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing was stored.
  }
}

const newMark = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2)

/** Whether this tab's session is still the browser's session. */
const isShared = (target: Session) =>
  target.mark === null || readMark() === target.mark

/** Another tab signed out, or signed in as someone else. The cookie is no longer ours to end. */
function leaveIfReplaced(): void {
  if (session && !isShared(session)) endSession(session)
}

// Absent while the build draws the sign-in page.
globalThis.addEventListener?.('storage', (event) => {
  if (event.key === KEY || event.key === null) leaveIfReplaced()
})
// A page the browser kept for the Back button misses storage events.
globalThis.addEventListener?.('pageshow', leaveIfReplaced)
globalThis.addEventListener?.('online', () => {
  if (readMark() === ENDING) void exclusive(() => endCookie(true))
})

function endSession(ended: Session): void {
  clearTimeout(ended.timer)
  session = null
  emit(null)
}

function emit(user: User | null): void {
  for (const listener of [...listeners]) {
    try {
      listener(user)
    } catch (error) {
      // Report it as uncaught without breaking the session or the other listeners.
      queueMicrotask(() => {
        throw error
      })
    }
  }
}

function scheduleRefresh(target: Session, expiresIn: number): void {
  const lifetime = expiresIn * 1000
  const delay = lifetime - Math.min(REFRESH_LEAD_MS, lifetime / 2)
  target.timer = setTimeout(
    () => void refresh(target, 1),
    Math.min(delay, MAX_TIMER_MS),
  )
}

async function refresh(target: Session, attempt: number): Promise<void> {
  await exclusive(async () => {
    if (session !== target) return
    if (!isShared(target)) return endSession(target)
    try {
      const tokens = parseTokens(
        await request('/session/refresh', { method: 'POST' }),
      )
      // Signed out while the request was in flight: the sign-out ends the new cookie as well.
      if (session !== target) return
      // Never go on as somebody else, whose cookie this browser may hold by now.
      if (
        claimsOf(tokens.accessToken)?.sub !== claimsOf(target.accessToken)?.sub
      ) {
        return endSession(target)
      }
      target.accessToken = tokens.accessToken
      scheduleRefresh(target, tokens.expiresIn)
    } catch (error) {
      if (session !== target) return
      if (isTransient(error) && attempt < REFRESH_ATTEMPTS) {
        target.timer = setTimeout(
          () => void refresh(target, attempt + 1),
          RETRY_DELAY_MS,
        )
        return
      }
      endSession(target)
      void retire(target.mark)
    }
  })
}

function isTransient(error: unknown): boolean {
  if (!(error instanceof AuthError) || error.status === null) return false
  return (
    error.status === 0 ||
    error.status === 409 ||
    error.status === 429 ||
    error.status >= 500
  )
}

type RequestOptions = {
  method: 'GET' | 'POST' | 'DELETE'
  body?: unknown
  accessToken?: string
}

/** Returns the parsed JSON body, or undefined if there is none. Status 0 means no response. */
async function request(
  path: string,
  options: RequestOptions,
): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.accessToken)
    headers.Authorization = `Bearer ${options.accessToken}`
  // Another site cannot send this header, so the server knows that the cookie was sent on purpose.
  if (path.startsWith('/session')) headers['X-Session-Request'] = '1'

  let response: Response
  let text: string
  try {
    response = await fetch(BASE + path, {
      method: options.method,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store',
      redirect: 'error',
      // A sign-out goes out even if the tab is closed right after it.
      keepalive: options.method === 'DELETE',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    text = await response.text()
  } catch {
    throw new AuthError(
      'We could not reach the service. Check your connection and try again.',
      0,
    )
  }

  let body: unknown
  try {
    body = text ? JSON.parse(text) : undefined
  } catch {
    body = undefined
  }
  if (!response.ok) {
    throw new AuthError(
      messageFor(path, response.status, parseProblem(body)),
      response.status,
    )
  }
  return body
}

function messageFor(path: string, status: number, problem: Problem): string {
  if (Object.hasOwn(MESSAGES, problem.code)) return MESSAGES[problem.code]
  if (problem.code === 'VALIDATION_FAILED') {
    if (path === '/session') return 'Enter a valid email address and password.'
    const known = [...new Set(problem.fields)].filter((field) =>
      Object.hasOwn(FIELD_MESSAGES, field),
    )
    return (
      known.map((field) => FIELD_MESSAGES[field]).join(' ') ||
      'Check your details and try again.'
    )
  }
  if (status === 429) return MESSAGES.RATE_LIMITED
  return status >= 500 ? UNAVAILABLE : UNEXPECTED
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseProblem(body: unknown): Problem {
  if (!isRecord(body)) return { code: '', fields: [] }
  const errors: unknown[] = Array.isArray(body.errors) ? body.errors : []
  return {
    code: typeof body.code === 'string' ? body.code : '',
    fields: errors.flatMap((error) =>
      isRecord(error) && typeof error.field === 'string' ? [error.field] : [],
    ),
  }
}

function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\w.~+/=-]+$/.test(value)
}

function parseTokens(body: unknown): Tokens {
  if (
    !isRecord(body) ||
    !isToken(body.accessToken) ||
    typeof body.tokenType !== 'string' ||
    body.tokenType.toLowerCase() !== 'bearer' ||
    typeof body.expiresIn !== 'number' ||
    !Number.isFinite(body.expiresIn) ||
    body.expiresIn <= 0
  ) {
    throw new AuthError(UNEXPECTED)
  }
  return { accessToken: body.accessToken, expiresIn: body.expiresIn }
}

/** Only a hint for this page. The server decides what a token may do. */
function claimsOf(token: string): Record<string, unknown> | undefined {
  try {
    const claims: unknown = JSON.parse(
      atob(token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/')),
    )
    return isRecord(claims) ? claims : undefined
  } catch {
    return undefined
  }
}

function isCustomerToken(token: string): boolean {
  const roles = claimsOf(token)?.roles
  return Array.isArray(roles) && roles.includes('CUSTOMER')
}

function send(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('Authorization', 'Bearer ' + token)
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return fetch(path, {
    ...init,
    headers,
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  })
}

function parseUser(body: unknown): User {
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    !body.id ||
    typeof body.email !== 'string' ||
    !body.email ||
    typeof body.firstName !== 'string' ||
    typeof body.lastName !== 'string' ||
    !Array.isArray(body.roles) ||
    !body.roles.every((role): role is string => typeof role === 'string') ||
    (body.insurerId != null && typeof body.insurerId !== 'string')
  ) {
    throw new AuthError(UNEXPECTED)
  }
  return {
    id: body.id,
    email: body.email,
    firstName: body.firstName,
    lastName: body.lastName,
    roles: [...body.roles],
    insurerId: typeof body.insurerId === 'string' ? body.insurerId : null,
  }
}

/**
 * Reads an answer in full. A browser delivers the body of a response only after it may have drawn a frame, so without
 * this the page would draw a loading state although its records are here.
 */
async function inHand(sent: Promise<Response>): Promise<Response> {
  const { status, headers, body } = await sent
  const text = await new Response(body).text()
  const response = new Response(text || null, { status, headers })
  response.json = async () => JSON.parse(text)
  return response
}

/** An early answer counts once, for a plain read. Changing anything makes the rest out of date. */
function takeEarly(from: Session, path: string, init: RequestInit): Promise<Response> | undefined {
  const { early } = from
  if (!early) return undefined
  if (init.method || Date.now() > early.until) {
    from.early = undefined
    return undefined
  }
  const answer = early.answers.get(path)
  early.answers.delete(path)
  return answer
}

/** Only send a session's credentials to local API routes. Never replay writes. */
export async function authFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const current = session
  if (!current) throw new AuthError('Please sign in again.', 401)
  const root = 'https://miale.invalid'
  const url = new URL(path, root)
  if (
    !path.startsWith('/api/v1/') ||
    url.origin !== root ||
    !url.pathname.startsWith('/api/v1/')
  ) {
    throw new TypeError('Expected a local API path.')
  }
  const ask = async (sent: Promise<Response>) => {
    const response = await sent
    if (current !== session) throw new AuthError(SUPERSEDED)
    return response
  }
  let token = current.accessToken
  let response = await ask(takeEarly(current, path, init) ?? send(path, token, init))
  if (
    response.status === 401 &&
    token !== current.accessToken &&
    (init.method ?? 'GET').toUpperCase() === 'GET'
  ) {
    token = current.accessToken
    response = await ask(send(path, token, init))
  }
  if (
    response.status === 401 &&
    current === session &&
    token === current.accessToken
  ) {
    endSession(current)
    void retire(current.mark)
  }
  return response
}
