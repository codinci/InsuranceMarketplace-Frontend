import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, CircleAlert, RotateCw } from 'lucide-react'
import {
  arrivedData,
  copayText,
  coverLine,
  coverProgress,
  DashboardError,
  formatDate,
  humanise,
  insurerName,
  limitText,
  money,
  phaseOf,
  planName,
  policyLabel,
  type Api,
  type Benefit,
  type Catalogue,
  type Label,
  type Member,
  type PlanDetail,
  type PolicyDetail,
  type PolicySummary,
  type Premium,
} from './dashboard-data'
import { insurerTheme, PHOTO_CREDITS } from './insurer-theme'

export type Resource<T> =
  | { state: 'loading' }
  | { state: 'error'; message: string; retry: () => void }
  | { state: 'ready'; data: T }

export const dataOf = <T,>(resource: Resource<T>): T | undefined =>
  resource.state === 'ready' ? resource.data : undefined

/** Loads again when the key changes. A result for an older key is never shown, and nothing waits for it any more. */
export function useResource<T>(key: string, load: (signal: AbortSignal) => Promise<T>): Resource<T> {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ token: string; data?: T; error?: string }>()
  const token = `${key}:${attempt}`
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  // Before paint, so data that is already here never shows as loading.
  useLayoutEffect(() => {
    let current = true
    const leave = new AbortController()
    const pending = load(leave.signal)
    const here = arrivedData(pending)
    if (here) {
      setResult({ token, data: here.data })
      return
    }
    pending.then(
      (data) => current && setResult({ token, data }),
      (error: unknown) =>
        current &&
        setResult({
          token,
          error: (error instanceof DashboardError ? error : new DashboardError(500)).message,
        }),
    )
    return () => {
      current = false
      leave.abort()
    }
    // The key names everything that load depends on.
  }, [token])
  if (result?.token !== token) return { state: 'loading' }
  if (result.error !== undefined) return { state: 'error', message: result.error, retry }
  return { state: 'ready', data: result.data as T }
}

const never = () => new Promise<never>(() => {})

/** The names behind the codes of policies that a page has read by itself. Undefined until they are here, or if they fail. */
export function useNames(api: Pick<Api, 'names'>, codes: string[]): Catalogue | undefined {
  const own = [...new Set(codes)].sort()
  return dataOf(useResource(`names:${own.join()}`, own.length ? (signal) => api.names(own, signal) : never))
}

export function Async<T>(props: {
  resource: Resource<T>
  what: string
  children: (data: T) => ReactNode
  rows?: number
}) {
  const { resource, what, children, rows = 3 } = props
  if (resource.state === 'loading') {
    return (
      <div className="dash-loading" role="status">
        <span className="dash-sr">Loading {what}</span>
        {Array.from({ length: rows }, (_, i) => (
          <i key={i} />
        ))}
      </div>
    )
  }
  if (resource.state === 'error') {
    return (
      <div className="dash-error" role="alert">
        <CircleAlert size={20} aria-hidden="true" />
        <div>
          <strong>We couldn’t load {what}</strong>
          <p>{resource.message}</p>
          <button type="button" className="dash-link" onClick={resource.retry}>
            <RotateCw size={15} aria-hidden="true" /> Try again
          </button>
        </div>
      </div>
    )
  }
  return <>{children(resource.data)}</>
}

export function Pill({ label }: { label: Label }) {
  return <span className={`dash-pill dash-${label.tone}`}>{label.text}</span>
}

export function PageHead(props: { title: string; text?: ReactNode; back?: { href: string; text: string }; children?: ReactNode }) {
  return (
    <div className="dash-head">
      {props.back && (
        <a className="dash-back" href={props.back.href}>
          <ArrowLeft size={17} aria-hidden="true" /> {props.back.text}
        </a>
      )}
      <div className="dash-head-row">
        <h1 tabIndex={-1}>{props.title}</h1>
        {props.children}
      </div>
      {props.text && <p>{props.text}</p>}
    </div>
  )
}

/** An insurer's name beside its picture, or beside its initial when it has none. */
export function InsurerTag({ code, name }: { code: string; name: string }) {
  const theme = insurerTheme(code)
  return (
    <span className="dash-insurer" data-insurer={theme}>
      <i aria-hidden="true">{theme === 'neutral' && name.charAt(0)}</i>
      {name}
    </span>
  )
}

/** Credits the photos of the insurers on show, where a license asks for it. */
export function PhotoCredits({ codes }: { codes: string[] }) {
  return [...new Set(codes.map(insurerTheme))].map((theme) => {
    const credit = PHOTO_CREDITS[theme]
    return (
      credit && (
        <p key={theme} className="dash-credit">
          Photo: <a href={credit.source} target="_blank" rel="noreferrer">{credit.text}</a>,{' '}
          <a href={credit.licenseUrl} target="_blank" rel="noreferrer">{credit.license}</a>
        </p>
      )
    )
  })
}

/** `note` is a few words about the section, at the far end of its heading. */
export function SectionHead({ title, href, more, note }: { title: string; href?: string; more?: string; note?: string }) {
  return (
    <div className="dash-section-head">
      <h2>{title}</h2>
      {note && <span>{note}</span>}
      {href && (
        <a className="dash-link" href={href}>
          {more}
        </a>
      )}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="dash-empty">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  )
}

/** Labels and values. `sum` lines amounts up on the right, for figures that add up. */
export function Facts({ items, sum }: { items: [string, ReactNode][]; sum?: boolean }) {
  return (
    <dl className={sum ? 'dash-facts dash-sum' : 'dash-facts'}>
      {items.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function PremiumFacts({ premium, more = [] }: { premium: Premium; more?: [string, ReactNode][] }) {
  const line = (code: string, amount: number): [string, ReactNode] => [humanise(code), money(amount, premium.currency)]
  return (
    <Facts
      sum
      items={[
        ...premium.modules.map((entry) => line(entry.module, entry.amount)),
        ...[...(premium.adjustments ?? []), ...(premium.levies ?? [])].map((entry) => line(entry.code, entry.amount)),
        ['Total a year', <strong>{money(premium.annualPremium, premium.currency)}</strong>],
        ...more,
      ]}
    />
  )
}

const ages = (range: { min: number; max: number }) => `${range.min} to ${range.max} years`

/** The ages and family size a plan accepts. */
export function ageLimits(who: NonNullable<PlanDetail['eligibility']>): [string, string][] {
  const facts: [string, string][] = []
  if (who.principalAge) facts.push(['Main member', ages(who.principalAge)])
  if (who.spouseAge) facts.push(['Spouse', ages(who.spouseAge)])
  if (who.childAge) {
    const student = who.childAge.maxIfStudent
    facts.push(['Children', ages(who.childAge) + (student != null ? `, or ${student} if a student` : '')])
  }
  if (who.maxChildren != null) facts.push(['Family size', `Up to ${who.maxChildren} ${who.maxChildren === 1 ? 'child' : 'children'}`])
  return facts
}

export function CoverTimeline({ policy, day }: { policy: PolicySummary; day: string }) {
  if (phaseOf(policy, day) !== 'active') return null
  const progress = coverProgress(policy, day)
  return (
    <progress
      className="dash-timeline"
      aria-label={`Day ${progress.day} of ${progress.total} of cover`}
      value={progress.day}
      max={progress.total}
    />
  )
}

export function PolicyCard(props: {
  policy: PolicySummary
  detail: Resource<PolicyDetail>
  catalogue?: Catalogue
  day: string
  onPage?: boolean
  /** The page title already names the plan. */
  titled?: boolean
}) {
  const { policy, catalogue, day } = props
  const detail = dataOf(props.detail)
  return (
    <article className="dash-policy" data-insurer={insurerTheme(policy.insurerCode)}>
      <div className="dash-photo">
        <div className="dash-policy-top">
          <span>{insurerName(policy.insurerCode, catalogue)}</span>
          <Pill label={policyLabel(policy, day)} />
        </div>
        {!props.titled && <h2>{planName(policy, catalogue)}</h2>}
        <p className="dash-policy-line">{coverLine(policy, day, detail)}</p>
        {!props.onPage && (
          <a className="dash-policy-link" href={`#/policies/${encodeURIComponent(policy.id)}`}>
            View policy
          </a>
        )}
      </div>
      <CoverTimeline policy={policy} day={day} />
      <dl className="dash-span">
        <div>
          <dt>{policy.status === 'CANCELLED' ? 'Original start' : 'Cover starts'}</dt>
          <dd>{formatDate(policy.startDate)}</dd>
        </div>
        <div>
          <dt>{policy.status === 'CANCELLED' ? 'Original end' : 'Cover ends'}</dt>
          <dd>{formatDate(policy.endDate)}</dd>
        </div>
        <div>
          <dt>Annual premium</dt>
          <dd>{money(policy.annualPremium, policy.currency)}</dd>
        </div>
        <div>
          <dt>Policy number</dt>
          <dd>{policy.policyNumber}</dd>
        </div>
      </dl>
      <PhotoCredits codes={[policy.insurerCode]} />
    </article>
  )
}

export function Members({ members }: { members: Member[] }) {
  return (
    <ul className="dash-members">
      {members.map((member) => (
        <li key={member.memberNumber}>
          <strong>
            {member.firstName} {member.lastName}
          </strong>
          <span>
            {member.relationship === 'PRINCIPAL' ? 'Main member' : humanise(member.relationship)} · {member.memberNumber}
          </span>
        </li>
      ))}
    </ul>
  )
}

const sameCopay = (a: Benefit['copay'], b: Benefit['copay']) => a?.type === b?.type && a?.value === b?.value
const inside = (benefit: Benefit): Benefit[] => (benefit.children ?? []).flatMap((child) => [child, ...inside(child)])

/**
 * One part of a plan or policy. Its main limit is always in view, and the smaller limits inside it open on request.
 * What the whole part has in common is said once at the top, so each line shows only what is different about it.
 */
export function CoverPart(props: {
  benefit: Benefit
  currency: string
  /** Leave out the name when a heading has just given it. */
  named?: boolean
  open?: boolean
  /** Papers matter once there is a policy to claim on. */
  papers?: boolean
}) {
  const { benefit, currency, named, papers } = props
  const all = inside(benefit)
  const scope = benefit.limit?.scope
  const scoped = all.filter((child) => child.limit?.scope)
  const alike = scope && scoped.some((child) => child.limit!.scope === scope)
  const who = scope === 'SHARED' ? 'shared by all members' : 'for each member'
  const notes = [
    alike && `Limits below are ${who}${scoped.some((child) => child.limit!.scope !== scope) ? ' unless a line says otherwise' : ''}.`,
    ...benefitNotes({ ...benefit, copay: null }, currency, papers).map((note) => `${note}.`),
  ].filter(Boolean)
  const limit = limitText(benefit.limit, currency)
  // In view even when closed: it matters when choosing.
  const share = copayText(benefit.copay, currency)
  const head = named || !limit ? [humanise(benefit.code), limit] : [limit, '']
  const summary = (
    <>
      <span>{head[0]}</span>
      {head[1] && <span>{head[1]}</span>}
      {share && <small>{share}</small>}
    </>
  )
  if (!notes.length && !all.length) return <div className="dash-part dash-part-flat">{summary}</div>
  return (
    <details className="dash-part" open={props.open}>
      <summary>
        <ChevronDown size={18} aria-hidden="true" />
        {summary}
      </summary>
      {notes.length > 0 && <p>{notes.join(' ')}</p>}
      {all.length > 0 && (
        <ul className="dash-benefits">
          {benefit.children!.map((child) => (
            <BenefitLine key={child.code} {...{ currency, papers, scope }} benefit={child} parent={benefit} copay={benefit.copay} />
          ))}
        </ul>
      )}
    </details>
  )
}

function benefitNotes(benefit: Benefit, currency: string, papers?: boolean): string[] {
  return [
    copayText(benefit.copay, currency),
    benefit.preAuthRequired ? 'Prior approval required' : '',
    papers && benefit.requiredDocuments?.length
      ? `To claim: ${benefit.requiredDocuments.map((code) => humanise(code).toLowerCase()).join(', ')}`
      : '',
  ].filter(Boolean)
}

function BenefitLine(props: {
  benefit: Benefit
  /** The nearest benefit above that has a limit of its own. */
  parent: Benefit
  copay: Benefit['copay']
  scope?: string | null
  currency: string
  papers?: boolean
}) {
  const { benefit, parent, copay, scope, currency, papers } = props
  const { limit } = benefit
  const own = benefit.copay && !sameCopay(benefit.copay, copay) ? benefit.copay : null
  const notes = benefitNotes({ ...benefit, copay: own }, currency, papers)
  const text = limitText(limit && limit.scope === scope ? { ...limit, scope: null } : limit, currency)
  return (
    <li>
      <div className="dash-benefit">
        <span>{humanise(benefit.code)}</span>
        <span>{text || (parent.limit ? `Within the ${humanise(parent.code).toLowerCase()} limit` : '')}</span>
        {notes.length > 0 && <small>{notes.join(' · ')}</small>}
      </div>
      {!!benefit.children?.length && (
        <ul>
          {benefit.children.map((child) => (
            <BenefitLine
              key={child.code}
              {...{ scope, currency, papers }}
              benefit={child}
              parent={text ? benefit : parent}
              copay={benefit.copay ?? copay}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

export type Tab = { id: string; title: string; content: ReactNode }

/** Groups a long page. The choice is kept with the page's place in the browser history, so Back returns to it. */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const [chosen, setChosen] = useState<string | undefined>(() =>
    typeof window === 'undefined' ? undefined : window.history.state?.tab,
  )
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const current = Math.max(0, tabs.findIndex((tab) => tab.id === chosen))
  function choose(id: string) {
    setChosen(id)
    window.history.replaceState({ ...window.history.state, tab: id }, '')
  }
  function onKeyDown(event: KeyboardEvent) {
    const last = tabs.length - 1
    const next = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    choose(tabs[next]!.id)
    buttons.current[next]?.focus()
  }
  return (
    <div className="dash-tabs">
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            ref={(button) => {
              buttons.current[i] = button
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-controls={`panel-${tab.id}`}
            aria-selected={i === current}
            tabIndex={i === current ? 0 : -1}
            onClick={() => choose(tab.id)}
          >
            {tab.title}
          </button>
        ))}
      </div>
      {tabs.map((tab, i) => (
        <div key={tab.id} role="tabpanel" id={`panel-${tab.id}`} aria-labelledby={`tab-${tab.id}`} hidden={i !== current}>
          {tab.content}
        </div>
      ))}
    </div>
  )
}

export function Terms(props: {
  waitingRules: { code: string; days: number }[] | null
  exclusions: string[] | null
  filingDeadlineDays: number | null
  cancellation: { noticeDays: number | null } | null
  /** One above the other, to stand beside something longer. */
  aside?: boolean
}) {
  const facts: [string, ReactNode][] = []
  if (props.filingDeadlineDays != null) facts.push(['Time to file a claim', `${props.filingDeadlineDays} days`])
  if (props.cancellation?.noticeDays != null) facts.push(['Notice to cancel', `${props.cancellation.noticeDays} days`])
  return (
    <div className={props.aside ? 'dash-beside dash-terms' : 'dash-columns'}>
      <section>
        <SectionHead title="Waiting periods" />
        {props.waitingRules?.length ? (
          <Facts items={props.waitingRules.map((rule) => [humanise(rule.code), `${rule.days} days`])} />
        ) : (
          <p>No waiting periods are listed.</p>
        )}
      </section>
      <section>
        <SectionHead title="The fine print" />
        {facts.length > 0 && <Facts items={facts} />}
        {!!props.exclusions?.length && (
          <>
            <h3>Not covered</h3>
            <ul className="dash-bullets">
              {props.exclusions.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}

/** Says plainly that a list of payments is not the whole list. */
export function PartialHistory() {
  return (
    <p className="dash-partial">
      <CircleAlert size={18} aria-hidden="true" />
      <span>
        <strong>This history is incomplete.</strong> Open Payments and choose Load more payments to see older ones.
      </span>
    </p>
  )
}
