/** The customer inbox, and the two password recovery screens for the sign-in panel. */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, Eye, EyeOff, LockKeyhole, Mail } from 'lucide-react'
import {
  confirmReset,
  followUp,
  loadInbox,
  passwordProblem,
  RecoveryError,
  requestReset,
  takeResetToken,
} from './account-services'
import { formatTime, link, type Fetcher } from './dashboard-data'
import { Async, Empty, PageHead, useResource } from './dashboard-parts'
import './account-services.css'

/* ---------- Inbox ---------- */

export function InboxPage({ fetcher }: { fetcher: Fetcher }) {
  const [page, setPage] = useState(0)
  const inbox = useResource(`inbox:${page}`, () => loadInbox(fetcher, page))
  const list = useRef<HTMLDivElement>(null)
  const turned = useRef(false)
  const ready = inbox.state === 'ready'

  // The button that was pressed may be gone on the new page.
  useEffect(() => {
    if (ready && turned.current) list.current?.focus()
  }, [ready, page])

  const turn = (to: number) => {
    turned.current = true
    setPage(to)
  }

  return (
    <>
      <PageHead title="Inbox" text="Updates about your cover, claims and payments, newest first." />
      <Async resource={inbox} what="your inbox" rows={5}>
        {({ content, totalPages }) => (
          <div className="inbox" ref={list} tabIndex={-1} aria-label="Notifications" role="region">
            {content.length ? (
              <ul>
                {content.map((item) => {
                  const next = followUp(item.type)
                  return (
                    <li key={item.id}>
                      <div>
                        <h2>{item.subject}</h2>
                        <time dateTime={item.sentAt}>{formatTime(item.sentAt)}</time>
                      </div>
                      <p>{item.body}</p>
                      {next && (
                        <a className="dash-link" href={link(next.section)}>
                          {next.text} <ArrowRight size={16} aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <Empty title={page ? 'Nothing more here' : 'No messages yet'}>
                {page ? 'Go back to see newer messages.' : 'We will tell you here when something changes on your account.'}
              </Empty>
            )}
            {(totalPages > 1 || page > 0) && (
              <nav className="inbox-pages" aria-label="Inbox pages">
                <button type="button" className="dash-link" disabled={page === 0} onClick={() => turn(page - 1)}>
                  <ArrowLeft size={16} aria-hidden="true" /> Newer
                </button>
                <span>
                  Page {page + 1} of {Math.max(totalPages, page + 1)}
                </span>
                <button
                  type="button"
                  className="dash-link"
                  disabled={page + 1 >= totalPages}
                  onClick={() => turn(page + 1)}
                >
                  Older <ArrowRight size={16} aria-hidden="true" />
                </button>
              </nav>
            )}
          </div>
        )}
      </Async>
    </>
  )
}

/* ---------- Password recovery ---------- */

/**
 * The token of a reset link opened in this tab, already removed from the address. An empty string is a damaged link.
 * The token stays in memory until clear() or a reload.
 */
export function useResetToken(): [string | undefined, () => void] {
  const [token, setToken] = useState(takeResetToken)
  useEffect(() => {
    const check = () => {
      const next = takeResetToken()
      if (next !== undefined) setToken(next)
    }
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [])
  return [token, useCallback(() => setToken(undefined), [])]
}

function Heading({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus({ preventScroll: true }), [])
  return (
    <h1 ref={heading} tabIndex={-1}>
      {children}
    </h1>
  )
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <div className="error" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      {children}
    </div>
  )
}

/** Runs one submission at a time and keeps the last problem. */
function useSubmit() {
  const busy = useRef(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState<RecoveryError>()
  async function run(send: () => Promise<void>, done: () => void) {
    if (busy.current) return
    busy.current = true
    setWaiting(true)
    setError(undefined)
    try {
      await send()
      done()
    } catch (problem) {
      setError(
        problem instanceof RecoveryError
          ? problem
          : new RecoveryError('unknown', 'Something went wrong. Please try again.'),
      )
    } finally {
      busy.current = false
      setWaiting(false)
    }
  }
  return { waiting, error, setError, run }
}

/** Asks for a link. The confirmation never says whether the account exists, because we are not told. */
export function ForgotPassword({ onBack }: { onBack: () => void }) {
  const [sentTo, setSentTo] = useState('')
  const { waiting, error, run } = useSubmit()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email')).trim()
    void run(
      () => requestReset(email),
      () => setSentTo(email),
    )
  }

  if (sentTo) {
    return (
      <>
        <Heading key="sent">Check your email</Heading>
        <p className="recovery-note">
          If <strong>{sentTo}</strong> belongs to a customer account, we have sent it a link to choose a new password. The
          link works once, for a short time. Only the newest link works.
        </p>
        <p className="recovery-note">No message after a few minutes? Check the spelling and your spam folder.</p>
        <button type="button" className="primary recovery-action" onClick={onBack}>
          Back to sign in <ArrowRight size={19} aria-hidden="true" />
        </button>
        <div className="switch">
          <button type="button" onClick={() => setSentTo('')}>
            Use another email address
          </button>
        </div>
      </>
    )
  }
  return (
    <>
      <Heading key="ask">Reset password</Heading>
      <p>Enter the email address you registered with. We’ll send you a link to choose a new password.</p>
      <form onSubmit={submit}>
        <label htmlFor="recovery-email">Email address</label>
        <div className="field">
          <Mail aria-hidden="true" />
          <input
            id="recovery-email"
            type="email"
            name="email"
            autoComplete="email"
            maxLength={254}
            required
            placeholder="you@example.com"
          />
        </div>
        {error && <Problem>{error.message}</Problem>}
        <button className="primary" disabled={waiting}>
          {waiting ? 'Please wait…' : 'Send link'}
          <ArrowRight size={19} aria-hidden="true" />
        </button>
      </form>
      <div className="switch">
        <button type="button" disabled={waiting} onClick={onBack}>
          Back to sign in
        </button>
      </div>
    </>
  )
}

/**
 * Sets the new password. `onDone` follows a change and goes to the sign-in form, `onAgain` to ForgotPassword, and
 * `onCancel` leaves without a change.
 */
export function ResetPassword(props: {
  token: string
  onDone: () => void
  onAgain: () => void
  onCancel: () => void
  cancelText?: string
}) {
  const { token, onDone, onAgain, onCancel, cancelText = 'Back to sign in' } = props
  const [visible, setVisible] = useState(false)
  const [changed, setChanged] = useState(false)
  const { waiting, error, setError, run } = useSubmit()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    const problem = passwordProblem(password)
    if (problem) {
      setError(new RecoveryError('rejected', problem))
      return
    }
    void run(
      () => confirmReset(token, password),
      () => setChanged(true),
    )
  }

  if (changed) {
    return (
      <>
        <Heading key="changed">Password changed</Heading>
        <p className="recovery-note" role="status">
          Sign in with your new password. Other devices will be signed out within 15 minutes.
        </p>
        <button type="button" className="primary recovery-action" onClick={onDone}>
          Sign in <ArrowRight size={19} aria-hidden="true" />
        </button>
      </>
    )
  }
  if (!token || error?.problem === 'invalid-link') {
    return (
      <>
        <Heading key="invalid">This link won’t work</Heading>
        <p className="recovery-note" role="alert">
          It may be incomplete, expired or already used. Ask for a new link to choose a password.
        </p>
        <button type="button" className="primary recovery-action" onClick={onAgain}>
          Get a new link <ArrowRight size={19} aria-hidden="true" />
        </button>
        <div className="switch">
          <button type="button" onClick={onCancel}>
            {cancelText}
          </button>
        </div>
      </>
    )
  }
  return (
    <>
      <Heading key="choose">Choose a new password</Heading>
      <p>You’ll use it the next time you sign in to Miale.</p>
      <form onSubmit={submit} noValidate>
        <label htmlFor="recovery-password">New password</label>
        <div className="field">
          <LockKeyhole aria-hidden="true" />
          <input
            id="recovery-password"
            type={visible ? 'text' : 'password'}
            name="password"
            autoComplete="new-password"
            aria-describedby="recovery-rule"
            aria-invalid={error?.problem === 'rejected' || undefined}
            required
            placeholder="Create a password"
          />
          <button
            type="button"
            aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </button>
        </div>
        <small id="recovery-rule">Use 12–72 characters.</small>
        {error && <Problem>{error.message}</Problem>}
        <button className="primary" disabled={waiting}>
          {waiting ? 'Please wait…' : 'Change password'}
          <ArrowRight size={19} aria-hidden="true" />
        </button>
      </form>
      <div className="switch">
        <button type="button" disabled={waiting} onClick={onCancel}>
          {cancelText}
        </button>
      </div>
    </>
  )
}
