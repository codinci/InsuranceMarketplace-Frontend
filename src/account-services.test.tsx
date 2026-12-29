// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { passwordProblem, takeResetToken } from './account-services'
import { ForgotPassword, ResetPassword, useResetToken } from './account-services-pages'
import { followUp, loadInbox, readable } from './inbox-data'
import { InboxPage } from './inbox-page'
import { pageOf as page } from './test-pages'

const TOKEN = 'Ab_-'.repeat(10) + 'xyz'
const NEW_PASSWORD = 'a-brand-new-password'
const reply = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })
const refuse = (status: number, code: string) => reply({ code, detail: 'SERVER TEXT' }, status)
const item = (n: number, type = 'PremiumPaid') => ({
  id: `n${n}`,
  type,
  subject: `Subject ${n}`,
  body: `Body ${n}`,
  sentAt: '2026-12-01T08:00:00Z',
})
const pageOf = (content: unknown[], pages?: Parameters<typeof page>[1]) => reply(page(content, pages))

const net = vi.fn<(path: string, init: RequestInit) => Promise<Response>>()
const sent = () => net.mock.calls.map(([path, init]) => ({ path, body: JSON.parse(String(init.body)) }))

beforeEach(() => {
  net.mockReset()
  vi.stubGlobal('fetch', net)
  window.location.hash = ''
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('inbox', () => {
  it('asks only for a page, and never names a customer', async () => {
    const fetcher = vi.fn(async (_path: string) => pageOf([item(1)], { page: 2, size: 1 }))
    const data = await loadInbox(fetcher, 2)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/v1/notifications?page=2&size=20')
    expect(data).toMatchObject({ page: 2, totalPages: 3, content: [item(1)] })
  })

  it('skips malformed items and refuses a malformed page', async () => {
    const data = await loadInbox(async () => pageOf([item(1), { id: 'x' }, null]), 0)
    expect(data.content).toHaveLength(1)
    await expect(loadInbox(async () => reply({ nope: true }), 0)).rejects.toMatchObject({ status: 502 })
    // Page 0 again, when page 1 was asked for.
    await expect(loadInbox(async () => pageOf([item(1)], { size: 1, total: 2 }), 1)).rejects.toMatchObject({ status: 502 })
  })

  it('shows messages as text and links to the right section', async () => {
    const markup = { ...item(1, 'ClaimApproved'), body: '<img src=x onerror=alert(1)>' }
    render(<InboxPage fetcher={async () => pageOf([markup, item(2, 'SomethingNew')])} />)
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeTruthy()
    expect(document.querySelector('.inbox img')).toBeNull()
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/claims'])
  })

  it('says a message was emailed only when the server says so', async () => {
    const emailed = { ...item(1), emailedAt: '2026-12-01T08:00:05Z' }
    const fetcher = async () => pageOf([emailed, { ...item(2), emailedAt: null }, item(3), { ...item(4), emailedAt: 5 }])
    render(<InboxPage fetcher={fetcher} />)
    await screen.findByText('Subject 4')
    const rows = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(rows.map((row) => /email/i.test(row.textContent ?? ''))).toEqual([true, false, false, false])
    expect(rows[0].textContent).toMatch(/Email notice sent 1 Dec 2026/)
  })

  it('writes dates and amounts like the rest of the app, and leaves policy numbers alone', () => {
    expect(readable('We received KES 8049.95 for POL-BAOBAB-2026-000002, from 2027-01-01 to 2027-12-31.')).toBe(
      'We received KES\u00a08,049.95 for POL-BAOBAB-2026-000002, from 1 Jan 2027 to 31 Dec 2027.',
    )
    expect(readable('KES 1,200 is due.')).toBe('KES 1,200 is due.')
  })

  it('moves between pages and puts focus on the new one', async () => {
    const fetcher = vi.fn(async (path: string) =>
      path.includes('page=0') ? pageOf([item(1)], { size: 1, total: 2 }) : pageOf([item(2)], { page: 1, size: 1 }),
    )
    render(<InboxPage fetcher={fetcher} />)
    await screen.findByText('Subject 1')
    expect((screen.getByRole('button', { name: 'Newer' }) as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Older' }))
    await screen.findByText('Subject 2')
    expect(screen.queryByText('Subject 1')).toBeNull()
    expect(screen.getByText('Page 2 of 2')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Older' }) as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Notifications' })))
  })

  it('shows an empty inbox, and a failure that can be retried without server text', async () => {
    const answers = [refuse(503, 'UPSTREAM_UNAVAILABLE'), pageOf([])]
    render(<InboxPage fetcher={async () => answers.shift()!} />)
    expect((await screen.findByRole('alert')).textContent).not.toContain('SERVER TEXT')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No messages yet')).toBeTruthy()
  })

  it.each([
    ['PayoutFailed', 'claims'],
    ['PolicyExpired', 'policies'],
    ['RefundSucceeded', 'payments'],
    ['UserRegistered', 'plans'],
    ['Unknown', undefined],
  ])('follows %s up under %s', (type, section) => expect(followUp(type)?.section).toBe(section))
})

describe('reset link', () => {
  it('takes the token once and removes it from the address', () => {
    window.location.hash = `#/reset-password?token=${TOKEN}`
    expect(takeResetToken()).toBe(TOKEN)
    expect(window.location.href).not.toContain(TOKEN)
    expect(takeResetToken()).toBeUndefined()
  })

  it.each(['#/reset-password', '#/reset-password?token=short', `#/reset-password?token=${TOKEN}%3Cb%3E`])(
    'treats %s as damaged',
    (hash) => {
      window.location.hash = hash
      expect(takeResetToken()).toBe('')
    },
  )

  it('leaves other addresses alone', () => {
    window.location.hash = '#/policies/p1'
    expect(takeResetToken()).toBeUndefined()
    expect(window.location.hash).toBe('#/policies/p1')
  })

  it('notices a link opened in a tab that is already running', () => {
    function Probe() {
      const [token, clear] = useResetToken()
      return <button onClick={clear}>{token ?? 'none'}</button>
    }
    render(<Probe />)
    expect(screen.getByRole('button').textContent).toBe('none')
    act(() => {
      window.location.hash = `#/reset-password?token=${TOKEN}`
      window.dispatchEvent(new Event('hashchange'))
    })
    expect(screen.getByRole('button').textContent).toBe(TOKEN)
    act(() => screen.getByRole('button').click())
    expect(screen.getByRole('button').textContent).toBe('none')
  })
})

describe('forgot password', () => {
  async function ask(email = ' amina@example.com ') {
    const onBack = vi.fn()
    render(<ForgotPassword onBack={onBack} />)
    await userEvent.type(screen.getByLabelText('Email address'), email)
    await userEvent.click(screen.getByRole('button', { name: 'Send link' }))
    return onBack
  }

  it('confirms without saying whether the account exists', async () => {
    net.mockResolvedValue(reply(undefined, 202))
    const onBack = await ask()
    const heading = await screen.findByRole('heading', { name: 'Check your email' })
    expect(document.activeElement).toBe(heading)
    expect(document.body.textContent).toContain('If amina@example.com belongs to a customer account')
    expect(sent()).toEqual([{ path: '/api/v1/auth/password-reset/request', body: { email: 'amina@example.com' } }])
    await userEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it.each([
    [429, 'RATE_LIMITED', 'Wait 15 minutes'],
    [503, 'PASSWORD_RESET_UNAVAILABLE', 'not available here'],
    [400, 'VALIDATION_FAILED', 'valid email address'],
    [500, 'INTERNAL_ERROR', 'could not reach the service'],
  ])('explains a %i without server text', async (status, code, text) => {
    net.mockResolvedValue(refuse(status, code))
    await ask()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(text)
    expect(alert.textContent).not.toContain('SERVER TEXT')
  })

  it('sends one request while the first is on its way', async () => {
    let answer!: (response: Response) => void
    net.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await ask()
    const form = document.querySelector('form')!
    act(() => {
      form.requestSubmit()
    })
    expect(net).toHaveBeenCalledOnce()
    answer(reply(undefined, 202))
    await screen.findByText('Check your email')
  })
})

describe('choosing a new password', () => {
  const callbacks = () => ({ onDone: vi.fn(), onAgain: vi.fn(), onCancel: vi.fn() })
  async function choose(password = NEW_PASSWORD, props = callbacks()) {
    render(<ResetPassword token={TOKEN} {...props} />)
    await userEvent.type(screen.getByLabelText('New password'), password)
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
    return props
  }

  it('sends the token and password once, then leads to sign in', async () => {
    net.mockResolvedValue(reply(undefined, 204))
    const { onDone } = await choose()
    await screen.findByRole('heading', { name: 'Password changed' })
    expect(sent()).toEqual([
      { path: '/api/v1/auth/password-reset/confirm', body: { token: TOKEN, newPassword: NEW_PASSWORD } },
    ])
    expect(screen.queryByLabelText('New password')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('keeps the token and password out of storage, the address and the page', async () => {
    net.mockResolvedValue(reply(undefined, 204))
    await choose()
    await screen.findByText('Password changed')
    const places =
      JSON.stringify({ ...localStorage }) +
      JSON.stringify({ ...sessionStorage }) +
      window.location.href +
      document.documentElement.outerHTML
    expect(places).not.toContain(TOKEN)
    expect(places).not.toContain(NEW_PASSWORD)
  })

  it('refuses a password the server would refuse, without sending it', async () => {
    expect(passwordProblem('é'.repeat(40))).toContain('too long')
    expect(passwordProblem('x'.repeat(72))).toBe('')
    await choose('tooshort')
    expect((await screen.findByRole('alert')).textContent).toContain('at least 12')
    expect(net).not.toHaveBeenCalled()
  })

  it('offers a new link when this one is used or expired', async () => {
    net.mockResolvedValue(refuse(400, 'INVALID_RESET_TOKEN'))
    const { onAgain } = await choose()
    await screen.findByRole('heading', { name: 'This link won’t work' })
    await userEvent.click(screen.getByRole('button', { name: 'Get a new link' }))
    expect(onAgain).toHaveBeenCalledOnce()
  })

  it('does not ask for a password when the link is damaged', () => {
    render(<ResetPassword token="" {...callbacks()} />)
    expect(screen.getByRole('heading', { name: 'This link won’t work' })).toBeTruthy()
    expect(screen.queryByLabelText('New password')).toBeNull()
  })

  it('says the password may have changed when the answer is lost, and does not resend', async () => {
    net.mockRejectedValue(new TypeError('network'))
    await choose()
    expect((await screen.findByRole('alert')).textContent).toContain('may have changed')
    expect(net).toHaveBeenCalledOnce()
  })
})
