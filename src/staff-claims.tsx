import { useState, type FormEvent, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleX, FileText, Flag } from 'lucide-react'
import {
  fileSize,
  formatDate,
  formatTime,
  humanise,
  money,
  type ClaimDocument,
} from './dashboard-data'
import { ConfirmDialog } from './confirm-dialog'
import { Async, Empty, Facts, PageHead, Pill, SectionHead } from './dashboard-parts'
import { Choice, Field, FormAlert, useErrorFocus } from './forms'
import { useAtRisk } from './unsaved'
import type { User } from './auth'
import {
  amountError,
  asStaffError,
  isAdmin,
  isPlatformAdmin,
  masked,
  QUEUE_FILTERS,
  REASON_LIMIT,
  reasonError,
  staffClaimLabel,
  staffLink,
  type Decision,
  type StaffApi,
  type StaffClaim,
} from './staff-data'
import {
  Hidden,
  NoteBox,
  Pager,
  RefreshButton,
  SelectField,
  StaleNotice,
  TextArea,
  useLive,
  useOnce,
  usePageInRange,
  type Note,
} from './staff-parts'

/* ---------- Queue ---------- */

export type QueueView = { status: string; page: number }

export function QueuePage(props: { api: Pick<StaffApi, 'queue'>; user: User; view: QueueView; onView: (view: QueueView) => void }) {
  const { api, user, view } = props
  const live = useLive(`queue:${view.status}:${view.page}`, (signal) => api.queue(view.status || undefined, view.page, signal))
  const onPage = (page: number) => props.onView({ ...view, page })
  usePageInRange(live.resource, view.page, onPage)
  return (
    <>
      <PageHead
        title="Claims queue"
        text={isPlatformAdmin(user) ? 'Claims from every insurer. Flagged claims come first.' : 'Claims at your insurer. Flagged claims come first.'}
      />
      <div className="staff-tools">
        <SelectField
          label="Show"
          value={view.status}
          options={QUEUE_FILTERS}
          onValue={(status) => props.onView({ status, page: 0 })}
        />
        <RefreshButton live={live} />
      </div>
      <StaleNotice live={live} />
      <Async resource={live.resource} what="the queue" rows={5}>
        {(data) =>
          data.content.length ? (
            <>
              <ClaimRows claims={data.content} />
              <Pager data={data} what="claim" busy={live.busy} onPage={onPage} />
            </>
          ) : (
            <Empty title="Nothing here">
              {view.status ? 'No claims have this status right now.' : 'There are no claims waiting for a decision.'}
            </Empty>
          )
        }
      </Async>
    </>
  )
}

/** The description and conditions stay on the claim itself, so the list does not show health details. */
export function ClaimRows({ claims, section = 'claims' }: { claims: StaffClaim[]; section?: 'claims' | 'recovery' }) {
  return (
    <ul className="dash-list">
      {claims.map((claim) => (
        <li key={claim.id}>
          <a href={staffLink(section, claim.id)}>
            <div>
              <strong>{claim.claimNumber ?? 'Claim without a number'}</strong>
              <span>
                {humanise(claim.benefitCode)} · Member {masked(claim.memberId)}
              </span>
              <span>{claim.submittedAt ? `Submitted ${formatDate(claim.submittedAt)}` : 'Not submitted'}</span>
            </div>
            <div>
              <strong>{money(section === 'recovery' ? claim.amountApproved : claim.amountClaimed, claim.currency)}</strong>
              <Pill label={staffClaimLabel(claim.status)} />
              {claim.flagged && (
                <span className="staff-flag">
                  <Flag size={14} aria-hidden="true" /> Flagged
                </span>
              )}
            </div>
          </a>
        </li>
      ))}
    </ul>
  )
}

/* ---------- Claim ---------- */

export function ClaimReviewPage({ api, user, claimId }: { api: StaffApi; user: User; claimId: string }) {
  const live = useLive(`claim:${claimId}`, (signal) => api.claim(claimId, signal))
  const history = useLive(`history:${claimId}`, (signal) => api.history(claimId, signal))
  const documents = useLive(`documents:${claimId}`, (signal) => api.documents(claimId, signal))
  const [note, setNote] = useState<Note>()

  const refreshAll = async () => {
    const [claim] = await Promise.all([live.refresh(), history.refresh(), documents.refresh()])
    return claim
  }
  const refresh = () => {
    setNote(undefined)
    void refreshAll()
  }

  /** Sends one decision. Afterwards the server's own record decides what the page shows. */
  async function decide(shown: StaffClaim, decision: Decision): Promise<boolean> {
    setNote(undefined)
    let changed = false
    try {
      // The API takes no version with a decision, so check first that this is still the claim on screen.
      changed = (await api.claim(claimId)).version !== shown.version
    } catch (error) {
      setNote({ tone: 'bad', text: `Your decision was not sent. ${asStaffError(error).message}` })
      return false
    }
    if (changed) {
      await refreshAll()
      setNote({
        tone: 'bad',
        text: 'This claim changed after you opened it, so your decision was not sent. Check the latest details, then decide again.',
      })
      return false
    }
    try {
      const result = await api.decide(claimId, decision)
      live.put(result)
      await refreshAll()
      setNote({ tone: 'good', text: doneText(decision, result) })
      return true
    } catch (cause) {
      const error = asStaffError(cause)
      const latest = await refreshAll()
      if (!error.uncertain) {
        setNote({ tone: 'bad', text: error.message })
        return false
      }
      const moved = latest !== undefined && latest.version !== shown.version
      setNote({
        tone: 'bad',
        text: moved
          ? `We lost the answer to your decision. The claim is now “${staffClaimLabel(latest.status).text}”. Check the history to see what was recorded.`
          : 'We could not confirm whether your decision was recorded. Refresh this claim before you decide again.',
      })
      return moved
    }
  }

  const loaded = live.resource.state === 'ready' ? live.resource.data : undefined
  return (
    <>
      <PageHead title={loaded?.claimNumber ?? 'Claim'} back={{ href: staffLink('claims'), text: 'Claims queue' }}>
        {loaded && <Pill label={staffClaimLabel(loaded.status)} />}
      </PageHead>
      <NoteBox note={note} />
      <StaleNotice live={live} onRefresh={refresh} />
      <Async resource={live.resource} what="this claim" rows={6}>
        {(claim) => (
          <>
            <div className="dash-amounts">
              <Amount text="Claimed" value={money(claim.amountClaimed, claim.currency)} />
              {claim.amountEligible != null && (
                <Amount text="Payable estimate" value={money(claim.amountEligible, claim.currency)} />
              )}
              {claim.amountApproved != null && <Amount text="Approved" value={money(claim.amountApproved, claim.currency)} />}
            </div>
            <div className="dash-columns">
              <Evidence claim={claim} user={user} />
              <Checks claim={claim} />
            </div>
            <section>
              <SectionHead title="Documents" />
              <StaleNotice live={documents} />
              <Async resource={documents.resource} what="the documents" rows={2}>
                {(items) =>
                  items.length ? (
                    <ul className="dash-docs">
                      {items.map((item) => (
                        <DocumentRow key={item.id} item={item} open={() => api.documentUrl(claimId, item.id)} />
                      ))}
                    </ul>
                  ) : (
                    <p>The customer has not added any documents.</p>
                  )
                }
              </Async>
            </section>
            <DecisionPanel
              // A new version is a different question, so answers to the old one do not carry over.
              key={claim.version}
              claim={claim}
              admin={isAdmin(user)}
              blocked={live.busy || !!live.stale}
              decide={(decision) => decide(claim, decision)}
            />
            <section>
              <SectionHead title="History" />
              <StaleNotice live={history} />
              <Async resource={history.resource} what="the history">
                {(changes) => (
                  <ol className="dash-steps">
                    {[...changes].reverse().map((change, i) => (
                      <li key={`${change.changedAt}:${i}`}>
                        <strong>{staffClaimLabel(change.to).text}</strong>
                        <span>
                          {formatTime(change.changedAt)}
                          {change.actorRole && ` · ${change.actorRole === 'SERVICE' ? 'Automatic' : humanise(change.actorRole)}`}
                        </span>
                        {change.reason && <p>{humanise(change.reason)}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </Async>
            </section>
            <div className="dash-refresh">
              <RefreshButton live={live} onRefresh={refresh} />
            </div>
          </>
        )}
      </Async>
    </>
  )
}

function doneText(decision: Decision, claim: StaffClaim): string {
  switch (decision.kind) {
    case 'start':
      return 'Review started. You can now decide on this claim.'
    case 'info':
      return 'Your request was sent. The claim returns to review when the customer answers.'
    case 'reject':
      return 'Claim rejected. The customer can see your reason.'
    case 'approve':
      return `Approved ${money(claim.amountApproved, claim.currency)}. The payout has been requested.`
  }
}

function Amount({ text, value }: { text: string; value: string }) {
  return (
    <div>
      <span>{text}</span>
      <strong>{value}</strong>
    </div>
  )
}

function Evidence({ claim, user }: { claim: StaffClaim; user: User }) {
  return (
    <section>
      <SectionHead title="What happened" />
      <Facts
        items={[
          ['Member number', <Hidden value={claim.memberId} what="member number" />],
          ['Benefit', `${humanise(claim.benefitCode)} (${humanise(claim.moduleCode).toLowerCase()})`],
          ['Cause', `${humanise(claim.cause) || 'Not set'}${claim.surgical ? ', with surgery' : ''}`],
          ...(claim.conditionTags?.length
            ? [['Conditions', claim.conditionTags.map(humanise).join(', ')] as [string, string]]
            : []),
          ['Incident date', formatDate(claim.incidentDate)],
          ['Provider', claim.providerName || 'Not set'],
          ['Submitted', claim.submittedAt ? formatTime(claim.submittedAt) : 'Not submitted'],
          ...(claim.reviewerId
            ? [['Last handled by', claim.reviewerId === user.id ? 'You' : 'Another staff member'] as [string, string]]
            : []),
          ...(isAdmin(user) ? [['Policy ID', <Hidden value={claim.policyId} what="policy ID" />] as [string, ReactNode]] : []),
        ]}
      />
      {claim.description && (
        <>
          <h3>Customer’s description</h3>
          <p className="staff-text">{claim.description}</p>
        </>
      )}
      {claim.decisionReason && (
        <>
          <h3>Last message to the customer</h3>
          <p className="staff-text">{claim.decisionReason}</p>
        </>
      )}
    </section>
  )
}

const CHECK_WORDS: Record<string, { text: string; Icon: typeof CircleCheck; className?: string }> = {
  PASS: { text: 'Passed', Icon: CircleCheck },
  FAIL: { text: 'Failed', Icon: CircleX, className: 'dash-failed' },
  FLAG: { text: 'Flagged', Icon: Flag, className: 'dash-failed' },
}

function Checks({ claim }: { claim: StaffClaim }) {
  const rank = (result: string) => ['FAIL', 'FLAG'].indexOf(result) + 1 || 3
  const checks = [...(claim.assessments ?? [])].sort((a, b) => rank(a.result) - rank(b.result))
  return (
    <section>
      <SectionHead title="Automatic checks" />
      {checks.length ? (
        <ul className="dash-checks">
          {checks.map((check) => {
            const { text, Icon, className } = CHECK_WORDS[check.result] ?? { text: humanise(check.result), Icon: CircleAlert }
            return (
              <li key={check.ruleCode} className={className}>
                <Icon size={18} aria-hidden="true" />
                <span>
                  <strong>
                    {text}: {humanise(check.ruleCode).toLowerCase()}
                  </strong>
                  {check.detail && <> {check.detail}</>}
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p>No checks were recorded for this claim.</p>
      )}
    </section>
  )
}

function DocumentRow({ item, open }: { item: ClaimDocument; open: () => Promise<string> }) {
  const { busy, run } = useOnce()
  const [error, setError] = useState('')
  const show = () => {
    // Opened before the request, because browsers block windows opened after a wait.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    return run(async () => {
      setError('')
      try {
        if (!tab) {
          setError('Your browser blocked the new tab. Allow pop-ups for this site and try again.')
          return
        }
        tab.location.replace(await open())
      } catch (cause) {
        tab?.close()
        setError(asStaffError(cause).message)
      }
    })
  }
  return (
    <li>
      <button type="button" onClick={show} disabled={busy}>
        <FileText size={20} aria-hidden="true" />
        <span>
          <strong>{humanise(item.docType)}</strong>
          <span>
            {item.fileName} · {fileSize(item.sizeBytes)} · Added {formatDate(item.uploadedAt)} · Opens in a new tab
          </span>
        </span>
      </button>
      {error && <p role="alert">{error}</p>}
    </li>
  )
}

/* ---------- Decision ---------- */

type Kind = 'approve' | 'info' | 'reject'

function DecisionPanel(props: {
  claim: StaffClaim
  admin: boolean
  blocked: boolean
  decide: (decision: Decision) => Promise<boolean>
}) {
  const { claim, blocked } = props
  const [kind, setKind] = useState<Kind>()
  const [portion, setPortion] = useState<'full' | 'part'>()
  const [amount, setAmount] = useState('')
  const [words, setWords] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [tries, setTries] = useState(0)
  const [asking, ask] = useState<Decision>()
  const { busy, run } = useOnce()
  const form = useErrorFocus(tries)
  useAtRisk('Your decision is not sent.', claim.status === 'UNDER_REVIEW' && !!kind)

  const confirm = () =>
    run(async () => {
      if (!asking) return
      await props.decide(asking)
      ask(undefined)
    })
  const dialog = asking && (
    <ConfirmDialog {...confirmation(asking, claim)} busy={busy} onConfirm={confirm} onClose={() => ask(undefined)} />
  )

  if (claim.status === 'SUBMITTED') {
    return (
      <section className="dash-reason">
        <SectionHead title="Ready for review" />
        <p>Start the review to see the payable estimate and record a decision.</p>
        <div className="dash-actions">
          <button type="button" className="dash-button" disabled={blocked || busy} onClick={() => ask({ kind: 'start' })}>
            Start review
          </button>
        </div>
        {dialog}
      </section>
    )
  }
  if (claim.status === 'PAYOUT_FAILED') {
    return (
      <section className="dash-reason">
        <SectionHead title="The payout failed" />
        <p>
          {props.admin
            ? 'The claim is approved but the customer has not been paid.'
            : 'The claim is approved but the customer has not been paid. An admin at your insurer can retry the payout.'}
        </p>
        {props.admin && (
          <div className="dash-actions">
            <a className="dash-button" href={staffLink('recovery', claim.id)}>
              Recover payout
            </a>
          </div>
        )}
      </section>
    )
  }
  if (claim.status !== 'UNDER_REVIEW') {
    return (
      <section className="dash-reason">
        <SectionHead title={claim.status === 'INFO_REQUESTED' ? 'Waiting for the customer' : 'No decision needed'} />
        <p>
          {claim.status === 'INFO_REQUESTED'
            ? 'You can decide once the customer answers and the claim returns to review.'
            : 'There is nothing for a reviewer to do on this claim now.'}
        </p>
      </section>
    )
  }

  const payable = claim.amountEligible
  function submit(event: FormEvent) {
    event.preventDefault()
    if (blocked || busy) return
    const found: Record<string, string> = {}
    const reason = words.trim()
    if (!kind) found.kind = 'Choose a decision.'
    if (kind === 'approve' && !portion) found.portion = 'Choose how much to approve.'
    if (kind === 'approve' && portion === 'part') found.amount = amountError(amount, payable)
    if (kind === 'info') found.words = reasonError(words, 'what you need from the customer')
    if (kind === 'reject' || (kind === 'approve' && portion === 'part')) found.words = reasonError(words, 'a reason')
    const broken = Object.fromEntries(Object.entries(found).filter(([, message]) => message))
    setErrors(broken)
    if (Object.keys(broken).length) {
      setTries((n) => n + 1)
      return
    }
    if (kind === 'info') ask({ kind, message: reason })
    else if (kind === 'reject') ask({ kind, reason })
    else ask(portion === 'part' ? { kind: 'approve', approvedAmount: Number(amount), reason } : { kind: 'approve' })
  }

  const needsWords = kind === 'info' || kind === 'reject' || (kind === 'approve' && portion === 'part')
  return (
    <section>
      <SectionHead title="Your decision" />
      <form className="dash-form" ref={form} onSubmit={submit} noValidate>
        <Choice
          legend="What should happen to this claim?"
          options={[
            { value: 'approve', label: 'Approve' },
            { value: 'info', label: 'Ask for information' },
            { value: 'reject', label: 'Reject' },
          ]}
          value={kind}
          onValue={(value) => {
            setKind(value as Kind)
            setErrors({})
          }}
          error={errors.kind}
        />
        {kind === 'approve' && (
          <Choice
            legend="How much?"
            options={[
              {
                value: 'full',
                label: 'The full payable amount',
                note: payable == null ? undefined : `Estimated at ${money(payable, claim.currency)}`,
              },
              { value: 'part', label: 'A smaller amount', note: 'Needs a reason' },
            ]}
            value={portion}
            onValue={(value) => {
              setPortion(value as 'full' | 'part')
              setErrors({})
            }}
            hint="The estimate was made when the review started. The policy’s limits are checked again when you approve."
            error={errors.portion}
          />
        )}
        {kind === 'approve' && portion === 'part' && (
          <Field
            label={`Amount to approve (${claim.currency})`}
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onValue={setAmount}
            error={errors.amount}
          />
        )}
        {needsWords && (
          <TextArea
            label={kind === 'info' ? 'What do you need?' : 'Reason'}
            hint="The customer sees this. Leave out ID numbers and other people’s details."
            limit={REASON_LIMIT}
            value={words}
            onValue={setWords}
            error={errors.words}
          />
        )}
        {payable === 0 && kind === 'approve' && (
          <FormAlert>The estimate shows nothing left to pay under this benefit, so an approval may be refused.</FormAlert>
        )}
        <div className="dash-actions">
          <button type="submit" className="dash-button" disabled={blocked || busy}>
            Review decision
          </button>
          <p>You confirm on the next step.</p>
        </div>
      </form>
      {dialog}
    </section>
  )
}

function confirmation(decision: Decision, claim: StaffClaim) {
  const name = claim.claimNumber ?? 'this claim'
  const quote = (words: string) => <blockquote className="staff-text">{words}</blockquote>
  switch (decision.kind) {
    case 'start':
      return {
        title: 'Start this review?',
        action: 'Start review',
        children: <p>{name} moves to review. The customer can no longer withdraw it at this stage.</p>,
      }
    case 'info':
      return {
        title: 'Send this request?',
        action: 'Send request',
        children: (
          <>
            <p>{name} pauses until the customer answers. They will see:</p>
            {quote(decision.message)}
          </>
        ),
      }
    case 'reject':
      return {
        title: `Reject ${name}?`,
        action: 'Reject claim',
        children: (
          <>
            <p>
              The {money(claim.amountClaimed, claim.currency)} claim will not be paid. This cannot be undone. The customer will see:
            </p>
            {quote(decision.reason)}
          </>
        ),
      }
    case 'approve':
      return {
        title: `Approve ${name}?`,
        action: 'Approve and pay',
        children:
          decision.approvedAmount === undefined ? (
            <p>
              This approves the full payable amount
              {claim.amountEligible != null && <>, estimated at {money(claim.amountEligible, claim.currency)}</>}. The final amount
              is set by the policy’s limits at approval and may be lower. The payout starts at once and cannot be undone here.
            </p>
          ) : (
            <>
              <p>
                This approves {money(decision.approvedAmount, claim.currency)} of the{' '}
                {money(claim.amountClaimed, claim.currency)} claimed. The payout starts at once and cannot be undone here. The
                customer will see:
              </p>
              {quote(decision.reason ?? '')}
            </>
          ),
      }
  }
}
