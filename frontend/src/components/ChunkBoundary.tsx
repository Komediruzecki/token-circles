/**
 * A part of the page that arrives in a chunk of its own, such as the Orbit rail: what stands in
 * its place while the chunk loads, and what stands there if it does not arrive. Each such part gets
 * a boundary of its own, so a failed chunk stays inside it and the page beside it keeps working.
 * Without one, the failure reaches the app's root boundary (ErrorBoundary.tsx), which replaces the
 * whole app with its crash screen.
 *
 * - A chunk that fails to load: `failed` stands in. The usual cause is a deploy that replaced it,
 *   and core/bootRecovery.ts reloads the page once for that; while that reload is on its way this
 *   keeps showing `held`, so the failure never flashes over a page that is about to go.
 * - A chunk that does not come (a request that stalls): `failed` after CHUNK_WAIT_MS. If it comes
 *   after all, the part takes its place. If it fails later, nothing reloads the page by itself:
 *   `failed` already offers that, and the page may hold something half typed by then. That needs
 *   the request itself (`request`), which bootRecovery then holds back from its reload.
 * - Any other error is a bug in the part, not a chunk that did not arrive: it goes on to the root
 *   boundary, which shows it and keeps it in its log. A failed chunk is what bootRecovery's
 *   isChunkLoadError says it is, or any error while its reload is on its way, since the import
 *   that bootRecovery quietens resolves to nothing and fails in words of its own.
 *
 * Once its chunk has failed, the part is not asked for again in this page: drawn again, as the
 * rail is when a window narrows past it and widens back, the boundary shows `failed` at once. A
 * second request would fail too, and bootRecovery would then reload the page by itself, taking
 * anything typed on it along. A part whose chunk came after all is drawn as usual.
 *
 * A stall is not a failure. Drawn again while its request is still open, the boundary waits for
 * that same request, with `failed` standing in at once, and the part takes its place when it
 * comes: `lazy()` keeps an open request and hands it to every component that asks. That takes
 * `request`, which tells the boundary how the request ends while it is not drawn. Without it, a
 * stall counts as a failure: a request that failed meanwhile would be asked for anew.
 */
import {
  createEffect,
  createSignal,
  ErrorBoundary,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from 'solid-js'
import { holdChunkReload, isChunkLoadError, isChunkRecoveryInFlight } from '../core/bootRecovery'
import { logger } from '../core/logger'
import type { JSX } from 'solid-js'

/** How long a part's chunk may take before its place says that it did not load. */
export const CHUNK_WAIT_MS = 12_000

/**
 * The parts that `failed` has stood in for in this page, by name: for a chunk that failed, or for
 * a request that stalled and is still open. A part whose chunk came is not listed.
 */
const standIns = new Map<string, 'failed' | 'stalled'>()

export interface ChunkBoundaryProps {
  /** The part's name, one per boundary: what the page remembers a failure by. */
  readonly part: string
  /** What holds the part's place while its chunk loads. */
  readonly held: JSX.Element
  /** What stands in its place once its chunk has not arrived. */
  readonly failed: JSX.Element
  /** The part itself, drawn from the chunk (a `lazy()` component). */
  readonly children: JSX.Element
  /**
   * The part's chunk request, the one its `lazy()` component waits for (its `preload`), asked for
   * only once it has stalled, so the same request comes back. Without it, a stall counts as a
   * failure, and a stalled request that fails later reloads the page once, as any chunk's does.
   */
  readonly request?: () => Promise<unknown>
}

export function ChunkBoundary(props: ChunkBoundaryProps) {
  // Read once: a boundary drawn again after its part failed asks for nothing, and one drawn again
  // after a stall waits for the same request with `failed` in its place from the start.
  const before = standIns.get(props.part)
  const failed = () => standIns.set(props.part, 'failed')
  const stalled = () => {
    logger.warn(
      `A part of the page did not arrive in ${CHUNK_WAIT_MS / 1000} s`,
      { part: props.part },
      'ChunkBoundary'
    )
    if (!props.request) {
      failed()
      return
    }
    const request = props.request()
    standIns.set(props.part, 'stalled')
    holdChunkReload(request)
    request.then(
      () => {
        if (standIns.get(props.part) === 'stalled') standIns.delete(props.part)
      },
      () => {
        failed()
      }
    )
  }
  return (
    <Show when={before !== 'failed'} fallback={props.failed}>
      <ErrorBoundary
        fallback={(err) => {
          if (!isChunkLoadError(err) && !isChunkRecoveryInFlight()) throw err
          // Kept in the app's log: once the part is caught here, the root boundary never sees it.
          logger.errorWithStack('A part of the page failed to load', err, 'ChunkBoundary')
          return <StandIn held={props.held} failed={props.failed} onFailed={failed} />
        }}
      >
        <Suspense
          fallback={
            before === 'stalled' ? (
              <StandIn held={props.held} failed={props.failed} />
            ) : (
              <StandIn
                held={props.held}
                failed={props.failed}
                after={CHUNK_WAIT_MS}
                onFailed={stalled}
              />
            )
          }
        >
          <Arrived onArrived={() => standIns.delete(props.part)} />
          {props.children}
        </Suspense>
      </ErrorBoundary>
    </Show>
  )
}

/**
 * The part's place while it is not there: `held`, then `failed` once it is due (at once, or after
 * `after` ms) and no reload is on its way.
 */
function StandIn(props: {
  readonly held: JSX.Element
  readonly failed: JSX.Element
  readonly after?: number
  readonly onFailed?: () => void
}) {
  const [due, setDue] = createSignal(props.after === undefined)
  if (props.after !== undefined) {
    const timer = window.setTimeout(() => setDue(true), props.after)
    onCleanup(() => {
      window.clearTimeout(timer)
    })
  }
  const failing = () => due() && !isChunkRecoveryInFlight()
  createEffect(() => {
    if (failing()) props.onFailed?.()
  })
  return (
    <Show when={failing()} fallback={props.held}>
      {props.failed}
    </Show>
  )
}

/** Calls `onArrived` once the part beside it is drawn: Suspense holds its effects until then. */
function Arrived(props: { readonly onArrived: () => void }) {
  onMount(() => {
    props.onArrived()
  })
  return null
}
