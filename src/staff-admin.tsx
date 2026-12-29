import { useState, type FormEvent } from 'react'
import type { Insurer } from './dashboard-data'
import { ConfirmDialog } from './confirm-dialog'
import { Async, Empty, Facts, PageHead, SectionHead } from './dashboard-parts'
import { Check, Choice, Field, useErrorFocus } from './forms'
import { useAtRisk } from './unsaved'
import type { User } from './auth'
import { asStaffError, isPlatformAdmin, staffErrors, type StaffApi, type StaffInput, type StaffRole } from './staff-data'
import { NoteBox, RefreshButton, StaleNotice, useOnce, type Live, type Note } from './staff-parts'
import { InsurerSelect } from './staff-plans'

/* ---------- Insurers ---------- */

export function InsurersPage({ api, insurers }: { api: StaffApi; insurers: Live<Insurer[]> }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [tries, setTries] = useState(0)
  const [asking, ask] = useState(false)
  const [note, setNote] = useState<Note>()
  const { busy, run } = useOnce()
  const form = useErrorFocus(tries)
  const input = { code: code.trim(), name: name.trim() }
  useAtRisk('The new insurer is not added.', !!(code || name))

  function submit(event: FormEvent) {
    event.preventDefault()
    const found: Record<string, string> = {}
    if (!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(input.code)) {
      found.code = 'Use up to 40 capital letters, digits, hyphens or underscores, starting with a letter or digit.'
    }
    if (!input.name || input.name.length > 120) found.name = 'Enter a name of up to 120 characters.'
    setErrors(found)
    if (Object.keys(found).length) setTries((n) => n + 1)
    else ask(true)
  }

  const create = () =>
    run(async () => {
      setNote(undefined)
      let result: Note
      try {
        await api.createInsurer(input)
        result = { tone: 'good', text: `${input.name} was added. Create its first admin under Team.` }
        setCode('')
        setName('')
      } catch (cause) {
        const error = asStaffError(cause)
        result = {
          tone: 'bad',
          text: error.uncertain
            ? `We could not confirm whether ${input.name} was added. Look for ${input.code} in the list before you try again.`
            : error.message,
        }
      }
      await insurers.refresh()
      setNote(result)
      ask(false)
    })

  return (
    <>
      <PageHead title="Insurers" text="Insurers that can sell plans on the marketplace." />
      <NoteBox note={note} />
      <StaleNotice live={insurers} />
      <div className="dash-columns">
        <section>
          <SectionHead title="Active insurers" />
          <Async resource={insurers.resource} what="the insurers" rows={3}>
            {(items) =>
              items.length ? (
                <Facts items={items.map((insurer) => [insurer.name, insurer.code])} />
              ) : (
                <Empty title="No insurers yet">Add the first one to start importing plans.</Empty>
              )
            }
          </Async>
          <div className="dash-refresh staff-below">
            <RefreshButton live={insurers} />
          </div>
        </section>
        <section>
          <SectionHead title="Add an insurer" />
          <form className="dash-form" ref={form} onSubmit={submit} noValidate>
            <Field label="Name" value={name} onValue={setName} maxLength={120} autoComplete="off" error={errors.name} />
            <Field
              label="Code"
              value={code}
              onValue={(value) => setCode(value.toUpperCase())}
              maxLength={40}
              autoComplete="off"
              hint="Plan documents must use this code. It cannot be changed here later."
              error={errors.code}
            />
            <div className="dash-actions">
              <button type="submit" className="dash-button" disabled={busy}>
                Add insurer
              </button>
            </div>
          </form>
        </section>
      </div>
      {asking && (
        <ConfirmDialog title={`Add ${input.name}?`} action="Add insurer" busy={busy} onConfirm={create} onClose={() => ask(false)}>
          <p>
            It appears in the marketplace with the code {input.code}. This app cannot rename or remove an insurer afterwards.
          </p>
        </ConfirmDialog>
      )}
    </>
  )
}

/* ---------- Team ---------- */

type Draft = { firstName: string; lastName: string; email: string; password: string; role: string }
const BLANK: Draft = { firstName: '', lastName: '', email: '', password: '', role: '' }
const PLATFORM = 'PLATFORM'

export function TeamPage({ api, user, insurers, insurerName }: { api: StaffApi; user: User; insurers: Live<Insurer[]>; insurerName: string }) {
  const platform = isPlatformAdmin(user)
  const [draft, setDraft] = useState(BLANK)
  const [chosen, setChosen] = useState('')
  const [visible, show] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [tries, setTries] = useState(0)
  const [asking, ask] = useState<StaffInput>()
  const [note, setNote] = useState<Note>()
  const { busy, run } = useOnce()
  const form = useErrorFocus(tries)
  useAtRisk('The new account is not created.', Object.values(draft).some(Boolean))
  const set = (field: keyof Draft) => (value: string) => setDraft((old) => ({ ...old, [field]: value }))

  const forPlatform = platform && draft.role === PLATFORM
  const insurerId = platform ? (forPlatform ? null : chosen || null) : user.insurerId
  const scope =
    asking?.insurerId == null
      ? 'every insurer'
      : platform
        ? insurers.resource.state === 'ready'
          ? (insurers.resource.data.find((insurer) => insurer.id === asking.insurerId)?.name ?? 'the chosen insurer')
          : 'the chosen insurer'
        : insurerName

  function submit(event: FormEvent) {
    event.preventDefault()
    const role = forPlatform ? 'ADMIN' : draft.role
    const input = {
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim(),
      email: draft.email.trim(),
      password: draft.password,
      role: role as StaffRole,
      insurerId,
    }
    // Only the platform role may leave the insurer out, so an insurer role cannot widen by mistake.
    const found = staffErrors(input, forPlatform)
    setErrors(found)
    if (Object.keys(found).length) setTries((n) => n + 1)
    else ask(input)
  }

  const create = () =>
    run(async () => {
      if (!asking) return
      setNote(undefined)
      try {
        await api.createStaff(asking)
        setDraft(BLANK)
        show(false)
        setErrors({})
        setNote({
          tone: 'good',
          text: `The account for ${asking.firstName} ${asking.lastName} is ready. Share the password with them privately.`,
        })
      } catch (cause) {
        const error = asStaffError(cause)
        if (error.code === 'EMAIL_TAKEN') setErrors({ email: error.message })
        if (error.code === 'VALIDATION_FAILED') {
          setErrors(
            Object.fromEntries(
              error.issues.flatMap(({ field }) => (field && (field in BLANK || field === 'insurerId') ? [[field, 'Check this answer.']] : [])),
            ),
          )
        }
        setNote({
          tone: 'bad',
          text: error.uncertain
            ? 'We could not confirm whether the account was created. Ask the person to sign in with these details before you try again.'
            : error.message,
        })
      }
      ask(undefined)
    })

  return (
    <>
      <PageHead
        title="Team"
        text={platform ? 'Create accounts for insurers’ staff and for platform admins.' : `Create staff accounts for ${insurerName}.`}
      />
      <NoteBox note={note} />
      <form className="dash-form dash-form-wide" ref={form} onSubmit={submit} noValidate autoComplete="off">
        <Choice
          legend="Role"
          options={[
            { value: 'ADJUSTER', label: 'Adjuster', note: 'Reviews claims' },
            { value: 'ADMIN', label: platform ? 'Insurer admin' : 'Admin', note: 'Claims, plans, team and payment recovery' },
            ...(platform ? [{ value: PLATFORM, label: 'Platform admin', note: 'Every insurer' }] : []),
          ]}
          value={draft.role}
          onValue={set('role')}
          error={errors.role}
        />
        {platform && !forPlatform && (
          <InsurerSelect insurers={insurers} value={chosen} onValue={setChosen} error={errors.insurerId} />
        )}
        <div className="dash-pair">
          <Field label="First name" value={draft.firstName} onValue={set('firstName')} maxLength={100} autoComplete="off" error={errors.firstName} />
          <Field label="Last name" value={draft.lastName} onValue={set('lastName')} maxLength={100} autoComplete="off" error={errors.lastName} />
        </div>
        <div className="dash-pair">
          <Field label="Work email" type="email" value={draft.email} onValue={set('email')} maxLength={254} autoComplete="off" error={errors.email} />
          <Field
            label="First password"
            type={visible ? 'text' : 'password'}
            value={draft.password}
            onValue={set('password')}
            maxLength={72}
            autoComplete="new-password"
            hint="Use 12 to 72 characters. You need to share it with the person yourself."
            error={errors.password}
          />
        </div>
        <Check checked={visible} onChecked={show}>
          Show password
        </Check>
        <div className="dash-actions">
          <button type="submit" className="dash-button" disabled={busy}>
            Create account
          </button>
        </div>
      </form>
      <p>Accounts cannot be listed, changed or removed here yet.</p>
      {asking && (
        <ConfirmDialog
          title={`Create an account for ${asking.firstName} ${asking.lastName}?`}
          action="Create account"
          busy={busy}
          onConfirm={create}
          onClose={() => ask(undefined)}
        >
          <p>
            {asking.email} becomes {asking.role === 'ADJUSTER' ? 'an adjuster' : 'an admin'} for {scope}. Check the address, because
            this account cannot be removed here.
          </p>
        </ConfirmDialog>
      )}
    </>
  )
}
