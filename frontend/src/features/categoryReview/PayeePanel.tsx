/**
 * One payee, opened from the list: the bank's text, its rows, and every category to pick from, the
 * offers first. Beside the list where there is room, a sheet from the bottom where there is not.
 */
import { createUniqueId, For, Show, untrack } from 'solid-js'
import { WORDS } from '../../core/words.messages'
import { REVIEW } from './categoryReview.messages'
import styles from './CategoryReview.module.css'
import {
  createPicker,
  Glyph,
  OptionIcon,
  otherOptions,
  otherTypeLabel,
  PayeeRows,
  PickField,
  rawText,
} from './parts'
import { keyOfCategory } from './review'
import { NextTime } from './Teach'
import type { CategoryChoice } from '../../../../shared/filing/planFiling'
import type { PickOption } from './parts'
import type { CategoryReviewState, PickableCategory, ReviewPayee } from './review'

export function PayeePanel(props: {
  payee: ReviewPayee
  /** The review it belongs to, for Next time: left out, the panel only picks. */
  review?: CategoryReviewState
  categories: readonly PickableCategory[]
  pick: CategoryChoice | null
  onPick: (choice: CategoryChoice) => void
  /** Left out beside the list, where the panel stays. */
  onClose?: () => void
  /** The field that finds a category, for the "/" key. */
  findRef?: (el: HTMLInputElement) => void
}) {
  const id = createUniqueId()
  const picker = createPicker(
    () => props.payee,
    () => props.categories
  )
  /** What the rows go under now: the person's pick, or what the app files them under. */
  const isCurrent = (option: PickOption) => {
    const pick = props.pick
    if (!pick) {
      return props.payee.filed !== null && option.key === keyOfCategory(props.payee.filed.category)
    }
    if ('none' in pick) return false
    return option.key === keyOfCategory('id' in pick ? { id: pick.id, name: '' } : pick)
  }
  // One under the other type's categories has to show from the start.
  untrack(() => {
    if (otherOptions(props.payee, props.categories).others.some(isCurrent)) picker.showOthers()
  })
  const choose = (choice: CategoryChoice) => {
    picker.setText('')
    props.onPick(choice)
  }

  return (
    <>
      <div class={styles.panelHead}>
        <div class={styles.identity}>
          <h3 id={`${id}-name`} class={styles.panelName}>
            {props.payee.payee}
          </h3>
          <Show when={rawText(props.payee)}>{(text) => <p class={styles.raw}>{text()}</p>}</Show>
        </div>
        <Show when={props.onClose}>
          <button
            type="button"
            class={styles.iconBtn}
            aria-label={WORDS.close}
            data-test-id="category-panel-close"
            onClick={() => props.onClose?.()}
          >
            <Glyph name="close" size={18} />
          </button>
        </Show>
      </div>
      <div class={styles.panelBody}>
        <PayeeRows payee={props.payee} />
        <PickField picker={picker} onPick={choose} fieldRef={(el) => props.findRef?.(el)} />
        <div
          class={styles.chips}
          role="group"
          aria-label={REVIEW.categoryFor({ payee: props.payee.payee })}
        >
          <For each={[...picker.offers(), ...picker.rest()]}>
            {(option) => (
              <button
                type="button"
                class={styles.chip}
                classList={{ [styles.chipOn]: isCurrent(option) }}
                aria-pressed={isCurrent(option) ? 'true' : 'false'}
                data-test-id="category-panel-option"
                onClick={() => {
                  choose(option.choice)
                }}
              >
                <OptionIcon option={option} />
                {option.label}
              </button>
            )}
          </For>
          <Show
            when={picker.text().trim() === '' && (props.payee.filed !== null || props.payee.ready)}
          >
            <button
              type="button"
              class={`${styles.chip} ${styles.chipMore}`}
              data-test-id="category-panel-none"
              onClick={() => {
                choose({ none: true })
              }}
            >
              <Glyph name="none" />
              {REVIEW.noCategory}
            </button>
          </Show>
          <Show when={picker.canShowOthers()}>
            <button
              type="button"
              class={`${styles.chip} ${styles.chipMore}`}
              aria-expanded="false"
              data-test-id="category-panel-other-type"
              onClick={() => picker.showOthers()}
            >
              {otherTypeLabel(props.payee)}
              <Glyph name="chevron" size={14} />
            </button>
          </Show>
        </div>
        <Show when={props.review}>
          {(review) => (
            <NextTime review={review()} payee={props.payee} categories={props.categories} />
          )}
        </Show>
      </div>
    </>
  )
}
