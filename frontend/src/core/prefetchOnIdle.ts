/**
 * Chunks fetched before anyone asks for them: the dialogs App draws inside <OnDemand> (App.tsx).
 * Each is a chunk of its own, which keeps it out of the entry, but its download then started on the
 * click that opened it, and the dialog waited a round trip or two for its script and stylesheet.
 *
 * They are fetched once the page has loaded and painted, at the browser's first idle moment, so
 * they stay off the first screen's way, as the service worker's install does (index.tsx). An
 * installed app reads them from that worker's cache: they are on its install list
 * (src/shellChunks.ts).
 */
import { holdPrefetchReload } from './bootRecovery'

/** A part that loads its own chunk, as Solid's `lazy` components do. */
export interface Preloadable {
  preload(): Promise<unknown>
}

/**
 * `part`, which calls `loaded` once its chunk is in: for a part App mounts ahead of its first use
 * once the code is there (the quick-entry sheets), and not before, so mounting it fetches nothing.
 */
export function whenLoaded(part: Preloadable, loaded: () => void): Preloadable {
  return {
    preload: () =>
      part.preload().then((value) => {
        loaded()
        return value
      }),
  }
}

/**
 * Loads the parts one at a time, while the page is online, and none after one fails.
 *
 * - A load that fails is held back from the automatic reload until a part asks for it
 *   (holdPrefetchReload, core/bootRecovery.ts): nobody wanted the part yet, and the page may hold
 *   something half typed. Solid's `lazy` forgets a failed load, so the click asks again.
 * - Chromium and Firefox fetch a module again after a failed import; WebKit kept the failure
 *   until bug 319492 (fixed in August 2026), and a failed dependency still keeps its importer
 *   failing there (bug 327747). A failure seen ahead of the click could answer that click too, so
 *   nothing is fetched ahead offline, and after one failure the rest wait for their clicks.
 */
export async function prefetchParts(parts: readonly Preloadable[]): Promise<void> {
  for (const part of parts) {
    if (!window.navigator.onLine) return
    const request = part.preload()
    holdPrefetchReload(request)
    try {
      await request
    } catch {
      return
    }
  }
}

/** The longest the work waits for an idle moment once the first frame is painted. */
export const IDLE_WAIT_MS = 2000
/** Without an idle callback (Safari has none), how long after the first frame the work runs. */
export const NO_IDLE_DELAY_MS = 300

/**
 * Runs `work` once, after the page's load event, the frame painted after it, and an idle moment.
 * Answers a function that cancels it if it has not run yet. A page opened in a background tab
 * paints no frame until it is shown, so the work waits for that too.
 */
export function afterFirstPaintWhenIdle(work: () => void): () => void {
  let done = false
  let frame: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let idle: number | undefined
  const run = () => {
    if (done) return
    done = true
    work()
  }
  const whenIdle = () => {
    if (done) return
    if (typeof window.requestIdleCallback === 'function') {
      idle = window.requestIdleCallback(run, { timeout: IDLE_WAIT_MS })
    } else {
      timer = setTimeout(run, NO_IDLE_DELAY_MS)
    }
  }
  // A frame, then a task: the task runs once that frame is painted.
  const afterPaint = () => {
    frame = requestAnimationFrame(() => {
      timer = setTimeout(whenIdle, 0)
    })
  }
  if (document.readyState === 'complete') afterPaint()
  else window.addEventListener('load', afterPaint, { once: true })
  return () => {
    done = true
    window.removeEventListener('load', afterPaint)
    if (frame !== undefined) cancelAnimationFrame(frame)
    if (timer !== undefined) clearTimeout(timer)
    if (idle !== undefined) window.cancelIdleCallback(idle)
  }
}
