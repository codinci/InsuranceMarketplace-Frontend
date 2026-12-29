// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { createApi, type Plan } from './dashboard-data'
import { PlansPage } from './dashboard-views'
import { findPlans, newPlanView } from './plan-finder'
import { pageOf } from './test-pages'

afterEach(cleanup)

const INSURERS = Array.from({ length: 20 }, (_, i) => ({ id: `i${i}`, code: `INS_${i}`, name: `Insurer ${String.fromCharCode(65 + i)}` }))
const COVERS = [['INPATIENT'], ['INPATIENT', 'DENTAL'], ['INPATIENT', 'MATERNITY']]
/** In the order of their insurers, as the gateway lists them. The last insurer sells nothing. */
const market = (count: number): Plan[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i}`, insurerCode: `INS_${Math.floor((i * 19) / count)}`, code: `C${i}`, name: `Plan ${i}`, productName: '', currency: 'KES', saleTo: null,
    modules: COVERS[i % 3]!.map((code, n) => ({ code, mandatory: n === 0, options: [] })),
  }))

function shop(plans: Plan[], insurers = INSURERS) {
  const asked: string[] = []
  /** Pages that wait until the test lets them go, and what they then answer. */
  const held = new Map<string, (status?: number) => void>()
  const hold = new Set<string>()
  const api = createApi(async (path) => {
    const [, code, page] = /\/(?:insurers\/([^/?]+)\/)?\w+\?page=(\d+)/.exec(path)!
    const name = path.startsWith('/api/v1/insurers?') ? 'insurers' : `${code ?? 'all'}:${page}`
    asked.push(name)
    const status = hold.has(name) ? await new Promise<number | undefined>((done) => held.set(name, done)) : 200
    if (status && status !== 200) return new Response('{}', { status })
    const list: unknown[] = name === 'insurers' ? insurers : plans.filter((plan) => !code || plan.insurerCode === code)
    return new Response(JSON.stringify(pageOf(list.slice(Number(page) * 100, Number(page) * 100 + 100), { page: Number(page), total: list.length })))
  })
  return {
    api, asked, hold,
    async release(name: string, status?: number) {
      await waitFor(() => expect(held.has(name)).toBe(true))
      hold.delete(name)
      await act(async () => held.get(name)!(status))
      held.delete(name)
    },
  }
}
const rows = () => screen.queryAllByRole('link', { name: /^See cover of/ }).length
const tick = (name: string) => screen.getByRole('checkbox', { name: `Compare ${name}` })
const search = () => screen.getByRole('searchbox', { name: 'Search by plan, insurer or cover' })
/** The line above the list. The same words are in a status beside it. */
const line = (words: string) => screen.findByText(words, { selector: '[tabindex]' })
const text = () => document.body.textContent!

describe('finding plans', () => {
  it('wants every word, somewhere in what a row shows, whatever its capitals and accents', () => {
    const [plan] = market(1)
    const plans = [{ ...plan!, id: 'x', name: 'Zuri Familia Económica' }, { ...plan!, id: 'y', name: 'Zuri Solo', insurerCode: 'GONE_CO' }]
    const find = (query: string) => findPlans(plans, query, { insurers: INSURERS }).map(({ id }) => id)
    expect(find('  ')).toEqual(['x', 'y'])
    expect(find('ECONOMICA zuri')).toEqual(['x'])
    expect(find('insurer a inpat')).toEqual(['x'])
    expect(find('gone co')).toEqual(['y'])
    expect(find('zuri dental')).toEqual([])
  })
})

describe('the plan list', () => {
  it('shows the first plans of a long list, and more when asked, from where the customer was', async () => {
    const { api, asked } = shop(market(230))
    const ui = userEvent.setup()
    render(<PlansPage api={api} view={newPlanView()} />)
    await line('Showing 50 of 230 plans.')
    expect(rows()).toBe(50)
    expect(asked).toEqual(['insurers', 'all:0'])
    for (const [from, to] of [[50, 100], [100, 150], [150, 200], [200, 230]]) {
      await ui.click(screen.getByRole('button', { name: 'Show more plans' }))
      await waitFor(() => expect(rows()).toBe(to))
      await waitFor(() => expect(document.activeElement?.textContent).toBe(`Plan ${from}`))
    }
    expect(screen.queryByRole('button', { name: /more plans/ })).toBeNull()
    expect(asked).toEqual(['insurers', 'all:0', 'all:1', 'all:2'])
  })

  it('never says that nothing matches before it has seen every plan', async () => {
    const plans = market(300)
    plans[299]!.name = 'Tumaini Coast'
    const { api, hold, release } = shop(plans)
    hold.add('all:1').add('all:2')
    const ui = userEvent.setup()
    render(<PlansPage api={api} view={newPlanView()} />)
    await line('Showing 50 of 300 plans.')
    await ui.type(search(), 'tumaini')
    await line('0 matching plans so far. 100 of 300 plans searched…')
    expect(screen.getAllByRole('status').map((entry) => entry.textContent)).toContain('Searching all plans…')
    expect(text()).not.toContain('No plans match')
    await release('all:1')
    await line('0 matching plans so far. 200 of 300 plans searched…')
    expect(text()).not.toContain('No plans match')
    await release('all:2')
    expect(await screen.findByRole('link', { name: 'See cover of Tumaini Coast' })).toBeTruthy()
    expect(document.activeElement).toBe(search())
    await ui.type(search(), 'x')
    expect(await screen.findByText('No plans match “tumainix”')).toBeTruthy()
    await ui.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(rows()).toBe(50)
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Insurer' }))
  })

  it('keeps what it found when the rest fails, says so, and goes on from there', async () => {
    const { api, asked, hold, release } = shop(market(300))
    hold.add('all:1')
    const ui = userEvent.setup()
    render(<PlansPage api={api} view={newPlanView()} />)
    await line('Showing 50 of 300 plans.')
    await ui.type(search(), 'plan 29')
    await release('all:1', 503)
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn’t load the rest of the plans')
    await line('1 matching plan so far. 100 of 300 plans searched')
    expect(rows()).toBe(1)
    await ui.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    // 29, 129, 229 and 290 to 299.
    await waitFor(() => expect(rows()).toBe(13))
    expect(document.activeElement?.textContent).toBe('13 matching plans.')
    expect(asked).toEqual(['insurers', 'all:0', 'all:1', 'all:1', 'all:2'])
  })

  it('reads the list of the chosen insurer alone, and searches only that', async () => {
    const { api, asked } = shop(market(500))
    const ui = userEvent.setup()
    render(<PlansPage api={api} view={newPlanView()} />)
    const insurer = await screen.findByRole('combobox', { name: 'Insurer' })
    await ui.selectOptions(insurer, 'Insurer S')
    const own = market(500).filter((plan) => plan.insurerCode === 'INS_18')
    await line(`${own.length} plans.`)
    expect(rows()).toBe(own.length)
    await ui.type(search(), 'maternity')
    const matching = own.filter((plan) => plan.modules.some(({ code }) => code === 'MATERNITY')).length
    await waitFor(() => expect(rows()).toBe(matching))
    expect(asked).toEqual(['insurers', 'all:0', 'INS_18:0'])
    await ui.clear(search())
    // This one is in the market and sells nothing today.
    await ui.selectOptions(insurer, 'Insurer T')
    expect(await screen.findByText(/Insurer T has no plans on sale today/)).toBeTruthy()
  })

  it('never hides a ticked plan behind a filter, and finds the list as it was after another page', async () => {
    const { api } = shop(market(500))
    const view = newPlanView()
    const ui = userEvent.setup()
    const first = render(<PlansPage api={api} view={view} />)
    const kept = () => screen.getByText(/not in this list$/).closest('details')!.textContent
    await ui.selectOptions(await screen.findByRole('combobox', { name: 'Insurer' }), 'Insurer S')
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Compare Plan 499' })).toBeTruthy())
    await ui.click(tick('Plan 499'))
    await ui.selectOptions(screen.getByRole('combobox', { name: 'Insurer' }), 'All insurers')
    await ui.click(tick('Plan 0'))
    expect(kept()).toContain('1 ticked plan is not in this list')
    expect(kept()).toContain('Plan 499 Insurer S')
    await ui.type(search(), 'dental')
    await waitFor(() => expect(kept()).toContain('Plan 0'))
    expect(screen.getByRole('link', { name: 'Compare 2 plans' }).getAttribute('href')).toBe('#/plans/compare/p499,p0')

    first.unmount()
    render(<PlansPage api={api} view={view} />)
    expect(((await screen.findByRole('searchbox')) as HTMLInputElement).value).toBe('dental')
    expect(screen.getByRole('link', { name: 'Compare 2 plans' })).toBeTruthy()
    await ui.click(screen.getByText(/not in this list$/))
    await ui.click(screen.getByRole('button', { name: 'Remove Plan 499' }))
    expect(screen.queryByRole('link', { name: /^Compare/ })).toBeNull()
    expect(document.activeElement?.textContent).toMatch(/matching plans/)
  })

  it('offers no tools that a small catalogue does not need', async () => {
    const { api } = shop(market(4), INSURERS.slice(0, 1))
    render(<PlansPage api={api} view={newPlanView()} />)
    await waitFor(() => expect(rows()).toBe(4))
    expect(screen.queryByRole('search')).toBeNull()
  })

  it('says that nothing is on sale only when the server does', async () => {
    const { api, hold, release } = shop([])
    hold.add('all:0')
    const ui = userEvent.setup()
    render(<PlansPage api={api} view={newPlanView()} />)
    await release('all:0', 503)
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn’t load plans')
    expect(text()).not.toContain('No plans on sale')
    await ui.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No plans on sale')).toBeTruthy()
  })
})
