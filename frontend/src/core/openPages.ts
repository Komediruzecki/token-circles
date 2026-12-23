/**
 * The pages the app holds open, and whose rows each one is open for (App.tsx).
 *
 * A page stays mounted once visited, hidden by CSS, so going back to it is instant: nothing is read
 * again and no scroll position is lost. That is for one profile. When another one opens, or another
 * household is ticked, the page on screen is made anew and the hidden ones go, to be opened again
 * when next visited. Each used to keep the last profile's rows under the new profile's name until
 * its own reads were in, and for good when one of them failed.
 */
import { createMemo } from 'solid-js'
import { activeProfileId } from './apiProfileScope'
import { openScope, useAppState } from './appStore'
import { forgetPage } from './pageReadiness'

/**
 * Pages a switch leaves as they are. Settings is where a household is ticked and would lose its
 * place at every tick; the little it shows of a profile it reads again by itself. Compound growth
 * shows nobody's rows, and the amounts typed there are kept nowhere else.
 */
const NOBODYS: ReadonlySet<string> = new Set(['settings', 'compound', 'notFound'])

/**
 * Pages that read the open profile alone and hold something typed: made anew for another profile,
 * never for another household around the same one. A plan not saved yet, or a statement being
 * checked before it is imported, stays through a tick.
 */
const ONE_PROFILES: ReadonlySet<string> = new Set([
  'import',
  'retirement',
  'emergency',
  'rentBuy',
  'grossNet',
])

/**
 * What each page is open for, by page name: a key that changes when the page has to be made anew,
 * undefined while the page is not open.
 */
export function createOpenPages(): (name: string) => string | undefined {
  const state = useAppState()
  const scope = createMemo(openScope)
  const keyOf = (name: string): string => {
    const rows = scope()
    if (NOBODYS.has(name)) return 'anyone'
    return ONE_PROFILES.has(name) ? String(activeProfileId()) : rows
  }

  const open = createMemo<ReadonlyMap<string, string>>((before) => {
    const now = new Map<string, string>()
    for (const [name, key] of before) {
      if (key === keyOf(name)) now.set(name, key)
      // Its next visit is a first one, which waits a moment for the page's data.
      else forgetPage(name)
    }
    if (now.has(state.page) && now.size === before.size) return before
    return now.set(state.page, keyOf(state.page))
  }, new Map())

  return (name) => open().get(name)
}
