/**
 * Every Croatian town and municipality with its two rates, found by typing: with or without
 * accents, "dj" for the letter they stand for. The keyboard stays in the search field, and the
 * arrows walk the list from there.
 */
import { createEffect, createMemo, createSignal, For, on, onMount, Show } from 'solid-js'
import { findTowns, townRates } from '../../../../shared/pay/hrTowns'
import styles from './GrossNet.module.css'
import { olderYearNote } from './payForm'
import PaySheet from './PaySheet'
import { ratePair } from './payWords'
import type { PayTown } from '../../../../shared/pay/hrTowns'

interface Props {
  year: number
  town: number
  onPick: (code: number) => void
  onClose: () => void
}

/** "Zagrebačka county", and the city that is a county of its own by its name. */
const countyOf = (town: PayTown) =>
  town.county.startsWith('Grad ') ? 'City of Zagreb' : `${town.county} county`

export default function TownPicker(props: Props) {
  let list!: HTMLDivElement
  const [text, setText] = createSignal('')
  const found = createMemo(() => findTowns(text()))
  const [at, setAt] = createSignal(-1)
  /** The rates in the list, when they are not the year's own. */
  const older = () => {
    const first = found()[0]
    return first ? olderYearNote(props.year, props.year, townRates(first, props.year).year) : ''
  }
  const optionId = (code: number) => `gross-net-town-${code}`

  onMount(() => {
    const index = found().findIndex((town) => town.code === props.town)
    setAt(index)
    list.children[index]?.scrollIntoView({ block: 'center' })
  })
  // A search starts at its best match, so Enter takes it.
  createEffect(
    on(
      text,
      () => {
        setAt(found().length > 0 ? 0 : -1)
        list.scrollTop = 0
      },
      { defer: true }
    )
  )

  const move = (to: number) => {
    const next = Math.max(0, Math.min(found().length - 1, to))
    setAt(next)
    list.children[next]?.scrollIntoView({ block: 'nearest' })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') move(at() + 1)
    else if (e.key === 'ArrowUp') move(at() - 1)
    else if (e.key === 'Enter') {
      const town = found()[at()]
      if (town) props.onPick(town.code)
    } else return
    e.preventDefault()
  }

  return (
    <PaySheet
      title="Town you live in"
      testId="gross-net-towns"
      onClose={() => {
        props.onClose()
      }}
    >
      <div class={styles.find}>
        <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </svg>
        <input
          type="search"
          role="combobox"
          aria-label="Search towns"
          aria-expanded="true"
          aria-controls="gross-net-town-list"
          aria-autocomplete="list"
          aria-activedescendant={found()[at()] ? optionId(found()[at()]!.code) : undefined}
          autocomplete="off"
          spellcheck={false}
          placeholder="Town or municipality"
          data-test-id="gross-net-town-search"
          onInput={(e) => setText(e.currentTarget.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <Show when={older()}>
        <p class={styles.none} data-test-id="gross-net-towns-older">
          {older()}
        </p>
      </Show>
      <p class={styles.none} role="status">
        <Show when={found().length === 0}>No town called "{text().trim()}".</Show>
      </p>
      <div
        ref={list}
        id="gross-net-town-list"
        class={styles.towns}
        role="listbox"
        aria-label="Towns"
      >
        <For each={found()}>
          {(town, index) => (
            <div
              id={optionId(town.code)}
              class={styles.town}
              classList={{ [styles.townAt!]: at() === index() }}
              role="option"
              aria-selected={town.code === props.town}
              data-test-id={`gross-net-town-${town.code}`}
              onClick={() => {
                props.onPick(town.code)
              }}
            >
              <span class={styles.townName}>
                {town.name}
                <small>
                  {countyOf(town)}
                  {town.half ? ', half the monthly tax' : ''}
                </small>
              </span>
              <span class={styles.townRate}>{ratePair(townRates(town, props.year).rates)}</span>
              <Show when={town.code === props.town}>
                <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </Show>
            </div>
          )}
        </For>
      </div>
    </PaySheet>
  )
}
