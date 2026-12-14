/* @refresh reload */
import './styles/index.css'
import { installPwaInstallListeners, registerServiceWorker } from '@pwa-kit'
import { render } from 'solid-js/web'
import { preloadGlobalUtilityIfShown } from './components/GlobalUtility/lazyGlobalUtility'
import { preloadOrbitAddIfShown } from './components/OrbitAdd/lazyOrbitAdd'
import { preloadOrbitRailIfShown } from './components/OrbitRail/lazyOrbitRail'
import { consumeAccessClearedRedirect } from './core/accessCleared'
import { noteWaitingBuild } from './core/appVersion'
import { installBootRecovery, markBooted } from './core/bootRecovery'
import { applyDemoModeFromUrl } from './core/demoMode'
import { consumeEmailVerifyRedirect } from './core/emailVerification'
import { consumeForgotPasswordLink } from './core/forgotPasswordLink'
import { applyPlanIntentFromUrl } from './core/planIntent'
import { applyRedesignGate } from './core/redesignGate'
import { Root } from './Root'

// Install the stale-chunk recovery listeners before anything renders, so a failed dynamic
// import after a deploy quietly reloads to the fresh build instead of surfacing a parse error.
installBootRecovery()

// A shared demo link (?demo=high|mid|low) must switch to client-only mode before
// <App/> reads the storage mode, so do it here — before render().
applyDemoModeFromUrl()

// The mirror image: a `?plan=` link from the marketing site wants an ACCOUNT, so it switches
// to server mode instead. Same reason it lives here, and the only reason it needs no reload of
// its own — <App/> reads the storage mode on the way in.
applyPlanIntentFromUrl()

// The redesign gate (core/redesignGate.ts) is read once, here, so `<html data-redesign>` is in
// place before the app's first paint and the redesign's CSS never swaps in under the user. A
// script in the page head (src/redesignHead.ts) has already set it by the same rules, before the
// stylesheet applied; this decides again and stores a `?redesign=` link's choice.
applyRedesignGate()

// With the gate open, wider than a phone, App draws the Orbit rail, which is a chunk of its own.
// Ask for it now, beside the entry's own start-up, rather than when App first draws the column.
// Until it is in, App holds the column with a placeholder of the rail's width; if it never comes,
// the column says so and offers a reload while the page goes on (App's ChunkBoundary). A closed
// gate never asks: the chunk is not fetched at all.
preloadOrbitRailIfShown()
// The add button and its fan, on every width, asked for the same way (lazyOrbitAdd.ts). Until it is
// in, and if it never comes, App draws the quick-add button in its place.
preloadOrbitAddIfShown()
preloadGlobalUtilityIfShown()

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

render(() => <Root />, root)

// Signal a successful boot so the pre-JS watchdog in index.html stands down.
markBooted()
