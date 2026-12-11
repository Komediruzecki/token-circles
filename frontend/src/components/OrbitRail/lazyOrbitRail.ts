/**
 * The Orbit rail, loaded on demand (brand redesign, behind core/redesignGate.ts): the rail and all
 * it alone imports are a chunk and a stylesheet of their own, so a build whose gate stays closed
 * never fetches them and its entry files hold none of them (scripts/check-production-entry.mjs).
 *
 * index.tsx starts the load as soon as it knows the rail will show, so the chunk is usually in
 * before App draws its first frame. Until it is, App holds the rail's column with a placeholder of
 * the rail's width and ground (Layout.module.css), so nothing beside it moves when it arrives.
 */
import { lazy } from 'solid-js'

export const LazyOrbitRail = lazy(() =>
  import('./OrbitRail').then((module) => ({ default: module.OrbitRail }))
)

/** Start loading the rail now. The import is made once, however often this is called. */
export function preloadOrbitRail(): void {
  void LazyOrbitRail.preload()
}
