/**
 * The balances after an import (review M2): each account the import touched, with its balance
 * today, and "Not what your bank shows? Set today's balance". A statement starts from wherever the
 * account stood, so the balance it leaves can differ from the bank's; the figure typed here is set
 * as the balance today, with the entries worked back from it (core/balanceToday.ts), in either
 * storage mode.
 */
import { createEffect, createSignal, Index, on, onMount, Show } from 'solid-js'
import BelowZero, { cardAhead } from '../../components/BelowZero'
import { formatCurrency, showToast } from '../../core/api'
import { balanceToday, setBalanceToday, storedAccounts } from '../../core/balanceToday'
import { entityVersion } from '../../core/dataVersions'
import { gatedSource } from '../../core/pageVisibility'
import { readAmount } from '../../core/typedNumber'
import { WORDS } from '../../core/words.messages'
import pageStyles from '../Import.module.css'
import { IMPORT_AFTER } from './importAfter.messages'
import styles from './ImportBalances.module.css'
import type { JSX } from 'solid-js'
import type { StoredAccount } from '../../core/balanceToday'

/**
 * The accounts an import touched: those whose stored balance moved since `before` (id to balance,
 * read just before it ran), and those it made.
 */
export function touchedSince(
  before: ReadonlyMap<number, number>,
  after: readonly StoredAccount[]
): StoredAccount[] {
  return after.filter((account) => {
    const was = before.get(account.id)
    return was === undefined || Math.abs(was - account.balance) > 0.005
  })
}

/** What the accounts held, by id, for `touchedSince`. */
export async function balancesById(): Promise<Map<number, number>> {
  return new Map((await storedAccounts()).map((account) => [account.id, account.balance]))
}

interface Row {
  account: StoredAccount
  today: number
}

/**
 * `plain`: drawn inside the after-import card (ImportAfter.tsx), which names the list itself, so
 * no card of its own and the heading for assistive tech only.
 */
export function ImportBalances(props: {
  accounts: readonly StoredAccount[]
  plain?: boolean
}): JSX.Element {
  const [rows, setRows] = createSignal<Row[]>([])
  const [editing, setEditing] = createSignal<number | null>(null)
  const [draft, setDraft] = createSignal('')
  // Kept as what says it, so it is worded where it is drawn.
  const [error, setError] = createSignal<(() => string) | null>(null)
  const [saving, setSaving] = createSignal(false)
  let input: HTMLInputElement | undefined
  /** What a card's figure above zero means, while it is one. */
  const ahead = (row: Row) => cardAhead(row.account.type, draft())

  const read = async (accounts: readonly StoredAccount[]): Promise<Row[]> =>
    Promise.all(accounts.map(async (account) => ({ account, today: await balanceToday(account) })))

  onMount(() => {
    void read(props.accounts).then(setRows)
  })

  // Rows that waited at a balance check and came in, or an entry saved elsewhere, move these
  // balances while the list is up: the same accounts, read again as they are stored now.
  const version = gatedSource('import', () => entityVersion('accounts'))
  let turn = 0
  const readAgain = async () => {
    const mine = ++turn
    try {
      const stored = await storedAccounts()
      const next = await read(
        props.accounts.flatMap((account) => stored.find((one) => one.id === account.id) ?? [])
      )
      if (mine === turn) setRows(next)
    } catch {
      // The list keeps the balances it last read.
    }
  }
  createEffect(on(version, () => void readAgain(), { defer: true }))

  const open = (id: number) => {
    setEditing(id)
    setDraft('')
    setError(null)
    queueMicrotask(() => input?.focus())
  }

  const save = async (row: Row) => {
    const figure = readAmount(draft())
    if (draft().trim() === '' || figure === null) {
      setError(() => () => IMPORT_AFTER.balanceUnread({ example: '1240.50' }))
      input?.focus()
      return
    }
    setSaving(true)
    try {
      // The account as stored now, not as the list read it: an entry saved since then moved its
      // balance, and the starting balance worked back from the old one would be off by it.
      const now = (await storedAccounts()).find((account) => account.id === row.account.id)
      await setBalanceToday(now ?? row.account, figure)
      // Read back from what is stored now, so the line shows what the app holds.
      const stored = (await storedAccounts()).find((account) => account.id === row.account.id)
      const next = stored ? await read([stored]) : []
      setRows((all) =>
        all.map((one) => (one.account.id === row.account.id && next[0] ? next[0] : one))
      )
      setEditing(null)
      showToast(
        IMPORT_AFTER.balanceSet({ account: row.account.name, amount: formatCurrency(figure) }),
        'success'
      )
    } catch {
      setError(() => () => IMPORT_AFTER.balanceNotSet)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Show when={props.accounts.length > 0}>
      <section
        class={props.plain ? styles.plain : styles.balances}
        aria-labelledby="import-balances-title"
        data-test-id="import-balances"
      >
        <h2
          id="import-balances-title"
          class={props.plain ? pageStyles.visuallyHidden : styles.title}
        >
          {IMPORT_AFTER.balances}
        </h2>
        <ul class={styles.list}>
          <Index each={rows()}>
            {(row) => (
              <li class={styles.row} data-test-id="import-balance-row">
                <span class={styles.name}>{row().account.name}</span>
                <span class={styles.figure} data-test-id="import-balance-today">
                  {formatCurrency(row().today)}
                </span>
                <Show
                  when={editing() === row().account.id}
                  fallback={
                    <button
                      type="button"
                      class={styles.set}
                      data-test-id="import-balance-set"
                      onClick={() => {
                        open(row().account.id)
                      }}
                    >
                      {IMPORT_AFTER.setBalance}
                    </button>
                  }
                >
                  <form
                    class={styles.form}
                    noValidate
                    onSubmit={(event) => {
                      event.preventDefault()
                      void save(row())
                    }}
                  >
                    <label class={styles.label} for={`import-balance-${row().account.id}`}>
                      {IMPORT_AFTER.bankShows({ account: row().account.name })}
                    </label>
                    <div class={styles.amount}>
                      <input
                        ref={input}
                        id={`import-balance-${row().account.id}`}
                        class={styles.input}
                        data-test-id="import-balance-input"
                        type="text"
                        inputmode="decimal"
                        autocomplete="off"
                        placeholder="0.00"
                        aria-invalid={error() !== null}
                        aria-describedby={
                          error() !== null
                            ? `import-balance-${row().account.id}-error`
                            : ahead(row())
                              ? `import-balance-${row().account.id}-hint`
                              : undefined
                        }
                        value={draft()}
                        onInput={(event) => {
                          setDraft(event.currentTarget.value)
                          setError(null)
                        }}
                      />
                      <BelowZero
                        type={row().account.type}
                        value={draft()}
                        onInput={(value) => {
                          setDraft(value)
                          setError(null)
                        }}
                        field={() => input}
                        testId="import-balance-below"
                      />
                    </div>
                    <Show when={error()}>
                      <p
                        id={`import-balance-${row().account.id}-error`}
                        class={styles.error}
                        data-test-id="import-balance-error"
                      >
                        {error()?.()}
                      </p>
                    </Show>
                    <Show when={error() === null && ahead(row())}>
                      {(words) => (
                        <p id={`import-balance-${row().account.id}-hint`} class={styles.hint}>
                          {words()}
                        </p>
                      )}
                    </Show>
                    <button
                      type="submit"
                      class={`${pageStyles.btn} ${pageStyles.btnPrimary} ${styles.button}`}
                      data-test-id="import-balance-save"
                      disabled={saving()}
                    >
                      {WORDS.save}
                    </button>
                    <button
                      type="button"
                      class={`${pageStyles.btn} ${pageStyles.btnGhost} ${styles.button}`}
                      onClick={() => setEditing(null)}
                    >
                      {WORDS.cancel}
                    </button>
                  </form>
                </Show>
              </li>
            )}
          </Index>
        </ul>
      </section>
    </Show>
  )
}
