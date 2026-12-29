/** What both signed-in workspaces share: the page in the address, its title, and the way past the menu. */
import { useEffect, useSyncExternalStore, type RefObject } from 'react'
import type { Route } from './dashboard-data'
import type { StaffRoute } from './staff-data'

function onHashChange(notify: () => void) {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}
export const useHash = () => useSyncExternalStore(onHashChange, () => window.location.hash, () => '')

/**
 * Titles end up in the browser's history, on shared screens and in other apps' window lists. They come from the kind of
 * page alone, never from a record, so they cannot name a person, a policy or a treatment.
 */
export function customerTitle({ section, id, action }: Route): string {
  switch (section) {
    case 'overview':
      return 'Overview'
    case 'policies':
      if (action === 'pay') return 'Pay your premium'
      if (action === 'cancel') return 'Cancel a policy'
      if (action === 'claim') return 'New claim'
      return id ? 'Policy details' : 'Policies'
    case 'claims':
      if (action === 'new') return 'New claim'
      if (action === 'edit') return 'Edit your claim'
      return id ? 'Claim details' : 'Claims'
    case 'payments':
      return id ? 'Payment details' : 'Payments'
    case 'plans':
      if (action === 'compare') return 'Compare plans'
      if (action === 'quote') return 'Get a quote'
      return id ? 'Plan details' : 'Plans'
    case 'quotes':
      return 'Your quote'
    case 'account':
      return action === 'edit' ? 'Insurance profile' : 'Account'
    case 'inbox':
      return 'Inbox'
  }
}

export function staffTitle({ section, id, action }: StaffRoute): string {
  switch (section) {
    case 'claims':
      return id ? 'Claim review' : 'Claims queue'
    case 'plans':
      return action === 'import' ? 'Import a plan' : 'Manage plans'
    case 'insurers':
      return 'Insurers'
    case 'team':
      return 'Team'
    case 'recovery':
      return id ? 'Recover a payout' : 'Payment recovery'
  }
}

/** Set again for each address, because a page that did not load puts its own title there. */
export function useTitle(title: string, hash: string) {
  useEffect(() => {
    document.title = `${title} | Miale`
  }, [title, hash])
}

/**
 * Brings all of what the Tab key reaches into view, clear of the bar at the bottom (scroll-padding in dashboard.css).
 * Firefox leaves it where it is when any part of it shows already.
 */
export function showWhole({ target, currentTarget }: { target: EventTarget; currentTarget: EventTarget }) {
  if (target !== currentTarget && target instanceof Element && target.matches(':focus-visible')) {
    target.scrollIntoView({ block: 'nearest' })
  }
}

/** The first stop of the Tab key. The address holds the page, so this moves the focus itself and leaves the address alone. */
export function SkipLink({ hash, main }: { hash: string; main: RefObject<HTMLElement | null> }) {
  return (
    <a
      className="dash-skip"
      tabIndex={0}
      href={hash || '#/'}
      onClick={(event) => {
        const target = main.current
        if (!target || event.ctrlKey || event.metaKey || event.shiftKey) return
        event.preventDefault()
        // Only for now. If it stayed, a click beside a button would move the focus to the whole page.
        target.tabIndex = -1
        target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true })
        target.focus()
      }}
    >
      Skip to main content
    </a>
  )
}
