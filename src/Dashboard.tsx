import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Bell, FileHeart, House, LayoutGrid, LogOut, RotateCw, ShieldCheck, UserRound, Wallet } from 'lucide-react'
import { authFetch, type User } from './auth'
import { Brand } from './brand'
import { createApi, link, parseRoute, sortPolicies, today, type Api, type Route } from './dashboard-data'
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
import { page, PageBoundary } from './page-loader'
import { newPlanView, type PlanView } from './plan-finder'
import { cancelPolicy, parseCompare } from './servicing'
import { customerTitle, showWhole, SkipLink, UnsavedNotice, usePlace, useTitle } from './workspace'
import './dashboard.css'
import './claims.css'
import './inbox.css'

// These are fetched when a link to them is pointed at, touched or focused, so nobody pays for pages they never open.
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

function pageFor({ section, id, action }: Route) {
  switch (section) {
    case 'inbox':
      return InboxPage
    case 'policies':
      return action === 'pay' ? PayPage : action === 'cancel' ? CancelPage : action === 'claim' ? NewClaimPage : undefined
    case 'claims':
      return action || id ? ClaimRecord : undefined
    case 'payments':
      return id ? PaymentDetailPage : undefined
    case 'quotes':
      return QuotePage
    case 'plans':
      return action === 'quote' ? QuoteFormPage : action === 'compare' ? ComparePage : undefined
    case 'account':
      return action === 'edit' ? ProfilePage : undefined
  }
}

/** Fetches the code of the page behind a link, so it is on its way before the link is followed. */
function prepare({ target }: { target: EventTarget | null }) {
  const href = target instanceof Element && target.closest('a[href^="#/"]')?.getAttribute('href')
  if (href) void pageFor(parseRoute(href))?.preload().catch(() => {})
}

const NAV = [
  { section: 'overview', text: 'Overview', Icon: House },
  { section: 'policies', text: 'Policies', Icon: ShieldCheck },
  { section: 'claims', text: 'Claims', Icon: FileHeart },
  { section: 'payments', text: 'Payments', Icon: Wallet },
  { section: 'plans', text: 'Plans', Icon: LayoutGrid },
] as const

export default function Dashboard({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [api] = useState(() => createApi(authFetch))
  const [version, setVersion] = useState(0)
  const [selectedId, select] = useState<string>()
  const [memory] = useState<Memory>(() => ({ drafts: new Map(), names: new Map() }))
  const [claimMemory] = useState<ClaimMemory>(() => new Map())
  const [planView] = useState(() => newPlanView())
  const main = useRef<HTMLElement>(null)
  const { hash, leaving, question } = usePlace()
  const route = parseRoute(hash)
  useTitle(customerTitle(route), hash)
  // A message may be about a policy, payment or claim that has changed since it was read. Plans and the profile have not.
  useEffect(() => {
    if (route.section !== 'inbox') return
    api.forgetCover()
    api.forgetClaims()
  }, [api, route.section])
  // A quote belongs to the plans the customer is choosing from.
  const current = route.section === 'quotes' ? 'plans' : route.section
  // Reloading a page with a form on it would discard the answers.
  const hasForm = route.section === 'quotes' || ['quote', 'edit', 'new', 'claim', 'cancel'].includes(route.action ?? '')

  return (
    <div className="dash" onPointerDown={prepare} onMouseOver={prepare} onFocus={prepare}>
      <SkipLink hash={hash} main={main} />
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
          <a href={link('account')} aria-label={`Your account, ${user.firstName}`} aria-current={route.section === 'account' ? 'page' : undefined}>
            <UserRound size={20} aria-hidden="true" />
            <span className="dash-user-name">{user.firstName}</span>
          </a>
          <button type="button" onClick={onLogout} aria-label="Sign out">
            <LogOut size={19} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>
      <main className="dash-main" ref={main} onFocus={showWhole}>
        {!hasForm && <UnsavedNotice />}
        <PageBoundary place={hash}>
          {route.section === 'inbox' ? (
            <Opened hash={hash} main={main}>
              <InboxPage key={version} fetcher={authFetch} />
            </Opened>
          ) : (
            <View key={version} {...{ api, route, user, onLogout, selectedId, select, memory, claimMemory, planView, hash, main }} />
          )}
        </PageBoundary>
        {!hasForm && (
          <div className="dash-refresh">
            <button
              type="button"
              className="dash-link"
              onClick={() =>
                leaving(() => {
                  api.clear()
                  setVersion(version + 1)
                })
              }
            >
              <RotateCw size={15} aria-hidden="true" /> Refresh
            </button>
          </div>
        )}
      </main>
      {question}
    </div>
  )
}

type Place = { hash: string; main: RefObject<HTMLElement | null> }

/** A page that may still be on its way. Only the page itself waits, so what surrounds it keeps its state. */
function Opened({ hash, main, children }: Place & { children: ReactNode }) {
  return (
    <Suspense fallback={<Async resource={{ state: 'loading' }} what="this page" rows={5}>{() => null}</Async>}>
      {children}
      <Arrive hash={hash} main={main} />
    </Suspense>
  )
}

/** Starts each page at its top and heading. Inside the suspended part, so it waits for a page that is still loading. */
function Arrive({ hash, main }: Place) {
  useEffect(() => {
    // Both need the page laid out. In the next frame that happens once, and not again for each record that is here.
    const frame = requestAnimationFrame(() => {
      // On a slow phone someone can be in a field before this frame comes, and would lose the letters they typed.
      if (main.current?.querySelector('input:focus, select:focus, textarea:focus')) return
      window.scrollTo(0, 0)
      main.current?.querySelector('h1')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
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
  planView: PlanView
}

const cancel = (policyId: string) => cancelPolicy(authFetch, policyId)
const never = () => new Promise<never>(() => {})

function View({ hash, main, ...props }: ViewProps & Place) {
  return (
    <Opened hash={hash} main={main}>
      {usePage(props)}
    </Opened>
  )
}

/** Loads what the current page needs and hands it to a view that only draws. */
function usePage({ api, route, user, onLogout, selectedId, select, memory, claimMemory, planView }: ViewProps): ReactNode {
  const { section, id, action } = route
  // Part of the key of every record that a profile, purchase, payment or claim can change.
  const [revision, setRevision] = useState(0)
  const onChanged = useCallback(() => setRevision((n) => n + 1), [])
  const day = today()
  // Each page asks only for what it shows. The gateway allows two requests a second once a burst is spent.
  const needsPolicies = section === 'overview' || (section === 'policies' && !id)
  const needsClaims = (section === 'claims' && !id && !action) || (section === 'policies' && !!id && (!action || action === 'cancel'))
  const policies = useResource(`policies:${needsPolicies}:${revision}`, needsPolicies ? api.policies : never)
  const claims = useResource(`claims:${needsClaims}:${revision}`, needsClaims ? api.claims : never)
  const isOverview = section === 'overview'
  const recentClaims = useResource(`recent-claims:${isOverview}:${revision}`, isOverview ? api.recentClaims : never)
  const [paymentPages, setPaymentPages] = useState(1)
  const policyRef = section === 'policies' && !action ? id : undefined
  const listsPayments = section === 'payments' && !id
  const needsPayments = isOverview || listsPayments
  // Payouts and refunds arrive without the customer doing anything here, so opening the list reads it again. This has
  // to stay above the read below, which runs right after it.
  useLayoutEffect(() => {
    if (listsPayments) api.forgetPayments()
  }, [api, listsPayments])
  const payments = useResource(
    `payments:${policyRef ?? (needsPayments && section)}:${revision}:${paymentPages}`,
    policyRef
      ? (signal) => api.paymentsFor(policyRef, signal)
      : needsPayments
        ? (signal) => api.payments(paymentPages, signal)
        : never,
  )

  const owned = sortPolicies(dataOf(policies) ?? [], day)
  const policyId =
    section === 'policies'
      ? policyRef
      : isOverview
        ? (owned.find((policy) => policy.id === selectedId) ?? owned[0])?.id
        : undefined
  const detail = useResource(`policy:${policyId}:${revision}`, policyId ? (signal) => api.policy(policyId, signal) : never)

  const quoteId = section === 'quotes' ? id : undefined
  const quote = useResource(`quote:${quoteId}:${revision}`, quoteId ? (signal) => api.quote(quoteId, signal) : never)
  const planId = section === 'plans' ? id : dataOf(quote)?.planId
  const plan = useResource(`plan:${planId}`, planId ? (signal) => api.plan(planId, signal) : never)
  const needsProfile = section === 'account' || section === 'quotes' || action === 'quote'
  const profile = useResource(`profile:${needsProfile}:${revision}`, needsProfile ? api.profile : never)

  // The plan list reads its own pages. Pages about a policy ask for its insurer's, and a plan names itself.
  const isNew = isOverview && dataOf(policies)?.length === 0
  const codes = [...new Set(policyRef ? [dataOf(detail)?.insurerCode ?? ''] : owned.map((policy) => policy.insurerCode))].sort().filter(Boolean)
  const catalogue = useResource(
    `catalogue:${isNew ? 'some' : codes.join()}`,
    isNew ? api.somePlans : codes.length ? (signal) => api.names(codes, signal) : never,
  )
  const names = dataOf(catalogue)

  switch (section) {
    case 'policies':
      if (id && action === 'pay') {
        return <PayPage key={id} policyId={id} {...{ api, day, onChanged }} />
      }
      if (id && action === 'cancel') {
        return <CancelPage key={id} policyId={id} {...{ api, cancel, claims, onChanged }} />
      }
      if (id && action === 'claim') {
        return <NewClaimPage key={id} policyId={id} {...{ api, day, onChanged }} memory={claimMemory} />
      }
      return id ? (
        <PolicyPage {...{ detail, claims, payments, day }} catalogue={names} />
      ) : (
        <PoliciesPage policies={policies} catalogue={names} day={day} />
      )
    case 'claims':
      if (action === 'new') return <NewClaimPage {...{ api, day, onChanged }} memory={claimMemory} />
      if (id && action === 'edit') {
        return <EditClaimPage key={id} claimId={id} {...{ api, day, onChanged }} memory={claimMemory} />
      }
      return id ? (
        <ClaimRecord
          key={id}
          claimId={id}
          {...{ api, day, onChanged }}
          listed={api.listedStatus(id)}
        />
      ) : (
        <ClaimsPage claims={claims} />
      )
    case 'payments':
      return id ? (
        <PaymentDetailPage key={id} paymentId={id} api={api} />
      ) : (
        <PaymentsPage payments={payments} onMore={() => setPaymentPages((pages) => pages + 1)} />
      )
    case 'quotes':
      return <QuotePage key={id} {...{ user, quote, plan, profile, day, memory, api, onChanged }} />
    case 'plans':
      if (id && action === 'quote') {
        return <QuoteFormPage key={id} {...{ plan, profile, day, memory }} createQuote={api.createQuote} />
      }
      if (action === 'compare') {
        return <ComparePage ids={parseCompare(window.location.hash) ?? []} api={api} />
      }
      return id ? <PlanPage plan={plan} /> : <PlansPage api={api} view={planView} />
    case 'account':
      if (action === 'edit') {
        return <ProfilePage {...{ user, profile, day, memory, onSaved: onChanged }} save={api.saveProfile} />
      }
      return <AccountPage user={user} profile={profile} onLogout={onLogout} />
    default:
      return <Overview {...{ user, policies, payments, catalogue, detail, selectedId, day }} claims={recentClaims} onSelect={select} />
  }
}
