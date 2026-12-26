/**
 * CommandBar — the Orbit Command Bar. A keyboard-first quick-entry surface:
 * type an entry in plain language ("coffee 4.50", "salary 3000"),
 * watch it parse into chips you can fix, and land it with Enter. Alt+Enter
 * lands it and keeps the bar open for the next one. It replaces the old
 * bare-bones Quick Add and reads its draft from the pure `parseEntry` core.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js'
import { formatCurrency, getLocalCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { activeProfileId } from '../core/apiProfileScope'
import { handFocusTo } from '../core/domFocus'
import { parseEntry } from '../core/entry/parseEntry'
import { saveQuickEntry } from '../core/entryQueue'
import { quickEntrySave } from '../core/quickEntryLists'
import { useSheetViewport } from '../core/visualViewport'
import { isTouchPrimary, keepTabIn } from '../utils/dialogFocus'
import { localToday } from '../utils/period'
import { returnFocus } from '../utils/returnFocus'
import CategoryDot from './CategoryDot'
import { COMMAND_BAR } from './commandBar.messages'
import styles from './CommandBar.module.css'
import { QUICK_ENTRY } from './quickEntry.messages'
import type { QuickAccount, QuickCategory, QuickEntryList } from '../core/quickEntryLists'

export interface CommandBarProps {
  isOpen: () => boolean
  onClose: () => void
  /** The active profile's categories, current when shown (App, core/quickEntryLists.ts). */
  categories: QuickEntryList<QuickCategory>
  /** The active profile's accounts, from the same place. */
  accounts: QuickEntryList<QuickAccount>
  onSave: (transaction: unknown) => void
}

/**
 * The category chip's retry, shown while the categories have failed to load. The retry takes it
 * away; when it held focus (a keyboard press), focus goes to the category picker beside it rather
 * than falling to the page.
 */
function RetryCategories(props: {
  onRetry: () => void
  focusTarget: () => HTMLElement | undefined
}) {
  let retry: HTMLButtonElement | undefined
  onCleanup(() => {
    handFocusTo(props.focusTarget(), retry)
  })
  return (
    <button
      ref={retry}
      type="button"
      class={styles.retry}
      aria-label={COMMAND_BAR.retryCategories}
      onClick={() => {
        props.onRetry()
      }}
    >
      {COMMAND_BAR.retry}
    </button>
  )
}

const todayIso = () => localToday()
const lastAccountKey = () => `lastAccountId:${activeProfileId()}`

export function CommandBar(props: CommandBarProps) {
  let inputRef: HTMLInputElement | undefined
  let categorySelect: HTMLSelectElement | undefined
  const [input, setInput] = createSignal('')
  /** The account picked on its chip, if any. */
  const [accountPick, setAccountPick] = createSignal<number | null>(null)
  const [typeOverride, setTypeOverride] = createSignal<'income' | 'expense' | null>(null)
  const [categoryOverride, setCategoryOverride] = createSignal<number | 'auto'>('auto')
  const [dateOverride, setDateOverride] = createSignal<string | null>(null)
  const [submitting, setSubmitting] = createSignal(false)
  /** Enter was pressed before the lists were in: land it (keeping the bar open or not) once they are. */
  const [pendingSubmit, setPendingSubmit] = createSignal<boolean | null>(null)

  const parsed = createMemo(() =>
    parseEntry(input(), {
      categories: props.categories
        .items()
        .filter((c) => c.type === 'income' || c.type === 'expense')
        .map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type as 'income' | 'expense',
          // The kind (or the parent's) is what "coffee" or "groceries" is matched by first.
          kind: c.kind ?? null,
          parent_id: c.parent_id ?? null,
        })),
      today: todayIso(),
    })
  )

  const eType = (): 'income' | 'expense' => typeOverride() ?? parsed().type
  const poolCats = createMemo(() => props.categories.items().filter((c) => c.type === eType()))
  const eCategoryId = createMemo<number | null>(() => {
    const ov = categoryOverride()
    if (ov !== 'auto') return ov
    const pid = parsed().categoryId
    if (pid === null) return null
    return poolCats().some((c) => c.id === pid) ? pid : null
  })
  const eCategory = () => props.categories.items().find((c) => c.id === eCategoryId()) || null
  const eAmount = () => parsed().amount
  const eDate = () => dateOverride() ?? parsed().date
  const eDescription = () => parsed().description || eCategory()?.name || ''
  const accounts = () => props.accounts.items()
  /** Where the entry goes: the account picked here, else the last one used, else the first. */
  const accountId = createMemo<number | null>(() => {
    const list = accounts()
    const picked = accountPick()
    if (picked !== null && list.some((a) => a.id === picked)) return picked
    const stored = parseInt(localStorage.getItem(lastAccountKey()) || '', 10)
    if (Number.isFinite(stored) && list.some((a) => a.id === stored)) return stored
    return list.length ? list[0].id : null
  })
  const listsLoading = () =>
    props.categories.status() === 'loading' || props.accounts.status() === 'loading'
  // A phone's line has room for one example: the second was cut through its last figure.
  const phone = createMemo<boolean | null>((was) => {
    if (!props.isOpen()) return was
    return (
      typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 560px)').matches
    )
  }, null)
  const example = () => {
    if (phone() === null) return ''
    return phone() ? COMMAND_BAR.exampleShort : COMMAND_BAR.example
  }

  const categoryPrompt = () => {
    const status = props.categories.status()
    if (status === 'loading') return COMMAND_BAR.loadingCategories
    if (status === 'error') return COMMAND_BAR.categoriesNotLoaded
    return COMMAND_BAR.noCategory
  }
  const canSubmit = () => (eAmount() ?? 0) > 0 && eCategoryId() !== null && !listsLoading()

  const resetDraft = () => {
    setInput('')
    setTypeOverride(null)
    setCategoryOverride('auto')
    setDateOverride(null)
  }

  // Initialise on each open: the last-used account, a cleared draft, a focused input. The lists
  // themselves are App's, and are read again on open when anything changed. Shut, focus goes back
  // to what had it before: the shut bar is inert, and focus left inside it would be lost.
  let overlayRef: HTMLDivElement | undefined
  let barRef: HTMLDivElement | undefined
  let opener: Element | null = null
  useSheetViewport(props.isOpen)
  createEffect(() => {
    if (props.isOpen()) {
      opener = document.activeElement
      setAccountPick(null)
      resetDraft()
      // Not if it shut again in the meantime: the input would take focus inside a shut bar.
      // On touch-primary devices, avoid auto-focusing the text input so the soft keyboard doesn't
      // pop open immediately and pan/zoom the viewport.
      setTimeout(() => {
        if (!props.isOpen()) return
        if (isTouchPrimary()) {
          if (barRef) {
            if (!barRef.hasAttribute('tabindex')) barRef.tabIndex = -1
            barRef.focus({ preventScroll: true })
          }
        } else {
          inputRef?.focus()
        }
      }, 60)
    } else {
      setPendingSubmit(null)
      returnFocus(opener, overlayRef)
    }
  })

  const submit = async (keepOpen: boolean) => {
    if (submitting()) return
    if (listsLoading()) {
      setPendingSubmit(keepOpen)
      return
    }
    if (!canSubmit()) {
      const categoriesFailed = props.categories.status() === 'error'
      toast(
        (eAmount() ?? 0) <= 0
          ? COMMAND_BAR.needsAmount
          : categoriesFailed
            ? COMMAND_BAR.needsRetry
            : COMMAND_BAR.needsCategory,
        'error'
      )
      return
    }
    // The save files the entry under the active profile as it is now, and refuses a category or
    // account of any other. If the lists are no longer that profile's (it was switched in another
    // tab) or the category has gone, read again and ask for the category again instead.
    const categoriesCurrent = props.categories.isCurrent()
    const accountsCurrent = props.accounts.status() !== 'ready' || props.accounts.isCurrent()
    if (!categoriesCurrent || !eCategory()) {
      if (!categoriesCurrent) props.categories.reload()
      if (!accountsCurrent) props.accounts.reload()
      setCategoryOverride('auto')
      toast(QUICK_ENTRY.categoryGone, 'error')
      return
    }
    // The category stands; only the accounts are another profile's. Read them again, and let the
    // person check the account the entry would now go to.
    if (!accountsCurrent) {
      props.accounts.reload()
      setAccountPick(null)
      toast(QUICK_ENTRY.accountGone, 'error')
      return
    }
    const amount = eAmount() as number
    setSubmitting(true)
    try {
      // Closing, the lists read what the save changed on the next open; kept open, once after it.
      await quickEntrySave(async () => {
        // Signed in, the entry is kept on this device and sent from there (core/entryQueue.ts),
        // so this closes at once; onSave hears of the save when its answer comes.
        const result = await saveQuickEntry(
          {
            description: eDescription() || 'Quick entry',
            amount,
            date: eDate(),
            beneficiary: '',
            payor: '',
            category_id: eCategoryId(),
            currency: getLocalCurrency(),
            amount_local: amount,
            exchange_rate: 1,
            type: eType(),
            notes: '',
            account_id: accountId(),
          },
          (transaction) => {
            props.onSave(transaction)
          }
        )
        if (accountId() !== null) localStorage.setItem(lastAccountKey(), String(accountId()))
        if (result.kind === 'saved') props.onSave(result.transaction)
        if (keepOpen) {
          resetDraft()
          if (!isTouchPrimary()) inputRef?.focus()
        } else {
          props.onClose()
        }
      })
    } catch (err) {
      console.error('Command bar create failed:', err)
      // A refused entry says what to change, in the API's words.
      toast(plainMessage(err, QUICK_ENTRY.notSaved), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  // The Enter that came before the lists: now they are in (or failed, which submit reports).
  createEffect(() => {
    const keepOpen = pendingSubmit()
    if (keepOpen === null || listsLoading()) return
    setPendingSubmit(null)
    untrack(() => void submit(keepOpen))
  })

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void submit(e.altKey)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      props.onClose()
    }
  }

  // Global Esc as a safety net even if focus escapes the input.
  onMount(() => {
    const onGlobal = (e: KeyboardEvent) => {
      if (props.isOpen() && e.key === 'Escape') props.onClose()
    }
    document.addEventListener('keydown', onGlobal)
    onCleanup(() => {
      document.removeEventListener('keydown', onGlobal)
    })
  })

  const money = (n: number) => formatCurrency(n)

  return (
    <div
      ref={overlayRef}
      class={styles.overlay}
      classList={{ [styles.open]: props.isOpen() }}
      // Mounted while shut so it can fade, and inert then: out of the accessibility tree and the
      // tab order, so no screen reader finds a modal dialog nobody can see.
      inert={!props.isOpen()}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      {/* Modal only while open: the bar stays in the page when closed, and an open dialog sends
          a phone's toasts to the top (Toast.module.css). */}
      <div
        ref={barRef}
        class={styles.bar}
        role="dialog"
        aria-modal={props.isOpen() ? 'true' : undefined}
        aria-label={COMMAND_BAR.title}
        onKeyDown={(e) => {
          // Tab stays in the bar, as it does in the dialogs; the bar keeps its own keys.
          if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
            keepTabIn(e, e.currentTarget)
          }
        }}
      >
        <div class={styles.inputRow}>
          <span class={styles.caret}>›</span>
          <input
            ref={inputRef}
            class={styles.input}
            value={input()}
            autocomplete="off"
            spellcheck={false}
            placeholder={example()}
            onInput={(e) => setInput(e.currentTarget.value)}
            onKeyDown={onKeyDown}
            aria-label={COMMAND_BAR.field}
          />
          <Show when={submitting()}>
            <span class={styles.spin} aria-hidden="true" />
          </Show>
        </div>

        <div class={styles.chips}>
          {/* amount */}
          <span class={styles.chip} classList={{ [styles.ghost]: (eAmount() ?? 0) <= 0 }}>
            <Show when={(eAmount() ?? 0) > 0} fallback={COMMAND_BAR.noAmount}>
              <span class={styles.k}>{COMMAND_BAR.amount}</span>
              {money(eAmount() as number)}
            </Show>
          </span>

          {/* type toggle */}
          <span class={styles.toggle}>
            <button
              type="button"
              class={styles.typeBtn}
              classList={{ [styles.on]: eType() === 'expense' }}
              aria-pressed={eType() === 'expense'}
              onClick={() => {
                setTypeOverride('expense')
                setCategoryOverride('auto')
              }}
            >
              {QUICK_ENTRY.expense}
            </button>
            <button
              type="button"
              class={styles.typeBtn}
              classList={{ [styles.on]: eType() === 'income' }}
              aria-pressed={eType() === 'income'}
              onClick={() => {
                setTypeOverride('income')
                setCategoryOverride('auto')
              }}
            >
              {QUICK_ENTRY.income}
            </button>
          </span>

          {/* category */}
          <span class={styles.chip} classList={{ [styles.ghost]: eCategoryId() === null }}>
            <CategoryDot color={eCategory()?.color} />
            <select
              ref={categorySelect}
              class={styles.select}
              value={eCategoryId() === null ? '' : String(eCategoryId())}
              onChange={(e) =>
                setCategoryOverride(e.currentTarget.value ? Number(e.currentTarget.value) : 'auto')
              }
              aria-label={QUICK_ENTRY.category}
            >
              <option value="">{categoryPrompt()}</option>
              <For each={poolCats()}>
                {(c) => (
                  <option value={String(c.id)} selected={c.id === eCategoryId()}>
                    {c.name}
                  </option>
                )}
              </For>
            </select>
            <Show when={props.categories.status() === 'error'}>
              <RetryCategories
                onRetry={() => {
                  props.categories.reload()
                }}
                focusTarget={() => categorySelect}
              />
            </Show>
          </span>

          {/* account */}
          <Show when={accounts().length > 0}>
            <span class={styles.chip}>
              <span class={styles.k}>{COMMAND_BAR.account}</span>
              <select
                class={styles.select}
                value={accountId() === null ? '' : String(accountId())}
                onChange={(e) =>
                  setAccountPick(e.currentTarget.value ? Number(e.currentTarget.value) : null)
                }
                aria-label={QUICK_ENTRY.account}
              >
                <For each={accounts()}>
                  {(a) => (
                    <option value={String(a.id)} selected={a.id === accountId()}>
                      {a.name}
                    </option>
                  )}
                </For>
              </select>
            </span>
          </Show>

          {/* date */}
          <span class={styles.chip}>
            <span class={styles.k}>{COMMAND_BAR.date}</span>
            <input
              class={styles.date}
              type="date"
              value={eDate()}
              onChange={(e) => setDateOverride(e.currentTarget.value || null)}
              aria-label={QUICK_ENTRY.date}
            />
          </span>

          {/* description preview */}
          <Show when={eDescription()}>
            <span class={styles.chip}>
              <span class={styles.k}>{COMMAND_BAR.note}</span>
              {eDescription()}
            </span>
          </Show>

          <Show when={parsed().recurring}>
            {(often) => (
              <span class={styles.chip} title={COMMAND_BAR.repeatsAbout}>
                <span
                  class={styles.swatch}
                  style={{ background: 'var(--accent-secondary, #c9a0ff)' }}
                />
                {COMMAND_BAR.repeats(often())}
              </span>
            )}
          </Show>
        </div>

        <div class={styles.footer}>
          <span class={styles.hint}>
            <kbd class={styles.kbd}>↵</kbd> {COMMAND_BAR.keyAdd}
            <span class={styles.dot}>·</span>
            <kbd class={styles.kbd}>⌥↵</kbd> {COMMAND_BAR.keyAddMore}
            <span class={styles.dot}>·</span>
            <kbd class={styles.kbd}>esc</kbd> {COMMAND_BAR.keyClose}
          </span>
          <button
            type="button"
            class={styles.add}
            disabled={!canSubmit() || submitting()}
            onClick={() => void submit(false)}
          >
            {COMMAND_BAR.add}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function CommandBarDefault(props: CommandBarProps) {
  return <CommandBar {...props} />
}
