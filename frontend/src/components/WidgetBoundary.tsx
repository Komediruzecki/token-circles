/**
 * One widget's own error boundary, for every page built from independent widgets (the Dashboard,
 * Analytics).
 *
 * Whatever goes wrong inside a widget stays in it: a failed load (refused, not found, a server
 * error, no network, a timeout, an answer that cannot be read) or an exception while it renders
 * shows a small box in that widget's place, in plain words, with Try again where trying again can
 * help. The rest of the page renders.
 *
 * Two ways in. A widget whose data its page loads into a signal passes that load's failure as
 * `error`: the box shows while it is set, and the widget comes back by itself once a later load
 * works. A widget that loads its own data (a resource, or `rethrow` of its own error signal)
 * throws, and the boundary catches it: Try again calls `onRetry` and then mounts the widget
 * afresh, which loads it again. A profile switch also mounts it afresh, since everything loads
 * again for the new profile.
 *
 * Each card on the Dashboard sits in one (DashboardCard.tsx), and so do the badge strip, the next
 * steps and the savings gauge, which are drawn outside a card. frontend/src/features/__tests__/
 * dashboardWidgetThrows.test.tsx makes each kind throw and checks that the rest of the page stays.
 */
import { catchError, createEffect, createMemo, createSignal, on, Show, untrack } from 'solid-js'
import { getProfileVersion } from '../core/appStore'
import { describeFailure } from '../core/loadFailure'
import { logger } from '../core/logger'
import { activeIsTotalsOnly } from '../core/profileAccess'
import { SHARED_PROFILE } from '../core/sharedProfile.messages'
import { WORDS } from '../core/words.messages'
import styles from './WidgetBoundary.module.css'
import type { JSX } from 'solid-js'

export interface WidgetBoundaryProps {
  /** The widget's id, as Views and the tests name it ('deck-heatmap'). */
  id: string
  /** The widget's name, shown above the failure. */
  title: string
  /**
   * The failure of the load that feeds this widget, when its page holds that load in a signal.
   * Null or undefined while the load holds.
   */
  error?: unknown
  /** Load the widget's data again, when it lives outside the widget. */
  onRetry?: () => void
  /** Classes for the failure box, so it takes the widget's place in a grid. */
  class?: string
  children: JSX.Element
}

export function WidgetBoundary(props: WidgetBoundaryProps): JSX.Element {
  // What the widget threw, the first time. Solid's own ErrorBoundary keeps the last error, and a
  // failed read usually throws twice: once where it is read, then as a TypeError in whatever was
  // drawing from the value it never got. Kept last, every failed read showed as "something went
  // wrong" instead of what happened.
  const [caught, setCaught] = createSignal<{ error: unknown } | null>(null)
  const reset = () => setCaught(null)
  const content = createMemo(() => {
    const failure = caught()
    if (failure) {
      return untrack(() => {
        // Kept for the log (Settings, Logs), since the box itself shows no technical detail.
        logger.errorWithStack(`Widget ${props.id} failed`, failure.error, 'WidgetBoundary')
        // Everything loads again for a new profile, so a failure from the one before goes. So it
        // does when the profile turns out to be shared as totals only: the profile list can land
        // after a widget has already asked for records the Worker refuses there.
        createEffect(on([getProfileVersion, activeIsTotalsOnly], reset, { defer: true }))
        return (
          <WidgetFailure
            id={props.id}
            title={props.title}
            error={failure.error}
            class={props.class}
            onRetry={() => {
              props.onRetry?.()
              reset()
            }}
          />
        )
      })
    }
    return catchError(
      () => (
        <Show
          when={props.error === undefined || props.error === null}
          fallback={
            <WidgetFailure
              id={props.id}
              title={props.title}
              error={props.error}
              class={props.class}
              onRetry={props.onRetry}
            />
          }
        >
          {props.children}
        </Show>
      ),
      (error: unknown) => {
        if (untrack(caught) === null) setCaught({ error })
      }
    )
  })
  return (
    <div class={styles.boundary} data-widget-boundary={props.id}>
      {content()}
    </div>
  )
}

export interface WidgetFailureProps {
  id: string
  title: string
  error: unknown
  class?: string
  onRetry?: () => void
}

/** What a widget shows in its place when it could not load or render. */
export function WidgetFailure(props: WidgetFailureProps): JSX.Element {
  const failure = () => describeFailure(props.error)
  return (
    <section
      class={`${styles.failure} ${props.class ?? ''}`}
      data-widget-failure={failure().kind}
      data-test-id={`widget-failure-${props.id}`}
      role="status"
    >
      <h3 class={styles.title}>{props.title}</h3>
      <p class={styles.message}>{failure().message}</p>
      <Show when={failure().retry && props.onRetry}>
        <button
          type="button"
          class={styles.retry}
          data-test-id={`widget-retry-${props.id}`}
          onClick={() => props.onRetry?.()}
        >
          {WORDS.tryAgain}
        </button>
      </Show>
    </section>
  )
}

/**
 * In place of a widget made of single records, on a profile its owner shares as totals only: the
 * reason, and nothing to try again.
 */
export function TotalsOnlyNote(props: { id: string; title: string; class?: string }): JSX.Element {
  return (
    <section
      class={`${styles.failure} ${props.class ?? ''}`}
      data-widget-note="totals-only"
      data-test-id={`widget-totals-only-${props.id}`}
      role="note"
    >
      <h3 class={styles.title}>{props.title}</h3>
      <p class={styles.message}>{SHARED_PROFILE.totalsOnly}</p>
    </section>
  )
}

/**
 * Throws `error` when there is one, so the nearest WidgetBoundary shows it in the widget's place.
 * For a widget whose data comes from a signal rather than a resource.
 */
export function rethrow(error: unknown): null {
  if (error !== null && error !== undefined) throw error
  return null
}
