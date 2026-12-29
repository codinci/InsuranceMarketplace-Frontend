/** What both signed-in workspaces share: the page in the address, its title, and the way past the menu. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ConfirmDialog } from './confirm-dialog'
import type { Route } from './dashboard-data'
import type { StaffRoute } from './staff-data'
import { atRisk, unmark, unmarkAll, useUnsaved, type Unsaved } from './unsaved'

/** Each place in the browser's history is numbered, because going back to a page needs to know how far away it is. */
const placeNumber = (): number | undefined => window.history.state?.at
const number = (at: number, hash = window.location.hash) =>
  window.history.replaceState({ ...window.history.state, at }, '', hash || window.location.pathname + window.location.search)

/** Opens a page in place of this one, so Back does not return to a page that is of no use any more. */
export function replacePage(hash: string) {
  window.history.replaceState({ at: placeNumber() }, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

type Question = { about: Unsaved; leave: () => void; stay: () => void }

/**
 * The page in the address. A page with answers that would be lost stays until the person agrees to leave it, whichever
 * way they go: by a link, with Back or by typing an address. The browser has moved on by then and cannot be stopped, so
 * the old page stays on screen, and staying goes back to its place. Signing out closes the workspace and asks nothing.
 */
export function usePlace(): { hash: string; leaving: (go: () => void) => void; question: ReactNode } {
  const [hash, setHash] = useState(() => (typeof window === 'undefined' ? '' : window.location.hash))
  const [question, ask] = useState<Question>()
  const place = useRef({ hash, at: 0, returning: false })

  useLayoutEffect(() => {
    const here = place.current
    here.at = placeNumber() ?? 0
    number(here.at)

    function open() {
      here.hash = window.location.hash
      here.at = placeNumber() ?? here.at
      ask(undefined)
      setHash(here.hash)
    }
    function stay() {
      ask(undefined)
      const away = (placeNumber() ?? here.at) - here.at
      here.returning = true
      const settle = () => {
        window.removeEventListener('hashchange', settle)
        window.clearTimeout(late)
        if (!here.returning) return
        here.returning = false
        // The way back can lead elsewhere when the history has places from before this page numbered them.
        if (window.location.hash !== here.hash) number(here.at, here.hash)
      }
      const late = window.setTimeout(settle, 1000)
      window.addEventListener('hashchange', settle)
      if (away) window.history.go(-away)
      else settle()
    }
    function onHashChange() {
      if (here.returning) return
      if (placeNumber() === undefined) number(here.at + 1)
      const about = atRisk()
      // A reset link has a page of its own, which comes before the workspace.
      if (!about || window.location.hash === here.hash || window.location.hash.startsWith('#/reset-password')) open()
      else ask({ about, leave: open, stay })
    }
    window.addEventListener('hashchange', onHashChange)
    // The address may have changed since the first render.
    if (window.location.hash !== here.hash) open()
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      here.returning = false
      unmarkAll()
      // The next person to sign in on this tab should not land on this person's page.
      window.history.replaceState({ at: placeNumber() }, '', window.location.pathname + window.location.search)
    }
  }, [])

  const leaving = useCallback((go: () => void) => {
    const about = atRisk()
    if (!about) return go()
    ask({
      about,
      stay: () => ask(undefined),
      leave: () => {
        ask(undefined)
        go()
      },
    })
  }, [])

  return {
    hash,
    leaving,
    question: question && (
      <ConfirmDialog
        title="Leave without saving?"
        action="Leave and discard"
        stay="Keep editing"
        busy={false}
        onConfirm={question.leave}
        onClose={question.stay}
      >
        <p>{question.about.text} If you leave this page now, you lose what you entered.</p>
      </ConfirmDialog>
    ),
  }
}

/** Says on other pages that answers are waiting, because a reload or signing out would lose them. */
export function UnsavedNotice() {
  const waiting = useUnsaved().filter(({ href }) => href)
  const [discarding, discard] = useState<Unsaved>()
  return (
    <>
      {waiting.map((unsaved) => (
        <div className="dash-unsaved" key={unsaved.key} role="group" aria-label="Not saved yet">
          <p>{unsaved.text} Your answers stay in this tab until you reload or sign out.</p>
          <a className="dash-link" href={unsaved.href}>
            Continue
          </a>
          <button type="button" className="dash-link" onClick={() => discard(unsaved)}>
            Discard
          </button>
        </div>
      ))}
      {discarding && (
        <DiscardDialog
          text={discarding.text}
          onClose={() => discard(undefined)}
          onConfirm={() => {
            discarding.discard?.()
            unmark(discarding.key)
            discard(undefined)
          }}
        />
      )}
    </>
  )
}

export function DiscardDialog(props: { text: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <ConfirmDialog title="Discard your answers?" action="Discard" stay="Keep them" busy={false} onConfirm={props.onConfirm} onClose={props.onClose}>
      <p>{props.text} You can’t get your answers back.</p>
    </ConfirmDialog>
  )
}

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
