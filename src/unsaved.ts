/**
 * What the person has entered and not saved. It is known to the open page only: nothing is written to storage, and a
 * mark never holds an answer. The browser is asked to warn before a reload only while there is something to lose, so
 * a page without answers still comes back at once with Back. The workspace forgets every mark when it closes.
 */
import { useCallback, useId, useLayoutEffect, useSyncExternalStore } from 'react'

export type Unsaved = {
  key: string
  /** One sentence about the kind of form. Never a name, a treatment or another answer. */
  text: string
  /** Where the answers wait while this page stays open. Without it, they are gone once their form is. */
  href?: string
  discard?: () => void
}

let marks: Unsaved[] = []
const listeners = new Set<() => void>()

function warn(event: BeforeUnloadEvent) {
  event.preventDefault()
  // Browsers from before 2024 look at this instead. None of them shows the text.
  event.returnValue = true
}

function set(next: Unsaved[]) {
  if (next.length && !marks.length) window.addEventListener('beforeunload', warn)
  if (!next.length) window.removeEventListener('beforeunload', warn)
  marks = next
  for (const notify of listeners) notify()
}

export function mark(unsaved: Unsaved) {
  if (!marks.some(({ key }) => key === unsaved.key)) set([...marks, unsaved])
}

export function unmark(key: string) {
  if (marks.some((entry) => entry.key === key)) set(marks.filter((entry) => entry.key !== key))
}

export const unmarkAll = () => set([])

/** What goes with the page that is open, if anything does. */
export const atRisk = () => marks.find(({ href }) => !href)

function listen(notify: () => void) {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}
export const useUnsaved = () => useSyncExternalStore(listen, () => marks, () => marks)

/** Marks a form whose answers go with it. Call the result once they are saved, before opening the next page. */
export function useAtRisk(text: string, dirty: boolean): () => void {
  const key = useId()
  // Before paint, because someone can type and press Back faster than a later effect runs.
  useLayoutEffect(() => {
    if (!dirty) return
    mark({ key, text })
    return () => unmark(key)
  }, [key, text, dirty])
  return useCallback(() => unmark(key), [key])
}
