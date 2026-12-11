/**
 * The add button and its fan, loaded on demand (brand redesign, behind core/redesignGate.ts): the
 * fan and all it alone imports are a chunk and a stylesheet of their own, fetched only with the gate
 * open. A production build whose gate stays closed has no such chunk at all, and its entry holds
 * none of the fan (scripts/check-production-entry.mjs): App draws the fan only where the gate can
 * open (REDESIGN_CAN_OPEN), and the import below sits behind a test the build settles in this file
 * (CAN_LOAD), so that build leaves the import out and writes no chunk for it.
 *
 * index.tsx asks for it as the app starts, so the chunk is usually in before App draws its first
 * frame. Until it is, and if it never comes (a failed request, or offline after an update), App's
 * ChunkBoundary draws today's floating button in the same place, which opens the quick entry on
 * every page. A request that stalls is not given up: the floating button stands in after 12 s, and
 * the add button takes its place if the request comes after all. A build whose gate opens by default also names the chunk in its page head, for the
 * service worker (GATE_CHUNKS in redesignHead.ts).
 */
import { lazy } from 'solid-js'
import { REDESIGN_CAN_OPEN, redesignShown } from '../../core/redesignGate'

/**
 * REDESIGN_CAN_OPEN, spelled out in this file. The build leaves a dynamic import out, and the chunk
 * with it, only behind a test it can settle in the file that holds the import. Behind the imported
 * constant the chunk was still written out, and the entry kept alive everything the chunk imports
 * from it. lazyOrbitAdd.test.ts holds the two to the same answer in every mode.
 */
const CAN_LOAD =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_REDESIGN === 'true'

export const LazyOrbitAdd = /* @__PURE__ */ lazy(() =>
  CAN_LOAD
    ? import('./OrbitAdd')
    : Promise.reject(new Error('This build has no add button: its redesign gate stays closed.'))
)

/**
 * Asks for the fan as the app starts when it will show, on every width. Returns whether it asked.
 * The import is made once, however often this is called.
 */
export function preloadOrbitAddIfShown(): boolean {
  if (!REDESIGN_CAN_OPEN || !redesignShown()) return false
  void LazyOrbitAdd.preload()
  return true
}
