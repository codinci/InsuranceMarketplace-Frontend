import { useEffect, useRef, useState } from 'react'
import { CircleAlert, Wallet } from 'lucide-react'
import type { User } from './auth'
import {
  claimLabel,
  count,
  formatDate,
  headline,
  humanise,
  insurerName,
  isOpenClaim,
  limitText,
  link,
  money,
  paymentKind,
  paymentLabel,
  phaseOf,
  planName,
  policyLabel,
  premiumState,
  savedAt,
  sortPolicies,
  type Catalogue,
  type Claim,
  type Payment,
  type Payments,
  type Plan,
  type PlanDetail,
  type PolicyDetail,
  type PolicySummary,
  type Profile,
  type RecentClaims,
} from './dashboard-data'
import {
  ageLimits,
  Async,
  CoverPart,
  dataOf,
  Empty,
  Facts,
  InsurerTag,
  Members,
  PageHead,
  PartialHistory,
  PhotoCredits,
  Pill,
  PolicyCard,
  PremiumFacts,
  SectionHead,
  Tabs,
  Terms,
  type Tab,
  type Resource,
} from './dashboard-parts'
import { cancelLink, compareLink, MOST_COMPARED, paymentHref } from './servicing'
import { claimWindow } from './claim-window'

/* ---------- Lists ---------- */

export function ClaimList({ claims }: { claims: Claim[] }) {
  return (
    <ul className="dash-list">
      {claims.map((claim) => (
        <li key={claim.id}>
          <a href={link('claims', claim.id)}>
            <div>
              <strong>{humanise(claim.benefitCode)}</strong>
              <span>{[claim.providerName, formatDate(claim.incidentDate)].filter(Boolean).join(' · ')}</span>
            </div>
            <div>
              <strong>{money(claim.amountClaimed, claim.currency)}</strong>
              <Pill label={claimLabel(claim.status)} />
            </div>
          </a>
        </li>
      ))}
    </ul>
  )
}

export function PaymentList({ payments }: { payments: Payment[] }) {
  return (
    <ul className="dash-list">
      {payments.map((payment) => (
        <li key={payment.id}>
          <a href={paymentHref(payment)}>
            <div>
              <strong>{paymentKind(payment)}</strong>
              <span>
                {payment.referenceNumber} · {formatDate(payment.createdAt)}
              </span>
            </div>
            <div>
              <strong>{money(payment.amount, payment.currency)}</strong>
              <Pill label={paymentLabel(payment)} />
            </div>
          </a>
        </li>
      ))}
    </ul>
  )
}

/** The plans on sale, one to a row. With `compare`, each row can join a short list. */
export function PlanList(props: {
  plans: Plan[]
  catalogue: Catalogue
  compare?: { ids: string[]; onToggle: (planId: string) => void }
}) {
  const { plans, catalogue, compare } = props
  const full = !!compare && compare.ids.length >= MOST_COMPARED
  return (
    <>
      <ul className="dash-plans">
        {plans.map((plan) => {
          const names = (mandatory: boolean) =>
            plan.modules.filter((module) => module.mandatory === mandatory).map((module) => humanise(module.code)).join(', ')
          const included = names(true)
          const optional = names(false)
          const chosen = !!compare?.ids.includes(plan.id)
          return (
            <li key={plan.id}>
              <div>
                <h3>{plan.name}</h3>
                <InsurerTag code={plan.insurerCode} name={insurerName(plan.insurerCode, catalogue)} />
              </div>
              <dl>
                {included && (
                  <div>
                    <dt>Included</dt>
                    <dd>{included}</dd>
                  </div>
                )}
                {optional && (
                  <div>
                    <dt>Optional</dt>
                    <dd>{optional}</dd>
                  </div>
                )}
              </dl>
              <div className="dash-plan-do">
                {compare && (
                  <label>
                    <input
                      type="checkbox"
                      checked={chosen}
                      disabled={full && !chosen}
                      aria-label={`Compare ${plan.name}`}
                      onChange={() => compare.onToggle(plan.id)}
                    />
                    Compare
                  </label>
                )}
                <a className="dash-link" href={link('plans', plan.id)} aria-label={`See cover of ${plan.name}`}>
                  See cover
                </a>
              </div>
            </li>
          )
        })}
      </ul>
      <PhotoCredits codes={plans.map((plan) => plan.insurerCode)} />
    </>
  )
}

const QUOTE_NOTE = 'Prices depend on who you cover. Open a plan to see its benefits and get your price.'

/* ---------- Overview ---------- */

export type OverviewProps = {
  user: User
  policies: Resource<PolicySummary[]>
  claims: Resource<RecentClaims>
  payments: Resource<Payments>
  /** Names for the policies, or a few plans to start with for a customer who has none. */
  catalogue: Resource<Catalogue>
  detail: Resource<PolicyDetail>
  selectedId?: string
  onSelect: (id: string) => void
  day: string
}

export function Overview(props: OverviewProps) {
  const { user, policies, claims, payments, catalogue, day } = props
  const owned = dataOf(policies)
  const sorted = sortPolicies(owned ?? [], day)
  const selected = sorted.find((policy) => policy.id === props.selectedId) ?? sorted[0]
  const intro = owned
    ? headline(user.firstName, selected && sorted.length > 1 ? [selected] : owned, day)
    : { title: `Hello, ${user.firstName}.`, text: undefined }
  const waiting = dataOf(claims)?.items.filter((claim) => claim.status === 'INFO_REQUESTED') ?? []
  const isNew = owned?.length === 0
  const unpaid = sorted.filter((policy) => phaseOf(policy, day) === 'pending')
  return (
    <>
      <PageHead title={intro.title} text={intro.text} />
      {unpaid.map((policy) => {
        const name = `${planName(policy, dataOf(catalogue))}, ${policy.policyNumber}`
        const text = {
          received: `Payment received. We are confirming ${name}`,
          owed: `Pay ${money(policy.annualPremium, policy.currency)} for ${name}`,
          unknown: `Check payment status for ${name}`,
        }
        return (
          <a key={policy.id} className="dash-notice dash-due" href={link('policies', policy.id, 'pay')}>
            <Wallet size={20} aria-hidden="true" />
            <span>{text[premiumState(dataOf(payments), policy.id)]}</span>
          </a>
        )
      })}
      {waiting.map((claim) => (
        <a key={claim.id} className="dash-notice" href={link('claims', claim.id)}>
          <CircleAlert size={20} aria-hidden="true" />
          <span>
            Your insurer needs more information for claim {claim.claimNumber ?? humanise(claim.benefitCode)}
          </span>
        </a>
      ))}
      <Async resource={policies} what="your policies" rows={6}>
        {() =>
          selected ? (
            <>
              {sorted.length > 1 && (
                <div className="dash-switch" role="group" aria-label="Choose a policy to show">
                  {sorted.map((policy) => (
                    <button
                      key={policy.id}
                      type="button"
                      aria-pressed={policy.id === selected.id}
                      onClick={() => props.onSelect(policy.id)}
                    >
                      <strong>{planName(policy, dataOf(catalogue))}</strong>
                      <span>
                        {policyLabel(policy, day).text} · {policy.policyNumber}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <div className="dash-feature">
                <PolicyCard policy={selected} detail={props.detail} catalogue={dataOf(catalogue)} day={day} />
                <div className="dash-beside">
                  <Async resource={props.detail} what="policy details" rows={5}>
                    {(detail) => (
                      <>
                        <section>
                          <SectionHead title={phaseOf(selected, day) === 'active' ? 'Who’s covered' : 'Insured members'} />
                          <Members members={detail.members} />
                        </section>
                        {!!detail.termsSnapshot?.modules.length && (
                          <section>
                            <SectionHead title="Cover limits" />
                            <Facts
                              items={detail.termsSnapshot.modules.map((module) => [
                                humanise(module.module),
                                limitText(module.benefits?.limit, detail.termsSnapshot!.currency) || 'See policy',
                              ])}
                            />
                          </section>
                        )}
                      </>
                    )}
                  </Async>
                </div>
              </div>
            </>
          ) : (
            <section>
              <SectionHead title="Available plans" href={link('plans')} more="All plans" />
              <Async resource={catalogue} what="plans">
                {(data) =>
                  data.plans.length ? (
                    <PlanList plans={data.plans.slice(0, 3)} catalogue={data} />
                  ) : (
                    <Empty title="No plans on sale">Insurers have no plans on sale today. Please check back later.</Empty>
                  )
                }
              </Async>
            </section>
          )
        }
      </Async>
      {!isNew && (
        <div className="dash-columns">
          <section>
            <SectionHead title="Recent claims" href={link('claims')} more="All claims" />
            <Async resource={claims} what="your claims">
              {({ items, partial }) =>
                items.length ? (
                  <>
                    <ClaimList claims={items.slice(0, 4)} />
                    {partial && (
                      <p className="dash-more">
                        This page checks your {items.length} newest claims. <a href={link('claims')}>See all claims</a> for older ones.
                      </p>
                    )}
                  </>
                ) : (
                  <Empty title="No claims yet">Claims on your policies will appear here with their progress.</Empty>
                )
              }
            </Async>
          </section>
          <section>
            <SectionHead title="Payments" href={link('payments')} more="All payments" />
            <Async resource={payments} what="your payments">
              {({ items, partial }) =>
                items.length ? (
                  <>
                    <PaymentList payments={items.slice(0, 4)} />
                    {partial && <PartialHistory />}
                  </>
                ) : partial ? <PartialHistory /> : (
                  <Empty title="No payments yet">Premiums, claim payouts and refunds will appear here.</Empty>
                )
              }
            </Async>
          </section>
        </div>
      )}
    </>
  )
}

/* ---------- Policies ---------- */

export function PoliciesPage(props: {
  policies: Resource<PolicySummary[]>
  catalogue?: Catalogue
  day: string
}) {
  return (
    <>
      <PageHead title="Policies" text="Every policy you hold, with cover in force first." />
      <Async resource={props.policies} what="your policies" rows={4}>
        {(items) =>
          items.length ? (
            <ul className="dash-list">
              {sortPolicies(items, props.day).map((policy) => (
                <li key={policy.id}>
                  <a href={link('policies', policy.id)}>
                    <div>
                      <strong>{planName(policy, props.catalogue)}</strong>
                      <span>
                        {policy.policyNumber} · {formatDate(policy.startDate)} to {formatDate(policy.endDate)}
                      </span>
                    </div>
                    <div>
                      <strong>{money(policy.annualPremium, policy.currency)}</strong>
                      <Pill label={policyLabel(policy, props.day)} />
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <NoPolicies />
          )
        }
      </Async>
    </>
  )
}

function NoPolicies() {
  return (
    <>
      <Empty title="You have no policies yet">Look through the plans on sale to see what each one covers.</Empty>
      <a className="dash-button" href={link('plans')}>
        Browse plans
      </a>
    </>
  )
}

export function PolicyPage(props: {
  detail: Resource<PolicyDetail>
  claims: Resource<Claim[]>
  payments: Resource<Payments>
  catalogue?: Catalogue
  day: string
}) {
  const { detail, claims, payments, catalogue, day } = props
  const loaded = dataOf(detail)
  const claimable =
    loaded &&
    claimWindow(
      {
        status: loaded.status,
        coverStart: loaded.startDate,
        coverEnd: loaded.endDate,
        cancelEffectiveDate: loaded.cancelEffectiveDate,
        filingDeadlineDays: loaded.termsSnapshot?.filingDeadlineDays,
      },
      day,
    )
  return (
    <>
      <PageHead
        title={loaded ? planName(loaded, catalogue) : 'Policy'}
        back={{ href: link('policies'), text: 'All policies' }}
      >
        {claimable && (
          <a className="dash-button" href={link('policies', loaded.id, 'claim')}>
            Start a claim
          </a>
        )}
      </PageHead>
      <Async resource={detail} what="this policy" rows={6}>
        {(policy) => {
          const currency = policy.premium?.currency ?? policy.termsSnapshot?.currency ?? 'KES'
          const terms = policy.termsSnapshot
          const summary = { ...policy, annualPremium: policy.premium?.annualPremium ?? null, currency }
          const tabs: Tab[] = [
            ...(terms?.modules.length
              ? [{
                  id: 'cover',
                  title: 'What’s covered',
                  content: (
                    <div className="dash-feature">
                      <div>
                        <SectionHead title="Limits" />
                        {terms.modules.map((module, i) =>
                          module.benefits ? (
                            <CoverPart key={module.module} benefit={module.benefits} currency={terms.currency} named papers open={i === 0} />
                          ) : (
                            <div key={module.module} className="dash-part dash-part-flat">{humanise(module.module)}</div>
                          ),
                        )}
                      </div>
                      <Terms {...terms} aside />
                    </div>
                  ),
                }]
              : []),
            {
              id: 'members',
              title: 'Members and premium',
              content: (
                <div className="dash-columns">
                  <section>
                    <SectionHead title="Insured members" />
                    <Members members={policy.members} />
                  </section>
                  {policy.premium && (
                    <section>
                      <SectionHead title="Your premium" />
                      <PremiumFacts
                        premium={policy.premium}
                        more={policy.refundAmount != null ? [['Refund', money(policy.refundAmount, currency)]] : []}
                      />
                    </section>
                  )}
                </div>
              ),
            },
            {
              id: 'activity',
              title: 'Claims and payments',
              content: (
                <div className="dash-columns">
                  <section>
                    <SectionHead title="Claims" />
                    <Async resource={claims} what="claims">
                      {(items) => {
                        const own = items.filter((claim) => claim.policyId === policy.id)
                        return own.length ? (
                          <ClaimList claims={own} />
                        ) : (
                          <p>
                            No claims on this policy.
                            {phaseOf(policy, day) === 'upcoming' && ` You can claim once cover starts on ${formatDate(policy.startDate)}.`}
                          </p>
                        )
                      }}
                    </Async>
                  </section>
                  <section>
                    <SectionHead title="Payments" />
                    <Async resource={payments} what="payments">
                      {({ items, partial }) => {
                        const own = items.filter((payment) => payment.referenceId === policy.id)
                        if (own.length) return <PaymentList payments={own} />
                        return <p>{partial ? 'Payments for this older policy aren’t shown.' : 'No payments on this policy.'}</p>
                      }}
                    </Async>
                  </section>
                </div>
              ),
            },
          ]
          const premium = {
            received: {
              title: 'Payment received',
              text: 'We are confirming your policy. There is no need to pay again.',
              button: 'Check the status',
            },
            owed: {
              title: 'Premium due',
              text: 'Pay to confirm this policy. Unpaid policies are cancelled when the payment window closes.',
              button: 'Pay premium',
            },
            unknown: {
              title: 'Waiting to be confirmed',
              text: 'See whether the premium for this policy has arrived.',
              button: 'Check payment status',
            },
          }[premiumState(dataOf(payments), policy.id)]
          return (
            <>
              <PolicyCard policy={summary} detail={detail} catalogue={catalogue} day={day} onPage titled />
              {phaseOf(policy, day) === 'pending' && (
                <section>
                  <SectionHead title={premium.title} />
                  <p>{premium.text}</p>
                  <a className="dash-button" href={link('policies', policy.id, 'pay')}>
                    {premium.button}
                  </a>
                </section>
              )}
              <Tabs key={policy.id} label="Policy details" tabs={tabs} />
              <CancelEntry policy={policy} day={day} />
            </>
          )
        }}
      </Async>
    </>
  )
}

/** The way in from a policy's page. Shows nothing once there is nothing left to cancel. */
export function CancelEntry({ policy, day }: { policy: PolicyDetail; day: string }) {
  if (!['active', 'upcoming', 'pending'].includes(phaseOf(policy, day))) return null
  return (
    <p className="dash-foot">
      Thinking of cancelling? See when cover would end and whether you get a refund first.{' '}
      <a className="dash-link" href={cancelLink(policy.id)}>
        Review cancellation
      </a>
    </p>
  )
}

/* ---------- Claims ---------- */

const FILTERS = ['All', 'Open', 'Closed'] as const

export function ClaimsPage({ claims }: { claims: Resource<Claim[]> }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All')
  return (
    <>
      <PageHead title="Claims" text="Start a claim, finish a draft, or follow one from submission to payout.">
        <a className="dash-button" href={link('claims', undefined, 'new')}>
          Start a claim
        </a>
      </PageHead>
      <Async resource={claims} what="your claims" rows={4}>
        {(items) => {
          if (!items.length) return <Empty title="No claims yet">Claims on your policies will appear here with their progress.</Empty>
          const shown = items.filter((claim) => filter === 'All' || isOpenClaim(claim) === (filter === 'Open'))
          const saved = (claim: Claim) => Date.parse(claim.updatedAt ?? claim.createdAt)
          const [draft] = items.filter((claim) => claim.status === 'DRAFT').sort((a, b) => saved(b) - saved(a))
          return (
            <>
              {draft && (
                <p>
                  Your latest draft was saved on {savedAt(draft)} and is not sent yet. <a href={link('claims', draft.id)}>Continue this draft</a>
                </p>
              )}
              <div className="dash-filter" role="group" aria-label="Filter claims">
                {FILTERS.map((name) => (
                  <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>
                    {name}
                  </button>
                ))}
              </div>
              {shown.length ? <ClaimList claims={shown} /> : <p>You have no {filter.toLowerCase()} claims.</p>}
            </>
          )
        }}
      </Async>
    </>
  )
}

/* ---------- Payments, plans and account ---------- */

export function PaymentsPage({ payments, onMore }: { payments: Resource<Payments>; onMore: () => void }) {
  // What was read before stays on screen while the list is read again or older payments load, and if that fails.
  const seen = useRef<Payments | undefined>(undefined)
  if (payments.state === 'ready') seen.current = payments.data
  const shown = seen.current
  const list = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  /** How many payments there were when more were asked for. */
  const asked = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (payments.state !== 'ready' || asked.current === undefined) return
    const first = list.current?.querySelectorAll('a')[asked.current]
    asked.current = undefined
    // Go on at the first older payment, unless the customer has moved elsewhere. The button may be gone by now.
    if ([button.current, document.body, null].includes(document.activeElement as HTMLButtonElement)) first?.focus()
  }, [payments])
  function more() {
    if (payments.state !== 'ready') return
    asked.current = payments.data.items.length
    onMore()
  }
  return (
    <>
      <PageHead title="Payments" text="Premiums you pay, and payouts and refunds paid to you." />
      {!shown ? (
        <Async resource={payments} what="your payments" rows={4}>{() => null}</Async>
      ) : (
        <>
          <div ref={list}>
            {shown.items.length ? (
              <PaymentList payments={shown.items} />
            ) : shown.partial ? null : (
              <Empty title="No payments yet">Premiums, claim payouts and refunds will appear here.</Empty>
            )}
          </div>
          {payments.state === 'error' ? (
            <Async resource={payments} what={asked.current === undefined ? 'your payments' : 'older payments'}>{() => null}</Async>
          ) : (
            shown.partial && (
              <>
                <p className="dash-more">These are your {shown.items.length} newest payments.</p>
                <button type="button" className="dash-button" ref={button} aria-disabled={payments.state === 'loading'} onClick={more}>
                  {payments.state === 'loading' ? 'Loading older payments…' : 'Load more payments'}
                </button>
              </>
            )
          )}
        </>
      )}
    </>
  )
}

export function PlansPage({ catalogue }: { catalogue: Resource<Catalogue> }) {
  const [insurer, setInsurer] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const toggle = (id: string) => setChosen((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]))
  return (
    <>
      <PageHead title="Plans" text={QUOTE_NOTE} />
      <Async resource={catalogue} what="plans" rows={4}>
        {(data) => {
          if (!data.plans.length) return <Empty title="No plans on sale">Insurers have no plans on sale today. Please check back later.</Empty>
          const sellers = data.insurers.filter((entry) => data.plans.some((plan) => plan.insurerCode === entry.code))
          const shown = data.plans.filter((plan) => !insurer || plan.insurerCode === insurer)
          return (
            <>
              {sellers.length > 1 && (
                <div className="dash-filter" role="group" aria-label="Filter plans by insurer">
                  {[{ code: '', name: 'All insurers' }, ...sellers].map((entry) => (
                    <button key={entry.code} type="button" aria-pressed={insurer === entry.code} onClick={() => setInsurer(entry.code)}>
                      {entry.name}
                    </button>
                  ))}
                </div>
              )}
              <p role="status" className="dash-sr">
                {count(shown.length, 'plan')} shown
              </p>
              <PlanList
                plans={shown}
                catalogue={data}
                compare={data.plans.length > 1 ? { ids: chosen, onToggle: toggle } : undefined}
              />
              {chosen.length > 0 && (
                <div className="dash-chosen">
                  <p role="status">
                    {chosen.length === 1
                      ? 'Tick one more plan to compare it with.'
                      : chosen.length === MOST_COMPARED
                        ? `${count(chosen.length, 'plan')} ticked, the most you can compare.`
                        : `${count(chosen.length, 'plan')} ticked. You can add one more.`}
                  </p>
                  {chosen.length > 1 && (
                    <a className="dash-button" href={compareLink(chosen)}>
                      Compare {count(chosen.length, 'plan')}
                    </a>
                  )}
                </div>
              )}
            </>
          )
        }}
      </Async>
    </>
  )
}

export function PlanPage({ plan }: { plan: Resource<PlanDetail> }) {
  const loaded = dataOf(plan)
  return (
    <>
      <PageHead
        title={loaded?.name ?? 'Plan'}
        text={loaded && <InsurerTag code={loaded.insurerCode} name={loaded.insurerName} />}
        back={{ href: link('plans'), text: 'All plans' }}
      >
        {loaded && (
          <a className="dash-button" href={link('plans', loaded.id, 'quote')}>
            Get a quote
          </a>
        )}
      </PageHead>
      <Async resource={plan} what="this plan" rows={6}>
        {(data) => {
          const who = data.eligibility
          const facts: [string, string][] = []
          if (who?.coverTypes?.length) facts.push(['Cover for', who.coverTypes.map(humanise).join(' or ')])
          if (who) facts.push(...ageLimits(who))
          return (
            <>
              {facts.length > 0 && (
                <dl className="dash-strip" aria-label="Who can join">
                  {facts.map(([term, value]) => (
                    <div key={term}>
                      <dt>{term}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <div className="dash-feature">
                <div className="dash-beside">
                  {data.modules.map((module) => (
                    <section key={module.code}>
                      <SectionHead
                        title={humanise(module.code)}
                        note={[
                          module.mandatory ? 'Always included' : 'Optional',
                          module.options.length > 1 && `choose one of ${module.options.length} levels`,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      />
                      {module.options.map((option) =>
                        option.benefits ? (
                          <CoverPart key={option.code} benefit={option.benefits} currency={data.currency} open={module.mandatory && module.options.length === 1} />
                        ) : (
                          <div key={option.code} className="dash-part dash-part-flat">{humanise(option.code)}</div>
                        ),
                      )}
                    </section>
                  ))}
                </div>
                <Terms {...data} aside />
              </div>
              <PhotoCredits codes={[data.insurerCode]} />
            </>
          )
        }}
      </Async>
    </>
  )
}

export function AccountPage(props: { user: User; profile: Resource<Profile | null>; onLogout: () => void }) {
  const { user } = props
  return (
    <>
      <PageHead title="Account" />
      <div className="dash-columns">
        <section>
          <SectionHead title="Sign-in details" />
          <Facts
            items={[
              ['Name', `${user.firstName} ${user.lastName}`],
              ['Email', user.email],
            ]}
          />
          <button type="button" className="dash-button" onClick={props.onLogout}>
            Sign out
          </button>
        </section>
        <section>
          <SectionHead title="Insurance profile" />
          <Async resource={props.profile} what="your profile">
            {(profile) =>
              profile ? (
                <>
                  <Facts
                    items={[
                      ['Name', `${profile.firstName} ${profile.lastName}`],
                      ['Date of birth', formatDate(profile.dateOfBirth)],
                      ['Sex', humanise(profile.sex) || 'Not set'],
                      ['National ID', profile.nationalIdMasked ?? 'Not set'],
                      ['Phone', profile.phone ?? 'Not set'],
                    ]}
                  />
                  <a className="dash-button" href={link('account', undefined, 'edit')}>
                    Edit profile
                  </a>
                </>
              ) : (
                <>
                  <Empty title="No profile yet">Insurers need your details to issue a policy in your name.</Empty>
                  <a className="dash-button" href={link('account', undefined, 'edit')}>
                    Add your profile
                  </a>
                </>
              )
            }
          </Async>
        </section>
      </div>
    </>
  )
}
