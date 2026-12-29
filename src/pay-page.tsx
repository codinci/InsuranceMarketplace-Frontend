import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { RotateCw } from 'lucide-react'
import {
  DashboardError,
  formatDate,
  link,
  money,
  paymentLabel,
  phaseOf,
  planName,
  type Api,
  type Payment,
  type PolicyDetail,
} from './dashboard-data'
import { Async, Facts, PageHead, Pill, PolicyCard, SectionHead, useNames, type Resource } from './dashboard-parts'
import { Check, FormAlert } from './forms'
import { asError, newKey, payMessage, payStage, SETTLED } from './journey'

type Snapshot = { policy: PolicyDetail; payment: Payment }

/** Activation normally takes a second or two. After this many checks the customer decides. */
export const CHECKS = 15
export const CHECK_EVERY_MS = 2_000

export function PayPage(props: {
  policyId: string
  api: Pick<Api, 'policyNow' | 'paymentNow' | 'pay' | 'unresolved' | 'forgetCover' | 'names'>
  day: string
  /** Called on leaving, because the other pages may hold records from before the payment. */
  onChanged: () => void
}) {
  const { policyId, api, day } = props
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const catalogue = useNames(api, snapshot ? [snapshot.policy.insurerCode] : [])
  const [failure, setFailure] = useState('')
  const [problem, setProblem] = useState('')
  const [declined, setDeclined] = useState(false)
  const [decline, setDecline] = useState(false)
  const [busy, setBusy] = useState<'pay' | 'check'>()
  const [checks, setChecks] = useState(0)
  const [answers, setAnswers] = useState(0)
  const outcome = useRef<HTMLDivElement>(null)
  const working = useRef(false)
  const mounted = useRef(true)

  /** Reads both records, and settles an earlier attempt if they show how it ended. */
  const load = useCallback(async () => {
    const policy = await api.policyNow(policyId)
    if (!policy.paymentId) throw new DashboardError(502)
    const payment = await api.paymentNow(policy.paymentId)
    const attempt = api.unresolved.get(payment.id)
    if (attempt) {
      const failedNow = payment.status === 'FAILED' && attempt.from !== 'FAILED'
      if (failedNow || !['PENDING', 'FAILED'].includes(payment.status)) api.unresolved.delete(payment.id)
      if (failedNow && mounted.current) setDeclined(true)
    }
    if (mounted.current) {
      setSnapshot({ policy, payment })
      setFailure('')
    }
  }, [api, policyId])

  const open = useCallback(() => {
    setFailure('')
    load().catch((error: unknown) => mounted.current && setFailure(asError(error).message))
  }, [load])

  const changed = useRef(props.onChanged)
  changed.current = props.onChanged
  // Before the next page is painted, so it never shows a record from before this visit.
  useLayoutEffect(() => {
    mounted.current = true
    open()
    return () => {
      mounted.current = false
      api.forgetCover()
      changed.current()
    }
  }, [api, open])

  const stage = snapshot && payStage(snapshot.policy, snapshot.payment)
  useEffect(() => {
    if (stage !== 'confirming' || checks >= CHECKS) return
    const timer = setTimeout(() => {
      load()
        .catch(() => undefined)
        .then(() => mounted.current && setChecks((n) => n + 1))
    }, CHECK_EVERY_MS)
    return () => clearTimeout(timer)
  }, [stage, checks, load])

  async function run(kind: 'pay' | 'check', work: () => Promise<void>) {
    if (working.current) return
    working.current = true
    // Keep keyboard navigation beside the payment before disabling the focused button.
    const active = document.activeElement
    if (active?.matches('button') && outcome.current?.parentElement?.contains(active)) outcome.current.focus()
    setBusy(kind)
    setProblem('')
    try {
      await work()
    } finally {
      working.current = false
      if (mounted.current) {
        setBusy(undefined)
        setAnswers((n) => n + 1)
      }
    }
  }

  // The button that was pressed is disabled meanwhile, and may be gone, which leaves the keyboard without a place.
  useEffect(() => {
    if (answers && [document.body, null].includes(document.activeElement as HTMLElement | null)) outcome.current?.focus()
  }, [answers])

  const check = () =>
    run('check', async () => {
      try {
        await load()
        setChecks(0)
      } catch (error) {
        setProblem(`We could not check the status. ${asError(error).message}`)
      }
    })

  const pay = ({ payment, policy }: Snapshot) =>
    run('pay', async () => {
      const earlier = api.unresolved.get(payment.id)
      const attempt = earlier ?? { key: newKey(), decline, from: payment.status }
      // Remembered before sending, so leaving the page cannot lose the key.
      api.unresolved.set(payment.id, attempt)
      setDeclined(false)
      let words = ''
      let failed = false
      try {
        const result = await api.pay(payment.id, attempt)
        api.unresolved.delete(payment.id)
        failed = result.status === 'FAILED'
        if (mounted.current) setSnapshot({ policy, payment: { ...payment, status: result.status } })
      } catch (cause) {
        const error = asError(cause)
        const settled = SETTLED.includes(error.code)
        // A refusal says nothing about an earlier attempt that may still be running.
        if (settled || (!earlier && !error.uncertain)) api.unresolved.delete(payment.id)
        if (!error.uncertain) words = payMessage(error)
        if (error.code === 'PAYMENT_ALREADY_PAID' && mounted.current) {
          setSnapshot({ policy, payment: { ...payment, status: 'SUCCEEDED' } })
        }
      }
      if (!mounted.current) return
      setChecks(0)
      setProblem(words)
      setDeclined(failed)
      // The records have the last word. If they cannot be read, what we know stays on screen.
      await load().catch(() => undefined)
    })

  const resource: Resource<Snapshot> = snapshot
    ? { state: 'ready', data: snapshot }
    : failure
      ? { state: 'error', message: failure, retry: open }
      : { state: 'loading' }

  return (
    <>
      <PageHead title="Pay your premium" back={{ href: link('policies', policyId), text: 'Policy details' }} />
      <Async resource={resource} what="this payment" rows={5}>
        {(data) => {
          const { policy, payment } = data
          const currency = payment.currency
          const unresolved = api.unresolved.has(payment.id)
          return (
            <div className="dash-feature">
              <PolicyCard
                policy={{ ...policy, annualPremium: policy.premium?.annualPremium ?? payment.amount, currency }}
                detail={{ state: 'ready', data: policy }}
                catalogue={catalogue}
                day={day}
                onPage
              />
              <section className="dash-pay">
                <div role="status" ref={outcome} tabIndex={-1}>
                  <Outcome {...{ policy, payment, day, declined, unresolved }} stalled={checks >= CHECKS} name={planName(policy, catalogue)} />
                </div>
                <Facts
                  items={[
                    ['Premium for a year', <strong>{money(payment.amount, currency)}</strong>],
                    ['Policy number', payment.referenceNumber],
                    ['Payment status', <Pill label={unresolved ? { text: 'Not confirmed', tone: 'wait' } : paymentLabel(payment)} />],
                  ]}
                />
                {problem && <FormAlert>{problem}</FormAlert>}
                {stage === 'due' && (
                  <>
                    <p className="dash-test">
                      <strong>This is a test payment.</strong> The demo has no real payment provider, so no money moves and you
                      never enter card or phone details.
                    </p>
                    {!unresolved && (
                      <Check
                        checked={decline}
                        onChecked={setDecline}
                        disabled={!!busy}
                        hint="Only the test provider can do this. It shows what a failed payment looks like."
                      >
                        Make this test payment fail
                      </Check>
                    )}
                    <div className="dash-actions">
                      {unresolved && (
                        <button type="button" className="dash-button" onClick={check} disabled={!!busy}>
                          {busy === 'check' ? 'Checking…' : 'Check payment status'}
                        </button>
                      )}
                      <button type="button" className={unresolved ? 'dash-plain' : 'dash-button'} onClick={() => pay(data)} disabled={!!busy}>
                        {busy === 'pay'
                          ? 'Sending payment…'
                          : unresolved
                            ? 'Repeat the same payment'
                            : payment.status === 'FAILED'
                              ? `Try again: ${money(payment.amount, currency)}`
                              : `Pay ${money(payment.amount, currency)}`}
                      </button>
                    </div>
                  </>
                )}
                {(stage === 'unknown' || (stage === 'confirming' && checks >= CHECKS)) && (
                  <button type="button" className="dash-button" onClick={check} disabled={!!busy}>
                    <RotateCw size={17} aria-hidden="true" /> {busy ? 'Checking…' : 'Check again'}
                  </button>
                )}
                {stage === 'active' && (
                  <a className="dash-button" href={link('policies', policy.id)}>
                    View your policy
                  </a>
                )}
                {(stage === 'cancelled' || stage === 'expired') && (
                  <a className="dash-button" href={link('plans')}>
                    Browse plans
                  </a>
                )}
              </section>
            </div>
          )
        }}
      </Async>
    </>
  )
}

function Outcome(props: {
  policy: PolicyDetail
  payment: Payment
  day: string
  declined: boolean
  unresolved: boolean
  stalled: boolean
  name: string
}) {
  const { policy, payment, day, name } = props
  const paid = payment.status === 'SUCCEEDED'
  let title: string
  let text: ReactNode
  switch (payStage(policy, payment)) {
    case 'active': {
      const phase = phaseOf(policy, day)
      title = 'Payment complete'
      text =
        phase === 'upcoming'
          ? `${name} is confirmed. Cover starts on ${formatDate(policy.startDate)}.`
          : phase === 'active'
            ? `${name} is active until ${formatDate(policy.endDate)}.`
            : `Cover under ${name} ended on ${formatDate(policy.endDate)}.`
      break
    }
    case 'confirming':
      title = 'Payment received'
      text = props.stalled
        ? 'Your policy is taking longer than usual to update. Your payment is recorded, so there is no need to pay again. You can leave this page and check later.'
        : 'We are confirming your policy. This usually takes a few seconds.'
      break
    case 'cancelled':
      title = 'This policy was cancelled'
      text =
        policy.cancelReason === 'UNPAID'
          ? paid
            ? 'Your payment arrived as the policy was being cancelled, so the premium is refunded in full. Follow the refund in Payments.'
            : 'The premium was not paid in time. Nothing was charged. Get a new quote if you still want cover.'
          : 'There is nothing to pay.'
      break
    case 'expired':
      title = 'This payment has expired'
      text = 'The policy is being cancelled because its premium was not paid in time. Get a new quote if you still want cover.'
      break
    case 'due':
      if (props.unresolved) {
        title = 'We could not confirm your payment'
        text =
          'It may have gone through. Check the status first. If it still shows as unpaid, repeating the same payment is safe: it cannot charge you twice.'
      } else if (props.declined || payment.status === 'FAILED') {
        title = 'Payment declined'
        text = 'Nothing was charged and your policy is still waiting for its premium. You can try again.'
      } else {
        title = 'Payment due'
        text = 'Pay to confirm your policy. Unpaid policies are cancelled when the payment window closes.'
      }
      break
    default:
      title = 'Nothing to pay right now'
      text = 'We do not recognise this payment’s status. Check again shortly.'
  }
  return (
    <>
      <SectionHead title={title} />
      <p>{text}</p>
    </>
  )
}
