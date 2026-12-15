/**
 * The Orbit rail, loaded on demand in its own chunk and stylesheet.
 *
 * index.tsx asks for it as the app starts (`preloadOrbitRail`), on every width including phones
 * so the first press of the drawer toggle finds the rail ready. Until it arrives, App holds the
 * rail's column with a placeholder (Layout.module.css); if it fails to load, RailFailed offers a
 * reload inside App's ChunkBoundary. Built HTML names the chunk for the service worker's install
 * precache (src/shellChunks.ts).
 */
import { lazy } from 'solid-js'

export const LazyOrbitRail = lazy(() =>
  import('./OrbitRail').then((module) => ({ default: module.OrbitRail }))
)

/** Start loading the rail now. The import is made once, however often this is called. */
export function preloadOrbitRail(): void {
  void LazyOrbitRail.preload()
}
