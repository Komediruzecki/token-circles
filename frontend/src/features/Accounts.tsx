/**
 * Accounts Component - EARS Specification
 *
 * GIVEN: A user is viewing the Accounts page
 * WHEN: The page loads
 * THEN: The header displays "Accounts" and a grid of all accounts is visible
 *
 * GIVEN: A user wants to add a new account
 * WHEN: They click the "Add Account" button
 * THEN: An "Add Account" modal opens with form fields for account name, type, and initial balance
 *
 * GIVEN: A user has added a new account
 * WHEN: They save the account form with valid data
 * THEN: The new account appears in the accounts grid with its balance updated
 *
 * GIVEN: A user wants to delete an account
 * WHEN: They select an account and click delete
 * THEN: The account is removed from the grid and a confirmation message is shown
 *
 * GIVEN: A user has multiple accounts
 * WHEN: The page displays the accounts grid
 * THEN: Accounts are grouped by type (Checking, Savings, Credit, Investment)
 *
 * GIVEN: A user views an account with transactions
 * WHEN: They click on a transaction line
 * THEN: The transaction details are shown and the transaction modal opens
 */

/**
 * Accounts Component
 * Handles bank accounts, tracking balances and transaction history
 */

import { createEffect, createMemo, createResource, createSignal, For, Show } from 'solid-js'
import { takesCreditLine } from '../../../shared/accountSchema'
import { checkDayLabel } from '../../../shared/balanceAnchors'
import { formatDate } from '../../../shared/dateFormat'
import AccountConstellation from '../components/AccountConstellation'
import Badge from '../components/Badge'
import ConfirmButton from '../components/ConfirmButton'
import { Field, FormNotice, SubmitButton } from '../components/form'
import OrbitalDivider from '../components/OrbitalDivider'
import { Writable } from '../components/WriteGate'
import { accountActivityPresentation } from '../core/accountActivity'
import {
  ACCOUNT_TYPE_NAMES,
  accountTypeBadge,
  accountTypeIcon,
  accountTypeTone,
  knownAccountType,
  PLAIN_ACCOUNT,
} from '../core/accountTypes'
import { apiDelete, apiGet, formatCurrency, getLocalCurrency, showToast } from '../core/api'
import { activeProfileId } from '../core/apiProfileScope'
import { useAppState } from '../core/appStore'
import { listWaiting } from '../core/checkedPeriod'
import { entityVersion } from '../core/dataVersions'
import { ACCOUNT_DELETE_LINE } from '../core/deleteDisclosure'
import { headerAddsShown } from '../core/orbitAdd'
import { usePageAdds } from '../core/pageAddsRegistry'
import { gatedSource } from '../core/pageVisibility'
import { activeIsReadOnly } from '../core/profileAccess'
import { REDESIGN_CAN_OPEN } from '../core/redesignGate'
import { normalizedTransactionAmount } from '../core/transactionAmount'
import { dialogFocus } from '../utils/dialogFocus'
import { createAccountForm } from './accountForm'
import styles from './AccountsPage.module.css'
import { BalanceCheckDialog, BalanceChecksList } from './BalanceCheck'
import checkStyles from './BalanceCheck.module.css'
import type { CheckedPeriodList } from '../../../shared/checkedPeriod'
import type { BalanceCheckItem } from './BalanceCheck'

interface Account {
  id: number
  name: string
  /** One of the app's types, or one this build does not have: a plain account. */
  type: string
  balance: number
  currency: string
  bank_name?: string
  starting_balance?: number
  starting_date?: string | null
  /** A credit card's limit or a Giro account's overdraft, and the yearly rate on money owed. */
  credit_limit?: number | null
  credit_rate?: number | null
  last_activity?: string
  profile_id: number
  /** The latest balance check (GET /api/accounts, L3): its day, balance and where it came from. */
  anchor_date?: string | null
  anchor_balance?: number | null
  anchor_source?: string | null
  /** How many of its checks are off by more than the account allows. */
  flagged_anchors?: number
}

export default function Accounts() {
  const state = useAppState()

  // Accounts resource — fetches accounts, transactions, and profiles
  const [accountsResource] = createResource(
    // Follows the profile and every entity the fetcher reads, so a write anywhere in the app —
    // a transaction moving a balance, a profile renamed in Settings — reaches this page, and so
    // does resume revalidation. This page's own writes bump `accounts` through apiFetch, which is
    // why none of them refetches by hand. Gated on visibility: hidden, it is marked stale and
    // refetches once on the next show.
    gatedSource('accounts', () =>
      [
        state.profileVersion,
        entityVersion('accounts'),
        entityVersion('transactions'),
        entityVersion('profiles'),
        entityVersion('transfer-reviews'),
      ].join('|')
    ),
    async () => {
      const [accountsRes, txRes, profilesRes, checksRes, waitingRes] = await Promise.all([
        apiGet<Account[]>('/api/accounts'),
        apiGet<any>(`/api/transactions?limit=500`),
        apiGet<Array<{ id: number; name: string }>>('/api/profiles').catch(() => []),
        // The flagged balance checks of the active profile; none when the list can't be read.
        apiGet<{ checks: BalanceCheckItem[] }>('/api/balance-checks').catch(() => ({ checks: [] })),
        // The rows an import left waiting at a check; none when the list can't be read.
        listWaiting().catch((): CheckedPeriodList | null => null),
      ])
      const txList = Array.isArray(txRes) ? txRes : txRes?.transactions || txRes?.rows || []
      return {
        accounts: accountsRes,
        transactions: Array.isArray(txList) ? txList : [],
        profiles: profilesRes,
        checks: Array.isArray(checksRes?.checks) ? checksRes.checks : [],
        waiting: waitingRes,
      }
    }
  )
  const [initialLoad, setInitialLoad] = createSignal(true)
  // `.latest` keeps the previous value during a refetch and never re-triggers the page-level
  // <Suspense>, so period/profile changes update in place instead of flashing the fallback.
  const accounts = () => accountsResource.latest?.accounts ?? []
  const transactions = () => accountsResource.latest?.transactions ?? []
  const profiles = () => accountsResource.latest?.profiles ?? []
  const balanceChecks = () => accountsResource.latest?.checks ?? []
  /** How many rows wait at the checks of account `id` (L4a): its Balance check lists them. */
  const waitingAt = (id: number) =>
    (accountsResource.latest?.waiting?.items ?? []).filter((item) =>
      item.checks.some((check) => check.account_id === id)
    ).length
  // The account whose Balance check is open, or null. Checks are the active profile's: an account
  // of another profile in the household view has none to open from here.
  const [checking, setChecking] = createSignal<{ id: number; name: string } | null>(null)
  createEffect(() => {
    if (!accountsResource.loading) setInitialLoad(false)
  })
  // null = closed; 'add' = create; 'edit' = update the account the form opened with.
  const [modalMode, setModalMode] = createSignal<'add' | 'edit' | null>(null)
  const closeModal = () => {
    setModalMode(null)
  }
  // The dialog's values, field errors and notice (components/form), and its save
  // (features/accountForm.ts). A refused save is said in the dialog, under the field it is about.
  const accountForm = createAccountForm({ onSaved: closeModal })

  const openAddModal = () => {
    accountForm.open(null)
    setModalMode('add')
  }
  if (REDESIGN_CAN_OPEN) usePageAdds('accounts', { account: openAddModal })

  const openEditModal = (account: Account) => {
    accountForm.open(account)
    setModalMode('edit')
  }

  const profileNameMap = createMemo(() => {
    const map = new Map<number, string>()
    for (const p of profiles()) map.set(p.id, p.name)
    return map
  })

  const multiProfile = createMemo(() => {
    const ids = new Set(accounts().map((a) => a.profile_id))
    return ids.size > 1
  })

  const accountsByProfile = createMemo(() => {
    if (!multiProfile()) return [{ profileId: 0, profileName: '', accounts: accounts() }]
    const groups = new Map<number, Account[]>()
    for (const a of accounts()) {
      const list = groups.get(a.profile_id) || []
      list.push(a)
      groups.set(a.profile_id, list)
    }
    const names = profileNameMap()
    return Array.from(groups.entries()).map(([pid, accts]) => ({
      profileId: pid,
      profileName: names.get(pid) || `Profile ${pid}`,
      accounts: accts,
    }))
  })

  // Delete account
  const deleteAccount = async (id: number) => {
    try {
      await apiDelete(`/api/accounts/${id}`)
      showToast('Account deleted successfully', 'success')
    } catch (err) {
      console.error('Failed to delete account', err)
      showToast('Failed to delete account', 'error')
    }
  }

  // A card's icon: its type's, or a plain account's (core/accountTypes.ts).
  const getTypeIcon = (type: string) => {
    const d = accountTypeIcon(type)
    return (
      <svg
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        viewBox="0 0 24 24"
      >
        <path d={d} />
      </svg>
    )
  }

  // Format currency
  const formatAmount = (amount: number): string => {
    return formatCurrency(amount)
  }

  // Calculate total balance
  const totalBalance = createMemo(() => {
    return accounts().reduce((sum, acc) => sum + acc.balance, 0)
  })

  // Filter transactions by account — money in or out: the account's own
  // income/expense/transfer-out (account_id) plus transfers received (transfer_account_id).
  const getAccountTransactions = (accountId: number) => {
    const txs = transactions()
    return Array.isArray(txs)
      ? txs.filter((t) => t.account_id === accountId || t.transfer_account_id === accountId)
      : []
  }

  // Compute monthly income from loaded transactions
  const monthlyIncome = createMemo(() => {
    const now = new Date()
    const monthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const txs = transactions()
    if (!Array.isArray(txs)) return 0
    return txs
      .filter((t) => t.date?.startsWith(monthStr) && t.type === 'income')
      .reduce((s, t) => s + normalizedTransactionAmount(t), 0)
  })

  const monthlyExpenses = createMemo(() => {
    const now = new Date()
    const monthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const txs = transactions()
    if (!Array.isArray(txs)) return 0
    return txs
      .filter((t) => t.date?.startsWith(monthStr) && t.type === 'expense')
      .reduce((s, t) => s + normalizedTransactionAmount(t), 0)
  })

  return (
    <div class={`${styles.accountsPage} page page-accounts page-enter`}>
      <div class={styles.pageHeader}>
        <div class={styles.headerTop}>
          <h1 data-test-id="accounts-header" data-tour="accounts-header">
            Accounts
          </h1>
          <Show when={(!REDESIGN_CAN_OPEN || headerAddsShown()) && !activeIsReadOnly()}>
            <button
              data-test-id="add-account-btn"
              data-tour="accounts-add"
              class={`${styles.btn} ${styles.btnPrimary}`}
              onClick={openAddModal}
            >
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
              </svg>
              Add Account
            </button>
          </Show>
        </div>
        <p data-test-id="accounts-subtitle" class={styles.pageSubtitle}>
          Manage your bank accounts and track balances
        </p>
      </div>

      {/* Summary Cards */}
      <div
        data-test-id="accounts-summary"
        class={styles.accountsSummary}
        data-tour="accounts-summary"
      >
        <div data-test-id="summary-total-balance" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Total Balance</div>
          <div data-test-id="summary-balance-value" class={styles.summaryValue}>
            {formatAmount(totalBalance())}
          </div>
        </div>
        <div data-test-id="summary-accounts-count" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Accounts</div>
          <div data-test-id="summary-accounts-value" class={styles.summaryValue}>
            {accounts().length}
          </div>
        </div>
        <div data-test-id="summary-income" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Income (this month)</div>
          <div
            data-test-id="summary-income-value"
            class={`${styles.summaryValue} ${styles.positive}`}
          >
            +{formatAmount(monthlyIncome())}
          </div>
        </div>
        <div data-test-id="summary-expenses" class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Expenses (this month)</div>
          <div
            data-test-id="summary-expenses-value"
            class={`${styles.summaryValue} ${styles.negative}`}
          >
            -{formatAmount(monthlyExpenses())}
          </div>
        </div>
      </div>

      <BalanceChecksList
        checks={balanceChecks()}
        onOpen={(check) => {
          setChecking({ id: check.account_id, name: check.account_name })
        }}
      />

      <Show when={accounts().length > 0}>
        <OrbitalDivider id="accounts-sec-networth" label="Net Worth Map" />
        <div class={styles.netWorthMap}>
          <AccountConstellation
            accounts={accounts().map((a) => ({
              id: a.id,
              name: a.name,
              type: a.type,
              balance: a.balance,
              bank_name: a.bank_name,
            }))}
          />
        </div>
      </Show>

      <div data-tour="accounts-list">
        {initialLoad() && accounts().length === 0 ? (
          <div class={styles.emptyState}>Loading accounts...</div>
        ) : accounts().length === 0 ? (
          <div class={styles.emptyState}>
            <p>No accounts yet</p>
            <p>Add your first account to start tracking your finances.</p>
            <Writable>
              <button class={`${styles.btn} ${styles.btnPrimary}`} onClick={openAddModal}>
                Add Account
              </button>
            </Writable>
          </div>
        ) : (
          <For each={accountsByProfile()}>
            {(group) => (
              <>
                {multiProfile() && (
                  <h2 class={styles.profileGroupHeader}>
                    <span class={styles.profileGroupDot}></span>
                    {group.profileName}
                    <span class={styles.profileGroupCount}>{group.accounts.length} accounts</span>
                  </h2>
                )}
                <div data-test-id="accounts-grid" class={styles.accountsGrid}>
                  <For each={group.accounts}>
                    {(account) => (
                      <div data-test-id="account-card" class={styles.accountCard}>
                        <div class={styles.accountHeader}>
                          <div data-test-id="account-icon" class={styles.accountIcon}>
                            {getTypeIcon(account.type)}
                          </div>
                          <div class={styles.accountInfo}>
                            <h3 data-test-id="account-name" class={styles.accountName}>
                              {account.name}
                            </h3>
                            <p data-test-id="account-bank" class={styles.accountBank}>
                              {account.bank_name || 'No bank listed'}
                            </p>
                          </div>
                          <div class={styles.accountActions}>
                            <span data-test-id="account-type" style={{ display: 'contents' }}>
                              <Badge status={accountTypeTone(account.type)}>
                                {accountTypeBadge(account.type)}
                              </Badge>
                            </span>
                            <Writable>
                              <button
                                data-test-id="account-edit-btn"
                                class={`${styles.btn} ${styles.btnSm} ${styles.btnGhost}`}
                                title="Edit account"
                                aria-label="Edit account"
                                onClick={() => {
                                  openEditModal(account)
                                }}
                              >
                                <svg
                                  width="16"
                                  height="16"
                                  fill="none"
                                  stroke="currentColor"
                                  viewBox="0 0 24 24"
                                >
                                  <path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                </svg>
                              </button>
                            </Writable>
                            <Writable>
                              <span
                                data-test-id="account-delete-btn"
                                style={{ display: 'contents' }}
                              >
                                <ConfirmButton
                                  class={`${styles.btn} ${styles.btnSm} ${styles.btnGhost}`}
                                  onConfirm={() => deleteAccount(account.id)}
                                  title="Delete this account?"
                                  message={ACCOUNT_DELETE_LINE}
                                  aria-label="Delete account"
                                  label={
                                    <svg
                                      width="16"
                                      height="16"
                                      fill="none"
                                      stroke="currentColor"
                                      viewBox="0 0 24 24"
                                    >
                                      <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  }
                                />
                              </span>
                            </Writable>
                          </div>
                        </div>
                        <div data-test-id="current-balance-card" class={styles.accountBalance}>
                          <div class={styles.balanceLabel}>Current Balance</div>
                          <div data-test-id="account-balance" class={styles.balanceAmount}>
                            {formatAmount(account.balance)}
                          </div>
                        </div>
                        <Show when={account.profile_id === activeProfileId()}>
                          <div class={checkStyles.cardLine} data-test-id="account-balance-check">
                            <div class={checkStyles.cardText}>
                              <span class={checkStyles.sub}>
                                {account.anchor_date &&
                                account.anchor_source !== 'migrated' &&
                                typeof account.anchor_balance === 'number'
                                  ? `Last check ${checkDayLabel(account.anchor_date)}: ${formatAmount(account.anchor_balance)}`
                                  : 'No balance check yet'}
                              </span>
                              <Show when={(account.flagged_anchors ?? 0) > 0}>
                                <span
                                  class={checkStyles.cardFlag}
                                  data-test-id="account-balance-check-flag"
                                >
                                  {account.flagged_anchors === 1
                                    ? '1 check to look at'
                                    : `${account.flagged_anchors} checks to look at`}
                                </span>
                              </Show>
                              <Show when={waitingAt(account.id) > 0}>
                                <span
                                  class={checkStyles.cardFlag}
                                  data-test-id="account-balance-check-waiting"
                                >
                                  {waitingAt(account.id) === 1
                                    ? '1 row waiting at a check'
                                    : `${waitingAt(account.id)} rows waiting at a check`}
                                </span>
                              </Show>
                            </div>
                            <button
                              type="button"
                              class={`${checkStyles.button} ${checkStyles.secondary}`}
                              aria-label={`Balance check for ${account.name}`}
                              data-test-id="account-balance-check-open"
                              onClick={() => {
                                setChecking({ id: account.id, name: account.name })
                              }}
                            >
                              Balance check
                            </button>
                          </div>
                        </Show>
                        <div data-test-id="activity-section">
                          <div class={styles.activityHeader}>
                            <span class={styles.activityLabel}>Recent Activity</span>
                            <a
                              href={`#transactions?account=${account.id}`}
                              class={styles.btnLink}
                              data-test-id="activity-view-all"
                            >
                              View All →
                            </a>
                          </div>
                          <div data-test-id="activity-list" class={styles.activityList}>
                            <For each={getAccountTransactions(account.id).slice(0, 3)}>
                              {(tx: any) => {
                                const presentation = accountActivityPresentation(tx.type)
                                return (
                                  <div data-test-id="activity-item" class={styles.activityItem}>
                                    <div
                                      data-test-id="activity-content"
                                      class={styles.activityContent}
                                    >
                                      <div data-test-id="activity-desc" class={styles.activityDesc}>
                                        {tx.description}
                                      </div>
                                      <div data-test-id="activity-date" class={styles.activityDate}>
                                        {formatDate(tx.date)}
                                      </div>
                                    </div>
                                    <div
                                      data-test-id="activity-amount"
                                      class={`${styles.activityAmount} ${styles[presentation.tone]}`}
                                    >
                                      {presentation.prefix}
                                      {formatAmount(normalizedTransactionAmount(tx))}
                                    </div>
                                  </div>
                                )
                              }}
                            </For>
                          </div>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </>
            )}
          </For>
        )}
      </div>

      <Show when={checking()} keyed>
        {(account) => (
          <BalanceCheckDialog
            account={account}
            onClose={() => {
              setChecking(null)
            }}
          />
        )}
      </Show>

      {/* Add / Edit Account Modal */}
      {modalMode() !== null && (
        <div
          data-test-id={modalMode() === 'edit' ? 'edit-account-modal' : 'add-account-modal'}
          class={`${styles.modalOverlay} ${styles.visible}`}
          onclick={(e) => {
            if (e.target === e.currentTarget) closeModal()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: closeModal })
            }}
            class={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-modal-heading"
            onclick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.modalHeader}>
              <h3 id="account-modal-heading" class={styles.modalTitle}>
                {modalMode() === 'edit' ? 'Edit Account' : 'Add Account'}
              </h3>
              <button class={styles.modalClose} onClick={closeModal}>
                <svg width="24" height="24" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <form class={styles.modalBody} {...accountForm.attrs}>
              <FormNotice form={accountForm} testId="account-form-notice" />
              <Field
                form={accountForm}
                name="name"
                label="Account Name"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.formControl}
                    placeholder="e.g., Checking, Savings"
                    value={accountForm.values.name}
                    onInput={(e) => accountForm.set('name', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <Field
                form={accountForm}
                name="type"
                label="Account Type"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <select
                    {...control}
                    class={styles.formControl}
                    value={accountForm.values.type}
                    onInput={(e) => accountForm.set('type', e.currentTarget.value)}
                  >
                    {/* A type this build does not have: shown, not offered. An untouched save
                        sends it back, which writes nothing (core/accountTypes.ts). */}
                    <Show when={knownAccountType(accountForm.values.type) === null}>
                      <option value={accountForm.values.type} selected disabled>
                        {PLAIN_ACCOUNT}
                      </option>
                    </Show>
                    {/* The names the type badge shows on each card (core/accountTypes.ts). */}
                    <option value="giro">{ACCOUNT_TYPE_NAMES.giro}</option>
                    <option value="savings">{ACCOUNT_TYPE_NAMES.savings}</option>
                    <option value="ib">{ACCOUNT_TYPE_NAMES.ib}</option>
                    <option value="cash">{ACCOUNT_TYPE_NAMES.cash}</option>
                    <option value="credit">{ACCOUNT_TYPE_NAMES.credit}</option>
                  </select>
                )}
              </Field>
              <Show when={takesCreditLine(accountForm.values.type)}>
                <Field
                  form={accountForm}
                  name="credit_limit"
                  label={`${accountForm.values.type === 'credit' ? 'Credit Limit' : 'Overdraft Limit'} (${getLocalCurrency()})`}
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  hintClass={styles.formHint}
                  hint={
                    accountForm.values.type === 'credit'
                      ? 'The most the card lets you owe.'
                      : "How far below zero the bank lets this account go. Leave it blank if there's no overdraft."
                  }
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="decimal"
                      class={styles.formControl}
                      placeholder="0.00"
                      data-test-id="account-credit-limit"
                      value={accountForm.values.credit_limit}
                      onInput={(e) => accountForm.set('credit_limit', e.currentTarget.value)}
                    />
                  )}
                </Field>
                <Field
                  form={accountForm}
                  name="credit_rate"
                  label="Interest Rate (%)"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  hintClass={styles.formHint}
                  hint={
                    accountForm.values.type === 'credit'
                      ? 'The yearly rate the card charges on money you owe.'
                      : 'The yearly rate the bank charges while the account is below zero.'
                  }
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="decimal"
                      class={styles.formControl}
                      placeholder="e.g., 15.9"
                      data-test-id="account-credit-rate"
                      value={accountForm.values.credit_rate}
                      onInput={(e) => accountForm.set('credit_rate', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </Show>
              <Field
                form={accountForm}
                name="bank_name"
                label="Bank / Institution"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.formControl}
                    placeholder="e.g., Chase, Bank of America"
                    value={accountForm.values.bank_name}
                    onInput={(e) => accountForm.set('bank_name', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Show when={modalMode() === 'add'}>
                <Field
                  form={accountForm}
                  name="starting_balance"
                  label={`Starting Balance (${getLocalCurrency()})`}
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="decimal"
                      class={styles.formControl}
                      placeholder="0.00"
                      value={accountForm.values.starting_balance}
                      onInput={(e) => accountForm.set('starting_balance', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </Show>
              <Field
                form={accountForm}
                name="starting_date"
                label="Starting Date"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    class={styles.formControl}
                    value={accountForm.values.starting_date}
                    onInput={(e) => accountForm.set('starting_date', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Field
                form={accountForm}
                name="balance"
                label={`Current Balance (${getLocalCurrency()})`}
                class={styles.formGroup}
                labelClass={styles.formLabel}
                hintClass={styles.formHint}
                hint={
                  [
                    accountForm.values.type === 'credit'
                      ? 'Money you owe on the card is a balance below zero, like -350.'
                      : '',
                    modalMode() === 'edit'
                      ? 'Correcting this adjusts the starting balance so your transaction history stays intact.'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputmode="decimal"
                    class={styles.formControl}
                    placeholder="0.00"
                    value={accountForm.values.balance}
                    onInput={(e) => accountForm.set('balance', e.currentTarget.value)}
                  />
                )}
              </Field>
              <div class={styles.formGroup}>
                <label class={styles.formLabel}>Balance Currency</label>
                <input
                  type="text"
                  class={styles.formControl}
                  value={getLocalCurrency()}
                  readOnly
                  aria-label="Balance currency"
                />
                <p class={styles.formHint}>
                  Account balances use the base currency selected in Settings.
                </p>
              </div>
              <div class={styles.modalFooter}>
                <button
                  type="button"
                  class={`${styles.btn} ${styles.btnSecondary}`}
                  onClick={closeModal}
                >
                  Cancel
                </button>
                <SubmitButton
                  class={`${styles.btn} ${styles.btnPrimary}`}
                  busy={accountForm.submitting()}
                  busyLabel={modalMode() === 'edit' ? 'Saving…' : 'Adding…'}
                >
                  {modalMode() === 'edit' ? 'Save Changes' : 'Add Account'}
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
