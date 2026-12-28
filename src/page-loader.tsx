/** Loads pages on demand, and says so plainly when one cannot be loaded. */
import { Component, lazy, type ComponentType, type ReactNode } from 'react'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** One more try covers a dropped connection. `preload` fetches the code before it is needed. */
export function page<P>(load: () => Promise<ComponentType<P>>) {
  let loading: Promise<{ default: ComponentType<P> }> | undefined
  const preload = () => {
    loading ??= load()
      .catch(() => pause(800).then(load))
      .then((found) => ({ default: found }))
    // A failed preload must not stick, or opening the page would fail without trying.
    loading.catch(() => (loading = undefined))
    return loading
  }
  return Object.assign(lazy(preload), { preload })
}

/** Runs when the browser has nothing better to do. */
export function whenIdle(work: () => void): () => void {
  if (typeof window.requestIdleCallback !== 'function') {
    const timer = setTimeout(work, 1500)
    return () => clearTimeout(timer)
  }
  const handle = window.requestIdleCallback(work, { timeout: 4000 })
  return () => window.cancelIdleCallback(handle)
}

/** Keeps the rest of the app usable when one page breaks. Moving to another `place` clears the message. */
export class PageBoundary extends Component<{ place: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidUpdate(before: { place: string }) {
    if (this.state.failed && before.place !== this.props.place) this.setState({ failed: false })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="page-failed" role="alert">
        <h1 tabIndex={-1}>This page did not load</h1>
        <p>Check your connection. Reloading signs you out, so you will need to sign in again.</p>
        <button type="button" className="primary" onClick={() => window.location.reload()}>
          Reload Miale
        </button>
      </div>
    )
  }
}
