import { For, Show } from 'solid-js'
import styles from './DashboardCard.module.css'
import type { JSX } from 'solid-js'

export interface DashboardCardProps {
  title: string
  /** One sentence above the body explaining what this card shows (DESIGN.md section 9). */
  sentence?: string
  headerAction?: JSX.Element
  loading?: boolean
  /** Reserved body height in px while loading, so boxes do not shift when data lands. */
  minBodyHeight?: number
  /** Show a chart-shaped placeholder block instead of text rows while loading. */
  loadingVariant?: 'rows' | 'plot'
  error?: string | null
  onRetry?: () => void
  empty?: boolean
  emptyTitle?: string
  emptyMessage?: string
  testId?: string
  tourAnchor?: string
  class?: string
  children: JSX.Element
}

export default function DashboardCard(props: DashboardCardProps) {
  const bodyStyle = () =>
    props.minBodyHeight ? { 'min-height': `${props.minBodyHeight}px` } : undefined

  return (
    <section
      class={`${styles.card} ${props.class ?? ''}`}
      data-test-id={props.testId}
      data-tour={props.tourAnchor}
      data-loading={props.loading ? 'true' : undefined}
    >
      <header class={styles.header}>
        <div class={styles.heading}>
          <h2 class={styles.title}>{props.title}</h2>
          <Show when={props.sentence}>
            <p class={styles.sentence}>{props.sentence}</p>
          </Show>
        </div>
        <Show when={props.headerAction}>
          <div class={styles.headerAction}>{props.headerAction}</div>
        </Show>
      </header>

      <div class={styles.body} style={bodyStyle()}>
        <Show
          when={!props.error}
          fallback={
            <div class={styles.stateBox} role="alert">
              <p class={styles.stateTitle}>Could not load this.</p>
              <p class={styles.stateText}>{props.error}</p>
              <Show when={props.onRetry}>
                <button type="button" class={styles.retryBtn} onClick={() => props.onRetry?.()}>
                  Try again
                </button>
              </Show>
            </div>
          }
        >
          <Show
            when={!props.loading}
            fallback={
              <div
                class={styles.loadingWrap}
                style={bodyStyle()}
                aria-busy="true"
                aria-label={`Loading ${props.title}`}
              >
                <Show
                  when={props.loadingVariant === 'plot'}
                  fallback={
                    <For each={[85, 65, 78, 55]}>
                      {(w) => <div class={styles.loadingBlock} style={{ width: `${w}%` }} />}
                    </For>
                  }
                >
                  <div class={styles.loadingPlot} />
                </Show>
              </div>
            }
          >
            <Show
              when={!props.empty}
              fallback={
                <div class={styles.stateBox}>
                  <Show when={props.emptyTitle}>
                    <p class={styles.stateTitle}>{props.emptyTitle}</p>
                  </Show>
                  <p class={styles.stateText}>
                    {props.emptyMessage ?? 'Nothing recorded for this period yet.'}
                  </p>
                </div>
              }
            >
              {props.children}
            </Show>
          </Show>
        </Show>
      </div>
    </section>
  )
}
