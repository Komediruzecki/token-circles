/**
 * The Remembered tab on Categories: the words and payees the app files imported rows by, the bank
 * rules beside them, and the payees it reads from the person's own rows (GET /api/remembered,
 * shared/filing/rememberedList.ts). A line's category can be changed, a payee set to Ask me, a
 * stopped word used again, and the person's own choices removed. Removing one leaves every row it
 * filed as it is. Add a word shows the earlier rows a word would match before it is saved.
 *
 * With several profiles selected each profile's lines are its own, and a change goes to the line's
 * profile (RowRequest), never the active one.
 */
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import { foldText } from '../../../../shared/filing/words'
import { getCategorySvg } from '../../components/CategoryIcon'
import ProfileOwnerBadge, { spansProfiles } from '../../components/ProfileOwnerBadge'
import { Writable } from '../../components/WriteGate'
import { apiDelete, apiHouseholdGet, apiPatch, apiPost, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { entityVersion } from '../../core/dataVersions'
import { refetchOnActive } from '../../core/pageVisibility'
import { rowIsReadOnly } from '../../core/profileAccess'
import { useSheetViewport } from '../../core/visualViewport'
import { dayText } from '../../utils/dayText'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import { brandInk } from '../brandInk'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './Remembered.module.css'
import type { JSX } from 'solid-js'
import type { RememberedEntry, WordPreview } from '../../../../shared/filing/rememberedList'
import type { ToastOptions } from '../../core/toastStore'

export interface RememberedCategory {
  id: number
  name: string
  type: string
  icon: string | null
  color: string
  profile_id: number
}

type Filter = 'all' | 'words' | 'payees' | 'ask'

const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'words', label: 'Words' },
  { id: 'payees', label: 'Payees' },
  { id: 'ask', label: 'Ask me' },
]

const SECTIONS = [
  { id: 'choices', title: 'Your choices' },
  { id: 'rules', title: 'Bank rules' },
  { id: 'rows', title: 'From your rows' },
] as const

/** Lines of "From your rows" shown at first, and added by each Show more. */
const ROWS_PAGE = 40

const ASK = 'ask'

/** The parts that start folded. */
type Folded = 'rules' | 'rows'

/** A line as the tab holds it: with the key it is kept by across loads. */
type Listed = RememberedEntry & { key: string }

/** How long Find waits for the typing to stop before it asks. */
const FIND_WAIT_MS = 250

/** How long Forget's message offers Undo, as a bill's Mark paid does (features/billPayment.ts). */
const UNDO_TOAST_MS = 8000

/** The Bank imports tab with its rule editor open (features/Import.tsx). */
const BANK_RULES_HASH = '#import/bank?rules=open'

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** A moment as the day it was on this device's calendar, which is the person's. */
function localDay(instant: string): string {
  const at = new Date(instant)
  if (Number.isNaN(at.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

/** The line under a name: its rows and last date, why it stopped, or how mixed an Ask me payee is. */
export function lineDetail(line: RememberedEntry): string {
  const income = line.direction === 'income' ? 'Money in. ' : ''
  if (line.stopped) {
    const day = localDay(line.stopped.at)
    const went = line.stopped.category_name
      ? ` went to ${line.stopped.category_name}`
      : ' went elsewhere'
    return `${income}Stopped ${day ? dayText(day) : ''}: ${line.stopped.payee || 'a payee'}${went}`
  }
  if (line.action === 'ask') {
    const mixed = line.categories > 1 ? `, ${line.categories} categories` : ''
    return `${income}${plural(line.rows, 'row')}${mixed}`
  }
  if (line.rows === 0) return `${income}No rows yet`
  return `${income}${plural(line.rows, 'row')}, last ${dayText(line.last_date!)}`
}

/**
 * A category's own colour for its icon, per theme, moved in lightness where it would not read on
 * the card (brandInk.ts): a dark blue vanished on the dark theme.
 */
function iconInk(color: string | null | undefined): JSX.CSSProperties {
  const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color ?? '') ? color! : null
  if (hex === null) return {}
  return { '--ink-dark': brandInk(hex, 'dark'), '--ink-light': brandInk(hex, 'light') }
}

const lineKey = (line: RememberedEntry) =>
  `${line.profile_id}|${line.section}|${line.match}|${line.direction}|${line.pattern}`

function Icon(props: { path: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size ?? 16}
      height={props.size ?? 16}
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={props.path} />
    </svg>
  )
}

const PLUS = 'M12 5v14M5 12h14'
const CLOSE = 'M6 6l12 12M18 6L6 18'
const UNDO = 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3'
const SEARCH = 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.8-3.8'
const CHEVRON = 'M9 6l6 6-6 6'

export default function Remembered(props: { categories: readonly RememberedCategory[] }) {
  // A store kept by each line's key, so a change keeps every other line, and the focus, in place.
  const [lines, setLines] = createStore<Listed[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<string | null>(null)
  const [find, setFind] = createSignal('')
  const [filter, setFilter] = createSignal<Filter>('all')
  const [rowsShown, setRowsShown] = createSignal(ROWS_PAGE)
  const [opened, setOpened] = createSignal<ReadonlySet<Folded>>(new Set())
  const [busy, setBusy] = createSignal<string | null>(null)
  const [adding, setAdding] = createSignal(false)
  const multiProfile = createMemo(() => spansProfiles(lines))
  const finding = () => find().trim() !== ''

  let asked = 0

  async function load() {
    const ask = ++asked
    const needle = find().trim()
    try {
      const url = needle ? `/api/remembered?find=${encodeURIComponent(needle)}` : '/api/remembered'
      const answer = await apiHouseholdGet<RememberedEntry[]>(url)
      if (ask !== asked) return
      setLines(
        reconcile(
          answer.map((line) => ({ ...line, key: lineKey(line) })),
          { key: 'key' }
        )
      )
      setLoadError(null)
    } catch (error) {
      if (ask !== asked) return
      setLoadError(plainMessage(error, 'Your remembered words didn’t load.'))
    } finally {
      if (ask === asked) setLoading(false)
    }
  }
  refetchOnActive(
    'categories',
    () => {
      entityVersion('remembered')
      entityVersion('categories')
      entityVersion('transactions')
      entityVersion('import-rules')
    },
    () => void load()
  )
  // Find asks the server: "From your rows" holds payees of fewer rows than it lists by itself.
  let findTimer: ReturnType<typeof setTimeout> | undefined

  function search(value: string) {
    setFind(value)
    clearTimeout(findTimer)
    findTimer = setTimeout(() => void load(), FIND_WAIT_MS)
  }
  onCleanup(() => {
    clearTimeout(findTimer)
  })

  const categoriesOf = (line: RememberedEntry) => {
    const own = props.categories.filter((category) => category.profile_id === line.profile_id)
    const type = line.direction
    return [
      ...own.filter((category) => category.type === type),
      ...own.filter((category) => category.type !== type),
    ]
  }
  const categoryOf = (line: RememberedEntry) =>
    props.categories.find((category) => category.id === line.category_id)

  const shown = createMemo(() => {
    const needle = foldText(find().trim())
    return lines.filter((line) => {
      if (needle && !foldText(`${line.text} ${line.category_name ?? ''}`).includes(needle)) {
        return false
      }
      switch (filter()) {
        case 'words':
          return line.match === 'word'
        case 'payees':
          return line.match === 'payee'
        case 'ask':
          return line.action === 'ask'
        default:
          return true
      }
    })
  })
  const sectionLines = (id: RememberedEntry['section']) =>
    shown().filter((line) => line.section === id)
  /** A folded part opens when pressed, and on its own while Find has words in it. */
  const isOpen = (id: RememberedEntry['section']) =>
    id === 'choices' || finding() || opened().has(id as Folded)
  const toggle = (id: Folded) => {
    const next = new Set(opened())
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpened(next)
  }

  async function change(
    line: RememberedEntry,
    work: () => Promise<unknown>,
    done: (answer: unknown) => [string, ToastOptions?]
  ) {
    setBusy(lineKey(line))
    try {
      const answer = await work()
      const [message, options] = done(answer)
      showToast(message, 'success', options)
      await load()
    } catch (error) {
      showToast(plainMessage(error, 'That change didn’t save. Try again.'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const row = (line: RememberedEntry) => ({ profileId: line.profile_id })
  const nameOf = (line: RememberedEntry) => (line.match === 'word' ? `“${line.text}”` : line.text)
  /** The message after a stop is cleared: which payee stays where the person put it. */
  const again = (line: RememberedEntry, answer: unknown): [string] => {
    const kept = (answer as { kept?: { text?: string } | null } | null)?.kept
    return [`Using ${nameOf(line)} again${kept?.text ? `, except ${kept.text}` : ''}`]
  }

  /** A category picked for a line, or Ask me for a payee. */
  function pick(line: RememberedEntry, value: string) {
    const ask = value === ASK
    const categoryId = ask ? null : Number(value)
    const target = ask ? 'Ask me' : (props.categories.find((c) => c.id === categoryId)?.name ?? '')
    const done = (answer: unknown): [string] =>
      line.stopped ? again(line, answer) : [`${nameOf(line)}: ${target}`]
    if (line.id !== null) {
      void change(
        line,
        () =>
          apiPatch(
            `/api/remembered/${line.id}`,
            ask ? { action: 'ask' } : { category_id: categoryId },
            row(line)
          ),
        done
      )
      return
    }
    // A payee read from the rows becomes the person's own choice.
    void change(
      line,
      () =>
        apiPost(
          '/api/remembered',
          {
            match: 'payee',
            text: line.pattern,
            direction: line.direction,
            ...(ask ? { action: 'ask' } : { category_id: categoryId }),
          },
          row(line)
        ),
      done
    )
  }

  /** Forget takes one press, so its message can put the same entry back. */
  function remove(line: RememberedEntry) {
    const back = {
      match: line.match,
      text: line.pattern,
      direction: line.direction,
      ...(line.action === 'ask' ? { action: 'ask' } : { category_id: line.category_id }),
      ...(line.stopped
        ? {
            stopped: {
              at: line.stopped.at,
              payee: line.stopped.payee,
              category_id: line.stopped.category_id,
            },
          }
        : {}),
    }
    void change(
      line,
      () => apiDelete(`/api/remembered/${line.id}`, row(line)),
      () => [
        `Forgot ${nameOf(line)}`,
        {
          durationMs: UNDO_TOAST_MS,
          action: {
            label: 'Undo',
            onClick: () =>
              void apiPost('/api/remembered', back, row(line))
                .then(() => load())
                .catch((error: unknown) => {
                  showToast(plainMessage(error, 'That didn’t come back. Try again.'), 'error')
                }),
          },
        },
      ]
    )
  }

  function useAgain(line: RememberedEntry) {
    void change(
      line,
      () => apiPatch(`/api/remembered/${line.id}`, { use_again: true }, row(line)),
      (answer) => again(line, answer)
    )
  }

  const Line = (lineProps: { line: RememberedEntry }) => {
    const line = () => lineProps.line
    const readOnly = () => rowIsReadOnly(line().profile_id)
    const working = () => busy() === lineKey(line())
    const category = () => categoryOf(line())
    return (
      <li
        class={styles.line}
        classList={{ [styles.lineStopped]: line().stopped !== null }}
        data-test-id="remembered-line"
        data-section={line().section}
      >
        <div class={styles.text}>
          <span class={styles.name} data-test-id="remembered-name">
            {nameOf(line())}
            <Show when={multiProfile()}>
              <ProfileOwnerBadge profileId={line().profile_id} />
            </Show>
          </span>
          <span
            class={styles.detail}
            classList={{ [styles.stopped]: line().stopped !== null }}
            data-test-id="remembered-detail"
          >
            {lineDetail(line())}
          </span>
        </div>
        <div class={styles.actions}>
          <Show
            when={line().section !== 'rules' && !readOnly()}
            fallback={
              <span class={styles.chip} data-test-id="remembered-category">
                <Show when={category()}>
                  {(held) => (
                    <span class={styles.chipIcon} style={iconInk(held().color)}>
                      {getCategorySvg(held().name, 14, held().icon)}
                    </span>
                  )}
                </Show>
                {line().action === 'ask' ? 'Ask me' : (line().category_name ?? '')}
              </span>
            }
          >
            <Show
              when={line().stopped === null}
              fallback={
                <button
                  type="button"
                  class={`${styles.chip} ${styles.chipButton}`}
                  data-test-id="remembered-use-again"
                  disabled={working()}
                  onClick={() => {
                    useAgain(line())
                  }}
                >
                  <Icon path={UNDO} size={14} />
                  Use again
                </button>
              }
            >
              <label class={styles.chip}>
                <span class={styles.visuallyHidden}>Category for {nameOf(line())}</span>
                <Show when={category()}>
                  {(held) => (
                    <span class={styles.chipIcon} style={iconInk(held().color)}>
                      {getCategorySvg(held().name, 14, held().icon)}
                    </span>
                  )}
                </Show>
                <select
                  class={styles.chipSelect}
                  data-test-id="remembered-category"
                  disabled={working()}
                  onChange={(e) => {
                    pick(line(), e.currentTarget.value)
                  }}
                >
                  <Show when={line().match === 'payee'}>
                    <option value={ASK} selected={line().action === 'ask'}>
                      Ask me
                    </option>
                  </Show>
                  <For each={categoriesOf(line())}>
                    {(option) => (
                      <option
                        value={option.id}
                        selected={line().action === 'file' && option.id === line().category_id}
                      >
                        {option.name}
                      </option>
                    )}
                  </For>
                </select>
              </label>
            </Show>
            <Show when={line().id !== null}>
              <button
                type="button"
                class={styles.iconButton}
                aria-label={`Forget ${nameOf(line())}`}
                data-test-id="remembered-remove"
                disabled={working()}
                onClick={() => {
                  remove(line())
                }}
              >
                <Icon path={CLOSE} />
              </button>
            </Show>
          </Show>
        </div>
      </li>
    )
  }

  return (
    <div class={styles.view} data-test-id="remembered-view">
      <div class={styles.controls}>
        <label class={styles.find}>
          <Icon path={SEARCH} size={15} />
          <span class={styles.visuallyHidden}>Find a payee or word</span>
          <input
            type="search"
            class={styles.findInput}
            placeholder="Find a payee or word"
            data-test-id="remembered-find"
            value={find()}
            onInput={(e) => {
              search(e.currentTarget.value)
            }}
          />
        </label>
        <div class={styles.filters} role="group" aria-label="Show">
          <For each={FILTERS}>
            {(item) => (
              <button
                type="button"
                class={shell.tabPill}
                classList={{ [shell.tabPillActive]: filter() === item.id }}
                aria-pressed={filter() === item.id}
                data-test-id={`remembered-filter-${item.id}`}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>
        <Writable>
          <button
            type="button"
            class={`${shell.btnPrimary} ${styles.addButton}`}
            data-test-id="remembered-add"
            onClick={() => setAdding(true)}
          >
            <Icon path={PLUS} />
            Add a word
          </button>
        </Writable>
      </div>

      <Show when={loadError()}>
        {(message) => (
          <div class={styles.error} role="alert" data-test-id="remembered-error">
            <span>{message()}</span>
            <button type="button" class={shell.btnSecondary} onClick={() => void load()}>
              Retry
            </button>
          </div>
        )}
      </Show>

      {/* A list that did not load is not an empty one: the error stands alone. */}
      <Show
        when={!loading() && !(loadError() && lines.length === 0)}
        fallback={
          <Show when={loading()}>
            <div class={styles.loading} aria-busy="true" />
          </Show>
        }
      >
        <Show
          when={shown().length > 0}
          fallback={
            <section class={`${shell.card} ${styles.empty}`} data-test-id="remembered-empty">
              <h2 class={shell.cardTitle}>
                {lines.length === 0 && !finding() ? 'Nothing remembered yet' : 'Nothing matches'}
              </h2>
            </section>
          }
        >
          <For each={SECTIONS}>
            {(section) => (
              <Show when={sectionLines(section.id).length > 0}>
                <section
                  class={`${shell.card} ${styles.section}`}
                  data-test-id={`remembered-${section.id}`}
                  aria-labelledby={`remembered-${section.id}-title`}
                >
                  <div class={styles.sectionHead}>
                    <h2 id={`remembered-${section.id}-title`} class={shell.cardTitle}>
                      <Show
                        when={section.id !== 'choices'}
                        fallback={
                          <>
                            {section.title}
                            <span class={styles.count}>{sectionLines(section.id).length}</span>
                          </>
                        }
                      >
                        <button
                          type="button"
                          class={styles.fold}
                          aria-expanded={isOpen(section.id)}
                          aria-controls={`remembered-${section.id}-list`}
                          data-test-id={`remembered-${section.id}-fold`}
                          onClick={() => {
                            toggle(section.id as Folded)
                          }}
                        >
                          <span
                            class={styles.chevron}
                            classList={{ [styles.chevronOpen]: isOpen(section.id) }}
                          >
                            <Icon path={CHEVRON} size={14} />
                          </span>
                          {section.title}
                          <span class={styles.count}>{sectionLines(section.id).length}</span>
                        </button>
                      </Show>
                    </h2>
                    <Show when={section.id === 'rules'}>
                      <a
                        class={styles.headLink}
                        href={BANK_RULES_HASH}
                        data-test-id="remembered-rules-edit"
                      >
                        Edit rules
                      </a>
                    </Show>
                  </div>
                  <Show when={isOpen(section.id)}>
                    <ul class={styles.list} id={`remembered-${section.id}-list`}>
                      <For
                        each={
                          section.id === 'rows'
                            ? sectionLines(section.id).slice(0, rowsShown())
                            : sectionLines(section.id)
                        }
                      >
                        {(line) => <Line line={line} />}
                      </For>
                    </ul>
                    <Show when={section.id === 'rows' && sectionLines('rows').length > rowsShown()}>
                      <button
                        type="button"
                        class={`${shell.btnSecondary} ${styles.more}`}
                        onClick={() => setRowsShown((n) => n + ROWS_PAGE)}
                      >
                        Show {Math.min(ROWS_PAGE, sectionLines('rows').length - rowsShown())} more
                      </button>
                    </Show>
                  </Show>
                </section>
              </Show>
            )}
          </For>
        </Show>
      </Show>

      <Show when={adding()}>
        <AddWord
          categories={props.categories.filter(
            (category) => category.profile_id === activeProfileId()
          )}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false)
            void load()
          }}
        />
      </Show>
    </div>
  )
}

/** Add a word: what it would match is shown before it is saved. */
function AddWord(props: {
  categories: readonly RememberedCategory[]
  onClose: () => void
  onSaved: () => void
}) {
  const [text, setText] = createSignal('')
  const [direction, setDirection] = createSignal<'expense' | 'income'>('expense')
  const ofDirection = () => props.categories.filter((category) => category.type === direction())
  const [categoryId, setCategoryId] = createSignal<number | null>(null)
  // None until the person picks one, or the preview shows where most matching rows are.
  const chosen = () => {
    const id = categoryId()
    return ofDirection().some((category) => category.id === id) ? id : null
  }
  const [preview, setPreview] = createSignal<WordPreview | null>(null)
  const [problem, setProblem] = createSignal<string | null>(null)
  const [saving, setSaving] = createSignal(false)
  useSheetViewport(() => true)

  let asked = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function look() {
    clearTimeout(timer)
    const ask = ++asked
    if (text().trim() === '') {
      setPreview(null)
      setProblem(null)
      return
    }
    timer = setTimeout(() => {
      void apiPost<WordPreview>('/api/remembered/preview', {
        text: text(),
        direction: direction(),
        category_id: chosen(),
      })
        .then((answer) => {
          if (ask !== asked) return
          setPreview(answer)
          setProblem(null)
          // No category picked yet: the one most of the rows that hold the word are under.
          if (chosen() === null) {
            const usual = answer.elsewhere.find((one) =>
              ofDirection().some((category) => category.id === one.category_id)
            )
            if (usual) {
              setCategoryId(usual.category_id)
              look()
            }
          }
        })
        .catch((error: unknown) => {
          if (ask !== asked) return
          setPreview(null)
          setProblem(plainMessage(error, 'That word can’t be read.'))
        })
    }, 250)
  }

  const nameOfChosen = () => props.categories.find((c) => c.id === chosen())?.name ?? ''

  async function save(event: Event) {
    event.preventDefault()
    if (saving() || chosen() === null) return
    setSaving(true)
    try {
      await apiPost('/api/remembered', {
        match: 'word',
        text: text(),
        direction: direction(),
        category_id: chosen(),
      })
      showToast(`Remembered “${preview()?.pattern ?? text().trim()}”`, 'success')
      props.onSaved()
    } catch (error) {
      setProblem(plainMessage(error, 'That word didn’t save. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      class={shell.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="remembered-add-title"
      data-test-id="remembered-add-dialog"
      ref={(el) => {
        dialogFocus(el, { onEscape: props.onClose })
      }}
      {...pressBeside(() => {
        props.onClose()
      })}
    >
      <div class={shell.modal}>
        <div class={shell.modalHeader}>
          <h2 id="remembered-add-title" class={shell.modalTitle}>
            Add a word
          </h2>
          <button
            type="button"
            class={shell.modalClose}
            aria-label="Close"
            onClick={() => {
              props.onClose()
            }}
          >
            <Icon path={CLOSE} />
          </button>
        </div>
        <form class={styles.form} onSubmit={(e) => void save(e)}>
          <label class={styles.field}>
            <span class={styles.label}>Word</span>
            <input
              class={shell.textInput}
              data-test-id="remembered-word"
              placeholder="bakery"
              autocomplete="off"
              maxLength={120}
              value={text()}
              onInput={(e) => {
                setText(e.currentTarget.value)
                look()
              }}
            />
          </label>
          <div class={styles.field} role="group" aria-label="Direction">
            <span class={styles.label}>Rows</span>
            <div class={styles.segments}>
              <For
                each={
                  [
                    ['expense', 'Money out'],
                    ['income', 'Money in'],
                  ] as const
                }
              >
                {([id, label]) => (
                  <button
                    type="button"
                    class={shell.tabPill}
                    classList={{ [shell.tabPillActive]: direction() === id }}
                    aria-pressed={direction() === id}
                    onClick={() => {
                      setDirection(id)
                      look()
                    }}
                  >
                    {label}
                  </button>
                )}
              </For>
            </div>
          </div>
          <label class={styles.field}>
            <span class={styles.label}>Goes to</span>
            <select
              class={shell.ctrlSelect}
              data-test-id="remembered-word-category"
              onChange={(e) => {
                setCategoryId(Number(e.currentTarget.value))
                look()
              }}
            >
              <option value="" disabled selected={chosen() === null}>
                Choose a category
              </option>
              <For each={ofDirection()}>
                {(category) => (
                  <option value={category.id} selected={category.id === chosen()}>
                    {category.name}
                  </option>
                )}
              </For>
            </select>
          </label>

          <Show when={problem()}>
            {(message) => (
              <p class={styles.problem} role="alert">
                {message()}
              </p>
            )}
          </Show>
          <Show when={preview()}>
            {(seen) => (
              <div class={styles.preview} data-test-id="remembered-preview" aria-live="polite">
                <Show when={seen().taken}>
                  <p class={styles.note}>
                    Already remembered
                    {seen().taken!.category_id === chosen()
                      ? ''
                      : `. Saving moves it to ${nameOfChosen()}`}
                  </p>
                </Show>
                <dl class={styles.counts}>
                  <Show when={chosen() !== null}>
                    <dt>Earlier rows under {nameOfChosen()}</dt>
                    <dd>{seen().under}</dd>
                  </Show>
                  <dt>{chosen() === null ? 'Earlier rows' : 'Elsewhere'}</dt>
                  <dd>{seen().elsewhere.reduce((sum, one) => sum + one.rows, 0)}</dd>
                  <Show when={seen().without > 0}>
                    <dt>Without a category</dt>
                    <dd>{seen().without}</dd>
                  </Show>
                </dl>
                <Show when={seen().examples.length > 0}>
                  <ul class={styles.examples}>
                    <For each={seen().examples}>
                      {(example) => (
                        <li>
                          <span>{example.payee}</span>
                          <span class={styles.detail}>
                            {example.category_name}, {dayText(example.date)}
                          </span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </div>
            )}
          </Show>
          <div class={shell.modalFooter}>
            <button
              type="button"
              class={shell.btnSecondary}
              onClick={() => {
                props.onClose()
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              class={shell.btnPrimary}
              data-test-id="remembered-save"
              disabled={saving() || chosen() === null || preview() === null}
            >
              Remember
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
