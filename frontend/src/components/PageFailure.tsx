/**
 * What a page shows when something escaped every widget boundary in it: plain words and a way on,
 * never the raw error. A refusal of single records on a profile shared as totals only shows the
 * same page a records page shows for it (TotalsOnlyPage). Anything else says the page didn't load,
 * offers Try again and the Dashboard, and keeps the technical detail behind Details. A profile
 * switch tries again by itself: the page reads everything afresh for the new profile. So does a
 * connection coming back, for a page that did not load because it was gone.
 */
import { createEffect, createSignal, on, onMount, Show } from 'solid-js'
import { getProfileVersion } from '../core/appStore'
import { connection } from '../core/connectivity'
import { FAILURE } from '../core/failures.messages'
import { describeFailure } from '../core/loadFailure'
import { logger } from '../core/logger'
import { WORDS } from '../core/words.messages'
import styles from './PageFailure.module.css'
import TotalsOnlyPage from './TotalsOnlyPage'
import type { JSX } from 'solid-js'

export default function PageFailure(props: { error: unknown; onRetry: () => void }): JSX.Element {
  const failure = () => describeFailure(props.error)
  const [detailsOpen, setDetailsOpen] = createSignal(false)
  // Kept for the log (Settings, Logs): the page shows the detail only behind Details.
  onMount(() => {
    logger.errorWithStack('Page failed', props.error, 'PageFailure')
  })
  createEffect(
    on(
      getProfileVersion,
      () => {
        props.onRetry()
      },
      { defer: true }
    )
  )
  // A page that did not load for want of a connection loads again by itself once it is back.
  createEffect(
    on(connection, (now, before) => {
      if (now !== 'online' || before === undefined || before === 'online') return
      const kind = failure().kind
      if (kind === 'offline' || kind === 'unreachable') props.onRetry()
    })
  )
  return (
    <Show when={failure().kind !== 'totals-only'} fallback={<TotalsOnlyPage />}>
      <section class={styles.page} data-test-id="page-failure" aria-labelledby="page-failure-title">
        <h2 id="page-failure-title" class={styles.title}>
          {FAILURE.pageTitle}
        </h2>
        <p class={styles.message}>{failure().message}</p>
        <div class={styles.actions}>
          <Show when={failure().retry}>
            <button
              type="button"
              class={styles.primary}
              data-test-id="page-failure-retry"
              onClick={() => {
                props.onRetry()
              }}
            >
              {WORDS.tryAgain}
            </button>
          </Show>
          <a class={styles.secondary} href="#dashboard">
            {FAILURE.openDashboard}
          </a>
        </div>
        <button
          type="button"
          class={styles.detailsToggle}
          aria-expanded={detailsOpen()}
          data-test-id="page-failure-details-toggle"
          onClick={() => setDetailsOpen((open) => !open)}
        >
          {detailsOpen() ? FAILURE.hideDetails : FAILURE.details}
        </button>
        <Show when={detailsOpen()}>
          <pre class={styles.details} data-test-id="page-failure-details">
            {failure().detail}
          </pre>
        </Show>
      </section>
    </Show>
  )
}
