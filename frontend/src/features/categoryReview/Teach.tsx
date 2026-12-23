/**
 * Teaching the app on a review (shared/filing/teach.ts): the chip under a payee the person filed,
 * "Every “konoba”" or, for a payee whose earlier rows are all under another category, "Always
 * Health"; and the panel's Next time, one choice of Always, Ask me and the words of its text, with
 * Move from Other under a chosen word. Nothing is written until the import is: the import sends
 * what is chosen here.
 */
import { createUniqueId, For, Match, Show, Switch } from 'solid-js'
import { formatNumber } from '../../../../shared/i18n/format'
import Toggle from '../../components/Toggle'
import styles from './CategoryReview.module.css'
import { Glyph, plural } from './parts'
import { spelled } from './reasonText'
import { pickName } from './review'
import type { JSX } from 'solid-js'
import type { CategoryKey } from '../../../../shared/filing/history'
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

/** A category's name by the engine's key: `#12` from the profile, `=name` one the import makes. */
export function categoryName(key: CategoryKey, categories: readonly PickableCategory[]): string {
  if (key.startsWith('#')) {
    return categories.find((category) => category.id === Number(key.slice(1)))?.name ?? ''
  }
  const name = key.slice(1)
  return categories.find((category) => category.name.trim().toLowerCase() === name)?.name ?? name
}

/** The category a payee's rows go under now, by name. */
function currentName(
  review: CategoryReviewState,
  payee: ReviewPayee,
  categories: readonly PickableCategory[]
): string {
  const pick = review.pickOf(payee)
  if (pick) return pickName(pick, categories)
  return payee.filed?.category.name ?? ''
}

/** A pressed choice on a payee's line: what it says, and Undo. */
function Pressed(props: { label: JSX.Element; undo: string; testId: string; onUndo: () => void }) {
  return (
    <span class={styles.wordTaught} data-test-id={props.testId}>
      <span class={styles.wordNote}>
        <Glyph name="check" />
        {props.label}
      </span>
      <button
        type="button"
        class={styles.linkBtn}
        aria-label={props.undo}
        data-test-id={`${props.testId}-undo`}
        onClick={() => {
          props.onUndo()
        }}
      >
        Undo
      </button>
    </span>
  )
}

/** What a payee's line offers beside it: a chip, what was chosen, or where its word went. */
export function WordOffer(props: {
  review: CategoryReviewState
  payee: ReviewPayee
  categories: readonly PickableCategory[]
  announce: (text: string) => void
}) {
  const review = props.review
  const current = () => currentName(review, props.payee, props.categories)
  const chosen = () => review.choiceAt(props.payee)
  return (
    <Switch fallback={<EveryWord {...props} />}>
      <Match when={chosen()?.kind === 'always'}>
        <Pressed
          label={`Always ${current()}`}
          undo={`Undo always ${current()}`}
          testId="category-review-always-on"
          onUndo={() => {
            review.setAlways(props.payee, false)
            props.announce(`${props.payee.payee} not remembered`)
          }}
        />
      </Match>
      <Match when={chosen()?.kind === 'ask'}>
        <Pressed
          label="Ask me next time"
          undo={`Undo Ask me for ${props.payee.payee}`}
          testId="category-review-ask-on"
          onUndo={() => {
            review.setAsk(props.payee, false)
            props.announce(`${props.payee.payee} not remembered`)
          }}
        />
      </Match>
      <Match when={review.taughtOn(props.payee)}>
        {(one) => (
          <Pressed
            label={`${quoted(one().word, props.payee)} remembered`}
            undo={`Undo ${quoted(one().word, props.payee)}`}
            testId="category-review-remembered"
            onUndo={() => {
              review.untaught(props.payee)
              props.announce(`${quoted(one().word, props.payee)} not remembered`)
            }}
          />
        )}
      </Match>
      <Match when={review.replacedOn(props.payee)}>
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
      </Match>
      <Match when={review.alwaysOf(props.payee)}>
        {(was) => (
          <button
            type="button"
            class={styles.chip}
            data-test-id="category-review-always"
            onClick={() => {
              review.setAlways(props.payee, true)
              props.announce(`${props.payee.payee} remembered: always ${current()}`)
            }}
          >
            <Glyph name="plus" />
            Always {current()}
            <span class={styles.wordCount}>
              {plural(was().rows, 'row')} under {categoryName(was().category, props.categories)}
            </span>
          </button>
        )}
      </Match>
    </Switch>
  )
}

/** "Every “konoba”" with its earlier rows, on a payee those rows back. */
function EveryWord(props: {
  review: CategoryReviewState
  payee: ReviewPayee
  announce: (text: string) => void
}) {
  const review = props.review
  return (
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
              {counts().under} of {plural(counts().under + counts().elsewhere, 'earlier row')}
            </span>
          </button>
        )
      }}
    </Show>
  )
}

/** One choice of the panel's Next time: pressed, it is the payee's; pressed again, none is. */
function NextOption(props: {
  on: boolean
  name: JSX.Element
  count?: JSX.Element
  testId: string
  onPress: () => void
}) {
  return (
    <button
      type="button"
      class={styles.wordOption}
      classList={{ [styles.wordOptionOn]: props.on }}
      aria-pressed={props.on ? 'true' : 'false'}
      data-test-id={props.testId}
      onClick={() => {
        props.onPress()
      }}
    >
      {/* A slot of its own: every option's text starts at one edge, pressed or not. */}
      <span class={styles.optionCheck}>
        <Show when={props.on}>
          <Glyph name="check" />
        </Show>
      </span>
      <span class={styles.optionText}>
        <span class={styles.wordName}>{props.name}</span>
        <Show when={props.count}>
          <span class={styles.wordCount}>{props.count}</span>
        </Show>
      </span>
    </button>
  )
}

/**
 * The panel's Next time, for a payee the person or the app filed: one choice of Always (the
 * category it has now), Ask me, and the words of its text with their earlier rows under that
 * category and elsewhere, the one remembered already pressed. Each only where the import would
 * store it (review.ts). Move from the catch-all under a chosen word.
 */
export function NextTime(props: {
  review: CategoryReviewState
  payee: ReviewPayee
  categories: readonly PickableCategory[]
}) {
  const review = props.review
  const chosen = () => review.nextOf(props.payee)
  const words = () => review.wordsOf(props.payee)
  const current = () => currentName(review, props.payee, props.categories)
  const showAlways = () => review.offersAlways(props.payee) || chosen()?.kind === 'always'
  const showAsk = () => review.offersAsk(props.payee) || chosen()?.kind === 'ask'
  const earlier = () => {
    const was = review.changedFrom(props.payee)
    if (was)
      return `${plural(was.rows, 'row')} under ${categoryName(was.category, props.categories)}`
    const under = Object.values(review.earlierOf(props.payee))
    const rows = under.reduce((sum, count) => sum + count, 0)
    if (rows === 0) return undefined
    return under.length === 1
      ? plural(rows, 'earlier row')
      : `${plural(rows, 'earlier row')} in ${under.length} categories`
  }
  const move = () => review.moveOf(props.payee)
  const id = createUniqueId()
  return (
    <Show when={words().length > 0 || showAlways() || showAsk()}>
      <div
        class={styles.nextTime}
        role="group"
        aria-labelledby={`${id}-next`}
        data-test-id="category-next-time"
      >
        <span id={`${id}-next`} class={styles.label}>
          Next time
        </span>
        <div class={styles.words} aria-live="polite">
          <Show when={showAlways()}>
            <NextOption
              on={chosen()?.kind === 'always'}
              name={`Always ${current()}`}
              count={earlier()}
              testId="category-next-always"
              onPress={() => {
                review.setAlways(props.payee, review.choiceAt(props.payee)?.kind !== 'always')
              }}
            />
          </Show>
          <Show when={showAsk()}>
            <NextOption
              on={chosen()?.kind === 'ask'}
              name="Ask me"
              testId="category-next-ask"
              onPress={() => {
                review.setAsk(props.payee, review.choiceAt(props.payee)?.kind !== 'ask')
              }}
            />
          </Show>
          <For each={words()}>
            {(word) => {
              const counts = () => review.countsOf(props.payee, word)
              const on = () => {
                const now = chosen()
                return now?.kind === 'word' && now.word === word
              }
              return (
                <NextOption
                  on={on()}
                  name={`Every “${spelled(word, props.payee.rows[0]!.description)}”`}
                  count={`${plural(counts().under, 'earlier row')}, ${formatNumber(counts().elsewhere)} elsewhere`}
                  testId="category-next-word"
                  onPress={() => {
                    if (on()) review.untaught(props.payee)
                    else review.teach(props.payee, word)
                  }}
                />
              )
            }}
          </For>
        </div>
        <Show when={chosen()?.kind === 'word' && move().rows > 0}>
          <Toggle
            checked={() => review.taughtOn(props.payee)?.move ?? false}
            data-test-id="category-next-move"
            onChange={(on) => {
              review.setMove(props.payee, on)
            }}
          >
            Move {plural(move().rows, 'row')} from {catchAllNames(move().from)}
          </Toggle>
        </Show>
      </div>
    </Show>
  )
}
