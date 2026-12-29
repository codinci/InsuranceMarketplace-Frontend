/** Password recovery: API calls and the reset link. No secret is stored or logged here. */
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

export type RecoveryProblem = 'invalid-link' | 'limited' | 'unavailable' | 'rejected' | 'conflict' | 'unknown'

/** The message is always ours, never server text. */
export class RecoveryError extends Error {
  readonly problem: RecoveryProblem
  constructor(problem: RecoveryProblem, message: string) {
    super(message)
    this.name = 'RecoveryError'
    this.problem = problem
  }
}

const TIMEOUT_MS = 15_000

/** Sends once. The caller decides whether to try again. */
async function post(step: 'request' | 'confirm', body: Record<string, string>): Promise<void> {
  let response: Response
  try {
    response = await fetch(`/api/v1/auth/password-reset/${step}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, application/problem+json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw unanswered(step)
  }
  if (response.ok) return
  const { code } = record(await response.json().catch(() => null))
  if (code === 'INVALID_RESET_TOKEN') {
    throw new RecoveryError('invalid-link', 'This link has expired or was already used.')
  }
  if (code === 'PASSWORD_RESET_UNAVAILABLE') {
    throw new RecoveryError('unavailable', 'Password reset is not available here at the moment.')
  }
  if (response.status === 429) {
    throw new RecoveryError('limited', 'Too many attempts. Wait 15 minutes, then try again.')
  }
  if (response.status === 409) {
    throw new RecoveryError('conflict', 'Your account was busy. Please try again.')
  }
  if (response.status === 400) {
    throw new RecoveryError(
      'rejected',
      step === 'request' ? 'Enter a valid email address.' : 'Use a password of 12 to 72 characters.',
    )
  }
  throw unanswered(step)
}

function unanswered(step: 'request' | 'confirm'): RecoveryError {
  return new RecoveryError(
    'unknown',
    step === 'request'
      ? 'We could not reach the service. Check your connection and try again.'
      : 'We did not get an answer, so your password may have changed. Try signing in with the new one first.',
  )
}

/** Succeeds whether or not the account exists. */
export const requestReset = (email: string) => post('request', { email: email.trim() })

export const confirmReset = (token: string, newPassword: string) => post('confirm', { token, newPassword })

/** The server's rule: 12 to 72 characters, and at most 72 bytes. */
export function passwordProblem(password: string): string {
  if (password.length < 12) return 'Use at least 12 characters.'
  return password.length > 72 || new TextEncoder().encode(password).length > 72
    ? 'This password is too long. Use a shorter one.'
    : ''
}

/**
 * Reads the token of a reset link and removes it from the address bar and this history entry. Returns undefined when
 * the address is not a reset link, and an empty string when the link is damaged.
 */
export function takeResetToken(): string | undefined {
  if (typeof window === 'undefined') return undefined
  const match = /^#\/reset-password(?:\?(.*))?$/.exec(window.location.hash)
  if (!match) return undefined
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  const token = new URLSearchParams(match[1] ?? '').get('token') ?? ''
  return /^[\w-]{43}$/.test(token) ? token : ''
}
