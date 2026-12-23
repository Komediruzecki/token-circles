/**
 * How a page is being looked at: its tab, its sort, its period, a chart's toggle. The choice stays
 * when the page is made anew for another profile (core/openPages.ts), so who looks at one profile's
 * calendar of bills sees the next one's calendar. Only for a choice that names no row and stands on
 * the page itself: a filter, a search or an open drawer goes with the rows it was about.
 */
import { createSignal, onCleanup, untrack } from 'solid-js'
import { onTabResetForTests, profileReadScope } from './apiProfileScope'
import type { Signal } from 'solid-js'

const kept = new Map<string, string | boolean>()
onTabResetForTests(() => {
  kept.clear()
})

/**
 * A signal for the choice `name`. It starts at `start`, or where a page that went with the last
 * profile had it. A page that goes for any other reason leaves nothing: opened again, or tried
 * again after a crash, it starts at `start`.
 */
export function createViewChoice<T extends string | boolean>(name: string, start: T): Signal<T> {
  const madeFor = profileReadScope()
  const choice = createSignal<T>((kept.get(name) as T | undefined) ?? start)
  kept.delete(name)
  onCleanup(() => {
    if (profileReadScope() !== madeFor) kept.set(name, untrack(choice[0]))
  })
  return choice
}
