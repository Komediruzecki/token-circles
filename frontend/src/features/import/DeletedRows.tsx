/**
 * The imported rows the person deleted, which every later import leaves out (their records are the
 * tombstones of shared/transactionSources.ts). "Import again" lifts one, or all of them: the next
 * import of the row's file or sheet brings it back as a new transaction. Nothing is imported here.
 *
 * The same in both runtimes: GET /api/transaction-sources/deleted lists them, newest deletion
 * first, and POST /api/transaction-sources/restore lifts them, for the profile imports write to.
 * The card stays hidden while there is nothing to list.
 */
import { createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { DELETED_ROWS } from '../../../../shared/transactionSources.messages'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { formatCurrency } from '../../core/api'
import { apiFetch } from '../../core/apiFetch'
import { profileRequestHeaders } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { entityVersion } from '../../core/dataVersions'
import { refetchOnActive } from '../../core/pageVisibility'
import { addToast } from '../../core/toastStore'
import pageStyles from '../Import.module.css'
import styles from './DeletedRows.module.css'
import type { DeletedSourceItem } from '../../../../shared/transactionSources'

/** How many rows one page of the list holds. */
export const DELETED_ROWS_PAGE = 50

/** What "Import again" does, said once in the heading's info. */
export const DELETED_ROWS_INTRO =
  'You deleted these imported transactions, so every import leaves them out. Import again lets a row back in: the next import of its file or sheet brings it back as a new transaction. Nothing is imported until then.'

/** The toast after "Import again". */
export function importAgainToast(restored: number, description: string): string {
  if (restored === 1 && description) {
    return `${description} comes back with the next import of its file or sheet.`
  }
  return `${restored} ${restored === 1 ? 'row comes' : 'rows come'} back with the next import of their files or sheets.`
}

const profileHeaders = (): Record<string, string> => profileRequestHeaders('active')

export function DeletedRows() {
  const state = useAppState()
  const [rows, setRows] = createSignal<DeletedSourceItem[]>([])
  const [total, setTotal] = createSignal(0)
  const [busy, setBusy] = createSignal<number | 'all' | null>(null)

  const load = async (more = false): Promise<void> => {
    const offset = more ? rows().length : 0
    try {
      const res = await apiFetch(
        `/api/transaction-sources/deleted?limit=${DELETED_ROWS_PAGE}&offset=${offset}`,
        { headers: profileHeaders() }
      )
      if (!res.ok) return
      const body = (await res.json()) as { sources?: DeletedSourceItem[]; total?: number }
      const page = Array.isArray(body.sources) ? body.sources : []
      setRows(more ? [...rows(), ...page] : page)
      setTotal(typeof body.total === 'number' ? body.total : page.length)
    } catch {
      // The list is a convenience beside the import: a failed read leaves it as it was.
    }
  }

  // A delete anywhere in the app adds a row here; an import, an undo or Import again takes rows
  // away. Each of those writes bumps one of these.
  refetchOnActive(
    'import',
    () => [
      state.profileVersion,
      entityVersion('transactions'),
      entityVersion('transaction-sources'),
    ],
    () => {
      void load()
    }
  )

  const restore = async (
    body: { ids: number[] } | { all: true },
    key: number | 'all',
    description: string
  ): Promise<void> => {
    setBusy(key)
    try {
      const res = await apiFetch('/api/transaction-sources/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...profileHeaders() },
        body: JSON.stringify(body),
      })
      const answer = (await res.json().catch(() => null)) as {
        restored?: number
        error?: string
      } | null
      if (!res.ok) {
        addToast(answer?.error || 'Those rows could not be let back in. Try again.', 'error')
        return
      }
      const restored = typeof answer?.restored === 'number' ? answer.restored : 0
      addToast(importAgainToast(restored, description), 'success')
      await load()
    } catch {
      addToast('Those rows could not be let back in. Try again.', 'error')
    } finally {
      setBusy(null)
    }
  }

  const importAllAgain = async () => {
    const count = total()
    const ok = await showConfirm(
      'The next import of their files or sheets brings them back as new transactions.',
      {
        title: `Let all ${count} deleted ${count === 1 ? 'row' : 'rows'} import again?`,
        confirmText: 'Import all again',
      }
    )
    if (ok) await restore({ all: true }, 'all', '')
  }

  return (
    <Show when={total() > 0}>
      <section
        class={`${pageStyles.settingsCard} ${styles.card}`}
        data-test-id="deleted-rows"
        aria-labelledby="deleted-rows-title"
      >
        <div class={styles.head}>
          <InfoTipRow>
            <h2 id="deleted-rows-title" class={pageStyles.settingsCardTitle}>
              {DELETED_ROWS.list} ({total()})
            </h2>
            <InfoTip
              label="About deleted rows"
              testId="deleted-rows-info"
              text={DELETED_ROWS_INTRO}
            />
          </InfoTipRow>
          <button
            type="button"
            class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action}`}
            disabled={busy() !== null}
            onClick={() => void importAllAgain()}
            data-test-id="deleted-rows-import-all"
          >
            Import all again
          </button>
        </div>
        <ul class={styles.list}>
          <For each={rows()}>
            {(row) => (
              <li class={styles.row} data-test-id="deleted-row">
                <div class={styles.text}>
                  <span class={styles.description}>{row.raw_description || 'No description'}</span>
                  <span class={styles.meta}>
                    <span class={styles.nowrap}>{formatDate(row.posted_date)}</span>
                    <Show when={row.raw_account}>
                      <span aria-hidden="true"> · </span>
                      <span>{row.raw_account}</span>
                    </Show>
                  </span>
                </div>
                <span class={styles.amount}>
                  {formatCurrency(row.raw_amount, row.raw_currency || undefined)}
                </span>
                <button
                  type="button"
                  class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action}`}
                  disabled={busy() !== null}
                  aria-label={`Import again: ${row.raw_description || 'row'}, ${formatDate(row.posted_date)}`}
                  onClick={() => void restore({ ids: [row.id] }, row.id, row.raw_description)}
                  data-test-id="deleted-row-import-again"
                >
                  {busy() === row.id ? 'Working…' : 'Import again'}
                </button>
              </li>
            )}
          </For>
        </ul>
        <Show when={rows().length < total()}>
          <button
            type="button"
            class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action} ${styles.more}`}
            onClick={() => void load(true)}
            data-test-id="deleted-rows-more"
          >
            Show {Math.min(DELETED_ROWS_PAGE, total() - rows().length)} more
          </button>
        </Show>
      </section>
    </Show>
  )
}
