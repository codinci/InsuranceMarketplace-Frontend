import { useRef, useState, type FormEvent } from 'react'
import type { User } from './auth'
import { link, type Api, type Profile, type ProfileInput, type Sex } from './dashboard-data'
import { Async, PageHead, type Resource } from './dashboard-parts'
import { Field, FormAlert, SexChoice, useErrorFocus, useMounted } from './forms'
import { useAtRisk } from './unsaved'
import { asError, cleanProfile, profileErrors, profileFailure, type Errors, type Memory, type ProfileDraft } from './journey'

export function ProfileForm(props: {
  profile: Profile | null
  /** Starting answers for a customer without a profile. */
  suggest: Partial<ProfileDraft>
  day: string
  save: Api['saveProfile']
  /** Called even after the customer has left, because the saved profile changed. */
  onSaved: (stillHere: boolean) => void
  cancelHref?: string
}) {
  const { profile, suggest, day } = props
  const [start] = useState<ProfileDraft>({
    firstName: profile?.firstName ?? suggest.firstName ?? '',
    lastName: profile?.lastName ?? suggest.lastName ?? '',
    dateOfBirth: profile?.dateOfBirth ?? suggest.dateOfBirth ?? '',
    sex: profile?.sex ?? suggest.sex ?? '',
    // The server only returns a masked ID, which must never be sent back as if it were real.
    nationalId: '',
    phone: profile?.phone ?? '',
  })
  const [draft, setDraft] = useState(start)
  const [tries, setTries] = useState(0)
  const [refused, setRefused] = useState<{ message: string; fields: Errors }>()
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const mounted = useMounted()
  const form = useErrorFocus(tries)
  const dirty = Object.entries(draft).some(([field, value]) => value !== start[field as keyof ProfileDraft])
  const saved = useAtRisk('Your insurance profile is not saved.', dirty)
  const errors: Errors = { ...refused?.fields, ...(tries ? profileErrors(draft, day) : {}) }

  const set = (field: keyof ProfileDraft) => (value: string) => {
    setDraft((current) => ({ ...current, [field]: value }))
    setRefused(undefined)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    if (Object.keys(profileErrors(draft, day)).length) {
      setTries((n) => n + 1)
      return
    }
    let done = false
    sending.current = true
    setBusy(true)
    setRefused(undefined)
    try {
      await props.save(cleanProfile(draft) as ProfileInput)
      done = true
      saved()
      props.onSaved(mounted.current)
    } catch (error) {
      setRefused(profileFailure(asError(error)))
      setTries((n) => n + 1)
    } finally {
      // After a success the form stays locked until the next page replaces it.
      if (!done) {
        sending.current = false
        setBusy(false)
      }
    }
  }

  return (
    <form className="dash-form dash-form-wide" ref={form} onSubmit={submit} noValidate aria-label="Insurance profile">
      <div className="dash-pair">
        <Field label="First name" value={draft.firstName} onValue={set('firstName')} error={errors.firstName} maxLength={100} autoComplete="given-name" />
        <Field label="Last name" value={draft.lastName} onValue={set('lastName')} error={errors.lastName} maxLength={100} autoComplete="family-name" />
      </div>
      <div className="dash-pair">
        <Field
          label="Date of birth"
          type="date"
          max={day}
          value={draft.dateOfBirth}
          onValue={set('dateOfBirth')}
          error={errors.dateOfBirth}
          autoComplete="bday"
        />
        <SexChoice
          value={draft.sex}
          onValue={(value: Sex) => set('sex')(value)}
          hint="Insurers use this to price some benefits."
          error={errors.sex}
        />
      </div>
      <div className="dash-pair">
        <Field
          label="National ID or passport number"
          value={draft.nationalId}
          onValue={set('nationalId')}
          error={errors.nationalId}
          hint={
            profile?.nationalIdMasked
              ? `The number on file ends in ${profile.nationalIdMasked.replace(/\*/g, '')}. We only store it encrypted, so enter it in full again to save any change.`
              : '5 to 20 letters and digits. It is stored encrypted.'
          }
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={30}
        />
        <Field
          label="Phone number"
          type="tel"
          value={draft.phone}
          onValue={set('phone')}
          error={errors.phone}
          hint="For example +254700000000."
          autoComplete="tel"
          maxLength={25}
        />
      </div>
      {refused && <FormAlert>{refused.message}</FormAlert>}
      <div className="dash-actions">
        <button className="dash-button" disabled={busy}>
          {busy ? 'Saving…' : 'Save profile'}
        </button>
        {props.cancelHref && (
          <a className="dash-link" href={props.cancelHref}>
            Cancel
          </a>
        )}
      </div>
    </form>
  )
}

export function ProfilePage(props: {
  user: User
  profile: Resource<Profile | null>
  day: string
  memory: Memory
  save: Api['saveProfile']
  onSaved: () => void
}) {
  const { user, memory } = props
  // Read once: the link that opened this page set it, and it must not affect a later visit.
  const [back] = useState(() => {
    const target = memory.returnTo
    memory.returnTo = undefined
    return target
  })
  const target = back ?? link('account')
  return (
    <>
      <PageHead
        title="Insurance profile"
        text="Insurers need these details to issue a policy in your name. Use fictional details in this demo."
        back={{ href: target, text: back ? 'Back to your quote' : 'Account' }}
      />
      <Async resource={props.profile} what="your profile" rows={5}>
        {(profile) => (
          <ProfileForm
            profile={profile}
            suggest={{ firstName: user.firstName, lastName: user.lastName }}
            day={props.day}
            save={props.save}
            onSaved={(stillHere) => {
              props.onSaved()
              if (stillHere) window.location.hash = target
            }}
            cancelHref={target}
          />
        )}
      </Async>
    </>
  )
}
