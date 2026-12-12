/**
 * pageAddsRegistry — what each page's adds run (the adds themselves: core/pageAdds.ts).
 *
 * A page says what each of its adds runs as it mounts (`usePageAdds`, or `registerPageAdds`) and
 * takes that back when it goes. Pages stay mounted once visited and are hidden, not removed, so
 * the runs are kept per page and read for the page on screen (`pageAdds`), reactively.
 */
import { createSignal, onCleanup } from 'solid-js'
import { withRuns } from './pageAdds'
import type { PageName } from '../types/models'
import type { PageAdd, PageAddRuns, PageWithAdds } from './pageAdds'

type Runs = { readonly [id: string]: (() => void) | undefined }

// Made with a pure call: a production build with the gate closed registers nothing (every page
// tests REDESIGN_CAN_OPEN first), and drops this file.
const registry = /* @__PURE__ */ createSignal<ReadonlyMap<PageName, Runs>>(new Map())

/**
 * Register what `page`'s adds run. The ids are the page's own in PAGE_ADDS, which the types hold
 * to; a run for any other is left out when the adds are read, and never throws at a page's mount.
 * Returns what takes the registration back; a newer registration of the page stays.
 */
export function registerPageAdds<P extends PageWithAdds>(
  page: P,
  runs: PageAddRuns<P>
): () => void {
  const mine: Runs = runs
  registry[1]((now) => new Map(now).set(page, mine))
  return () => {
    registry[1]((now) => {
      if (now.get(page) !== mine) return now
      const next = new Map(now)
      next.delete(page)
      return next
    })
  }
}

/** `registerPageAdds` for a component: registered as it mounts, taken back when it goes. */
export function usePageAdds<P extends PageWithAdds>(page: P, runs: PageAddRuns<P>): void {
  onCleanup(registerPageAdds(page, runs))
}

/**
 * `page`'s adds as registered, in PAGE_ADDS order, with what each runs. Empty for a page without
 * adds of its own, and for one that has not mounted yet. Reactive.
 */
export function pageAdds(page: PageName): readonly PageAdd[] {
  const runs = registry[0]().get(page)
  return runs ? withRuns(page, runs) : []
}
