/**
 * The add button and its fan, loaded on demand (brand redesign, behind core/redesignGate.ts): the
 * fan and all it alone imports are a chunk and a stylesheet of their own, so a build whose gate
 * stays closed never fetches them and its entry files hold none of them
 * (scripts/check-production-entry.mjs).
 *
 * index.tsx asks for it as the app starts, so the chunk is usually in before App draws its first
 * frame. Until it is, and if it never comes (a failed request, or offline after an update), App
 * draws today's floating button in the same place, which opens the quick entry on every page.
 */
import { lazy } from 'solid-js'
import { redesignShown } from '../../core/redesignGate'

export const LazyOrbitAdd = lazy(() => import('./OrbitAdd'))

/**
 * Start loading the fan now, when the gate shows the redesign; a closed gate never asks for it.
 * Says whether it asked. The import is made once, however often this is called.
 */
export function preloadOrbitAdd(): boolean {
  if (!redesignShown()) return false
  void LazyOrbitAdd.preload()
  return true
}
