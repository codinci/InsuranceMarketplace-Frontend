import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Bell, FileHeart, House, LayoutGrid, LogOut, RotateCw, ShieldCheck, Wallet } from 'lucide-react'
import { InboxPage } from './account-services-pages'
import { authFetch, type User } from './auth'
import { PAYMENT_LOOKUPS, createApi, link, parseRoute, sortPolicies, today, type Api, type Route } from './dashboard-data'
import { dataOf, useResource } from './dashboard-parts'
import {
  AccountPage,
  ClaimsPage,
  Overview,
  PaymentsPage,
  PlanPage,
  PlansPage,
  PoliciesPage,
  PolicyPage,
} from './dashboard-views'
import { ClaimRecord, EditClaimPage, NewClaimPage } from './claim-pages'
import { newClaimMemory, type ClaimMemory } from './claims'
import { newMemory, type Memory } from './journey'
import { PayPage } from './pay-page'
import { cancelPolicy, parseCompare } from './servicing'
import { CancelPage } from './servicing-cancel'
import { ComparePage } from './servicing-compare'
import { PaymentDetailPage } from './servicing-payment'
import { ProfilePage } from './profile-page'
import { QuoteFormPage, QuotePage } from './quote-pages'
import './dashboard.css'
import './claims.css'

const NAV = [
  { section: 'overview', text: 'Overview', Icon: House },
  { section: 'policies', text: 'Policies', Icon: ShieldCheck },
  { section: 'claims', text: 'Claims', Icon: FileHeart },
  { section: 'payments', text: 'Payments', Icon: Wallet },
  { section: 'plans', text: 'Plans', Icon: LayoutGrid },
] as const

function onHashChange(notify: () => void) {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

export default function Dashboard({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [api] = useState(() => createApi(authFetch))
  const [version, setVersion] = useState(0)
  const [selectedId, select] = useState<string>()
  const [memory] = useState(newMemory)
  const [claimMemory] = useState(newClaimMemory)
  const main = useRef<HTMLElement>(null)
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash, () => '')
  const route = parseRoute(hash)
  // An inbox update may refer to a payment or claim changed by another user.
  useEffect(() => {
    if (route.section === 'inbox') api.clear()
  }, [api, route.section])
  // A quote belongs to the plans the customer is choosing from.
  const current = route.section === 'quotes' ? 'plans' : route.section
  // Reloading a page with a form on it would discard the answers.
  const hasForm = route.section === 'quotes' || ['quote', 'edit', 'new', 'claim', 'cancel'].includes(route.action ?? '')

  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.querySelector('h1')?.focus({ preventScroll: true })
  }, [hash])
  // The next person to sign in on this tab should not land on this person's page.
  useEffect(
    () => () => window.history.replaceState(null, '', window.location.pathname + window.location.search),
    [],
  )

  return (
    <div className="dash">
      <header className="dash-top">
        <a className="dash-brand" href={link('overview')} aria-label="Miale, overview">
          <img src="/sun.svg" alt="" />
          Miale
        </a>
        <nav aria-label="Main">
          {NAV.map(({ section, text, Icon }) => (
            <a key={section} href={link(section)} aria-current={current === section ? 'page' : undefined}>
              <Icon size={20} aria-hidden="true" />
              {text}
            </a>
          ))}
        </nav>
        <div className="dash-user">
          <a
            className="dash-inbox"
            href={link('inbox')}
            aria-label="Inbox"
            aria-current={route.section === 'inbox' ? 'page' : undefined}
          >
            <Bell size={20} aria-hidden="true" />
            <span className="dash-user-name">Inbox</span>
          </a>
          <a href={link('account')} aria-label="Your account" aria-current={route.section === 'account' ? 'page' : undefined}>
            <span className="dash-initials" aria-hidden="true">
              {user.firstName.charAt(0)}
              {user.lastName.charAt(0)}
            </span>
            <span className="dash-user-name">{user.firstName}</span>
          </a>
          <button type="button" onClick={onLogout} aria-label="Sign out">
            <LogOut size={19} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>
      <main className="dash-main" ref={main}>
        {route.section === 'inbox' ? (
          <InboxPage key={version} fetcher={authFetch} />
        ) : (
          <View key={version} {...{ api, route, user, onLogout, selectedId, select, memory, claimMemory }} />
        )}
        {!hasForm && (
          <div className="dash-refresh">
            <button
              type="button"
              className="dash-link"
              onClick={() => {
                api.clear()
                setVersion(version + 1)
              }}
            >
              <RotateCw size={15} aria-hidden="true" /> Refresh
            </button>
          </div>
        )}
      </main>
    </div>
  )
}

type ViewProps = {
  api: Api
  route: Route
  user: User
  onLogout: () => void
  selectedId?: string
  select: (id: string) => void
  memory: Memory
  claimMemory: ClaimMemory
}

const cancel = (policyId: string) => cancelPolicy(authFetch, policyId)
const never = () => new Promise<never>(() => {})

/** Loads what the current page needs and hands it to a view that only draws. */
function View({ api, route, user, onLogout, selectedId, select, memory, claimMemory }: ViewProps) {
  const { section, id, action } = route
  // Part of the key of every record that a profile, purchase, payment or claim can change.
  const [revision, setRevision] = useState(0)
  const onChanged = useCallback(() => setRevision((n) => n + 1), [])
  const day = today()
  const policies = useResource(`policies:${revision}`, api.policies)
  const claims = useResource(`claims:${revision}`, api.claims)
  const catalogue = useResource('catalogue', api.catalogue)
  const [paymentLimit, setPaymentLimit] = useState(PAYMENT_LOOKUPS)
  const policyRef = section === 'policies' && !action ? id : undefined
  const needsPayments = section === 'overview' || (section === 'payments' && !id)
  const payments = useResource(
    `payments:${policyRef ?? needsPayments}:${revision}:${paymentLimit}`,
    policyRef ? () => api.paymentsFor(policyRef) : needsPayments ? () => api.payments(paymentLimit) : never,
  )

  const owned = sortPolicies(dataOf(policies) ?? [], day)
  const policyId =
    section === 'policies'
      ? action
        ? undefined
        : id
      : section === 'overview'
        ? (owned.find((policy) => policy.id === selectedId) ?? owned[0])?.id
        : undefined
  const detail = useResource(`policy:${policyId}:${revision}`, policyId ? () => api.policy(policyId) : never)

  const quoteId = section === 'quotes' ? id : undefined
  const quote = useResource(`quote:${quoteId}:${revision}`, quoteId ? () => api.quote(quoteId) : never)
  const planId = section === 'plans' ? id : dataOf(quote)?.planId
  const plan = useResource(`plan:${planId}`, planId ? () => api.plan(planId) : never)
  const needsProfile = section === 'account' || section === 'quotes' || action === 'quote'
  const profile = useResource(`profile:${needsProfile}:${revision}`, needsProfile ? api.profile : never)
  const names = dataOf(catalogue)

  switch (section) {
    case 'policies':
      if (id && action === 'pay') {
        return <PayPage key={id} policyId={id} {...{ api, day, onChanged }} catalogue={names} />
      }
      if (id && action === 'cancel') {
        return <CancelPage key={id} policyId={id} {...{ api, cancel, claims, onChanged }} catalogue={names} />
      }
      if (id && action === 'claim') {
        return <NewClaimPage key={id} policyId={id} {...{ api, day, onChanged }} memory={claimMemory} catalogue={names} />
      }
      return id ? (
        <PolicyPage {...{ detail, claims, payments, day }} catalogue={names} />
      ) : (
        <PoliciesPage policies={policies} catalogue={names} day={day} />
      )
    case 'claims':
      if (action === 'new') return <NewClaimPage {...{ api, day, onChanged }} memory={claimMemory} catalogue={names} />
      if (id && action === 'edit') {
        return <EditClaimPage key={id} claimId={id} {...{ api, day, onChanged }} memory={claimMemory} catalogue={names} />
      }
      return id ? (
        <ClaimRecord
          key={id}
          claimId={id}
          {...{ api, day, onChanged }}
          listed={dataOf(claims)?.find((claim) => claim.id === id)?.status}
        />
      ) : (
        <ClaimsPage claims={claims} />
      )
    case 'payments':
      return id ? (
        <PaymentDetailPage key={id} paymentId={id} {...{ api, policies, claims }} catalogue={names} />
      ) : (
        <PaymentsPage payments={payments} onMore={() => setPaymentLimit((limit) => limit + PAYMENT_LOOKUPS)} />
      )
    case 'quotes':
      return <QuotePage key={id} {...{ user, quote, plan, profile, day, memory, api, onChanged }} catalogue={names} />
    case 'plans':
      if (id && action === 'quote') {
        return <QuoteFormPage key={id} {...{ plan, profile, day, memory }} createQuote={api.createQuote} />
      }
      if (action === 'compare') {
        return <ComparePage ids={parseCompare(window.location.hash) ?? []} catalogue={catalogue} loadPlan={api.plan} />
      }
      return id ? <PlanPage plan={plan} /> : <PlansPage catalogue={catalogue} />
    case 'account':
      if (action === 'edit') {
        return <ProfilePage {...{ user, profile, day, memory, onSaved: onChanged }} save={api.saveProfile} />
      }
      return <AccountPage user={user} profile={profile} onLogout={onLogout} />
    default:
      return <Overview {...{ user, policies, claims, payments, catalogue, detail, selectedId, day }} onSelect={select} />
  }
}
