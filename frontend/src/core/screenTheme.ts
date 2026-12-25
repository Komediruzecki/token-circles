/**
 * Which theme a screen opens in, decided once, the same way before first paint and after.
 *
 * `public/theme-init.js` stamps `data-theme` before anything paints. It used to stamp the system
 * theme; then App's start-up set dark over it (signed-out screens stay dark: the brand's choice),
 * and on a signed-in boot `core/theme.ts` set the system theme back. With the system on light and
 * no stored choice, a signed-out visitor saw light then dark, a signed-in one light, dark, light.
 *
 * Now both read one rule:
 * 1. a stored choice (`finance-theme`) wins, and over it, in its own tab, the theme a demo link names;
 * 2. a signed-out screen (sign-in, confirm your email, reset password) is dark;
 * 3. the app follows the system.
 *
 * Before first paint the script cannot ask the Worker whether the session is live, so App records
 * which screen it settled on (`finance-screen`) and the next boot reads that; with no record yet,
 * a current profile (`currentProfileId`, kept while signed in) counts as signed in. Local-first
 * always shows the app. The stamp is wrong only when the answer changed since the last visit (a
 * session that expired, a first visit to a local-first build); App corrects it once auth answers.
 * themeFirstPaint.test.ts runs theme-init.js against `themeFor` for every case.
 */

import { isThemeId, schemeOf } from './themes'
import type { ThemeId } from './themes'

export const THEME_KEY = 'finance-theme'
/**
 * The theme a demo link names (public/theme-init.js), kept for its tab alone: it never replaces the
 * one chosen on this device, and it ends when a theme is chosen here or the examples are left.
 */
export const LINK_THEME_KEY = 'finance-theme-link'
export const SCREEN_KEY = 'finance-screen'

export type Screen = 'signed-out' | 'app'

export function themeFor(stored: string | null, screen: Screen, systemLight: boolean): ThemeId {
  if (isThemeId(stored)) return stored
  if (screen === 'signed-out') return 'dark'
  return systemLight ? 'light' : 'dark'
}

/**
 * The screen App last recorded. Only App records it, and core/theme.ts loads behind sign-in, so
 * no record yet there means the app.
 */
export function recordedScreen(): Screen {
  try {
    return localStorage.getItem(SCREEN_KEY) === 'signed-out' ? 'signed-out' : 'app'
  } catch {
    return 'app'
  }
}

/**
 * The screen App recorded last, or null when none is on record: a first visit, or storage cleared
 * since (the crash screen's Clear local storage). Unlike `recordedScreen`, which a theme can
 * default, no record is no evidence that anyone was signed in.
 */
export function screenOnRecord(): Screen | null {
  try {
    const stored = localStorage.getItem(SCREEN_KEY)
    return stored === 'app' || stored === 'signed-out' ? stored : null
  } catch {
    return null
  }
}

/** Whether the device is set to light. False where the browser cannot say. */
export function systemLight(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches
  )
}

/**
 * The theme chosen on this device, or the one this tab's demo link names; null when there is
 * neither, for a name no theme has, or without storage.
 */
export function storedTheme(): ThemeId | null {
  try {
    const stored = sessionStorage.getItem(LINK_THEME_KEY) ?? localStorage.getItem(THEME_KEY)
    return isThemeId(stored) ? stored : null
  } catch {
    return null
  }
}

/**
 * The colour at the top of the theme's page on <meta name="theme-color">, which iOS tints an
 * installed app's status bar with. It is read from the stylesheet, so a theme keeps it in one place;
 * public/theme-init.js carries the same values as literals for the first paint.
 */
function stampTopColour(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  const top = window.getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (meta && top) meta.setAttribute('content', top)
}

/**
 * Puts a theme on the page: its id in `data-theme`, its scheme in `data-scheme`, and its top colour.
 * A page that already has the theme is not touched.
 */
export function stampTheme(id: ThemeId): void {
  const root = document.documentElement
  if (root.getAttribute('data-theme') === id && root.hasAttribute('data-scheme')) return
  root.setAttribute('data-theme', id)
  root.setAttribute('data-scheme', schemeOf(id))
  stampTopColour()
}

/** Record the screen App settled on and give it its theme, touching nothing that already fits. */
export function applyScreenTheme(screen: Screen): void {
  try {
    localStorage.setItem(SCREEN_KEY, screen)
  } catch {
    // Storage blocked: the next boot stamps from the default.
  }
  stampTheme(themeFor(storedTheme(), screen, systemLight()))
}

/**
 * The theme for a page that had one of its own for a while (the public cards), as it leaves. That
 * page set a top colour of its own too, under a theme that can be the same one.
 */
export function restoreScreenTheme(): void {
  stampTheme(themeFor(storedTheme(), recordedScreen(), systemLight()))
  stampTopColour()
}
