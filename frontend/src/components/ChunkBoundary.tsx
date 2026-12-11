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
 * - Focus on `failed` does not fall to the page when something takes its place: the part takes
 *   it where it starts (`focusOnArrival`), and a `failed` that takes the place of another (the
 *   stalled request failed) on its own control.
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
  children,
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
  /**
   * Where focus goes when the part takes the place of `failed` while it had focus: a selector for
   * an element in the part, where the part starts (the rail's first token). Without it, the part's
   * first control that Tab reaches.
   */
  readonly focusOnArrival?: string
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
  // Whether a stand-in had focus when it went: what takes its place takes focus over. Read once.
  let focusLeft = false
  const leftWithFocus = () => {
    focusLeft = true
  }
  const takeFocus = () => {
    const took = focusLeft
    focusLeft = false
    return took
  }
  return (
    <Show when={before !== 'failed'} fallback={props.failed}>
      <ErrorBoundary
        fallback={(err) => {
          if (!isChunkLoadError(err) && !isChunkRecoveryInFlight()) throw err
          // Kept in the app's log: once the part is caught here, the root boundary never sees it.
          logger.errorWithStack('A part of the page failed to load', err, 'ChunkBoundary')
          return (
            <StandIn
              held={props.held}
              failed={props.failed}
              onFailed={failed}
              onLeftWithFocus={leftWithFocus}
              takeFocus={takeFocus}
            />
          )
        }}
      >
        <Suspense
          fallback={
            before === 'stalled' ? (
              <StandIn held={props.held} failed={props.failed} onLeftWithFocus={leftWithFocus} />
            ) : (
              <StandIn
                held={props.held}
                failed={props.failed}
                after={CHUNK_WAIT_MS}
                onFailed={stalled}
                onLeftWithFocus={leftWithFocus}
              />
            )
          }
        >
          <Arrived
            onArrived={(part) => {
              standIns.delete(props.part)
              if (takeFocus()) firstControl(part, props.focusOnArrival)?.focus()
            }}
          >
            {props.children}
          </Arrived>
        </Suspense>
      </ErrorBoundary>
    </Show>
  )
}

const CONTROL = 'a[href], button, input, select, textarea, [tabindex]'

/**
 * Whether someone could reach `el` with Tab: not disabled, not a hidden input, not taken out of
 * the tab order, not inside something hidden, inert or a closed `<details>`, and not hidden by CSS.
 */
function reachable(el: HTMLElement): boolean {
  if (el.matches(':disabled, input[type="hidden"], [tabindex^="-"]')) return false
  if (el.closest('[hidden], [inert]') !== null) return false
  const closedDetails = el.closest('details:not([open])')
  if (closedDetails !== null) {
    const summary = el.closest('summary')
    if (!summary || summary.parentElement !== closedDetails) return false
  }
  if (typeof el.checkVisibility === 'function') {
    if (!el.checkVisibility({ checkVisibilityCSS: true })) return false
  } else {
    for (let node: HTMLElement | null = el; node !== null; node = node.parentElement) {
      const style = window.getComputedStyle(node)
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      ) {
        return false
      }
    }
  }
  return true
}

/** The first element in `nodes` that matches `selector`, a control by default, that Tab reaches. */
function firstControl(nodes: readonly unknown[], selector = CONTROL): HTMLElement | undefined {
  for (const node of nodes) {
    if (!(node instanceof HTMLElement)) continue
    const found = [node, ...node.querySelectorAll<HTMLElement>(selector)].find(
      (el) => el.matches(selector) && reachable(el)
    )
    if (found) return found
  }
  return undefined
}

/**
 * The part's place while it is not there: `held`, then `failed` once it is due (at once, or after
 * `after` ms) and no reload is on its way. Going while it has focus, it says so (`onLeftWithFocus`):
 * it goes before what takes its place is drawn, so focus is still in it then. With `takeFocus`, it
 * takes focus over from a stand-in that went with it, onto its first control.
 */
function StandIn(props: {
  readonly held: JSX.Element
  readonly failed: JSX.Element
  readonly after?: number
  readonly onFailed?: () => void
  readonly onLeftWithFocus?: () => void
  readonly takeFocus?: () => boolean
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
  const shown = children(() => (failing() ? props.failed : props.held))
  onCleanup(() => {
    const focused = document.activeElement
    const inside = shown.toArray().some((node) => node instanceof Node && node.contains(focused))
    if (focused && inside) props.onLeftWithFocus?.()
  })
  onMount(() => {
    if (props.takeFocus?.()) firstControl(shown.toArray())?.focus()
  })
  return <>{shown()}</>
}

/**
 * The part, which calls `onArrived` with its nodes once it is drawn: Suspense holds its effects
 * until then, and runs them once the part has taken its place in the page.
 */
function Arrived(props: {
  readonly onArrived: (part: readonly unknown[]) => void
  readonly children: JSX.Element
}) {
  const part = children(() => props.children)
  onMount(() => {
    props.onArrived(part.toArray())
  })
  return <>{part()}</>
}
