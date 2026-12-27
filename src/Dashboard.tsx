import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { FileHeart, House, LayoutGrid, LogOut, RotateCw, ShieldCheck, Wallet } from 'lucide-react'
import { authFetch, type User } from './auth'
import { createApi, link, parseRoute, sortPolicies, today, type Api, type Route } from './dashboard-data'
import { dataOf, useResource } from './dashboard-parts'
import {
  AccountPage,
  ClaimPage,
  ClaimsPage,
  Overview,
  PaymentsPage,
  PlanPage,
  PlansPage,
  PoliciesPage,
  PolicyPage,
} from './dashboard-views'
import './dashboard.css'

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
  const main = useRef<HTMLElement>(null)
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash, () => '')
  const route = parseRoute(hash)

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
            <a key={section} href={link(section)} aria-current={route.section === section ? 'page' : undefined}>
              <Icon size={20} aria-hidden="true" />
              {text}
            </a>
          ))}
        </nav>
        <div className="dash-user">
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
        <View
          key={version}
          {...{ api, route, user, onLogout, selectedId, select }}
        />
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
}

const never = () => new Promise<never>(() => {})

/** Loads what the current page needs and hands it to a view that only draws. */
function View({ api, route, user, onLogout, selectedId, select }: ViewProps) {
  const { section, id } = route
  const day = today()
  const policies = useResource('policies', api.policies)
  const claims = useResource('claims', api.claims)
  const catalogue = useResource('catalogue', api.catalogue)
  const needsPayments = section === 'overview' || section === 'payments' || (section === 'policies' && !!id)
  const payments = useResource(`payments:${needsPayments}`, needsPayments ? api.payments : never)

  const onClaim = section === 'claims' && id ? id : undefined
  const claim = useResource(`claim:${onClaim}`, onClaim ? () => api.claim(onClaim) : never)
  const history = useResource(`history:${onClaim}`, onClaim ? () => api.history(onClaim) : never)
  const documents = useResource(`documents:${onClaim}`, onClaim ? () => api.documents(onClaim) : never)

  const owned = sortPolicies(dataOf(policies) ?? [], day)
  const policyId =
    section === 'policies'
      ? id
      : section === 'claims'
        ? onClaim && dataOf(claim)?.policyId
        : section === 'overview'
          ? (owned.find((policy) => policy.id === selectedId) ?? owned[0])?.id
          : undefined
  const detail = useResource(`policy:${policyId}`, policyId ? () => api.policy(policyId) : never)

  const planId = section === 'plans' ? id : undefined
  const plan = useResource(`plan:${planId}`, planId ? () => api.plan(planId) : never)
  const onAccount = section === 'account'
  const profile = useResource(`profile:${onAccount}`, onAccount ? api.profile : never)
  const names = dataOf(catalogue)

  switch (section) {
    case 'policies':
      return id ? (
        <PolicyPage {...{ detail, claims, payments, day }} catalogue={names} />
      ) : (
        <PoliciesPage policies={policies} catalogue={names} day={day} />
      )
    case 'claims':
      return id ? (
        <ClaimPage {...{ claim, history, documents }} policy={dataOf(detail)} documentUrl={api.documentUrl} />
      ) : (
        <ClaimsPage claims={claims} />
      )
    case 'payments':
      return <PaymentsPage payments={payments} />
    case 'plans':
      return id ? <PlanPage plan={plan} /> : <PlansPage catalogue={catalogue} />
    case 'account':
      return <AccountPage user={user} profile={profile} onLogout={onLogout} />
    default:
      return <Overview {...{ user, policies, claims, payments, catalogue, detail, selectedId, day }} onSelect={select} />
  }
}
