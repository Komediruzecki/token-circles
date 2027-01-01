/* @refresh reload */
import './styles/index.css'
import { forgetFreshNavigation, installPwaInstallListeners, registerServiceWorker } from '@pwa-kit'
import { render } from 'solid-js/web'
import { preloadGlobalUtility } from './components/GlobalUtility/lazyGlobalUtility'
import { preloadOrbitAdd } from './components/OrbitAdd/lazyOrbitAdd'
import { preloadOrbitRail } from './components/OrbitRail/lazyOrbitRail'
import { consumeAccessClearedRedirect } from './core/accessCleared'
import { noteWaitingBuild } from './core/appVersion'
import { installBootRecovery, markBooted } from './core/bootRecovery'
import { installConnectivity } from './core/connectivity'
import { applyDemoModeFromUrl } from './core/demoMode'
import { consumeEmailVerifyRedirect } from './core/emailVerification'
import { keepFirstMonthStep } from './core/firstMonth'
import { consumeForgotPasswordLink } from './core/forgotPasswordLink'
import { isCardRoute } from './core/hashRoute'
import { startLanguage } from './core/language'
import { watchPageLeaving } from './core/pageLeaving'
import { notePaidReturn } from './core/paidReturn'
import { applyPlanIntentFromUrl } from './core/planIntent'
import { setStorageMode } from './core/storage/storageFactory'
import { Root } from './Root'

// Install the stale-chunk recovery listeners before anything renders, so a failed dynamic
// import after a deploy quietly reloads to the fresh build instead of surfacing a parse error.
installBootRecovery()

// Whether Token Circles can be reached, for the notice, the crash screen and every reload that
// waits for the connection (core/connectivity.ts). Before render, so the first screen knows.
installConnectivity()

// A reload or a link away cancels the requests on their way; they are not failures, so nothing
// logs them (core/pageLeaving.ts). Before render, so the first screen's requests are covered.
watchPageLeaving()

// A reload that went nowhere ends in a navigation to a fresh address (?pwa-fresh=…, pwa-kit's
// reloadToLatest). The page is up now: the parameter has done its job and leaves the address bar.
forgetFreshNavigation()

// A shared demo link (?demo=high|mid|low) must switch to client-only mode before
// <App/> reads the storage mode, so do it here — before render().
// The same tab may have been in the example month: the link is for the demo.
if (applyDemoModeFromUrl() !== null) keepFirstMonthStep(null)

// Dev and the previews open a new browser on sign-in. `/?first-visit` shows there what a new visitor
// gets on the live site: the example month, over the example data.
if (
  import.meta.env.MODE !== 'production' &&
  new URLSearchParams(window.location.search).has('first-visit')
) {
  setStorageMode('serverless')
  keepFirstMonthStep(0)
  window.history.replaceState(window.history.state, '', window.location.pathname)
}

// The mirror image: a `?plan=` link from the marketing site wants an ACCOUNT, so it switches
// to server mode instead. Same reason it lives here, and the only reason it needs no reload of
// its own — <App/> reads the storage mode on the way in.
if (applyPlanIntentFromUrl() !== null) keepFirstMonthStep(null)
// Back from paying wants the account too, also in a browser that has never signed in.
notePaidReturn()

// Preload the Orbit rail, Orbit add button, and global utility host beside the entry's own
// start-up rather than waiting until App first renders them. Each owns a ChunkBoundary in App.
if (!isCardRoute()) {
  preloadOrbitRail()
  preloadOrbitAdd()
  preloadGlobalUtility()
}

// `beforeinstallprompt` fires early and is never replayed, and the event itself is the only
// handle on the native install sheet — miss it and the app can never offer installation at all.
installPwaInstallListeners()

// Register the service worker, but only once the one-time reset in index.html has settled: an
// unregister that resolved after the register would silently remove the worker it had just
// installed. `registerServiceWorker` waits for `load` on top of that, so the worker's install
// fetches stay off the critical path of the first paint.
void Promise.resolve(window.__SW_CLEANUP__).then(() => {
  registerServiceWorker({
    buildId: __GIT_SHA__,
    enabled: __SW_ENABLED__,
    // A waiting worker is one of three ways we learn a deploy landed; appVersion owns what
    // happens next, so all three converge on the same safe moment.
    onUpdateReady: noteWaitingBuild,
  })
})

// The emailed confirm link lands back here as `#everified…`. Read and strip it before render:
// it is not a page, so the hash router would resolve it to a 404, and a fragment left in the
// address bar re-announces the outcome on every reload.
consumeEmailVerifyRedirect()
// Google sign-in adds ?cleared= when joining an account removed what it had set up before its
// address was confirmed, naming what. Same treatment: read once, stripped, shown by the app.
consumeAccessClearedRedirect()
// The mail's Reset password button lands here as `#forgot-password`. The sign-in screen opens on
// the reset form from it, and only account mode has a sign-in screen, so the device moves there
// before the app reads the mode.
consumeForgotPasswordLink()

const root = document.getElementById('root')

if (!root) {
  throw new Error(`Could not find element with id 'root'`)
}

if (import.meta.env.DEV && !(root instanceof HTMLElement)) {
  throw new Error(
    'Root element not found. Did you forget to add it to your index.html? Or maybe the id attribute got misspelled?'
  )
}

const open = (): void => {
  render(() => <Root />, root)
  // Signal a successful boot so the pre-JS watchdog in index.html stands down.
  markBooted()
}

// A page in another language waits a moment for its texts (core/language.ts). In English there is
// nothing to wait for.
const texts = startLanguage()
if (texts) void texts.then(open)
else open()
