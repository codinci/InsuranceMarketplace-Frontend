/** Rules for the steps from profile to paid cover: what to check before sending, and what to say after. */
import {
  DashboardError,
  humanise,
  limitText,
  shiftDay,
  type Payment,
  type PlanDetail,
  type PolicyDetail,
  type Profile,
  type ProfileInput,
  type Quote,
  type QuoteInput,
  type QuoteMember,
  type Relationship,
  type Sex,
} from './dashboard-data'

export type Errors = Record<string, string>

/* ---------- Memory ---------- */

export type Name = { firstName: string; lastName: string }

/**
 * What the customer has typed but not sent, kept while they move between pages. It lives in the
 * dashboard's memory only, so signing out or reloading discards it.
 */
export type Memory = {
  drafts: Map<string, Draft>
  names: Map<string, Name[]>
  /** Where the profile form goes back to, when a quote sent the customer there. */
  returnTo?: string
}
export const newMemory = (): Memory => ({ drafts: new Map(), names: new Map() })

/* ---------- Profile ---------- */

export type ProfileDraft = Omit<ProfileInput, 'sex'> & { sex: Sex | '' }

export function cleanProfile(draft: ProfileDraft): ProfileDraft {
  return {
    ...draft,
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
    nationalId: draft.nationalId.replace(/[\s-]/g, '').toUpperCase(),
    phone: draft.phone.replace(/[\s()-]/g, ''),
  }
}

const NAME_LIMIT = 100
const nameError = (value: string, which: string) =>
  value.trim() && value.trim().length <= NAME_LIMIT ? '' : `Enter a ${which} name of up to ${NAME_LIMIT} characters.`

export function birthError(value: string, day: string): string {
  if (!value) return 'Enter a date of birth.'
  return value < day && value >= '1900-01-01' ? '' : 'Enter a date of birth in the past.'
}

const PROFILE_WORDS: Errors = {
  firstName: 'Enter a first name of up to 100 characters.',
  lastName: 'Enter a last name of up to 100 characters.',
  dateOfBirth: 'Enter a date of birth in the past.',
  sex: 'Choose one.',
  nationalId: 'Enter 5 to 20 letters and digits.',
  phone: 'Enter 9 to 15 digits, with an optional + at the start.',
}

export function profileErrors(draft: ProfileDraft, day: string): Errors {
  const clean = cleanProfile(draft)
  return present({
    firstName: nameError(clean.firstName, 'first'),
    lastName: nameError(clean.lastName, 'last'),
    dateOfBirth: birthError(clean.dateOfBirth, day),
    sex: clean.sex ? '' : PROFILE_WORDS.sex,
    nationalId: /^[A-Z0-9]{5,20}$/.test(clean.nationalId) ? '' : PROFILE_WORDS.nationalId,
    phone: /^\+?[0-9]{9,15}$/.test(clean.phone) ? '' : PROFILE_WORDS.phone,
  })
}

export function profileFailure(error: DashboardError): { message: string; fields: Errors } {
  const fields: Errors = {}
  for (const { field } of error.issues) {
    if (field && Object.hasOwn(PROFILE_WORDS, field)) fields[field] = PROFILE_WORDS[field]!
  }
  if (error.code === 'VALIDATION_FAILED') {
    return { message: 'Some details were not accepted. Check them and save again.', fields }
  }
  return {
    message: error.uncertain
      ? 'We could not confirm that your profile was saved. Your answers are still here, and saving again is safe.'
      : writeMessage(error),
    fields,
  }
}

/* ---------- Quote ---------- */

export type Person = { key: number; relationship: Relationship; dateOfBirth: string; sex: Sex | ''; student: boolean }
export type Draft = {
  coverType: string
  startDate: string
  /** Module code to option code. An empty string means the customer left an optional module out. */
  modules: Record<string, string>
  principal: Person
  dependants: Person[]
}

/** The server accepts at most this many members, whatever the plan allows. */
const MOST_MEMBERS = 12
export const startWindow = (day: string) => ({ min: shiftDay(day, 1), max: shiftDay(day, 60) })

export function newDraft(plan: PlanDetail): Draft {
  const types = plan.eligibility?.coverTypes ?? []
  return {
    coverType: types.includes('INDIVIDUAL') ? 'INDIVIDUAL' : (types[0] ?? ''),
    startDate: '',
    // Only a mandatory module with a single level has an answer already.
    modules: Object.fromEntries(
      plan.modules
        .filter((module) => module.mandatory && module.options.length === 1)
        .map((module) => [module.code, module.options[0]!.code]),
    ),
    principal: { key: 0, relationship: 'PRINCIPAL', dateOfBirth: '', sex: '', student: false },
    dependants: [],
  }
}

export function draftFromQuote(quote: Quote): Draft {
  const people = quote.members.map((member, key) => ({ ...member, key }))
  const principal = people.find((person) => person.relationship === 'PRINCIPAL')
  return {
    coverType: quote.coverType,
    startDate: quote.startDate,
    modules: { ...quote.selectedModules },
    principal: principal ?? { key: 0, relationship: 'PRINCIPAL', dateOfBirth: '', sex: '', student: false },
    dependants: people.filter((person) => person.relationship !== 'PRINCIPAL'),
  }
}

/** Who else this plan has room for. */
export function roomFor(plan: PlanDetail, dependants: Person[]) {
  const rules = plan.eligibility
  const children = dependants.filter((person) => person.relationship === 'CHILD').length
  const full = dependants.length + 1 >= MOST_MEMBERS
  return {
    spouse: !full && !dependants.some((person) => person.relationship === 'SPOUSE'),
    child: !full && !!rules?.childAge && children < (rules.maxChildren ?? 0),
  }
}

/** The members in the order they are sent. Server problems point into this list. */
export function peopleOf(draft: Draft, profile: Profile | null): Person[] {
  const own = draft.principal
  // The buyer must be the main member, so a saved profile decides these two answers.
  const principal = profile
    ? { ...own, dateOfBirth: profile.dateOfBirth ?? own.dateOfBirth, sex: profile.sex ?? own.sex }
    : own
  return draft.coverType === 'FAMILY' ? [principal, ...draft.dependants] : [principal]
}

export function draftErrors(draft: Draft, plan: PlanDetail, profile: Profile | null, day: string): Errors {
  const { min, max } = startWindow(day)
  const errors: Errors = {
    coverType: draft.coverType ? '' : 'Choose who to cover.',
    startDate:
      draft.startDate >= min && draft.startDate <= max ? '' : 'Choose a start date from tomorrow up to 60 days ahead.',
  }
  for (const module of plan.modules) {
    if (module.mandatory && !draft.modules[module.code]) {
      errors[`module:${module.code}`] = `Choose a level of ${humanise(module.code).toLowerCase()} cover.`
    }
  }
  peopleOf(draft, profile).forEach((person, i) => {
    errors[`member:${i}:dateOfBirth`] = birthError(person.dateOfBirth, day)
    errors[`member:${i}:sex`] = person.sex ? '' : 'Choose one.'
  })
  if (
    draft.coverType === 'FAMILY' &&
    !draft.dependants.length &&
    plan.eligibility?.coverTypes?.includes('INDIVIDUAL')
  ) {
    errors.members = 'Add a spouse or child, or choose individual cover.'
  }
  return present(errors)
}

export function quoteInput(draft: Draft, plan: PlanDetail, profile: Profile | null): QuoteInput {
  const offered = plan.modules.filter((module) => draft.modules[module.code])
  return {
    planId: plan.id,
    coverType: draft.coverType,
    startDate: draft.startDate,
    members: peopleOf(draft, profile).map(({ relationship, sex, dateOfBirth, student }) => ({
      relationship,
      sex: sex as Sex,
      dateOfBirth,
      student: relationship === 'CHILD' && student,
    })),
    selectedModules: Object.fromEntries(offered.map((module) => [module.code, draft.modules[module.code]!])),
  }
}

const ISSUE_WORDS: Errors = {
  COVER_TYPE_NOT_OFFERED: 'This plan does not offer that type of cover.',
  PRINCIPAL_REQUIRED: 'The cover needs one main member.',
  INDIVIDUAL_COVER_HAS_DEPENDANTS: 'Individual cover is for the main member only.',
  TOO_MANY_SPOUSES: 'Only one spouse can be covered.',
  TOO_MANY_CHILDREN: 'This is more children than the plan covers.',
  STUDENT_ONLY_FOR_CHILDREN: 'Only a child can be covered as a student.',
  AGE_NOT_ELIGIBLE: 'The plan does not cover this person’s age on the start date.',
  AGE_OUTSIDE_RATING_BANDS: 'The plan has no price for one of these ages.',
  NO_TIER_TABLE_FOR_AGE: 'The plan has no price for the main member’s age.',
  TIER_OVERFLOW_NOT_PRICED: 'The plan has no price for a family of this size.',
  DATE_OF_BIRTH_AFTER_START: 'Someone’s date of birth is after the start date.',
  MANDATORY_MODULE_MISSING: 'Choose a level for every included benefit.',
  MODULE_NOT_FOUND: 'One of these benefits is no longer part of the plan.',
  OPTION_NOT_FOUND: 'One of these levels is no longer offered.',
}

export function quoteFailure(error: DashboardError): { message: string; fields: Errors } {
  const fields: Errors = {}
  const general: string[] = []
  for (const issue of error.issues) {
    const words = issue.code && Object.hasOwn(ISSUE_WORDS, issue.code) ? ISSUE_WORDS[issue.code]! : ''
    const path = issue.field?.match(/^members\[(\d+)\]\.(dateOfBirth|sex)$/)
    if (path) fields[`member:${path[1]}:${path[2]}`] = 'Check this answer.'
    else if (words && issue.memberIndex !== undefined) fields[`member:${issue.memberIndex}:dateOfBirth`] = words
    else if (words && !general.includes(words)) general.push(words)
  }
  switch (error.code) {
    case 'START_DATE_OUT_OF_RANGE':
      fields.startDate = 'Choose a start date from tomorrow up to 60 days ahead.'
      return { message: 'The insurer cannot start cover on that date.', fields }
    case 'NOT_ELIGIBLE':
    case 'MODULE_SELECTION_INVALID':
    case 'VALIDATION_FAILED':
      return {
        message: general.join(' ') || 'The insurer cannot quote for these details. Check the answers marked below.',
        fields,
      }
    case 'PLAN_NOT_FOUND':
      return { message: 'This plan is no longer on sale. Choose another plan.', fields }
  }
  return {
    message: error.uncertain
      ? 'We did not receive a quote. A quote commits you to nothing, so it is safe to ask again.'
      : writeMessage(error),
    fields,
  }
}

/** Why a quote can no longer be bought, or null while it can. */
export function quoteBlock(quote: Quote, day: string, now: Date): 'used' | 'expired' | 'started' | null {
  if (quote.status === 'USED') return 'used'
  if (quote.status !== 'OPEN' || Date.parse(quote.validUntil) <= now.getTime()) return 'expired'
  return quote.startDate <= day ? 'started' : null
}

/** The buyer's profile must match the main member the quote was priced for. */
export function principalMatches(members: QuoteMember[], profile: Profile): boolean {
  const principal = members.find((member) => member.relationship === 'PRINCIPAL')
  return principal?.dateOfBirth === profile.dateOfBirth && principal?.sex === profile.sex
}

export function memberTitles(members: { relationship: string }[]): string[] {
  const children = members.filter((member) => member.relationship === 'CHILD').length
  let child = 0
  return members.map(({ relationship }) => {
    if (relationship === 'PRINCIPAL') return 'Main member'
    if (relationship === 'CHILD' && children > 1) return `Child ${++child}`
    return humanise(relationship)
  })
}

/** Describes a level by its limit, because option codes mean little to a customer. */
export function levelText(plan: PlanDetail | undefined, moduleCode: string, optionCode: string): string {
  const option = plan?.modules
    .find((module) => module.code === moduleCode)
    ?.options.find((entry) => entry.code === optionCode)
  return limitText(option?.benefits?.limit, plan?.currency ?? 'KES') || optionCode
}

/* ---------- Purchase ---------- */

export function namesErrors(names: Name[]): Errors {
  const errors: Errors = {}
  names.forEach((name, i) => {
    errors[`name:${i}:firstName`] = nameError(name.firstName, 'first')
    errors[`name:${i}:lastName`] = nameError(name.lastName, 'last')
  })
  return present(errors)
}

const PURCHASE_WORDS: Errors = {
  PROFILE_REQUIRED: 'Save your insurance profile before buying.',
  QUOTE_NOT_OPEN: 'A policy was already bought with this quote.',
  QUOTE_EXPIRED: 'This quote has expired. Get a new one to continue.',
  START_DATE_OUT_OF_RANGE: 'The start date on this quote has passed. Get a new quote with a later date.',
  MEMBERS_DIFFER_FROM_QUOTE: 'These members no longer match the quote. Get a new quote.',
  PRINCIPAL_NOT_HOLDER: 'The main member’s date of birth and sex must match your profile.',
  DECLARATION_REQUIRED: 'Accept the terms to buy this policy.',
  PAYMENT_UNAVAILABLE: 'Payments are unavailable right now, so no policy was created. Your quote is still open. Try again shortly.',
  CONFLICT: 'This quote changed while you were buying. Check your policies before trying again.',
  VALIDATION_FAILED: 'Some names were not accepted. Check them and try again.',
}

export const purchaseMessage = (error: DashboardError) =>
  Object.hasOwn(PURCHASE_WORDS, error.code) ? PURCHASE_WORDS[error.code]! : writeMessage(error)

/* ---------- Payment ---------- */

export type Stage = 'due' | 'confirming' | 'active' | 'cancelled' | 'expired' | 'unknown'

/** Payment and policy live in different services, so a paid premium takes a moment to activate cover. */
export function payStage(policy: PolicyDetail, payment: Payment): Stage {
  if (policy.status === 'ACTIVE') return 'active'
  if (policy.status === 'CANCELLED') return 'cancelled'
  if (policy.status !== 'PENDING_PAYMENT') return 'unknown'
  if (payment.status === 'SUCCEEDED') return 'confirming'
  if (payment.status === 'EXPIRED') return 'expired'
  return payment.status === 'PENDING' || payment.status === 'FAILED' ? 'due' : 'unknown'
}

/** Refusals that settle the question of what happened to an earlier attempt with an unknown result. */
export const SETTLED = [
  'PAYMENT_ALREADY_PAID',
  'PAYMENT_EXPIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'PAYMENT_NOT_PAYABLE',
  'PAYMENT_NOT_FOUND',
]

const PAY_WORDS: Errors = {
  PAYMENT_ALREADY_PAID: 'This premium is already paid. You were not charged again.',
  PAYMENT_EXPIRED: 'This payment has expired because the policy was cancelled.',
  IDEMPOTENCY_KEY_REUSED: 'That attempt could not be used. Nothing was paid. Please try again.',
  CONFLICT: 'Something else changed this payment at the same moment. Check the status below, then try again.',
}
export const payMessage = (error: DashboardError) =>
  Object.hasOwn(PAY_WORDS, error.code) ? PAY_WORDS[error.code]! : writeMessage(error)

/** A random key for one pay attempt. crypto.randomUUID needs HTTPS, and this does not. */
export const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')

/* ---------- Shared ---------- */

/** For a change the server refused outright. */
function writeMessage(error: DashboardError): string {
  return error.status === 401
    ? 'Your sign-in was being renewed, so nothing was sent. Please try again.'
    : error.message
}

export const asError = (error: unknown) => (error instanceof DashboardError ? error : new DashboardError(500))

const present = (errors: Errors): Errors =>
  Object.fromEntries(Object.entries(errors).filter(([, message]) => message))
