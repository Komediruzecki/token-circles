/**
 * What index.tsx renders: the app, and the toasts beside it.
 *
 * The toasts sit outside App on purpose. App shows nothing but the boot screen until it has
 * finished loading, and loading is exactly what a database upgrade blocked by another tab holds
 * up. The upgrade's notice, "Close your other Token Circles tabs to finish updating this one.", is
 * a toast: with the container inside App's loading gate it was queued where nothing drew it, and
 * the tab sat on the boot screen without a word, which is the very case the notice exists for.
 */
import { createSignal, lazy, onCleanup, Show } from 'solid-js'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { OnDemand } from './components/OnDemand'
import { OrbitBootScreen, ReleasedNotice } from './components/OrbitSpinner'
import ToastContainer from './components/ToastContainer'
import UpdatingOverlay from './components/UpdatingOverlay'
import { isCardRoute } from './core/hashRoute'
import { withinTime } from './core/loadFailure'

const PublicCards = lazy(() =>
  withinTime(
    import('./features/publicCards/PublicCards').then(async (mod) => {
      // Load the active card view inside the same Suspense gate so the spinner never hands off to a blank page.
      await mod.preloadActivePublicCardView().catch(() => undefined)
      return mod
    }),
    30_000
  )
)

export function Root() {
  const [cardOpen, setCardOpen] = createSignal(isCardRoute())
  const follow = () => setCardOpen(isCardRoute())
  window.addEventListener('hashchange', follow)
  window.addEventListener('popstate', follow)
  onCleanup(() => {
    window.removeEventListener('hashchange', follow)
    window.removeEventListener('popstate', follow)
  })

  return (
    <>
      <ErrorBoundary>
        <Show when={cardOpen()} fallback={<App />}>
          <OnDemand fallback={<OrbitBootScreen />}>
            <PublicCards />
          </OnDemand>
        </Show>
      </ErrorBoundary>
      <ToastContainer />
      <UpdatingOverlay />
      <ReleasedNotice />
    </>
  )
}
