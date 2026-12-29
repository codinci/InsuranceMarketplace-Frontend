import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Check as Tick, CircleAlert, Paperclip } from 'lucide-react'
import {
  count,
  DashboardError,
  fileSize,
  formatDate,
  humanise,
  link,
  planName,
  savedAt,
  type Api,
  type Catalogue,
  type Claim,
  type ClaimDocument,
  type ClaimPolicy,
} from './dashboard-data'
import { Async, dataOf, Empty, Facts, PageHead, SectionHead, Terms, useNames, useResource, type Resource } from './dashboard-parts'
import { ClaimPage, DocumentList } from './claim-view'
import { claimWindow } from './claim-window'
import { Check, Choice, Field, FormAlert, useErrorFocus, useMounted } from './forms'
import { asError, type Errors } from './journey'
import { mark, unmark, useAtRisk } from './unsaved'
import { DiscardDialog } from './workspace'
import {
  addedSinceRequest,
  arrived,
  benefitNotes,
  canWithdraw,
  checkFile,
  claimables,
  claimErrors,
  claimInput,
  claimMessage,
  conditionTags,
  coverOf,
  documentTypes,
  emptyForm,
  formFromClaim,
  MOST_DOCUMENTS,
  moveProblem,
  moveResult,
  readiness,
  requiredFor,
  saveDraft,
  saveFailure,
  tagLabel,
  whyNoClaim,
  type ClaimForm,
  type ClaimMemory,
  type Entry,
  type Move,
} from './claims'

const never = () => new Promise<never>(() => {})

/* ---------- Start or edit a draft ---------- */

type FormPageProps = {
  api: Api
  day: string
  memory: ClaimMemory
  onChanged: () => void
}

const nameOf = (policy: ClaimPolicy, catalogue?: Catalogue) =>
  policy.termsSnapshot ? planName(policy.termsSnapshot, catalogue) : policy.policyNumber

const insurersOf = (policies: ClaimPolicy[] = []) => policies.flatMap((policy) => policy.termsSnapshot?.insurerCode ?? [])

/** Starts from one policy when it has an id, and otherwise from every policy that can take a claim. */
export function NewClaimPage(props: FormPageProps & { policyId?: string }) {
  const { api, day, policyId } = props
  const policies = useResource(`claim-policies:${policyId}`, (signal) =>
    policyId ? api.claimPolicy(policyId, signal).then((policy) => [policy]) : api.claimPolicies(signal),
  )
  const catalogue = useNames(api, insurersOf(dataOf(policies)))
  const back = policyId ? { href: link('policies', policyId), text: 'Policy details' } : { href: link('claims'), text: 'All claims' }
  return (
    <>
      <PageHead
        title="Start a claim"
        text="Tell us about the care first. Next, you add documents and check everything before it goes to your insurer."
        back={back}
      />
      <Async resource={policies} what={policyId ? 'this policy' : 'your policies'} rows={5}>
        {(all) => {
          const open = all.filter((policy) => policy.termsSnapshot && claimWindow(coverOf(policy), day))
          const closed = all.filter((policy) => !open.includes(policy))
          const reasons = closed.length > 0 && (
            <ul className="dash-bullets">
              {closed.map((policy) => (
                <li key={policy.policyId}>
                  {nameOf(policy, catalogue)}, {policy.policyNumber}: {whyNoClaim(coverOf(policy), day)}
                </li>
              ))}
            </ul>
          )
          if (!open.length) {
            return (
              <>
                <Empty title={policyId ? 'This policy can’t take a claim today' : 'No policy can take a claim today'}>
                  {closed.length
                    ? 'You can claim for care received while a policy was in force, within its filing time.'
                    : 'You can claim once you have a paid policy and its cover has started. A policy paid for moments ago can take a few seconds to appear.'}
                </Empty>
                {reasons}
                <a className="dash-button" href={link('policies')}>
                  View your policies
                </a>
              </>
            )
          }
          return (
            <>
              <DraftForm {...props} catalogue={catalogue} memoryKey={policyId ?? 'new'} policies={open} cancelHref={back.href} />
              {closed.length > 0 && (
                <section>
                  <SectionHead title="Policies that can’t take a claim" />
                  {reasons}
                </section>
              )}
            </>
          )
        }}
      </Async>
    </>
  )
}

export function EditClaimPage(props: FormPageProps & { claimId: string }) {
  const { api, claimId, day } = props
  const loaded = useResource(`claim-edit:${claimId}`, async (signal) => {
    const claim = await api.claim(claimId, signal)
    return { claim, policy: claim.status === 'DRAFT' ? await api.claimPolicy(claim.policyId, signal) : undefined }
  })
  const policy = dataOf(loaded)?.policy
  const catalogue = useNames(api, insurersOf(policy && [policy]))
  return (
    <>
      <PageHead title="Edit your claim" back={{ href: link('claims', claimId), text: 'Back to your draft' }} />
      <Async resource={loaded} what="this draft" rows={5}>
        {({ claim, policy }) =>
          !policy ? (
            <>
              <Empty title="This claim can’t be edited">Only a draft can be changed, and this claim is no longer one.</Empty>
              <a className="dash-button" href={link('claims', claimId)}>
                View the claim
              </a>
            </>
          ) : claimWindow(coverOf(policy), day) ? (
            <DraftForm {...props} catalogue={catalogue} memoryKey={claimId} claim={claim} policies={[policy]} cancelHref={link('claims', claimId)} />
          ) : (
            <Empty title="This policy can’t take a claim today">{whyNoClaim(coverOf(policy), day)}</Empty>
          )
        }
      </Async>
    </>
  )
}

function DraftForm(props: FormPageProps & {
  memoryKey: string
  claim?: Claim
  policies: ClaimPolicy[]
  catalogue?: Catalogue
  cancelHref: string
}) {
  const { api, day, memory, memoryKey, policies, claim, catalogue } = props
  const only = policies.length === 1 ? policies[0] : undefined
  const [entry] = useState((): Entry => {
    const kept = memory.get(memoryKey)
    if (kept && policies.some((item) => item.policyId === kept.form.policyId || !kept.form.policyId)) return kept
    const form = claim ? formFromClaim(claim) : emptyForm(only?.policyId)
    if (!claim && only?.members.length === 1) form.memberId = only.members[0]!.memberNumber
    return { form, id: claim?.id }
  })
  const [form, setForm] = useState(entry.form)
  const [tries, setTries] = useState(0)
  const [refused, setRefused] = useState<{ message: string; fields: Errors }>()
  const [busy, setBusy] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const sending = useRef(false)
  const mounted = useMounted()
  const element = useErrorFocus(tries)
  const policy = policies.find((item) => item.policyId === form.policyId)
  const window_ = policy && claimWindow(coverOf(policy), day)
  const currency = policy?.termsSnapshot?.currency ?? 'KES'
  const errors: Errors = { ...refused?.fields, ...(tries ? claimErrors(form, policy, day) : {}) }

  const markKey = `claim:${memoryKey}`
  const unsavedText = claim ? 'The changes to your claim are not saved.' : 'The claim you started is not saved.'
  function change(next: Partial<ClaimForm>) {
    const changed = { ...form, ...next }
    entry.form = changed
    memory.set(memoryKey, entry)
    mark({
      key: markKey,
      text: unsavedText,
      href: claim
        ? link('claims', claim.id, 'edit')
        : memoryKey === 'new'
          ? link('claims', undefined, 'new')
          : link('policies', memoryKey, 'claim'),
      discard: () => void memory.delete(memoryKey),
    })
    setForm(changed)
    setRefused(undefined)
  }
  function choosePolicy(policyId: string) {
    const members = policies.find((item) => item.policyId === policyId)?.members ?? []
    // Members, benefits and conditions belong to one policy.
    change({ policyId, memberId: members.length === 1 ? members[0]!.memberNumber : '', benefit: '', tags: [] })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    if (Object.keys(claimErrors(form, policy, day)).length) {
      setTries((n) => n + 1)
      return
    }
    let done = false
    sending.current = true
    setBusy(true)
    setRefused(undefined)
    memory.set(memoryKey, entry)
    try {
      const saved = await saveDraft(api, entry, claimInput(form))
      done = true
      if (memory.get(memoryKey) === entry) {
        memory.delete(memoryKey)
        unmark(markKey)
      }
      props.onChanged()
      if (mounted.current) window.location.hash = link('claims', saved.id)
    } catch (error) {
      setRefused(saveFailure(asError(error)))
      setTries((n) => n + 1)
    } finally {
      // After a success the form stays locked until the next page replaces it.
      if (!done) {
        sending.current = false
        setBusy(false)
      }
    }
  }

  const tags = policy ? [...new Set([...conditionTags(policy), ...form.tags])] : []
  const notes = policy ? benefitNotes(policy, form.benefit) : []
  return (
    <div className="dash-feature">
      <form className="dash-form" ref={element} onSubmit={submit} noValidate aria-label="Claim details">
        <section>
          <SectionHead title="Who and what" />
          {only ? (
            <Facts
              items={[
                ['Policy', nameOf(only, catalogue)],
                ['Policy number', only.policyNumber],
              ]}
            />
          ) : (
            <Choice
              legend="Which policy is this claim for?"
              options={policies.map((item) => ({ value: item.policyId, label: nameOf(item, catalogue), note: item.policyNumber }))}
              value={form.policyId}
              onValue={choosePolicy}
              error={errors.policyId}
            />
          )}
          {policy && (
            <>
              <Choice
                legend="Who received care?"
                options={policy.members.map((member) => ({
                  value: member.memberNumber,
                  label: `${member.firstName} ${member.lastName}`,
                  note: member.relationship === 'PRINCIPAL' ? 'Main member' : humanise(member.relationship),
                }))}
                value={form.memberId}
                onValue={(memberId) => change({ memberId })}
                error={errors.memberId}
              />
              <Labelled label="Benefit" hint={notes.length ? notes.join(' ') : 'Only benefits on this policy are listed.'} error={errors.benefit}>
                {(ids) => (
                  <select {...ids} value={form.benefit} onChange={(event) => change({ benefit: event.target.value })}>
                    <option value="">Choose a benefit</option>
                    {claimables(policy).map((group) => (
                      <optgroup key={group.module} label={humanise(group.module)}>
                        {group.items.map((item) => (
                          <option key={item.key} value={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}
              </Labelled>
            </>
          )}
        </section>

        <section>
          <SectionHead title="What happened" />
          <Field
            label="Date of care or incident"
            type="date"
            min={window_?.min}
            max={window_?.max}
            value={form.incidentDate}
            onValue={(incidentDate) => change({ incidentDate })}
            hint={window_ ? `From ${formatDate(window_.min)} to ${formatDate(window_.max)} for this policy.` : 'Choose a policy first.'}
            error={errors.incidentDate}
          />
          <Choice
            legend="Why was care needed?"
            options={[
              { value: 'ILLNESS', label: 'Illness or planned care' },
              { value: 'ACCIDENT', label: 'Accident' },
            ]}
            value={form.cause}
            onValue={(cause) => change({ cause: cause as ClaimForm['cause'] })}
            error={errors.cause}
          />
          <Choice
            legend="Did it involve surgery?"
            options={[
              { value: 'YES', label: 'Yes' },
              { value: 'NO', label: 'No' },
            ]}
            value={form.surgical}
            onValue={(surgical) => change({ surgical: surgical as ClaimForm['surgical'] })}
            error={errors.surgical}
          />
          {tags.length > 0 && (
            <fieldset className="claim-tags">
              <legend>Was it linked to any of these?</legend>
              <p className="dash-hint">Choose up to 10. Waiting periods can depend on your answer. Leave them empty if none apply.</p>
              {tags.map((tag) => (
                <Check
                  key={tag}
                  checked={form.tags.includes(tag)}
                  disabled={form.tags.length >= 10 && !form.tags.includes(tag)}
                  onChecked={(on) => change({ tags: on ? [...form.tags, tag] : form.tags.filter((item) => item !== tag) })}
                >
                  {tagLabel(tag)}
                </Check>
              ))}
            </fieldset>
          )}
          <Field
            label="Hospital, clinic or other provider"
            value={form.providerName}
            onValue={(providerName) => change({ providerName })}
            error={errors.providerName}
            maxLength={120}
            autoComplete="off"
          />
          <Labelled label="Describe what happened" hint={`${2000 - form.description.length} characters left.`} error={errors.description}>
            {(ids) => (
              <textarea
                {...ids}
                rows={5}
                maxLength={2000}
                value={form.description}
                onChange={(event) => change({ description: event.target.value })}
              />
            )}
          </Labelled>
          <Field
            label={`Amount claimed (${currency})`}
            inputMode="decimal"
            value={form.amount}
            onValue={(amount) => change({ amount })}
            hint="The total on your receipt or invoice, for example 3,500.00. Your insurer works out what is payable."
            error={errors.amount}
            maxLength={20}
            autoComplete="off"
          />
        </section>

        {refused && <FormAlert>{refused.message}</FormAlert>}
        <div className="dash-actions">
          <button className="dash-button" disabled={busy}>
            {busy ? 'Saving…' : 'Save draft and continue'}
          </button>
          <a
            className="dash-link"
            href={props.cancelHref}
            onClick={(event) => {
              // While a save is on its way, its answer decides what is kept.
              if (sending.current || !memory.has(memoryKey)) return
              event.preventDefault()
              setDiscarding(true)
            }}
          >
            {claim ? 'Discard changes' : 'Cancel'}
          </a>
          <p>
            Nothing is sent to your insurer yet. Until you save, your answers stay in this tab only.
            {claim && ` The draft that you saved on ${savedAt(claim)} stays as it is.`}
          </p>
        </div>
        {discarding && (
          <DiscardDialog
            text={unsavedText}
            onClose={() => setDiscarding(false)}
            onConfirm={() => {
              memory.delete(memoryKey)
              unmark(markKey)
              window.location.hash = props.cancelHref
            }}
          />
        )}
      </form>
      {policy?.termsSnapshot ? (
        <Terms {...policy.termsSnapshot} aside />
      ) : (
        <section>
          <SectionHead title="Waiting periods" />
          <p>Choose a policy to see its waiting periods, filing time and exclusions.</p>
        </section>
      )}
    </div>
  )
}

/** A label, hint and error for controls that the shared text field does not cover. */
function Labelled(props: {
  label: string
  hint?: string
  error?: string
  children: (ids: { id: string; 'aria-required': true; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode
}) {
  const id = useId()
  const { hint, error } = props
  return (
    <div className="dash-field">
      <label htmlFor={id}>{props.label}</label>
      {props.children({
        id,
        'aria-required': true,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
      })}
      {hint && (
        <span className="dash-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="dash-field-error" id={`${id}-error`}>
          <CircleAlert size={15} aria-hidden="true" /> {error}
        </span>
      )}
    </div>
  )
}

/* ---------- One claim ---------- */

type Live<T> = {
  resource: Resource<T>
  /** Reads again and shows the answer, unless something newer has replaced it. */
  reload: (signal?: AbortSignal) => Promise<T>
  put: (data: T) => void
}

/** A record that this page changes. With `keep`, a failed re-read leaves the last answer on screen. */
function useLive<T>(read: (signal?: AbortSignal) => Promise<T>, keep = false): Live<T> {
  const [resource, setResource] = useState<Resource<T>>({ state: 'loading' })
  const turn = useRef(0)
  const reader = useRef(read)
  reader.current = read
  const reload = useCallback(async (signal?: AbortSignal): Promise<T> => {
    const mine = ++turn.current
    try {
      const data = await reader.current(signal)
      if (mine === turn.current) setResource({ state: 'ready', data })
      return data
    } catch (cause) {
      const retry = () => {
        setResource({ state: 'loading' })
        reload().catch(() => undefined)
      }
      if (mine === turn.current) {
        setResource((now) => (keep && now.state === 'ready' ? now : { state: 'error', message: asError(cause).message, retry }))
      }
      throw cause
    }
  }, [keep])
  const put = useCallback((data: T) => {
    turn.current++
    setResource({ state: 'ready', data })
  }, [])
  useEffect(() => {
    // Only this first read ends with the page. A later one belongs to a change that has to be followed through.
    const leave = new AbortController()
    reload(leave.signal).catch(() => undefined)
    return () => {
      turn.current++
      leave.abort()
    }
  }, [reload])
  return { resource, reload, put }
}

type Doubt = { before: string[]; docType: string; file: File }

/** Loads one claim, and holds everything its owner can still do with it. */
export function ClaimRecord(props: {
  claimId: string
  api: Api
  day: string
  /** The status in the claim list, which may be older than the claim itself. */
  listed?: string
  onChanged: () => void
}) {
  const { claimId, api, day } = props
  const claim = useLive((signal) => api.claim(claimId, signal), true)
  const history = useLive((signal) => api.history(claimId, signal))
  const documents = useLive((signal) => api.documents(claimId, signal), true)
  const current = dataOf(claim.resource)
  const policyId = current?.policyId
  const policy = useResource(`claim-policy:${policyId}`, policyId ? (signal) => api.claimPolicy(policyId, signal) : never)

  const [busy, setBusy] = useState<Move | 'upload' | 'check'>()
  const [problem, setProblem] = useState('')
  const [unsure, setUnsure] = useState<Move>()
  const [notice, setNotice] = useState<ReturnType<typeof moveResult>>()
  const working = useRef(false)
  const mounted = useMounted()
  const noticeBox = useRef<HTMLDivElement>(null)
  const doubt = useRef<Doubt>(undefined)

  useEffect(() => {
    if (notice) noticeBox.current?.focus()
  }, [notice])

  // Other pages may hold this claim as it was before.
  const leaving = useRef({ changed: false, status: current?.status, props })
  leaving.current.status = current?.status
  leaving.current.props = props
  // Before the next page is painted, so it never shows a record from before this visit.
  useLayoutEffect(
    () => () => {
      const { changed, status, props: last } = leaving.current
      if (!changed && (!status || !last.listed || status === last.listed)) return
      last.api.forgetClaims()
      last.onChanged()
    },
    [],
  )

  async function run(kind: NonNullable<typeof busy>, work: () => Promise<void>) {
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

  const refreshRest = () => Promise.allSettled([history.reload(), documents.reload()])

  /** Sends one change of status. If the answer is lost or refused, the claim itself says what happened. */
  const move = (kind: Move) =>
    run(kind, async () => {
      const before = current!.status
      leaving.current.changed = true
      let after: Claim | undefined
      let error: DashboardError | undefined
      try {
        const send = { submit: api.submitClaim, withdraw: api.withdrawClaim, respond: api.respondToClaim }[kind]
        after = await send(claimId)
        if (mounted.current) claim.put(after)
      } catch (cause) {
        error = asError(cause)
        if (error.uncertain || error.status === 409) after = await claim.reload().catch(() => undefined)
      }
      if (!mounted.current) return
      if (after && after.status !== before) setNotice(moveResult(kind, after.status))
      else if (error) {
        setProblem(moveProblem(kind, error, !!after))
        setUnsure(error.uncertain && !after ? kind : undefined)
      }
      await refreshRest()
    })

  const check = () =>
    run('check', async () => {
      const before = current!.status
      try {
        const now = await claim.reload()
        if (!mounted.current) return
        setUnsure(undefined)
        if (now.status !== before) setNotice(moveResult(unsure ?? 'submit', now.status))
        await refreshRest()
      } catch (error) {
        if (mounted.current) setProblem(`We could not check the status. ${asError(error).message}`)
      }
    })

  /** Resolves to an empty string once the document is on the claim, or to what went wrong. */
  async function upload(docType: string, chosen: File): Promise<string> {
    let words = 'Wait for the last step to finish, then try again.'
    await run('upload', async () => {
      const checked = await checkFile(chosen)
      if ('error' in checked) {
        words = checked.error
        return
      }
      const { file } = checked
      try {
        const earlier = doubt.current
        const repeat = earlier?.docType === docType && earlier.file === chosen ? earlier : undefined
        const known = await documents.reload()
        // An upload cannot be undone, so an earlier try that did arrive must not be sent again.
        if (repeat && arrived(known, repeat.before, docType, file)) {
          doubt.current = undefined
          words = ''
          return
        }
        doubt.current = { before: repeat?.before ?? known.map((item) => item.id), docType, file: chosen }
      } catch (cause) {
        words = `Nothing was uploaded, because we could not read this claim’s documents. ${asError(cause).message}`
        return
      }
      try {
        const saved = await api.uploadDocument(claimId, docType, file)
        doubt.current = undefined
        words = ''
        await documents.reload().catch(() => documents.put([...(dataOf(documents.resource) ?? []), saved]))
      } catch (cause) {
        const error = asError(cause)
        const now = await documents.reload().catch(() => undefined)
        if (error.uncertain && now && arrived(now, doubt.current!.before, docType, file)) {
          doubt.current = undefined
          words = ''
          return
        }
        if (!error.uncertain) doubt.current = undefined
        words = error.uncertain
          ? 'We could not confirm this upload. Large files can time out on a slow connection. Upload it again: we check for the first copy before sending another.'
          : claimMessage(error)
        // The claim may have moved on in another tab.
        if (error.status === 409) await claim.reload().catch(() => undefined)
      }
    })
    return words
  }

  const status = current?.status
  const draft = status === 'DRAFT'
  const asked = status === 'INFO_REQUESTED'
  const evidence = dataOf(policy)
  const attached = dataOf(documents.resource)
  const required = current ? requiredFor(evidence, current) : []

  const problems = problem && (
    <FormAlert>
      <p>{problem}</p>
      {unsure && (
        <button type="button" className="dash-link" onClick={check} disabled={!!busy}>
          {busy === 'check' ? 'Checking…' : 'Check claim status'}
        </button>
      )}
    </FormAlert>
  )
  const locked = !!busy || !!unsure
  const withdraw = current && canWithdraw(current.status) && (
    <Withdraw draft={draft} busy={busy === 'withdraw'} disabled={locked} onConfirm={() => move('withdraw')} />
  )
  const papers = (
    <section className="claim-step">
      <SectionHead title="Supporting documents" />
      {draft && required.length > 0 && (
        <ul className="dash-checks" aria-label="Required documents">
          {required.map((type) => {
            const has = attached?.some((item) => item.docType === type)
            return (
              <li key={type} className={has ? '' : 'claim-missing'}>
                {has ? <Tick size={17} aria-hidden="true" /> : <CircleAlert size={17} aria-hidden="true" />}
                <span>
                  {humanise(type)}: {has ? 'added' : 'still needed'}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <DocumentList documents={documents.resource} open={(documentId) => api.documentUrl(claimId, documentId)} />
      {attached &&
        (attached.length < MOST_DOCUMENTS ? (
          <Uploader
            // The types offered depend on the policy.
            types={documentTypes(evidence, required)}
            wanted={required.find((type) => !attached.some((item) => item.docType === type))}
            left={MOST_DOCUMENTS - attached.length}
            busy={busy === 'upload'}
            disabled={locked}
            upload={upload}
          />
        ) : (
          <p>This claim has {MOST_DOCUMENTS} documents, the most it can hold.</p>
        ))}
    </section>
  )

  return (
    <ClaimPage
      claim={claim.resource}
      history={history.resource}
      documents={documents.resource}
      policy={evidence}
      documentUrl={api.documentUrl}
      ownDocuments={draft || asked}
      above={
        <>
          <div role="status">
            {notice && (
              <div className={notice.good ? 'claim-notice' : 'claim-notice claim-notice-bad'} ref={noticeBox} tabIndex={-1}>
                <strong>{notice.title}</strong>
                <p>{notice.text}</p>
              </div>
            )}
          </div>
          {status === 'REJECTED' && (
            <a className="dash-link" href={link('claims', undefined, 'new')}>
              Start a new claim
            </a>
          )}
          {draft && (
            <p>
              This draft was last saved on {savedAt(current!)}. Your insurer sees it only after you submit it.{' '}
              <a href={link('claims', claimId, 'edit')}>Edit details</a>
            </p>
          )}
        </>
      }
      below={
        draft ? (
          <>
            <div className="dash-columns">
              {papers}
              <section className="claim-step">
                <SectionHead title="Check and submit" />
                <Async resource={policy} what="your policy’s terms" rows={2}>
                  {(terms) =>
                    attached ? (
                      <SubmitDraft
                        // A new document needs a fresh confirmation.
                        key={attached.length}
                        ready={readiness(current!, terms, attached, day)}
                        editHref={link('claims', claimId, 'edit')}
                        busy={busy === 'submit'}
                        disabled={locked}
                        onSubmit={() => move('submit')}
                      />
                    ) : (
                      <p>You can submit once your documents have loaded.</p>
                    )
                  }
                </Async>
                {problems}
                {withdraw}
              </section>
            </div>
          </>
        ) : asked ? (
          <>
            <div className="dash-columns">
              {papers}
              <section className="claim-step">
                <SectionHead title="Send your response" />
                <Respond
                  added={addedSinceRequest(dataOf(history.resource), attached).length}
                  busy={busy === 'respond'}
                  disabled={locked}
                  onSend={() => move('respond')}
                />
                {problems}
                {withdraw}
              </section>
            </div>
          </>
        ) : (
          (withdraw || problems) && (
            <section className="claim-step">
              {problems}
              {withdraw}
            </section>
          )
        )
      }
    />
  )
}

function SubmitDraft(props: {
  ready: ReturnType<typeof readiness>
  editHref: string
  busy: boolean
  disabled: boolean
  onSubmit: () => void
}) {
  const { missing, blocks, warnings } = props.ready
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  const form = useErrorFocus(error ? 1 : 0)
  if (blocks.length || missing.length) {
    return (
      <div className="dash-reason">
        <strong>Before you can submit</strong>
        <ul className="dash-bullets">
          {blocks.map((text) => (
            <li key={text}>{text}</li>
          ))}
          {missing.map((type) => (
            <li key={type}>Add the {humanise(type).toLowerCase()}.</li>
          ))}
        </ul>
        {blocks.length > 0 && (
          <a className="dash-link" href={props.editHref}>
            Edit details
          </a>
        )}
      </div>
    )
  }
  return (
    <form
      className="claim-step"
      ref={form}
      noValidate
      aria-label="Submit claim"
      onSubmit={(event) => {
        event.preventDefault()
        if (sure) props.onSubmit()
        else setError('Confirm the details before you submit.')
      }}
    >
      <p>
        Check the details and documents on this page. Submitting runs automatic checks straight away. A claim that fails one is
        closed, and you would have to start again. You can’t edit a claim after you submit it.
      </p>
      {warnings.length > 0 && (
        <div className="claim-warning">
          <strong>Check this first</strong>
          <ul className="dash-bullets">
            {warnings.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <Check
        checked={sure}
        disabled={props.disabled}
        error={error}
        onChecked={(on) => {
          setSure(on)
          setError('')
        }}
      >
        The details and documents are correct and complete.
      </Check>
      <button className="dash-button" disabled={props.disabled}>
        {props.busy ? 'Submitting…' : 'Submit claim'}
      </button>
    </form>
  )
}

function Respond(props: { added: number; busy: boolean; disabled: boolean; onSend: () => void }) {
  const [nothing, setNothing] = useState(false)
  const [error, setError] = useState('')
  const form = useErrorFocus(error ? 1 : 0)
  return (
    <form
      className="claim-step"
      ref={form}
      noValidate
      aria-label="Send your response"
      onSubmit={(event) => {
        event.preventDefault()
        if (props.added || nothing) props.onSend()
        else setError('Add a document, or confirm that you have nothing to add.')
      }}
    >
      <p>
        A response can only carry documents. If your insurer asked a question, write the answer in a document and add it under Supporting documents. Your
        claim then goes back for review, and you can’t add more unless they ask again.
      </p>
      {props.added > 0 ? (
        <p>
          <strong>{count(props.added, 'document')} added since the request.</strong>
        </p>
      ) : (
        <Check
          checked={nothing}
          disabled={props.disabled}
          error={error}
          onChecked={(on) => {
            setNothing(on)
            setError('')
          }}
        >
          I have no documents to add
        </Check>
      )}
      <button className="dash-button" disabled={props.disabled}>
        {props.busy ? 'Sending…' : 'Send response'}
      </button>
    </form>
  )
}

function Withdraw(props: { draft: boolean; busy: boolean; disabled: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const opened = useRef(false)
  const what = props.draft ? 'draft' : 'claim'
  const id = useId()
  useEffect(() => {
    if (asking) box.current?.focus()
    else if (opened.current) opener.current?.focus()
    opened.current = asking
  }, [asking])
  if (!asking) {
    return (
      <button type="button" ref={opener} className="dash-link claim-withdraw" disabled={props.disabled} onClick={() => setAsking(true)}>
        Withdraw {what}
      </button>
    )
  }
  return (
    <div className="dash-reason" role="group" aria-labelledby={id} tabIndex={-1} ref={box}>
      <strong id={id}>Withdraw this {what}?</strong>
      <p>You can’t undo this. To claim for the same care later, you would start a new claim within the filing time.</p>
      <div className="dash-actions">
        <button type="button" className="dash-button claim-danger" disabled={props.disabled} onClick={props.onConfirm}>
          {props.busy ? 'Withdrawing…' : `Yes, withdraw ${what}`}
        </button>
        <button type="button" className="dash-plain" disabled={props.busy} onClick={() => setAsking(false)}>
          Keep {what}
        </button>
      </div>
    </div>
  )
}

function Uploader(props: {
  types: string[]
  /** The next required type that is still missing. */
  wanted?: string
  left: number
  busy: boolean
  disabled: boolean
  upload: (docType: string, file: File) => Promise<string>
}) {
  const [picked, setPicked] = useState('')
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const mounted = useMounted()
  useAtRisk('The file you chose is not uploaded.', !!file)
  const type = picked || props.wanted || props.types[0]!

  async function send(event: FormEvent) {
    event.preventDefault()
    if (props.disabled) return
    if (!file) {
      setError('Choose a file first.')
      input.current?.focus()
      return
    }
    setError('')
    setDone('')
    const words = await props.upload(type, file)
    if (!mounted.current) return
    // A failed file stays chosen, so trying again takes one click.
    if (words) setError(words)
    else {
      setDone(`${file.name} added as ${humanise(type).toLowerCase()}.`)
      setFile(undefined)
      setPicked('')
      if (input.current) input.current.value = ''
    }
  }

  return (
    <form className="claim-upload" onSubmit={send} noValidate aria-label="Add a document">
      <div className="dash-pair">
        <Labelled label="Document type">
          {(ids) => (
            <select {...ids} value={type} disabled={props.busy} onChange={(event) => setPicked(event.target.value)}>
              {props.types.map((item) => (
                <option key={item} value={item}>
                  {humanise(item)}
                </option>
              ))}
            </select>
          )}
        </Labelled>
        <Labelled label="File" error={error}>
          {(ids) => (
            <input
              {...ids}
              ref={input}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              disabled={props.busy}
              onChange={(event) => {
                setFile(event.target.files?.[0])
                setError('')
                setDone('')
              }}
            />
          )}
        </Labelled>
      </div>
      <p className="dash-hint">
        PDF, JPEG or PNG, up to 10 MB each. You can add {props.left} more. A document can’t be removed once it is added.
      </p>
      <button className="dash-plain" disabled={props.disabled}>
        <Paperclip size={17} aria-hidden="true" />
        {props.busy ? 'Uploading…' : file ? `Upload ${fileSize(file.size)} file` : 'Upload document'}
      </button>
      <p role="status">{done}</p>
    </form>
  )
}
