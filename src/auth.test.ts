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
    refreshToken: `refresh-${n}`,
  })
const problem = (status: number, code: string, errors?: unknown) =>
  json(status, { status, code, detail: 'INTERNAL server detail', errors })
const noContent = () => new Response(null, { status: 204 })

let auth: Auth
let replies: Record<string, Reply[]>
const fetchMock = vi.fn(
  async (url: string, _init: RequestInit): Promise<Response> => {
    const path = url.replace('/api/v1/auth', '')
    const reply = replies[path]?.shift()
    if (!reply) {
      if (path === '/logout') return noContent()
      if (path === '/me') return json(200, USER)
      throw new Error(`Unexpected request to ${url}`)
    }
    if (reply instanceof Error) throw reply
    return reply
  },
)

const calls = (path: string) =>
  fetchMock.mock.calls.filter(([url]) => url === `/api/v1/auth${path}`)
const bodies = (path: string) =>
  calls(path).map(([, init]) => JSON.parse(String(init.body)))
const deferred = () => {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((done) => (resolve = done))
  return { promise, resolve }
}

async function signIn() {
  replies['/login'] = [tokens(1)]
  const user = await auth.login(USER.email, PASSWORD)
  const listener = vi.fn()
  const unsubscribe = auth.subscribe(listener)
  return { user, listener, unsubscribe }
}

beforeEach(async () => {
  vi.useFakeTimers()
  replies = {}
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.resetModules()
  auth = await import('./auth')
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
    replies['/login'] = [tokens(1)]

    await expect(auth.login(' amina@example.com ', PASSWORD)).resolves.toEqual(
      USER,
    )

    expect(bodies('/login')).toEqual([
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
    replies['/login'] = [problem(status, code)]
    const error: Error = await auth.login(USER.email, PASSWORD).catch((e) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toMatch(message)
    expect(error.message).not.toContain('INTERNAL')
    expect(calls('/me')).toHaveLength(0)
  })

  it('handles network failures and non-JSON error pages', async () => {
    replies['/login'] = [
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
      { accessToken: 'a', refreshToken: 'r', tokenType: 'MAC', expiresIn: 900 },
    ],
    [
      'bad expiry',
      {
        accessToken: 'a',
        refreshToken: 'r',
        tokenType: 'Bearer',
        expiresIn: '900',
      },
    ],
    [
      'header injection',
      {
        accessToken: 'a\nX: 1',
        refreshToken: 'r',
        tokenType: 'Bearer',
        expiresIn: 900,
      },
    ],
  ])('rejects an invalid token response: %s', async (_name, body) => {
    replies['/login'] = [json(200, body)]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(
      /Something went wrong/,
    )
    expect(calls('/me')).toHaveLength(0)
  })

  it('revokes the new login when the account response is invalid', async () => {
    const listener = vi.fn()
    auth.subscribe(listener)
    replies['/login'] = [tokens(1)]
    replies['/me'] = [json(200, { ...USER, roles: 'CUSTOMER' })]
    await expect(auth.login(USER.email, PASSWORD)).rejects.toThrow(
      /Something went wrong/,
    )
    expect(bodies('/logout')).toEqual([{ refreshToken: 'refresh-1' }])
    expect(listener).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cannot be completed after a logout', async () => {
    const pending = deferred()
    replies['/login'] = [pending.promise]
    const result = auth.login(USER.email, PASSWORD)
    await auth.logout()
    pending.resolve(tokens(1))
    await expect(result).rejects.toThrow(/cancelled/)
    expect(bodies('/logout')).toEqual([{ refreshToken: 'refresh-1' }])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('replaces and revokes an earlier session', async () => {
    await signIn()
    replies['/login'] = [tokens(2)]
    await auth.login(USER.email, PASSWORD)
    expect(bodies('/logout')).toEqual([{ refreshToken: 'refresh-1' }])
    expect(vi.getTimerCount()).toBe(1)
  })
})

describe('register', () => {
  it('sends only the accepted fields, then signs in', async () => {
    replies['/register'] = [json(201, USER)]
    replies['/login'] = [tokens(1)]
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
    expect(calls('/login')).toHaveLength(0)
  })

  it('rejects a password over 72 bytes before sending it', async () => {
    await expect(
      auth.register({ ...INPUT, password: 'é'.repeat(37) }),
    ).rejects.toThrow(/too long/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says the account exists when only the sign-in fails', async () => {
    replies['/register'] = [json(201, USER)]
    replies['/login'] = [problem(503, 'UPSTREAM_UNAVAILABLE')]
    await expect(auth.register(INPUT)).rejects.toThrow(/account was created/)
  })
})

describe('refresh', () => {
  it('rotates before expiry and uses each new refresh token once', async () => {
    const { listener } = await signIn()
    replies['/refresh'] = [tokens(2), tokens(3)]
    await vi.advanceTimersByTimeAsync(REFRESH_AT - 1)
    expect(calls('/refresh')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    expect(bodies('/refresh')).toEqual([
      { refreshToken: 'refresh-1' },
      { refreshToken: 'refresh-2' },
    ])
    expect(listener).not.toHaveBeenCalled()

    await auth.logout()
    expect(bodies('/logout')).toEqual([{ refreshToken: 'refresh-3' }])
  })

  it.each(['INVALID_REFRESH_TOKEN', 'REFRESH_TOKEN_REUSED'])(
    'ends the session on %s',
    async (code) => {
      const { listener } = await signIn()
      replies['/refresh'] = [problem(401, code)]
      await vi.advanceTimersByTimeAsync(REFRESH_AT)
      expect(listener.mock.calls).toEqual([[null]])
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  it('ends the session on a malformed response rather than reusing a spent token', async () => {
    const { listener } = await signIn()
    replies['/refresh'] = [json(200, {})]
    await vi.advanceTimersByTimeAsync(REFRESH_AT + 60_000)
    expect(listener.mock.calls).toEqual([[null]])
    expect(calls('/refresh')).toHaveLength(1)
  })

  it('recovers from temporary failures', async () => {
    const { listener } = await signIn()
    replies['/refresh'] = [
      new TypeError('offline'),
      problem(503, 'UPSTREAM_UNAVAILABLE'),
      tokens(2),
    ]
    await vi.advanceTimersByTimeAsync(REFRESH_AT + 20_000)
    expect(calls('/refresh')).toHaveLength(3)
    expect(listener).not.toHaveBeenCalled()
  })

  it('expires after repeated temporary failures', async () => {
    const { listener } = await signIn()
    replies['/refresh'] = Array.from(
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
    replies['/refresh'] = [pending.promise]
    await vi.advanceTimersByTimeAsync(REFRESH_AT)
    await auth.logout()
    pending.resolve(tokens(2))
    await vi.advanceTimersByTimeAsync(0)
    expect(bodies('/logout')).toEqual([
      { refreshToken: 'refresh-1' },
      { refreshToken: 'refresh-2' },
    ])
    expect(listener.mock.calls).toEqual([[null]])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('logout and subscribe', () => {
  it('signs out locally at once, even when the server cannot be reached', async () => {
    const { listener } = await signIn()
    replies['/logout'] = [new TypeError('offline')]
    const done = auth.logout()
    expect(listener.mock.calls).toEqual([[null]])
    await expect(done).resolves.toBeUndefined()
    await auth.logout()
    expect(calls('/logout')).toHaveLength(1)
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
    replies['/login'] = [problem(401, 'INVALID_CREDENTIALS')]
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
    replies['/refresh'] = [tokens(2)]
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
    replies['/refresh'] = [tokens(2)]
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
    json(200, { accessToken: token(roles, n), tokenType: 'Bearer', expiresIn: 900, refreshToken: `refresh-${n}` })
  const reads = () => fetchMock.mock.calls.filter(([url]) => url === POLICIES)

  beforeEach(() => auth.readEarly(() => [POLICIES]))

  it('sends them beside the account request, and answers one read with each', async () => {
    const me = deferred()
    replies['/login'] = [accept(['CUSTOMER'])]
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
      replies['/login'] = [reply()]
      await auth.login(USER.email, PASSWORD)
      expect(reads()).toHaveLength(0)
    },
  )

  it('never shows one customer what was read for another', async () => {
    replies['/login'] = [accept(['CUSTOMER'], 1), accept(['CUSTOMER'], 2)]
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
    replies['/login'] = [accept(['CUSTOMER'])]
    replies['/api/v1/quotes'] = [json(200, {})]
    replies[POLICIES] = [json(200, { n: 1 }), json(200, { n: 2 })]
    await auth.login(USER.email, PASSWORD)
    await meanwhile()
    await expect((await auth.authFetch(POLICIES)).json()).resolves.toEqual({ n: 2 })
  })

  it('ends the session when an early read says it is over, and passes on a lost one', async () => {
    replies['/login'] = [accept(['CUSTOMER'], 1), accept(['CUSTOMER'], 2)]
    replies[POLICIES] = [new Error('offline'), json(401, {})]
    await auth.login(USER.email, PASSWORD)
    await expect(auth.authFetch(POLICIES)).rejects.toThrow('offline')
    await auth.login(USER.email, PASSWORD)
    expect((await auth.authFetch(POLICIES)).status).toBe(401)
    await expect(auth.authFetch(POLICIES)).rejects.toThrow('sign in again')
  })
})
