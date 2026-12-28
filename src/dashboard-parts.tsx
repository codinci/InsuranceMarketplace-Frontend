import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, RotateCw } from 'lucide-react'
import {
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

/** Loads again when the key changes. A result for an older key is never shown. */
export function useResource<T>(key: string, load: () => Promise<T>): Resource<T> {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ token: string; data?: T; error?: string }>()
  const token = `${key}:${attempt}`
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  useEffect(() => {
    let current = true
    load().then(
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
    }
    // The key names everything that load depends on.
  }, [token])
  if (result?.token !== token) return { state: 'loading' }
  if (result.error !== undefined) return { state: 'error', message: result.error, retry }
  return { state: 'ready', data: result.data as T }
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

export function SectionHead({ title, href, more }: { title: string; href?: string; more?: string }) {
  return (
    <div className="dash-section-head">
      <h2>{title}</h2>
      {href && (
        <a className="dash-link" href={href}>
          {more} <ArrowRight size={16} aria-hidden="true" />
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

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="dash-facts">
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
  if (who.maxChildren != null) facts.push(['Most children', String(who.maxChildren)])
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
        <h2>{planName(policy, catalogue)}</h2>
        <p className="dash-policy-line">{coverLine(policy, day, detail)}</p>
        {!props.onPage && (
          <a className="dash-policy-link" href={`#/policies/${encodeURIComponent(policy.id)}`}>
            View policy <ArrowRight size={18} aria-hidden="true" />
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
          <span className="dash-initials" aria-hidden="true">
            {member.firstName.charAt(0)}
            {member.lastName.charAt(0)}
          </span>
          <div>
            <strong>
              {member.firstName} {member.lastName}
            </strong>
            <span>
              {member.relationship === 'PRINCIPAL' ? 'Main member' : humanise(member.relationship)} · {member.memberNumber}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function Benefits({ benefit, currency, inherited }: {
  benefit: Benefit
  currency: string
  inherited?: Benefit['copay']
}) {
  const copay = benefit.copay ?? inherited ?? null
  const notes = [
    copayText(copay, currency),
    benefit.preAuthRequired ? 'Prior approval required' : '',
    benefit.requiredDocuments?.length
      ? `To claim: ${benefit.requiredDocuments.map((code) => humanise(code).toLowerCase()).join(', ')}`
      : '',
  ].filter(Boolean)
  return (
    <li>
      <div className="dash-benefit">
        <span>{humanise(benefit.code)}</span>
        <span>{limitText(benefit.limit, currency)}</span>
      </div>
      {notes.length > 0 && <small>{notes.join(' · ')}</small>}
      {!!benefit.children?.length && (
        <ul>
          {benefit.children.map((child) => (
            <Benefits key={child.code} benefit={child} currency={currency} inherited={copay} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function Terms(props: {
  waitingRules: { code: string; days: number }[] | null
  exclusions: string[] | null
  filingDeadlineDays: number | null
  cancellation: { noticeDays: number | null } | null
}) {
  const facts: [string, ReactNode][] = []
  if (props.filingDeadlineDays != null) facts.push(['Time to file a claim', `${props.filingDeadlineDays} days`])
  if (props.cancellation?.noticeDays != null) facts.push(['Notice to cancel', `${props.cancellation.noticeDays} days`])
  return (
    <div className="dash-columns">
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
