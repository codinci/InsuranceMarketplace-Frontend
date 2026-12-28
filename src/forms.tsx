import { useEffect, useId, useLayoutEffect, useRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import type { Sex } from './dashboard-data'

type Notes = { hint?: ReactNode; error?: string }

const describedBy = (id: string, { hint, error }: Notes) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined

function NoteText({ id, hint, error }: Notes & { id: string }) {
  return (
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
  )
}

export function Field({
  label,
  hint,
  error,
  onValue,
  autoFocus,
  ...input
}: { label: string; onValue: (value: string) => void } & Notes & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'>) {
  const id = useId()
  const box = useRef<HTMLInputElement>(null)
  // Browsers honour the autofocus attribute only while a page loads, and this field may be added later.
  useLayoutEffect(() => {
    if (autoFocus) box.current?.focus()
  }, [])
  return (
    <div className="dash-field">
      <label htmlFor={id}>{label}</label>
      <input
        ref={box}
        id={id}
        aria-required="true"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { hint, error })}
        onChange={(event) => onValue(event.target.value)}
        {...input}
      />
      <NoteText id={id} hint={hint} error={error} />
    </div>
  )
}

export type Option = { value: string; label: string; note?: string }

/** Radio buttons. Nothing is chosen until the value matches an option. */
export function Choice(props: {
  legend: string
  options: Option[]
  value: string | undefined
  onValue: (value: string) => void
} & Notes) {
  const id = useId()
  return (
    <fieldset
      className="dash-choice"
      role="radiogroup"
      aria-required="true"
      aria-invalid={props.error ? true : undefined}
      aria-describedby={describedBy(id, props)}
    >
      <legend>{props.legend}</legend>
      <div>
        {props.options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={id}
              value={option.value}
              checked={props.value === option.value}
              onChange={() => props.onValue(option.value)}
            />
            <span>
              {option.label}
              {option.note && <small>{option.note}</small>}
            </span>
          </label>
        ))}
      </div>
      <NoteText id={id} hint={props.hint} error={props.error} />
    </fieldset>
  )
}

export function SexChoice(props: { value: Sex | ''; onValue: (value: Sex) => void } & Notes) {
  return (
    <Choice
      legend="Sex"
      options={[
        { value: 'FEMALE', label: 'Female' },
        { value: 'MALE', label: 'Male' },
      ]}
      value={props.value}
      onValue={(value) => props.onValue(value as Sex)}
      hint={props.hint}
      error={props.error}
    />
  )
}

export function Check(props: {
  checked: boolean
  onChecked: (checked: boolean) => void
  children: ReactNode
  disabled?: boolean
} & Notes) {
  const id = useId()
  return (
    <div className="dash-check">
      <label>
        <input
          type="checkbox"
          checked={props.checked}
          disabled={props.disabled}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={describedBy(id, props)}
          onChange={(event) => props.onChecked(event.target.checked)}
        />
        <span>{props.children}</span>
      </label>
      <NoteText id={id} hint={props.hint} error={props.error} />
    </div>
  )
}

export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <div className="dash-error" role="alert">
      <CircleAlert size={20} aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

/** False once the page is gone, so a late answer cannot move the customer somewhere they did not ask for. */
export function useMounted() {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}

/** Moves focus to the first answer that needs attention each time the count goes up. */
export function useErrorFocus(count: number) {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!count) return
    const invalid = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    const target = invalid?.matches('fieldset') ? invalid.querySelector<HTMLElement>('input') : invalid
    target?.focus()
  }, [count])
  return form
}
