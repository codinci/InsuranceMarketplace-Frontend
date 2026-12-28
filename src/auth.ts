/**
 * Customer authentication against auth-service.
 *
 * Tokens live only in this module's memory: they are never written to storage, logged or exposed,
 * so reloading the page signs the user out. The refresh token is rotated shortly before the access
 * token expires, and subscribers receive null when the session can no longer be renewed.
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

type Tokens = { accessToken: string; refreshToken: string; expiresIn: number }
type Session = {
  accessToken: string
  refreshToken: string
  timer?: ReturnType<typeof setTimeout>
  /** Reads sent before the sign-in finished, by path. Each answers one authFetch of this session, if asked soon. */
  early?: { until: number; answers: Map<string, Promise<Response>> }
}
type Listener = (user: User | null) => void
type Problem = { code: string; fields: string[] }

const BASE = '/api/v1/auth'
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

export async function login(email: string, password: string): Promise<User> {
  const current = ++generation
  const tokens = parseTokens(
    await request('/login', {
      method: 'POST',
      body: { email: email.trim(), password },
    }),
  )

  const next: Session = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
  }
  let user: User
  try {
    if (current !== generation) throw new AuthError(SUPERSEDED)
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
    user = parseUser(
      await request('/me', { method: 'GET', accessToken: tokens.accessToken }),
    )
    if (current !== generation) throw new AuthError(SUPERSEDED)
  } catch (error) {
    void revoke(tokens.refreshToken)
    throw error
  }

  const previous = session
  if (previous) {
    clearTimeout(previous.timer)
    void revoke(previous.refreshToken)
  }
  session = next
  scheduleRefresh(session, tokens.expiresIn)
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
 * Signs out locally at once, then asks the server to revoke the login. Never rejects: if the server
 * cannot be reached, the only copy of the tokens has already been discarded.
 */
export async function logout(): Promise<void> {
  generation++
  const ended = session
  if (!ended) return
  endSession(ended)
  await revoke(ended.refreshToken)
}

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
  try {
    const tokens = parseTokens(
      await request('/refresh', {
        method: 'POST',
        body: { refreshToken: target.refreshToken },
      }),
    )
    if (session !== target) {
      // Signed out while the rotation was in flight: do not leave the new token usable.
      void revoke(tokens.refreshToken)
      return
    }
    target.accessToken = tokens.accessToken
    target.refreshToken = tokens.refreshToken
    scheduleRefresh(target, tokens.expiresIn)
  } catch (error) {
    if (session !== target) return
    if (isTransient(error) && attempt < REFRESH_ATTEMPTS) {
      target.timer = setTimeout(
        () => void refresh(target, attempt + 1),
        RETRY_DELAY_MS,
      )
    } else {
      endSession(target)
    }
  }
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

async function revoke(refreshToken: string): Promise<void> {
  try {
    await request('/logout', { method: 'POST', body: { refreshToken } })
  } catch {
    // Best effort: see logout().
  }
}

type RequestOptions = {
  method: 'GET' | 'POST'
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
    if (path === '/login') return 'Enter a valid email address and password.'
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
    !isToken(body.refreshToken) ||
    typeof body.tokenType !== 'string' ||
    body.tokenType.toLowerCase() !== 'bearer' ||
    typeof body.expiresIn !== 'number' ||
    !Number.isFinite(body.expiresIn) ||
    body.expiresIn <= 0
  ) {
    throw new AuthError(UNEXPECTED)
  }
  return {
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    expiresIn: body.expiresIn,
  }
}

/** Only a hint about what to load. The server decides what a token may read. */
function isCustomerToken(token: string): boolean {
  try {
    const claims: unknown = JSON.parse(
      atob(token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/')),
    )
    return isRecord(claims) && Array.isArray(claims.roles) && claims.roles.includes('CUSTOMER')
  } catch {
    return false
  }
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
    void revoke(current.refreshToken)
  }
  return response
}
