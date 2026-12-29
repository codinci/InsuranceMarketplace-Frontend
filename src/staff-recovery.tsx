import { useState, type FormEvent } from 'react'
import { formatDate, money } from './dashboard-data'
import { ConfirmDialog } from './confirm-dialog'
import { Async, Empty, Facts, PageHead, Pill, SectionHead } from './dashboard-parts'
import { Field, useErrorFocus } from './forms'
import { newKey } from './journey'
import {
  asStaffError,
  isUuid,
  masked,
  RECOVERY_SETTLED,
  recoveryLabel,
  staffLink,
  type RecoveryKind,
  type StaffApi,
  type StaffPayment,
} from './staff-data'
import {
  NoteBox,
  Pager,
  RefreshButton,
  StaleNotice,
  useLive,
  useOnce,
  usePageInRange,
  type Note,
} from './staff-parts'
import { ClaimRows } from './staff-claims'

/** Keys of attempts whose result is unknown, by payment. They live until sign-out. */
export type Attempts = Map<string, string>

export function RecoveryPage({ api, attempts }: { api: StaffApi; attempts: Attempts }) {
  const [page, setPage] = useState(0)
  const live = useLive(`failed:${page}`, (signal) => api.queue('PAYOUT_FAILED', page, signal))
  usePageInRange(live.resource, page, setPage)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [tries, setTries] = useState(0)
  const [policyId, setPolicyId] = useState('')
  const form = useErrorFocus(tries)

  function find(event: FormEvent) {
    event.preventDefault()
    const value = draft.trim()
    const valid = isUuid(value)
    setError(valid ? '' : 'Enter the full policy ID, such as 6f1d2c3e-1111-4a2b-9c3d-000000000001.')
    setPolicyId(valid ? value : '')
    if (!valid) setTries((n) => n + 1)
  }

  return (
    <>
      <PageHead title="Payment recovery" text="Retry claim payouts and premium refunds that the payment provider refused." />
      <section>
        <SectionHead title="Failed payouts" />
        <StaleNotice live={live} />
        <Async resource={live.resource} what="the failed payouts">
          {(data) =>
            data.content.length ? (
              <>
                <ClaimRows claims={data.content} section="recovery" />
                <Pager data={data} what="claim" busy={live.busy} onPage={setPage} />
              </>
            ) : (
              <Empty title="No failed payouts">Every approved claim has been paid or is being paid.</Empty>
            )
          }
        </Async>
        <div className="dash-refresh staff-below">
          <RefreshButton live={live} />
        </div>
      </section>
      <section>
        <SectionHead title="Find a refund" />
        <p>Failed refunds are not listed. Look one up with the ID of the cancelled policy.</p>
        <form className="dash-form" ref={form} onSubmit={find} noValidate>
          <Field
            label="Policy ID"
            value={draft}
            onValue={(value) => {
              setDraft(value)
              setPolicyId('')
            }}
            autoComplete="off"
            spellCheck={false}
            hint="The long ID, not the policy number."
            error={error}
          />
          <div className="dash-actions">
            <button type="submit" className="dash-button">
              Find refund
            </button>
          </div>
        </form>
      </section>
      {policyId && <PaymentRecovery key={policyId} kind="refund" referenceId={policyId} {...{ api, attempts }} />}
    </>
  )
}

export function PayoutPage({ api, attempts, claimId }: { api: StaffApi; attempts: Attempts; claimId: string }) {
  return (
    <>
      <PageHead title="Recover a payout" back={{ href: staffLink('recovery'), text: 'Payment recovery' }} />
      <PaymentRecovery kind="payout" referenceId={claimId} {...{ api, attempts }} />
      <a className="dash-link" href={staffLink('claims', claimId)}>
        View the claim and its history
      </a>
    </>
  )
}

function PaymentRecovery(props: { kind: RecoveryKind; referenceId: string; api: StaffApi; attempts: Attempts }) {
  const { kind, referenceId, api, attempts } = props
  const find = () => api.findPayment(kind, referenceId)
  const live = useLive(`${kind}:${referenceId}`, find)
  const [note, setNote] = useState<Note>()
  const [asking, ask] = useState<StaffPayment>()
  const { busy, run } = useOnce()
  const sent: Note = {
    tone: 'good',
    text: kind === 'payout' ? 'The payout was sent. The claim shows as paid shortly.' : 'The refund was sent.',
  }

  const refresh = async () => {
    setNote(undefined)
    const latest = await live.refresh()
    if (latest?.status === 'SUCCEEDED' && attempts.delete(latest.id)) setNote(sent)
  }

  const retry = (shown: StaffPayment) =>
    run(async () => {
      setNote(undefined)
      setNote(await send(shown))
      ask(undefined)
    })

  async function send(shown: StaffPayment): Promise<Note> {
    try {
      const latest = await find()
      if (latest.status !== 'FAILED') {
        live.put(latest)
        const ours = attempts.delete(latest.id)
        if (latest.status === 'SUCCEEDED' && ours) return sent
        return { tone: 'bad', text: `This ${kind} changed after you opened it, so nothing was sent. Its latest status is below.` }
      }
    } catch (cause) {
      return { tone: 'bad', text: `Nothing was sent. ${asStaffError(cause).message}` }
    }

    const earlier = attempts.get(shown.id)
    const key = earlier ?? newKey()
    // Remembered before sending, so leaving the page cannot lose the key.
    attempts.set(shown.id, key)
    try {
      const result = await api.retryPayment(kind, shown.id, key)
      attempts.delete(shown.id)
      live.put(result)
      // A repeated key answers with the first attempt's result, so read where the payment stands now.
      const latest = await live.refresh()
      return (latest ?? result).status === 'SUCCEEDED'
        ? sent
        : { tone: 'bad', text: `The provider refused the ${kind} again. Nothing was paid. You can try later.` }
    } catch (cause) {
      const error = asStaffError(cause)
      const settled = RECOVERY_SETTLED.includes(error.code)
      // A refusal says nothing about an earlier attempt that may still be running.
      if (settled || (!earlier && !error.uncertain && error.code !== 'CONFLICT')) attempts.delete(shown.id)
      const latest = await live.refresh()
      if (latest?.status === 'SUCCEEDED') {
        attempts.delete(shown.id)
        return { tone: 'good', text: `This ${kind} has been sent.` }
      }
      return {
        tone: 'bad',
        text: error.uncertain
          ? `We could not confirm the result. Refresh the status first. Repeating the same attempt is safe: it cannot pay twice.`
          : error.message,
      }
    }
  }

  return (
    <section>
      <SectionHead title={kind === 'payout' ? 'Claim payout' : 'Premium refund'} />
      <NoteBox note={note} />
      <StaleNotice live={live} onRefresh={() => void refresh()} />
      <Async resource={live.resource} what={`this ${kind}`}>
        {(payment) => {
          const unresolved = attempts.has(payment.id)
          return (
            <div className="staff-payment">
              <Facts
                items={[
                  ['Amount', <strong>{money(payment.amount, payment.currency)}</strong>],
                  [
                    'Status',
                    <Pill
                      label={
                        unresolved && payment.status !== 'SUCCEEDED'
                          ? { text: 'Not confirmed', tone: 'wait' }
                          : recoveryLabel(payment.status)
                      }
                    />,
                  ],
                  [kind === 'payout' ? 'Claim number' : 'Policy number', payment.referenceNumber],
                  ['Created', formatDate(payment.createdAt)],
                  ...(payment.providerRef ? [['Provider reference', masked(payment.providerRef)] as [string, string]] : []),
                ]}
              />
              <div className="dash-actions">
                {payment.status === 'FAILED' && (
                  <button
                    type="button"
                    className="dash-button"
                    disabled={busy || live.busy || !!live.stale}
                    onClick={() => ask(payment)}
                  >
                    {unresolved ? 'Repeat the same attempt' : `Retry ${kind}`}
                  </button>
                )}
                <RefreshButton live={live} onRefresh={() => void refresh()} />
              </div>
            </div>
          )
        }}
      </Async>
      {asking && (
        <ConfirmDialog
          title={`Send ${money(asking.amount, asking.currency)}?`}
          action={`Send ${kind}`}
          busy={busy}
          onConfirm={() => retry(asking)}
          onClose={() => ask(undefined)}
        >
          <p>
            This asks the payment provider to pay the customer for {asking.referenceNumber}. A payment that goes through cannot be
            undone here.
          </p>
        </ConfirmDialog>
      )}
    </section>
  )
}
