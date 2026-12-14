/**
 * Lazy entry for the redesigned page wipe (core/pageTransition.ts), behind core/redesignGate.ts.
 *
 * Spells out `import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_REDESIGN === 'true'`
 * directly in the file holding the dynamic import (same rule as lazyOrbitAdd.ts and router.tsx) so
 * closed-gate production builds omit the chunk and leave the entry untouched.
 */
import { REDESIGN_CAN_OPEN, redesignShown } from './redesignGate'
import type { PageTransitionOptions } from './pageTransition'

const CAN_LOAD =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_REDESIGN === 'true'

type TransitionRunner = (
  page: string,
  apply: () => void,
  options?: PageTransitionOptions
) => Promise<void>

let cachedRunner: TransitionRunner | null = null
let latestNavSeq = 0

export function preloadPageTransition(initialPage: string): void {
  if (!CAN_LOAD || !REDESIGN_CAN_OPEN || !redesignShown()) return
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
  if (!CAN_LOAD || !REDESIGN_CAN_OPEN || !redesignShown()) {
    apply()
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
