import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Auth = typeof import('./auth')
type Reply = Response | Error | Promise<Response>

const USER = {
  id: '6f1c2d6e-0000-4000-8000-000000000001',
  email: 'amina@example.com',
  firstName: 'Amina',
  lastName: 'Otieno',
  roles: ['CUSTOMER'],
  insurerId: null,
}
const PASSWORD = 'fake-test-password'
const INPUT = {
  firstName: ' Amina ',
  lastName: 'Otieno',
  email: ' amina@example.com ',
  password: PASSWORD,
}
const REFRESH_AT = 840_000 // 15 minute token, renewed one minute early

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status })
const tokens = (n: number, expiresIn = 900) =>
  json(200, {
    accessToken: `access-${n}`,
    tokenType: 'Bearer',
    expiresIn,
  })
const problem = (status: number, code: string, errors?: unknown) =>
  json(status, { status, code, detail: 'INTERNAL server detail', errors })
const noContent = () => new Response(null, { status: 204 })

let auth: Auth
let replies: Record<string, Reply[]>
const END = 'DELETE /session'
const REFRESH = '/session/refresh'
const KEY = 'miale.session'

/** Storage that outlives the module, as it outlives a page. */
const stored = new Map<string, string>()
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
}
let windowEvents: Record<string, (event: object) => void>

const nameOf = (url: string, init: RequestInit) =>
  (init.method === 'DELETE' ? 'DELETE ' : '') + url.replace('/api/v1/auth', '')
const fetchMock = vi.fn(
  async (url: string, init: RequestInit): Promise<Response> => {
    const path = nameOf(url, init)
    const reply = replies[path]?.shift()
    if (!reply) {
      if (path === END) return noContent()
      if (path === '/me') return json(200, USER)
      throw new Error(`Unexpected request to ${url}`)
    }
    if (reply instanceof Error) throw reply
    return reply
  },
)

const calls = (path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => nameOf(url, init) === path)
const bodies = (path: string) =>
  calls(path).map(([, init]) => JSON.parse(String(init.body)))
const deferred = () => {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((done) => (resolve = done))
  return { promise, resolve }
}

async function signIn() {
  replies['/session'] = [tokens(1)]
  const user = await auth.login(USER.email, PASSWORD)
  const listener = vi.fn()
  const unsubscribe = auth.subscribe(listener)
  return { user, listener, unsubscribe }
}

/** A new page: nothing in memory, and the same browser storage. */
async function load() {
  vi.clearAllTimers()
  windowEvents = {}
  vi.stubGlobal('addEventListener', (type: string, listener: (event: object) => void) => {
    windowEvents[type] = listener
  })
  vi.resetModules()
  auth = await import('./auth')
}

beforeEach(async () => {
  vi.useFakeTimers()
  replies = {}
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  stored.clear()
  // Node's native Web Locks do not run on the fake clock. The multi-tab test supplies a queue.
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('localStorage', storage)
  await load()
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('login', () => {
  it('signs in, loads the account with the access token and notifies', async () => {
    const listener = vi.fn()
    auth.subscribe(listener)
    replies['/session'] = [tokens(1)]

    await expect(auth.login(' amina@example.com ', PASSWORD)).resolves.toEqual(
      USER,
    )

    expect(bodies('/session')).toEqual([
      { email: USER.email, password: PASSWORD },
    ])
    expect(calls('/me')[0][1].headers).toMatchObject({
      Authorization: 'Bearer access-1',
    })
    expect(listener.mock.calls).toEqual([[USER]])
  })

  it.each([
    [401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'],
    [423, 'ACCOUNT_LOCKED', /temporarily locked/],
    [429, 'RATE_LIMITED', /Too many attempts/],
    [400, 'VALIDATION_FAILED', /valid email address and password/],
    [503, 'UPSTREAM_UNAVAILABLE', /unavailable/],
    [418, 'constructor', /Something went wrong/],
  ])('maps %i %s to a safe message', async (status, code, message) => {
    replies['/session'] = [problem(status, code)]
    const error: Error = await auth.login(USER.email, PASSWORD).catch((e) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toMatch(message)
    expect(error.message).not.toContain('INTERNAL')
    expect(calls('/me')).toHaveLength(0)
  })

  it('handles network failures and non-JSON error pages', async () => {
    replies['/session'] = [
      new TypeError('ECONNREFUSED 10.0.0.1'),
      new Response('<html>', { status: 502 }),
    ]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(
      /^We could not reach the service/,
    )
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(
      /unavailable/,
    )
  })

  it.each([
    ['empty', {}],
    [
      'wrong token type',
      { accessToken: 'a', tokenType: 'MAC', expiresIn: 900 },
    ],
    [
      'bad expiry',
      {
        accessToken: 'a',
        tokenType: 'Bearer',
        expiresIn: '900',
      },
    ],
    [
      'header injection',
      {
        accessToken: 'a\nX: 1',
        tokenType: 'Bearer',
        expiresIn: 900,
      },
    ],
  ])('rejects an invalid token response: %s', async (_name, body) => {
    replies['/session'] = [json(200, body)]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(
      /Something went wrong/,
    )
    expect(calls('/me')).toHaveLength(0)
    // The server may have started a session all the same.
    expect(calls(END)).toHaveLength(1)
    expect(auth.canRestore()).toBe(false)
  })

  it('revokes the new login when the account response is invalid', async () => {
    const listener = vi.fn()
    auth.subscribe(listener)
    replies['/session'] = [tokens(1)]
    replies['/me'] = [json(200, { ...USER, roles: 'CUSTOMER' })]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(
      /Something went wrong/,
    )
    expect(calls(END)).toHaveLength(1)
    expect(auth.canRestore()).toBe(false)
    expect(listener).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cannot be completed after a logout', async () => {
    const pending = deferred()
    replies['/session'] = [pending.promise]
    const result = auth.login(USER.email, PASSWORD)
    await auth.logout()
    pending.resolve(tokens(1))
    await expect(result).rejects.toThrow(/cancelled/)
    expect(calls(END)).toHaveLength(1)
    expect(auth.canRestore()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('replaces an earlier session, which the server ends by its cookie', async () => {
    await signIn()
    const mark = stored.get(KEY)
    replies['/session'] = [tokens(2)]
    await auth.login(USER.email, PASSWORD)
    expect(calls(END)).toHaveLength(0)
    expect(stored.get(KEY)).not.toBe(mark)
    expect(vi.getTimerCount()).toBe(1)
  })

  it('ends an earlier session too when its replacement fails', async () => {
    const { listener } = await signIn()
    replies['/session'] = [tokens(2)]
    replies['/me'] = [problem(503, 'UPSTREAM_UNAVAILABLE')]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(/unavailable/)
    expect(listener.mock.calls).toEqual([[null]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps an earlier session when the password is wrong', async () => {
    const { listener } = await signIn()
    replies['/session'] = [problem(401, 'INVALID_CREDENTIALS')]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(/incorrect/)
    expect(listener).not.toHaveBeenCalled()
    expect(auth.canRestore()).toBe(true)
  })
})

describe('register', () => {
  it('sends only the accepted fields, then signs in', async () => {
    replies['/register'] = [json(201, USER)]
    replies['/session'] = [tokens(1)]
    await expect(
      auth.register({ ...INPUT, role: 'ADMIN' } as typeof INPUT),
    ).resolves.toEqual(USER)
    expect(bodies('/register')).toEqual([
      {
        firstName: 'Amina',
        lastName: 'Otieno',
        email: USER.email,
        password: PASSWORD,
      },
    ])
  })

  it('reports a taken email and invalid fields without signing in', async () => {
    replies['/register'] = [
      problem(409, 'EMAIL_TAKEN'),
      problem(400, 'VALIDATION_FAILED', [
        { field: 'password', message: 'raw' },
        { field: 'toString', message: 'raw' },
      ]),
      problem(400, 'VALIDATION_FAILED'),
    ]
    await expect(auth.register(INPUT)).rejects.toThrow(/already exists/)
    await expect(auth.register(INPUT)).rejects.toThrow(
      /^Use a password of 12 to 72 characters\.$/,
    )
    await expect(auth.register(INPUT)).rejects.toThrow(/Check your details/)
    expect(calls('/session')).toHaveLength(0)
  })

  it('rejects a password over 72 bytes before sending it', async () => {
    await expect(
      auth.register({ ...INPUT, password: 'é'.repeat(37) }),
    ).rejects.toThrow(/too long/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says the account exists when only the sign-in fails', async () => {
    replies['/register'] = [json(201, USER)]
    replies['/session'] = [problem(503, 'UPSTREAM_UNAVAILABLE')]
    await expect(auth.register(INPUT)).rejects.toThrow(/account was created/)
  })
})

describe('refresh', () => {
  it('renews before expiry, with no token in the request', async () => {
    const { listener } = await signIn()
    replies[REFRESH] = [tokens(2), tokens(3)]
    await vi.advanceTimersByTimeAsync(REFRESH_AT - 1)
    expect(calls(REFRESH)).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    expect(calls(REFRESH)).toHaveLength(2)
    for (const [, init] of calls(REFRESH)) {
      expect(init.body).toBeUndefined()
      expect(init.headers).toMatchObject({ 'X-Session-Request': '1' })
    }
    expect(listener).not.toHaveBeenCalled()

    await auth.logout()
    expect(calls(END)).toHaveLength(1)
    expect(calls(END)[0][1].headers).toMatchObject({ 'X-Session-Request': '1' })
  })

  it.each(['INVALID_REFRESH_TOKEN', 'REFRESH_TOKEN_REUSED'])(
    'ends the session on %s',
    async (code) => {
      const { listener } = await signIn()
      replies[REFRESH] = [problem(401, code)]
      await vi.advanceTimersByTimeAsync(REFRESH_AT)
      expect(listener.mock.calls).toEqual([[null]])
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  it('ends the session on a malformed response rather than asking again', async () => {
    const { listener } = await signIn()
    replies[REFRESH] = [json(200, {})]
    await vi.advanceTimersByTimeAsync(REFRESH_AT + 60_000)
    expect(listener.mock.calls).toEqual([[null]])
    expect(calls(REFRESH)).toHaveLength(1)
  })

  it('recovers from temporary failures', async () => {
    const { listener } = await signIn()
    replies[REFRESH] = [
      new TypeError('offline'),
      problem(503, 'UPSTREAM_UNAVAILABLE'),
      tokens(2),
    ]
    await vi.advanceTimersByTimeAsync(REFRESH_AT + 20_000)
    expect(calls(REFRESH)).toHaveLength(3)
    expect(listener).not.toHaveBeenCalled()
  })

  it('expires after repeated temporary failures', async () => {
    const { listener } = await signIn()
    replies[REFRESH] = Array.from(
      { length: 4 },
      () => new TypeError('offline'),
    )
    await vi.advanceTimersByTimeAsync(REFRESH_AT + 20_000)
    expect(listener).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(listener.mock.calls).toEqual([[null]])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not revive a session when a rotation finishes after logout', async () => {
    const { listener } = await signIn()
    const pending = deferred()
    replies[REFRESH] = [pending.promise]
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    await auth.logout()
    pending.resolve(tokens(2))
    await vi.advanceTimersByTimeAsync(0)
    expect(calls(END)).toHaveLength(1)
    expect(auth.canRestore()).toBe(false)
    expect(listener.mock.calls).toEqual([[null]])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('logout and subscribe', () => {
  it('signs out locally at once, even when the server cannot be reached', async () => {
    const { listener } = await signIn()
    replies[END] = [new TypeError('offline')]
    const done = auth.logout()
    expect(listener.mock.calls).toEqual([[null]])
    await expect(done).resolves.toBeUndefined()
    await auth.logout()
    expect(calls(END)).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops notifying after unsubscribe', async () => {
    const { listener, unsubscribe } = await signIn()
    unsubscribe()
    await auth.logout()
    expect(listener).not.toHaveBeenCalled()
  })

  it('never logs', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      (m) => vi.spyOn(console, m).mockImplementation(() => {}),
    )
    replies['/session'] = [problem(401, 'INVALID_CREDENTIALS')]
    await auth.login(USER.email, PASSWORD).catch(() => {})
    await signIn()
    await auth.logout()
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
      spy.mockRestore()
    }
  })
})

describe('authenticated dashboard requests', () => {
  const path = '/api/v1/policies'
  it('cannot send a bearer token outside the local API', async () => {
    await signIn()
    for (const target of [
      'https://example.com/api/v1/policies',
      '//example.com/',
      '/api/v1/../../internal/test',
    ]) {
      await expect(auth.authFetch(target)).rejects.toThrow()
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('uses the rotated access token and refuses redirects', async () => {
    await signIn()
    replies[REFRESH] = [tokens(2)]
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    replies[path] = [json(200, {})]
    await auth.authFetch(path)
    const init = fetchMock.mock.calls.at(-1)![1]
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer access-2',
    )
    expect(init).toMatchObject({
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    })
  })

  it('ends an expired session and stops further requests', async () => {
    const { listener, unsubscribe } = await signIn()
    replies[path] = [problem(401, 'EXPIRED')]
    expect((await auth.authFetch(path)).status).toBe(401)
    expect(listener).toHaveBeenCalledWith(null)
    await expect(auth.authFetch(path)).rejects.toThrow()
    unsubscribe()
  })

  it('discards a response from an account that has signed out', async () => {
    await signIn()
    const pending = deferred()
    replies[path] = [pending.promise]
    const result = auth.authFetch(path)
    await auth.logout()
    pending.resolve(json(200, {}))
    await expect(result).rejects.toThrow()
  })

  it('retries a stale GET when the access token rotated during the request', async () => {
    await signIn()
    const pending = deferred()
    replies[path] = [pending.promise, json(200, {})]
    replies[REFRESH] = [tokens(2)]
    const result = auth.authFetch(path)
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    pending.resolve(problem(401, 'EXPIRED'))
    expect((await result).status).toBe(200)
  })
})

describe('early reads', () => {
  const POLICIES = '/api/v1/policies?page=0&size=100'
  const token = (roles: string[], n = 1) => `head.${btoa(JSON.stringify({ sub: USER.id, roles, n })).replace(/=+$/, '')}.sign`
  const accept = (roles: string[], n = 1) =>
    json(200, { accessToken: token(roles, n), tokenType: 'Bearer', expiresIn: 900 })
  const reads = () => fetchMock.mock.calls.filter(([url]) => url === POLICIES)

  beforeEach(() => auth.readEarly(() => [POLICIES]))

  it('sends them beside the account request, and answers one read with each', async () => {
    const me = deferred()
    replies['/session'] = [accept(['CUSTOMER'])]
    replies['/me'] = [me.promise]
    replies[POLICIES] = [json(200, { n: 1 }), json(200, { n: 2 })]
    const signedIn = auth.login(USER.email, PASSWORD)
    await vi.waitFor(() => expect(reads()).toHaveLength(1))
    expect((reads()[0][1].headers as Headers).get('Authorization')).toBe(`Bearer ${token(['CUSTOMER'])}`)
    // Nobody is signed in yet, so nothing can be read.
    await expect(auth.authFetch(POLICIES)).rejects.toThrow('sign in again')

    me.resolve(json(200, USER))
    await signedIn
    await expect((await auth.authFetch(POLICIES)).json()).resolves.toEqual({ n: 1 })
    expect(reads()).toHaveLength(1)
    await expect((await auth.authFetch(POLICIES)).json()).resolves.toEqual({ n: 2 })
    expect(reads()).toHaveLength(2)
  })

  it.each([['staff', () => accept(['ADJUSTER'])], ['a token it cannot read', () => tokens(1)]])(
    'sends none for %s',
    async (_who, reply) => {
      replies['/session'] = [reply()]
      await auth.login(USER.email, PASSWORD)
      expect(reads()).toHaveLength(0)
    },
  )

  it('never shows one customer what was read for another', async () => {
    replies['/session'] = [accept(['CUSTOMER'], 1), accept(['CUSTOMER'], 2)]
    replies['/me'] = [json(503, {})]
    replies[POLICIES] = [json(200, { of: 'first' }), json(200, { of: 'second' })]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow('unavailable')
    await auth.login('other@example.com', PASSWORD)
    await expect((await auth.authFetch(POLICIES)).json()).resolves.toEqual({ of: 'second' })
  })

  it.each([
    ['after a change', () => auth.authFetch('/api/v1/quotes', { method: 'POST' })],
    ['once it is old', () => vi.advanceTimersByTimeAsync(11_000)],
  ])('reads again %s', async (_when, meanwhile) => {
    replies['/session'] = [accept(['CUSTOMER'])]
    replies['/api/v1/quotes'] = [json(200, {})]
    replies[POLICIES] = [json(200, { n: 1 }), json(200, { n: 2 })]
    await auth.login(USER.email, PASSWORD)
    await meanwhile()
    await expect((await auth.authFetch(POLICIES)).json()).resolves.toEqual({ n: 2 })
  })

  it('ends the session when an early read says it is over, and passes on a lost one', async () => {
    replies['/session'] = [accept(['CUSTOMER'], 1), accept(['CUSTOMER'], 2)]
    replies[POLICIES] = [new Error('offline'), json(401, {})]
    await auth.login(USER.email, PASSWORD)
    await expect(auth.authFetch(POLICIES)).rejects.toThrow('offline')
    await auth.login(USER.email, PASSWORD)
    expect((await auth.authFetch(POLICIES)).status).toBe(401)
    await expect(auth.authFetch(POLICIES)).rejects.toThrow('sign in again')
  })
})

describe('reopening the session after a reload', () => {
  const token = (sub: string) => `head.${btoa(JSON.stringify({ sub, roles: ['CUSTOMER'] })).replace(/=+$/, '')}.sign`
  const tokenFor = (sub: string) =>
    json(200, { accessToken: token(sub), tokenType: 'Bearer', expiresIn: 900 })
  const OTHER = { ...USER, id: '6f1c2d6e-0000-4000-8000-000000000002', email: 'other@example.com' }

  async function reload() {
    await load()
    const listener = vi.fn()
    auth.subscribe(listener)
    return listener
  }

  it('asks for a new access token, loads the account and notifies', async () => {
    await signIn()
    const listener = await reload()
    expect(auth.canRestore()).toBe(true)
    replies[REFRESH] = [tokens(2)]

    await auth.restore()

    expect(listener.mock.calls).toEqual([[USER]])
    expect(calls('/me').at(-1)![1].headers).toMatchObject({ Authorization: 'Bearer access-2' })
    expect(vi.getTimerCount()).toBe(1)
    await auth.logout()
    expect(calls(END)).toHaveLength(1)
  })

  it('stores a mark only: no token, no account', async () => {
    replies['/session'] = [tokenFor(USER.id)]
    await auth.login(USER.email, PASSWORD)
    expect([...stored.keys()]).toEqual([KEY])
    const mark = stored.get(KEY)!
    expect(mark).toMatch(/^[a-z0-9]+$/)
    for (const secret of [token(USER.id), USER.id, USER.email, PASSWORD]) expect(secret).not.toContain(mark)
  })

  it('asks nothing of a browser without a session, before a login or after a sign-out', async () => {
    await auth.restore()
    await signIn()
    await auth.logout()
    fetchMock.mockClear()
    const listener = await reload()
    expect(auth.canRestore()).toBe(false)
    await auth.restore()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(listener).not.toHaveBeenCalled()
  })

  it.each(['INVALID_REFRESH_TOKEN', 'REFRESH_TOKEN_REUSED'])('says that the session ended on %s, once', async (code) => {
    await signIn()
    const listener = await reload()
    replies[REFRESH] = [problem(401, code)]
    await expect(auth.restore()).rejects.toThrow(/session ended/)
    expect(listener).not.toHaveBeenCalled()
    expect(auth.canRestore()).toBe(false)
    await expect(auth.restore()).resolves.toBeUndefined()
  })

  it.each([
    ['the refresh', () => (replies[REFRESH] = [new TypeError('offline')])],
    ['the account', () => {
      replies[REFRESH] = [tokens(2)]
      replies['/me'] = [problem(503, 'UPSTREAM_UNAVAILABLE')]
    }],
  ])('can be tried again when the server does not answer %s', async (_what, fail) => {
    await signIn()
    let listener = await reload()
    fail()
    await expect(auth.restore()).rejects.toThrow(/could not reopen/)
    expect(listener).not.toHaveBeenCalled()
    expect(calls(END)).toHaveLength(0)

    listener = await reload()
    replies[REFRESH] = [tokens(3)]
    await auth.restore()
    expect(listener.mock.calls).toEqual([[USER]])
  })

  it('is cancelled by a sign-out, which ends the session on the server', async () => {
    await signIn()
    const listener = await reload()
    const pending = deferred()
    replies[REFRESH] = [pending.promise]
    const restoring = auth.restore()
    await auth.logout()
    pending.resolve(tokens(2))
    await restoring
    expect(listener).not.toHaveBeenCalled()
    expect(calls(END)).toHaveLength(1)
    expect(auth.canRestore()).toBe(false)
  })

  it.each([
    ['on the next page', async () => {
      await reload()
      expect(auth.canRestore()).toBe(false)
      await auth.restore()
    }],
    ['when the connection is back', async () => windowEvents.online({})],
  ])('finishes a sign-out that could not reach the server %s', async (_when, later) => {
    await signIn()
    replies[END] = [new TypeError('offline')]
    await auth.logout()
    expect(calls(END)).toHaveLength(1)

    await later()

    await vi.waitFor(() => expect(stored.size).toBe(0))
    expect(calls(END)).toHaveLength(2)
    expect(calls(REFRESH)).toHaveLength(0)
  })

  it.each([
    ['signs out', () => stored.set(KEY, 'ending')],
    ['has signed out', () => stored.delete(KEY)],
    ['signs in as someone else', () => stored.set(KEY, 'another')],
  ])('ends this tab when another one %s, and leaves the cookie to it', async (_what, other) => {
    const { listener } = await signIn()
    windowEvents.storage({ key: 'unrelated' })
    expect(listener).not.toHaveBeenCalled()
    other()
    const mark = stored.get(KEY)
    windowEvents.storage({ key: KEY })
    expect(listener.mock.calls).toEqual([[null]])
    await expect(auth.authFetch('/api/v1/policies')).rejects.toThrow('sign in again')
    expect(calls(END)).toHaveLength(0)
    expect(stored.get(KEY)).toBe(mark)
  })

  it('notices the other tab without an event, when the page comes back or before it renews', async () => {
    const first = await signIn()
    stored.set(KEY, 'another')
    windowEvents.pageshow({ persisted: true })
    expect(first.listener.mock.calls).toEqual([[null]])

    await load()
    const second = await signIn()
    stored.set(KEY, 'another')
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    expect(second.listener.mock.calls).toEqual([[null]])
    expect(calls(REFRESH)).toHaveLength(0)
  })

  it('does not open an account that another tab signed out meanwhile', async () => {
    await signIn()
    const listener = await reload()
    const me = deferred()
    replies[REFRESH] = [tokens(2)]
    replies['/me'] = [me.promise]
    const restoring = auth.restore().catch((e: Error) => e.message)
    await vi.waitFor(() => expect(calls('/me')).toHaveLength(2))
    stored.delete(KEY)
    me.resolve(json(200, USER))
    expect(await restoring).toMatch(/session ended/)
    expect(listener).not.toHaveBeenCalled()
  })

  it('never carries on as another customer', async () => {
    replies['/session'] = [tokenFor(USER.id)]
    await auth.login(USER.email, PASSWORD)
    const listener = vi.fn()
    auth.subscribe(listener)
    replies[REFRESH] = [tokenFor(OTHER.id)]
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    expect(listener.mock.calls).toEqual([[null]])
    await expect(auth.authFetch('/api/v1/policies')).rejects.toThrow('sign in again')
    // Their session is not this tab's to end.
    expect(calls(REFRESH)).toHaveLength(1)
  })

  it('works until the reload when the browser refuses storage', async () => {
    const refuse = () => {
      throw new Error('SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse })
    const { user, listener } = await signIn()
    expect(user).toEqual(USER)
    replies[REFRESH] = [tokens(2)]
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    expect(listener).not.toHaveBeenCalled()
    await auth.logout()
    expect(calls(END)).toHaveLength(1)
    await load()
    expect(auth.canRestore()).toBe(false)
  })

  it('takes turns with other tabs', async () => {
    let queue: Promise<unknown> = Promise.resolve()
    const request = vi.fn((_name: string, work: () => Promise<unknown>) => {
      const turn = queue.then(work)
      queue = turn.catch(() => {})
      return turn
    })
    vi.stubGlobal('navigator', { locks: { request } })
    await signIn()
    // Another tab is renewing the session.
    const other = deferred()
    void request(KEY, () => other.promise)

    const done = auth.logout()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls(END)).toHaveLength(0)
    other.resolve(noContent())
    await done
    expect(calls(END)).toHaveLength(1)
    expect(new Set(request.mock.calls.map(([name]) => name))).toEqual(new Set([KEY]))
  })
})
