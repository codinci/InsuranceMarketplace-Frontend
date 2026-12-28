import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, CircleAlert, FileText, Wallet, X } from 'lucide-react'
import type { User } from './auth'
import {
  claimLabel,
  count,
  fileSize,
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
  premiumOf,
  sortPolicies,
  DashboardError,
  type Api,
  type Catalogue,
  type Claim,
  type ClaimDocument,
  type ClaimPolicy,
  type Payment,
  type Payments,
  type Plan,
  type PlanDetail,
  type PolicyDetail,
  type PolicySummary,
  type Profile,
  type StatusChange,
} from './dashboard-data'
import {
  ageLimits,
  Async,
  Benefits,
  dataOf,
  Empty,
  Facts,
  InsurerTag,
  Members,
  PageHead,
  PhotoCredits,
  Pill,
  PolicyCard,
  PremiumFacts,
  SectionHead,
  Terms,
  type Resource,
} from './dashboard-parts'
import { paymentHref } from './servicing'
import { CancelEntry } from './servicing-cancel'
import { ComparePicker } from './servicing-compare'
import { PartialHistory } from './servicing-payment'
import { checkText, claimWindow, stepNote } from './claims'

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

export function PlanGrid({ plans, catalogue }: { plans: Plan[]; catalogue: Catalogue }) {
  return (
    <>
      <ul className="dash-plans">
        {plans.map((plan) => {
          const included = plan.modules.filter((module) => module.mandatory)
          const optional = plan.modules.filter((module) => !module.mandatory)
          return (
            <li key={plan.id}>
              <InsurerTag code={plan.insurerCode} name={insurerName(plan.insurerCode, catalogue)} />
              <h3>{plan.name}</h3>
              <Facts
                items={[
                  ...(included.length
                    ? [['Included', included.map((module) => humanise(module.code)).join(', ')] as [string, string]]
                    : []),
                  ...(optional.length
                    ? [['Optional', optional.map((module) => humanise(module.code)).join(', ')] as [string, string]]
                    : []),
                ]}
              />
              <a className="dash-link" href={link('plans', plan.id)} aria-label={`See what ${plan.name} covers`}>
                See what it covers <ArrowRight size={16} aria-hidden="true" />
              </a>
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
  claims: Resource<Claim[]>
  payments: Resource<Payments>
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
  const waiting = dataOf(claims)?.filter((claim) => claim.status === 'INFO_REQUESTED') ?? []
  const isNew = owned?.length === 0
  const unpaid = sorted.filter((policy) => phaseOf(policy, day) === 'pending')
  return (
    <>
      <PageHead title={intro.title} text={intro.text} />
      {unpaid.map((policy) => (
        <a key={policy.id} className="dash-notice dash-due" href={link('policies', policy.id, 'pay')}>
          <Wallet size={20} aria-hidden="true" />
          <span>
            {premiumOf(dataOf(payments), policy.id)?.status === 'SUCCEEDED'
              ? `Payment received. We are confirming ${planName(policy, dataOf(catalogue))}, ${policy.policyNumber}`
              : `Pay ${money(policy.annualPremium, policy.currency)} for ${planName(policy, dataOf(catalogue))}, ${policy.policyNumber}`}
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </a>
      ))}
      {waiting.map((claim) => (
        <a key={claim.id} className="dash-notice" href={link('claims', claim.id)}>
          <CircleAlert size={20} aria-hidden="true" />
          <span>
            Your insurer needs more information for claim {claim.claimNumber ?? humanise(claim.benefitCode)}
          </span>
          <ArrowRight size={18} aria-hidden="true" />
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
                    <PlanGrid plans={data.plans.slice(0, 3)} catalogue={data} />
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
              {(items) =>
                items.length ? (
                  <ClaimList claims={items.slice(0, 4)} />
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
        Browse plans <ArrowRight size={18} aria-hidden="true" />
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
  return (
    <>
      <PageHead
        title={loaded ? planName(loaded, catalogue) : 'Policy'}
        back={{ href: link('policies'), text: 'All policies' }}
      />
      <Async resource={detail} what="this policy" rows={6}>
        {(policy) => {
          const currency = policy.premium?.currency ?? policy.termsSnapshot?.currency ?? 'KES'
          const terms = policy.termsSnapshot
          const claimable = claimWindow(
            {
              status: policy.status,
              coverStart: policy.startDate,
              coverEnd: policy.endDate,
              cancelEffectiveDate: policy.cancelEffectiveDate,
              filingDeadlineDays: terms?.filingDeadlineDays,
            },
            day,
          )
          const summary = { ...policy, annualPremium: policy.premium?.annualPremium ?? null, currency }
          return (
            <>
              <div className="dash-feature">
                <PolicyCard policy={summary} detail={detail} catalogue={catalogue} day={day} onPage />
                <div className="dash-beside">
                  {phaseOf(policy, day) === 'pending' &&
                    (premiumOf(dataOf(payments), policy.id)?.status === 'SUCCEEDED' ? (
                      <section>
                        <SectionHead title="Payment received" />
                        <p>We are confirming your policy. There is no need to pay again.</p>
                        <a className="dash-button" href={link('policies', policy.id, 'pay')}>
                          Check the status
                        </a>
                      </section>
                    ) : (
                      <section>
                        <SectionHead title="Premium due" />
                        <p>Pay to confirm this policy. Unpaid policies are cancelled when the payment window closes.</p>
                        <a className="dash-button" href={link('policies', policy.id, 'pay')}>
                          Pay premium <ArrowRight size={18} aria-hidden="true" />
                        </a>
                      </section>
                    ))}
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
                  <CancelEntry policy={policy} day={day} />
                </div>
              </div>
              {!!terms?.modules.length && (
                <section>
                  <SectionHead title="What’s covered" />
                  <ul className="dash-benefits">
                    {terms.modules.map((module) =>
                      module.benefits ? (
                        <Benefits key={module.module} benefit={module.benefits} currency={terms.currency} />
                      ) : (
                        <li key={module.module}>{humanise(module.module)}</li>
                      ),
                    )}
                  </ul>
                </section>
              )}
              {terms && <Terms {...terms} />}
              <div className="dash-columns">
                <section>
                  <SectionHead
                    title="Claims on this policy"
                    href={claimable ? link('policies', policy.id, 'claim') : undefined}
                    more="Start a claim"
                  />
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
                  <SectionHead title="Payments on this policy" />
                  <Async resource={payments} what="payments">
                    {({ items, partial }) => {
                      const own = items.filter((payment) => payment.referenceId === policy.id)
                      if (own.length) return <PaymentList payments={own} />
                      return <p>{partial ? 'Payments for this older policy aren’t shown.' : 'No payments on this policy.'}</p>
                    }}
                  </Async>
                </section>
              </div>
            </>
          )
        }}
      </Async>
    </>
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
          Start a claim <ArrowRight size={18} aria-hidden="true" />
        </a>
      </PageHead>
      <Async resource={claims} what="your claims" rows={4}>
        {(items) => {
          if (!items.length) return <Empty title="No claims yet">Claims on your policies will appear here with their progress.</Empty>
          const shown = items.filter((claim) => filter === 'All' || isOpenClaim(claim) === (filter === 'Open'))
          return (
            <>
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

export function ClaimPage(props: {
  claim: Resource<Claim>
  history: Resource<StatusChange[]>
  documents: Resource<ClaimDocument[]>
  policy?: Pick<PolicyDetail | ClaimPolicy, 'members' | 'policyNumber'>
  documentUrl: Api['documentUrl']
  /** What just happened, or what the customer has to do before anything else. */
  above?: ReactNode
  below?: ReactNode
  /** The page lists the documents beside its own upload form instead. */
  ownDocuments?: boolean
}) {
  const loaded = dataOf(props.claim)
  return (
    <>
      <PageHead title={loaded ? `${humanise(loaded.benefitCode)} claim` : 'Claim'} back={{ href: link('claims'), text: 'All claims' }}>
        {loaded && <Pill label={claimLabel(loaded.status)} />}
      </PageHead>
      <Async resource={props.claim} what="this claim" rows={5}>
        {(claim) => {
          const member = props.policy?.members.find((entry) => entry.memberNumber === claim.memberId)
          // The reviewer's own words come first. A rejection code only names the check that failed.
          const reason = claim.decisionReason ?? (claim.rejectionReason && checkText(claim, claim.rejectionReason))
          const asked = ['INFO_REQUESTED', 'UNDER_REVIEW'].includes(claim.status)
          return (
            <>
              {props.above}
              <div className="dash-amounts">
                <div>
                  <span>Claimed</span>
                  <strong>{money(claim.amountClaimed, claim.currency)}</strong>
                </div>
                {claim.amountApproved != null && (
                  <div>
                    <span>Approved</span>
                    <strong>{money(claim.amountApproved, claim.currency)}</strong>
                  </div>
                )}
              </div>
              {reason && (
                <div className="dash-reason">
                  <strong>{asked ? 'What your insurer asked for' : 'Reason for the decision'}</strong>
                  <p>{reason}</p>
                </div>
              )}
              <div className="dash-columns">
                <section>
                  <SectionHead title="Details" />
                  <Facts
                    items={[
                      ...(claim.claimNumber ? [['Claim number', claim.claimNumber] as [string, string]] : []),
                      ['Member', member ? `${member.firstName} ${member.lastName}` : claim.memberId],
                      ['Date of incident', formatDate(claim.incidentDate)],
                      ...(claim.providerName ? [['Provider', claim.providerName] as [string, string]] : []),
                      ...(claim.cause ? [['Cause', humanise(claim.cause)] as [string, string]] : []),
                      ...(claim.surgical != null ? [['Surgery', claim.surgical ? 'Yes' : 'No'] as [string, string]] : []),
                      ...(claim.conditionTags?.length
                        ? [['Conditions', claim.conditionTags.map(humanise).join(', ')] as [string, string]]
                        : []),
                      [
                        'Policy',
                        <a href={link('policies', claim.policyId)}>{props.policy?.policyNumber ?? 'View policy'}</a>,
                      ],
                    ]}
                  />
                  {claim.description && <p>{claim.description}</p>}
                  {!!claim.assessments?.length && (
                    <>
                      <h3>Automatic checks</h3>
                      <ul className="dash-checks">
                        {claim.assessments.map((check) => (
                          <li key={check.ruleCode} className={check.result === 'PASS' ? '' : 'dash-failed'}>
                            {check.result === 'PASS' ? <Check size={17} aria-hidden="true" /> : <X size={17} aria-hidden="true" />}
                            <span>
                              <span className="dash-sr">{check.result === 'PASS' ? 'Passed: ' : 'Not passed: '}</span>
                              {checkText(claim, check.ruleCode)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
                <section>
                  <SectionHead title="Progress" />
                  <Async resource={props.history} what="the claim’s progress">
                    {(steps) =>
                      steps.length ? (
                        <ol className="dash-steps">
                          {[...steps].reverse().map((step, i) => (
                            <li key={step.changedAt + i}>
                              <strong>{claimLabel(step.to).text}</strong>
                              <span>{formatDate(step.changedAt)}</span>
                              {stepNote(claim, step) && <p>{stepNote(claim, step)}</p>}
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p>No progress recorded yet.</p>
                      )
                    }
                  </Async>
                  {!props.ownDocuments && (
                    <>
                      <h3>Documents</h3>
                      <DocumentList documents={props.documents} open={(documentId) => props.documentUrl(claim.id, documentId)} />
                    </>
                  )}
                </section>
              </div>
              {props.below}
            </>
          )
        }}
      </Async>
    </>
  )
}

export function DocumentList(props: { documents: Resource<ClaimDocument[]>; open: (documentId: string) => Promise<string> }) {
  return (
    <Async resource={props.documents} what="documents" rows={2}>
      {(items) =>
        items.length ? (
          <ul className="dash-docs">
            {items.map((item) => (
              <DocumentRow key={item.id} item={item} open={() => props.open(item.id)} />
            ))}
          </ul>
        ) : (
          <p>No documents attached.</p>
        )
      }
    </Async>
  )
}

function DocumentRow({ item, open }: { item: ClaimDocument; open: () => Promise<string> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function show() {
    // Opened before the request, because browsers block windows opened after a wait.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setBusy(true)
    setError('')
    try {
      const url = await open()
      if (tab) tab.location.replace(url)
      else setError('Your browser blocked the new tab. Allow pop-ups for this site and try again.')
    } catch (cause) {
      tab?.close()
      setError((cause instanceof DashboardError ? cause : new DashboardError(500)).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li>
      <button type="button" onClick={show} disabled={busy}>
        <FileText size={19} aria-hidden="true" />
        <span>
          <strong>{item.fileName}</strong>
          <span>
            {humanise(item.docType)} · {fileSize(item.sizeBytes)} · {busy ? 'Opening' : 'Opens in a new tab'}
          </span>
        </span>
      </button>
      {error && <p role="alert">{error}</p>}
    </li>
  )
}

/* ---------- Payments, plans and account ---------- */

export function PaymentsPage({ payments, onMore }: { payments: Resource<Payments>; onMore: () => void }) {
  return (
    <>
      <PageHead title="Payments" text="Premiums you pay, and payouts and refunds paid to you." />
      <Async resource={payments} what="your payments" rows={4}>
        {({ items, partial }) => (
          <>
            {items.length ? (
              <PaymentList payments={items} />
            ) : partial ? null : (
              <Empty title="No payments yet">Premiums, claim payouts and refunds will appear here.</Empty>
            )}
            {partial && (
              <>
                <PartialHistory />
                <button type="button" className="dash-button" onClick={onMore}>Load more payments</button>
              </>
            )}
          </>
        )}
      </Async>
    </>
  )
}

export function PlansPage({ catalogue }: { catalogue: Resource<Catalogue> }) {
  const [insurer, setInsurer] = useState('')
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
              <PlanGrid plans={shown} catalogue={data} />
              <ComparePicker catalogue={data} />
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
            Get a quote <ArrowRight size={18} aria-hidden="true" />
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
                <section>
                  <SectionHead title="Who can join" />
                  <Facts items={facts} />
                </section>
              )}
              {data.modules.map((module) => (
                <section key={module.code}>
                  <SectionHead title={humanise(module.code)} />
                  <p>
                    {module.mandatory ? 'Included in every policy.' : 'Optional.'}
                    {module.options.length > 1 && ` Choose one of ${module.options.length} levels.`}
                  </p>
                  <div className="dash-options">
                    {module.options.map((option) => (
                      <ul key={option.code} className="dash-benefits">
                        {option.benefits ? (
                          <Benefits benefit={option.benefits} currency={data.currency} />
                        ) : (
                          <li>{humanise(option.code)}</li>
                        )}
                      </ul>
                    ))}
                  </div>
                </section>
              ))}
              <Terms {...data} />
              <div className="dash-actions">
                <a className="dash-button" href={link('plans', data.id, 'quote')}>
                  Get a quote <ArrowRight size={18} aria-hidden="true" />
                </a>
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
