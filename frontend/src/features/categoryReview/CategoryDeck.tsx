/**
 * Go through: the payees still open when it starts, one at a time, over the same picks as the list
 * behind it (review.ts). One tap files the payee and brings the next. Back undoes the last step,
 * Skip leaves the payee open, and Close keeps every pick made.
 *
 * Keys: a number takes an offer, the left arrow goes back, the right one skips, "/" finds.
 */
import { createMemo, createSignal, For, Show, untrack } from 'solid-js'
import { Portal } from 'solid-js/web'
import { formatNumber } from '../../../../shared/i18n/format'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { REVIEW } from './categoryReview.messages'
import styles from './CategoryReview.module.css'
import {
  createPicker,
  Glyph,
  offerOptions,
  OptionIcon,
  otherTypeLabel,
  PayeeRows,
  PickField,
  rawText,
  shutOnEscape,
} from './parts'
import { reasonText } from './reasonText'
import type { CategoryChoice } from '../../../../shared/filing/planFiling'
import type { PickOption } from './parts'
import type { CategoryReviewState, PickableCategory, ReviewPayee } from './review'

/** The button at the end: what the list behind it offers too. */
export interface DeckEnd {
  label: string
  disabled: boolean
  run: () => void
}

export function CategoryDeck(props: {
  review: CategoryReviewState
  categories: readonly PickableCategory[]
  end: DeckEnd
  onClose: () => void
}) {
  useSheetViewport(() => true, { overPages: true })
  const review = props.review
  // The payees as they stood when it opened, so one filed here does not move the count under it.
  const order = untrack(() => review.left().map((payee) => payee.key))
  const [at, setAt] = createSignal(0)
  let dialog!: HTMLDivElement
  let findField: HTMLInputElement | undefined

  const payeeAt = (step: number): ReviewPayee | null =>
    review.open().find((payee) => payee.key === order[step]) ?? null
  const payee = createMemo(() => payeeAt(at()))
  const skipped = () =>
    order.filter((_, step) => {
      const one = payeeAt(step)
      return one !== null && review.pickOf(one) === null
    }).length

  const go = (step: number) => {
    setAt(step)
    // The button pressed is gone with its payee: the dialog holds the focus for the keys.
    dialog.focus({ preventScroll: true })
    dialog.scrollTo?.({ top: 0 })
  }
  const pick = (choice: CategoryChoice) => {
    const one = payee()
    if (one) review.pick(one, choice)
    go(at() + 1)
  }
  const back = () => {
    if (at() === 0) return
    const last = payeeAt(at() - 1)
    // A skipped one has no pick to take back, and stays one the list's button may file.
    if (last && review.pickOf(last)) review.unpick(last)
    go(at() - 1)
  }

  const offers = (): PickOption[] => {
    const one = payee()
    return one ? offerOptions(one, props.categories) : []
  }

  const onEscape = shutOnEscape(() => {
    props.onClose()
  })
  const onKeyDown = (event: KeyboardEvent) => {
    onEscape(event)
    if (event.defaultPrevented) return
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat) return
    if ((event.target as Element).matches('input')) return
    const option = /^[1-9]$/.test(event.key) ? offers()[Number(event.key) - 1] : undefined
    if (option) pick(option.choice)
    else if (event.key === 'ArrowLeft') back()
    else if (event.key === 'ArrowRight' && payee()) go(at() + 1)
    else if (event.key === '/' && findField?.isConnected) findField.focus()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <Portal>
      <div class={styles.deckPage}>
        <div
          ref={(el) => {
            dialog = el
            dialogFocus(el, {
              first: () => el,
              onEscape: () => {
                props.onClose()
              },
            })
          }}
          class={styles.deck}
          role="dialog"
          aria-modal="true"
          aria-label={REVIEW.goThrough}
          tabindex="-1"
          data-test-id="category-deck"
          on:keydown={onKeyDown}
        >
          <div class={styles.deckTop}>
            <span class={styles.progress} aria-hidden="true">
              <span
                class={styles.progressDone}
                style={{ width: `${(Math.min(at(), order.length) / order.length) * 100}%` }}
              />
            </span>
            <span class={styles.step} data-test-id="category-deck-step" role="status">
              {REVIEW.step({
                n: formatNumber(Math.min(at() + 1, order.length)),
                total: formatNumber(order.length),
              })}
            </span>
            <button
              type="button"
              class={styles.iconBtn}
              aria-label={WORDS.close}
              data-test-id="category-deck-close"
              onClick={() => {
                props.onClose()
              }}
            >
              <Glyph name="close" size={18} />
            </button>
          </div>

          <Show
            when={payee()}
            keyed
            fallback={
              <div class={styles.deckEnd} data-test-id="category-deck-end">
                <h2 class={styles.deckName}>
                  {skipped() === 0
                    ? REVIEW.nothingLeft
                    : REVIEW.skipped(skipped(), { n: formatNumber(skipped()) })}
                </h2>
                <button
                  type="button"
                  class={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={props.end.disabled}
                  data-test-id="category-deck-import"
                  onClick={() => {
                    props.onClose()
                    props.end.run()
                  }}
                >
                  {props.end.label}
                </button>
                <div class={styles.deckNav}>
                  <button
                    type="button"
                    class={styles.btn}
                    data-test-id="category-deck-back"
                    onClick={back}
                  >
                    {REVIEW.back}
                  </button>
                  <button
                    type="button"
                    class={styles.btn}
                    data-test-id="category-deck-list"
                    onClick={() => {
                      props.onClose()
                    }}
                  >
                    {REVIEW.showList}
                  </button>
                </div>
              </div>
            }
          >
            {(one) => (
              <>
                <div>
                  <h2 class={styles.deckName} data-test-id="category-deck-payee">
                    {one.payee}
                  </h2>
                  <Show when={rawText(one)}>{(text) => <p class={styles.raw}>{text()}</p>}</Show>
                </div>
                <DeckCategories
                  payee={one}
                  categories={props.categories}
                  onPick={pick}
                  fieldRef={(el) => (findField = el)}
                />
                <div class={styles.deckNav}>
                  <button
                    type="button"
                    class={styles.btn}
                    disabled={at() === 0}
                    data-test-id="category-deck-back"
                    onClick={back}
                  >
                    {REVIEW.back}
                  </button>
                  <button
                    type="button"
                    class={styles.btn}
                    data-test-id="category-deck-skip"
                    onClick={() => {
                      go(at() + 1)
                    }}
                  >
                    {REVIEW.skip}
                  </button>
                </div>
              </>
            )}
          </Show>
        </div>
      </div>
    </Portal>
  )
}

/** The payee's rows, its offers with their reasons, then every other category. */
function DeckCategories(props: {
  payee: ReviewPayee
  categories: readonly PickableCategory[]
  onPick: (choice: CategoryChoice) => void
  fieldRef: (el: HTMLInputElement) => void
}) {
  const picker = createPicker(
    () => props.payee,
    () => props.categories
  )
  const reasonOf = (option: PickOption): string =>
    option.offer ? reasonText(option.offer.reason, props.payee.rows[0]!.description) : ''
  return (
    <>
      <PayeeRows payee={props.payee} most={4} />
      <Show when={picker.offers().length > 0}>
        <div class={styles.tiles}>
          <For each={picker.offers()}>
            {(option, index) => (
              <button
                type="button"
                class={styles.tile}
                classList={{ [styles.tileReady]: props.payee.ready && index() === 0 }}
                data-test-id="category-deck-offer"
                onClick={() => {
                  props.onPick(option.choice)
                }}
              >
                <OptionIcon option={option} size={20} />
                <span class={styles.tileName}>{option.label}</span>
                <span class={styles.tileWhy}>{reasonOf(option)}</span>
                <Show when={picker.text() === ''}>
                  <kbd class={styles.key} aria-hidden="true">
                    {index() + 1}
                  </kbd>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
      <PickField
        picker={picker}
        onPick={(choice) => {
          props.onPick(choice)
        }}
        fieldRef={(el) => {
          props.fieldRef(el)
        }}
      />
      <Show when={picker.rest().length > 0}>
        <div class={styles.grid}>
          <For each={picker.rest()}>
            {(option) => (
              <button
                type="button"
                class={styles.gridItem}
                data-test-id="category-deck-option"
                onClick={() => {
                  props.onPick(option.choice)
                }}
              >
                <OptionIcon option={option} size={20} />
                <span>{option.label}</span>
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={picker.canShowOthers()}>
        <button
          type="button"
          class={styles.linkBtn}
          data-test-id="category-deck-other-type"
          onClick={() => picker.showOthers()}
        >
          {otherTypeLabel(props.payee)}
          <Glyph name="chevron" size={14} />
        </button>
      </Show>
    </>
  )
}
