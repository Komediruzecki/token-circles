/**
 * Rows waiting at a balance check (L4a, shared/checkedPeriod.ts): an import left them out because
 * each is dated inside a check that counts, and importing it would change that check. Each row
 * offers Import anyway and Skip, and the list offers both for all its rows. Import anyway asks
 * first, in the soft lock's words, before the check changes; Skip keeps the row out of later
 * imports too, as a deleted row is.
 *
 * Shown after an import (ImportAfter.tsx) and in an account's Balance check (BalanceCheck.tsx),
 * until Transfers to check gives the rows their own page.
 */
import { createSignal, For, Show } from 'solid-js'
import { checkDayLabel } from '../../../shared/balanceAnchors'
import { Writable } from '../components/WriteGate'
import { formatCurrency, toast } from '../core/api'
import { isAnswerLost, plainMessage } from '../core/apiError'
import {
  IMPORT_KEPT,
  importedLine,
  importWaiting,
  skippedLine,
  skipWaiting,
  stillWaitingLine,
} from '../core/checkedPeriod'
import styles from './WaitingRows.module.css'
import type { CheckedPeriodItemView, CheckedPeriodResult } from '../../../shared/checkedPeriod'
import type { WaitingChoice } from '../core/checkedPeriod'

/** The accounts a row moves money between, as it reads: "Everyday", "Everyday to Jar". */
export function waitingAccounts(item: CheckedPeriodItemView): string {
  if (item.from_account && item.to_account) return `${item.from_account} to ${item.to_account}`
  return item.from_account ?? item.to_account ?? ''
}

/** The row's amount with the sign of its account's side: money out, money in, or a move. */
export function waitingAmount(item: CheckedPeriodItemView): string {
  const amount = formatCurrency(item.amount, item.currency || undefined)
  if (item.from_account_id !== null && item.to_account_id === null) return `-${amount}`
  if (item.to_account_id !== null && item.from_account_id === null) return `+${amount}`
  return amount
}

/** What is running: one row's Import anyway or Skip (`import:7`), or one for all the rows. */
type Busy = string | null

export function WaitingRows(props: {
  /** One line per check the rows wait at: "2 rows wait at your 30 Nov 2026 check on Everyday." */
  lines: readonly string[]
  /** The rows still waiting, oldest first. */
  items: readonly CheckedPeriodItemView[]
  /** Which rows Import all anyway and Skip all take. */
  all: WaitingChoice
  /** The ids whose wait an action ended. */
  onActed: (ids: number[]) => void
  testId: string
}) {
  const [busy, setBusy] = createSignal<Busy>(null)

  const done = (result: CheckedPeriodResult, line: string) => {
    toast(line, 'success')
    const still = stillWaitingLine(result)
    if (still) toast(still, 'warning')
    props.onActed(result.items.map((item) => item.id))
  }

  /** Saved with its answer lost (core/apiError.ts): no counts to say, and the list is read again. */
  const doneWithoutAnswer = (line: string) => {
    toast(line, 'success')
    props.onActed([])
  }

  const importRows = async (choice: WaitingChoice, mark: Busy) => {
    setBusy(mark)
    try {
      const answer = await importWaiting(choice)
      if (answer.kept) toast(IMPORT_KEPT, 'info')
      else if (isAnswerLost(answer.value)) doneWithoutAnswer('Imported the rows.')
      else done(answer.value, importedLine(answer.value))
    } catch (err) {
      toast(plainMessage(err, "Couldn't import the rows. Nothing changed."), 'error')
    } finally {
      setBusy(null)
    }
  }

  const skipRows = async (choice: WaitingChoice, mark: Busy) => {
    setBusy(mark)
    try {
      const result = await skipWaiting(choice)
      if (isAnswerLost(result)) doneWithoutAnswer('Skipped the rows.')
      else done(result, skippedLine(result))
    } catch (err) {
      toast(plainMessage(err, "Couldn't skip the rows. Nothing changed."), 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div class={styles.block} data-test-id={props.testId}>
      <ul class={styles.lines}>
        <For each={props.lines}>
          {(line) => (
            <li class={styles.line} data-test-id="waiting-line">
              {line}
            </li>
          )}
        </For>
      </ul>
      <ul class={styles.list}>
        <For each={props.items}>
          {(item) => {
            const name = () => item.description || 'No description'
            const day = () => checkDayLabel(item.date)
            return (
              <li class={styles.row} data-test-id="waiting-row">
                <div class={styles.text}>
                  <span class={styles.description}>{name()}</span>
                  <span class={styles.meta}>
                    <span class={styles.nowrap}>{day()}</span>
                    <Show when={waitingAccounts(item)}>
                      {(accounts) => (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{accounts()}</span>
                        </>
                      )}
                    </Show>
                  </span>
                </div>
                <span class={styles.amount}>{waitingAmount(item)}</span>
                <Writable>
                  <div class={styles.actions}>
                    <button
                      type="button"
                      class={styles.button}
                      disabled={busy() !== null}
                      aria-label={`Import anyway: ${name()}, ${day()}`}
                      data-test-id="waiting-row-import"
                      onClick={() => void importRows({ ids: [item.id] }, `import:${item.id}`)}
                    >
                      {busy() === `import:${item.id}` ? 'Working…' : 'Import anyway'}
                    </button>
                    <button
                      type="button"
                      class={styles.button}
                      disabled={busy() !== null}
                      aria-label={`Skip: ${name()}, ${day()}`}
                      data-test-id="waiting-row-skip"
                      onClick={() => void skipRows({ ids: [item.id] }, `skip:${item.id}`)}
                    >
                      {busy() === `skip:${item.id}` ? 'Working…' : 'Skip'}
                    </button>
                  </div>
                </Writable>
              </li>
            )
          }}
        </For>
      </ul>
      <Show when={props.items.length > 1}>
        <Writable>
          <div class={`${styles.actions} ${styles.all}`}>
            <button
              type="button"
              class={styles.button}
              disabled={busy() !== null}
              data-test-id="waiting-import-all"
              onClick={() => void importRows(props.all, 'import-all')}
            >
              {busy() === 'import-all' ? 'Working…' : 'Import all anyway'}
            </button>
            <button
              type="button"
              class={styles.button}
              disabled={busy() !== null}
              data-test-id="waiting-skip-all"
              onClick={() => void skipRows(props.all, 'skip-all')}
            >
              {busy() === 'skip-all' ? 'Working…' : 'Skip all'}
            </button>
          </div>
        </Writable>
      </Show>
    </div>
  )
}
