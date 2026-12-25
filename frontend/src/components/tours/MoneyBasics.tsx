/**
 * The money basics in Tours: six guides, each a picture, what it says in a sentence and the page to see it
 * on. One has a text of its own, how the seven circles work, which opens in their place.
 */
import { createEffect, For, Show } from 'solid-js'
import { CIRCLE_NAMES } from '../../../../shared/guidance/circles'
import styles from './MoneyBasics.module.css'
import { ArrowRightIcon, MoneyBasicsDiagram } from './TourArt'
import { MONEY_BASICS_GUIDES } from './tourPathData'
import { TOURS } from './tours.messages'
import type { MoneyBasicsGuide, MoneyGuideId } from './tourPathData'

const CIRCLES = [1, 2, 3, 4, 5, 6, 7] as const
const IDEAS = ['cushions', 'debt', 'pension', 'yearly'] as const

export interface MoneyBasicsProps {
  /** On a phone each guide is a row with a small picture, without words in it. */
  compact: boolean
  /** The guide a link led here for. */
  marked: MoneyGuideId | null
  /** The text on the seven circles is open. */
  reading: boolean
  onRead: () => void
  onBack: () => void
  onOpen: (guide: MoneyBasicsGuide) => void
}

export default function MoneyBasics(props: MoneyBasicsProps) {
  let readButton: HTMLButtonElement | undefined
  let backButton: HTMLButtonElement | undefined

  const Guide = (at: { guide: MoneyBasicsGuide }) => {
    let row: HTMLElement | undefined
    // The link that led here is gone with the path: the keyboard goes on from the guide it named.
    createEffect(() => {
      if (props.marked !== at.guide.id) return
      row?.focus({ preventScroll: true })
      row?.scrollIntoView?.({ block: 'nearest' })
    })
    return (
      <article
        ref={row}
        class={styles.guide}
        classList={{ [styles.marked]: props.marked === at.guide.id }}
        tabIndex={-1}
        aria-labelledby={`money-guide-name-${at.guide.id}`}
        data-test-id={`money-guide-${at.guide.id}`}
      >
        <div class={styles.picture}>
          <MoneyBasicsDiagram id={at.guide.id} compact={props.compact} />
        </div>
        <div class={styles.words}>
          <h3 id={`money-guide-name-${at.guide.id}`} class={styles.name}>
            {TOURS.guideTitle(at.guide.id)}
          </h3>
          <p class={styles.text}>{TOURS.guideText(at.guide.id)}</p>
          <div class={styles.links}>
            <Show when={at.guide.id === 'seven-circles'}>
              <button
                ref={readButton}
                type="button"
                class={styles.link}
                data-test-id="money-guide-read-seven-circles"
                onClick={() => {
                  props.onRead()
                  backButton?.focus({ preventScroll: true })
                }}
              >
                {TOURS.readGuide}
              </button>
            </Show>
            <button
              type="button"
              class={styles.link}
              data-test-id={`money-guide-open-${at.guide.id}`}
              onClick={() => {
                props.onOpen(at.guide)
              }}
            >
              {TOURS.guideOpens(at.guide.id)}
              <ArrowRightIcon />
            </button>
          </div>
        </div>
      </article>
    )
  }

  return (
    <Show
      when={props.reading}
      fallback={
        <div class={styles.guides} classList={{ [styles.rows]: props.compact }}>
          <For each={MONEY_BASICS_GUIDES}>{(guide) => <Guide guide={guide} />}</For>
        </div>
      }
    >
      <div class={styles.reading} data-test-id="money-guide-detail-seven-circles">
        <button
          ref={backButton}
          type="button"
          class={styles.back}
          data-test-id="money-guide-back"
          onClick={() => {
            props.onBack()
            readButton?.focus({ preventScroll: true })
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M10 3.5 5.5 8l4.5 4.5" />
          </svg>
          {TOURS.back}
        </button>
        <h3 class={styles.heading}>{TOURS.circlesTitle}</h3>
        <p class={styles.lead}>{TOURS.circlesLead}</p>

        <h4 class={styles.part}>{TOURS.circlesInOrder}</h4>
        <ol class={styles.list}>
          <For each={CIRCLES}>
            {(circle) => (
              <li class={styles.item}>
                <span class={styles.number} aria-hidden="true">
                  {circle}
                </span>
                <div>
                  <span class={styles.itemName}>{CIRCLE_NAMES[circle]}</span>
                  <p class={styles.itemText}>{TOURS.circle(`${circle}`)}</p>
                </div>
              </li>
            )}
          </For>
        </ol>

        <h4 class={styles.part}>{TOURS.ideas}</h4>
        <div class={styles.list}>
          <For each={IDEAS}>
            {(idea) => (
              <div class={styles.item}>
                <div>
                  <h5 class={styles.itemName}>{TOURS.ideaTitle(idea)}</h5>
                  <p class={styles.itemText}>{TOURS.idea(idea)}</p>
                </div>
              </div>
            )}
          </For>
        </div>
      </div>
    </Show>
  )
}
