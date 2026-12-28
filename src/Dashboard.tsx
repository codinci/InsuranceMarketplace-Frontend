import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { Bell, FileHeart, House, LayoutGrid, LogOut, RotateCw, ShieldCheck, UserRound, Wallet } from 'lucide-react'
import { authFetch, type User } from './auth'
import { Brand } from './brand'
import { OVERVIEW_LOOKUPS, PAYMENT_LOOKUPS, createApi, link, parseRoute, sortPolicies, today, type Api, type Route } from './dashboard-data'
import { Async, dataOf, useResource } from './dashboard-parts'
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
import type { ClaimMemory } from './claims'
import type { Memory } from './journey'
import { page, PageBoundary, whenIdle } from './page-loader'
import { cancelPolicy, parseCompare } from './servicing'
import './dashboard.css'
import './claims.css'

// The pages above draw first. These wait until they are opened, or until the browser is idle.
const InboxPage = page(() => import('./inbox-page').then((m) => m.InboxPage))
const NewClaimPage = page(() => import('./claim-pages').then((m) => m.NewClaimPage))
const EditClaimPage = page(() => import('./claim-pages').then((m) => m.EditClaimPage))
const ClaimRecord = page(() => import('./claim-pages').then((m) => m.ClaimRecord))
const QuoteFormPage = page(() => import('./quote-pages').then((m) => m.QuoteFormPage))
const QuotePage = page(() => import('./quote-pages').then((m) => m.QuotePage))
const PayPage = page(() => import('./pay-page').then((m) => m.PayPage))
const ProfilePage = page(() => import('./profile-page').then((m) => m.ProfilePage))
const CancelPage = page(() => import('./servicing-cancel').then((m) => m.CancelPage))
const ComparePage = page(() => import('./servicing-compare').then((m) => m.ComparePage))
const PaymentDetailPage = page(() => import('./servicing-payment').then((m) => m.PaymentDetailPage))
const LATER = [
  InboxPage, NewClaimPage, EditClaimPage, ClaimRecord, QuoteFormPage, QuotePage, PayPage, ProfilePage, CancelPage, ComparePage,
  PaymentDetailPage,
]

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
  const [memory] = useState<Memory>(() => ({ drafts: new Map(), names: new Map() }))
  const [claimMemory] = useState<ClaimMemory>(() => new Map())
  const main = useRef<HTMLElement>(null)
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash, () => '')
  const route = parseRoute(hash)
  // A message may be about a policy, payment or claim that has changed since it was read. Plans and the profile have not.
  useEffect(() => {
    if (route.section !== 'inbox') return
    api.forgetCover()
    api.forgetClaims()
  }, [api, route.section])
  useEffect(() => whenIdle(() => LATER.forEach((later) => void later.preload().catch(() => {}))), [])
  // A quote belongs to the plans the customer is choosing from.
  const current = route.section === 'quotes' ? 'plans' : route.section
  // Reloading a page with a form on it would discard the answers.
  const hasForm = route.section === 'quotes' || ['quote', 'edit', 'new', 'claim', 'cancel'].includes(route.action ?? '')

  // The next person to sign in on this tab should not land on this person's page.
  useEffect(
    () => () => window.history.replaceState(null, '', window.location.pathname + window.location.search),
    [],
  )

  return (
    <div className="dash">
      <header className="dash-top">
        <a className="dash-brand" href={link('overview')} aria-label="Miale, overview">
          <Brand />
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
            <UserRound size={20} aria-hidden="true" />
            <span className="dash-user-name">{user.firstName}</span>
          </a>
          <button type="button" onClick={onLogout} aria-label="Sign out">
            <LogOut size={19} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>
      <main className="dash-main" ref={main}>
        <PageBoundary place={hash}>
          <Suspense fallback={<Async resource={{ state: 'loading' }} what="this page" rows={5}>{() => null}</Async>}>
            {route.section === 'inbox' ? (
              <InboxPage key={version} fetcher={authFetch} />
            ) : (
              <View key={version} {...{ api, route, user, onLogout, selectedId, select, memory, claimMemory }} />
            )}
            <Arrive hash={hash} main={main} />
          </Suspense>
        </PageBoundary>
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

/** Starts each page at its top and heading. Inside the suspended part, so it waits for a page that is still loading. */
function Arrive({ hash, main }: { hash: string; main: RefObject<HTMLElement | null> }) {
  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.querySelector('h1')?.focus({ preventScroll: true })
  }, [hash, main])
  return null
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
  // Each page asks only for what it shows. The gateway allows two requests a second once a burst is spent.
  const needsPolicies = section === 'overview' || (section === 'policies' && !id) || (section === 'payments' && !!id)
  const needsClaims =
    section === 'overview' ||
    (section === 'claims' && !action) ||
    (section === 'policies' && !!id && (!action || action === 'cancel')) ||
    (section === 'payments' && !!id)
  const needsNames = section !== 'account' && !(section === 'claims' && !action) && !(section === 'payments' && !id)
  const policies = useResource(`policies:${needsPolicies}:${revision}`, needsPolicies ? api.policies : never)
  const claims = useResource(`claims:${needsClaims}:${revision}`, needsClaims ? api.claims : never)
  const catalogue = useResource(`catalogue:${needsNames}`, needsNames ? api.catalogue : never)
  const [paymentLimit, setPaymentLimit] = useState(PAYMENT_LOOKUPS)
  const lookups = section === 'overview' ? OVERVIEW_LOOKUPS : paymentLimit
  const policyRef = section === 'policies' && !action ? id : undefined
  const needsPayments = section === 'overview' || (section === 'payments' && !id)
  const payments = useResource(
    `payments:${policyRef ?? needsPayments}:${revision}:${lookups}`,
    policyRef ? () => api.paymentsFor(policyRef) : needsPayments ? () => api.payments(lookups) : never,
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
