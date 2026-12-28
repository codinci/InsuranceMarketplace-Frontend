import { describe, expect, it } from 'vitest'
import type { User } from './auth'
import {
  amountError,
  createStaffApi,
  masked,
  parseStaffRoute,
  readPlan,
  sectionsFor,
  StaffError,
  staffErrors,
} from './staff-data'

const ID = '6f1d2c3e-1111-4a2b-9c3d-000000000001'
const user = (roles: string[], insurerId: string | null): User => ({
  id: 'u1',
  email: 'staff@example.com',
  firstName: 'Sam',
  lastName: 'Mwangi',
  roles,
  insurerId,
})
const adjuster = user(['ADJUSTER'], ID)
const admin = user(['ADMIN'], ID)
const platform = user(['ADMIN'], null)

describe('roles and routes', () => {
  it('offers each role only its own sections', () => {
    expect(sectionsFor(adjuster)).toEqual(['claims'])
    expect(sectionsFor(admin)).toEqual(['claims', 'plans', 'team', 'recovery'])
    expect(sectionsFor(platform)).toContain('insurers')
    expect(sectionsFor(user(['ADJUSTER'], null))).toEqual(['claims'])
  })

  it('sends a page the role cannot use back to the queue', () => {
    expect(parseStaffRoute('#/recovery', adjuster)).toEqual({ section: 'claims' })
    expect(parseStaffRoute('#/insurers', admin)).toEqual({ section: 'claims' })
    expect(parseStaffRoute('#/plans/import', admin)).toEqual({ section: 'plans', action: 'import' })
    expect(parseStaffRoute(`#/claims/${ID}`, adjuster)).toEqual({ section: 'claims', id: ID })
  })

  it('never builds a request from an id that is not one', () => {
    expect(parseStaffRoute('#/claims/..', adjuster)).toEqual({ section: 'claims' })
    expect(parseStaffRoute('#/claims/queue', adjuster)).toEqual({ section: 'claims' })
  })
})

describe('client', () => {
  const answer = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })

  it('uses our words for a refusal, never the server’s', async () => {
    const api = createStaffApi(answer({ code: 'ADMIN_APPROVAL_REQUIRED', detail: 'SERVER TEXT' }, 403))
    const error = await api.decide(ID, { kind: 'approve' }).catch((cause: unknown) => cause as StaffError)
    expect(error).toMatchObject({ code: 'ADMIN_APPROVAL_REQUIRED', uncertain: false })
    expect((error as StaffError).message).toMatch(/approval limit/)
  })

  it('knows when a change may still have happened', () => {
    expect(new StaffError(0).uncertain).toBe(true)
    expect(new StaffError(504).uncertain).toBe(true)
    expect(new StaffError(503, 'POLICY_UNAVAILABLE').uncertain).toBe(false)
    expect(new StaffError(409, 'INVALID_TRANSITION').uncertain).toBe(false)
  })

  it('sends the plan document exactly as written', async () => {
    let sent: unknown
    const api = createStaffApi(async (_path, init) => {
      sent = init?.body
      return new Response('{"outcome":"VALIDATED","plan":null}')
    })
    await api.importPlan(ID, '{ "rate": 1.10 }', true)
    expect(sent).toBe('{ "rate": 1.10 }')
  })

  it('refuses a document link that is not a web address', async () => {
    await expect(createStaffApi(answer({ url: 'javascript:alert(1)' })).documentUrl(ID, ID)).rejects.toThrow()
  })
})

describe('input rules', () => {
  it('accepts only a smaller amount with two decimals at most', () => {
    expect(amountError('2500.50', 3000)).toBe('')
    for (const value of ['', '0', '-5', '1e3', '10.555', '3000', '3001']) expect(amountError(value, 3000)).not.toBe('')
  })

  it('requires an insurer unless a platform admin creates one like themselves', () => {
    const input = { firstName: 'A', lastName: 'B', email: 'a@example.com', password: 'a-long-enough-password', insurerId: null }
    expect(staffErrors({ ...input, role: 'ADMIN' }, true)).toEqual({})
    expect(staffErrors({ ...input, role: 'ADMIN' }, false)).toHaveProperty('insurerId')
    expect(staffErrors({ ...input, role: 'ADJUSTER' }, true)).toHaveProperty('insurerId')
    expect(staffErrors({ ...input, role: 'ADMIN', password: 'é'.repeat(40) }, true)).toHaveProperty('password')
  })

  it('checks the plan file before sending it', () => {
    expect(readPlan('a.json', 'not json')).toMatch(/not valid JSON/)
    expect(readPlan('a.json', `"${'x'.repeat(256 * 1024)}"`)).toMatch(/256 KB/)
    expect(readPlan('a.json', '{"insurer":{"code":"ACACIA"},"plan":{"code":"LITE","name":"Lite","version":2}}')).toMatchObject({
      insurerCode: 'ACACIA',
      version: '2',
    })
  })

  it('masks identifiers', () => {
    expect(masked('MEM-ACACIA-0042')).toBe('••••0042')
    expect(masked('M-1')).toBe('••••')
    expect(masked(null)).toBe('Not set')
  })
})
