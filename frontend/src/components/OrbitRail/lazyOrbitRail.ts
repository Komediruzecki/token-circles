/**
 * The Orbit rail, loaded on demand (brand redesign, behind core/redesignGate.ts): the rail and all
 * it alone imports are a chunk and a stylesheet of their own, so a build whose gate stays closed
 * never fetches them and its entry files hold none of them (scripts/check-production-entry.mjs).
 *
 * index.tsx asks for it as the app starts (`preloadOrbitRailIfShown`), not when App first draws the
 * column. Until it is in, App holds the rail's column with a placeholder of the rail's width and
 * ground (Layout.module.css), so nothing beside it moves when it arrives; if it fails to load, the
 * column says so and offers a reload (RailFailed, in App's ChunkBoundary). A build whose gate opens
 * by default also names the chunk in its page head, for the service worker (redesignHead.ts).
 */
import { lazy } from 'solid-js'
import { REDESIGN_CAN_OPEN, redesignShown } from '../../core/redesignGate'
import { railMode } from './railState'

export const LazyOrbitRail = lazy(() =>
  import('./OrbitRail').then((module) => ({ default: module.OrbitRail }))
)

/** Start loading the rail now. The import is made once, however often this is called. */
export function preloadOrbitRail(): void {
  void LazyOrbitRail.preload()
}

/**
 * Asks for the rail as the app starts when it will show: the gate is open and the window is wider
 * than a phone, whose drawer is not the rail. Returns whether it asked. A production build with the
 * gate closed folds this to `false` (REDESIGN_CAN_OPEN).
 */
export function preloadOrbitRailIfShown(): boolean {
  if (!REDESIGN_CAN_OPEN || !redesignShown() || railMode() === 'drawer') return false
  preloadOrbitRail()
  return true
}
