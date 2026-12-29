import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'

/** Asks before a change that others will see or that cannot be undone. */
export function ConfirmDialog(props: {
  title: string
  children: ReactNode
  action: string
  /** What the other button says. */
  stay?: string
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
      className="dash-dialog"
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
          {props.stay ?? 'Go back'}
        </button>
        <button type="button" className="dash-button" disabled={props.busy} onClick={props.onConfirm}>
          {props.busy ? 'Working…' : props.action}
        </button>
      </div>
    </dialog>
  )
}
