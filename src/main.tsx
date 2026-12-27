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
import { login, register, logout, subscribe, type User } from './auth'
import './style.css'
import Dashboard from './Dashboard'

function App() {
  const [join, setJoin] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [visible, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [info, setInfo] = useState('Sign-in help')
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const ending = useRef(false)
  useEffect(
    () =>
      subscribe((next) => {
        setUser(next)
        setJoin(false)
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
      (user?.roles.includes('CUSTOMER')
        ? 'Dashboard'
        : user
          ? 'Account'
          : join
            ? 'Create account'
            : 'Sign in') + ' | Miale'
    heading.current?.focus({ preventScroll: true })
  }, [user, join])
  function open(topic: string) {
    setInfo(topic)
    dialog.current?.showModal()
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
  if (user?.roles.includes('CUSTOMER')) {
    return (
      <Dashboard
        user={user}
        onLogout={() => {
          ending.current = true
          void logout()
        }}
      />
    )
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
            key={user ? 'account' : join ? 'join' : 'login'}
          >
            {user ? (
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
                <button
                  className="primary"
                  onClick={() => {
                    ending.current = true
                    void logout()
                  }}
                >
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
                  {join && <small>Use 12–72 characters.</small>}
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
              signing in again. Password resets aren’t available in this
              demo.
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
createRoot(document.getElementById('root')!).render(<App />)
