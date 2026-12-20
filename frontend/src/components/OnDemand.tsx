/**
 * A part of App that arrives in a chunk of its own and has no place to hold while it loads: a
 * dialog drawn only once it opens (the tour picker, sign-in, shortcuts), or a screen that takes
 * the app's place (sign-in, password reset, confirm your email). Keeping them out of the entry
 * chunk is what keeps the first screen's download small (scripts/check-entry-size.mjs).
 *
 * - While its chunk loads, `fallback` stands in: nothing for a dialog, the boot screen for a
 *   screen. Its own Suspense keeps the wait to the part; without it, App's shell-wide Suspense
 *   would put the boot screen over the whole app.
 * - A chunk that does not load is handed to core/bootRecovery.ts for its one-time reload to the
 *   current build, then goes on to the root ErrorBoundary, as a lazy page's does (App.tsx). Any
 *   other error goes on to the root boundary unchanged, as it did when the part was in the entry.
 * - `optional` is for a notice the screen does without (the example data strip, the address
 *   notices): its chunk not loading, offline on a visit with no service worker yet, draws nothing
 *   in its place after the same reload, instead of putting the crash screen over the app.
 */
import { ErrorBoundary, Suspense } from 'solid-js'
import { isChunkLoadError, recoverFromChunkError } from '../core/bootRecovery'
import type { JSX } from 'solid-js'

export function OnDemand(props: {
  fallback?: JSX.Element
  optional?: boolean
  children: JSX.Element
}) {
  return (
    <ErrorBoundary
      fallback={(err: unknown) => {
        recoverFromChunkError(err)
        if (props.optional && isChunkLoadError(err)) return null
        throw err
      }}
    >
      <Suspense fallback={props.fallback}>{props.children}</Suspense>
    </ErrorBoundary>
  )
}
