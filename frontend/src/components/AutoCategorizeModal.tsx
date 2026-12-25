/**
 * Auto-categorize: gives a category to the entries that have none.
 *
 * Uncategorized rows come from imports (a gated category name imports with category_id null);
 * the app itself will not create one. So the person looking at this list is looking at rows they
 * did NOT type in, which is why every row carries its metadata (date, signed amount, account)
 * and not just a description. A bare description off someone's bank statement ("411111XXXXXX1111,
 * Revolut**3333* Dublin") identifies nothing. A press on it shows all of it.
 *
 * A row is the entry at the left and its category at the right:
 *  - a mapping match suggests one, taken with one press (or all of them at once);
 *  - no match: a field to pick one, so "no suggestion" is not "no way forward".
 *
 * Picking and applying are separate. The foot says "Apply N" and that is the only thing that
 * writes: an earlier version applied on the row click AND again from the foot, so the label
 * lied in both directions.
 *
 * A pick that does not save is said so, and stays picked for the next Apply. The modal used to
 * close the same way whatever came back, so a refused pick looked like a saved one until the row
 * turned up uncategorized again.
 *
 * An import can leave thousands. The rows are drawn as the list is scrolled (ROWS_AT_ONCE).
 */
import { createEffect, createMemo, createSignal, For, Match, on, Show, Switch } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { formatFixed, formatNumber } from '../../../shared/i18n/format'
import { api, formatCurrency, getLocalCurrency, toast } from '../core/api'
import { asOneWrite } from '../core/dataVersions'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocusWhile } from '../utils/dialogFocus'
import { AUTO_CATEGORIZE } from './autoCategorize.messages'
import styles from './AutoCategorizeModal.module.css'
import type { CategoryMapping } from '../types/models'
import type { ReadState } from './Figure'

/** Rows drawn when it opens, and added each time the list is scrolled near its end. */
const ROWS_AT_ONCE = 60
/** How near, in px: about ten rows. */
const NEAR_THE_END = 640

export interface AutoCategorizeTransaction {
  id: number
  description: string
  date?: string
  amount?: number
  currency?: string
  type?: string
  account_id?: number | null
  transfer_account_id?: number | null
  means_of_payment?: string | null
}

export interface AutoCategorizeModalProps {
  isOpen: () => boolean
  onClose: () => void
  uncategorizedTransactions: () => AutoCategorizeTransaction[]
  /** Their read: only one that answered says that none are left. Without it, they are in. */
  read?: () => ReadState
  onRetry?: () => void
  /**
   * Categories on offer for the manual pick, filtered to the row's type where known. The
   * transactions' own profile's: an edit refuses another profile's category.
   */
  categories?: () => Array<{ id: number; name: string; type?: string }>
  /** Resolve an account id to its display name for the row's metadata line. */
  accountName?: (id: number) => string | undefined
  /** Write one pick. Throws when it did not save. */
  onApply: (transactionId: number, categoryId: number) => void | Promise<void>
}

export function AutoCategorizeModal(props: AutoCategorizeModalProps) {
  const [categoryMappings, setCategoryMappings] = createSignal<CategoryMapping[]>([])
  const [loading, setLoading] = createSignal(false)
  const [applying, setApplying] = createSignal(false)
  const [pendingUpdates, setPendingUpdates] = createSignal<Record<number, number>>({})
  const [drawn, setDrawn] = createSignal(ROWS_AT_ONCE)
  createEffect(() => {
    if (props.isOpen()) {
      void loadCategoryMappings()
      setPendingUpdates({})
      setDrawn(ROWS_AT_ONCE)
    }
  })

  const loadCategoryMappings = async () => {
    setLoading(true)
    try {
      const mappings = await api.getCategoryMappings()
      setCategoryMappings(mappings)
    } catch (error) {
      console.error('Failed to load category mappings:', error)
    } finally {
      setLoading(false)
    }
  }

  /** What each mapping suggests, by its pattern in lower case; of two that are the same, the first. */
  const byPattern = createMemo(() => {
    const map = new Map<string, { category_id: number; category_name: string }>()
    for (const { pattern, category_id, category_name } of categoryMappings()) {
      const words = pattern.toLowerCase()
      if (category_name && !map.has(words)) map.set(words, { category_id, category_name })
    }
    return map
  })
  const findMatchingCategory = (description: string) => byPattern().get(description.toLowerCase())

  /** Pick a category. Nothing is written until Apply. */
  const stage = (transactionId: number, categoryId: number | null) => {
    setPendingUpdates((prev) => {
      const next = { ...prev }
      if (categoryId === null) delete next[transactionId]
      else next[transactionId] = categoryId
      return next
    })
  }

  const stageAllMatches = () => {
    setPendingUpdates((prev) => {
      const next = { ...prev }
      for (const tx of suggested()) {
        if (tx.id in next) continue
        const match = findMatchingCategory(tx.description)
        if (match) next[tx.id] = match.category_id
      }
      return next
    })
  }

  const applyAll = async () => {
    if (applying() || stagedCount() === 0) return
    setApplying(true)
    const staged = Object.entries(pendingUpdates())
    const failed: Record<number, number> = {}
    try {
      // Sequential on purpose: fifty parallel PUTs against one profile is how optimistic-concurrency
      // conflicts get manufactured. One write as far as the data counters go, so everything
      // following them reloads once for the batch rather than once per row. A pick that fails
      // does not stop the rest: each row is its own write.
      await asOneWrite(async () => {
        for (const [transactionId, categoryId] of staged) {
          try {
            await props.onApply(Number(transactionId), categoryId)
          } catch (error) {
            console.error('Failed to apply category:', error)
            failed[Number(transactionId)] = categoryId
          }
        }
      })
    } finally {
      setApplying(false)
    }
    const failures = Object.keys(failed).length
    if (failures === 0) {
      props.onClose()
      return
    }
    // What saved leaves the list as it reloads. What did not stays picked, so Apply tries it again.
    setPendingUpdates(failed)
    toast(
      AUTO_CATEGORIZE.someFailed({
        failed: formatNumber(failures),
        n: formatNumber(staged.length),
      }),
      'error'
    )
  }

  const uncategorized = createMemo(() => props.uncategorizedTransactions())
  const shown = createMemo(() => uncategorized().slice(0, drawn()))
  const suggested = createMemo(() =>
    uncategorized().filter((tx) => findMatchingCategory(tx.description))
  )
  /** Whether a suggestion is left to use. */
  const someUnused = createMemo(() => suggested().some((tx) => !(tx.id in pendingUpdates())))
  const stagedCount = createMemo(() => Object.keys(pendingUpdates()).length)

  /** The list, or why there is none. */
  const state = (): 'loading' | 'failed' | 'nothing' | 'list' => {
    const read = props.read?.() ?? 'ready'
    if (read === 'failed') return 'failed'
    if (read === 'waiting' || loading()) return 'loading'
    return uncategorized().length === 0 ? 'nothing' : 'list'
  }

  const drawMore = (list: HTMLElement) => {
    if (drawn() >= uncategorized().length) return
    if (list.scrollHeight - list.scrollTop - list.clientHeight > NEAR_THE_END) return
    setDrawn((n) => n + ROWS_AT_ONCE)
  }

  const money = (tx: AutoCategorizeTransaction) => {
    if (tx.amount === undefined || tx.amount === null) return null
    let formatted: string
    try {
      formatted = formatCurrency(Math.abs(tx.amount), tx.currency || getLocalCurrency())
    } catch {
      formatted = formatFixed(Math.abs(tx.amount), 2)
    }
    return tx.type === 'expense'
      ? `−${formatted}`
      : tx.type === 'income'
        ? `+${formatted}`
        : formatted
  }

  /** "Erste Current" for a plain row; "Erste Current → Revolut" for a transfer. */
  const accountLine = (tx: AutoCategorizeTransaction) => {
    const name = (id?: number | null) =>
      id !== undefined && id !== null ? props.accountName?.(id) : undefined
    const from = name(tx.account_id) ?? tx.means_of_payment ?? undefined
    const to = name(tx.transfer_account_id)
    if (from && to) return AUTO_CATEGORIZE.fromTo({ from, to })
    return from ?? to ?? null
  }

  /** The account they are all of, said once over the list. Undefined where there are several. */
  const oneAccount = createMemo(() => {
    const lines = new Set(uncategorized().map(accountLine))
    return lines.size === 1 ? [...lines][0] : undefined
  })

  /** Categories a row can take: its own type's where the type is known, all otherwise. */
  const categoriesFor = (tx: AutoCategorizeTransaction) => {
    const all = props.categories?.() ?? []
    if (tx.type === 'income' || tx.type === 'expense') {
      const typed = all.filter((c) => c.type === tx.type)
      return typed.length > 0 ? typed : all
    }
    return all
  }

  // Stays on the page while shut: focus goes in each time it opens and back each time it shuts.
  let modalRef: HTMLDivElement | undefined
  useSheetViewport(props.isOpen)
  dialogFocusWhile(props.isOpen, () => modalRef, {
    onEscape: () => {
      props.onClose()
    },
  })

  // A button that leaves once it is pressed (Try again as the read sets out, and the one for all
  // suggestions with the last of them) would drop the focus to the page behind.
  createEffect(
    on(
      [state, someUnused],
      () => {
        queueMicrotask(() => {
          if (props.isOpen() && document.activeElement === document.body)
            modalRef?.focus({ preventScroll: true })
        })
      },
      { defer: true }
    )
  )

  const Row = (row: { tx: AutoCategorizeTransaction }) => {
    const tx = () => row.tx
    const matching = createMemo(() => findMatchingCategory(tx().description))
    const staged = () => pendingUpdates()[tx().id]
    const [whole, setWhole] = createSignal(false)
    return (
      <li class={styles.row} data-test-id="auto-cat-row">
        {/* A name that is cut off: a press shows all of it, as does the keyboard's focus in the row. A
            screen reader reads all of it as it is. */}
        <div
          class={styles.info}
          classList={{ [styles.whole]: whole() }}
          onClick={() => setWhole((v) => !v)}
        >
          <p class={styles.name} title={tx().description}>
            {tx().description}
          </p>
          {/* The metadata that actually identifies an imported row: when, how much, and which
              account it touched, where they are of several. */}
          <p class={styles.meta} data-test-id="auto-cat-meta">
            <Show when={tx().date}>
              <span>{formatDate(tx().date)}</span>
            </Show>
            <Show when={money(tx())}>
              <span class={styles.amount}>{money(tx())}</span>
            </Show>
            <Show when={oneAccount() === undefined && accountLine(tx())}>
              <span class={styles.account}>{accountLine(tx())}</span>
            </Show>
          </p>
        </div>
        <Show
          when={matching()}
          fallback={
            /* No suggestion is not a dead end: pick one by hand. */
            <select
              class={styles.pick}
              classList={{ [styles.picked]: staged() !== undefined }}
              data-test-id="auto-cat-manual-select"
              aria-label={AUTO_CATEGORIZE.categoryOf({ name: tx().description })}
              disabled={applying()}
              onChange={(e) => {
                const v = e.currentTarget.value
                stage(tx().id, v ? Number(v) : null)
              }}
            >
              <option value="">{AUTO_CATEGORIZE.category}</option>
              <For each={categoriesFor(tx())}>
                {(c) => (
                  <option value={c.id} selected={staged() === c.id}>
                    {c.name}
                  </option>
                )}
              </For>
            </select>
          }
        >
          {(match) => (
            <button
              class={styles.use}
              type="button"
              data-test-id="auto-cat-use"
              aria-pressed={staged() !== undefined}
              aria-label={AUTO_CATEGORIZE.use({
                category: match().category_name,
                name: tx().description,
              })}
              disabled={applying()}
              onClick={() => {
                stage(tx().id, staged() === undefined ? match().category_id : null)
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d={staged() === undefined ? 'M12 5v14M5 12h14' : 'M20 6 9 17l-5-5'} />
              </svg>
              <span class={styles.useName}>{match().category_name}</span>
            </button>
          )}
        </Show>
      </li>
    )
  }

  return (
    <div class={styles.overlay} classList={{ [styles.isOpen]: props.isOpen() }}>
      {/* Modal only while open: it stays in the page when closed. */}
      <div
        class={styles.modal}
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal={props.isOpen() ? 'true' : undefined}
        aria-labelledby="auto-categorize-heading"
        // Shut, it reads nothing and waits for nothing.
        aria-busy={props.isOpen() && (applying() || state() === 'loading') ? 'true' : undefined}
        data-test-id="auto-cat-modal"
      >
        <div class={styles.header}>
          <h2 class={styles.title} id="auto-categorize-heading">
            {AUTO_CATEGORIZE.title}
          </h2>
          <button
            class={styles.closeButton}
            onClick={props.onClose}
            disabled={applying()}
            type="button"
            aria-label={WORDS.close}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <Switch>
          <Match when={state() === 'loading'}>
            <p class={styles.state} role="status">
              {AUTO_CATEGORIZE.loading}
            </p>
          </Match>
          <Match when={state() === 'failed'}>
            <p class={styles.state} role="alert" data-test-id="auto-cat-failed">
              {AUTO_CATEGORIZE.notLoaded}
            </p>
          </Match>
          <Match when={state() === 'nothing'}>
            <p class={styles.state} data-test-id="auto-cat-nothing">
              {AUTO_CATEGORIZE.nothingLeft}
            </p>
          </Match>
          <Match when={state() === 'list'}>
            <div class={styles.over}>
              <p class={styles.common}>
                <span data-test-id="auto-cat-count">
                  {AUTO_CATEGORIZE.count(uncategorized().length, {
                    n: formatNumber(uncategorized().length),
                  })}
                </span>
                <Show when={oneAccount()}>
                  <span data-test-id="auto-cat-account">{oneAccount()}</span>
                </Show>
              </p>
              <Show when={someUnused()}>
                <button
                  class={styles.useAll}
                  type="button"
                  data-test-id="auto-cat-select-matches"
                  disabled={applying()}
                  onClick={stageAllMatches}
                >
                  {AUTO_CATEGORIZE.useAll(suggested().length, {
                    n: formatNumber(suggested().length),
                  })}
                </button>
              </Show>
            </div>
            <div
              class={styles.scroll}
              onScroll={(e) => {
                drawMore(e.currentTarget)
              }}
            >
              {/* By entry, not by place: a pick is kept apart from the entries, so none is made anew as it
                  is changed, and one that saved leaves without its field turning into the next one's. */}
              <ul class={styles.list}>
                <For each={shown()}>{(tx) => <Row tx={tx} />}</For>
              </ul>
            </div>
          </Match>
        </Switch>

        <div class={styles.footer}>
          <Show
            when={state() !== 'nothing'}
            fallback={
              <button
                class={styles.mainButton}
                onClick={props.onClose}
                data-test-id="auto-cat-done"
                type="button"
              >
                {AUTO_CATEGORIZE.done}
              </button>
            }
          >
            <button
              class={styles.cancelButton}
              onClick={props.onClose}
              disabled={applying()}
              type="button"
            >
              {WORDS.cancel}
            </button>
            <Show
              when={state() !== 'failed'}
              fallback={
                <button
                  class={styles.mainButton}
                  onClick={() => props.onRetry?.()}
                  data-test-id="auto-cat-retry"
                  type="button"
                >
                  {WORDS.tryAgain}
                </button>
              }
            >
              {/* Busy, it is not disabled: that would drop the focus to the page. */}
              <button
                class={styles.mainButton}
                onClick={() => void applyAll()}
                disabled={stagedCount() === 0}
                aria-disabled={applying() ? 'true' : undefined}
                data-test-id="auto-cat-apply"
                type="button"
              >
                {applying()
                  ? AUTO_CATEGORIZE.applying
                  : stagedCount() === 0
                    ? AUTO_CATEGORIZE.apply
                    : AUTO_CATEGORIZE.applySome({ n: formatNumber(stagedCount()) })}
              </button>
            </Show>
          </Show>
        </div>
      </div>
    </div>
  )
}

export default function AutoCategorizeModalDefault(props: AutoCategorizeModalProps) {
  return <AutoCategorizeModal {...props} />
}
