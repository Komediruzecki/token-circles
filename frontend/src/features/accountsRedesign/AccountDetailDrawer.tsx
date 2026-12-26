/**
 * AccountDetailDrawer: flat slide-over on desktop (420px) and keyboard-aware bottom sheet on
 * mobile (<= 768px). Shows exact balance with cents, last balance-check date (no redundant
 * "Whole unit" label), inline flagged balance-check / WaitingRows review, action bar, and up to
 * 15 recent transactions for the selected account. Delete is in the menu beside the cross.
 *
 * An account that works back from its first check (no starting balance, no starting date, no
 * opening: shared/balanceAnchors.ts worksBackFrom) says how its balance before that check is
 * worked out, with Add opening balance, which opens the Balance check on its opening form.
 */
import { createMemo, createResource, For, Match, Show, Switch } from 'solid-js'
import { isPropertyAccount } from '../../../../shared/accountKinds'
import { takesCreditLine } from '../../../../shared/accountSchema'
import { checkDayLabel } from '../../../../shared/balanceAnchors'
import { formatDate } from '../../../../shared/dateFormat'
import { formatPercent } from '../../../../shared/i18n/format'
import {
  buildTransactionFilterHash,
  buildTransactionsApiQuery,
} from '../../../../shared/transactionFilterUrl'
import { MENU_ICONS } from '../../components/menuIcon'
import SheetMenu from '../../components/SheetMenu'
import { Writable } from '../../components/WriteGate'
import { accountActivityPresentation } from '../../core/accountActivity'
import { accountTypeBadge } from '../../core/accountTypes'
import { answered } from '../../core/answered'
import { apiGet, formatCurrency, getLocalCurrency } from '../../core/api'
import { activeProfileId } from '../../core/apiProfileScope'
import { waitingBlocks } from '../../core/checkedPeriod'
import { CONFIRM } from '../../core/confirm.messages'
import { showConfirm } from '../../core/confirmStore'
import { entityVersion } from '../../core/dataVersions'
import { DELETE_LINES } from '../../core/deleteDisclosure.messages'
import { activeIsReadOnly } from '../../core/profileAccess'
import { normalizedTransactionAmount } from '../../core/transactionAmount'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import shell from '../redesignShell/RedesignShell.module.css'
import { WaitingRows } from '../WaitingRows'
import { wholeMoney } from './AccountCircles'
import { ACCOUNTS } from './accounts.messages'
import styles from './AccountsRedesign.module.css'
import type { CheckedPeriodList } from '../../../../shared/checkedPeriod'
import type { ReadState } from '../../components/Figure'
import type { Transaction } from '../../types/models'

export interface RedesignedAccount {
  id: number
  name: string
  type: string
  balance: number
  currency: string
  bank_name?: string | null
  starting_balance?: number | null
  starting_date?: string | null
  credit_limit?: number | null
  credit_rate?: number | null
  last_activity?: string
  profile_id: number
  anchor_date?: string | null
  anchor_balance?: number | null
  anchor_source?: string | null
  flagged_anchors?: number
  /** A property's switch (migration 0075): 0 leaves it out of net worth. */
  in_net_worth?: number | null
  /** The first check its balance before that day is worked back from, or null. */
  works_back_from?: string | null
}

export interface AccountTransaction {
  id: number
  description: string
  amount: number
  amount_local?: number | null
  date: string
  type: Transaction['type']
  account_id?: number | null
  transfer_account_id?: number | null
  category_name?: string | null
}

export interface AccountDetailDrawerProps {
  account: RedesignedAccount
  preloadedTransactions: readonly AccountTransaction[]
  waiting: CheckedPeriodList | null
  onClose: () => void
  onEdit: (account: RedesignedAccount) => void
  onDelete: (account: RedesignedAccount) => Promise<void>
  /** Opens the Balance check; with `opening`, on the form for the account's opening day. */
  onOpenBalanceCheck: (account: RedesignedAccount, options?: { opening?: boolean }) => void
  /** Reads the page again after a waiting row was decided; its buttons wait for it. */
  onWaitingActed: () => unknown
}

const MAX_RECENT_TX = 15

export function transactionPresentationForAccount(
  tx: AccountTransaction,
  accountId: number
): { prefix: '+' | '-' | '±'; tone: 'income' | 'expense' | 'transfer' } {
  if (tx.type === 'transfer') {
    if (tx.transfer_account_id === accountId && tx.account_id !== accountId) {
      return { prefix: '+', tone: 'income' }
    }
    if (tx.account_id === accountId && tx.transfer_account_id !== accountId) {
      return { prefix: '-', tone: 'expense' }
    }
  }
  const base = accountActivityPresentation(tx.type)
  if (base.tone === 'income' || base.tone === 'expense') {
    return { prefix: base.prefix, tone: base.tone }
  }
  return { prefix: base.prefix, tone: 'transfer' }
}

export default function AccountDetailDrawer(props: AccountDetailDrawerProps) {
  useSheetViewport(() => true)

  const preloaded = createMemo(() => {
    const id = props.account.id
    return [...props.preloadedTransactions]
      .filter((tx) => tx.account_id === id || tx.transfer_account_id === id)
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .slice(0, MAX_RECENT_TX)
  })

  // Lazily fetch up to 15 transactions for this account when the global recent window holds fewer.
  const [accountTxResource, { refetch: readAgain }] = createResource(
    () =>
      preloaded().length < MAX_RECENT_TX
        ? `${props.account.id}|${entityVersion('transactions')}`
        : null,
    async () => {
      const url = buildTransactionsApiQuery({ accountId: props.account.id }, MAX_RECENT_TX)
      const res = await apiGet<
        AccountTransaction[] | { transactions?: AccountTransaction[]; rows?: AccountTransaction[] }
      >(url).catch(() => null)
      if (!res) return null
      const list = Array.isArray(res) ? res : (res.transactions ?? res.rows ?? [])
      return Array.isArray(list) ? list.slice(0, MAX_RECENT_TX) : null
    }
  )

  const recentTransactions = createMemo(() => {
    const fetched = answered(accountTxResource)
    if (fetched && fetched.length > preloaded().length) {
      return [...fetched]
        .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
        .slice(0, MAX_RECENT_TX)
    }
    return preloaded()
  })

  /** The list's read. The recent window can hold the whole list: then nothing is asked. */
  const listRead = (): ReadState => {
    if (accountTxResource.state === 'unresolved' || answered(accountTxResource)) return 'ready'
    return accountTxResource.loading ? 'waiting' : 'failed'
  }
  let allEntries: HTMLAnchorElement | undefined

  const isActiveProfileAccount = () => props.account.profile_id === activeProfileId()

  // The rows waiting at this account's checks, as one block (WaitingRows.tsx).
  const accountWaiting = createMemo(() => {
    const list = props.waiting
    if (
      !list ||
      !Array.isArray(list.checks) ||
      !Array.isArray(list.items) ||
      !isActiveProfileAccount()
    ) {
      return null
    }
    const block = waitingBlocks({ ...list, accounts: list.accounts ?? [] }).find(
      (entry) => entry.account_id === props.account.id
    )
    return block && block.items.length > 0 ? block : null
  })

  const subtitle = createMemo(() => {
    const parts = [props.account.bank_name?.trim(), accountTypeBadge(props.account.type)].filter(
      Boolean
    )
    return parts.join(' · ')
  })

  const lastCheckLabel = createMemo(() => {
    if (props.account.anchor_date && props.account.anchor_source !== 'migrated') {
      return ACCOUNTS.checked({ day: checkDayLabel(props.account.anchor_date) })
    }
    if (props.account.starting_date) {
      return ACCOUNTS.started({ day: formatDate(props.account.starting_date) })
    }
    return ACCOUNTS.noCheck
  })

  const creditMeta = createMemo(() => {
    if (!takesCreditLine(props.account.type)) return null
    const parts: string[] = []
    if (typeof props.account.credit_limit === 'number' && props.account.credit_limit > 0) {
      const amount = wholeMoney(props.account.credit_limit)
      parts.push(
        props.account.type === 'credit'
          ? ACCOUNTS.limit({ amount })
          : ACCOUNTS.overdraft({ amount })
      )
    }
    if (typeof props.account.credit_rate === 'number' && props.account.credit_rate > 0) {
      const rate = formatPercent(props.account.credit_rate, { maximumFractionDigits: 10 })
      parts.push(ACCOUNTS.rate({ rate }))
    }
    return parts.length > 0 ? parts.join(' · ') : null
  })

  const flaggedCount = () => (isActiveProfileAccount() ? (props.account.flagged_anchors ?? 0) : 0)

  const exactMoney = (amount: number) => formatCurrency(amount, getLocalCurrency())

  const askToDelete = async () => {
    // Held through the question: the page can read its accounts again behind it.
    const { account } = props
    const sure = await showConfirm(DELETE_LINES.account, {
      title: ACCOUNTS.deleteThis,
      confirmText: CONFIRM.delete,
      danger: true,
    })
    if (sure) await props.onDelete(account)
  }

  return (
    <div
      class={styles.overlay}
      data-test-id="account-detail-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: props.onClose })
        }}
        class={styles.sheet}
        data-side-sheet=""
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-drawer-title"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.sheetHandle} aria-hidden="true" />
        <div class={styles.drawerHead}>
          <div class={styles.drawerIdentity}>
            <h2 id="account-drawer-title" class={styles.drawerTitle}>
              {props.account.name}
            </h2>
            <div class={styles.drawerSub} data-test-id="drawer-account-meta">
              {subtitle()}
            </div>
          </div>
          <Writable>
            <SheetMenu
              label={ACCOUNTS.more({ name: props.account.name })}
              testId="account-drawer-more"
              items={[
                {
                  label: CONFIRM.delete,
                  icon: MENU_ICONS.delete,
                  danger: true,
                  testId: 'account-delete-btn',
                  onSelect: () => void askToDelete(),
                },
              ]}
            />
          </Writable>
          <button
            type="button"
            class={styles.drawerClose}
            aria-label={ACCOUNTS.close}
            data-test-id="account-drawer-close"
            onClick={() => {
              props.onClose()
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>

        <div class={styles.drawerBalanceBox}>
          <div>
            <div class={shell.kpiLabel}>
              {isPropertyAccount(props.account.type) ? ACCOUNTS.worth : ACCOUNTS.balance}
            </div>
            <div
              class={styles.drawerBalanceValue}
              classList={{ [styles.toneExpense]: props.account.balance < 0 }}
              data-test-id="drawer-exact-balance"
            >
              {exactMoney(props.account.balance)}
            </div>
          </div>
          <div class={styles.drawerBalanceMeta}>
            <span data-test-id="drawer-last-check">{lastCheckLabel()}</span>
            <Show when={creditMeta()}>{(line) => <span>{line()}</span>}</Show>
          </div>
        </div>

        <Show when={isActiveProfileAccount() ? props.account.works_back_from : null} keyed>
          {(firstDay) => (
            <div class={styles.drawerWorksBack} data-test-id="drawer-works-back">
              <p class={styles.drawerWorksBackText}>
                {ACCOUNTS.worksBack({ day: checkDayLabel(firstDay) })}
              </p>
              <Writable>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  data-test-id="drawer-add-opening-btn"
                  onClick={() => {
                    props.onOpenBalanceCheck(props.account, { opening: true })
                  }}
                >
                  {ACCOUNTS.addOpening}
                </button>
              </Writable>
            </div>
          )}
        </Show>

        <Show when={flaggedCount() > 0}>
          <div class={styles.drawerFlagBanner} data-test-id="drawer-flagged-check">
            <span class={shell.warmFlag}>
              <span class={shell.warmDot} aria-hidden="true" />
              {ACCOUNTS.toReview(flaggedCount())}
            </span>
            <button
              type="button"
              class={shell.btnSecondary}
              data-test-id="drawer-review-check-btn"
              onClick={() => {
                props.onOpenBalanceCheck(props.account)
              }}
            >
              {ACCOUNTS.review}
            </button>
          </div>
        </Show>

        <Show when={accountWaiting()}>
          {(block) => (
            <div
              class={styles.drawerWaitingWrap}
              data-test-id="drawer-waiting-section"
              data-waiting-host
            >
              <WaitingRows
                lines={block().lines}
                items={block().items}
                account={block().account}
                all={{ account_id: props.account.id }}
                onActed={() => props.onWaitingActed()}
                testId="drawer-waiting-rows"
              />
            </div>
          )}
        </Show>

        <Show when={isActiveProfileAccount() || !activeIsReadOnly()}>
          <div class={styles.drawerActions}>
            <Writable>
              <button
                type="button"
                class={`${shell.ctrlBtn} ${styles.drawerActionBtn}`}
                data-test-id="account-edit-btn"
                onClick={() => {
                  props.onEdit(props.account)
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />
                </svg>
                {ACCOUNTS.edit}
              </button>
            </Writable>
            <Show when={isActiveProfileAccount()}>
              <button
                type="button"
                class={`${shell.ctrlBtn} ${styles.drawerActionBtn}`}
                data-test-id="drawer-balance-check-btn"
                onClick={() => {
                  props.onOpenBalanceCheck(props.account)
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M9 12.5l2 2 4-4.5" />
                </svg>
                {/* A home's or a car's new value is a balance check on its day. */}
                {isPropertyAccount(props.account.type)
                  ? ACCOUNTS.updateValue
                  : ACCOUNTS.balanceCheck}
              </button>
            </Show>
          </div>
        </Show>

        {/* A home or a car has no rows of its own: no empty list for one. */}
        <Show when={!isPropertyAccount(props.account.type) || recentTransactions().length > 0}>
          <div class={styles.drawerSection}>
            <div class={styles.drawerSectionHead}>
              <span class={styles.drawerSectionLabel}>{ACCOUNTS.recent}</span>
              <a
                ref={allEntries}
                href={buildTransactionFilterHash({ accountId: props.account.id })}
                class={styles.allEntriesLink}
                data-test-id="activity-view-all"
                onClick={() => {
                  props.onClose()
                }}
              >
                <span>{ACCOUNTS.allEntries}</span>
                <svg
                  viewBox="0 0 24 24"
                  width="13"
                  height="13"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </a>
            </div>

            <Show
              when={recentTransactions().length > 0}
              fallback={
                <Switch
                  fallback={
                    <p class={styles.drawerEmptyCopy} data-test-id="drawer-no-transactions">
                      {ACCOUNTS.noEntries}
                    </p>
                  }
                >
                  <Match when={listRead() === 'waiting'}>
                    <p class={styles.drawerEmptyCopy} data-test-id="drawer-transactions-loading">
                      {ACCOUNTS.loadingEntries}
                    </p>
                  </Match>
                  <Match when={listRead() === 'failed'}>
                    <DidNotLoad
                      testId="drawer-transactions"
                      onRetry={() => void readAgain()}
                      focusTarget={() => allEntries}
                    >
                      {ACCOUNTS.entriesNotLoaded}
                    </DidNotLoad>
                  </Match>
                </Switch>
              }
            >
              <div class={styles.drawerTxList} data-test-id="activity-list">
                <For each={recentTransactions()}>
                  {(tx) => {
                    const pres = () => transactionPresentationForAccount(tx, props.account.id)
                    const amount = () => normalizedTransactionAmount(tx)
                    return (
                      <div class={styles.drawerTxRow} data-test-id="activity-item">
                        <div class={styles.drawerTxCopy}>
                          <div class={styles.drawerTxDesc} data-test-id="activity-desc">
                            {tx.description || ACCOUNTS.untitled}
                          </div>
                          <div class={styles.drawerTxMeta}>
                            <Show when={tx.category_name}>
                              <span>{tx.category_name} · </span>
                            </Show>
                            <span data-test-id="activity-date">{formatDate(tx.date)}</span>
                          </div>
                        </div>
                        <span
                          class={styles.drawerTxAmount}
                          classList={{
                            [styles.toneIncome]: pres().tone === 'income',
                            [styles.toneExpense]: pres().tone === 'expense',
                            [styles.toneTransfer]: pres().tone === 'transfer',
                          }}
                          data-test-id="activity-amount"
                        >
                          {pres().prefix}
                          {exactMoney(amount())}
                        </span>
                      </div>
                    )
                  }}
                </For>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  )
}
