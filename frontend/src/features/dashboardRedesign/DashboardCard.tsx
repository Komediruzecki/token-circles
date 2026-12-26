import { createEffect, createSignal, For, Match, onCleanup, Show, Switch } from 'solid-js'
import { FigureBar } from '../../components/Figure'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { WidgetBoundary } from '../../components/WidgetBoundary'
import { FAILURE } from '../../core/failures.messages'
import { WORDS } from '../../core/words.messages'
import { DASHBOARD_CARD } from './dashboardCard.messages'
import styles from './DashboardCard.module.css'
import type { JSX } from 'solid-js'

export const CARD_LOADING_HOLD_MS = 100
export const CARD_LOADING_STALL_MS = 12_000

export interface DashboardCardProps {
  title: string
  /**
   * One line under the title that carries a value or a status, such as "€420 left in your May
   * budget". Not an explanation or an instruction: an explanation goes in `info`.
   */
  sentence?: string
  /** The sentence's figures are not read yet: a bar stands in its line until they are. */
  sentenceWaiting?: boolean
  /** How the card's figure is worked out, in an info popover beside the title. */
  info?: string
  /** The popover trigger's name, such as "About Streak". Defaults to "About" plus the title. */
  infoLabel?: string
  infoTestId?: string
  /** An "i" of the caller's own after the title, instead of `info` (DataScopeInfo's). */
  titleInfo?: JSX.Element
  headerAction?: JSX.Element
  loading?: boolean
  /** Reserved body height in px while loading, so boxes do not shift when data lands. */
  minBodyHeight?: number
  /** Show a chart-shaped placeholder block instead of text rows while loading. */
  loadingVariant?: 'rows' | 'plot'
  /** What stands in the body while loading, for a card whose height follows its width. */
  loadingBody?: () => JSX.Element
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

/** Four rows of a card that is loading. */
export function LoadingBlocks() {
  return (
    <For each={[85, 65, 78, 55]}>
      {(w) => <div class={styles.loadingBlock} style={{ width: `${w}%` }} />}
    </For>
  )
}

/**
 * A card on the redesigned Dashboard. Each sits in its own WidgetBoundary, so a card that throws
 * while drawing shows the failure in its own place and leaves the rest of the page alone.
 */
export default function DashboardCard(props: DashboardCardProps) {
  return (
    <WidgetBoundary
      id={props.testId ?? props.title}
      title={props.title}
      class={props.class}
      onRetry={props.onRetry}
    >
      <CardFrame {...props} />
    </WidgetBoundary>
  )
}

function CardFrame(props: DashboardCardProps) {
  const [showBlocks, setShowBlocks] = createSignal(false)
  const [stalled, setStalled] = createSignal(false)
  const [landed, setLanded] = createSignal(false)

  let wasLoading = Boolean(props.loading)

  createEffect(() => {
    const isLoading = Boolean(props.loading) && !props.error
    if (isLoading) {
      wasLoading = true
      setLanded(false)
      setStalled(false)
      const holdTimer = window.setTimeout(() => {
        setShowBlocks(true)
      }, CARD_LOADING_HOLD_MS)
      const stallTimer = window.setTimeout(() => {
        setStalled(true)
      }, CARD_LOADING_STALL_MS)
      onCleanup(() => {
        window.clearTimeout(holdTimer)
        window.clearTimeout(stallTimer)
      })
      return
    }

    const cameFromLoading = wasLoading
    wasLoading = false
    setShowBlocks(false)
    setStalled(false)
    if (cameFromLoading && !props.error) {
      setLanded(true)
    }
  })

  const bodyStyle = () =>
    props.minBodyHeight ? { 'min-height': `${props.minBodyHeight}px` } : undefined

  return (
    <section
      class={`${styles.card} ${props.class ?? ''}`}
      data-test-id={props.testId}
      data-tour={props.tourAnchor}
      data-tour-empty={props.empty ? 'true' : undefined}
      data-loading={props.loading ? 'true' : undefined}
    >
      <header class={styles.header}>
        <div class={styles.heading}>
          <InfoTipRow>
            <h2 class={styles.title}>{props.title}</h2>
            <Show when={props.info}>
              {(text) => (
                <InfoTip
                  text={text()}
                  label={props.infoLabel ?? DASHBOARD_CARD.about({ title: props.title })}
                  testId={props.infoTestId}
                  // The card's padding is free above the title, and the header's 12 px gap below
                  // it unless a sentence sits 4 px under it.
                  overhang={!((props.sentence || props.sentenceWaiting) && !props.error)}
                />
              )}
            </Show>
            {props.titleInfo}
          </InfoTipRow>
          {/* Not above a failure: a sentence worked out from data that did not load says what is
              not so ("No recurring charges due"). */}
          <Show when={props.sentence && !props.error}>
            <p class={styles.sentence}>{props.sentence}</p>
          </Show>
          <Show when={!props.sentence && props.sentenceWaiting && !props.error}>
            <p class={styles.sentence}>
              <FigureBar chars={30} />
            </p>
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
              <p class={styles.stateTitle}>{DASHBOARD_CARD.notLoaded}</p>
              {/* A reason of its own. The plain "Couldn't load this. Try again." is the line above
                  and the button below. */}
              <Show when={props.error !== FAILURE.card}>
                <p class={styles.stateText}>{props.error}</p>
              </Show>
              <Show when={props.onRetry}>
                <button
                  type="button"
                  class={styles.retryBtn}
                  onClick={() => {
                    props.onRetry?.()
                  }}
                >
                  {WORDS.tryAgain}
                </button>
              </Show>
            </div>
          }
        >
          <Show
            when={!props.loading}
            fallback={
              <Show
                when={!stalled()}
                fallback={
                  <div class={styles.stateBox} role="status" data-test-id="card-stalled-note">
                    <p class={styles.stateText}>{DASHBOARD_CARD.stillLoading}</p>
                    <Show when={props.onRetry}>
                      <button
                        type="button"
                        class={styles.retryBtn}
                        onClick={() => {
                          props.onRetry?.()
                        }}
                      >
                        {DASHBOARD_CARD.retry}
                      </button>
                    </Show>
                  </div>
                }
              >
                <Show
                  when={showBlocks()}
                  fallback={
                    <div
                      class={styles.loadingHold}
                      style={bodyStyle()}
                      aria-busy="true"
                      data-loading-hold="true"
                    >
                      {props.loadingBody?.()}
                    </div>
                  }
                >
                  <div
                    class={styles.loadingWrap}
                    style={bodyStyle()}
                    aria-busy="true"
                    aria-label={DASHBOARD_CARD.loading({ title: props.title })}
                    data-loading-blocks="true"
                  >
                    <Switch fallback={<LoadingBlocks />}>
                      <Match when={props.loadingBody}>{(body) => body()()}</Match>
                      <Match when={props.loadingVariant === 'plot'}>
                        <div class={styles.loadingPlot} />
                      </Match>
                    </Switch>
                  </div>
                </Show>
              </Show>
            }
          >
            <Show
              when={!props.empty}
              fallback={
                <div class={styles.stateBox}>
                  <Show when={props.emptyTitle}>
                    <p class={styles.stateTitle}>{props.emptyTitle}</p>
                  </Show>
                  <p class={styles.stateText}>{props.emptyMessage ?? DASHBOARD_CARD.nothing}</p>
                </div>
              }
            >
              <div class={landed() ? `${styles.bodyInner} ${styles.bodyLanded}` : styles.bodyInner}>
                {props.children}
              </div>
            </Show>
          </Show>
        </Show>
      </div>
    </section>
  )
}
