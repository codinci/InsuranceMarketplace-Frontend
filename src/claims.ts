/** Rules for filing a claim: what a policy lets a member claim, what to check before sending, and what to say after. */
import {
  copayText,
  DashboardError,
  formatDate,
  humanise,
  limitText,
  money,
  shiftDay,
  type Api,
  type Benefit,
  type Claim,
  type ClaimDetails,
  type ClaimDocument,
  type ClaimInput,
  type ClaimPolicy,
  type StatusChange,
  type WaitingRule,
} from './dashboard-data'
import { asError, type Errors } from './journey'

/* ---------- Memory ---------- */

export type ClaimForm = {
  policyId: string
  memberId: string
  /** Module and benefit codes together, because two modules may use the same benefit code. */
  benefit: string
  cause: '' | 'ACCIDENT' | 'ILLNESS'
  surgical: '' | 'YES' | 'NO'
  tags: string[]
  incidentDate: string
  providerName: string
  description: string
  amount: string
}

/** One unfinished form, and what is known about its draft on the server. */
export type Entry = {
  form: ClaimForm
  /** The draft this form saves to, once there is one. */
  id?: string
  /** Details sent for a new draft whose result is unknown. */
  sent?: ClaimInput
  /** The save in progress, so that leaving and coming back cannot start a second one beside it. */
  pending?: Promise<Claim>
}
/** Typed answers, kept in memory only. Signing out or reloading discards them. */
export type ClaimMemory = Map<string, Entry>
export const newClaimMemory = (): ClaimMemory => new Map()

export const emptyForm = (policyId = ''): ClaimForm => ({
  policyId,
  memberId: '',
  benefit: '',
  cause: '',
  surgical: '',
  tags: [],
  incidentDate: '',
  providerName: '',
  description: '',
  amount: '',
})

export const formFromClaim = (claim: Claim): ClaimForm => ({
  policyId: claim.policyId,
  memberId: claim.memberId,
  benefit: benefitKey(claim.moduleCode, claim.benefitCode),
  cause: claim.cause === 'ACCIDENT' || claim.cause === 'ILLNESS' ? claim.cause : '',
  surgical: claim.surgical == null ? '' : claim.surgical ? 'YES' : 'NO',
  tags: claim.conditionTags ?? [],
  incidentDate: claim.incidentDate ?? '',
  providerName: claim.providerName ?? '',
  description: claim.description ?? '',
  amount: claim.amountClaimed == null ? '' : String(claim.amountClaimed),
})

/* ---------- What a policy lets a member claim ---------- */

type Cover = Pick<ClaimPolicy, 'status' | 'coverStart' | 'coverEnd' | 'cancelEffectiveDate'> & {
  filingDeadlineDays?: number | null
}
export const coverOf = (policy: ClaimPolicy): Cover => ({
  ...policy,
  filingDeadlineDays: policy.termsSnapshot?.filingDeadlineDays,
})

/** The last covered day. A cancelled policy still covers what happened before the cancellation took effect. */
function lastDay(cover: Cover): string | null {
  if (cover.status === 'ACTIVE' || cover.status === 'EXPIRED') return cover.coverEnd
  if (cover.status === 'CANCELLED' && cover.cancelEffectiveDate) return shiftDay(cover.cancelEffectiveDate, -1)
  return null
}

/** The incident dates that can still be claimed today, or null when there are none. */
export function claimWindow(cover: Cover, day: string): { min: string; max: string } | null {
  const last = lastDay(cover)
  if (!cover.coverStart || !last) return null
  const oldest = cover.filingDeadlineDays == null ? cover.coverStart : shiftDay(day, -cover.filingDeadlineDays)
  const min = oldest > cover.coverStart ? oldest : cover.coverStart
  const max = last < day ? last : day
  return min <= max ? { min, max } : null
}

export function whyNoClaim(cover: Cover, day: string): string {
  const last = lastDay(cover)
  if (cover.status === 'PENDING_PAYMENT') return 'The premium is not paid yet.'
  if (!cover.coverStart || !last) return 'Its cover details are not available.'
  if (last < cover.coverStart) return 'It was cancelled before cover started.'
  if (cover.coverStart > day) return `Cover starts on ${formatDate(cover.coverStart)}.`
  return `Cover ended on ${formatDate(last)} and the time to file a claim has passed.`
}

export const benefitKey = (moduleCode: string, benefitCode: string) => `${moduleCode}/${benefitCode}`

export type Claimable = { key: string; label: string; benefit: Benefit }

/** The benefits a member can pick, by module. A heading that only groups other benefits is left out. */
export function claimables(policy: ClaimPolicy): { module: string; items: Claimable[] }[] {
  return (policy.termsSnapshot?.modules ?? []).flatMap((module) => {
    const items: Claimable[] = []
    const walk = (benefit: Benefit, parents: string[]) => {
      const names = [...parents, humanise(benefit.code)]
      if (!benefit.children?.length || benefit.requiredDocuments?.length) {
        items.push({
          key: benefitKey(module.module, benefit.code),
          // The module already names the root.
          label: (names.length > 1 ? names.slice(1) : names).join(': '),
          benefit,
        })
      }
      for (const child of benefit.children ?? []) walk(child, names)
    }
    if (module.benefits) walk(module.benefits, [])
    return items.length ? [{ module: module.module, items }] : []
  })
}

/** The benefits from the module's root down to the one named, as the server's checks walk them. */
function benefitPath(policy: ClaimPolicy, key: string): Benefit[] {
  const search = (benefit: Benefit, module: string): Benefit[] => {
    if (benefitKey(module, benefit.code) === key) return [benefit]
    for (const child of benefit.children ?? []) {
      const found = search(child, module)
      if (found.length) return [benefit, ...found]
    }
    return []
  }
  for (const module of policy.termsSnapshot?.modules ?? []) {
    const found = module.benefits ? search(module.benefits, module.module) : []
    if (found.length) return found
  }
  return []
}

/** The limits and co-payment on a benefit and on the benefits it belongs to. */
export function benefitNotes(policy: ClaimPolicy, key: string): string[] {
  const currency = policy.termsSnapshot?.currency ?? 'KES'
  const path = benefitPath(policy, key)
  const own = path.at(-1)
  if (!own) return []
  const limits = [...path].reverse().flatMap((benefit) => {
    const text = limitText(benefit.limit, currency)
    return text ? [benefit === own ? `Limit: ${text}.` : `${humanise(benefit.code)} limit: ${text}.`] : []
  })
  // LimitEvaluator uses the deepest non-null co-payment along the benefit path.
  const copay = copayText([...path].reverse().find((benefit) => benefit.copay)?.copay ?? null, currency)
  const documents = own.requiredDocuments ?? []
  return [
    ...limits,
    ...(path.some((benefit) => benefit.preAuthRequired) ? ['The policy lists a prior approval requirement.'] : []),
    ...(copay ? [`${copay}.`] : []),
    ...(documents.length ? [`You need to add: ${documents.map((code) => humanise(code).toLowerCase()).join(', ')}.`] : []),
  ]
}

export const requiredFor = (policy: ClaimPolicy | undefined, claim: Pick<Claim, 'moduleCode' | 'benefitCode'>) =>
  (policy && benefitPath(policy, benefitKey(claim.moduleCode, claim.benefitCode)).at(-1)?.requiredDocuments) || []

/** For anything the policy does not name. */
export const OTHER_DOCUMENT = 'SUPPORTING_DOCUMENT'

/** Document types to offer: those this claim needs, then any other the policy uses. */
export function documentTypes(policy: ClaimPolicy | undefined, required: string[]): string[] {
  const named: string[] = []
  const walk = (benefit: Benefit) => {
    named.push(...(benefit.requiredDocuments ?? []))
    benefit.children?.forEach(walk)
  }
  for (const module of policy?.termsSnapshot?.modules ?? []) if (module.benefits) walk(module.benefits)
  return [...new Set([...required, ...named.sort(), OTHER_DOCUMENT])]
}

/** The conditions that change a waiting period under this policy. */
export const conditionTags = (policy: ClaimPolicy): string[] => [
  ...new Set((policy.termsSnapshot?.waitingRules ?? []).flatMap((rule) => rule.conditionTags ?? [])),
]
const TAG_WORDS: Record<string, string> = {
  PRE_EXISTING: 'A condition the member had before cover started',
  CHRONIC: 'A long-term (chronic) condition',
  ACUTE_ABDOMEN: 'A sudden, severe abdominal condition',
}
export const tagLabel = (tag: string) => TAG_WORDS[tag] ?? humanise(tag)

/** The waiting rule that applies. Highest precedence wins, then the longest wait, as on the server. */
export function waitingRule(
  policy: ClaimPolicy,
  claim: Pick<Claim, 'moduleCode' | 'benefitCode' | 'cause' | 'surgical' | 'conditionTags'>,
): WaitingRule | undefined {
  const path = benefitPath(policy, benefitKey(claim.moduleCode, claim.benefitCode)).map((benefit) => benefit.code)
  const anyOf = (wanted: string[] | null | undefined, actual: string[]) =>
    !wanted?.length || wanted.some((entry) => actual.includes(entry))
  return (policy.termsSnapshot?.waitingRules ?? [])
    .filter(
      (rule) =>
        (rule.cause == null || rule.cause === claim.cause) &&
        (rule.surgical == null || rule.surgical === !!claim.surgical) &&
        anyOf(rule.conditionTags, claim.conditionTags ?? []) &&
        anyOf(rule.benefits, path),
    )
    .sort((a, b) => (b.precedence ?? 0) - (a.precedence ?? 0) || b.days - a.days)[0]
}

/* ---------- The form ---------- */

const amountOf = (text: string) => text.replace(/[\s,]/g, '')

export function claimErrors(form: ClaimForm, policy: ClaimPolicy | undefined, day: string): Errors {
  const window = policy && claimWindow(coverOf(policy), day)
  const amount = amountOf(form.amount)
  const provider = form.providerName.trim()
  const description = form.description.trim()
  const errors: Errors = {
    policyId: policy ? '' : 'Choose a policy.',
    memberId: policy?.members.some((member) => member.memberNumber === form.memberId) ? '' : 'Choose who received care.',
    benefit:
      policy && claimables(policy).some((group) => group.items.some((item) => item.key === form.benefit))
        ? ''
        : 'Choose a benefit.',
    cause: form.cause ? '' : 'Choose one.',
    surgical: form.surgical ? '' : 'Choose one.',
    incidentDate:
      window && form.incidentDate >= window.min && form.incidentDate <= window.max
        ? ''
        : window
          ? `Choose a date from ${formatDate(window.min)} to ${formatDate(window.max)}.`
          : 'Choose a date the policy covers.',
    tags: form.tags.length > 10 ? 'Choose up to 10 conditions.' : '',
    providerName: provider && provider.length <= 120 ? '' : FIELD_WORDS.providerName!,
    description: description && description.length <= 2000 ? '' : FIELD_WORDS.description!,
    amount: /^\d{1,12}(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 ? '' : FIELD_WORDS.amountClaimed!,
  }
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message))
}

/** Only for a form without errors. */
export function claimInput(form: ClaimForm): ClaimInput {
  const [moduleCode = '', benefitCode = ''] = form.benefit.split('/')
  return {
    policyId: form.policyId,
    claim: {
      memberId: form.memberId,
      moduleCode,
      benefitCode,
      cause: form.cause as ClaimDetails['cause'],
      surgical: form.surgical === 'YES',
      conditionTags: [...form.tags].sort(),
      incidentDate: form.incidentDate,
      providerName: form.providerName.trim(),
      description: form.description.trim(),
      amountClaimed: Number(amountOf(form.amount)),
    },
  }
}

const sameDetails = (claim: Claim, details: ClaimDetails) =>
  claim.memberId === details.memberId &&
  claim.moduleCode === details.moduleCode &&
  claim.benefitCode === details.benefitCode &&
  claim.cause === details.cause &&
  !!claim.surgical === details.surgical &&
  [...(claim.conditionTags ?? [])].sort().join() === details.conditionTags.join() &&
  claim.incidentDate === details.incidentDate &&
  claim.providerName === details.providerName &&
  claim.description === details.description &&
  claim.amountClaimed === details.amountClaimed

type SaveApi = Pick<Api, 'claim' | 'claimsNow' | 'createClaim' | 'updateClaim'>

const findDraft = async (api: SaveApi, { policyId, claim: details }: ClaimInput) =>
  (await api.claimsNow()).find(
    (claim) => claim.status === 'DRAFT' && claim.policyId === policyId && sameDetails(claim, details),
  )

async function update(api: SaveApi, claimId: string, details: ClaimDetails): Promise<Claim> {
  try {
    return await api.updateClaim(claimId, details)
  } catch (error) {
    if (!asError(error).uncertain) throw error
    const now = await api.claim(claimId).catch(() => undefined)
    if (now?.status === 'DRAFT' && sameDetails(now, details)) return now
    throw error
  }
}

async function save(api: SaveApi, entry: Entry, input: ClaimInput): Promise<Claim> {
  if (entry.id) return update(api, entry.id, input.claim)
  // An earlier save may have worked. Creating again without looking could leave two drafts.
  const earlier = entry.sent && (await findDraft(api, entry.sent))
  if (earlier && earlier.policyId === input.policyId) {
    entry.id = earlier.id
    return sameDetails(earlier, input.claim) ? earlier : update(api, earlier.id, input.claim)
  }
  entry.sent = input
  try {
    return await api.createClaim(input)
  } catch (cause) {
    const error = asError(cause)
    if (!error.uncertain) {
      entry.sent = undefined
      throw error
    }
    const landed = await findDraft(api, input).catch(() => undefined)
    if (landed) return landed
    throw error
  }
}

/** Saves the form as one server draft, however often it is asked and whatever answers are lost. */
export async function saveDraft(api: SaveApi, entry: Entry, input: ClaimInput): Promise<Claim> {
  const earlier = entry.pending
  const work = (async () => {
    await earlier?.catch(() => undefined)
    const claim = await save(api, entry, input)
    entry.id = claim.id
    entry.sent = undefined
    return claim
  })()
  entry.pending = work
  try {
    return await work
  } finally {
    if (entry.pending === work) entry.pending = undefined
  }
}

const FIELD_WORDS: Errors = {
  memberId: 'Choose who received care.',
  benefitCode: 'Choose a benefit.',
  moduleCode: 'Choose a benefit.',
  cause: 'Choose one.',
  incidentDate: 'Choose a date the policy covers.',
  providerName: 'Enter a provider name of up to 120 characters.',
  description: 'Describe what happened in up to 2,000 characters.',
  amountClaimed: 'Enter an amount above zero, with at most two decimals.',
}
const FORM_FIELDS: Record<string, string> = { benefitCode: 'benefit', moduleCode: 'benefit', amountClaimed: 'amount' }

export function saveFailure(error: DashboardError): { message: string; fields: Errors } {
  const fields: Errors = {}
  for (const issue of error.issues) {
    const field = issue.field?.replace(/^claim\./, '') ?? ''
    if (Object.hasOwn(FIELD_WORDS, field)) fields[FORM_FIELDS[field] ?? field] = FIELD_WORDS[field]!
  }
  return {
    message: error.uncertain
      ? 'We could not confirm that your draft was saved. Your answers are still here. Save again: we will look for the first draft before making another.'
      : claimMessage(error),
    fields,
  }
}

const CLAIM_WORDS: Errors = {
  VALIDATION_FAILED: 'Some details were not accepted. Check them and try again.',
  POLICY_NOT_FOUND: 'We could not find this policy on your account.',
  POLICY_UNUSABLE: 'This policy’s terms are not available, so it cannot take a claim right now.',
  POLICY_UNAVAILABLE: 'Your policy could not be checked just now, so nothing was changed. Try again shortly.',
  CLAIM_NOT_FOUND: 'We could not find this claim on your account.',
  CLAIM_NOT_EDITABLE: 'This claim is no longer a draft, so its details cannot be changed.',
  INVALID_TRANSITION: 'This claim has moved on, so that is no longer possible.',
  CONFLICT: 'This claim changed at the same moment. Check it, then try again.',
  DOCUMENT_LIMIT_REACHED: 'This claim already has the most documents it can hold.',
  DOCUMENT_TOO_LARGE: 'This file is larger than 10 MB. Choose a smaller one.',
  DOCUMENT_TYPE_NOT_ALLOWED: 'Choose a PDF, JPEG or PNG file.',
  DOCUMENT_CONTENT_MISMATCH: 'This file is not a readable PDF, JPEG or PNG. Choose another copy.',
}

export function claimMessage(error: DashboardError): string {
  if (Object.hasOwn(CLAIM_WORDS, error.code)) return CLAIM_WORDS[error.code]!
  if (error.status === 401) return 'Your sign-in was being renewed, so nothing was sent. Please try again.'
  if (error.status === 413) return CLAIM_WORDS.DOCUMENT_TOO_LARGE!
  return error.message
}

/* ---------- Documents ---------- */

export const MOST_DOCUMENTS = 10
const MOST_BYTES = 10 * 1024 * 1024
const SIGNATURES: [string, number[]][] = [
  ['application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
]

/** The file ready to send, or why the server would refuse it. The first bytes decide its type, as on the server. */
export async function checkFile(file: File): Promise<{ file: File } | { error: string }> {
  if (!file.size) return { error: 'This file is empty. Choose another one.' }
  if (file.size > MOST_BYTES) return { error: CLAIM_WORDS.DOCUMENT_TOO_LARGE! }
  try {
    const start = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    const type = SIGNATURES.find(([, bytes]) => bytes.every((byte, i) => start[i] === byte))?.[0]
    if (!type) return { error: CLAIM_WORDS.DOCUMENT_TYPE_NOT_ALLOWED! }
    return { file: file.type === type ? file : new File([file], file.name, { type }) }
  } catch {
    return { error: 'We could not read this file. It may have moved. Choose it again.' }
  }
}

/** The name the server keeps for a file. */
const storedName = (name: string) => (name.trim() ? name.replace(/[^A-Za-z0-9._ -]/gu, '_').slice(0, 200) : 'document')

/** An upload that arrived although its answer was lost. */
export const arrived = (documents: ClaimDocument[], before: string[], docType: string, file: File) =>
  documents.find(
    (item) =>
      !before.includes(item.id) &&
      item.docType === docType &&
      item.sizeBytes === file.size &&
      item.fileName === storedName(file.name),
  )

/* ---------- Submitting and following up ---------- */

/** What stops a draft from passing the server's checks, and what probably will. A failed check closes the claim. */
export function readiness(
  claim: Claim,
  policy: ClaimPolicy,
  documents: ClaimDocument[],
  day: string,
): { missing: string[]; blocks: string[]; warnings: string[] } {
  const window = claimWindow(coverOf(policy), day)
  const date = claim.incidentDate
  const path = benefitPath(policy, benefitKey(claim.moduleCode, claim.benefitCode))
  const blocks: string[] = []
  const warnings: string[] = []
  if (!window) blocks.push(`This policy cannot take a claim now. ${whyNoClaim(coverOf(policy), day)}`)
  else if (!date || date < window.min || date > window.max) {
    blocks.push(`Change the incident date. It must be from ${formatDate(window.min)} to ${formatDate(window.max)}.`)
  }
  if (!policy.members.some((member) => member.memberNumber === claim.memberId)) {
    blocks.push('Choose a member who is on this policy.')
  }
  if (!path.length) blocks.push('Choose a benefit this policy covers.')
  const rule = waitingRule(policy, claim)
  const from = rule && policy.coverStart && shiftDay(policy.coverStart, rule.days)
  if (from && date && date < from) {
    warnings.push(
      `This claim falls in a waiting period (${humanise(rule.code).toLowerCase()}), which runs until ${formatDate(from)}. It is likely to be turned down.`,
    )
  }
  const top = path.at(-1)?.limit
  const cap = Math.min(top?.maxPerVisit ?? Infinity, top?.amount ?? Infinity)
  if (claim.amountClaimed != null && claim.amountClaimed > cap) {
    warnings.push(`The amount is above this benefit’s limit of ${money(cap, claim.currency)}, so not all of it can be paid.`)
  }
  const missing = requiredFor(policy, claim).filter((type) => !documents.some((item) => item.docType === type))
  return { missing, blocks, warnings }
}

export type Move = 'submit' | 'withdraw' | 'respond'
export const canWithdraw = (status: string) => ['DRAFT', 'SUBMITTED', 'INFO_REQUESTED'].includes(status)

/** What to say after a move, from the status the claim really has now. */
export function moveResult(move: Move, status: string): { title: string; text: string; good: boolean } {
  if (status === 'WITHDRAWN') {
    return { title: 'Claim withdrawn', text: 'Nothing more will happen with it. It stays in your list for reference.', good: true }
  }
  if (move === 'submit' && status === 'REJECTED') {
    return {
      title: 'Claim not accepted',
      text: 'It did not pass an automatic check, so it is closed. The reason is below. If a detail was wrong, start a new claim.',
      good: false,
    }
  }
  if (move === 'submit') {
    return { title: 'Claim submitted', text: 'Your insurer will review it. Follow its progress here.', good: true }
  }
  if (move === 'respond' && status === 'UNDER_REVIEW') {
    return { title: 'Response sent', text: 'Your claim is back with your insurer for review.', good: true }
  }
  return { title: 'This claim has changed', text: 'Its latest status is shown on this page.', good: false }
}

export function moveProblem(move: Move, error: DashboardError, known: boolean): string {
  if (!error.uncertain) return claimMessage(error)
  const what = { submit: 'submitted', withdraw: 'withdrawn', respond: 'sent back for review' }[move]
  return known
    ? `The service did not confirm the change, and the claim has not been ${what}. It is safe to try again.`
    : `We could not confirm whether your claim was ${what}. Check its status before trying again.`
}

/** Documents added after the latest request for information. */
export function addedSinceRequest(steps: StatusChange[] | undefined, documents: ClaimDocument[] | undefined): ClaimDocument[] {
  const asked = Math.max(
    ...(steps ?? []).filter((step) => step.to === 'INFO_REQUESTED').map((step) => Date.parse(step.changedAt)),
    -Infinity,
  )
  if (asked === -Infinity) return []
  return (documents ?? []).filter((item) => Date.parse(item.uploadedAt) > asked)
}

/* ---------- Words for checks and history ---------- */

const CHECK_WORDS: Record<string, [passed: string, failed: string]> = {
  POLICY_IN_FORCE: ['The policy covered the incident date.', 'The policy did not cover the incident date.'],
  INCIDENT_NOT_FUTURE: ['The incident has already happened.', 'The incident date is in the future.'],
  MEMBER_ON_POLICY: ['The member is on the policy.', 'The member is not on the policy.'],
  BENEFIT_COVERED: ['The policy covers this benefit.', 'The policy does not cover this benefit.'],
  WAITING_PERIOD_ELAPSED: ['No waiting period stands in the way.', 'The incident falls in a waiting period.'],
  FILING_DEADLINE: ['The claim was filed in time.', 'The claim was filed too late.'],
  REQUIRED_DOCUMENTS: ['The required documents are attached.', 'A required document is missing.'],
  AMOUNT_POSITIVE: ['The amount is above zero.', 'The amount must be above zero.'],
  REVIEWER_REJECTED: ['', 'Your insurer turned down this claim.'],
}

export function checkText(claim: Claim, ruleCode: string): string {
  const check = claim.assessments?.find((entry) => entry.ruleCode === ruleCode)
  const words = Object.hasOwn(CHECK_WORDS, ruleCode) ? CHECK_WORDS[ruleCode]! : undefined
  // Rejection codes are looked up here too, and the claim list carries no checks.
  if (check?.result === 'PASS') return words?.[0] || check.detail || humanise(ruleCode)
  // These two name a date or a document that the customer needs to know.
  if (check?.detail && ['WAITING_PERIOD_ELAPSED', 'REQUIRED_DOCUMENTS'].includes(ruleCode)) return plain(check.detail)
  return words?.[1] ?? (check?.detail ? plain(check.detail) : humanise(ruleCode))
}

/** Writes the dates and codes inside a check's detail the way the rest of the page does. */
const plain = (text: string) =>
  text
    .replace(/\d{4}-\d{2}-\d{2}/g, (date) => formatDate(date))
    .replace(/\b[A-Z][A-Z0-9_]{2,}\b/g, (code) => humanise(code).toLowerCase())

/** Internal notes the services write to the history. A status label already says as much. */
const STEP_WORDS: Record<string, string> = {
  created: '',
  submitted: '',
  'withdrawn by the customer': '',
  'customer responded': 'You sent your response.',
  'review started': '',
  'information requested': '',
  'rejected by the reviewer': '',
  approved: '',
  'payout requested': '',
  'payout succeeded': '',
  'payout retried': 'Your insurer is trying the payout again.',
}

export function stepNote(claim: Claim, step: StatusChange): string {
  if (!step.reason) return ''
  if (Object.hasOwn(STEP_WORDS, step.reason)) return STEP_WORDS[step.reason]!
  if (step.reason.startsWith('payout failed')) return 'The payout did not go through. Your insurer needs to try it again.'
  return step.to === 'REJECTED' && Object.hasOwn(CHECK_WORDS, step.reason) ? checkText(claim, step.reason) : step.reason
}
