/** Finding a plan among many: the insurer, the search, and a list that is on screen long before all of it has been read. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ChevronDown, CircleAlert, RotateCw } from 'lucide-react'
import { count, DashboardError, humanise, insurerName, type Api, type Catalogue, type Insurer, type Plan } from './dashboard-data'
import { useResource } from './dashboard-parts'
import type { SoFar } from './paging'
import { MOST_COMPARED } from './servicing'

/** How many plans to draw at a time. Drawing hundreds of rows takes a phone longer than fetching them. */
export const ROWS = 50
/** With fewer plans than this, looking is quicker than searching. */
const WORTH_A_SEARCH = 12
/** How long to wait for the next letter. */
const TYPING = 250

/** What a short list needs to know about a plan, so it can name one that is not in the list on screen. */
export type Ticked = Pick<Plan, 'id' | 'name' | 'insurerCode'>
/** What was chosen on the plan list. It outlives the page, so Back from a plan returns to the same list. */
export type PlanView = { insurer: string; query: string; rows: number; searchable: boolean; ticked: Ticked[] }
export const newPlanView = (ticked: Ticked[] = []): PlanView => ({ insurer: '', query: '', rows: ROWS, searchable: false, ticked })

/** Without capitals and accents, so nobody has to know how a name is written. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Every word has to be somewhere in what the row shows: the plan, its insurer or the parts of its cover. */
export function findPlans(plans: Plan[], query: string, catalogue?: Pick<Catalogue, 'insurers'>): Plan[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return plans
  const names = new Map(catalogue?.insurers.map(({ code, name }) => [code, name]))
  return plans.filter((plan) => {
    const text = plain([plan.name, names.get(plan.insurerCode) ?? humanise(plan.insurerCode), ...plan.modules.map(({ code }) => humanise(code))].join(' '))
    return words.every((word) => text.includes(word))
  })
}

type Reading = { soFar?: SoFar<Plan>; error?: string; retry: () => void }

/** Reads plans page by page until there are enough. What is here stays on screen while more arrive, and if that fails. */
function usePlans(api: Pick<Api, 'followPlans'>, insurer: string, enough: number): Reading {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ insurer: string; soFar?: SoFar<Plan>; error?: string }>({ insurer })
  // Before paint, so plans that are already here never show as loading.
  useLayoutEffect(() => {
    let current = true
    const leave = new AbortController()
    const put = (next: { soFar?: SoFar<Plan>; error?: string }) =>
      current && setState((old) => ({ insurer, soFar: old.insurer === insurer ? old.soFar : undefined, error: undefined, ...next }))
    put({})
    api.followPlans(insurer || undefined, enough, (soFar) => put({ soFar }), leave.signal).catch((error: unknown) =>
      put({ error: (error instanceof DashboardError ? error : new DashboardError(500)).message }),
    )
    return () => {
      current = false
      leave.abort()
    }
  }, [api, insurer, enough, attempt])
  return { ...(state.insurer === insurer ? state : {}), retry: () => setAttempt((n) => n + 1) }
}

export type Finder = ReturnType<typeof usePlanFinder>

export function usePlanFinder(api: Pick<Api, 'followPlans' | 'insurers'>, view: PlanView) {
  const [insurer, setInsurer] = useState(view.insurer)
  const [query, setQuery] = useState(view.query)
  /** The query that the list answers, a moment behind the one in the field. */
  const [sought, seek] = useState(view.query.trim())
  const [rows, setRows] = useState(view.rows)
  const [ticked, setTicked] = useState(view.ticked)
  const insurers = useResource('insurers', api.insurers)
  // Only the whole list can say how many plans match, or that none does.
  const plans = usePlans(api, insurer, sought ? Infinity : rows)
  const { soFar, error } = plans
  if (soFar && !insurer && soFar.total > WORTH_A_SEARCH) view.searchable = true
  Object.assign(view, { insurer, query, rows, ticked })

  useEffect(() => {
    const next = query.trim()
    if (next === sought) return
    const timer = setTimeout(() => {
      seek(next)
      setRows(ROWS)
    }, TYPING)
    return () => clearTimeout(timer)
  }, [query, sought])

  const known = insurers.state === 'ready' ? insurers.data : []
  const found = findPlans(soFar?.items ?? [], sought, { insurers: known })
  // Once every plan is here, insurers that sell none are not worth offering.
  const sells = !insurer && soFar?.whole ? new Set(soFar.items.map((plan) => plan.insurerCode)) : undefined
  return {
    insurers,
    plans,
    insurer,
    query,
    sought,
    searchable: view.searchable,
    sellers: sells ? known.filter((entry) => sells.has(entry.code)) : known,
    catalogue: { insurers: known, plans: soFar?.items ?? [] } as Catalogue,
    shown: found.slice(0, rows),
    /** How many plans there are to show: all that match, or without a search all that the server counts. */
    total: sought || !soFar ? found.length : soFar.total,
    /** How many of them could be shown right away. */
    ready: found.length,
    /** More of the list is on its way. */
    busy: !error && !(soFar && (soFar.whole || (!sought && soFar.items.length >= rows))),
    ticked,
    pick(code: string) {
      setInsurer(code)
      setRows(ROWS)
    },
    type: setQuery,
    more: () => setRows((n) => n + ROWS),
    reset() {
      setInsurer('')
      setQuery('')
      seek('')
      setRows(ROWS)
    },
    toggle: ({ id, name, insurerCode }: Ticked) =>
      setTicked((all) =>
        all.some((plan) => plan.id === id)
          ? all.filter((plan) => plan.id !== id)
          : all.length < MOST_COMPARED ? [...all, { id, name, insurerCode }] : all,
      ),
  }
}

/** Only what helps with this list: no insurers to choose from when there is one, and no search for a handful of plans. */
export function FinderTools({ finder }: { finder: Finder }) {
  const id = useId()
  const tools = useRef<HTMLDivElement>(null)
  const { insurer, query, sellers } = finder
  if (sellers.length < 2 && !insurer && !finder.searchable) return null
  return (
    <div className="plan-tools" role="search" aria-label="Find a plan" ref={tools}>
      {(sellers.length > 1 || insurer) && (
        <div className="dash-field">
          <label htmlFor={`${id}-insurer`}>Insurer</label>
          <select id={`${id}-insurer`} value={insurer} onChange={(event) => finder.pick(event.target.value)}>
            <option value="">All insurers</option>
            {sellers.map((entry: Insurer) => (
              <option key={entry.code} value={entry.code}>
                {entry.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {finder.searchable && (
        <div className="dash-field">
          <label htmlFor={`${id}-query`}>Search by plan, insurer or cover</label>
          <input
            id={`${id}-query`}
            type="search"
            value={query}
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => finder.type(event.target.value)}
          />
        </div>
      )}
      {(insurer || query) && (
        <button
          type="button"
          className="dash-link"
          onClick={() => {
            finder.reset()
            // This button goes away with the filters.
            tools.current?.querySelector<HTMLElement>('select, input')?.focus()
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  )
}

/** Says how much of the list this is. A list that is still being read never counts as a final answer. */
export function FinderCount({ finder, place }: { finder: Finder; place?: RefObject<HTMLParagraphElement | null> }) {
  const { shown, total, sought, busy, plans } = finder
  const { soFar, error } = plans
  const what = sought ? 'matching plan' : 'plan'
  const unfinished = !!sought && !soFar?.whole
  const result = unfinished
    ? `${count(total, what)} so far.`
    : shown.length < total
      ? `Showing ${shown.length} of ${count(total, what)}.`
      : `${count(total, what)}.`
  const progress = !soFar ? 'Loading plans…' : `${result} ${soFar.items.length} of ${soFar.total} plans searched${error ? '' : '…'}`
  return (
    <div className="plan-count">
      <p ref={place} tabIndex={-1}>
        {unfinished || !soFar ? (error && !soFar ? '' : progress) : result}
      </p>
      {/* Each page that arrives changes the line above. Read aloud, that would talk over everything else. */}
      <p role="status" className="dash-sr">
        {busy ? (sought ? 'Searching all plans…' : 'Loading plans…') : unfinished || !soFar ? '' : result}
      </p>
    </div>
  )
}

/** The way on from the end of the list: more rows, or another try when the rest did not arrive. */
export function FinderMore({ finder, place }: { finder: Finder; place: RefObject<HTMLElement | null> }) {
  const { shown, total, plans } = finder
  /** Nothing more to show yet. */
  const waiting = finder.busy && finder.ready <= shown.length
  const button = useRef<HTMLButtonElement>(null)
  /** How many plans there were when more were asked for. */
  const asked = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (asked.current === undefined || (waiting && shown.length <= asked.current)) return
    const next = document.querySelectorAll<HTMLElement>('[data-plan]')[asked.current]
    asked.current = undefined
    // Go on at the first new plan, unless the customer has moved elsewhere. The button may be gone by now.
    if ([button.current, document.body, null].includes(document.activeElement as HTMLButtonElement)) next?.focus()
  }, [shown.length, waiting])
  if (plans.error !== undefined) {
    return (
      <div className="dash-error" role="alert">
        <CircleAlert size={20} aria-hidden="true" />
        <div>
          <strong>We couldn’t load {plans.soFar ? 'the rest of the plans' : 'plans'}</strong>
          <p>
            {plans.error} {plans.soFar && 'There may be more plans than this list shows.'}
          </p>
          <button
            type="button"
            className="dash-link"
            onClick={() => {
              plans.retry()
              // This button goes away while the list loads.
              place.current?.focus()
            }}
          >
            <RotateCw size={15} aria-hidden="true" /> Try again
          </button>
        </div>
      </div>
    )
  }
  if (!shown.length || shown.length >= total) return null
  return (
    <button
      type="button"
      className="dash-button plan-more"
      ref={button}
      aria-disabled={waiting}
      onClick={() => {
        if (waiting) return
        asked.current = shown.length
        finder.more()
      }}
    >
      {waiting ? 'Loading more plans…' : 'Show more plans'}
    </button>
  )
}

/** Plans that are ticked and that the list does not show now, so a filter never hides a choice. One line until opened. */
export function TickedElsewhere({ finder, place }: { finder: Finder; place: RefObject<HTMLElement | null> }) {
  const elsewhere = finder.ticked.filter((plan) => !finder.shown.some(({ id }) => id === plan.id))
  if (!elsewhere.length) return null
  return (
    <details className="plan-kept">
      <summary>
        <ChevronDown size={18} aria-hidden="true" />
        {elsewhere.length === 1 ? '1 ticked plan is' : `${elsewhere.length} ticked plans are`} not in this list
      </summary>
      <ul>
        {elsewhere.map((plan) => (
          <li key={plan.id}>
            <span>
              {plan.name} <small>{insurerName(plan.insurerCode, finder.catalogue)}</small>
            </span>
            <button
              type="button"
              className="dash-link"
              aria-label={`Remove ${plan.name}`}
              onClick={() => {
                finder.toggle(plan)
                place.current?.focus()
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** Why the list is empty. Only a list that was read to its end can say so. */
export function NoPlans({ finder }: { finder: Finder }) {
  const { insurer, sought, catalogue, plans } = finder
  if (finder.shown.length || !plans.soFar?.whole) return null
  const name = insurer && insurerName(insurer, catalogue)
  const [title, text] = sought
    ? [`No plans match “${sought}”`, `We searched every plan on sale${name ? ` from ${name}` : ''}. Check the spelling, try fewer words or clear the filters.`]
    : name
      ? ['No plans on sale', `${name} has no plans on sale today. Choose another insurer or clear the filters.`]
      : ['No plans on sale', 'Insurers have no plans on sale today. Please check back later.']
  return (
    <div className="dash-empty">
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  )
}
