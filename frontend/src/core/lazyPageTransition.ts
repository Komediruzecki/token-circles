/**
 * Lazy entry for the page wipe transition (core/pageTransition.ts).
 */
import type { PageTransitionOptions } from './pageTransition'

type TransitionRunner = (
  page: string,
  apply: () => void,
  options?: PageTransitionOptions
) => Promise<void>

let cachedRunner: TransitionRunner | null = null
let latestNavSeq = 0

export function preloadPageTransition(initialPage: string): void {
  void import('./pageTransition').then((mod) => {
    cachedRunner = mod.transitionToPage
    mod.markPageVisited(initialPage)
  })
}

export function navigateWithTransition(
  page: string,
  apply: () => void,
  options?: PageTransitionOptions
): void {
  const seq = ++latestNavSeq
  if (options?.skipTransition) {
    if (cachedRunner) {
      void cachedRunner(page, apply, options)
    } else {
      apply()
    }
    return
  }
  if (cachedRunner) {
    void cachedRunner(page, apply, options)
    return
  }
  void import('./pageTransition').then((mod) => {
    cachedRunner = mod.transitionToPage
    if (seq !== latestNavSeq) return
    void mod.transitionToPage(page, apply, options)
  })
}
