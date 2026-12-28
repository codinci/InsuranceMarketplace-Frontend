import { describe, expect, it, vi } from 'vitest'
import {
  addedSinceRequest,
  arrived,
  benefitNotes,
  checkFile,
  checkText,
  claimables,
  claimErrors,
  claimInput,
  emptyForm,
  formFromClaim,
  readiness,
  saveDraft,
  stepNote,
  waitingRule,
  whyNoClaim,
  type ClaimForm,
  type Entry,
} from './claims'
import { claimWindow } from './claim-window'
import { createApi, DashboardError, parseRoute, type Claim, type ClaimPolicy } from './dashboard-data'

const DAY = '2026-06-15'
const node = (code: string, requiredDocuments: string[] = [], children: any[] = []) => ({
  code,
  limit: null,
  copay: null,
  requiredDocuments,
  children,
})
const policy: ClaimPolicy = {
  policyId: 'p1',
  policyNumber: 'POL-1',
  status: 'ACTIVE',
  coverStart: '2026-01-01',
  coverEnd: '2026-12-31',
  cancelEffectiveDate: null,
  members: [{ memberNumber: 'M-1', relationship: 'PRINCIPAL', firstName: 'Amina', lastName: 'Otieno', dateOfBirth: null }],
  termsSnapshot: {
    insurerCode: 'BAOBAB',
    planCode: 'FAMILY',
    currency: 'KES',
    modules: [
      {
        module: 'INPATIENT',
        option: 'IP',
        benefits: node('INPATIENT', [], [
          node('GENERAL_INPATIENT', ['INVOICE', 'DISCHARGE_SUMMARY']),
          node('CHRONIC', ['INVOICE'], [node('MENTAL_HEALTH')]),
        ]),
      },
      { module: 'MATERNITY', option: 'MAT', benefits: node('MATERNITY', ['INVOICE']) },
    ],
    waitingRules: [
      { code: 'GENERAL_ILLNESS', days: 30, precedence: 0, cause: 'ILLNESS' },
      { code: 'OTHER_SURGERY', days: 300, precedence: 0, cause: 'ILLNESS', surgical: true },
      { code: 'ACUTE_SURGERY', days: 30, precedence: 1, cause: 'ILLNESS', surgical: true, conditionTags: ['ACUTE_ABDOMEN'] },
      { code: 'LONG_TERM', days: 200, precedence: 0, benefits: ['CHRONIC'] },
    ],
    exclusions: [],
    filingDeadlineDays: 60,
    cancellation: null,
  },
}
const form: ClaimForm = {
  ...emptyForm('p1'),
  memberId: 'M-1',
  benefit: 'INPATIENT/GENERAL_INPATIENT',
  cause: 'ACCIDENT',
  surgical: 'NO',
  incidentDate: '2026-06-01',
  providerName: ' Example Clinic ',
  description: 'Fell on the stairs',
  amount: '3,500.50',
}
const input = claimInput(form)
const claim: Claim = {
  id: 'c1',
  claimNumber: 'CLM-1',
  policyId: 'p1',
  ...input.claim,
  amountApproved: null,
  currency: 'KES',
  status: 'DRAFT',
  rejectionReason: null,
  decisionReason: null,
  assessments: [],
  createdAt: '2026-06-02T08:00:00Z',
  submittedAt: null,
}

describe('claim window', () => {
  const cover = { status: 'ACTIVE', coverStart: '2026-01-01', coverEnd: '2026-12-31', cancelEffectiveDate: null, filingDeadlineDays: 60 }
  it.each([
    [{}, { min: '2026-04-16', max: DAY }],
    [{ coverStart: '2026-06-01' }, { min: '2026-06-01', max: DAY }],
    [{ status: 'EXPIRED', coverEnd: '2026-05-31' }, { min: '2026-04-16', max: '2026-05-31' }],
    [{ status: 'EXPIRED', coverEnd: '2026-04-15' }, null],
    // The day a cancellation takes effect is not covered.
    [{ status: 'CANCELLED', cancelEffectiveDate: '2026-06-01' }, { min: '2026-04-16', max: '2026-05-31' }],
    [{ status: 'CANCELLED' }, null],
    [{ status: 'PENDING_PAYMENT' }, null],
    [{ coverStart: '2026-06-16' }, null],
  ])('%o gives %o', (over, expected) => expect(claimWindow({ ...cover, ...over }, DAY)).toEqual(expected))

  it('says why a policy cannot take a claim', () => {
    expect(whyNoClaim({ ...cover, coverStart: '2026-07-01' }, DAY)).toBe('Cover starts on 1 Jul 2026.')
    expect(whyNoClaim({ ...cover, status: 'PENDING_PAYMENT' }, DAY)).toContain('not paid')
    expect(whyNoClaim({ ...cover, status: 'CANCELLED', cancelEffectiveDate: '2026-01-01' }, DAY)).toContain('before cover started')
  })
})

it('offers real benefits and leaves out headings', () => {
  expect(claimables(policy).flatMap((group) => group.items.map((item) => [item.key, item.label]))).toEqual([
    ['INPATIENT/GENERAL_INPATIENT', 'General inpatient'],
    ['INPATIENT/CHRONIC', 'Chronic'],
    ['INPATIENT/MENTAL_HEALTH', 'Chronic: Mental health'],
    ['MATERNITY/MATERNITY', 'Maternity'],
  ])
})

it.each([
  [{ cause: 'ILLNESS', surgical: false }, 'GENERAL_ILLNESS'],
  [{ cause: 'ILLNESS', surgical: true }, 'OTHER_SURGERY'],
  [{ cause: 'ILLNESS', surgical: true, conditionTags: ['ACUTE_ABDOMEN'] }, 'ACUTE_SURGERY'],
  [{ cause: 'ACCIDENT', surgical: false }, undefined],
  [{ cause: 'ACCIDENT', surgical: false, benefitCode: 'MENTAL_HEALTH' }, 'LONG_TERM'],
])('finds the waiting rule for %o', (over, code) => {
  expect(waitingRule(policy, { ...claim, ...over })?.code).toBe(code)
})

describe('form', () => {
  it('sends clean details and reads them back', () => {
    expect(claimErrors(form, policy, DAY)).toEqual({})
    expect(input.claim).toMatchObject({ providerName: 'Example Clinic', amountClaimed: 3500.5, surgical: false })
    expect(claimInput(formFromClaim(claim))).toEqual(input)
  })

  it.each(['0', '-5', '1.234', 'abc', '', '1e3'])('refuses the amount %j', (amount) => {
    expect(Object.keys(claimErrors({ ...form, amount }, policy, DAY))).toEqual(['amount'])
  })

  it('asks for every answer', () => {
    expect(Object.keys(claimErrors(emptyForm(), undefined, DAY))).toHaveLength(9)
    expect(claimErrors({ ...form, incidentDate: '2026-06-16' }, policy, DAY).incidentDate).toContain('15 Jun 2026')
  })
})

describe('readiness', () => {
  it('names missing documents, dates the policy cannot take, and waiting periods', () => {
    const invoice = { id: 'd1', fileName: 'a.pdf', docType: 'INVOICE', sizeBytes: 1, uploadedAt: '' }
    expect(readiness(claim, policy, [invoice], DAY)).toEqual({ missing: ['DISCHARGE_SUMMARY'], blocks: [], warnings: [] })
    expect(readiness({ ...claim, incidentDate: '2026-04-01' }, policy, [], DAY).blocks[0]).toContain('16 Apr 2026')
    expect(readiness({ ...claim, benefitCode: 'GONE' }, policy, [], DAY).blocks[0]).toContain('benefit')
    expect(readiness({ ...claim, cause: 'ILLNESS', surgical: true }, policy, [], DAY).warnings[0]).toContain('28 Oct 2026')
  })
})

describe('saving a draft', () => {
  const lost = new DashboardError(0)
  const server = () => ({
    claim: vi.fn(async () => claim),
    claimsNow: vi.fn(async (): Promise<Claim[]> => []),
    createClaim: vi.fn(async () => claim),
    updateClaim: vi.fn(async () => claim),
  })

  it('finds the draft when the answer was lost', async () => {
    const api = server()
    api.createClaim.mockRejectedValue(lost)
    api.claimsNow.mockResolvedValue([claim])
    await expect(saveDraft(api, { form }, input)).resolves.toBe(claim)
    expect(api.createClaim).toHaveBeenCalledTimes(1)
  })

  it('looks before creating again, and updates the first draft if the answers changed', async () => {
    const api = server()
    api.createClaim.mockRejectedValueOnce(lost)
    const entry: Entry = { form }
    await expect(saveDraft(api, entry, input)).rejects.toBe(lost)
    api.claimsNow.mockResolvedValue([claim])
    const changed = { ...input, claim: { ...input.claim, amountClaimed: 10 } }
    await saveDraft(api, entry, changed)
    expect(api.createClaim).toHaveBeenCalledTimes(1)
    expect(api.updateClaim).toHaveBeenCalledWith('c1', changed.claim)
  })

  it('does not create while it cannot tell what happened to the first try', async () => {
    const api = server()
    api.createClaim.mockRejectedValue(lost)
    api.claimsNow.mockRejectedValue(lost)
    const entry: Entry = { form }
    await expect(saveDraft(api, entry, input)).rejects.toBe(lost)
    await expect(saveDraft(api, entry, input)).rejects.toBe(lost)
    expect(api.createClaim).toHaveBeenCalledTimes(1)
  })

  it('makes one draft from two saves at once', async () => {
    const api = server()
    const entry: Entry = { form }
    await Promise.all([saveDraft(api, entry, input), saveDraft(api, entry, input)])
    expect(api.createClaim).toHaveBeenCalledTimes(1)
  })
})

describe('files', () => {
  const PDF = '%PDF-1.7 test'
  it('trusts the first bytes over the name and declared type', async () => {
    const good = await checkFile(new File([PDF], 'scan.pdf', { type: '' }))
    expect('file' in good && good.file.type).toBe('application/pdf')
    expect(await checkFile(new File(['hello'], 'fake.pdf', { type: 'application/pdf' }))).toHaveProperty('error')
    expect(await checkFile(new File([], 'empty.pdf'))).toHaveProperty('error')
    expect(await checkFile(new File([PDF, new Uint8Array(10 * 1024 * 1024)], 'big.pdf'))).toHaveProperty('error')
  })

  it('recognises an upload whose answer was lost by the name the server keeps', () => {
    const file = new File([PDF], 'réçu 1.pdf')
    const stored = { id: 'd2', fileName: 'r__u 1.pdf', docType: 'RECEIPT', sizeBytes: file.size, uploadedAt: '' }
    expect(arrived([stored], [], 'RECEIPT', file)).toBe(stored)
    expect(arrived([stored], ['d2'], 'RECEIPT', file)).toBeUndefined()
  })
})

it('counts only documents added after the latest request', () => {
  const asked = (changedAt: string) => ({ from: null, to: 'INFO_REQUESTED', reason: null, changedAt })
  const added = (id: string, uploadedAt: string) => ({ id, fileName: id, docType: 'INVOICE', sizeBytes: 1, uploadedAt })
  const documents = [added('old', '2026-06-02T08:00:00Z'), added('new', '2026-06-05T08:00:00.123Z')]
  expect(addedSinceRequest([asked('2026-06-01T08:00:00Z'), asked('2026-06-05T08:00:00Z')], documents).map((d) => d.id)).toEqual(['new'])
  expect(addedSinceRequest(undefined, documents)).toEqual([])
})

it('puts checks and history in plain words', () => {
  const rejected = {
    ...claim,
    assessments: [{ ruleCode: 'REQUIRED_DOCUMENTS', result: 'FAIL', detail: 'Missing required documents: DISCHARGE_SUMMARY.' }],
  }
  expect(checkText(rejected, 'REQUIRED_DOCUMENTS')).toBe('Missing required documents: discharge summary.')
  expect(checkText(claim, 'POLICY_IN_FORCE')).toBe('The policy did not cover the incident date.')
  const note = (to: string, reason: string) => stepNote(claim, { from: null, to, reason, changedAt: '' })
  expect(note('SUBMITTED', 'submitted')).toBe('')
  expect(note('REJECTED', 'FILING_DEADLINE')).toBe('The claim was filed too late.')
  expect(note('PAYOUT_FAILED', 'payout failed: SIMULATED')).not.toContain('SIMULATED')
})

it('sends a document as form data without naming a content type', async () => {
  const fetcher = vi.fn(async (_path: string, _init?: RequestInit) => new Response('{"id":"d1"}', { status: 201 }))
  await createApi(fetcher).uploadDocument('c1', 'INVOICE', new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' }))
  const [path, init] = fetcher.mock.calls[0]!
  expect(path).toBe('/api/v1/claims/c1/documents')
  expect((init!.body as FormData).get('docType')).toBe('INVOICE')
  // The browser has to add the boundary itself.
  expect(init!.headers).toBeUndefined()
})

it('parses claim routes', () => {
  expect(parseRoute('#/claims/new')).toEqual({ section: 'claims', action: 'new' })
  expect(parseRoute('#/claims/c1/edit')).toEqual({ section: 'claims', id: 'c1', action: 'edit' })
  expect(parseRoute('#/policies/p1/claim')).toEqual({ section: 'policies', id: 'p1', action: 'claim' })
})

it('uses the most specific co-payment and shows approval requirements from the policy', () => {
  const sample = structuredClone(policy)
  const root = sample.termsSnapshot!.modules[0]!.benefits!
  root.copay = { type: 'PERCENT', value: 0.2 }
  root.preAuthRequired = true
  const notes = () => benefitNotes(sample, 'INPATIENT/GENERAL_INPATIENT')
  expect(notes()).toContain('You pay 20%.')
  expect(notes()).toContain('The policy lists a prior approval requirement.')
  root.children![0]!.copay = { type: 'PERCENT', value: 0.1 }
  expect(notes()).toContain('You pay 10%.')
  expect(notes()).not.toContain('You pay 20%.')
})

it('enforces the ten condition limit for a claim', () => {
  const tags = Array.from({ length: 11 }, (_, n) => 'TAG_' + n)
  expect(claimErrors({ ...emptyForm(), tags }, policy, DAY).tags).toBeTruthy()
  expect(claimErrors({ ...emptyForm(), tags: tags.slice(1) }, policy, DAY).tags).toBeUndefined()
})
