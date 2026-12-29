// @vitest-environment happy-dom
import { Storage } from 'happy-dom'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logout } from './auth'
import { firstReads } from './first-reads'
import { App, start } from './main'
import { signInPage } from './prerender'

const TOKEN = 'Ab_-'.repeat(10) + 'xyz'
const PASSWORD = 'a-long-enough-password'
const NEW_PASSWORD = 'a-brand-new-password'
const CUSTOMER = { id: 'u1', email: 'amina@example.com', firstName: 'Amina', lastName: 'Otieno', roles: ['CUSTOMER'], insurerId: null }
const ADJUSTER = { ...CUSTOMER, id: 's1', firstName: 'Baraka', roles: ['ADJUSTER'], insurerId: 'i1' }

/** The real session code against a small gateway. */
let account: { user: typeof CUSTOMER | typeof ADJUSTER; password: string; used: boolean }
let accessToken: string
/** The server's side of the refresh cookie. */
let cookie: boolean
let calls: { path: string; method: string; body: any; auth: string | null }[]
const signOuts = () => calls.filter((call) => call.method === 'DELETE')
const callsTo = (path: string) => calls.filter((call) => call.path.startsWith(path))

async function gateway(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const path = String(input)
  const body = init.body ? JSON.parse(String(init.body)) : undefined
  const method = init.method ?? 'GET'
  calls.push({ path, method, body, auth: new Headers(init.headers).get('Authorization') })
  const reply = (value: unknown, status = 200) =>
    new Response(value === undefined ? null : JSON.stringify(value), { status })
  switch (path.split('?')[0]) {
    case '/api/v1/auth/session':
      if (method === 'DELETE') {
        cookie = false
        return reply(undefined, 204)
      }
      if (body.password !== account.password) return reply({ code: 'INVALID_CREDENTIALS' }, 401)
      cookie = true
      return reply({ accessToken, tokenType: 'Bearer', expiresIn: 900 })
    case '/api/v1/auth/session/refresh':
      return cookie
        ? reply({ accessToken, tokenType: 'Bearer', expiresIn: 900 })
        : reply({ code: 'INVALID_REFRESH_TOKEN' }, 401)
    case '/api/v1/auth/me':
      return reply(account.user)
    case '/api/v1/auth/password-reset/request':
      return reply(undefined, 202)
    case '/api/v1/auth/password-reset/confirm':
      if (account.used || body.token !== TOKEN) return reply({ code: 'INVALID_RESET_TOKEN' }, 400)
      account.used = true
      account.password = body.newPassword
      return reply(undefined, 204)
    case '/api/v1/me/profile':
      return reply({ code: 'PROFILE_NOT_FOUND' }, 404)
    case '/api/v1/notifications':
      return reply({
        content: [{ id: 'n1', type: 'ClaimApproved', subject: 'Claim approved', body: 'Claim CLM-1 was approved.', sentAt: '2026-12-01T08:00:00Z' }],
        page: 0,
        size: 20,
        totalPages: 1,
        totalElements: 1,
      })
    default:
      return reply({ content: [], page: 0, size: 100, totalPages: 0, totalElements: 0 })
  }
}

const heading = (name: string) => screen.findByRole('heading', { name, level: 1 })

async function signIn(password = PASSWORD) {
  await userEvent.type(await screen.findByLabelText('Email address'), CUSTOMER.email)
  await userEvent.type(screen.getByLabelText('Password'), password)
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

/** What the browser does when a link is opened in a tab that already runs the app. */
function go(hash: string) {
  act(() => {
    window.history.replaceState(null, '', hash)
    window.dispatchEvent(new Event('hashchange'))
  })
}

async function setPassword() {
  await userEvent.type(screen.getByLabelText('New password'), NEW_PASSWORD)
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
  await heading('Password changed')
}

beforeEach(() => {
  // Node 26 can expose unconfigured storage in place of the browser's.
  vi.stubGlobal('localStorage', new Storage())
  vi.stubGlobal('sessionStorage', new Storage())
  account = { user: CUSTOMER, password: PASSWORD, used: false }
  calls = []
  cookie = false
  accessToken = 'access'
  window.history.replaceState(null, '', '/')
  vi.stubGlobal('fetch', vi.fn(gateway))
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(async () => {
  await act(() => logout())
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('password recovery from sign-in', () => {
  it('opens the request screen, and Back returns to sign-in', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(document.activeElement).toBe(await heading('Reset password'))
    expect(document.title).toBe('Reset password | Miale')
    await userEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(document.activeElement).toBe(await heading('Sign in'))
    expect(document.title).toBe('Sign in | Miale')
  })

  it('is not offered while creating an account', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await heading('Create account')
    expect(screen.queryByRole('button', { name: 'Forgot password?' })).toBeNull()
  })

  it('goes from the link to a new password to a signed-in dashboard', async () => {
    window.history.replaceState(null, '', `/#/reset-password?token=${TOKEN}`)
    render(<App />)
    await heading('Choose a new password')
    expect(window.location.href).not.toContain(TOKEN)
    await setPassword()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await signIn(PASSWORD)
    expect((await screen.findByRole('alert')).textContent).toContain('incorrect')
    await userEvent.clear(screen.getByLabelText('Password'))
    await userEvent.type(screen.getByLabelText('Password'), NEW_PASSWORD)
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('link', { name: 'Inbox' })).toBeTruthy()
  })

  it('sends a used link to the request screen', async () => {
    account.used = true
    window.history.replaceState(null, '', `/#/reset-password?token=${TOKEN}`)
    render(<App />)
    await userEvent.type(await screen.findByLabelText('New password'), NEW_PASSWORD)
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Get a new link' }))
    await heading('Reset password')
  })
})

describe('a reset link in a tab that is signed in', () => {
  it.each([
    ['customer', CUSTOMER, 'Your account, Amina'],
    ['staff', ADJUSTER, 'Miale staff, claims queue'],
  ])('comes before the %s workspace, and leaving it unused keeps the session', async (_who, user, landmark) => {
    account.user = user
    render(<App />)
    await signIn()
    await screen.findByRole('link', { name: landmark })

    go(`/#/reset-password?token=${TOKEN}`)

    await heading('Choose a new password')
    expect(screen.queryByRole('link', { name: landmark })).toBeNull()
    expect(window.location.href).not.toContain(TOKEN)
    await userEvent.click(screen.getByRole('button', { name: 'Back to your account' }))
    expect(await screen.findByRole('link', { name: landmark })).toBeTruthy()
    expect(signOuts()).toHaveLength(0)
  })

  it('signs the tab out once the password has changed', async () => {
    render(<App />)
    await signIn()
    await screen.findByRole('link', { name: 'Inbox' })
    go(`/#/reset-password?token=${TOKEN}`)
    await heading('Choose a new password')
    await setPassword()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await heading('Sign in')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(signOuts()).toHaveLength(1)
  })

  it('shows a damaged link too, and asking for a new one signs the tab out', async () => {
    render(<App />)
    await signIn()
    await screen.findByRole('link', { name: 'Inbox' })
    go('/#/reset-password?token=broken')
    await heading('This link won’t work')
    await userEvent.click(screen.getByRole('button', { name: 'Get a new link' }))
    await heading('Reset password')
    expect(signOuts()).toHaveLength(1)
  })
})

describe('signed-in navigation', () => {
  it('moves between the inbox, a claim section and the account', async () => {
    render(<App />)
    await signIn()
    const inbox = await screen.findByRole('link', { name: 'Inbox' })
    expect(inbox.getAttribute('aria-current')).toBeNull()

    await userEvent.click(inbox)
    await heading('Inbox')
    await screen.findByText('Claim CLM-1 was approved.')
    expect(screen.getByRole('link', { name: 'Inbox' }).getAttribute('aria-current')).toBe('page')
    expect(callsTo('/api/v1/notifications')).toMatchObject([
      { path: '/api/v1/notifications?page=0&size=20', auth: 'Bearer access' },
    ])
    const nav = within(screen.getByRole('navigation', { name: 'Main' }))
    expect(nav.getAllByRole('link').filter((item) => item.hasAttribute('aria-current'))).toHaveLength(0)

    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(callsTo('/api/v1/notifications')).toHaveLength(2))

    await userEvent.click(await screen.findByRole('link', { name: 'View claims' }))
    await heading('Claims')
    await waitFor(() => expect(callsTo('/api/v1/claims?')).toHaveLength(2))
    await userEvent.click(screen.getByRole('link', { name: 'Your account, Amina' }))
    await heading('Account')
    expect(screen.getByRole('link', { name: 'Your account, Amina' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Inbox' }).getAttribute('aria-current')).toBeNull()
  })

  it('gives staff their workspace, without an inbox', async () => {
    account.user = ADJUSTER
    render(<App />)
    await signIn()
    await screen.findByRole('link', { name: 'Miale staff, claims queue' })
    go('/#/inbox')
    expect(screen.queryByRole('link', { name: 'Inbox' })).toBeNull()
    expect(callsTo('/api/v1/notifications')).toHaveLength(0)
  })
})

describe('the first page after sign-in', () => {
  it.each([['/', 4], ['/#/policies/p1', 3]])('asks for its records early and only once, at %s', async (address, count) => {
    window.history.replaceState(null, '', address)
    accessToken = `head.${btoa(JSON.stringify({ roles: ['CUSTOMER'] })).replace(/=+$/, '')}.sign`
    const early = firstReads()
    expect(early).toHaveLength(count)
    render(<App />)
    await signIn()
    await screen.findByRole('link', { name: 'Inbox' })
    await waitFor(() => expect(document.querySelector('.dash-loading')).toBeNull())
    const reads = calls.map((call) => call.path)
    for (const path of early) expect(reads.filter((read) => read === path)).toHaveLength(1)
    expect(Math.max(...early.map((path) => reads.indexOf(path)))).toBeLessThan(reads.indexOf('/api/v1/auth/me'))
  })
})

describe('reloading the page', () => {
  /** A session of a page that is gone: the browser has its mark, and its cookie unless the session ended. */
  const reload = (address = '/', alive = true) => {
    cookie = alive
    localStorage.setItem('miale.session', 'mark')
    window.history.replaceState(null, '', address)
    render(<App />)
  }

  it('returns to the page that was open, without a sign-in form in between', async () => {
    reload('/#/inbox')
    expect(screen.getByRole('status').textContent).toContain('Opening your account')
    expect(screen.queryByLabelText('Password')).toBeNull()
    await heading('Inbox')
    await screen.findByText('Claim CLM-1 was approved.')
    expect(callsTo('/api/v1/auth/session').map((call) => call.path)).toEqual(['/api/v1/auth/session/refresh'])
  })

  it('returns staff to their workspace', async () => {
    account.user = ADJUSTER
    reload()
    expect(await screen.findByRole('link', { name: 'Miale staff, claims queue' })).toBeTruthy()
  })

  it('asks to sign in again when the session has ended', async () => {
    reload('/', false)
    await heading('Sign in')
    expect(screen.getByRole('alert').textContent).toContain('Your session ended')
    expect(document.title).toBe('Sign in | Miale')
    await signIn()
    expect(await screen.findByRole('link', { name: 'Inbox' })).toBeTruthy()
  })

  it('stays signed out after Sign out', async () => {
    reload()
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    await heading('Sign in')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(cookie).toBe(false)
    cleanup()
    calls = []
    render(<App />)
    await heading('Sign in')
    expect(calls).toHaveLength(0)
  })

  it('shows a reset link first, and a changed password ends the session', async () => {
    reload(`/#/reset-password?token=${TOKEN}`)
    await heading('Choose a new password')
    await setPassword()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await heading('Sign in')
    expect(screen.queryByRole('link', { name: 'Inbox' })).toBeNull()
    await waitFor(() => expect(cookie).toBe(false))
  })
})

describe('the sign-in page drawn by the build', () => {
  let root: HTMLElement
  beforeEach(() => {
    root = document.body.appendChild(document.createElement('div'))
    root.innerHTML = signInPage()
  })
  afterEach(async () => {
    await act(() => createRoot(root).unmount())
    root.remove()
    delete window.startup
    document.documentElement.className = ''
  })

  it('is taken over in place, keeping what was typed and where', async () => {
    const email = screen.getByLabelText<HTMLInputElement>('Email address')
    const html = root.innerHTML
    email.value = CUSTOMER.email
    email.focus()
    await act(() => start(root))
    expect(root.innerHTML).toBe(html)
    expect(screen.getByLabelText('Email address')).toBe(email)
    expect(email.value).toBe(CUSTOMER.email)
    expect(document.activeElement).toBe(email)
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(document.activeElement).toBe(await heading('Create account'))
  })

  it('sends a form that was submitted before the app was ready', async () => {
    const form = root.querySelector('form')!
    expect(form.method).toBe('post')
    screen.getByLabelText<HTMLInputElement>('Email address').value = CUSTOMER.email
    screen.getByLabelText<HTMLInputElement>('Password').value = PASSWORD
    window.startup = () => form
    await act(() => start(root))
    expect(await screen.findByRole('link', { name: 'Inbox' })).toBeTruthy()
    expect(callsTo('/api/v1/auth/session')).toHaveLength(1)
    expect(window.startup).toBeUndefined()
  })

  it('leaves the page to report a start that fails', async () => {
    window.startup = vi.fn(() => undefined)
    const broken = vi.spyOn(root, 'firstElementChild', 'get').mockImplementation(() => {
      throw new Error('broken')
    })
    expect(() => start(root)).toThrow('broken')
    expect(window.startup).not.toHaveBeenCalled()
    broken.mockRestore()
  })

  it('gives way to a session that is being reopened', async () => {
    cookie = true
    localStorage.setItem('miale.session', 'mark')
    await act(() => start(root))
    expect(screen.queryByLabelText('Email address')).toBeNull()
    expect(await screen.findByRole('link', { name: 'Inbox' })).toBeTruthy()
  })

  it('gives way to a password reset link', async () => {
    document.documentElement.className = 'elsewhere'
    window.history.replaceState(null, '', `/#/reset-password?token=${TOKEN}`)
    await act(() => start(root))
    await heading('Choose a new password')
    expect(screen.queryByLabelText('Email address')).toBeNull()
  })
})
