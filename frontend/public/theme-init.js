// Stamp the theme before first paint so the boot loader (and the app behind
// it) never flashes the wrong theme. Resolution order:
//   1. The theme a demo link names, in its own tab; else the user's choice in localStorage
//   2. A signed-out screen: dark
//   3. System prefers-color-scheme media query
//   4. Default: dark
// An external file by choice, not because a policy requires it today: the
// enforcing Content-Security-Policy in public/_headers sets no script-src, and
// the report-only one allows 'unsafe-inline'. Kept external so a stricter
// script-src 'self' can be enforced without moving it, so the service worker
// can precache it (vite.config.ts), and so tests can run it as the browser
// does (themeFirstPaint.test.ts, statusBarColor.test.ts).
//
// It also stamps <meta name="theme-color">, which is what iOS paints the
// standalone status bar with. That has to happen HERE rather than in the app:
// by the time core/theme.ts runs, the status bar has already been painted, and
// a hardcoded colour means the light theme gets a dark strip above it.
//
// The literals below duplicate each theme's `--bg`, the colour of the strip at the
// top of a phone's page, because at this point in the document no stylesheet
// has loaded and there is nothing to read it from. Source of truth:
// src/styles/themes/<id>.css. src/__tests__/statusBarColor.test.ts fails the
// build if they ever drift apart, or if a theme has none.
var BG = { dark: '#060b1d', dusk: '#141837', patina: '#100f0d', light: '#ece5d9' }

// data-scheme says dark or light, for the rules that hold for every dark theme.
function stampTheme(theme) {
  var root = document.documentElement
  root.setAttribute('data-theme', theme)
  root.setAttribute('data-scheme', theme === 'light' ? 'light' : 'dark')
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', BG[theme])
}

// The rule is core/screenTheme.ts's themeFor, which App applies once auth answers; a test runs
// this file against it. A stored choice wins; a signed-out screen is dark; the app follows the
// system. Whether this boot shows a signed-out screen: the password-reset link always does,
// local-first never does, and otherwise the screen App settled on last time (finance-screen).
// A browser that has no record yet (its first visit since the record began) is signed in when
// it holds a current profile, which App keeps while signed in and drops at sign-out.
try {
  // A demo link can name the theme it opens in: /?demo=mid&theme=dusk (core/demoMode.ts). Its tab
  // keeps it for as long as it shows the examples, and the theme chosen on this device stays what
  // it was.
  var link = new URLSearchParams(location.search)
  if (link.has('demo') && Object.keys(BG).indexOf(link.get('theme')) !== -1)
    sessionStorage.setItem('finance-theme-link', link.get('theme'))
  else if (localStorage.getItem('finance_storage_mode') !== 'serverless')
    sessionStorage.removeItem('finance-theme-link')
  var saved = sessionStorage.getItem('finance-theme-link') || localStorage.getItem('finance-theme')
  var resetRoute = location.hash.slice(1).split('?')[0] === 'reset-password'
  // Not `screen`: a top-level var in a classic script lands on window, and window.screen is the
  // browser's Screen object, which other scripts read.
  var lastScreen = localStorage.getItem('finance-screen')
  var showsApp =
    !resetRoute &&
    (localStorage.getItem('finance_storage_mode') === 'serverless' ||
      lastScreen === 'app' ||
      (lastScreen === null && localStorage.getItem('currentProfileId') !== null))
  if (Object.keys(BG).indexOf(saved) !== -1) {
    stampTheme(saved)
  } else if (
    showsApp &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: light)').matches
  ) {
    stampTheme('light')
  } else {
    stampTheme('dark')
  }
} catch (e) {
  stampTheme('dark')
}
