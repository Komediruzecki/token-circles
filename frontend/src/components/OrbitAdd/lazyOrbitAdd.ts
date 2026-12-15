/**
 * The add button and its fan, loaded on demand in their own chunk and stylesheet.
 *
 * index.tsx asks for it as the app starts (`preloadOrbitAdd`), so the chunk is usually in before
 * App draws its first frame. Until it is, and if it never arrives (a failed request, or offline
 * after an update), App's ChunkBoundary draws the quick-add button in the same place and the pages
 * fall back to showing their header add buttons. Built HTML names the chunk for the service
 * worker's install precache (src/shellChunks.ts).
 */
import { lazy } from 'solid-js'

export const LazyOrbitAdd = /* @__PURE__ */ lazy(() => import('./OrbitAdd'))

/** Start loading the add button now. The import is made once, however often this is called. */
export function preloadOrbitAdd(): void {
  void LazyOrbitAdd.preload()
}
