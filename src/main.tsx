import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import {
  Eye,
  EyeOff,
  X,
  CircleAlert,
} from 'lucide-react'
import './fonts.css'
import { ForgotPassword, ResetPassword, useResetToken } from './account-services-pages'
import { canRestore, isStaff, login, readEarly, register, logout, restore, subscribe, type User } from './auth'
import { Brand } from './brand'
import { firstReads } from './first-reads'
import { page, PageBoundary } from './page-loader'
import './style.css'

// Neither workspace is part of the sign-in page's download.
const Dashboard = page(() => import('./Dashboard').then((m) => m.default))
readEarly(firstReads)
const StaffDashboard = page(() => import('./staff-dashboard').then((m) => m.default))

function Opening() {
  useEffect(() => {
    document.title = 'Opening your account | Miale'
  }, [])
  return (
    <p className="opening" role="status">
      Opening your account…
    </p>
  )
}

export function App() {
  const [join, setJoin] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  // A reload: the session of before is being reopened.
  const [opening, setOpening] = useState(canRestore)
  const [visible, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [forgot, setForgot] = useState(false)
  // An empty token is a damaged link, so compare with undefined.
  const [resetToken, clearResetToken] = useResetToken()
  const resetting = resetToken !== undefined
  const recovering = resetting || forgot
  const [info, setInfo] = useState('Sign-in help')
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const ending = useRef(false)
  const arrived = useRef(false)
  useEffect(
    () =>
      subscribe((next) => {
        setUser(next)
        setJoin(false)
        setForgot(false)
        show(false)
        warn(
          !next && !ending.current
            ? 'Your session ended. Please sign in again.'
            : '',
        )
        ending.current = false
      }),
    [],
  )
  useEffect(() => {
    if (opening) void Dashboard.preload().catch(() => {})
    void restore()
      .catch((err: Error) => warn(err.message))
      .finally(() => setOpening(false))
  }, [])
  // A reset link comes before a session that is open in this tab.
  const workspace =
    resetting || !user ? undefined : user.roles.includes('CUSTOMER') ? 'customer' : isStaff(user) ? 'staff' : undefined
  useEffect(() => {
    // The workspaces name their own pages.
    if (!workspace) {
      const title = recovering ? 'Reset password' : user ? 'Account' : opening ? 'Opening your account' : join ? 'Create account' : 'Sign in'
      document.title = `${title} | Miale`
    }
    // Someone may already be typing in the form that came with the page.
    const typing = !arrived.current && document.activeElement?.closest('form')
    arrived.current = true
    if (!typing) heading.current?.focus({ preventScroll: true })
  }, [user, join, recovering, opening])
  function open(topic: string) {
    setInfo(topic)
    dialog.current?.showModal()
  }
  function signOut() {
    ending.current = true
    void logout()
  }
  function leaveReset(again: boolean) {
    clearResetToken()
    setJoin(false)
    warn('')
    // A session from before the reset cannot be renewed. Signing out also closes the request screen.
    if (user) signOut()
    else if (opening) void logout()
    setForgot(again)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const { firstName, lastName, email, password } = Object.fromEntries(
      new FormData(form),
    ) as Record<string, string>
    if (join && (!firstName.trim() || !lastName.trim())) {
      warn('Enter your first and last name.')
      return
    }
    wait(true)
    warn('')
    try {
      if (join)
        await register({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email,
          password,
        })
      else await login(email, password)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Please try again.'
      if (message.startsWith('Your account was created')) {
        setJoin(false)
        show(false)
      }
      warn(message)
    } finally {
      wait(false)
    }
  }
  if (user && workspace === 'customer') {
    return (
      <PageBoundary place="customer">
        <Suspense fallback={<Opening />}>
          <Dashboard user={user} onLogout={signOut} />
        </Suspense>
      </PageBoundary>
    )
  }
  if (user && workspace === 'staff') {
    return (
      <PageBoundary place="staff">
        <Suspense fallback={<Opening />}>
          <StaffDashboard user={user} onLogout={signOut} />
        </Suspense>
      </PageBoundary>
    )
  }
  if (!resetting && !user && opening) return <Opening />
  return (
    <main>
      <section className="panel">
        <header>
          <div className="brand">
            <Brand />
            <span className="brand-name">Miale</span>
          </div>
          <button className="help" onClick={() => open('Sign-in help')}>
            Need help?
          </button>
        </header>
        <div className="center">
          <div
            className="content"
            key={
              resetting
                ? 'reset'
                : user
                  ? 'account'
                  : forgot
                    ? 'forgot'
                    : join
                      ? 'join'
                      : 'login'
            }
          >
            {resetToken !== undefined ? (
              <ResetPassword
                key={resetToken}
                token={resetToken}
                onDone={() => leaveReset(false)}
                onAgain={() => leaveReset(true)}
                onCancel={() => {
                  clearResetToken()
                  setForgot(false)
                }}
                cancelText={user ? 'Back to your account' : undefined}
              />
            ) : forgot && !user ? (
              <ForgotPassword onBack={() => setForgot(false)} />
            ) : user ? (
              <>
                <h1 ref={heading} tabIndex={-1}>
                  Hello, {user.firstName}
                </h1>
                <p>You’re signed in to Miale.</p>
                <div className="identity">
                  <strong>
                    {user.firstName} {user.lastName}
                  </strong>
                  <br />
                  {user.email}
                </div>
                <button className="primary" onClick={signOut}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <h1 ref={heading} tabIndex={-1}>
                  {join ? 'Create account' : 'Sign in'}
                </h1>
                <p>
                  {join
                    ? 'One account to compare insurers, buy cover and claim on it.'
                    : 'Compare medical cover from different insurers, buy a policy and follow your claims.'}
                </p>
                {/* Someone about to sign in as a customer will need the dashboard next. */}
                <form method="post" onSubmit={submit} onFocus={() => void Dashboard.preload().catch(() => {})}>
                  {join && (
                    <div className="names">
                      {['first', 'last'].map((k, i) => (
                        <label key={k}>
                          {i ? 'Last' : 'First'} name
                          <input
                            name={k + 'Name'}
                            maxLength={100}
                            autoComplete={i ? 'family-name' : 'given-name'}
                            required
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  <label htmlFor="email">Email address</label>
                  <div className="field">
                    <input
                      id="email"
                      type="email"
                      name="email"
                      autoComplete="email"
                      maxLength={254}
                      required
                    />
                  </div>
                  <label htmlFor="password">Password</label>
                  <div className="field">
                    <input
                      id="password"
                      type={visible ? 'text' : 'password'}
                      name="password"
                      autoComplete={join ? 'new-password' : 'current-password'}
                      required
                      minLength={join ? 12 : 1}
                      maxLength={join ? 72 : undefined}
                    />
                    <button
                      type="button"
                      aria-label={visible ? 'Hide password' : 'Show password'}
                      onClick={() => show(!visible)}
                    >
                      {visible ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                  {join ? (
                    <small>Use 12–72 characters.</small>
                  ) : (
                    <button
                      type="button"
                      className="recovery-link"
                      disabled={busy}
                      onClick={() => {
                        warn('')
                        show(false)
                        setForgot(true)
                      }}
                    >
                      Forgot password?
                    </button>
                  )}
                  {error && (
                    <div className="error" role="alert">
                      <CircleAlert size={18} />
                      {error}
                    </div>
                  )}
                  <button className="primary" disabled={busy}>
                    {busy
                      ? 'Please wait…'
                      : join
                        ? 'Create account'
                        : 'Sign in'}
                  </button>
                </form>
                <div className="switch">
                  {join ? 'Already have an account?' : 'New to Miale?'}{' '}
                  <button
                    disabled={busy}
                    onClick={() => {
                      warn('')
                      show(false)
                      setJoin(!join)
                    }}
                  >
                    {join ? 'Sign in' : 'Create account'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        <footer>
          <span>© {new Date().getFullYear()} Miale</span>
          <button onClick={() => open('Privacy & security')}>
            Privacy & security
          </button>
        </footer>
      </section>
      <aside>
        <p>
          Acacia at dawn, Maasai Mara.{' '}
          <a
            href="https://unsplash.com/photos/acacia-tree-silhouetted-against-an-african-sunset-Q4QXdCCbVzI"
            target="_blank"
            rel="noreferrer"
          >
            Catherine Merlin
          </a>
        </p>
      </aside>
      <dialog aria-labelledby="topic" ref={dialog}>
        <button
          aria-label="Close"
          className="close"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="topic">{info}</h2>
        {info === 'Sign-in help' ? (
          <>
            <p>
              Use the email address you registered with. Passwords are
              case-sensitive. Use the eye icon to check what you typed.
            </p>
            <p>
              If you’ve tried several times, wait a few minutes before
              signing in again. If you’ve forgotten your password, choose
              Forgot password? on the sign-in form. Staff should ask their
              administrator.
            </p>
          </>
        ) : (
          <>
            <p>
              This demo stores your account on the insurance server. Use
              fictional details and a unique test password.
            </p>
            <p>
              You stay signed in when you reload the page or open another tab.
              Scripts on the page cannot read the cookie that keeps your
              session. On a shared computer, use Sign out when you’re done. It
              ends the session in every tab.
            </p>
          </>
        )}
      </dialog>
    </main>
  )
}

/** Takes over the sign-in form that the build put in the page, or draws the app where there is none. */
export function start(root: HTMLElement) {
  if (document.documentElement.classList.contains('elsewhere') || canRestore()) root.replaceChildren()
  if (root.firstElementChild) hydrateRoot(root, <App />)
  else createRoot(root).render(<App />)
  // Last, so the page can still say that the app did not start if drawing it fails.
  const early = window.startup?.()
  delete window.startup
  if (early?.isConnected) early.requestSubmit()
}

declare global {
  interface Window {
    /** Set by index.html. Ends its watch over the start, and returns a form that was sent before the app was ready. */
    startup?: () => HTMLFormElement | undefined
  }
}

const root = typeof document === 'undefined' ? null : document.getElementById('root')
if (root) start(root)
