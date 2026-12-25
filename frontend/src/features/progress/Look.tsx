/**
 * Worth a look: what this month asks for, a row each. Budgets are drawn on one scale, so the limit
 * is the same line in every row. A row opens on the rest of it: the circle it counts toward, where
 * it is settled, an article, and Dismiss.
 *
 * A long history can raise many at once, so the first LOOK_SHOWN show, most useful first, and a
 * button shows the rest. Focus follows a dismissal to the row that moved up.
 */
import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from 'solid-js'
import { CIRCLE_NAMES } from '../../../../shared/guidance/circles'
import ArticleLink from '../../components/guidance/ArticleLink'
import { ADVICE } from '../../core/achievements/advice.messages'
import { circleHash } from '../../core/progressRoute'
import { withSlots } from '../../core/richText'
import { WORDS } from '../../core/words.messages'
import Icon from './icons'
import styles from './Look.module.css'
import page from './Progress.module.css'
import type { JSX } from 'solid-js'
import type { AdviceCard, AdviceRow } from '../../core/achievements/advice'

export const LOOK_SHOWN = 3

/** Where a budget's limit stands, in percent of the row. */
const LIMIT = 72

function Gauge(props: { gauge: NonNullable<AdviceRow['gauge']> }): JSX.Element {
  const at = (v: number): number => Math.min(100, (v / props.gauge.limit) * LIMIT)
  /** What is past the limit starts clear of the limit's own line. */
  const Bar = (bar: { kind: string; from: number; to: number; clear?: boolean }): JSX.Element => {
    const wide = () => `${Math.max(0, bar.to - bar.from).toFixed(2)}%`
    return (
      <i
        data-bar={bar.kind}
        style={{
          left: bar.clear ? `calc(${LIMIT}% + 3px)` : `${bar.from.toFixed(2)}%`,
          width: bar.clear ? `max(2px, ${wide()} - 3px)` : wide(),
        }}
      />
    )
  }
  const ahead = () => {
    const { ahead, spent, limit } = props.gauge
    return ahead !== null && ahead > spent && spent <= limit ? ahead : null
  }
  return (
    <span class={styles.gauge} aria-hidden="true">
      <i data-bar="base" />
      <Bar kind="spent" from={0} to={at(Math.min(props.gauge.spent, props.gauge.limit))} />
      <Show when={ahead()}>
        {(to) => (
          <>
            <Bar kind="ahead" from={at(props.gauge.spent)} to={Math.min(LIMIT, at(to()))} />
            <Show when={to() > props.gauge.limit}>
              <Bar kind="ahead-past" from={LIMIT} to={at(to())} clear />
            </Show>
          </>
        )}
      </Show>
      <Show when={props.gauge.spent > props.gauge.limit}>
        <Bar kind="past" from={LIMIT} to={at(props.gauge.spent)} clear />
      </Show>
      <i data-bar="limit" style={{ left: `${LIMIT}%` }} />
    </span>
  )
}

export default function Look(props: {
  cards: AdviceCard[]
  onOpen: (page: string) => void
  /** Left out where nothing may be written: a shared profile, or the levels preview. */
  onDismiss?: (card: AdviceCard) => void
  onRestore?: () => void
}): JSX.Element {
  const listId = `look-${createUniqueId()}`
  const [all, setAll] = createSignal(false)
  const hidden = () => Math.max(0, props.cards.length - LOOK_SHOWN)
  const shown = createMemo(() => (all() ? props.cards : props.cards.slice(0, LOOK_SHOWN)))
  let list: HTMLUListElement | undefined
  let toggle: HTMLButtonElement | undefined
  let empty: HTMLParagraphElement | undefined

  // Open with nothing left to hide is no state at all: the next rows to arrive start folded.
  createEffect(() => {
    if (hidden() === 0) setAll(false)
  })

  /** After a dismissal: the row now in that place, else the toggle, else the row before it. */
  const dismiss = (card: AdviceCard, index: number): void => {
    props.onDismiss?.(card)
    queueMicrotask(() => {
      const rows = list?.isConnected ? [...list.querySelectorAll<HTMLElement>('summary')] : []
      const next = rows[index] ?? (toggle?.isConnected ? toggle : undefined) ?? rows[index - 1]
      ;(next ?? empty)?.focus()
    })
  }

  return (
    <section class={styles.look} aria-label={ADVICE.heading} data-test-id="advice">
      <div class={page.head}>
        <h2>{ADVICE.heading}</h2>
        <Show when={props.onRestore}>
          {(restore) => (
            <button
              type="button"
              class={`${page.link} ${page.headEnd}`}
              data-soft=""
              data-test-id="advice-restore"
              onClick={() => {
                restore()()
              }}
            >
              {ADVICE.restore}
            </button>
          )}
        </Show>
      </div>
      <Show
        when={props.cards.length > 0}
        fallback={
          <p class={page.quiet} data-test-id="advice-empty" ref={empty} tabIndex={-1}>
            {ADVICE.nothing}
          </p>
        }
      >
        <ul id={listId} ref={list}>
          <For each={shown()}>
            {(card, index) => (
              <li data-advice-card data-advice={card.id} data-tone={card.tone}>
                <details class={styles.note}>
                  <summary>
                    <span class={styles.first}>
                      <b data-advice-title>{card.row.name}</b>
                      <span>
                        {card.row.says === undefined ? (
                          <b>{card.row.amount}</b>
                        ) : (
                          withSlots(card.row.says, { amount: () => <b>{card.row.amount}</b> })
                        )}
                      </span>
                    </span>
                    <Show when={card.row.gauge}>{(gauge) => <Gauge gauge={gauge()} />}</Show>
                    <span class={styles.second}>
                      <span>
                        {card.row.say === undefined ? (
                          <em>{card.row.over}</em>
                        ) : (
                          withSlots(card.row.say, { over: () => <em>{card.row.over}</em> })
                        )}
                      </span>
                      <Icon name="down" size={18} />
                    </span>
                  </summary>
                  <div class={styles.fold}>
                    <p>{card.row.more}</p>
                    <Show when={card.article}>
                      {(article) => <ArticleLink article={article()} class={styles.article} />}
                    </Show>
                    <div class={styles.acts}>
                      <Show when={card.link}>
                        {(link) => (
                          <button
                            type="button"
                            class={page.link}
                            onClick={() => {
                              props.onOpen(link().page)
                            }}
                          >
                            {link().label}
                          </button>
                        )}
                      </Show>
                      <a
                        class={page.link}
                        data-soft=""
                        href={circleHash(card.circle)}
                        aria-label={ADVICE.countsToward({ circle: CIRCLE_NAMES[card.circle] })}
                        data-test-id="advice-why"
                        data-circle={card.circle}
                      >
                        {CIRCLE_NAMES[card.circle]}
                      </a>
                      <Show when={props.onDismiss}>
                        <button
                          type="button"
                          class={page.link}
                          data-soft=""
                          data-dismiss
                          aria-label={ADVICE.dismiss({ title: card.title })}
                          onClick={() => {
                            dismiss(card, index())
                          }}
                        >
                          {WORDS.dismiss}
                        </button>
                      </Show>
                    </div>
                  </div>
                </details>
              </li>
            )}
          </For>
        </ul>
        <Show when={hidden() > 0}>
          <button
            type="button"
            ref={toggle}
            class={page.link}
            data-test-id="advice-toggle"
            aria-expanded={all() ? 'true' : 'false'}
            aria-controls={listId}
            onClick={() => setAll((o) => !o)}
          >
            {all() ? ADVICE.fewer : ADVICE.more({ n: hidden() })}
          </button>
        </Show>
      </Show>
    </section>
  )
}
