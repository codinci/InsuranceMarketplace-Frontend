import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  CircleHelp,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  X,
  ShieldCheck,
  CircleAlert,
  LogOut,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/fraunces'
import { ForgotPassword, ResetPassword, useResetToken } from './account-services-pages'
import { login, register, logout, subscribe, type User } from './auth'
import './style.css'
import Dashboard from './Dashboard'
import StaffDashboard from './staff-dashboard'
import { isStaff } from './staff-data'

export function App() {
  const [join, setJoin] = useState(false)
  const [user, setUser] = useState<User | null>(null)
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
    document.title =
      (recovering
        ? 'Reset password'
        : user?.roles.includes('CUSTOMER')
          ? 'Dashboard'
          : user && isStaff(user)
            ? 'Staff workspace'
            : user
              ? 'Account'
              : join
                ? 'Create account'
                : 'Sign in') + ' | Miale'
    heading.current?.focus({ preventScroll: true })
  }, [user, join, recovering])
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
  // A reset link comes before a session that is open in this tab.
  if (!resetting && user?.roles.includes('CUSTOMER')) {
    return <Dashboard user={user} onLogout={signOut} />
  }
  if (!resetting && user && isStaff(user)) {
    return <StaffDashboard user={user} onLogout={signOut} />
  }
  return (
    <main>
      <section className="panel">
        <header>
          <div className="brand">
            <img src="/sun.svg" alt="" />
            Miale
          </div>
          <button className="help" onClick={() => open('Sign-in help')}>
            <CircleHelp size={17} />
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
                <ShieldCheck size={42} />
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
                  Sign out <LogOut size={18} />
                </button>
              </>
            ) : (
              <>
                <h1 ref={heading} tabIndex={-1}>
                  {join ? 'Create account' : 'Welcome back'}
                </h1>
                <p>
                  {join
                    ? 'Use your email to set up your Miale account.'
                    : 'Sign in to manage your health cover.'}
                </p>
                <form onSubmit={submit}>
                  {join && (
                    <div className="names">
                      {['first', 'last'].map((k, i) => (
                        <label key={k}>
                          {i ? 'Last' : 'First'} name
                          <input
                            name={k + 'Name'}
                            maxLength={100}
                            autoComplete={i ? 'family-name' : 'given-name'}
                            placeholder={i ? 'Otieno' : 'Amina'}
                            required
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  <label htmlFor="email">Email address</label>
                  <div className="field">
                    <Mail />
                    <input
                      id="email"
                      type="email"
                      name="email"
                      autoComplete="email"
                      maxLength={254}
                      required
                      placeholder="you@example.com"
                    />
                  </div>
                  <label htmlFor="password">Password</label>
                  <div className="field">
                    <LockKeyhole />
                    <input
                      id="password"
                      type={visible ? 'text' : 'password'}
                      name="password"
                      autoComplete={join ? 'new-password' : 'current-password'}
                      required
                      minLength={join ? 12 : 1}
                      maxLength={join ? 72 : undefined}
                      placeholder={
                        join ? 'Create a password' : 'Enter your password'
                      }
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
                    <ArrowRight size={19} />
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
            <LockKeyhole size={14} /> Privacy & security
          </button>
        </footer>
      </section>
      <aside>
        <div className="caption">
          Health cover for
          <br />
          every season.
        </div>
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
              Your session stays in this tab’s memory. Refreshing or closing
              the page signs you out here. Use Sign out to end the session on
              the server.
            </p>
          </>
        )}
      </dialog>
    </main>
  )
}
const root = document.getElementById('root')
if (root) createRoot(root).render(<App />)
