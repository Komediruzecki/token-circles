/**
 * The payees whose rows came without a category, and the ones the app filed by itself, folded.
 * First the payees with a likely category, a few at a time: each with its category beside it, and
 * under them the button that files those and no others. Then the rest, where one tap on an offer
 * files a payee's rows. A payee opens to its rows and every category: beside the list where there
 * is room, in a sheet where there is not. "Go through" asks about the same payees one at a time
 * (CategoryDeck.tsx).
 *
 * Nothing here holds up the import: a payee left open comes in without a category.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { Portal } from 'solid-js/web'
import { formatDate } from '../../../../shared/dateFormat'
import { formatNumber } from '../../../../shared/i18n/format'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import { CategoryDeck } from './CategoryDeck'
import { REVIEW } from './categoryReview.messages'
import styles from './CategoryReview.module.css'
import {
  Glyph,
  iconOf,
  offerOptions,
  OptionIcon,
  optionOf,
  rawText,
  rowCount,
  shutOnEscape,
  totalText,
} from './parts'
import { PayeePanel } from './PayeePanel'
import { reasonText, spelled } from './reasonText'
import { pickName } from './review'
import { WordOffer } from './Teach'
import type { JSX } from 'solid-js'
import type { CategoryChoice, ImportFiling } from '../../../../shared/filing/planFiling'
import type { DeckEnd } from './CategoryDeck'
import type { PickOption } from './parts'
import type { CategoryReviewState, PickableCategory, ReviewPayee } from './review'

/** The list is long only on a first import: this many payees, then a button for as many more. */
const PAGE = 20

/** The list and the panel fit side by side from this width on. */
const WIDE = 880

interface CategoryReviewProps {
  review: CategoryReviewState
  categories: readonly PickableCategory[]
  /** Shortcuts for a payee with no offer: the categories most payees are under. */
  usual: ImportFiling['usual']
  /** There are no earlier rows to learn from: everything is still to be sorted, and nothing failed. */
  first: boolean
  /** The import, once there is nothing left to sort. */
  end: DeckEnd
}

const rowsText = (payees: readonly ReviewPayee[]): string => {
  const rows = rowCount(payees)
  return REVIEW.rows(rows, { n: formatNumber(rows) })
}

const payeesAndRows = (payees: readonly ReviewPayee[]): string =>
  REVIEW.payeesAndRows({
    payees: REVIEW.payees(payees.length, { n: formatNumber(payees.length) }),
    rows: rowsText(payees),
  })

/** Nothing at all while every row has its category from the file. */
export function CategoryReview(props: CategoryReviewProps) {
  return (
    <Show when={props.review.open().length + props.review.filed().length > 0}>
      <ReviewSection {...props} />
    </Show>
  )
}

function ReviewSection(props: CategoryReviewProps) {
  const id = createUniqueId()
  const review = props.review
  const [wide, setWide] = createSignal(false)
  const [selected, setSelected] = createSignal<string | null>(null)
  const [sheet, setSheet] = createSignal(false)
  const [deck, setDeck] = createSignal(false)
  const [filedOpen, setFiledOpen] = createSignal(false)
  const [most, setMost] = createSignal(PAGE)
  /** What teaching a word did, said once to a screen reader. */
  const [said, setSaid] = createSignal<() => string>(() => '')
  const announce = (says: () => string) => setSaid(() => says)
  let section!: HTMLElement
  let findField: HTMLInputElement | undefined
  const rowButtons = new Map<string, HTMLButtonElement>()

  onMount(() => {
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWide(entry.contentRect.width >= WIDE)
    })
    observer.observe(section)
    onCleanup(() => {
      observer.disconnect()
    })
  })

  const left = () => review.left()
  const everyPayee = () => [...review.open(), ...review.filed()]
  /** The open payees the list shows, in its order. */
  const listed = createMemo(() => [...review.shown(), ...review.others().slice(0, most())])
  const byKey = (key: string | null) => everyPayee().find((payee) => payee.key === key) ?? null
  /** The payee the panel shows: the one opened, or the first still open where it stands beside. */
  const shown = createMemo(
    () =>
      byKey(selected()) ??
      (wide() ? (listed().find((payee) => review.pickOf(payee) === null) ?? null) : null)
  )
  createEffect(
    on(wide, (now) => {
      if (now) setSheet(false)
    })
  )
  /** What a tap on the payee's own line offers: the app's offers, or the usual categories. */
  const optionsOf = (payee: ReviewPayee): PickOption[] => {
    const offers = offerOptions(payee, props.categories)
    return payee.offers.length > 0
      ? offers
      : [
          ...offers,
          ...props.usual[payee.type].map((category) => optionOf(category, props.categories)),
        ]
  }

  const show = (payee: ReviewPayee) => {
    setSelected(payee.key)
    if (!wide()) setSheet(true)
  }
  const focusRow = (payee: ReviewPayee) => {
    rowButtons.get(payee.key)?.focus({ preventScroll: true })
  }
  const pick = (payee: ReviewPayee, choice: CategoryChoice) => {
    const inList = !sheet() && section.contains(document.activeElement)
    review.pick(payee, choice)
    setSheet(false)
    // The button pressed goes with the offers: the payee's own line holds the focus instead.
    if (inList) focusRow(payee)
  }
  const pickGroup = () => {
    const last = review.group().at(-1)
    review.pickGroup()
    if (last) focusRow(last)
  }

  /** Beside the panel, the keys: arrows move, a number takes an offer, "/" finds, U undoes. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (!wide() || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
    if ((event.target as Element).matches('input, textarea, select')) return
    const payee = shown()
    if (!payee) return
    const done = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    const goTo = (next: ReviewPayee) => {
      setSelected(next.key)
      rowButtons.get(next.key)?.focus()
    }
    const rows = listed()
    const at = rows.findIndex((one) => one.key === payee.key)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = rows[Math.min(rows.length - 1, Math.max(0, at + step))]
      if (!next) return
      done()
      goTo(next)
    } else if (/^[1-9]$/.test(event.key)) {
      const option = optionsOf(payee)[Number(event.key) - 1]
      if (!option || at < 0) return
      done()
      pick(payee, option.choice)
      const open = (one: ReviewPayee) => review.pickOf(one) === null
      const next =
        listed()
          .slice(at + 1)
          .find(open) ?? listed().find(open)
      if (next) goTo(next)
    } else if (event.key === '/') {
      if (!findField?.isConnected) return
      done()
      findField.focus()
    } else if (event.key.toLowerCase() === 'u' && review.pickOf(payee) !== null) {
      done()
      review.unpick(payee)
    }
  }

  const title = () =>
    left().length === 0
      ? REVIEW.nothingLeft
      : props.first
        ? REVIEW.toSort(left().length, { n: formatNumber(left().length) })
        : REVIEW.needsCategory
  const count = () => {
    return props.first ? rowsText(left()) : payeesAndRows(left())
  }

  /** A payee in the open list: its offers, or what was picked for it. */
  const openRow = (payee: ReviewPayee, inGroup: () => boolean) => {
    const common = {
      payee,
      rowRef: (el: HTMLButtonElement) => rowButtons.set(payee.key, el),
      onOpen: () => {
        show(payee)
      },
    }
    const isSelected = () => wide() && shown()?.key === payee.key
    return (
      <Show
        when={review.pickOf(payee)}
        fallback={
          <Show
            when={inGroup()}
            fallback={
              <OpenPayee
                {...common}
                options={optionsOf(payee)}
                selected={isSelected()}
                onPick={(choice) => {
                  pick(payee, choice)
                }}
              />
            }
          >
            <LikelyPayee {...common} categories={props.categories} selected={isSelected()} />
          </Show>
        }
      >
        {(choice) => (
          <DonePayee
            {...common}
            option={pickedOption(choice(), props.categories)}
            byWord={review.filedByWord(payee)}
            selected={isSelected()}
            word={
              <WordOffer
                review={review}
                payee={payee}
                categories={props.categories}
                announce={announce}
              />
            }
            onUndo={() => {
              review.unpick(payee)
              // The button pressed is gone: the payee's own line holds the focus instead.
              focusRow(payee)
            }}
          />
        )}
      </Show>
    )
  }

  return (
    <section
      ref={section}
      class={styles.review}
      aria-label={REVIEW.categories}
      data-test-id="category-review"
      on:keydown={onKeyDown}
    >
      <span
        class={styles.srOnly}
        role="status"
        aria-live="polite"
        data-test-id="category-review-said"
      >
        {said()()}
      </span>
      <div class={styles.columns} classList={{ [styles.wide]: wide() && shown() !== null }}>
        <div class={styles.stack}>
          <Show when={review.open().length > 0}>
            <div class={styles.card} data-test-id="category-review-open">
              <div class={styles.head}>
                <div class={styles.headText}>
                  <InfoTipRow>
                    <h2 class={styles.title} data-test-id="category-review-title">
                      {title()}
                    </h2>
                    <InfoTip
                      overhang
                      label={REVIEW.about}
                      testId="category-review-info"
                      text={REVIEW.info}
                    />
                  </InfoTipRow>
                  <Show when={left().length > 0}>
                    <span class={styles.meta} data-test-id="category-review-count">
                      {count()}
                    </span>
                  </Show>
                </div>
                <Show
                  when={left().length > 0}
                  fallback={
                    <button
                      type="button"
                      class={`${styles.btn} ${styles.btnPrimary}`}
                      disabled={props.end.disabled}
                      data-test-id="category-review-import"
                      onClick={() => {
                        props.end.run()
                      }}
                    >
                      {props.end.label}
                    </button>
                  }
                >
                  <Show when={left().length > 1}>
                    <button
                      type="button"
                      class={styles.btn}
                      data-test-id="category-review-go-through"
                      onClick={() => setDeck(true)}
                    >
                      {REVIEW.goThroughN({ n: formatNumber(left().length) })}
                    </button>
                  </Show>
                </Show>
              </div>
              <ul>
                <For each={review.shown()}>
                  {(payee) => (
                    <>
                      {openRow(payee, () => review.group().includes(payee))}
                      <Show when={review.group().at(-1) === payee}>
                        <li class={styles.press}>
                          <button
                            type="button"
                            class={`${styles.btn} ${styles.btnTint}`}
                            data-test-id="category-review-file-group"
                            onClick={pickGroup}
                          >
                            <Glyph name="check" />
                            {REVIEW.filePayees(review.group().length, {
                              n: formatNumber(review.group().length),
                            })}
                          </button>
                          <Show when={review.hidden() > 0}>
                            <span class={styles.meta}>
                              {REVIEW.thenMore({ n: formatNumber(review.hidden()) })}
                            </span>
                          </Show>
                        </li>
                      </Show>
                      <Show when={review.pressAt(payee)}>
                        {(press) => (
                          <li class={styles.press}>
                            <span class={styles.meta} role="status">
                              {REVIEW.filedTogether(press().count, {
                                n: formatNumber(press().count),
                              })}
                            </span>
                            <button
                              type="button"
                              class={styles.linkBtn}
                              aria-label={REVIEW.undoPayees(press().count, {
                                n: formatNumber(press().count),
                              })}
                              data-test-id="category-review-undo-group"
                              onClick={() => {
                                press().undo()
                                focusRow(payee)
                              }}
                            >
                              {REVIEW.undoAll}
                            </button>
                          </li>
                        )}
                      </Show>
                    </>
                  )}
                </For>
                <For each={review.others().slice(0, most())}>
                  {(payee) => openRow(payee, () => false)}
                </For>
              </ul>
              <Show when={review.others().length > most()}>
                <button
                  type="button"
                  class={`${styles.linkBtn} ${styles.showMore}`}
                  data-test-id="category-review-more"
                  onClick={() => setMost(most() + PAGE)}
                >
                  {REVIEW.showMore({ n: Math.min(PAGE, review.others().length - most()) })}
                </button>
              </Show>
            </div>
          </Show>

          <Show when={review.filed().length > 0}>
            <div class={styles.card} data-test-id="category-review-filed">
              <button
                type="button"
                class={styles.fold}
                aria-expanded={filedOpen() ? 'true' : 'false'}
                aria-controls={`${id}-filed`}
                data-test-id="category-review-filed-toggle"
                onClick={() => setFiledOpen(!filedOpen())}
              >
                <span class={styles.headText}>
                  <span class={styles.title}>{REVIEW.filed}</span>
                  <span class={styles.meta}>{payeesAndRows(review.filed())}</span>
                </span>
                <Glyph name="chevron" size={18} class={filedOpen() ? styles.up : undefined} />
              </button>
              <ul id={`${id}-filed`} hidden={!filedOpen()}>
                <Show when={filedOpen()}>
                  <For each={review.filed()}>
                    {(payee) => (
                      <FiledPayee
                        payee={payee}
                        word={
                          <WordOffer
                            review={review}
                            payee={payee}
                            categories={props.categories}
                            announce={announce}
                          />
                        }
                        option={(() => {
                          const choice = review.pickOf(payee)
                          return choice
                            ? pickedOption(choice, props.categories)
                            : optionOf(payee.filed!.category, props.categories)
                        })()}
                        onOpen={() => {
                          show(payee)
                        }}
                      />
                    )}
                  </For>
                </Show>
              </ul>
            </div>
          </Show>
        </div>

        <Show when={wide() ? shown() : null} keyed>
          {(payee) => (
            <aside class={styles.pane} aria-label={payee.payee} data-test-id="category-panel">
              <PayeePanel
                payee={payee}
                review={review}
                categories={props.categories}
                pick={review.pickOf(payee)}
                findRef={(el) => (findField = el)}
                onPick={(choice) => {
                  // Stays on the payee just filed: another tap there changes it.
                  setSelected(payee.key)
                  pick(payee, choice)
                }}
              />
            </aside>
          )}
        </Show>
      </div>

      <Show when={sheet() && !wide() ? byKey(selected()) : null} keyed>
        {(payee) => (
          <PayeeSheet label={payee.payee} onClose={() => setSheet(false)}>
            <PayeePanel
              payee={payee}
              review={review}
              categories={props.categories}
              pick={review.pickOf(payee)}
              onPick={(choice) => {
                pick(payee, choice)
              }}
              onClose={() => setSheet(false)}
            />
          </PayeeSheet>
        )}
      </Show>

      <Show when={deck()}>
        <CategoryDeck
          review={review}
          categories={props.categories}
          end={props.end}
          onClose={() => setDeck(false)}
        />
      </Show>
    </section>
  )
}

/** A pick as the list shows it. */
const pickedOption = (
  choice: CategoryChoice,
  categories: readonly PickableCategory[]
): Pick<PickOption, 'name' | 'icon'> => {
  const name = pickName(choice, categories)
  if ('none' in choice) return { name, icon: null }
  return { name, icon: iconOf('id' in choice ? { id: choice.id, name } : choice, categories) }
}

interface PayeeRowProps {
  payee: ReviewPayee
  selected: boolean
  rowRef: (el: HTMLButtonElement) => void
  onOpen: () => void
}

/** What helps to place a payee: how many rows, and why it is offered what it is offered. */
const whyOf = (payee: ReviewPayee): string => {
  const first = payee.rows[0]!
  const reason = payee.offers[0]?.reason
  const parts = [payee.rows.length > 1 ? rowsText([payee]) : '']
  if (payee.given) parts.push(REVIEW.onTheSheet({ name: payee.given }))
  if (reason) parts.push(reasonText(reason, first.description))
  else {
    // Nothing is known of it: when it was, and the bank's own text, are what a person knows it by.
    if (payee.rows.length === 1) parts.push(formatDate(first.date))
    parts.push(rawText(payee))
  }
  return parts.filter(Boolean).join(' · ')
}

function PayeeLine(props: PayeeRowProps) {
  return (
    <button
      ref={(el) => {
        props.rowRef(el)
      }}
      type="button"
      class={styles.payeeLine}
      onClick={() => {
        props.onOpen()
      }}
    >
      <span class={styles.name}>{props.payee.payee}</span>
      <span class={styles.money}>{totalText(props.payee)}</span>
      <span class={styles.why}>{whyOf(props.payee)}</span>
    </button>
  )
}

/** One of the payees the button under them files: its category in view, and a tap changes it. */
function LikelyPayee(props: PayeeRowProps & { categories: readonly PickableCategory[] }) {
  const option = () => optionOf(props.payee.offers[0]!.category, props.categories)
  return (
    <li
      class={`${styles.payee} ${styles.likely}`}
      classList={{ [styles.selected]: props.selected }}
      data-test-id="category-review-likely"
    >
      <PayeeLine {...props} />
      <button
        type="button"
        class={`${styles.chip} ${styles.chipOn}`}
        aria-label={REVIEW.change({ category: option().name, payee: props.payee.payee })}
        data-test-id="category-review-change"
        onClick={() => {
          props.onOpen()
        }}
      >
        <OptionIcon option={option()} />
        {option().name}
        <Glyph name="chevron" size={14} />
      </button>
    </li>
  )
}

function OpenPayee(
  props: PayeeRowProps & {
    options: readonly PickOption[]
    onPick: (choice: CategoryChoice) => void
  }
) {
  const some = () => props.options.length > 0
  return (
    <li
      class={styles.payee}
      classList={{ [styles.selected]: props.selected }}
      data-test-id="category-review-payee"
    >
      <PayeeLine {...props} />
      <div
        class={styles.chips}
        role="group"
        aria-label={REVIEW.categoryFor({ payee: props.payee.payee })}
      >
        <For each={props.options}>
          {(option, at) => (
            <button
              type="button"
              class={styles.chip}
              classList={{ [styles.chipOn]: props.payee.ready && at() === 0 }}
              data-test-id="category-review-offer"
              onClick={() => {
                props.onPick(option.choice)
              }}
            >
              <Show when={props.selected && at() < 9}>
                <kbd class={styles.key} aria-hidden="true">
                  {at() + 1}
                </kbd>
              </Show>
              <OptionIcon option={option} />
              {option.label}
            </button>
          )}
        </For>
        <button
          type="button"
          class={styles.chip}
          classList={{ [styles.chipMore]: some() }}
          data-test-id="category-review-all"
          aria-label={
            some()
              ? REVIEW.anotherFor({ payee: props.payee.payee })
              : REVIEW.chooseFor({ payee: props.payee.payee })
          }
          onClick={() => {
            props.onOpen()
          }}
        >
          <Glyph name="grid" />
          {some() ? REVIEW.another : REVIEW.choose}
        </button>
      </div>
    </li>
  )
}

function DonePayee(
  props: PayeeRowProps & {
    option: Pick<PickOption, 'name' | 'icon'>
    /** The word the person taught on another payee that filed this one; null for their pick. */
    byWord: string | null
    /** "Every “konoba”" and what became of it. */
    word: JSX.Element
    onUndo: () => void
  }
) {
  return (
    <li
      class={`${styles.payee} ${styles.done}`}
      classList={{ [styles.selected]: props.selected }}
      data-test-id="category-review-done"
    >
      <Glyph name="check" size={20} class={styles.ok} />
      <button
        ref={(el) => {
          props.rowRef(el)
        }}
        type="button"
        class={styles.doneLine}
        onClick={() => {
          props.onOpen()
        }}
      >
        <span class={styles.name}>{props.payee.payee}</span>
        <span class={styles.to}>
          <OptionIcon option={props.option} />
          {props.option.name}
        </span>
      </button>
      <button
        type="button"
        class={styles.linkBtn}
        aria-label={REVIEW.undoPayee({ payee: props.payee.payee })}
        data-test-id="category-review-undo"
        onClick={() => {
          props.onUndo()
        }}
      >
        {REVIEW.undo}
      </button>
      <div class={styles.doneWord}>
        <Show when={props.byWord}>
          {(word) => (
            <span class={styles.wordNote} data-test-id="category-review-by-word">
              {REVIEW.byWord({ word: spelled(word(), props.payee.rows[0]!.description) })}
            </span>
          )}
        </Show>
        {props.word}
      </div>
    </li>
  )
}

function FiledPayee(props: {
  payee: ReviewPayee
  option: Pick<PickOption, 'name' | 'icon'>
  /** What the person can teach once they changed its category: "Always Health" and the like. */
  word: JSX.Element
  onOpen: () => void
}) {
  return (
    <li class={styles.filed} data-test-id="category-review-filed-payee">
      <button
        type="button"
        class={styles.filedLine}
        onClick={() => {
          props.onOpen()
        }}
      >
        <span class={styles.filedText}>
          <span class={styles.name}>{props.payee.payee}</span>
          <span class={styles.why}>{whyOf(props.payee)}</span>
        </span>
        <span class={`${styles.chip} ${styles.chipSmall}`}>
          <OptionIcon option={props.option} />
          {props.option.name}
          <Glyph name="chevron" size={14} />
        </span>
      </button>
      <div class={styles.filedWord}>{props.word}</div>
    </li>
  )
}

/** The panel from the bottom of a phone. At the end of the page, so no card can clip it. */
function PayeeSheet(props: { label: string; onClose: () => void; children: JSX.Element }) {
  useSheetViewport(() => true, { overPages: true })
  return (
    <Portal>
      <div
        class={styles.overlay}
        {...pressBeside(() => {
          props.onClose()
        })}
      >
        <div
          ref={(el) => {
            dialogFocus(el, {
              // Not the field that finds a category: a phone's keyboard would cover them all.
              first: () => el,
              onEscape: () => {
                props.onClose()
              },
            })
          }}
          class={styles.sheet}
          role="dialog"
          aria-modal="true"
          aria-label={props.label}
          tabindex="-1"
          data-test-id="category-panel"
          on:keydown={shutOnEscape(() => {
            props.onClose()
          })}
        >
          {props.children}
        </div>
      </div>
    </Portal>
  )
}
