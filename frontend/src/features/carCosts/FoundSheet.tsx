/**
 * What belongs to the car: the person's categories, payees, bills and loans, each with a tick and
 * with what it pays for. Nothing here counts until they press the button at its end.
 */
import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import { addable, foundRows, pickOf } from '../../../../shared/carCosts/entries'
import { RUNNING_PARTS } from '../../../../shared/carCosts/model'
import { pagePalette } from '../../core/palette'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { whole } from './carWords'
import styles from './FoundSheet.module.css'
import {
  overtyped,
  pickName,
  rowLine,
  rowMonth,
  rowName,
  rowQuestion,
  tickedOf,
  windowWords,
} from './foundWords'
import { Chevron, Close, Tick } from './icons'
import type { CarEntries, CarPick, FoundRow, PickPart } from '../../../../shared/carCosts/entries'
import type { CarPlan } from '../../../../shared/carCosts/plan'

/** How many matches a search lists. */
const MATCHES = 6

const keyOf = (row: Pick<CarPick, 'from' | 'id'>) => `${row.from}:${row.id}`

export default function FoundSheet(props: {
  found: CarEntries
  plan: CarPlan
  currency: string
  /** Whose a row is, where more than one profile is in view; '' otherwise. */
  whose: (profile: number | null) => string
  /** Where focus goes when what opened the list has made way for something else. */
  returnTo: () => HTMLElement | undefined
  onUse: (picks: CarPick[]) => void
  onClose: () => void
}) {
  const id = createUniqueId()
  const power = () => props.plan.power ?? 'petrol'
  /** What was decided here or before; a row without one shows what its name suggests. */
  const [picks, setPicks] = createSignal<CarPick[]>([...props.plan.picks])
  const [adding, setAdding] = createSignal(false)
  const [search, setSearch] = createSignal('')
  let list!: HTMLUListElement

  useSheetViewport(() => true)

  const rows = createMemo(() => foundRows(props.found, picks()))
  const partOf = (row: FoundRow): PickPart => {
    const pick = pickOf(picks(), row)
    return pick ? pick.part : row.tick ? row.part : null
  }
  const decide = (row: Pick<FoundRow, 'from' | 'id'>, part: PickPart) => {
    const next = { from: row.from, id: row.id, part }
    setPicks((before) => {
      // A car has one loan: ticking another takes its place.
      const others = before
        .filter((pick) => keyOf(pick) !== keyOf(row))
        .map((pick) => (part === 'loan' && pick.part === 'loan' ? { ...pick, part: null } : pick))
      return [...others, next]
    })
    if (part !== 'loan') return
    for (const other of rows()) {
      if (other.from !== 'loan' || other.id === row.id || partOf(other) === null) continue
      setPicks((before) => [...before, { from: 'loan', id: other.id, part: null }])
    }
  }
  const total = createMemo(() => tickedOf(rows(), props.plan, partOf))
  const use = () => {
    const { month, loan } = total()
    const money = `${whole(month, props.currency)} a month`
    if (month > 0) return loan ? `Use ${money} and the loan` : `Use ${money}`
    return loan ? 'Use the loan' : total().rows > 0 ? 'Done' : 'None of these'
  }
  const save = () => {
    // Every row on the list is decided now. A pick with no row (a profile not in view) is kept.
    const shown = new Map(rows().map((row) => [keyOf(row), row]))
    props.onUse([
      ...picks().filter((pick) => !shown.has(keyOf(pick))),
      ...rows().map((row) => ({ from: row.from, id: row.id, part: partOf(row) })),
    ])
  }

  const searching = () => adding() || rows().length === 0
  const rest = createMemo(() => (searching() ? addable(props.found, picks()) : []))
  const matches = createMemo(() => {
    const words = search().trim().toLowerCase()
    return rest()
      .filter((row) => rowName(row).toLowerCase().includes(words))
      .slice(0, MATCHES)
  })
  const add = (row: FoundRow) => {
    decide(row, row.from === 'loan' ? 'loan' : 'service')
    setAdding(false)
    setSearch('')
    const added = list.querySelector<HTMLElement>(`[data-row="${CSS.escape(keyOf(row))}"] input`)
    added?.scrollIntoView({ block: 'nearest' })
    added?.focus()
  }

  const Row = (one: { row: () => FoundRow }) => {
    const row = one.row
    const part = () => partOf(row())
    const own = () => part() !== null && overtyped(props.plan, part())
    return (
      <li data-row={keyOf(row())} data-off={part() === null || own() ? '' : undefined}>
        <label class={styles.tick}>
          <input
            type="checkbox"
            checked={part() !== null}
            data-read-only-ok=""
            onChange={(event) => {
              const suggested = row().part ?? 'service'
              decide(row(), event.currentTarget.checked ? suggested : null)
            }}
          />
          <span class={styles.box}>
            <Tick />
          </span>
          <span class={styles.name}>
            {rowName(row())}
            <small data-ask={rowQuestion(row(), part() !== null) ? '' : undefined}>
              {own()
                ? 'Your own figure is used'
                : rowLine(row(), part() !== null, props.whose(row().profile))}
            </small>
          </span>
        </label>
        <span class={styles.end}>
          <b>{whole(rowMonth(row(), part() ?? row().part), props.currency)}</b>
          <small>
            {pickName(part(), power())}
            <Show when={row().from !== 'loan'}>
              <Chevron />
            </Show>
          </small>
          <Show when={row().from !== 'loan'}>
            <select
              aria-label={`What ${rowName(row())} pays for`}
              data-read-only-ok=""
              onChange={(event) => {
                const chosen = event.currentTarget.value
                decide(row(), chosen === '' ? null : (chosen as PickPart))
              }}
            >
              <option value="" selected={part() === null}>
                {pickName(null, power())}
              </option>
              <For each={RUNNING_PARTS}>
                {(name) => (
                  <option value={name} selected={part() === name}>
                    {pickName(name, power())}
                  </option>
                )}
              </For>
            </select>
          </Show>
        </span>
      </li>
    )
  }

  return (
    <Portal>
      <div
        class={styles.veil}
        data-palette={pagePalette()}
        onClick={(event) => {
          if (event.target === event.currentTarget) props.onClose()
        }}
      >
        <div
          ref={(el) => {
            dialogFocus(el, {
              onEscape: props.onClose,
              first: () => el,
              returnTo: props.returnTo,
              preventScroll: true,
            })
          }}
          class={styles.sheet}
          role="dialog"
          aria-modal="true"
          aria-labelledby={id}
          tabindex="-1"
          data-test-id="car-found-sheet"
        >
          <div class={styles.body}>
            <div class={styles.head}>
              <h2 id={id}>What belongs to the car</h2>
              <button
                type="button"
                class={styles.shut}
                aria-label="Close"
                data-read-only-ok=""
                onClick={() => {
                  props.onClose()
                }}
              >
                <Close />
              </button>
            </div>
            <p class={styles.when}>
              {props.found.months.length > 0
                ? `${windowWords(props.found.months)}, a month`
                : 'A month'}
            </p>
            <ul class={styles.rows} ref={list}>
              <For each={rows().map(keyOf)}>
                {(key) => <Row row={() => rows().find((row) => keyOf(row) === key)!} />}
              </For>
            </ul>
            <Show when={rows().length === 0}>
              <p class={styles.none}>No category, payee or bill of yours names a car.</p>
            </Show>
            <Show when={searching()}>
              <div class={styles.search}>
                <input
                  type="search"
                  ref={(el) => {
                    if (adding())
                      queueMicrotask(() => {
                        el.focus({ preventScroll: true })
                        // Its results come under it, so it goes to the top of the list.
                        el.scrollIntoView({ block: 'start' })
                      })
                  }}
                  aria-label="Find a category, payee or bill"
                  placeholder="Category, payee or bill"
                  autocomplete="off"
                  data-read-only-ok=""
                  data-test-id="car-found-search"
                  value={search()}
                  onInput={(event) => {
                    setSearch(event.currentTarget.value)
                  }}
                />
                <ul class={styles.rows}>
                  <For each={matches()}>
                    {(row) => (
                      <li>
                        <button
                          type="button"
                          class={styles.match}
                          data-read-only-ok=""
                          onClick={() => {
                            add(row)
                          }}
                        >
                          <span class={styles.name}>
                            {rowName(row)}
                            <small>{rowLine(row, true, props.whose(row.profile))}</small>
                          </span>
                          <b>{whole(rowMonth(row, 'service'), props.currency)}</b>
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={matches().length === 0}>
                  <p class={styles.none}>
                    {search().trim() === '' ? 'Nothing left to add.' : 'Nothing by that name.'}
                  </p>
                </Show>
              </div>
            </Show>
          </div>
          <div class={styles.foot}>
            <button
              type="button"
              class={styles.use}
              data-read-only-ok=""
              data-test-id="car-found-use"
              onClick={save}
            >
              {use()}
            </button>
            <Show when={!searching()}>
              <button
                type="button"
                class={styles.more}
                data-read-only-ok=""
                data-test-id="car-found-add"
                onClick={() => {
                  setAdding(true)
                }}
              >
                Add another category or payee
              </button>
            </Show>
          </div>
        </div>
      </div>
    </Portal>
  )
}
