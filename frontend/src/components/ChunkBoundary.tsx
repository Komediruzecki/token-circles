/**
 * A part of the page that arrives in a chunk of its own, such as the Orbit rail: what stands in
 * its place while the chunk loads, and what stands there if it fails to load. Each such part gets a
 * boundary of its own, so a failed chunk stays inside it and the page beside it keeps working.
 * Without one, the failure reaches the app's root boundary (ErrorBoundary.tsx), which replaces the
 * whole app with its crash screen.
 *
 * The usual cause of a failed chunk is a deploy that replaced it, and core/bootRecovery.ts reloads
 * the page once for that. While that reload is on its way this keeps showing `held`, so the
 * failure never flashes over a page that is about to go; `failed` shows once no reload is coming.
 */
import { ErrorBoundary, Show, Suspense } from 'solid-js'
import { isChunkRecoveryInFlight } from '../core/bootRecovery'
import { logger } from '../core/logger'
import type { JSX } from 'solid-js'

export interface ChunkBoundaryProps {
  /** What holds the part's place while its chunk loads. */
  readonly held: JSX.Element
  /** What stands in its place once its chunk has failed to load. */
  readonly failed: JSX.Element
  /** The part itself, drawn from the chunk (a `lazy()` component). */
  readonly children: JSX.Element
}

export function ChunkBoundary(props: ChunkBoundaryProps) {
  return (
    <ErrorBoundary
      fallback={(err) => {
        // Kept in the app's log: once the part is caught here, the root boundary never sees it.
        logger.errorWithStack('A part of the page failed to load', err, 'ChunkBoundary')
        return (
          <Show when={!isChunkRecoveryInFlight()} fallback={props.held}>
            {props.failed}
          </Show>
        )
      }}
    >
      <Suspense fallback={props.held}>{props.children}</Suspense>
    </ErrorBoundary>
  )
}
