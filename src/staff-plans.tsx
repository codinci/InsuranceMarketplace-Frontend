import { useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { CircleAlert, CircleCheck, Upload } from 'lucide-react'
import { formatDate, type Insurer } from './dashboard-data'
import { ConfirmDialog } from './confirm-dialog'
import { Async, Empty, Facts, PageHead, Pill, SectionHead } from './dashboard-parts'
import { useAtRisk } from './unsaved'
import type { User } from './auth'
import {
  asStaffError,
  isPlatformAdmin,
  planStatusLabel,
  readPlan,
  staffLink,
  type AdminPlan,
  type PlanFile,
  type PlanProblem,
  type StaffApi,
} from './staff-data'
import {
  NoteBox,
  Pager,
  RefreshButton,
  SelectField,
  StaleNotice,
  useLive,
  useOnce,
  usePageInRange,
  type Live,
  type Note,
} from './staff-parts'

const STATUSES = [
  { value: '', label: 'All versions' },
  { value: 'DRAFT', label: 'Drafts' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'RETIRED', label: 'Retired' },
]

const insurerOptions = (insurers: Insurer[]) => insurers.map(({ id, name, code }) => ({ value: id, label: `${name} (${code})` }))

/** A platform admin names an insurer. Everyone else works for the one in their account. */
export function InsurerSelect(props: {
  insurers: Live<Insurer[]>
  value: string
  onValue: (id: string) => void
  all?: boolean
  error?: string
  disabled?: boolean
}) {
  return (
    <Async resource={props.insurers.resource} what="the insurers" rows={1}>
      {(items) => (
        <SelectField
          label="Insurer"
          value={props.value}
          options={[...(props.all ? [{ value: '', label: 'All insurers' }] : []), ...insurerOptions(items)]}
          placeholder={props.all ? undefined : 'Choose an insurer'}
          onValue={props.onValue}
          error={props.error}
          disabled={props.disabled}
        />
      )}
    </Async>
  )
}

/* ---------- Versions ---------- */

type Change = { kind: 'publish' | 'retire'; plan: AdminPlan }

export function AdminPlansPage({ api, user, insurers }: { api: StaffApi; user: User; insurers: Live<Insurer[]> }) {
  const [status, setStatus] = useState('')
  const [insurerId, setInsurerId] = useState('')
  const [page, setPage] = useState(0)
  const [note, setNote] = useState<Note>()
  const [asking, ask] = useState<Change>()
  const { busy, run } = useOnce()
  const platform = isPlatformAdmin(user)
  // The server scopes an insurer admin by their token, so no insurer is named for them.
  const live = useLive(`plans:${status}:${insurerId}:${page}`, (signal) =>
    api.plans({ status: status || undefined, insurerId: (platform && insurerId) || undefined }, page, signal),
  )
  usePageInRange(live.resource, page, setPage)
  const names = insurers.resource.state === 'ready' ? insurers.resource.data : []

  const apply = ({ kind, plan }: Change) =>
    run(async () => {
      const name = `${plan.name}, version ${plan.version}`
      setNote(undefined)
      let result: Note
      try {
        await api[kind](plan.id)
        result = { tone: 'good', text: kind === 'publish' ? `${name} is published.` : `${name} is retired. Existing policies are unchanged.` }
      } catch (cause) {
        const error = asStaffError(cause)
        result = {
          tone: 'bad',
          text: error.uncertain
            ? `We could not confirm the change to ${name}. Check its status in the list before you try again.`
            : error.message,
        }
      }
      await live.refresh()
      setNote(result)
      ask(undefined)
    })

  return (
    <>
      <PageHead title="Plans" text="Each plan version starts as a draft. Once published it cannot be edited.">
        <a className="dash-button" href="#/plans/import">
          <Upload size={18} aria-hidden="true" /> Import a plan
        </a>
      </PageHead>
      <NoteBox note={note} />
      <div className="staff-tools">
        <SelectField
          label="Show"
          value={status}
          options={STATUSES}
          onValue={(value) => {
            setStatus(value)
            setPage(0)
          }}
        />
        {platform && (
          <InsurerSelect
            insurers={insurers}
            value={insurerId}
            onValue={(value) => {
              setInsurerId(value)
              setPage(0)
            }}
            all
          />
        )}
        <RefreshButton live={live} />
      </div>
      <StaleNotice live={live} />
      <Async resource={live.resource} what="the plans" rows={5}>
        {(data) =>
          data.content.length ? (
            <>
              <ul className="staff-plans">
                {data.content.map((plan) => (
                  <li key={plan.id}>
                    <div>
                      <strong>{plan.name}</strong>
                      <span>
                        Version {plan.version} · {plan.code}
                        {platform && ` · ${names.find((insurer) => insurer.id === plan.insurerId)?.name ?? 'Unlisted insurer'}`}
                      </span>
                      <span>{saleText(plan)}</span>
                    </div>
                    <Pill label={planStatusLabel(plan.status)} />
                    {(plan.status === 'DRAFT' || plan.status === 'PUBLISHED') && (
                      <button
                        type="button"
                        className="dash-plain"
                        disabled={busy || live.busy || !!live.stale}
                        aria-label={`${plan.status === 'DRAFT' ? 'Publish' : 'Retire'} ${plan.name}, version ${plan.version}`}
                        onClick={() => ask({ kind: plan.status === 'DRAFT' ? 'publish' : 'retire', plan })}
                      >
                        {plan.status === 'DRAFT' ? 'Publish' : 'Retire'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <Pager data={data} what="version" busy={live.busy} onPage={setPage} />
            </>
          ) : (
            <Empty title="No plan versions">
              {status || insurerId ? 'Nothing matches these filters.' : 'Import a plan document to create the first draft.'}
            </Empty>
          )
        }
      </Async>
      {asking && (
        <ConfirmDialog
          title={`${asking.kind === 'publish' ? 'Publish' : 'Retire'} ${asking.plan.name}, version ${asking.plan.version}?`}
          action={asking.kind === 'publish' ? 'Publish version' : 'Retire version'}
          busy={busy}
          onConfirm={() => apply(asking)}
          onClose={() => ask(undefined)}
        >
          {asking.kind === 'publish' ? (
            <p>
              Customers can buy it during its sale period ({saleText(asking.plan).toLowerCase()}). The version can no longer be
              edited, and an older published version of this plan is retired at the same time.
            </p>
          ) : (
            <p>
              Customers can no longer buy this plan, and a retired version cannot be published again. Policies already bought keep
              their terms.
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  )
}

function saleText({ saleFrom, saleTo }: AdminPlan): string {
  if (!saleFrom) return saleTo ? `On sale until ${formatDate(saleTo)}` : 'No sale dates'
  return saleTo ? `On sale ${formatDate(saleFrom)} to ${formatDate(saleTo)}` : `On sale from ${formatDate(saleFrom)}`
}

/* ---------- Import ---------- */

export function ImportPlanPage({ api, user, insurers }: { api: StaffApi; user: User; insurers: Live<Insurer[]> }) {
  const platform = isPlatformAdmin(user)
  const [chosen, setChosen] = useState('')
  const insurerId = platform ? chosen : (user.insurerId ?? '')
  const [file, setFile] = useState<PlanFile>()
  const [errors, setErrors] = useState<{ insurer?: string; file?: string }>({})
  const [problems, setProblems] = useState<PlanProblem[]>([])
  const [valid, setValid] = useState(false)
  const [asking, ask] = useState(false)
  const [note, setNote] = useState<Note>()
  const [picker, setPicker] = useState(0)
  const picks = useRef(0)
  useAtRisk('The plan document is not imported.', !!file)
  const { busy, run } = useOnce()

  /** A check only counts for the file and insurer it was made with. */
  function reset() {
    setValid(false)
    setProblems([])
    setNote(undefined)
    setErrors({})
  }

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0]
    const mine = ++picks.current
    reset()
    setFile(undefined)
    if (!picked) return
    const read = await picked.text().then(
      (content) => readPlan(picked.name, content),
      () => 'This file could not be read. Choose it again.',
    )
    if (mine !== picks.current) return
    if (typeof read === 'string') setErrors({ file: read })
    else setFile(read)
  }

  function refused(cause: unknown, saving: boolean) {
    const error = asStaffError(cause)
    setProblems(error.problems)
    setNote({
      tone: 'bad',
      text: !error.uncertain
        ? error.message
        : saving
          ? 'We could not confirm whether the draft was saved. Check the drafts under Plans before you import it again.'
          : 'We could not check the document. Nothing was saved. Try again.',
    })
  }

  function check(event: FormEvent) {
    event.preventDefault()
    if (!file || !insurerId) {
      setErrors({
        insurer: insurerId ? undefined : 'Choose an insurer.',
        file: file ? undefined : (errors.file ?? 'Choose a plan document.'),
      })
      return
    }
    void run(async () => {
      reset()
      try {
        await api.importPlan(insurerId, file.text, true)
        setValid(true)
        setNote({ tone: 'good', text: 'The document is valid. Nothing has been saved yet.' })
      } catch (cause) {
        refused(cause, false)
      }
    })
  }

  const save = () =>
    run(async () => {
      if (!file) return
      setNote(undefined)
      try {
        const { outcome, plan } = await api.importPlan(insurerId, file.text, false)
        const name = plan ? `${plan.name}, version ${plan.version}` : 'The plan'
        setNote({
          tone: 'good',
          text: `${name} ${outcome === 'REPLACED' ? 'replaced the earlier draft' : 'was saved as a draft'}. Publish it from Plans when it is ready.`,
        })
        setFile(undefined)
        setPicker((n) => n + 1)
      } catch (cause) {
        refused(cause, true)
      }
      // Saving again always starts with a new check.
      setValid(false)
      ask(false)
    })

  return (
    <>
      <PageHead
        title="Import a plan"
        text="Choose a plan document, check it, then save it as a draft."
        back={{ href: staffLink('plans'), text: 'Plans' }}
      />
      <NoteBox note={note} />
      <form className="dash-form" onSubmit={check} noValidate>
        {platform && (
          <InsurerSelect
            insurers={insurers}
            value={chosen}
            onValue={(value) => {
              setChosen(value)
              reset()
            }}
            error={errors.insurer}
            disabled={busy}
          />
        )}
        <FileField key={picker} error={errors.file} disabled={busy} onChange={pick} />
        {file && (
          <section>
            <SectionHead title="In this document" />
            <Facts
              items={[
                ['File', file.name],
                ['Insurer code', file.insurerCode || 'Not found'],
                ['Plan', [file.planName, file.planCode && `(${file.planCode})`].filter(Boolean).join(' ') || 'Not found'],
                ['Version', file.version || 'Not found'],
              ]}
            />
          </section>
        )}
        {problems.length > 0 && (
          <section>
            <SectionHead title="Problems to fix" />
            <ul className="staff-problems">
              {problems.map((problem, i) => (
                <li key={i}>
                  <code>{problem.path || '/'}</code>
                  <span>{problem.message}</span>
                  <small>{problem.code}</small>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="dash-actions">
          {valid ? (
            <button type="button" className="dash-button" disabled={busy} onClick={() => ask(true)}>
              <CircleCheck size={18} aria-hidden="true" /> Save as draft
            </button>
          ) : (
            <button type="submit" className="dash-button" disabled={busy}>
              {busy ? 'Checking…' : 'Check document'}
            </button>
          )}
        </div>
      </form>
      {asking && file && (
        <ConfirmDialog title="Save this draft?" action="Save draft" busy={busy} onConfirm={save} onClose={() => ask(false)}>
          <p>
            {file.planName || 'This plan'}, version {file.version || 'unknown'}, is saved for {file.insurerCode || 'the insurer'}. If a
            draft of the same version exists, this replaces it. Customers cannot see a draft.
          </p>
        </ConfirmDialog>
      )}
    </>
  )
}

function FileField(props: { error?: string; disabled: boolean; onChange: (event: ChangeEvent<HTMLInputElement>) => void }) {
  const id = useId()
  return (
    <div className="dash-field staff-file">
      <label htmlFor={id}>Plan document</label>
      <input
        id={id}
        type="file"
        accept=".json,application/json"
        disabled={props.disabled}
        aria-required="true"
        aria-invalid={props.error ? true : undefined}
        aria-describedby={`${id}-hint${props.error ? ` ${id}-error` : ''}`}
        onChange={props.onChange}
      />
      <span className="dash-hint" id={`${id}-hint`}>
        A JSON file of up to 256 KB.
      </span>
      {props.error && (
        <span className="dash-field-error" id={`${id}-error`} role="alert">
          <CircleAlert size={15} aria-hidden="true" /> {props.error}
        </span>
      )}
    </div>
  )
}
