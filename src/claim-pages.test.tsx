// @vitest-environment happy-dom
import { Storage } from 'happy-dom'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dashboard from './Dashboard'
import { shiftDay, today } from './dashboard-data'
import { pageOf } from './test-pages'

const net = vi.hoisted(() => ({ fetch: (_path: string, _init?: RequestInit): Promise<Response> => Promise.reject() }))
vi.mock('./auth', () => ({ authFetch: (path: string, init?: RequestInit) => net.fetch(path, init) }))

const user = { id: 'u1', email: 'amina@example.com', firstName: 'Amina', lastName: 'Otieno', roles: ['CUSTOMER'], insurerId: null }
const TODAY = today()
const YESTERDAY = shiftDay(TODAY, -1)
const benefit = (code: string, requiredDocuments: string[], children: unknown[] = []) => ({
  code,
  limit: { amount: 40000, period: 'PER_YEAR', scope: 'PER_MEMBER', maxPerVisit: null, maxCount: null },
  copay: null,
  requiredDocuments,
  children,
})
const TERMS = {
  insurerCode: 'ACACIA',
  planCode: 'STANDARD',
  currency: 'KES',
  modules: [
    {
      module: 'OUTPATIENT',
      option: 'OP-40K',
      benefits: benefit('OUTPATIENT', [], [benefit('CONSULTATION', ['RECEIPT']), benefit('OPTICAL', ['RECEIPT', 'PRESCRIPTION'])]),
    },
  ],
  waitingRules: [{ code: 'PRE_EXISTING', days: 365, precedence: 0, cause: null, surgical: null, conditionTags: ['PRE_EXISTING'], benefits: [] }],
  exclusions: [],
  filingDeadlineDays: 90,
  cancellation: { noticeDays: 30 },
}
const MEMBERS = [
  { memberNumber: 'M-0', relationship: 'PRINCIPAL', firstName: 'Amina', lastName: 'Otieno', dateOfBirth: null },
  { memberNumber: 'M-1', relationship: 'CHILD', firstName: 'Juma', lastName: 'Otieno', dateOfBirth: null },
]
const DETAILS = {
  memberId: 'M-1',
  moduleCode: 'OUTPATIENT',
  benefitCode: 'CONSULTATION',
  cause: 'ACCIDENT',
  surgical: false,
  conditionTags: [],
  incidentDate: YESTERDAY,
  providerName: 'Example Clinic',
  description: 'Sprained ankle',
  amountClaimed: 3500,
}

type Call = { method: string; path: string; body: any }

/** Keeps claim-service's rules that matter here: the status machine, and no key to spot a repeated create. */
function backend() {
  const start = shiftDay(TODAY, -100)
  const policies = [
    { id: 'p1', policyNumber: 'POL-1', startDate: start, endDate: shiftDay(start, 364) },
    { id: 'p2', policyNumber: 'POL-2', startDate: shiftDay(TODAY, 5), endDate: shiftDay(TODAY, 369) },
  ].map((entry) => ({ ...entry, status: 'ACTIVE', insurerCode: 'ACACIA', planCode: 'STANDARD', members: MEMBERS, termsSnapshot: TERMS }))
  let clock = Date.now() - 1_000_000
  const now = () => new Date((clock += 1000)).toISOString()
  const db = {
    calls: [] as Call[],
    claims: [] as any[],
    history: {} as Record<string, any[]>,
    documents: {} as Record<string, any[]>,
    before: undefined as undefined | ((call: Call) => Response | undefined),
    after: undefined as undefined | ((call: Call) => void),
    writes: (end: string) => db.calls.filter((call) => call.method !== 'GET' && call.path.endsWith(end)),
    move(id: string, to: string, reason: string) {
      const claim = db.claims.find((entry) => entry.id === id)
      db.history[id]!.push({ from: claim.status, to, reason, changedAt: now() })
      Object.assign(claim, { status: to })
      return claim
    },
    add(details = {}) {
      const claim = {
        id: `c${db.claims.length + 1}`,
        claimNumber: `CLM-${db.claims.length + 1}`,
        policyId: 'p1',
        ...DETAILS,
        ...details,
        currency: 'KES',
        status: 'DRAFT',
        rejectionReason: null,
        decisionReason: null,
        amountApproved: null,
        assessments: [],
        createdAt: now(),
        submittedAt: null,
      }
      db.claims.unshift(claim)
      db.history[claim.id] = [{ from: null, to: 'DRAFT', reason: 'created', changedAt: now() }]
      db.documents[claim.id] = []
      return claim
    },
    attach(id: string, docType: string, fileName = 'file.pdf', sizeBytes = 10) {
      const document = { id: `d${id}${db.documents[id]!.length}`, docType, fileName, sizeBytes, uploadedAt: now() }
      db.documents[id]!.push(document)
      return document
    },
    ask(id: string) {
      db.move(id, 'SUBMITTED', 'submitted')
      db.move(id, 'UNDER_REVIEW', 'review started')
      db.move(id, 'INFO_REQUESTED', 'information requested').decisionReason = 'Please send the X-ray report.'
    },
  }
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const refuse = (status: number, code: string) => reply({ code, detail: 'SERVER TEXT' }, status)
  const page = (content: unknown[]) => reply(pageOf(content))
  const evidence = ({ id, startDate, endDate, ...rest }: (typeof policies)[number]) => ({
    ...rest,
    policyId: id,
    coverStart: startDate,
    coverEnd: endDate,
    cancelEffectiveDate: null,
  })

  function answer({ method, path, body }: Call): Response {
    const parts = path.split('?')[0]!.split('/').slice(3)
    const [root, id, sub] = parts
    if (root === 'insurers') return page([])
    if (root === 'payments') return reply([])
    if (root === 'policies') {
      if (!id) return page(policies.map((entry) => ({ ...entry, annualPremium: 1, currency: 'KES' })))
      return reply({ ...policies.find((entry) => entry.id === id), premium: null, paymentId: null, cancelEffectiveDate: null, refundAmount: null })
    }
    if (root !== 'claims') return refuse(404, 'NOT_FOUND')
    if (id === 'policies') return sub ? reply(evidence(policies.find((entry) => entry.id === sub)!)) : page(policies.map(evidence))
    if (!id) return method === 'POST' ? reply(db.add({ ...body.claim, policyId: body.policyId }), 201) : page(db.claims)
    const claim = db.claims.find((entry) => entry.id === id)
    if (!claim) return refuse(404, 'CLAIM_NOT_FOUND')
    const from = (...allowed: string[]) => allowed.includes(claim.status)
    switch (`${method} ${sub ?? ''}`) {
      case 'GET ':
        return reply(claim)
      case 'PUT ':
        return from('DRAFT') ? reply(Object.assign(claim, body)) : refuse(409, 'CLAIM_NOT_EDITABLE')
      case 'GET history':
        return page(db.history[id]!)
      case 'GET documents':
        return page(db.documents[id]!)
      case 'POST documents': {
        const file = body.get('file') as File
        return reply(db.attach(id, body.get('docType'), file.name, file.size), 201)
      }
      case 'POST submit': {
        if (!from('DRAFT')) return refuse(409, 'INVALID_TRANSITION')
        db.move(id, 'SUBMITTED', 'submitted')
        const failed = claim.conditionTags.includes('PRE_EXISTING')
        claim.assessments = [
          { ruleCode: 'BENEFIT_COVERED', result: 'PASS', detail: 'x' },
          { ruleCode: 'WAITING_PERIOD_ELAPSED', result: failed ? 'FAIL' : 'PASS', detail: 'Waiting period PRE_EXISTING runs until 2027-01-01.' },
        ]
        if (failed) db.move(id, 'REJECTED', 'WAITING_PERIOD_ELAPSED').rejectionReason = 'WAITING_PERIOD_ELAPSED'
        return reply(claim)
      }
      case 'POST withdraw':
        if (!from('DRAFT', 'SUBMITTED', 'INFO_REQUESTED')) return refuse(409, 'INVALID_TRANSITION')
        return reply(db.move(id, 'WITHDRAWN', 'withdrawn by the customer'))
      case 'POST respond':
        if (!from('INFO_REQUESTED')) return refuse(409, 'INVALID_TRANSITION')
        return reply(db.move(id, 'UNDER_REVIEW', 'customer responded'))
    }
    return refuse(404, 'NOT_FOUND')
  }

  net.fetch = async (path, init) => {
    const body = init?.body
    const call = { method: init?.method ?? 'GET', path, body: body instanceof FormData ? body : body ? JSON.parse(String(body)) : undefined }
    db.calls.push(call)
    // Both presses of a double press come before the answer, as they would over a network.
    if (call.path.endsWith('/submit')) await new Promise((resolve) => setTimeout(resolve, 30))
    const instead = db.before?.(call)
    if (instead) return instead
    const response = answer(call)
    db.after?.(call)
    return response
  }
  return { db, refuse }
}

const show = (hash: string) => {
  window.history.replaceState(null, '', hash)
  return render(<Dashboard user={user} onLogout={() => {}} />)
}
const lose = (end: string) => (call: Call) => {
  if (call.method !== 'GET' && call.path.endsWith(end)) throw new Error('connection lost')
}
const pdf = (name = 'receipt.pdf') => new File(['%PDF-1.7 fictional'], name, { type: 'application/pdf' })

let db: ReturnType<typeof backend>['db']
let refuse: ReturnType<typeof backend>['refuse']
let ui: ReturnType<typeof userEvent.setup>
beforeEach(() => {
  // Node 26 can expose unconfigured storage in place of the browser's.
  vi.stubGlobal('localStorage', new Storage())
  vi.stubGlobal('sessionStorage', new Storage())
  ;({ db, refuse } = backend())
  ui = userEvent.setup()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
  vi.restoreAllMocks()
})

async function fill() {
  await ui.click(await screen.findByRole('radio', { name: /Juma/ }))
  await ui.selectOptions(screen.getByLabelText('Benefit'), 'OUTPATIENT/CONSULTATION')
  fireEvent.input(screen.getByLabelText('Date of care or incident'), { target: { value: YESTERDAY } })
  await ui.click(screen.getByRole('radio', { name: 'Accident' }))
  await ui.click(screen.getByRole('radio', { name: 'No' }))
  await ui.type(screen.getByLabelText('Hospital, clinic or other provider'), 'Example Clinic')
  await ui.type(screen.getByLabelText('Describe what happened'), 'Sprained ankle')
  await ui.type(screen.getByLabelText(/Amount claimed/), '3,500')
}
const saveButton = () => screen.getByRole('button', { name: 'Save draft and continue' })
async function send() {
  await ui.click(await screen.findByRole('checkbox', { name: /correct and complete/ }))
  await ui.dblClick(screen.getByRole('button', { name: 'Submit claim' }))
}

it('takes a claim from a policy to submission, once', async () => {
  show('#/policies/p1')
  await ui.click(await screen.findByRole('link', { name: 'Start a claim' }))
  await screen.findByRole('form', { name: 'Claim details' })
  await ui.click(saveButton())
  expect(db.writes('/claims')).toHaveLength(0)
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: /Amina/ }))

  await fill()
  await ui.dblClick(saveButton())
  await screen.findByText('Receipt: still needed')
  expect(window.location.hash).toBe('#/claims/c1')
  expect(db.writes('/claims').map((call) => call.body)).toEqual([{ policyId: 'p1', claim: DETAILS }])
  expect(screen.queryByRole('button', { name: 'Submit claim' })).toBeNull()

  await ui.upload(screen.getByLabelText('File'), pdf())
  await ui.dblClick(screen.getByRole('button', { name: /^Upload/ }))
  await screen.findByText('Receipt: added')
  expect(db.writes('/documents')).toHaveLength(1)

  await ui.click(screen.getByRole('button', { name: 'Submit claim' }))
  expect(db.writes('/submit')).toHaveLength(0)
  await send()
  const notice = await screen.findByText('Claim submitted')
  await waitFor(() => expect(document.activeElement).toBe(notice.parentElement))
  expect(db.writes('/submit')).toHaveLength(1)
  // The history is read again, and the draft can no longer be changed.
  const steps = await screen.findAllByRole('listitem')
  expect(steps.some((step) => step.textContent?.startsWith('Submitted'))).toBe(true)
  expect(screen.queryByRole('link', { name: 'Edit details' })).toBeNull()
  expect(screen.queryByLabelText('File')).toBeNull()

  await ui.click(screen.getByRole('link', { name: 'All claims' }))
  expect(within(await screen.findByRole('link', { name: /Consultation/ })).getByText('Submitted')).toBeTruthy()
  expect(localStorage.length + sessionStorage.length).toBe(0)
})

describe('drafts', () => {
  it('starts from Claims and explains which policy is not ready', async () => {
    show('#/claims')
    await ui.click(await screen.findByRole('link', { name: 'Start a claim' }))
    expect(await screen.findByText(/POL-2: Cover starts on/)).toBeTruthy()
    expect(screen.getByText('POL-1')).toBeTruthy()
  })

  it('refuses a policy whose cover has not started', async () => {
    show('#/policies/p2/claim')
    await screen.findByText('This policy can’t take a claim today')
    expect(screen.queryByRole('form')).toBeNull()
  })

  it('keeps answers while the customer looks at another page', async () => {
    show('#/claims/new')
    await fill()
    await ui.click(screen.getByRole('link', { name: 'Payments' }))
    await screen.findByRole('heading', { name: 'Payments' })
    window.location.hash = '#/claims/new'
    expect(((await screen.findByLabelText('Describe what happened')) as HTMLTextAreaElement).value).toBe('Sprained ankle')
  })

  it('opens the saved draft when the answer to a save is lost', async () => {
    show('#/claims/new')
    await fill()
    db.after = lose('/claims')
    await ui.click(saveButton())
    await screen.findByRole('heading', { name: 'Supporting documents' })
    expect(db.claims).toHaveLength(1)
  })

  it('keeps the form and marks the field the server refused', async () => {
    show('#/claims/new')
    await fill()
    db.before = ({ method }) =>
      method === 'POST'
        ? new Response(JSON.stringify({ code: 'VALIDATION_FAILED', errors: [{ field: 'claim.providerName', message: 'SERVER TEXT' }] }), { status: 400 })
        : undefined
    await ui.click(saveButton())
    const provider = screen.getByLabelText('Hospital, clinic or other provider') as HTMLInputElement
    await waitFor(() => expect(provider.getAttribute('aria-invalid')).toBe('true'))
    expect(provider.value).toBe('Example Clinic')
    expect(document.body.textContent).not.toContain('SERVER TEXT')
  })

  it('edits a saved draft in place', async () => {
    db.add()
    show('#/claims/c1')
    await ui.click(await screen.findByRole('link', { name: 'Edit details' }))
    const amount = (await screen.findByLabelText(/Amount claimed/)) as HTMLInputElement
    expect(amount.value).toBe('3500')
    await ui.clear(amount)
    await ui.type(amount, '4200')
    await ui.click(saveButton())
    expect(await screen.findByText(/4,200/)).toBeTruthy()
    expect(db.claims).toHaveLength(1)
    expect(db.writes('/claims/c1')[0]!.body.amountClaimed).toBe(4200)
  })

  it('does not offer to edit a claim that was submitted', async () => {
    db.add()
    db.move('c1', 'SUBMITTED', 'submitted')
    show('#/claims/c1/edit')
    await screen.findByText('This claim can’t be edited')
    expect(screen.queryByRole('form')).toBeNull()
  })
})

describe('documents', () => {
  beforeEach(() => void db.add())

  it('refuses a file that only looks like a PDF, and keeps a failed file ready to retry', async () => {
    show('#/claims/c1')
    const input = await screen.findByLabelText('File')
    await ui.upload(input, new File(['hello'], 'fake.pdf', { type: 'application/pdf' }))
    await ui.click(screen.getByRole('button', { name: /^Upload/ }))
    await screen.findByText('Choose a PDF, JPEG or PNG file.')
    expect(db.writes('/documents')).toHaveLength(0)

    await ui.upload(input, pdf())
    db.before = ({ method }) => (method === 'POST' ? refuse(503, '') : undefined)
    await ui.click(screen.getByRole('button', { name: /^Upload/ }))
    await screen.findByText(/could not confirm this upload/)
    db.before = undefined
    await ui.click(screen.getByRole('button', { name: /^Upload/ }))
    await screen.findByText('Receipt: added')
    expect(db.documents.c1).toHaveLength(1)
  })

  it('does not send a file twice when the first copy arrived', async () => {
    show('#/claims/c1')
    await ui.upload(await screen.findByLabelText('File'), pdf())
    let down = false
    // Neither the upload nor the check after it gets an answer.
    db.before = (call) => {
      if (down) throw new Error('connection lost')
      if (call.method === 'POST') {
        db.attach('c1', 'RECEIPT', 'receipt.pdf', pdf().size)
        down = true
        throw new Error('connection lost')
      }
      return undefined
    }
    await ui.click(screen.getByRole('button', { name: /^Upload/ }))
    await screen.findByText(/could not confirm this upload/)
    db.before = undefined
    await ui.click(screen.getByRole('button', { name: /^Upload/ }))
    await screen.findByText('Receipt: added')
    expect(db.writes('/documents')).toHaveLength(1)
  })
})

describe('submission', () => {
  beforeEach(() => {
    db.add()
    db.attach('c1', 'RECEIPT')
  })

  it('believes the claim when the answer was lost', async () => {
    show('#/claims/c1')
    db.after = lose('/submit')
    await send()
    await screen.findByText('Claim submitted')
    expect(db.writes('/submit')).toHaveLength(1)
  })

  it('treats a claim already submitted in another tab as submitted', async () => {
    show('#/claims/c1')
    await screen.findByRole('button', { name: 'Submit claim' })
    db.move('c1', 'SUBMITTED', 'submitted')
    await send()
    await screen.findByText('Claim submitted')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks to check first when nothing can be confirmed', async () => {
    show('#/claims/c1')
    await screen.findByRole('button', { name: 'Submit claim' })
    db.before = () => {
      throw new Error('offline')
    }
    await send()
    await screen.findByText(/could not confirm whether your claim was submitted/)
    expect((screen.getByRole('button', { name: 'Withdraw draft' }) as HTMLButtonElement).disabled).toBe(true)
    db.before = undefined
    await ui.click(screen.getByRole('button', { name: 'Check claim status' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(db.writes('/submit')).toHaveLength(1)
    await ui.click(screen.getByRole('button', { name: 'Submit claim' }))
    await screen.findByText('Claim submitted')
  })

  it('says nothing changed when the policy could not be checked', async () => {
    show('#/claims/c1')
    db.before = ({ path }) => (path.endsWith('/submit') ? refuse(503, 'POLICY_UNAVAILABLE') : undefined)
    await send()
    await screen.findByText(/nothing was changed/)
    expect(screen.getByRole('button', { name: 'Submit claim' })).toBeTruthy()
  })

  it('warns about a waiting period, then explains the automatic rejection', async () => {
    db.claims[0].conditionTags = ['PRE_EXISTING']
    show('#/claims/c1')
    await screen.findByText(/likely to be turned down/)
    await send()
    await screen.findByText('Claim not accepted')
    expect(screen.getAllByText('The waiting period for pre-existing conditions runs until 1 Jan 2027.').length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toContain('WAITING_PERIOD_ELAPSED')
    expect(screen.getByRole('link', { name: 'Start a new claim' })).toBeTruthy()
  })
})

describe('follow-up', () => {
  it('answers a request for information with a document', async () => {
    db.add()
    db.attach('c1', 'RECEIPT')
    db.ask('c1')
    show('#/')
    await ui.click(await screen.findByRole('link', { name: /needs more information/ }))
    await screen.findByText('Please send the X-ray report.')
    await ui.click(await screen.findByRole('button', { name: 'Send response' }))
    expect(db.writes('/respond')).toHaveLength(0)

    await ui.selectOptions(await screen.findByLabelText('Document type'), 'SUPPORTING_DOCUMENT')
    await ui.upload(screen.getByLabelText('File'), pdf('xray.pdf'))
    await ui.click(screen.getByRole('button', { name: /^Upload/ }))
    await screen.findByText('1 document added since the request.')
    await ui.dblClick(screen.getByRole('button', { name: 'Send response' }))
    await screen.findByText('Response sent')
    expect(db.writes('/respond')).toHaveLength(1)
    expect(db.claims[0].status).toBe('UNDER_REVIEW')
    // A claim in review can no longer be withdrawn.
    expect(screen.queryByRole('button', { name: /Withdraw/ })).toBeNull()
  })

  it('withdraws only after confirmation, and only once', async () => {
    db.add()
    db.move('c1', 'SUBMITTED', 'submitted')
    show('#/claims/c1')
    await ui.click(await screen.findByRole('button', { name: 'Withdraw claim' }))
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Withdraw this claim?' }))
    await ui.click(screen.getByRole('button', { name: 'Keep claim' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Withdraw claim' }))
    expect(db.writes('/withdraw')).toHaveLength(0)
    await ui.click(screen.getByRole('button', { name: 'Withdraw claim' }))
    await ui.dblClick(screen.getByRole('button', { name: 'Yes, withdraw claim' }))
    await screen.findByText('Claim withdrawn')
    expect(db.writes('/withdraw')).toHaveLength(1)
  })

  it('shows the real status when a review started before the withdrawal', async () => {
    db.add()
    db.move('c1', 'SUBMITTED', 'submitted')
    show('#/claims/c1')
    await ui.click(await screen.findByRole('button', { name: 'Withdraw claim' }))
    db.move('c1', 'UNDER_REVIEW', 'review started')
    await ui.click(screen.getByRole('button', { name: 'Yes, withdraw claim' }))
    await screen.findByText('This claim has changed')
    expect(screen.getAllByText('In review').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /withdraw/i })).toBeNull()
  })
})
