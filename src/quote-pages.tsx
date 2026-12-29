import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Plus, X } from 'lucide-react'
import type { User } from './auth'
import {
  formatDate,
  formatTime,
  humanise,
  insurerName,
  link,
  money,
  type Api,
  type PlanDetail,
  type Profile,
  type Quote,
  type Relationship,
} from './dashboard-data'
import { ageLimits, Async, Facts, InsurerTag, PageHead, PhotoCredits, PremiumFacts, SectionHead, Terms, useNames, type Resource } from './dashboard-parts'
import { Check, Choice, Field, FormAlert, SexChoice, useErrorFocus, useMounted } from './forms'
import { insurerTheme } from './insurer-theme'
import {
  asError,
  draftErrors,
  draftFromQuote,
  levelText,
  memberTitles,
  namesErrors,
  newDraft,
  peopleOf,
  principalMatches,
  purchaseMessage,
  quoteBlock,
  quoteFailure,
  quoteInput,
  roomFor,
  startWindow,
  type Errors,
  type Memory,
  type Name,
  type Person,
} from './journey'
import { ProfileForm } from './profile-page'
import { mark, unmark } from './unsaved'
import { replacePage } from './workspace'

/* ---------- Get a quote ---------- */

export function QuoteFormPage(props: {
  plan: Resource<PlanDetail>
  profile: Resource<Profile | null>
  day: string
  memory: Memory
  createQuote: Api['createQuote']
}) {
  const plan = props.plan.state === 'ready' ? props.plan.data : undefined
  return (
    <>
      <PageHead
        title="Get a quote"
        text={
          plan && (
            <InsurerTag code={plan.insurerCode} name={`${plan.name}, ${plan.insurerName}`} />
          )
        }
        back={plan ? { href: link('plans', plan.id), text: 'Plan details' } : { href: link('plans'), text: 'All plans' }}
      />
      <Async resource={props.plan} what="this plan" rows={5}>
        {(loaded) => (
          <Async resource={props.profile} what="your profile" rows={5}>
            {(profile) => <QuoteForm {...props} plan={loaded} profile={profile} key={loaded.id} />}
          </Async>
        )}
      </Async>
    </>
  )
}

const TYPE_NOTES: Record<string, string> = {
  INDIVIDUAL: 'Just you',
  FAMILY: 'You with a spouse, children or both',
}

function QuoteForm(props: {
  plan: PlanDetail
  profile: Profile | null
  day: string
  memory: Memory
  createQuote: Api['createQuote']
}) {
  const { plan, profile, day, memory } = props
  const [draft, setDraft] = useState(() => memory.drafts.get(plan.id) ?? newDraft(plan))
  const [tries, setTries] = useState(0)
  const [refused, setRefused] = useState<{ message: string; fields: Errors }>()
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<number>()
  const sending = useRef(false)
  const mounted = useMounted()
  const adders = useRef<HTMLDivElement>(null)
  const form = useErrorFocus(tries)
  const { min, max } = startWindow(day)
  const errors: Errors = { ...refused?.fields, ...(tries ? draftErrors(draft, plan, profile, day) : {}) }
  const people = peopleOf(draft, profile)
  const titles = memberTitles(people)
  const room = roomFor(plan, draft.dependants)
  const rules = plan.eligibility

  useEffect(() => {
    memory.drafts.set(plan.id, draft)
  }, [memory, plan.id, draft])

  function change(next: Partial<typeof draft>) {
    mark({
      key: `quote:${plan.id}`,
      text: 'You have not asked for the quote you started.',
      href: link('plans', plan.id, 'quote'),
      discard: () => void memory.drafts.delete(plan.id),
    })
    setDraft((current) => ({ ...current, ...next }))
    setRefused(undefined)
  }
  function changePerson(key: number, next: Partial<Person>) {
    if (key === draft.principal.key) change({ principal: { ...draft.principal, ...next } })
    else change({ dependants: draft.dependants.map((person) => (person.key === key ? { ...person, ...next } : person)) })
  }
  function add(relationship: Relationship) {
    const key = Math.max(draft.principal.key, ...draft.dependants.map((person) => person.key)) + 1
    setAdded(key)
    change({ dependants: [...draft.dependants, { key, relationship, dateOfBirth: '', sex: '', student: false }] })
  }
  function remove(key: number) {
    change({ dependants: draft.dependants.filter((person) => person.key !== key) })
    adders.current?.focus()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    if (Object.keys(draftErrors(draft, plan, profile, day)).length) {
      setTries((n) => n + 1)
      return
    }
    let done = false
    sending.current = true
    setBusy(true)
    setRefused(undefined)
    try {
      const quote = await props.createQuote(quoteInput(draft, plan, profile))
      done = true
      // Without the quote's address, the answers are all that leads back to it.
      if (mounted.current) {
        unmark(`quote:${plan.id}`)
        window.location.hash = link('quotes', quote.id)
      }
    } catch (error) {
      setRefused(quoteFailure(asError(error)))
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
    <>
      <div className="dash-feature">
        <form className="dash-form" ref={form} onSubmit={submit} noValidate aria-label="Quote details">
          <section>
            <SectionHead title="Cover" />
            <Choice
              legend="Who do you want to cover?"
              options={(rules?.coverTypes ?? []).map((type) => ({ value: type, label: humanise(type), note: TYPE_NOTES[type] }))}
              value={draft.coverType}
              onValue={(coverType) => change({ coverType })}
              error={errors.coverType}
            />
            <Field
              label="Cover start date"
              type="date"
              min={min}
              max={max}
              value={draft.startDate}
              onValue={(startDate) => change({ startDate })}
              hint={`From ${formatDate(min)} to ${formatDate(max)}.`}
              error={errors.startDate}
            />
          </section>

          <section>
            <SectionHead title="Members" />
            {!!rules && (
              <p>This plan accepts: {ageLimits(rules).map(([who, ages]) => `${who} ${ages}`.toLowerCase()).join('; ')}.</p>
            )}
            {plan.ageBasis === 'NEXT_BIRTHDAY' && (
              <p>This insurer goes by the age each person will turn on their next birthday after cover starts.</p>
            )}
            {people.map((person, i) => {
              const isPrincipal = person.relationship === 'PRINCIPAL'
              const birth = errors[`member:${i}:dateOfBirth`]
              return (
                <fieldset key={person.key} className="dash-person">
                  <legend>{isPrincipal ? 'Main member (you)' : titles[i]}</legend>
                  {isPrincipal && profile ? (
                    <>
                      <Facts
                        items={[
                          ['Date of birth', formatDate(profile.dateOfBirth)],
                          ['Sex', humanise(profile.sex)],
                        ]}
                      />
                      {birth && <FormAlert>{birth}</FormAlert>}
                      <p className="dash-hint">
                        From your profile, which must match the main member.{' '}
                        <a href={link('account', undefined, 'edit')} onClick={() => (memory.returnTo = link('plans', plan.id, 'quote'))}>
                          Change your profile
                        </a>
                      </p>
                    </>
                  ) : (
                    <>
                      <Field
                        label="Date of birth"
                        type="date"
                        max={day}
                        value={person.dateOfBirth}
                        onValue={(dateOfBirth) => changePerson(person.key, { dateOfBirth })}
                        error={birth}
                        autoFocus={person.key === added}
                      />
                      <SexChoice
                        value={person.sex}
                        onValue={(sex) => changePerson(person.key, { sex })}
                        error={errors[`member:${i}:sex`]}
                      />
                      {person.relationship === 'CHILD' && rules?.childAge?.maxIfStudent != null && (
                        <Check
                          checked={person.student}
                          onChecked={(student) => changePerson(person.key, { student })}
                          hint={`Students can stay on the policy until ${rules.childAge.maxIfStudent}.${
                            rules.childAge.studentEvidenceRequired ? ' The insurer may ask for proof.' : ''
                          }`}
                        >
                          Is a student
                        </Check>
                      )}
                      {!isPrincipal && (
                        <button type="button" className="dash-link" onClick={() => remove(person.key)}>
                          <X size={16} aria-hidden="true" /> Remove {titles[i]?.toLowerCase()}
                        </button>
                      )}
                    </>
                  )}
                </fieldset>
              )
            })}
            {draft.coverType === 'FAMILY' && (
              <div className="dash-actions" ref={adders} tabIndex={-1} role="group" aria-label="Add members">
                {room.spouse && (
                  <button type="button" className="dash-plain" onClick={() => add('SPOUSE')}>
                    <Plus size={17} aria-hidden="true" /> Add spouse
                  </button>
                )}
                {room.child && (
                  <button type="button" className="dash-plain" onClick={() => add('CHILD')}>
                    <Plus size={17} aria-hidden="true" /> Add child
                  </button>
                )}
                {!room.spouse && !room.child && <p>You have added everyone this plan can cover.</p>}
              </div>
            )}
            {errors.members && <FormAlert>{errors.members}</FormAlert>}
          </section>

          <section>
            <SectionHead title="Benefits" />
            {plan.modules.map((module) => {
              const name = humanise(module.code)
              if (module.mandatory && module.options.length === 1) {
                return (
                  <p key={module.code} className="dash-included">
                    <strong>{name}</strong>
                    <span>Included: {levelText(plan, module.code, module.options[0]!.code)}</span>
                  </p>
                )
              }
              const levels = module.options.map((option) => ({
                value: option.code,
                label: levelText(plan, module.code, option.code),
              }))
              return (
                <Choice
                  key={module.code}
                  legend={module.mandatory ? name : `${name} (optional)`}
                  options={module.mandatory ? levels : [{ value: '', label: 'Leave out' }, ...levels]}
                  value={draft.modules[module.code] ?? (module.mandatory ? undefined : '')}
                  onValue={(code) => change({ modules: { ...draft.modules, [module.code]: code } })}
                  error={errors[`module:${module.code}`]}
                />
              )
            })}
            <a className="dash-link" href={link('plans', plan.id)}>
              See what each benefit covers
            </a>
          </section>

          {refused && <FormAlert>{refused.message}</FormAlert>}
          <div className="dash-actions">
            <button className="dash-button" disabled={busy}>
              {busy ? 'Getting your quote…' : 'Get my quote'}
            </button>
            <p>The insurer sets the price. Asking for a quote commits you to nothing.</p>
          </div>
        </form>
        <section className="dash-choices" aria-label="Your choices so far">
          <SectionHead title="Your choices" />
          <Facts
            items={[
              ['Cover', humanise(draft.coverType) || 'Not chosen'],
              ['Starts', draft.startDate ? formatDate(draft.startDate) : 'Not chosen'],
              ['Members', titles.map((title) => title.replace('Main member', 'You')).join(', ')],
              ...plan.modules.map((module): [string, string] => {
                const only = module.mandatory && module.options.length === 1 ? module.options[0]!.code : ''
                const code = draft.modules[module.code] || only
                return [
                  humanise(module.code),
                  code ? levelText(plan, module.code, code) : module.mandatory ? 'Not chosen' : 'Left out',
                ]
              }),
            ]}
          />
        </section>
      </div>
      <PhotoCredits codes={[plan.insurerCode]} />
    </>
  )
}

/* ---------- Review and buy ---------- */

export type QuotePageProps = {
  user: User
  quote: Resource<Quote>
  plan: Resource<PlanDetail>
  profile: Resource<Profile | null>
  day: string
  memory: Memory
  api: Pick<Api, 'purchase' | 'quote' | 'saveProfile' | 'clear' | 'names'>
  /** Loads records again after something changed on the server. */
  onChanged: () => void
}

export function QuotePage(props: QuotePageProps) {
  const { day } = props
  // The plan names its insurer. Only without it, as when it is no longer on sale, does the name come from the list.
  const code = props.plan.state === 'error' && props.quote.state === 'ready' ? props.quote.data.insurerCode : ''
  const catalogue = useNames(props.api, code ? [code] : [])
  return (
    <>
      <PageHead title="Your quote" back={{ href: link('plans'), text: 'All plans' }} />
      <Async resource={props.quote} what="this quote" rows={6}>
        {(quote) => {
          const plan = props.plan.state === 'ready' ? props.plan.data : undefined
          const block = quoteBlock(quote, day, new Date())
          const change = {
            href: link('plans', quote.planId, 'quote'),
            onClick: () => void props.memory.drafts.set(quote.planId, draftFromQuote(quote)),
          }
          const titles = memberTitles(quote.members)
          return (
            <>
              <div className="dash-feature">
                <article className="dash-policy" data-insurer={insurerTheme(quote.insurerCode)}>
                  <div className="dash-photo">
                    <div className="dash-policy-top">
                      <span>{plan?.insurerName ?? insurerName(quote.insurerCode, catalogue)}</span>
                    </div>
                    <h2>{plan?.name ?? `${humanise(quote.insurerCode)} ${humanise(quote.planCode)}`}</h2>
                    <p className="dash-price">
                      <strong>{money(quote.premium.annualPremium, quote.premium.currency)}</strong> a year
                    </p>
                  </div>
                  <dl className="dash-span">
                    <div>
                      <dt>Cover starts</dt>
                      <dd>{formatDate(quote.startDate)}</dd>
                    </div>
                    <div>
                      <dt>Cover type</dt>
                      <dd>{humanise(quote.coverType)}</dd>
                    </div>
                    <div>
                      <dt>{block === 'expired' ? 'Expired' : 'Price held until'}</dt>
                      <dd>
                        <time dateTime={quote.validUntil}>{formatTime(quote.validUntil)}</time>
                      </dd>
                    </div>
                  </dl>
                  <PhotoCredits codes={[quote.insurerCode]} />
                </article>
                <div className="dash-beside">
                  <section>
                    <SectionHead title="How the price adds up" />
                    <PremiumFacts premium={quote.premium} />
                  </section>
                </div>
              </div>
              <div className="dash-columns">
                <section>
                  <SectionHead title="Members" />
                  <Facts
                    items={quote.members.map((member, i) => [
                      titles[i]!,
                      `${humanise(member.sex)}, born ${formatDate(member.dateOfBirth)}${member.student ? ', student' : ''}`,
                    ])}
                  />
                </section>
                <section>
                  <SectionHead title="Benefits chosen" />
                  <Facts
                    items={Object.entries(quote.selectedModules).map(([module, option]) => [
                      humanise(module),
                      levelText(plan, module, option),
                    ])}
                  />
                </section>
              </div>
              {block ? (
                <Blocked block={block} change={change} />
              ) : (
                <>
                  <p>
                    <a className="dash-link" {...change}>
                      Change these details
                    </a>{' '}
                    Changes need a new quote, and the price may differ.
                  </p>
                  <Buy {...props} quote={quote} change={change} />
                </>
              )}
            </>
          )
        }}
      </Async>
    </>
  )
}

type Change = { href: string; onClick: () => void }

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="dash-reason" role="status">
      <strong>{title}</strong>
      {children}
    </div>
  )
}

function Blocked({ block, change }: { block: 'used' | 'expired' | 'started'; change: Change }) {
  if (block === 'used') {
    return (
      <Panel title="You already bought a policy with this quote">
        <p>Find it in your policies, where you can pay the premium if it is still due.</p>
        <a className="dash-button" href={link('policies')}>
          Go to policies
        </a>
      </Panel>
    )
  }
  return (
    <Panel title={block === 'expired' ? 'This quote has expired' : 'The start date on this quote has passed'}>
      <p>Get a new quote to continue. Your answers are filled in for you, and the price may differ.</p>
      <a className="dash-button" {...change}>
        Get a new quote
      </a>
    </Panel>
  )
}

function Buy(props: Omit<QuotePageProps, 'quote'> & { quote: Quote; change: Change }) {
  const { quote, user, day, memory } = props
  const principal = quote.members.find((member) => member.relationship === 'PRINCIPAL')
  return (
    <Async resource={props.profile} what="your profile" rows={4}>
      {(profile) => {
        if (!profile) {
          return (
            <section>
              <SectionHead title="Add your insurance profile" />
              <p>The policy will be in your name. Your date of birth and sex must match the main member on this quote.</p>
              <ProfileForm
                profile={null}
                suggest={{
                  firstName: user.firstName,
                  lastName: user.lastName,
                  dateOfBirth: principal?.dateOfBirth,
                  sex: principal?.sex,
                }}
                day={day}
                save={props.api.saveProfile}
                onSaved={props.onChanged}
              />
            </section>
          )
        }
        if (!principalMatches(quote.members, profile)) {
          return (
            <Panel title="This quote does not match your profile">
              <p>
                It was priced for a main member who is {humanise(principal?.sex).toLowerCase()} and born{' '}
                {formatDate(principal?.dateOfBirth)}. Your profile says {humanise(profile.sex).toLowerCase()}, born{' '}
                {formatDate(profile.dateOfBirth)}. Correct your profile if it is wrong, or get a quote that uses it.
              </p>
              <div className="dash-actions">
                <a
                  className="dash-button"
                  href={link('account', undefined, 'edit')}
                  onClick={() => (memory.returnTo = link('quotes', quote.id))}
                >
                  Edit profile
                </a>
                <a className="dash-link" {...props.change}>
                  Get a new quote
                </a>
              </div>
            </Panel>
          )
        }
        // Nobody should accept terms that failed to load.
        return (
          <>
            <Async resource={props.plan} what="the plan’s terms" rows={4}>
              {(plan) => <PurchaseForm {...props} plan={plan} profile={profile} key={quote.id} />}
            </Async>
            {props.plan.state === 'error' && (
              <p>
                You need to see the terms before you can buy. If the plan is no longer on sale,{' '}
                <a href={link('plans')}>choose another plan</a>.
              </p>
            )}
          </>
        )
      }}
    </Async>
  )
}

function PurchaseForm(props: Omit<QuotePageProps, 'quote' | 'plan' | 'profile'> & {
  quote: Quote
  plan: PlanDetail
  profile: Profile
}) {
  const { quote, plan, profile, memory, api } = props
  const [names, setNames] = useState<Name[]>(
    () =>
      memory.names.get(quote.id) ??
      quote.members.map((member) =>
        member.relationship === 'PRINCIPAL'
          ? { firstName: profile.firstName, lastName: profile.lastName }
          : { firstName: '', lastName: '' },
      ),
  )
  // Declarations start unanswered on every visit.
  const [checked, setChecked] = useState(false)
  const [conditions, setConditions] = useState<string>()
  const [accepted, setAccepted] = useState(false)
  const [tries, setTries] = useState(0)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const mounted = useMounted()
  const form = useErrorFocus(tries)
  const titles = memberTitles(quote.members)

  useEffect(() => {
    memory.names.set(quote.id, names)
  }, [memory, quote.id, names])

  const missing: Errors = {
    ...namesErrors(names),
    ...(checked ? {} : { checked: 'Confirm that the names are correct.' }),
    ...(conditions ? {} : { conditions: 'Answer yes or no.' }),
    ...(accepted ? {} : { accepted: 'Accept the terms to buy this policy.' }),
  }
  const errors: Errors = tries ? missing : {}

  function rename(index: number, next: Partial<Name>) {
    mark({
      key: `names:${quote.id}`,
      text: 'You have not bought the policy you entered names for.',
      href: link('quotes', quote.id),
      discard: () => void memory.names.delete(quote.id),
    })
    setNames(names.map((name, i) => (i === index ? { ...name, ...next } : name)))
    // A confirmation covers the names as they were read.
    setChecked(false)
  }

  function forgetNames() {
    memory.names.delete(quote.id)
    unmark(`names:${quote.id}`)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    if (Object.keys(missing).length) {
      setTries((n) => n + 1)
      return
    }
    let done = false
    sending.current = true
    setBusy(true)
    setProblem('')
    try {
      const policy = await api.purchase({
        quoteId: quote.id,
        members: quote.members.map((member, i) => ({
          relationship: member.relationship,
          sex: member.sex,
          dateOfBirth: member.dateOfBirth,
          student: member.student,
          firstName: names[i]!.firstName.trim(),
          lastName: names[i]!.lastName.trim(),
        })),
        declaration: { preExistingConditions: conditions === 'yes', accepted },
      })
      done = true
      forgetNames()
      memory.drafts.delete(quote.planId)
      unmark(`quote:${quote.planId}`)
      // Replaced, so going back does not return to a quote that is already used.
      if (mounted.current) replacePage(link('policies', policy.id, 'pay'))
      else props.onChanged()
    } catch (cause) {
      const error = asError(cause)
      if (['PROFILE_REQUIRED', 'PRINCIPAL_NOT_HOLDER'].includes(error.code)) {
        // The profile changed elsewhere. Reading it again shows the step that is now missing.
        api.clear()
        props.onChanged()
        return
      }
      if (error.uncertain || ['QUOTE_NOT_OPEN', 'CONFLICT', 'QUOTE_EXPIRED'].includes(error.code)) {
        // The quote's own status says whether a policy was created.
        const latest = await api.quote(quote.id).catch(() => undefined)
        if (latest && latest.status !== 'OPEN') {
          if (latest.status === 'USED') forgetNames()
          props.onChanged()
          return
        }
        if (error.uncertain) {
          setProblem(
            latest
              ? 'We did not get a confirmation, and the quote is still open. Check your policies, then try again. One quote can only ever create one policy.'
              : 'We lost the connection and cannot tell whether your policy was created. Check your policies before trying again. One quote can only ever create one policy.',
          )
          return
        }
      }
      setProblem(purchaseMessage(error))
    } finally {
      // After a success the form stays locked until the next page replaces it.
      if (!done) {
        sending.current = false
        setBusy(false)
      }
    }
  }

  return (
    <form className="dash-form dash-form-wide" ref={form} onSubmit={submit} noValidate aria-label="Buy this policy">
      <section>
        <SectionHead title="Confirm everyone’s name" />
        <p>Enter names exactly as they appear on each person’s ID or birth certificate.</p>
        <div className="dash-people">
          {quote.members.map((member, i) => (
            <fieldset key={i} className="dash-person">
              <legend>
                {titles[i]}, born {formatDate(member.dateOfBirth)}
              </legend>
              <div className="dash-pair">
                <Field
                  label="First name"
                  value={names[i]!.firstName}
                  onValue={(firstName) => rename(i, { firstName })}
                  error={errors[`name:${i}:firstName`]}
                  maxLength={100}
                  autoComplete="off"
                />
                <Field
                  label="Last name"
                  value={names[i]!.lastName}
                  onValue={(lastName) => rename(i, { lastName })}
                  error={errors[`name:${i}:lastName`]}
                  maxLength={100}
                  autoComplete="off"
                />
              </div>
            </fieldset>
          ))}
        </div>
        <Check checked={checked} onChecked={setChecked} error={errors.checked}>
          I have checked that {names.length > 1 ? 'these names are' : 'this name is'} correct
        </Check>
      </section>

      <Terms {...plan} />

      <section>
        <SectionHead title="Your declaration" />
        <Choice
          legend={
            names.length > 1
              ? 'Does anyone on this policy have a medical condition that started before today?'
              : 'Do you have a medical condition that started before today?'
          }
          options={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
          value={conditions}
          onValue={setConditions}
          hint="Your answer does not change this price. Waiting periods apply as listed above."
          error={errors.conditions}
        />
        <Check checked={accepted} onChecked={setAccepted} error={errors.accepted}>
          I accept the plan’s terms, including the waiting periods and what is not covered
        </Check>
      </section>

      {problem && (
        <FormAlert>
          <p>{problem}</p>
          <a className="dash-link" href={link('policies')} onClick={props.onChanged}>
            Check your policies
          </a>
        </FormAlert>
      )}
      <div className="dash-actions">
        <button className="dash-button" disabled={busy}>
          {busy ? 'Creating your policy…' : 'Buy policy'}
        </button>
        <p>
          You pay {money(quote.premium.annualPremium, quote.premium.currency)} on the next page. Cover needs that payment.
        </p>
      </div>
    </form>
  )
}
