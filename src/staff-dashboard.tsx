import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Building2, FileHeart, LayoutGrid, LogOut, UsersRound, Wallet } from 'lucide-react'
import { authFetch, type User } from './auth'
import { humanise } from './dashboard-data'
import { InsurersPage, TeamPage } from './staff-admin'
import { ClaimReviewPage, QueuePage, type QueueView } from './staff-claims'
import { createStaffApi, isAdmin, isPlatformAdmin, parseStaffRoute, sectionsFor, staffLink, type StaffSection } from './staff-data'
import { useLive } from './staff-parts'
import { AdminPlansPage, ImportPlanPage } from './staff-plans'
import { PayoutPage, RecoveryPage, type Attempts } from './staff-recovery'
import './dashboard.css'
import './staff.css'

const NAV: Record<StaffSection, { text: string; Icon: typeof Wallet }> = {
  claims: { text: 'Claims', Icon: FileHeart },
  plans: { text: 'Plans', Icon: LayoutGrid },
  insurers: { text: 'Insurers', Icon: Building2 },
  team: { text: 'Team', Icon: UsersRound },
  recovery: { text: 'Recovery', Icon: Wallet },
}

function onHashChange(notify: () => void) {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

/** The staff workspace. Everything it knows lives in this component, so signing out forgets it. */
export default function StaffDashboard({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [api] = useState(() => createStaffApi(authFetch))
  const [attempts] = useState<Attempts>(() => new Map())
  const [queue, setQueue] = useState<QueueView>({ status: '', page: 0 })
  const insurers = useLive('insurers', api.insurers)
  const main = useRef<HTMLElement>(null)
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash, () => '')
  const route = parseStaffRoute(hash, user)

  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.querySelector('h1')?.focus({ preventScroll: true })
  }, [hash])
  // The next person to sign in on this tab should not land on this person's page.
  useEffect(
    () => () => window.history.replaceState(null, '', window.location.pathname + window.location.search),
    [],
  )

  const insurerName =
    (insurers.resource.state === 'ready' && insurers.resource.data.find((insurer) => insurer.id === user.insurerId)?.name) ||
    'your insurer'
  const scope = isPlatformAdmin(user) ? 'All insurers' : user.insurerId ? humanScope(insurerName) : 'No insurer'

  function page() {
    const { section, id } = route
    switch (section) {
      case 'plans':
        return route.action === 'import' ? (
          <ImportPlanPage {...{ api, user, insurers }} />
        ) : (
          <AdminPlansPage {...{ api, user, insurers }} />
        )
      case 'insurers':
        return <InsurersPage {...{ api, insurers }} />
      case 'team':
        return <TeamPage {...{ api, user, insurers, insurerName }} />
      case 'recovery':
        return id ? <PayoutPage key={id} claimId={id} {...{ api, attempts }} /> : <RecoveryPage {...{ api, attempts }} />
      default:
        return id ? (
          <ClaimReviewPage key={id} claimId={id} {...{ api, user }} />
        ) : (
          <QueuePage {...{ api, user }} view={queue} onView={setQueue} />
        )
    }
  }

  return (
    <div className="dash staff">
      <header className="dash-top">
        <a className="dash-brand" href={staffLink('claims')} aria-label="Miale staff, claims queue">
          <img src="/sun.svg" alt="" />
          Miale
        </a>
        <nav aria-label="Main">
          {sectionsFor(user).map((section) => {
            const { text, Icon } = NAV[section]
            return (
              <a key={section} href={staffLink(section)} aria-current={route.section === section ? 'page' : undefined}>
                <Icon size={20} aria-hidden="true" />
                {text}
              </a>
            )
          })}
        </nav>
        <div className="dash-user">
          <div className="staff-who">
            <strong>
              {user.firstName} {user.lastName}
            </strong>
            <span>
              {humanise(isAdmin(user) ? 'ADMIN' : 'ADJUSTER')} · {scope}
            </span>
          </div>
          <button type="button" onClick={onLogout} aria-label="Sign out">
            <LogOut size={19} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>
      <main className="dash-main" ref={main}>
        {page()}
      </main>
    </div>
  )
}

const humanScope = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)
