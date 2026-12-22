/**
 * Teaching the app on a review (shared/filing/teach.ts): "Every “konoba”" under a payee the person
 * filed, and the panel's Next time: the words of the payee's text with their earlier rows, Move from
 * Other, and Ask me. Nothing is written until the import is: the import sends what is chosen here.
 */
import { createUniqueId, For, Show } from 'solid-js'
import Toggle from '../../components/Toggle'
import styles from './CategoryReview.module.css'
import { Glyph, plural } from './parts'
import { spelled } from './reasonText'
import { pickName } from './review'
import type { CategoryReviewState, PickableCategory, ReviewPayee } from './review'

const quoted = (word: string, payee: ReviewPayee) =>
  `“${spelled(word, payee.rows[0]!.description)}”`

/** The catch-all categories' names, as the person named them: "Other", "Other and Misc". */
export const catchAllNames = (held: readonly { name: string }[]): string => {
  const names = [...new Set(held.map(({ name }) => name))]
  return names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`
}

/** What a payee's word says beside it: what is offered, what was taught, or where it went. */
export function WordOffer(props: {
  review: CategoryReviewState
  payee: ReviewPayee
  categories: readonly PickableCategory[]
  announce: (text: string) => void
}) {
  const review = props.review
  const taught = () => review.taughtOn(props.payee)
  return (
    <Show
      when={taught()}
      fallback={
        <Show
          when={review.replacedOn(props.payee)}
          fallback={
            <Show when={review.offerOf(props.payee)}>
              {(word) => {
                const counts = () => review.countsOf(props.payee, word())
                return (
                  <button
                    type="button"
                    class={styles.chip}
                    data-test-id="category-review-every"
                    onClick={() => {
                      review.teach(props.payee, word())
                      const more = review.filedWith(word())
                      props.announce(
                        `${quoted(word(), props.payee)} remembered${more > 0 ? `. ${plural(more, 'more payee')} filed` : ''}`
                      )
                    }}
                  >
                    <Glyph name="plus" />
                    Every {quoted(word(), props.payee)}
                    <span class={styles.wordCount}>
                      {counts().under} of{' '}
                      {plural(counts().under + counts().elsewhere, 'earlier row')}
                    </span>
                  </button>
                )
              }}
            </Show>
          }
        >
          {(gone) => (
            <span class={styles.wordNote} data-test-id="category-review-word-moved">
              {quoted(gone().word, props.payee)} goes to{' '}
              {(() => {
                const pick = review.pickOf(gone().by)
                return pick ? pickName(pick, props.categories) : ''
              })()}{' '}
              with {gone().by.payee}
            </span>
          )}
        </Show>
      }
    >
      {(one) => (
        <span class={styles.wordTaught} data-test-id="category-review-remembered">
          <span class={styles.wordNote}>
            <Glyph name="check" />
            {quoted(one().word, props.payee)} remembered
          </span>
          <button
            type="button"
            class={styles.linkBtn}
            aria-label={`Undo ${quoted(one().word, props.payee)}`}
            data-test-id="category-review-word-undo"
            onClick={() => {
              review.untaught(props.payee)
              props.announce(`${quoted(one().word, props.payee)} not remembered`)
            }}
          >
            Undo
          </button>
        </span>
      )}
    </Show>
  )
}

/**
 * The panel's Next time, for a payee with a category: a word of its text to file by, each with its
 * earlier rows under that category and elsewhere; Move from the catch-all for the chosen word; and
 * Ask me, for a payee whose rows are under several categories.
 */
export function NextTime(props: { review: CategoryReviewState; payee: ReviewPayee }) {
  const review = props.review
  const words = () => review.wordsOf(props.payee)
  const chosen = () => review.taughtOn(props.payee)
  const held = () => {
    const word = chosen()?.word
    return word ? review.countsOf(props.payee, word).catchAll : []
  }
  const rowsHeld = () => held().reduce((sum, one) => sum + one.rows, 0)
  const id = createUniqueId()
  return (
    <Show
      when={
        review.categoryOf(props.payee) !== null && (words().length > 0 || review.mixed(props.payee))
      }
    >
      <div
        class={styles.nextTime}
        role="group"
        aria-labelledby={`${id}-next`}
        data-test-id="category-next-time"
      >
        <span id={`${id}-next`} class={styles.label}>
          Next time
        </span>
        <Show when={words().length > 0}>
          <div class={styles.words} aria-live="polite">
            <For each={words()}>
              {(word) => {
                const counts = () => review.countsOf(props.payee, word)
                const on = () => chosen()?.word === word
                return (
                  <button
                    type="button"
                    class={styles.wordOption}
                    classList={{ [styles.wordOptionOn]: on() }}
                    aria-pressed={on() ? 'true' : 'false'}
                    data-test-id="category-next-word"
                    onClick={() => {
                      if (on()) review.untaught(props.payee)
                      else review.teach(props.payee, word)
                    }}
                  >
                    <span class={styles.wordName}>
                      <Show when={on()}>
                        <Glyph name="check" />
                      </Show>
                      Every “{spelled(word, props.payee.rows[0]!.description)}”
                    </span>
                    <span class={styles.wordCount}>
                      {plural(counts().under, 'earlier row')},{' '}
                      {counts().elsewhere.toLocaleString('en-GB')} elsewhere
                    </span>
                  </button>
                )
              }}
            </For>
          </div>
        </Show>
        <Show when={chosen() && rowsHeld() > 0}>
          <Toggle
            checked={() => chosen()?.move ?? false}
            data-test-id="category-next-move"
            onChange={(on) => {
              review.setMove(props.payee, on)
            }}
          >
            Move {plural(rowsHeld(), 'row')} from {catchAllNames(held())}
          </Toggle>
        </Show>
        <Show when={review.mixed(props.payee)}>
          <Toggle
            checked={() => review.asks(props.payee)}
            data-test-id="category-next-ask"
            onChange={(on) => {
              review.setAsk(props.payee, on)
            }}
          >
            Ask me next time
          </Toggle>
        </Show>
      </div>
    </Show>
  )
}
