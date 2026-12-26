/**
 * Teaching the app on a review (shared/filing/teach.ts): the chip under a payee the person filed,
 * "Every “konoba”" or, for a payee whose earlier rows are all under another category, "Always
 * Health"; and the panel's Next time, one choice of Always, Ask me and the words of its text, with
 * Move from Other under a chosen word. Nothing is written until the import is: the import sends
 * what is chosen here.
 */
import { createUniqueId, For, Match, Show, Switch } from 'solid-js'
import { formatList, formatNumber } from '../../../../shared/i18n/format'
import Toggle from '../../components/Toggle'
import { REVIEW } from './categoryReview.messages'
import styles from './CategoryReview.module.css'
import { Glyph } from './parts'
import { spelled } from './reasonText'
import { pickName } from './review'
import type { JSX } from 'solid-js'
import type { CategoryKey } from '../../../../shared/filing/history'
import type { CategoryReviewState, PickableCategory, ReviewPayee } from './review'

/** The word as the payee's own text spells it. */
const asSpelled = (word: string, payee: ReviewPayee) => spelled(word, payee.rows[0]!.description)

/** The catch-all categories' names, as the person named them: "Other", "Other and Misc". */
export const catchAllNames = (held: readonly { name: string }[]): string => {
  return formatList([...new Set(held.map(({ name }) => name))])
}

/** A category's name by the engine's key: `#12` from the profile, `=name` one the import makes. */
export function categoryName(key: CategoryKey, categories: readonly PickableCategory[]): string {
  if (key.startsWith('#')) {
    return categories.find((category) => category.id === Number(key.slice(1)))?.name ?? ''
  }
  const name = key.slice(1)
  return categories.find((category) => category.name.trim().toLowerCase() === name)?.name ?? name
}

/** How many earlier rows a payee has under its category of before: "12 rows under Other". */
const rowsUnder = (
  was: { rows: number; category: CategoryKey },
  categories: readonly PickableCategory[]
): string =>
  REVIEW.rowsUnder(was.rows, {
    n: formatNumber(was.rows),
    category: categoryName(was.category, categories),
  })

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
        {REVIEW.undo}
      </button>
    </span>
  )
}

/** What a payee's line offers beside it: a chip, what was chosen, or where its word went. */
export function WordOffer(props: {
  review: CategoryReviewState
  payee: ReviewPayee
  categories: readonly PickableCategory[]
  announce: (says: () => string) => void
}) {
  const review = props.review
  const current = () => currentName(review, props.payee, props.categories)
  const chosen = () => review.choiceAt(props.payee)
  const forgotten = () => {
    const { payee } = props.payee
    props.announce(() => REVIEW.saidForgotten({ payee }))
  }
  return (
    <Switch fallback={<EveryWord {...props} />}>
      <Match when={chosen()?.kind === 'always'}>
        <Pressed
          label={REVIEW.always({ category: current() })}
          undo={REVIEW.undoAlways({ category: current() })}
          testId="category-review-always-on"
          onUndo={() => {
            review.setAlways(props.payee, false)
            forgotten()
          }}
        />
      </Match>
      <Match when={chosen()?.kind === 'ask'}>
        <Pressed
          label={REVIEW.askNextTime}
          undo={REVIEW.undoAsk({ payee: props.payee.payee })}
          testId="category-review-ask-on"
          onUndo={() => {
            review.setAsk(props.payee, false)
            forgotten()
          }}
        />
      </Match>
      <Match when={review.taughtOn(props.payee)}>
        {(one) => (
          <Pressed
            label={REVIEW.remembered({ word: asSpelled(one().word, props.payee) })}
            undo={REVIEW.undoWord({ word: asSpelled(one().word, props.payee) })}
            testId="category-review-remembered"
            onUndo={() => {
              const word = asSpelled(one().word, props.payee)
              review.untaught(props.payee)
              props.announce(() => REVIEW.saidWordForgotten({ word }))
            }}
          />
        )}
      </Match>
      <Match when={review.replacedOn(props.payee)}>
        {(gone) => (
          <span class={styles.wordNote} data-test-id="category-review-word-moved">
            {(() => {
              const { word, by } = gone()
              const pick = review.pickOf(by)
              return REVIEW.wordMoved({
                word: asSpelled(word, props.payee),
                category: pick ? pickName(pick, props.categories) : '',
                payee: by.payee,
              })
            })()}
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
              const said = { payee: props.payee.payee, category: current() }
              props.announce(() => REVIEW.saidAlways(said))
            }}
          >
            <Glyph name="plus" />
            {REVIEW.always({ category: current() })}
            <span class={styles.wordCount}>{rowsUnder(was(), props.categories)}</span>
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
  announce: (says: () => string) => void
}) {
  const review = props.review
  return (
    <Show when={review.offerOf(props.payee)}>
      {(word) => {
        const counts = () => review.countsOf(props.payee, word())
        const all = () => counts().under + counts().elsewhere
        return (
          <button
            type="button"
            class={styles.chip}
            data-test-id="category-review-every"
            onClick={() => {
              const said = asSpelled(word(), props.payee)
              review.teach(props.payee, word())
              const more = review.filedWith(word())
              props.announce(() =>
                more > 0
                  ? REVIEW.saidWordFiled(more, { word: said, n: formatNumber(more) })
                  : REVIEW.remembered({ word: said })
              )
            }}
          >
            <Glyph name="plus" />
            {REVIEW.every({ word: asSpelled(word(), props.payee) })}
            <span class={styles.wordCount}>
              {REVIEW.someEarlierRows(all(), {
                some: formatNumber(counts().under),
                n: formatNumber(all()),
              })}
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
    if (was) return rowsUnder(was, props.categories)
    const under = Object.values(review.earlierOf(props.payee))
    const all = under.reduce((sum, count) => sum + count, 0)
    if (all === 0) return undefined
    const rows = REVIEW.earlierRows(all, { n: formatNumber(all) })
    return under.length === 1 ? rows : REVIEW.earlierIn(under.length, { rows })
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
          {REVIEW.nextTime}
        </span>
        <div class={styles.words} aria-live="polite">
          <Show when={showAlways()}>
            <NextOption
              on={chosen()?.kind === 'always'}
              name={REVIEW.always({ category: current() })}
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
              name={REVIEW.askMe}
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
                  name={REVIEW.every({ word: asSpelled(word, props.payee) })}
                  count={REVIEW.elsewhere(counts().under, {
                    n: formatNumber(counts().under),
                    elsewhere: formatNumber(counts().elsewhere),
                  })}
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
            {REVIEW.move(move().rows, {
              n: formatNumber(move().rows),
              categories: catchAllNames(move().from),
            })}
          </Toggle>
        </Show>
      </div>
    </Show>
  )
}
