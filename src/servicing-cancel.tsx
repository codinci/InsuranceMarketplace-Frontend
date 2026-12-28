import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, RotateCw } from 'lucide-react'
import {
  count,
  DashboardError,
  formatDate,
  link,
  money,
  phaseOf,
  planName,
  shiftDay,
  today,
  type Api,
  type Catalogue,
  type Claim,
  type Payment,
  type PolicyDetail,
} from './dashboard-data'
import { Async, dataOf, Facts, Members, PageHead, PolicyCard, SectionHead, type Resource } from './dashboard-parts'
import { Check, FormAlert, useErrorFocus } from './forms'
import { asError } from './journey'
import {
  cancelLink,
  cancelMessage,
  cancelUncertain,
  refundOutlook,
  reviewCancellation,
  reviewKey,
  type CancelReview,
} from './servicing'
import './servicing.css'

type Snapshot = { policy: PolicyDetail; payment?: Payment; day: string }

/** The way in from a policy's page. Shows nothing once there is nothing left to cancel. */
export function CancelEntry({ policy, day }: { policy: PolicyDetail; day: string }) {
  if (!['active', 'upcoming', 'pending'].includes(phaseOf(policy, day))) return null
  return (
    <section>
      <SectionHead title="Cancel this policy" />
      <p>See when cover would end and whether a refund could follow. Nothing changes until you confirm.</p>
      <a className="dash-link" href={cancelLink(policy.id)}>
        Review cancellation <ArrowRight size={16} aria-hidden="true" />
      </a>
    </section>
  )
}

export function CancelPage(props: {
  policyId: string
  api: Pick<Api, 'policyNow' | 'paymentNow' | 'forgetCover'>
  cancel: (policyId: string) => Promise<PolicyDetail>
  claims: Resource<Claim[]>
  catalogue?: Catalogue
  /** Called when the policy may have changed, so other pages read their records again. */
  onChanged: () => void
}) {
  const { policyId, api, catalogue } = props
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [failure, setFailure] = useState('')
  const [problem, setProblem] = useState('')
  const [unconfirmed, setUnconfirmed] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [missed, setMissed] = useState(0)
  const [busy, setBusy] = useState<'cancel' | 'check'>()
  const [done, setDone] = useState(false)
  const working = useRef(false)
  const mounted = useRef(true)
  const sent = useRef(false)
  const outcome = useRef<HTMLHeadingElement>(null)
  const form = useErrorFocus(missed)

  const read = useCallback(async (): Promise<Snapshot> => {
    const policy = await api.policyNow(policyId)
    if (!policy?.id) throw new DashboardError(502)
    const awaiting = policy.status === 'PENDING_PAYMENT' && policy.paymentId
    return { policy, payment: awaiting ? await api.paymentNow(awaiting) : undefined, day: today() }
  }, [api, policyId])

  const open = useCallback(() => {
    setFailure('')
    read().then(
      (next) => mounted.current && setSnapshot(next),
      (error: unknown) => mounted.current && setFailure(asError(error).message),
    )
  }, [read])

  const changed = useRef(props.onChanged)
  changed.current = props.onChanged
  const refreshOthers = useCallback(() => {
    api.forgetCover()
    changed.current()
  }, [api])
  useEffect(() => {
    mounted.current = true
    open()
    return () => {
      mounted.current = false
      // The refund is filed a moment after the cancellation, so later pages must look again.
      if (sent.current) refreshOthers()
    }
  }, [open, refreshOthers])

  useEffect(() => {
    if (done) outcome.current?.focus()
  }, [done])

  async function run(kind: 'cancel' | 'check', work: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(kind)
    setProblem('')
    try {
      await work()
    } finally {
      working.current = false
      if (mounted.current) setBusy(undefined)
    }
  }

  function settle(next: Snapshot) {
    if (!mounted.current) return
    setSnapshot(next)
    if (next.policy.status === 'CANCELLED') {
      setUnconfirmed(false)
      setProblem('')
      setDone(true)
    }
  }

  const check = () =>
    run('check', async () => {
      try {
        settle(await read())
      } catch (error) {
        if (mounted.current) setProblem(`We could not check the policy. ${asError(error).message}`)
      }
    })

  function submit(event: FormEvent, reviewed: Snapshot) {
    event.preventDefault()
    if (!agreed) {
      setMissed((n) => n + 1)
      return
    }
    void run('cancel', async () => {
      // What the customer agreed to must still be what would happen.
      let fresh: Snapshot
      try {
        fresh = await read()
      } catch (error) {
        if (mounted.current) setProblem(`We could not check the policy first, so we sent nothing. ${asError(error).message}`)
        return
      }
      if (!mounted.current) return
      if (key(fresh) !== key(reviewed)) {
        settle(fresh)
        setAgreed(false)
        if (fresh.policy.status !== 'CANCELLED') setProblem('This policy changed since you opened the page, so we sent nothing. Review it again.')
        return
      }
      sent.current = true
      let words = ''
      let uncertain = false
      try {
        const policy = await props.cancel(policyId)
        refreshOthers()
        settle({ policy, day: today() })
        return
      } catch (cause) {
        const error = asError(cause)
        uncertain = cancelUncertain(error)
        if (!uncertain) words = cancelMessage(error)
      }
      refreshOthers()
      const after = await read().catch(() => undefined)
      if (!mounted.current) return
      // An earlier unconfirmed attempt stays unconfirmed until the policy itself shows how it ended.
      setUnconfirmed((before) => before || uncertain)
      setProblem(words)
      if (after) settle(after)
    })
  }

  const resource: Resource<Snapshot> = snapshot
    ? { state: 'ready', data: snapshot }
    : failure
      ? { state: 'error', message: failure, retry: open }
      : { state: 'loading' }

  return (
    <>
      <PageHead
        title={snapshot?.policy.status === 'CANCELLED' ? 'Cancelled policy' : 'Cancel a policy'}
        back={{ href: link('policies', policyId), text: 'Policy details' }}
      />
      <Async resource={resource} what="this policy" rows={6}>
        {(data) => {
          const { policy, payment, day } = data
          const review = reviewCancellation(policy, payment, day)
          const currency = policy.premium?.currency ?? policy.termsSnapshot?.currency ?? 'KES'
          const canConfirm = review.state === 'active' || review.state === 'unpaid'
          return (
            <div className="dash-feature">
              <PolicyCard
                policy={{ ...policy, annualPremium: policy.premium?.annualPremium ?? null, currency }}
                detail={{ state: 'ready', data: policy }}
                catalogue={catalogue}
                day={day}
                onPage
              />
              <div className="dash-beside">
                {review.state === 'cancelled' ? (
                  <Cancelled policy={policy} currency={currency} day={day} heading={outcome} />
                ) : (
                  <Consequences {...{ policy, review, day }} claims={dataOf(props.claims)} name={planName(policy, catalogue)} />
                )}
                {unconfirmed && (
                  <div className="dash-reason" role="alert">
                    <strong>We could not confirm the cancellation</strong>
                    <p>
                      It may still go through. Check the policy first. If it still shows as open, sending the cancellation again
                      is safe: a policy can only be cancelled once.
                    </p>
                  </div>
                )}
                {problem && <FormAlert>{problem}</FormAlert>}
                {(unconfirmed || review.state === 'confirming' || review.state === 'unclear') && (
                  <div className="dash-actions">
                    <button type="button" className="dash-button" onClick={check} disabled={!!busy}>
                      <RotateCw size={17} aria-hidden="true" /> {busy === 'check' ? 'Checking…' : 'Check the policy'}
                    </button>
                  </div>
                )}
                {canConfirm && (
                  <form ref={form} className="srv-confirm" noValidate onSubmit={(event) => submit(event, data)}>
                    <Check
                      checked={agreed}
                      onChecked={setAgreed}
                      disabled={!!busy}
                      error={missed && !agreed ? 'Tick this box to confirm.' : undefined}
                    >
                      {review.state === 'unpaid'
                        ? 'I want to cancel this policy. I understand its cover will never start and this cannot be undone.'
                        : `I want to cancel this policy for ${count(policy.members.length, 'member')}. I understand this cannot be undone.`}
                    </Check>
                    <div className="dash-actions">
                      <button type="submit" className="dash-button srv-danger" disabled={!!busy}>
                        {busy === 'cancel' ? 'Cancelling…' : unconfirmed ? 'Send the cancellation again' : 'Cancel this policy'}
                      </button>
                      <a className="dash-link" href={link('policies', policy.id)}>
                        Keep my policy
                      </a>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )
        }}
      </Async>
    </>
  )
}

const key = ({ policy, payment, day }: Snapshot) => reviewKey(policy, payment, day)

function Consequences(props: {
  policy: PolicyDetail
  review: CancelReview
  day: string
  claims?: Claim[]
  name: string
}) {
  const { policy, review, day, name } = props
  switch (review.state) {
    case 'confirming':
      return (
        <section>
          <SectionHead title="Your payment is being confirmed" />
          <p>
            Your premium has arrived and {name} is about to become active. Check again in a moment. We can then show the notice
            and refund terms that apply.
          </p>
        </section>
      )
    case 'late':
      return (
        <section>
          <SectionHead title="It is too late to cancel" />
          <p>
            Cancelling takes {count(review.noticeDays, 'day')} of notice, which would end on {formatDate(review.effective)}, after
            your cover does. The policy ends by itself after {formatDate(policy.endDate)}.
          </p>
        </section>
      )
    case 'ended':
      return (
        <section>
          <SectionHead title="This policy has ended" />
          <p>Cover ended on {formatDate(policy.endDate)}, so there is nothing to cancel.</p>
        </section>
      )
    case 'unpaid':
      return (
        <section>
          <SectionHead title="What happens if you cancel" />
          <Facts
            items={[
              ['Notice', 'None. It is cancelled at once'],
              ['Cover', 'Never starts'],
              ['Refund', 'None. The premium has not been paid'],
            ]}
          />
          <p>You will no longer be able to pay for this policy. To get this cover later, you will need a new quote.</p>
        </section>
      )
    case 'active': {
      const refund = refundOutlook(policy, review, day, props.claims)
      const starts = review.effective > policy.startDate
      return (
        <>
          <section>
            <SectionHead title="What happens if you cancel today" />
            <Facts
              items={[
                ['Notice', review.noticeDays ? count(review.noticeDays, 'day') : 'None'],
                ...(starts
                  ? ([
                      ['Last day of cover', formatDate(shiftDay(review.effective, -1))],
                      ['No cover from', formatDate(review.effective)],
                    ] as [string, string][])
                  : ([['Cover', 'Never starts']] as [string, string][])),
                ['Refund', refund.possible ? 'Decided when you cancel' : 'None'],
              ]}
            />
            <p>
              {starts
                ? 'Treatment before cover stops can still be claimed under your policy’s terms. Later treatment cannot.'
                : `Your notice ends before cover would start on ${formatDate(policy.startDate)}.`}
            </p>
          </section>
          <section>
            <SectionHead title="Refund terms" />
            <p>{refund.text}</p>
            {refund.checks.length > 0 && (
              <ul className="dash-bullets">
                {refund.checks.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <SectionHead title="Who loses cover" />
            <Members members={policy.members} />
          </section>
        </>
      )
    }
    default:
      return (
        <section>
          <SectionHead title="We cannot show the cancellation terms" />
          <p>Some of this policy’s terms are missing or new to us, so we will not ask you to confirm without them.</p>
        </section>
      )
  }
}

/** The server's own record of the cancellation. */
function Cancelled(props: {
  policy: PolicyDetail
  currency: string
  day: string
  heading: React.RefObject<HTMLHeadingElement | null>
}) {
  const { policy, currency, day } = props
  const from = policy.cancelEffectiveDate
  const never = !!from && from <= policy.startDate
  const refund = policy.refundAmount
  return (
    <section>
      <div className="dash-section-head">
        <h2 ref={props.heading} tabIndex={-1}>
          This policy is cancelled
        </h2>
      </div>
      <p>
        {policy.cancelReason === 'UNPAID'
          ? 'It was cancelled because the premium was not paid in time.'
          : never
            ? 'Its cover does not start.'
            : from && day < policy.startDate
              ? `Cover runs from ${formatDate(policy.startDate)} to ${formatDate(shiftDay(from, -1))}.`
            : from && from > day
              ? `Members stay covered until ${formatDate(shiftDay(from, -1))}.`
              : from
                ? `Cover stopped on ${formatDate(from)}.`
                : ''}
      </p>
      <Facts
        items={[
          ['Policy number', policy.policyNumber],
          ...(from ? [['Takes effect', formatDate(from)] as [string, string]] : []),
          ...(refund != null
            ? [['Refund', refund > 0 ? <strong>{money(refund, currency)}</strong> : 'None'] as [string, React.ReactNode]]
            : []),
        ]}
      />
      {refund != null && refund > 0 && (
        <p>Your insurer has set this refund. It can take a few minutes to appear in Payments, where you can follow it.</p>
      )}
      <div className="dash-actions srv-next">
        <a className="dash-button" href={link('policies', policy.id)}>
          View policy <ArrowRight size={18} aria-hidden="true" />
        </a>
        {(refund ?? 0) > 0 && (
          <a className="dash-link" href={link('payments')}>
            Go to Payments
          </a>
        )}
      </div>
    </section>
  )
}
