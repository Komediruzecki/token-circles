/**
 * The first paint is the theme the screen settles on.
 *
 * `public/theme-init.js` stamps `data-theme` before anything paints, and App applies
 * `core/screenTheme.ts`'s `themeFor` once it knows who is signed in. When the two disagreed the
 * screen changed theme under the visitor: with the system on light and no stored choice, the
 * sign-in screen painted light and turned dark about 100 ms later, and a signed-in boot went light,
 * dark, light (3 Nov review). This runs theme-init.js for every combination of stored choice,
 * system theme, storage mode, recorded screen and reset link, and requires the answer `themeFor`
 * gives for the screen that boot shows. tests/theme-first-paint.spec.ts watches the real boots.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the one path is resolved from
   __dirname. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyScreenTheme, SCREEN_KEY, storedTheme, THEME_KEY, themeFor } from '../core/screenTheme'
import { theme } from '../core/theme'
import { schemeOf, THEMES } from '../core/themes'
import type { Screen } from '../core/screenTheme'

const INIT = readFileSync(resolve(__dirname, '../../public/theme-init.js'), 'utf8')

function system(light: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (q: string) => ({ matches: q.includes('light') ? light : !light }) as MediaQueryList
  )
}

function setOrClear(key: string, v: string | null) {
  if (v === null) localStorage.removeItem(key)
  else localStorage.setItem(key, v)
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('data-scheme')
  window.location.hash = ''
})

describe('theme-init.js stamps what the screen settles on', () => {
  // `constructor` is a name every object answers to: a lookup that is not a plain list takes it.
  for (const stored of [null, 'light', 'dark', 'dusk', 'patina', 'sepia', 'constructor'])
    for (const systemLight of [true, false])
      for (const mode of [null, 'self-hosted', 'serverless'])
        for (const recorded of [null, 'app', 'signed-out'])
          for (const profile of [null, '1'])
            for (const reset of [false, true]) {
              // The screen this boot shows, for a visitor whose session is as it was last time:
              // the reset link shows its own page, local-first shows the app, and otherwise
              // App's last answer holds. With no answer yet (the first visit since the record
              // began), a current profile means signed in.
              const signedIn = recorded === 'app' || (recorded === null && profile !== null)
              const screen: Screen =
                !reset && (mode === 'serverless' || signedIn) ? 'app' : 'signed-out'
              const name = `stored ${stored}, system ${systemLight ? 'light' : 'dark'}, mode ${mode}, last screen ${recorded}, profile ${profile}${reset ? ', reset link' : ''}`
              it(name, () => {
                setOrClear(THEME_KEY, stored)
                setOrClear('finance_storage_mode', mode)
                setOrClear(SCREEN_KEY, recorded)
                setOrClear('currentProfileId', profile)
                system(systemLight)
                const before = JSON.stringify(localStorage)
                if (reset) window.location.hash = 'reset-password?token=example'
                // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval -- the shipped pre-paint script, run as the browser runs it
                new Function(INIT)()
                const settles = themeFor(stored, screen, systemLight)
                const root = document.documentElement
                expect(root.getAttribute('data-theme')).toBe(settles)
                expect(root.getAttribute('data-scheme')).toBe(schemeOf(settles))
                // It reads what is stored and never makes the choice itself.
                expect(JSON.stringify(localStorage)).toBe(before)
              })
            }
})

describe('a demo link', () => {
  const opened = (search: string, stored: string | null): string | null => {
    setOrClear(THEME_KEY, stored)
    window.history.replaceState(null, '', `/${search}`)
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval -- as above
    new Function(INIT)()
    return document.documentElement.getAttribute('data-theme')
  }
  afterEach(() => {
    window.history.replaceState(null, '', '/')
    sessionStorage.clear()
  })

  it('opens in the theme it names, and leaves the one chosen here as it is', () => {
    for (const { id } of THEMES) {
      expect(opened(`?demo=mid&theme=${id}`, 'dusk')).toBe(id)
      expect(localStorage.getItem(THEME_KEY)).toBe('dusk')
      expect(storedTheme()).toBe(id)
    }
  })

  it('keeps that theme in its tab, until the examples are left or a theme is chosen', () => {
    // core/demoMode.ts puts the device on example data once the link is read.
    localStorage.setItem('finance_storage_mode', 'serverless')
    expect(opened('?demo=mid&theme=light', 'dusk')).toBe('light')
    expect(opened('', 'dusk'), 'the same tab, loaded again').toBe('light')
    theme.setTheme('patina')
    expect(opened('', localStorage.getItem(THEME_KEY)), 'chosen in Settings').toBe('patina')

    expect(opened('?demo=mid&theme=light', 'dusk')).toBe('light')
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    expect(opened('', 'dusk'), 'back on an account').toBe('dusk')
    expect(storedTheme()).toBe('dusk')
  })

  it('changes nothing for a name it does not know, or on a link that is no demo', () => {
    expect(opened('?demo=mid&theme=constructor', 'dusk')).toBe('dusk')
    expect(opened('?theme=light', 'dusk')).toBe('dusk')
    expect(localStorage.getItem(THEME_KEY)).toBe('dusk')
  })
})

describe('themeFor', () => {
  it('keeps signed-out screens dark unless a theme was chosen', () => {
    expect(themeFor(null, 'signed-out', true)).toBe('dark')
    expect(themeFor('light', 'signed-out', false)).toBe('light')
    expect(themeFor('dusk', 'signed-out', true)).toBe('dusk')
  })

  it('lets the app follow the system unless a theme was chosen', () => {
    expect(themeFor(null, 'app', true)).toBe('light')
    expect(themeFor(null, 'app', false)).toBe('dark')
    expect(themeFor('dark', 'app', true)).toBe('dark')
    expect(themeFor('patina', 'app', true)).toBe('patina')
  })

  it('takes a stored name it does not know for no choice', () => {
    expect(themeFor('sepia', 'app', true)).toBe('light')
    expect(themeFor('constructor', 'app', true)).toBe('light')
  })
})

describe('applyScreenTheme', () => {
  it('records the screen for the next boot and stamps its theme', () => {
    system(true)
    applyScreenTheme('app')
    expect(localStorage.getItem(SCREEN_KEY)).toBe('app')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.documentElement.getAttribute('data-scheme')).toBe('light')
    applyScreenTheme('signed-out')
    expect(localStorage.getItem(SCREEN_KEY)).toBe('signed-out')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.documentElement.getAttribute('data-scheme')).toBe('dark')
  })

  it('does not touch a theme that already fits', () => {
    system(true)
    document.documentElement.setAttribute('data-theme', 'light')
    document.documentElement.setAttribute('data-scheme', 'light')
    const seen: string[] = []
    const watcher = new MutationObserver((records) => {
      for (const r of records) seen.push(String(r.attributeName))
    })
    watcher.observe(document.documentElement, { attributes: true })
    applyScreenTheme('app')
    const pending = watcher.takeRecords()
    watcher.disconnect()
    expect([...seen, ...pending.map((r) => String(r.attributeName))]).toEqual([])
  })
})
