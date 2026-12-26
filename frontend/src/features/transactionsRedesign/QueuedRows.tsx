/**
 * QueuedRows — the quick entries waiting on this device (core/entryQueue.ts), at the top of the
 * Transactions list, drawn as the list draws its rows, newest first, under a heading that says what
 * they wait for. Reported on an iPhone in airplane mode: an entry added offline was kept and sent
 * later, but the list did not show it until it was sent.
 *
 * - **Only what the list would show.** Each entry is read as a row of the list (no tags, not
 *   reconciled) and asked the list's own filter rule (shared/transactionPage.ts
 *   matchesPageFilters, with the query as the server reads it), so a filter or a search that would
 *   hide its row hides it, and the profiles on screen are the list's. None left, no heading.
 * - **Names.** A category's and an account's come from the page's own lists; opened offline, those
 *   never loaded, so from the copy the quick entries keep on this device (core/entryQueueWrites.ts
 *   keptQuickList); when neither has it, that part is left out rather than guessed.
 * - **Outside the list's counts.** Totals, counts and charts are the server's, and do not include
 *   them. The block sits outside the list's panel, so it shows while the list loads, failed to
 *   load (offline) or is empty.
 * - **Hand-over.** A sent entry leaves the waiting list as its send is answered, and the list reads
 *   its row a moment later (the write marks the list out of date, core/dataVersions.ts). The sender
 *   notes it as landed first (core/entryQueue.ts landedEntries), and it stays here until the row
 *   with its id is among the list's rows, or the list has finished reading since (the row may be
 *   filtered out, or below what is loaded), or LANDED_HOLD_MS passed. Never in both at once, and
 *   never in neither while the list reads.
 * - **A press** anywhere on a row opens the waiting entries' Review, where one is fixed or dropped.
 *
 * Local-first never waits (its own runtime always answers): nothing here.
 */
import { createEffect, createMemo, For, on, onCleanup, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import {
  matchesPageFilters,
  readTransactionPageQuery,
  transactionPageParams,
} from '../../../../shared/transactionPage'
import { getCategorySvg, iconSvgByKey } from '../../components/CategoryIcon'
import { WAITING } from '../../components/waitingEntries.messages'
import { entryStatus } from '../../components/waitingEntryStatus'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { getProfiles } from '../../core/appStore'
import { connection } from '../../core/connectivity'
import { txBaseValue } from '../../core/currency'
import {
  entryQueueOwner,
  forgetLanded,
  LANDED_HOLD_MS,
  landedEntries,
  openWaitingEntries,
  waitingEntries,
} from '../../core/entryQueue'
import { keptQuickList } from '../../core/entryQueueWrites'
import { keyedRows } from '../../core/keyedRows'
import { isTotalsOnly } from '../../core/profileAccess'
import { getStorageMode } from '../../core/storage/storageFactory'
import own from './QueuedRows.module.css'
import { LIST } from './transactionList.messages'
import styles from './TransactionsRedesign.module.css'
import type { Accessor } from 'solid-js'
import type { PageLookups, PageRow } from '../../../../shared/transactionPage'
import type { WaitingEntry } from '../../core/entryQueue'
import type { BaseQuery } from './transactionPager'

/** A category or an account as the page lists it. */
interface Named {
  id: number
  name: string
  profile_id?: number | null
  icon?: string | null
  exclude_from_totals?: unknown
}

export interface QueuedRowsProps {
  /** The list's filters (TransactionsRedesign baseQuery). */
  query: BaseQuery
  /** The profile writes go to: the only one whose rows count as uncategorised. */
  activeProfileId: number
  /** The profiles whose rows the list shows. */
  profileIds: readonly number[]
  /** The page's own categories and accounts, empty when they could not be read. */
  categories: readonly Named[]
  accounts: readonly Named[]
  mobile: boolean
  /** The rows the list holds now. */
  listRows: readonly { id: number }[]
  /** Resolves once the list has no read out and none waiting its turn. */
  listSettled: () => Promise<void>
}

/** A waiting entry as a row of the list: no tags, not reconciled, its own profile's. */
type QueuedRow = PageRow & {
  amount: number
  amount_local?: number | null
  currency?: string | null
  category_name: string | null
}

interface Shown {
  entry: WaitingEntry
  row: QueuedRow
  category: Named | undefined
  /** The account's name; undefined when no list has it, null when the entry names none. */
  account: string | null | undefined
}

/** `name` of `rows` with `id`, the profile's own, from the page or else from the kept copy. */
function lookUp(
  rows: readonly Named[],
  list: 'categories' | 'accounts',
  id: number,
  profileId: number
): Named | undefined {
  const own = rows.find(
    (row) =>
      row.id === id &&
      (row.profile_id === undefined || row.profile_id === null || row.profile_id === profileId)
  )
  if (own !== undefined) return own
  const account = entryQueueOwner()
  if (account === null) return undefined
  const kept = keptQuickList(account, profileId, list)?.find((row) => row.id === id)
  return kept === undefined ? undefined : (kept as unknown as Named)
}

export default function QueuedRows(props: QueuedRowsProps) {
  const online = () => connection() === 'online'

  // Landed entries whose rows the list has not read yet, by key. A landed one is let go once its
  // row is among the list's rows, once the list has settled since it landed, or at LANDED_HOLD_MS.
  createEffect(
    on(landedEntries, (landed) => {
      for (const one of landed) {
        const key = one.entry.key
        let gone = false
        const release = () => {
          if (gone) return
          gone = true
          forgetLanded(key)
        }
        // The write that sent it marked the list out of date; the read it started ends here.
        void props.listSettled().then(release, release)
        const timer = setTimeout(release, Math.max(0, one.at + LANDED_HOLD_MS - Date.now()))
        onCleanup(() => {
          gone = true
          clearTimeout(timer)
        })
      }
    })
  )

  const query = createMemo(() =>
    readTransactionPageQuery(transactionPageParams({ ...props.query, limit: 1 }))
  )

  const shown = createMemo<Shown[]>(() => {
    if (getStorageMode() !== 'self-hosted') return []
    const listed = new Set(props.listRows.map((row) => row.id))
    const waiting = waitingEntries()
    const keys = new Set(waiting.map((entry) => entry.key))
    const leaving = landedEntries()
      .filter((one) => !keys.has(one.entry.key) && (one.id === null || !listed.has(one.id)))
      .map((one) => one.entry)
    const onScreen = new Set(props.profileIds)
    const totalsOnly = new Set(
      getProfiles()
        .filter(isTotalsOnly)
        .map((profile) => profile.id)
    )
    const out: Shown[] = []
    for (const entry of [...waiting, ...leaving]) {
      if (!onScreen.has(entry.profileId) || totalsOnly.has(entry.profileId)) continue
      const body = entry.body
      const category =
        typeof body.category_id === 'number'
          ? lookUp(props.categories, 'categories', body.category_id, entry.profileId)
          : undefined
      const accountRow =
        typeof body.account_id === 'number'
          ? lookUp(props.accounts, 'accounts', body.account_id, entry.profileId)
          : undefined
      const row: QueuedRow = {
        ...body,
        id: 0,
        profile_id: entry.profileId,
        reconciled: 0,
        transfer_account_id: body.transfer_account_id ?? null,
        category_name: category?.name ?? null,
      }
      const lookups: PageLookups<QueuedRow> = {
        activeProfileId: props.activeProfileId,
        categoryOf: () => category,
        accountName: (_row, id) => (id === body.account_id ? accountRow?.name : undefined),
        tagsOf: () => [],
        nettedGroups: new Set<string>(),
      }
      if (!matchesPageFilters(row, query(), lookups)) continue
      const account =
        typeof body.account_id === 'number'
          ? accountRow?.name
          : body.means_of_payment?.trim() || null
      out.push({ entry, row, category, account })
    }
    // Newest first, as the list's own order puts what was just added.
    return out.sort((a, b) => b.entry.madeAt - a.entry.madeAt)
  })

  // The list's rows, the names and what waits are read again and again: a row stays while its
  // entry does, and with it the focus that comes back to it from Review.
  const rows = keyedRows(shown, (item) => item.entry.key)

  const heading = () => {
    // All of them refused: none goes before it is fixed.
    if (shown().every((item) => item.entry.refused !== undefined)) return LIST.notSaved
    return online() ? WAITING.toBeSent : WAITING.forConnection
  }

  const status = (entry: WaitingEntry) => entryStatus(entry, online())

  const categoryLabel = (item: Shown): string | undefined => {
    if (item.row.type === 'transfer') return LIST.transfer
    if (typeof item.row.category_id !== 'number') return LIST.noCategory
    return item.category?.name
  }

  const accountLabel = (item: Shown): string | undefined =>
    item.account === null ? LIST.noAccount : item.account

  const glyph = (item: Shown, size: number) =>
    getCategorySvg(item.category?.name || 'Uncategorized', size, item.category?.icon ?? null)

  const amount = (item: Shown) =>
    formatCurrency(Math.abs(txBaseValue(item.row)), getLocalCurrency())
  const signedAmount = (item: Shown): string => {
    if (item.row.type === 'income') return `+${amount(item)}`
    if (item.row.type === 'transfer') return amount(item)
    return `-${amount(item)}`
  }

  const description = (item: Shown) => item.row.description || LIST.untitled
  const date = (item: Shown) => formatDate(item.row.date, 'dayMonth')
  const label = (item: Shown) => {
    const said = status(item.entry)
    return LIST.waiting({
      what: description(item),
      amount: amount(item),
      state: `${said.charAt(0).toLowerCase()}${said.slice(1)}`,
    })
  }

  const stateGlyph = (item: Shown) => (
    <span
      class={own.state}
      classList={{ [own.stateRefused]: item.entry.refused !== undefined }}
      aria-hidden="true"
      data-test-id="queued-row-state"
    >
      {iconSvgByKey(item.entry.refused === undefined ? 'clock' : 'alert-circle', 16)}
    </span>
  )

  const tone = (item: Shown) => ({
    [styles.toneIncome]: item.row.type === 'income',
    [styles.toneExpense]: item.row.type === 'expense',
    [styles.toneTransfer]: item.row.type === 'transfer',
  })

  const mobileLine2 = (item: Shown) =>
    [categoryLabel(item), accountLabel(item), date(item)]
      .filter((part): part is string => typeof part === 'string' && part !== '')
      .join(' · ')

  const renderMobile = (item: Accessor<Shown>, index: Accessor<number>) => (
    <li class={own.item}>
      <button
        type="button"
        class={`${styles.txRowMobile} ${own.rowButton}`}
        classList={{
          [styles.mRowFirst]: index() === 0,
          [styles.mRowLast]: index() === shown().length - 1,
        }}
        aria-label={label(item())}
        data-test-id="queued-row"
        onClick={openWaitingEntries}
      >
        <span class={styles.txTile} aria-hidden="true">
          {glyph(item(), 16)}
        </span>
        <span class={styles.txMid}>
          <span class={styles.txLine1}>
            <span class={`${styles.txTitleBtn} ${own.title}`}>{description(item())}</span>
            {stateGlyph(item())}
          </span>
          <Show
            when={item().entry.refused !== undefined}
            fallback={<span class={styles.txLine2}>{mobileLine2(item())}</span>}
          >
            <span class={`${styles.txLine2} ${own.refused}`} data-test-id="queued-row-refused">
              {status(item().entry)}
            </span>
          </Show>
        </span>
        <span class={styles.txRight}>
          <span class={styles.txAmount} classList={tone(item())}>
            {signedAmount(item())}
          </span>
        </span>
      </button>
    </li>
  )

  const renderDesktop = (item: Accessor<Shown>) => (
    <li class={own.item}>
      <button
        type="button"
        class={own.ledgerRow}
        aria-label={label(item())}
        data-test-id="queued-row"
        onClick={openWaitingEntries}
      >
        <span class={own.cell} />
        <span class={`${own.cell} ${styles.dateCell}`}>
          <span class={styles.dateCellInner}>
            {stateGlyph(item())}
            <span>{date(item())}</span>
          </span>
        </span>
        <span class={own.cell}>
          <span class={`${styles.descBtn} ${own.descText}`}>{description(item())}</span>
          <Show when={item().entry.refused !== undefined}>
            <span class={`${own.refusedLine} ${own.refused}`} data-test-id="queued-row-refused">
              {status(item().entry)}
            </span>
          </Show>
        </span>
        <span class={own.cell}>
          <span class={styles.catCell}>
            <span class={styles.catIconSm} aria-hidden="true">
              {glyph(item(), 14)}
            </span>
            <span
              class={styles.catLabel}
              classList={{
                [styles.catLabelMuted]:
                  item().row.type !== 'transfer' && typeof item().row.category_id !== 'number',
              }}
            >
              {categoryLabel(item()) ?? ''}
            </span>
          </span>
        </span>
        <span class={own.cell}>
          <span class={styles.flowText}>{accountLabel(item()) ?? ''}</span>
        </span>
        <span class={`${own.cell} ${styles.amtCell}`}>
          <span class={styles.amtMain} classList={tone(item())}>
            {signedAmount(item())}
          </span>
        </span>
      </button>
    </li>
  )

  return (
    <Show when={shown().length > 0}>
      <section
        class={own.block}
        classList={{ [styles.ledgerCard]: !props.mobile }}
        aria-labelledby="queued-rows-heading"
        data-test-id="queued-rows"
      >
        <h2
          id="queued-rows-heading"
          class={props.mobile ? `${styles.dayHeader} ${own.heading}` : own.desktopHeading}
        >
          {heading()}
        </h2>
        <ul class={own.list}>
          {/* Each layout its own For: a For draws an item once, so a resize past 768 px would
              keep the other layout's rows. */}
          <Show
            when={props.mobile}
            fallback={<For each={rows.keys()}>{(key) => renderDesktop(rows.row(key))}</For>}
          >
            <For each={rows.keys()}>{(key, index) => renderMobile(rows.row(key), index)}</For>
          </Show>
        </ul>
      </section>
    </Show>
  )
}
