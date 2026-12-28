import { useState, type ReactNode } from 'react'
import { ArrowRight, User, Users } from 'lucide-react'
import {
  copayText,
  count,
  humanise,
  insurerName,
  link,
  type Api,
  type Benefit,
  type Catalogue,
  type Limit,
  type PlanDetail,
} from './dashboard-data'
import { ageLimits, Async, Empty, InsurerTag, PageHead, PhotoCredits, useResource, type Resource } from './dashboard-parts'
import {
  benefitLevels,
  compareLink,
  comparisonRows,
  coverTypesText,
  limitWords,
  MOST_COMPARED,
  moduleLevels,
  refundRule,
  type CancellationTerms,
  type Level,
} from './servicing'
import './servicing.css'

/** Builds a short list. The link carries it, so going back and sharing both work. */
export function ComparePicker({ catalogue, chosen = [] }: { catalogue: Catalogue; chosen?: string[] }) {
  const [ids, setIds] = useState(chosen)
  if (catalogue.plans.length < 2) return null
  const full = ids.length >= MOST_COMPARED
  return (
    <fieldset className="srv-picker">
      <legend>Compare plans side by side</legend>
      <p id="srv-picker-hint">
        Choose 2 or {MOST_COMPARED}.{' '}
        <span role="status">
          {ids.length} chosen.{full && ' Remove one to choose another.'}
        </span>
      </p>
      <div>
        {catalogue.plans.map((plan) => {
          const checked = ids.includes(plan.id)
          return (
            <label key={plan.id}>
              <input
                type="checkbox"
                checked={checked}
                disabled={full && !checked}
                aria-describedby="srv-picker-hint"
                onChange={() => setIds(checked ? ids.filter((id) => id !== plan.id) : [...ids, plan.id])}
              />
              <span>
                {plan.name}
                <small>{insurerName(plan.insurerCode, catalogue)}</small>
              </span>
            </label>
          )
        })}
      </div>
      {ids.length > 1 && (
        <a className="dash-button" href={compareLink(ids)}>
          Compare {count(ids.length, 'plan')} <ArrowRight size={18} aria-hidden="true" />
        </a>
      )}
    </fieldset>
  )
}

export function ComparePage(props: { ids: string[]; catalogue: Resource<Catalogue>; loadPlan: Api['plan'] }) {
  return (
    <>
      <PageHead
        title="Compare plans"
        text="Benefits and terms side by side. Your price depends on who you cover, so get a quote to see it."
        back={{ href: link('plans'), text: 'All plans' }}
      />
      <Async resource={props.catalogue} what="plans" rows={6}>
        {(catalogue) => {
          const ids = props.ids.filter((id) => catalogue.plans.some((plan) => plan.id === id))
          const gone = props.ids.length - ids.length
          return (
            <>
              {gone > 0 && <p role="status">{count(gone, 'plan')} from this link {gone === 1 ? 'is' : 'are'} not on sale and not shown.</p>}
              {ids.length > 1 ? (
                <Comparison ids={ids} loadPlan={props.loadPlan} />
              ) : (
                <Empty title="Choose at least two plans">
                  {catalogue.plans.length > 1 ? 'Pick them from the list below.' : 'There are not enough plans on sale to compare today.'}
                </Empty>
              )}
              <ComparePicker key={ids.join()} catalogue={catalogue} chosen={ids} />
            </>
          )
        }}
      </Async>
    </>
  )
}

function Comparison({ ids, loadPlan }: { ids: string[]; loadPlan: Api['plan'] }) {
  const plans = useResource(`compare:${ids.join()}`, () => Promise.all(ids.map((id) => loadPlan(id))))
  return (
    <Async resource={plans} what="these plans" rows={8}>
      {(data) => (
        <>
          <ScopeKey />
          <CompareTable plans={data} />
          <PhotoCredits codes={data.map((plan) => plan.insurerCode)} />
        </>
      )}
    </Async>
  )
}

function ScopeKey() {
  return (
    <section className="srv-key" aria-label="How to read the limits">
      <p>
        <Scope scope="SHARED" /> Everyone on the policy draws on one limit.
      </p>
      <p>
        <Scope scope="PER_MEMBER" /> Each person covered has the full limit to themselves.
      </p>
      <p>
        Benefits inside a section also count towards that section’s limit. What you pay for a section applies to its benefits
        unless one shows its own.
      </p>
    </section>
  )
}

function Scope({ scope }: { scope: string | null }) {
  const shared = scope === 'SHARED'
  if (!shared && scope !== 'PER_MEMBER') return <span className="srv-scope">Ask who this limit applies to</span>
  const Icon = shared ? Users : User
  return (
    <span className={`srv-scope ${shared ? 'srv-shared' : 'srv-each'}`}>
      <Icon size={14} aria-hidden="true" /> {shared ? 'Shared limit' : 'Per member'}
    </span>
  )
}

export function CompareTable({ plans }: { plans: PlanDetail[] }) {
  return (
    <div className="srv-scroll" role="region" aria-label="Plan comparison" tabIndex={0} data-plans={plans.length}>
      <table className="srv-table">
        <caption className="dash-sr">Benefits, limits and terms of {plans.map((plan) => plan.name).join(', ')}</caption>
        <thead>
          <tr>
            {plans.map((plan) => (
              <th key={plan.id} scope="col">
                <InsurerTag code={plan.insurerCode} name={plan.insurerName} />
                <a href={link('plans', plan.id)}>{plan.name}</a>
              </th>
            ))}
          </tr>
        </thead>
        <Row title="Your price" plans={plans}>
          {(plan) => (
            <a className="dash-link" href={link('plans', plan.id, 'quote')} aria-label={`Get a quote for ${plan.name}`}>
              Get a quote <ArrowRight size={16} aria-hidden="true" />
            </a>
          )}
        </Row>
        <Row title="Who can join" plans={plans}>
          {(plan) => (
            <ul>
              <li>{coverTypesText(plan)} cover</li>
              {plan.eligibility &&
                ageLimits(plan.eligibility).map(([who, limit]) => (
                  <li key={who}>
                    {who}: {limit}
                  </li>
                ))}
            </ul>
          )}
        </Row>
        {comparisonRows(plans).map(({ module: code, benefits }) => (
          <ModuleRows key={code} {...{ code, benefits, plans }} />
        ))}
        <Row title="Waiting periods" plans={plans}>
          {(plan) =>
            plan.waitingRules?.length ? (
              <ul>
                {plan.waitingRules.map((rule) => (
                  <li key={rule.code}>
                    {humanise(rule.code)}: {count(rule.days, 'day')}
                  </li>
                ))}
              </ul>
            ) : (
              'None listed'
            )
          }
        </Row>
        <Row title="Not covered" plans={plans}>
          {(plan) =>
            plan.exclusions?.length ? (
              <ul>
                {plan.exclusions.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : (
              'None listed'
            )
          }
        </Row>
        <Row title="Time to file a claim" plans={plans}>
          {(plan) => (plan.filingDeadlineDays == null ? 'Not stated' : count(plan.filingDeadlineDays, 'day'))}
        </Row>
        <Row title="If you cancel" plans={plans}>
          {(plan) => {
            const notice = plan.cancellation?.noticeDays
            return (
              <ul>
                <li>{notice == null ? 'Notice not stated' : `${count(notice, 'day')} of notice`}</li>
                <li>{refundRule(plan.cancellation as CancellationTerms | null)}</li>
              </ul>
            )
          }}
        </Row>
      </table>
    </div>
  )
}

/** The title spans the table, which leaves a phone's whole width for the plans. */
function Row(props: { title: string; inner?: boolean; plans: PlanDetail[]; children: (plan: PlanDetail) => ReactNode }) {
  return (
    <tbody className={props.inner ? 'srv-inner' : undefined}>
      <tr>
        <th scope="rowgroup" colSpan={props.plans.length}>
          {props.title}
        </th>
      </tr>
      <tr>
        {props.plans.map((plan) => (
          <td key={plan.id}>{props.children(plan)}</td>
        ))}
      </tr>
    </tbody>
  )
}

/** Plans file the same care in different places, so an absent benefit is not called uncovered. */
const ABSENT = <span className="srv-absent">Not listed here. Check the plan’s other sections.</span>

function ModuleRows({ code, benefits, plans }: { code: string; benefits: string[]; plans: PlanDetail[] }) {
  const find = (plan: PlanDetail) => plan.modules.find((module) => module.code === code)
  return (
    <>
      <Row title={humanise(code)} plans={plans}>
        {(plan) => {
          const module = find(plan)
          if (!module) return ABSENT
          return (
            <>
              <strong className={module.mandatory ? 'srv-included' : 'srv-optional'}>
                {module.mandatory ? 'Included' : 'Optional extra'}
              </strong>
              {module.options.length > 1 && <p>Choose one of {module.options.length} levels.</p>}
              {/* The limit already names each level here. */}
              {moduleLevels(module, plan.currency).map(({ value }, i) => (
                <div key={module.options[i]!.code} className="srv-level">
                  <LimitFacts limit={value?.limit} copay={value?.copay} preAuthRequired={value?.preAuthRequired} currency={plan.currency} />
                </div>
              ))}
            </>
          )
        }}
      </Row>
      {benefits.map((benefit) => (
        <Row key={benefit} title={humanise(benefit)} inner plans={plans}>
          {(plan) => {
            const module = find(plan)
            const levels = module ? benefitLevels(module, benefit, plan.currency) : []
            if (!levels.some((level) => level.value)) return ABSENT
            return levels.map((level, i) => (
              <LevelCell key={i} level={level}>
                {level.value ? (
                  <LimitFacts {...level.value.benefit} currency={plan.currency} within={level.value.within ?? code} />
                ) : (
                  <span className="srv-absent">Not listed</span>
                )}
              </LevelCell>
            ))
          }}
        </Row>
      ))}
    </>
  )
}

function LevelCell({ level, children }: { level: Level<unknown>; children: ReactNode }) {
  return (
    <div className="srv-level">
      {level.name && <small>{level.name === 'Every level' ? level.name : `With ${level.name}`}</small>}
      {children}
    </div>
  )
}

function LimitFacts(props: {
  limit: Limit | null | undefined
  copay: Benefit['copay'] | undefined
  preAuthRequired?: boolean
  currency: string
  within?: string
}) {
  const { limit, currency, within } = props
  const copay = copayText(props.copay ?? null, currency)
  return (
    <>
      <span className="srv-limit">
        {limitWords(limit, currency) || (within ? `Within the ${humanise(within).toLowerCase()} limit` : 'No limit stated')}
      </span>
      {limit && <Scope scope={limit.scope} />}
      {copay && <small>{copay}</small>}
      {props.preAuthRequired && <small>Prior approval required</small>}
    </>
  )
}
