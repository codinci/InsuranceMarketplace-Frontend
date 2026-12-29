/** Loads pages on demand, and says so plainly when one cannot be loaded. */
import { Component, lazy, useState, type ComponentType, type ReactNode } from 'react'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** One more try covers a dropped connection. `preload` fetches the code before it is needed. */
export function page<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loading: Promise<{ default: ComponentType<P> }> | undefined
  let loaded: ComponentType<P> | undefined
  const preload = () => {
    loading ??= load()
      .catch(() => pause(800).then(load))
      .then((found) => ({ default: (loaded = found) }))
    // A failed preload must not stick, or opening the page would fail without trying.
    loading.catch(() => (loading = undefined))
    return loading
  }
  const Later = lazy(preload) as unknown as ComponentType<P>
  /** `lazy` shows its loading state even when the code is already here, so it is only used when it is not. */
  function Page(props: P) {
    const [Now] = useState(() => loaded ?? Later)
    return <Now {...props} />
  }
  return Object.assign(Page, { preload })
}

/** Keeps the rest of the app usable when one page breaks. Moving to another `place` clears the message. */
export class PageBoundary extends Component<{ place: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    document.title = 'Page did not load | Miale'
  }
  componentDidUpdate(before: { place: string }) {
    if (this.state.failed && before.place !== this.props.place) this.setState({ failed: false })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="page-failed" role="alert">
        <h1 tabIndex={-1}>This page did not load</h1>
        <p>Check your connection. Reloading may discard unsaved changes.</p>
        <button type="button" className="primary" onClick={() => window.location.reload()}>
          Reload Miale
        </button>
      </div>
    )
  }
}
