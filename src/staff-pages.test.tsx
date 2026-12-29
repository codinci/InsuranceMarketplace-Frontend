// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffDashboard from './staff-dashboard'
import { asksBeforeReload } from './test-pages'

const net = vi.hoisted(() => ({ fetch: (_path: string, _init?: RequestInit): Promise<Response> => Promise.reject() }))
vi.mock('./auth', () => ({ authFetch: (path: string, init?: RequestInit) => net.fetch(path, init) }))

const ACACIA = '6f1d2c3e-1111-4a2b-9c3d-000000000001'
const BAOBAB = '6f1d2c3e-1111-4a2b-9c3d-000000000002'
const CLAIM = '6f1d2c3e-2222-4a2b-9c3d-000000000001'
const POLICY = '6f1d2c3e-3333-4a2b-9c3d-000000000001'
const person = { id: 'staff-1', email: 'sam@example.com', firstName: 'Sam', lastName: 'Mwangi' }
const adjuster = { ...person, roles: ['ADJUSTER'], insurerId: ACACIA }
const admin = { ...person, roles: ['ADMIN'], insurerId: ACACIA }
const platform = { ...person, roles: ['ADMIN'], insurerId: null }

type Call = { method: string; path: string; body: any; key: string | null }
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const refuse = (status: number, code: string, errors?: unknown) => reply({ code, detail: 'SERVER TEXT', errors }, status)

let db: ReturnType<typeof backend>
function backend() {
  const state = {
    calls: [] as Call[],
    claim: {
      id: CLAIM,
      claimNumber: 'CLM-ACACIA-2026-000001',
      policyId: POLICY,
      memberId: 'POL-ACACIA-2026-000001-01',
      moduleCode: 'OUTPATIENT',
      benefitCode: 'OP_CONSULT',
      cause: 'ILLNESS',
      surgical: false,
      conditionTags: ['ASTHMA'],
      incidentDate: '2026-12-01',
      providerName: 'Example Clinic',
      description: 'Private health story',
      amountClaimed: 5000,
      amountEligible: 4000 as number | null,
      amountApproved: null as number | null,
      currency: 'KES',
      status: 'UNDER_REVIEW',
      rejectionReason: null,
      decisionReason: null as string | null,
      assessments: [
        { ruleCode: 'POLICY_IN_FORCE', result: 'PASS', detail: 'The policy was in force.' },
        { ruleCode: 'HIGH_AMOUNT', result: 'FLAG', detail: 'The amount is high.' },
      ],
      flagged: true,
      reviewerId: 'staff-2',
      createdAt: '2026-12-02T08:00:00Z',
      submittedAt: '2026-12-02T09:00:00Z',
      updatedAt: '2026-12-02T09:00:00Z',
      version: 3,
    },
    plan: {
      id: 'plan-1',
      insurerId: ACACIA,
      code: 'STANDARD',
      name: 'Acacia Standard',
      version: 2,
      status: 'DRAFT',
      saleFrom: '2027-01-01',
      saleTo: null,
      currency: 'KES',
    },
    payment: {
      id: 'pay-1',
      status: 'FAILED',
      referenceType: 'CLAIM',
      referenceId: CLAIM,
      referenceNumber: 'CLM-ACACIA-2026-000001',
      amount: 4000,
      currency: 'KES',
      providerRef: null as string | null,
      createdAt: '2026-12-03T09:00:00Z',
    },
    /** What the payment provider answers next. */
    provider: 'SUCCEEDED',
    before: undefined as undefined | ((call: Call) => Response | undefined),
    after: undefined as undefined | ((call: Call) => void),
  }
  const page = (content: unknown[]) => reply({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1 })
  const move = (status: string, more = {}) => {
    state.claim = { ...state.claim, ...more, status, version: state.claim.version + 1 }
    return reply(state.claim)
  }
  function answer({ method, path, body }: Call): Response {
    const url = `${method} ${path.split('?')[0]}`
    switch (url) {
      case 'GET /api/v1/insurers':
        return page([
          { id: ACACIA, code: 'ACACIA', name: 'Acacia Assurance' },
          { id: BAOBAB, code: 'BAOBAB', name: 'Baobab Health' },
        ])
      case 'GET /api/v1/claims/queue':
        return page([state.claim])
      case `GET /api/v1/claims/${CLAIM}`:
        return reply(state.claim)
      case `GET /api/v1/claims/${CLAIM}/history`:
        return page([{ from: 'SUBMITTED', to: 'UNDER_REVIEW', actorRole: 'ADJUSTER', reason: 'review started', changedAt: '2026-12-02T10:00:00Z' }])
      case `GET /api/v1/claims/${CLAIM}/documents`:
        return page([{ id: 'doc-1', fileName: 'invoice.pdf', docType: 'INVOICE', sizeBytes: 2048, uploadedAt: '2026-12-02T08:30:00Z' }])
      case `POST /api/v1/claims/${CLAIM}/start-review`:
        return move('UNDER_REVIEW', { amountEligible: 4000 })
      case `POST /api/v1/claims/${CLAIM}/approve`:
        return move('PAYOUT_PENDING', { amountApproved: body.approvedAmount ?? 4000 })
      case `POST /api/v1/claims/${CLAIM}/reject`:
        return move('REJECTED', { decisionReason: body.reason })
      case `POST /api/v1/claims/${CLAIM}/request-info`:
        return move('INFO_REQUESTED', { decisionReason: body.message })
      case 'GET /api/v1/admin/plans':
        return page([state.plan])
      case 'POST /api/v1/admin/plans/plan-1/publish':
        state.plan = { ...state.plan, status: 'PUBLISHED' }
        return reply(state.plan)
      case 'POST /api/v1/admin/plans/plan-1/retire':
        state.plan = { ...state.plan, status: 'RETIRED' }
        return reply(state.plan)
      case `POST /api/v1/admin/insurers/${ACACIA}/plans/import`:
        return path.endsWith('dryRun=true') ? reply({ outcome: 'VALIDATED', plan: null }) : reply({ outcome: 'CREATED', plan: state.plan }, 201)
      case 'POST /api/v1/admin/insurers':
      case 'POST /api/v1/admin/users':
        return reply({ id: 'new', ...body }, 201)
      case 'GET /api/v1/payments/payouts':
      case 'GET /api/v1/payments/refunds':
        return reply(state.payment)
      case 'POST /api/v1/payments/pay-1/retry-payout':
      case 'POST /api/v1/payments/pay-1/retry-refund':
        state.payment = { ...state.payment, status: state.provider }
        return reply(state.payment)
    }
    return refuse(404, 'NOT_FOUND')
  }
  net.fetch = async (path, init) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      path,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      key: new Headers(init?.headers).get('Idempotency-Key'),
    }
    state.calls.push(call)
    const instead = state.before?.(call)
    if (instead) return instead
    const response = answer(call)
    state.after?.(call)
    return response
  }
  return state
}
const writes = () => db.calls.filter((call) => call.method === 'POST')

function open(user: typeof adjuster | typeof platform, hash = '#/') {
  window.location.hash = hash
  return render(<StaffDashboard user={user} onLogout={() => undefined} />)
}
const button = (name: string | RegExp) => screen.findByRole('button', { name })
/** Clicks a button on the page, then the one that confirms it. */
async function confirm(ask: string | RegExp, action: string) {
  await userEvent.click(await button(ask))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: action }))
}

beforeEach(() => {
  window.scrollTo = () => undefined
  db = backend()
})
afterEach(() => {
  cleanup()
  window.location.hash = ''
})

describe('queue', () => {
  it('shows an adjuster claims without health details or full member numbers', async () => {
    open(adjuster)
    expect(await screen.findByText('CLM-ACACIA-2026-000001')).toBeTruthy()
    expect(screen.getByText('Flagged')).toBeTruthy()
    expect(document.body.textContent).not.toContain('Private health story')
    expect(document.body.textContent).not.toContain('POL-ACACIA-2026-000001-01')
    const nav = within(screen.getByRole('navigation', { name: 'Main' }))
    expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual(['Claims'])
  })

  it('does not load an admin page for an adjuster', async () => {
    open(adjuster, '#/recovery')
    expect(await screen.findByRole('heading', { name: 'Claims queue' })).toBeTruthy()
    expect(db.calls.some((call) => /payments|admin/.test(call.path))).toBe(false)
  })

  it('filters by status', async () => {
    open(adjuster)
    await userEvent.selectOptions(await screen.findByLabelText('Show'), 'PAYOUT_FAILED')
    await waitFor(() => expect(db.calls.at(-1)!.path).toContain('status=PAYOUT_FAILED'))
  })
})

describe('claim decisions', () => {
  const hash = `#/claims/${CLAIM}`

  it('shows the evidence and reveals the member number on request', async () => {
    open(adjuster, hash)
    expect(await screen.findByText('Private health story')).toBeTruthy()
    expect(await screen.findByText(/invoice\.pdf/)).toBeTruthy()
    expect(screen.queryByText('POL-ACACIA-2026-000001-01')).toBeNull()
    await userEvent.click(await button('Show member number'))
    expect(screen.getByText('POL-ACACIA-2026-000001-01')).toBeTruthy()
  })

  it('approves the full payable amount only after confirmation, and once', async () => {
    open(adjuster, hash)
    await userEvent.click(await screen.findByRole('radio', { name: 'Approve' }))
    await userEvent.click(screen.getByRole('radio', { name: /full payable/ }))
    await userEvent.click(await button('Review decision'))
    const dialog = within(await screen.findByRole('dialog'))
    expect(writes()).toHaveLength(0)
    await userEvent.dblClick(dialog.getByRole('button', { name: 'Approve and pay' }))
    expect(await screen.findByText(/Approved KES\s4,000\./)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]!.body).toEqual({})
    expect(await screen.findByText('No decision needed')).toBeTruthy()
  })

  it('needs a smaller amount and a reason for a partial approval', async () => {
    open(adjuster, hash)
    await userEvent.click(await screen.findByRole('radio', { name: 'Approve' }))
    await userEvent.click(screen.getByRole('radio', { name: /smaller amount/ }))
    await userEvent.type(screen.getByLabelText('Amount to approve (KES)'), '4500')
    await userEvent.click(await button('Review decision'))
    expect(screen.getByText(/Enter less than the payable estimate/)).toBeTruthy()
    expect(screen.getByText('Enter a reason.')).toBeTruthy()
    await userEvent.clear(screen.getByLabelText('Amount to approve (KES)'))
    await userEvent.type(screen.getByLabelText('Amount to approve (KES)'), '2500.50')
    await userEvent.type(screen.getByLabelText('Reason'), 'Two items are not covered')
    await confirm('Review decision', 'Approve and pay')
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]!.body).toEqual({ approvedAmount: 2500.5, reason: 'Two items are not covered' })
  })

  it('does not send a decision about a claim that changed', async () => {
    open(adjuster, hash)
    await userEvent.click(await screen.findByRole('radio', { name: 'Reject' }))
    await userEvent.type(screen.getByLabelText('Reason'), 'Not covered')
    db.claim = { ...db.claim, status: 'REJECTED', version: 4 }
    await confirm('Review decision', 'Reject claim')
    expect(await screen.findByText(/changed after you opened it/)).toBeTruthy()
    expect(writes()).toHaveLength(0)
    expect(screen.queryByRole('radio', { name: 'Reject' })).toBeNull()
  })

  it('keeps the answers when an amount is above the adjuster’s limit', async () => {
    db.before = (call) => (call.method === 'POST' ? refuse(403, 'ADMIN_APPROVAL_REQUIRED') : undefined)
    open(adjuster, hash)
    await userEvent.click(await screen.findByRole('radio', { name: 'Approve' }))
    await userEvent.click(screen.getByRole('radio', { name: /full payable/ }))
    await confirm('Review decision', 'Approve and pay')
    expect(await screen.findByText(/above your approval limit/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('SERVER TEXT')
    expect((screen.getByRole('radio', { name: 'Approve' }) as HTMLInputElement).checked).toBe(true)
  })

  it('reads the claim again, and does not resend, when the answer is lost', async () => {
    db.after = (call) => {
      if (call.method === 'POST') throw new Error('connection lost')
    }
    open(adjuster, hash)
    await userEvent.click(await screen.findByRole('radio', { name: 'Ask for information' }))
    await userEvent.type(screen.getByLabelText('What do you need?'), 'The full invoice')
    await confirm('Review decision', 'Send request')
    expect(await screen.findByText(/We lost the answer.*Waiting for customer/)).toBeTruthy()
    expect(writes()).toHaveLength(1)
  })

  it('blocks decisions while the claim may be out of date', async () => {
    open(adjuster, hash)
    await screen.findByRole('radio', { name: 'Reject' })
    db.before = () => refuse(503, '')
    await userEvent.click(screen.getAllByRole('button', { name: 'Refresh' }).at(-1)!)
    expect((await screen.findAllByText('This page may be out of date')).length).toBeGreaterThan(0)
    expect(((await button('Review decision')) as HTMLButtonElement).disabled).toBe(true)
  })

  it('starts a review and shows the estimate', async () => {
    db.claim = { ...db.claim, status: 'SUBMITTED', amountEligible: null }
    open(adjuster, hash)
    await confirm('Start review', 'Start review')
    expect(await screen.findByText('Payable estimate')).toBeTruthy()
    expect(await screen.findByRole('radio', { name: 'Approve' })).toBeTruthy()
  })
})

describe('plans', () => {
  it('publishes and then offers to retire', async () => {
    open(admin, '#/plans')
    await confirm('Publish Acacia Standard, version 2', 'Publish version')
    expect(await screen.findByText('Acacia Standard, version 2 is published.')).toBeTruthy()
    expect(await button('Retire Acacia Standard, version 2')).toBeTruthy()
    expect(db.calls.filter((call) => call.path.includes('admin/plans?')).every((call) => !call.path.includes('insurerId'))).toBe(true)
  })

  it('refreshes the list when a plan is no longer a draft', async () => {
    open(admin, '#/plans')
    await button('Publish Acacia Standard, version 2')
    db.plan = { ...db.plan, status: 'RETIRED' }
    db.before = (call) => (call.method === 'POST' ? refuse(409, 'PLAN_NOT_DRAFT') : undefined)
    await confirm('Publish Acacia Standard, version 2', 'Publish version')
    expect(await screen.findByText(/no longer a draft/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Publish Acacia/ })).toBeNull()
  })

  const file = () => new File(['{"insurer":{"code":"ACACIA"},"plan":{"code":"STANDARD","name":"Acacia Standard","version":2}}'], 'plan.json', { type: 'application/json' })

  it('checks a document before it can be saved', async () => {
    open(admin, '#/plans/import')
    await userEvent.upload(await screen.findByLabelText('Plan document'), file())
    expect(await screen.findByText('Acacia Standard (STANDARD)')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save as draft' })).toBeNull()
    await userEvent.click(await button('Check document'))
    await confirm('Save as draft', 'Save draft')
    expect(await screen.findByText(/was saved as a draft/)).toBeTruthy()
    expect(writes().map((call) => call.path.split('?')[1])).toEqual(['dryRun=true', 'dryRun=false'])
  })

  it('lists what is wrong with a document', async () => {
    db.before = (call) =>
      call.method === 'POST' ? refuse(422, 'PLAN_INVALID', [{ code: 'SCHEMA', path: '/plan/version', message: 'must be positive' }]) : undefined
    open(admin, '#/plans/import')
    await userEvent.upload(await screen.findByLabelText('Plan document'), file())
    await screen.findByText('Acacia Standard (STANDARD)')
    await userEvent.click(await button('Check document'))
    expect(await screen.findByText('/plan/version')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save as draft' })).toBeNull()
  })
})

describe('insurers and team', () => {
  it('lets a platform admin add an insurer', async () => {
    open(platform, '#/insurers')
    await userEvent.type(await screen.findByLabelText('Name'), 'Mvule Health')
    await userEvent.type(screen.getByLabelText('Code'), 'mvule')
    await confirm('Add insurer', 'Add insurer')
    await waitFor(() => expect(writes()[0]?.body).toEqual({ code: 'MVULE', name: 'Mvule Health' }))
  })

  async function fill() {
    await userEvent.type(await screen.findByLabelText('First name'), 'Asha')
    await userEvent.type(screen.getByLabelText('Last name'), 'Njeri')
    await userEvent.type(screen.getByLabelText('Work email'), 'asha@example.com')
    await userEvent.type(screen.getByLabelText('First password'), 'a-long-enough-password')
  }

  it('creates staff only for an insurer admin’s own insurer, then forgets the password', async () => {
    open(admin, '#/team')
    await fill()
    expect(screen.queryByLabelText('Insurer')).toBeNull()
    expect(screen.queryByRole('radio', { name: /Platform/ })).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: /Adjuster/ }))
    await confirm('Create account', 'Create account')
    expect(await screen.findByText(/account for Asha Njeri is ready/)).toBeTruthy()
    expect(writes()[0]!.body).toMatchObject({ role: 'ADJUSTER', insurerId: ACACIA })
    expect((screen.getByLabelText('First password') as HTMLInputElement).value).toBe('')
  })

  it('makes a platform admin choose an insurer for an insurer admin', async () => {
    open(platform, '#/team')
    await fill()
    await userEvent.click(screen.getByRole('radio', { name: /Insurer admin/ }))
    await userEvent.click(await button('Create account'))
    expect(await screen.findByText('Choose an insurer.', { selector: '.dash-field-error' })).toBeTruthy()
    await userEvent.selectOptions(screen.getByLabelText('Insurer'), BAOBAB)
    await confirm('Create account', 'Create account')
    await waitFor(() => expect(writes()[0]?.body).toMatchObject({ role: 'ADMIN', insurerId: BAOBAB }))
  })
})

describe('payment recovery', () => {
  const hash = `#/recovery/${CLAIM}`

  it('retries a failed payout once with a key', async () => {
    open(admin, hash)
    await confirm('Retry payout', 'Send payout')
    expect(await screen.findByText(/The payout was sent/)).toBeTruthy()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]!.key).toMatch(/^[0-9a-f]{32}$/)
    expect(screen.queryByRole('button', { name: 'Retry payout' })).toBeNull()
  })

  it('reuses the key after a lost answer and a new one after a refusal', async () => {
    let lose = true
    db.before = (call) => {
      if (call.method === 'POST' && lose) throw new Error('connection lost')
      return undefined
    }
    db.provider = 'FAILED'
    open(admin, hash)
    await confirm('Retry payout', 'Send payout')
    expect(await screen.findByText(/could not confirm the result/)).toBeTruthy()
    lose = false
    await confirm('Repeat the same attempt', 'Send payout')
    expect(await screen.findByText(/refused the payout again/)).toBeTruthy()
    await confirm('Retry payout', 'Send payout')
    await waitFor(() => expect(writes()).toHaveLength(3))
    const [first, second, third] = writes().map((call) => call.key)
    expect(second).toBe(first)
    expect(third).not.toBe(first)
  })

  it('sends nothing when the payout is no longer failed', async () => {
    open(admin, hash)
    await button('Retry payout')
    db.payment = { ...db.payment, status: 'SUCCEEDED' }
    await confirm('Retry payout', 'Send payout')
    expect(await screen.findByText(/nothing was sent/)).toBeTruthy()
    expect(writes()).toHaveLength(0)
  })

  it('finds a refund by policy ID and retries it', async () => {
    open(admin, '#/recovery')
    await userEvent.type(await screen.findByLabelText('Policy ID'), 'POL-1')
    await userEvent.click(await button('Find refund'))
    expect(await screen.findByText(/Enter the full policy ID/)).toBeTruthy()
    await userEvent.clear(screen.getByLabelText('Policy ID'))
    await userEvent.type(screen.getByLabelText('Policy ID'), POLICY)
    await userEvent.click(await button('Find refund'))
    await confirm('Retry refund', 'Send refund')
    expect(await screen.findByText('The refund was sent.')).toBeTruthy()
    expect(writes()[0]!.path).toBe('/api/v1/payments/pay-1/retry-refund')
  })
})

describe('unfinished forms', () => {
  it.each([
    ['#/team', 'First name', 'The new account is not created.'],
    ['#/insurers', 'Name', 'The new insurer is not added.'],
  ])('asks before %s is left with answers in it', async (hash, field, text) => {
    open(platform, hash)
    const name = (await screen.findByLabelText(field)) as HTMLInputElement
    expect(asksBeforeReload()).toBe(false)
    await userEvent.type(name, 'Made up')
    expect(asksBeforeReload()).toBe(true)
    await userEvent.click(screen.getByRole('link', { name: 'Plans' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Leave without saving?' }))
    expect(dialog.getByText(new RegExp(text))).toBeTruthy()
    await userEvent.click(dialog.getByRole('button', { name: 'Keep editing' }))
    // Without a way back in the history, the address is put right after a moment.
    await waitFor(() => expect(window.location.hash).toBe(hash), { timeout: 2000 })
    expect(name.value).toBe('Made up')

    await userEvent.click(screen.getByRole('link', { name: 'Plans' }))
    await userEvent.click(await button('Leave and discard'))
    expect(await screen.findByRole('heading', { name: 'Plans' })).toBeTruthy()
    expect(asksBeforeReload()).toBe(false)
  })

  it('stops asking when the workspace closes', async () => {
    const { unmount } = open(platform, '#/insurers')
    await userEvent.type(await screen.findByLabelText('Name'), 'Made up')
    expect(asksBeforeReload()).toBe(true)
    unmount()
    expect(asksBeforeReload()).toBe(false)
  })
})
