import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, CircleCheck, Eye, EyeOff, RotateCw } from 'lucide-react'
import { count } from './dashboard-data'
import type { Resource } from './dashboard-parts'
import { asStaffError, masked, type Paged } from './staff-data'

export type Live<T> = {
  resource: Resource<T>
  busy: boolean
  /** Why the last refresh failed, while older data is still on screen. Nobody should act on it. */
  stale: string
  refresh: () => Promise<T | undefined>
  put: (data: T) => void
}

type Snapshot<T> = { key: string; loaded: boolean; data?: T; error: string }

/** Reads a record and keeps it on screen while it is read again, so a refresh never clears a form. */
export function useLive<T>(key: string, load: (signal?: AbortSignal) => Promise<T>): Live<T> {
  const [state, setState] = useState<Snapshot<T>>({ key, loaded: false, error: '' })
  const [busy, setBusy] = useState(false)
  const turn = useRef(0)
  const loader = useRef(load)
  loader.current = load

  const read = useCallback(async (signal?: AbortSignal) => {
    const mine = ++turn.current
    setBusy(true)
    try {
      const data = await loader.current(signal)
      if (mine !== turn.current) return undefined
      setState({ key, loaded: true, data, error: '' })
      return data
    } catch (error) {
      if (mine !== turn.current) return undefined
      const { message } = asStaffError(error)
      setState((old) => (old.key === key ? { ...old, error: message } : { key, loaded: false, error: message }))
      return undefined
    } finally {
      if (mine === turn.current) setBusy(false)
    }
  }, [key])
  const refresh = useCallback(() => read(), [read])

  const put = useCallback(
    (data: T) => {
      // An answer still on its way was asked for before this one.
      turn.current++
      setBusy(false)
      setState({ key, loaded: true, data, error: '' })
    },
    [key],
  )

  useEffect(() => {
    // Only this first read ends with the page. A later one belongs to a decision that has to be followed through.
    const leave = new AbortController()
    void read(leave.signal)
    return () => {
      turn.current++
      leave.abort()
    }
  }, [read])

  const current = state.key === key ? state : { key, loaded: false, error: '' }
  const resource: Resource<T> = current.loaded
    ? { state: 'ready', data: current.data as T }
    : current.error && !busy
      ? { state: 'error', message: current.error, retry: () => void refresh() }
      : { state: 'loading' }
  return { resource, busy, stale: current.loaded ? current.error : '', refresh, put }
}

export function RefreshButton({ live, onRefresh }: { live: Pick<Live<unknown>, 'busy' | 'refresh'>; onRefresh?: () => void }) {
  return (
    <button type="button" className="dash-link" disabled={live.busy} onClick={onRefresh ?? (() => void live.refresh())}>
      <RotateCw size={15} aria-hidden="true" /> {live.busy ? 'Refreshing…' : 'Refresh'}
    </button>
  )
}

export function StaleNotice({ live, onRefresh }: { live: Pick<Live<unknown>, 'busy' | 'stale' | 'refresh'>; onRefresh?: () => void }) {
  if (!live.stale) return null
  return (
    <div className="dash-error" role="alert">
      <CircleAlert size={20} aria-hidden="true" />
      <div>
        <strong>This page may be out of date</strong>
        <p>{live.stale} Refresh before you make a decision.</p>
        <RefreshButton live={live} onRefresh={onRefresh} />
      </div>
    </div>
  )
}

/* ---------- Results ---------- */

export type Note = { tone: 'good' | 'bad'; text: string }

/** Says what happened to a change. Takes focus, because the button that made the change is often gone. */
export function NoteBox({ note }: { note: Note | undefined }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (note) box.current?.focus()
  }, [note])
  return (
    <div role="status" ref={box} tabIndex={-1} className={note ? `staff-note staff-${note.tone}` : undefined}>
      {note && (
        <>
          {note.tone === 'good' ? <CircleCheck size={20} aria-hidden="true" /> : <CircleAlert size={20} aria-hidden="true" />}
          <span>{note.text}</span>
        </>
      )}
    </div>
  )
}

/** Runs one change at a time. A second click while the first is running does nothing. */
export function useOnce() {
  const working = useRef(false)
  const mounted = useRef(true)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const run = useCallback(async (work: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    setBusy(true)
    try {
      await work()
    } finally {
      working.current = false
      if (mounted.current) setBusy(false)
    }
  }, [])
  return { busy, run }
}

/** Asks before a change that others will see or that cannot be undone. */
export function ConfirmDialog(props: {
  title: string
  children: ReactNode
  action: string
  busy: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  // A layout effect closes the dialog while it is still on the page, so focus goes back to the button.
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="staff-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(event) => {
        event.preventDefault()
        if (!props.busy) props.onClose()
      }}
    >
      <h2 id={`${id}-title`}>{props.title}</h2>
      <div id={`${id}-text`}>{props.children}</div>
      <div className="dash-actions">
        <button type="button" className="dash-plain" disabled={props.busy} onClick={props.onClose}>
          Go back
        </button>
        <button type="button" className="dash-button" disabled={props.busy} onClick={props.onConfirm}>
          {props.busy ? 'Working…' : props.action}
        </button>
      </div>
    </dialog>
  )
}

/* ---------- Fields ---------- */

function useDescription(hint?: ReactNode, error?: string) {
  const id = useId()
  return {
    id,
    describedBy: [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
    notes: (
      <>
        {hint && (
          <span className="dash-hint" id={`${id}-hint`}>
            {hint}
          </span>
        )}
        {error && (
          <span className="dash-field-error" id={`${id}-error`}>
            <CircleAlert size={15} aria-hidden="true" /> {error}
          </span>
        )}
      </>
    ),
  }
}

export function SelectField(props: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onValue: (value: string) => void
  /** Shown while nothing is chosen. */
  placeholder?: string
  hint?: ReactNode
  error?: string
  disabled?: boolean
}) {
  const { id, describedBy, notes } = useDescription(props.hint, props.error)
  return (
    <div className="dash-field">
      <label htmlFor={id}>{props.label}</label>
      <select
        id={id}
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => props.onValue(event.target.value)}
      >
        {props.placeholder && (
          <option value="" disabled>
            {props.placeholder}
          </option>
        )}
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {notes}
    </div>
  )
}

export function TextArea(props: {
  label: string
  value: string
  onValue: (value: string) => void
  limit: number
  hint?: ReactNode
  error?: string
}) {
  const { id, describedBy, notes } = useDescription(
    <>
      {props.hint} {props.value.trim().length} of {props.limit} characters used.
    </>,
    props.error,
  )
  return (
    <div className="dash-field">
      <label htmlFor={id}>{props.label}</label>
      <textarea
        id={id}
        rows={4}
        value={props.value}
        aria-required="true"
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => props.onValue(event.target.value)}
      />
      {notes}
    </div>
  )
}

/** A sensitive value that stays hidden until someone needs it. */
export function Hidden({ value, what }: { value: string | null | undefined; what: string }) {
  const [shown, show] = useState(false)
  if (!value) return <>Not set</>
  return (
    <span className="staff-hidden">
      <span>{shown ? value : masked(value)}</span>
      <button type="button" className="dash-link" onClick={() => show(!shown)} aria-label={`${shown ? 'Hide' : 'Show'} ${what}`}>
        {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        {shown ? 'Hide' : 'Show'}
      </button>
    </span>
  )
}

/* ---------- Paging ---------- */

export function Pager({ data, what, busy, onPage }: { data: Paged<unknown>; what: string; busy: boolean; onPage: (page: number) => void }) {
  if (!data.totalElements) return null
  return (
    <nav className="staff-pager" aria-label={`Pages of ${what}s`}>
      <span role="status">
        Page {data.page + 1} of {Math.max(1, data.totalPages)}, {count(data.totalElements, what)}
      </span>
      {data.totalPages > 1 && (
        <>
          <button type="button" className="dash-plain" disabled={busy || data.page === 0} onClick={() => onPage(data.page - 1)}>
            <ArrowLeft size={16} aria-hidden="true" /> Previous
          </button>
          <button
            type="button"
            className="dash-plain"
            disabled={busy || data.page + 1 >= data.totalPages}
            onClick={() => onPage(data.page + 1)}
          >
            Next <ArrowRight size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </nav>
  )
}

/** Steps back when the last record of the last page has gone. */
export function usePageInRange(resource: Resource<Paged<unknown>>, page: number, onPage: (page: number) => void) {
  const pages = resource.state === 'ready' ? resource.data.totalPages : undefined
  useEffect(() => {
    if (pages !== undefined && page > 0 && page >= pages) onPage(Math.max(0, pages - 1))
  }, [pages, page, onPage])
}
