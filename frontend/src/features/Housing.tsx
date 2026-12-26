/**
 * Housing Component - EARS Specification
 *
 * GIVEN: A user is viewing the Housing page
 * WHEN: The page loads
 * THEN: The header displays "Housing" and shows monthly housing costs with icons
 *
 * GIVEN: A user wants to add a housing expense
 * WHEN: They click the "Add expense" button
 * THEN: HousingDialog.tsx asks for its name, kind, monthly amount and due date
 *
 * GIVEN: A user has set up autopay
 * WHEN: They toggle the autopay switch
 * THEN: The expense is marked with an autopay badge
 *
 * GIVEN: A user has multiple housing expenses
 * WHEN: The page displays the expenses list
 * THEN: It shows total monthly cost, number of active expenses, and autopay count
 *
 * GIVEN: A user wants to delete a housing expense
 * WHEN: They select an expense and confirm deletion
 * THEN: The expense is removed from the list
 */

/**
 * Housing Component
 * Manages housing-related expenses and property information
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import Badge from '../components/Badge'
import ConfirmButton from '../components/ConfirmButton'
import { Figure } from '../components/Figure'
import OrbitalDivider from '../components/OrbitalDivider'
import RenewalCycle from '../components/RenewalCycle'
import { Writable } from '../components/WriteGate'
import { formatCurrency } from '../core/api'
import { apiDelete, apiGet, errorStatus, showToast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { useAppState } from '../core/appStore'
import { entityVersion } from '../core/dataVersions'
import { headerAddsShown } from '../core/orbitAdd'
import { usePageAdds } from '../core/pageAddsRegistry'
import { PAGES } from '../core/pages.messages'
import { refetchOnActive } from '../core/pageVisibility'
import { activeIsReadOnly } from '../core/profileAccess'
import { frequencyLabel, monthlyEquivalent } from '../core/subscriptionMath'
import RecurringIconTile from './billsRedesign/RecurringIconTile'
import { HOUSING } from './housing.messages'
import HousingDialog from './HousingDialog'
import { createHousingForm } from './housingForm'
import { housingKind, HousingMark } from './housingKinds'
import styles from './HousingPage.module.css'
import { DidNotLoad } from './redesignShell/DidNotLoad'
import type { ReadState } from '../components/Figure'

interface Housing {
  id: number
  type: 'rent' | 'mortgage' | 'hoa' | 'property_tax' | 'insurance' | 'other'
  property_name?: string
  name?: string
  monthly_amount: number | string
  /** "MM-DD"; empty on a row that was never given one. */
  due_date?: string
  start_date?: string
  autopay: boolean | number
  notes?: string
  profile_id: number
}

function getPropertyName(h: Housing): string {
  return h.property_name || h.name || HOUSING.unnamed
}

/** "1 Dec" for the "12-01" a row keeps. The year only makes a day of it, one with a 29 February. */
const dueDay = (stored: string): string =>
  /^\d{2}-\d{2}$/.test(stored) ? formatDate(`2000-${stored}`, 'dayMonth') : stored

function getMonthlyAmount(h: Housing): number {
  return Math.abs(parseFloat(String(h.monthly_amount || 0)))
}

export default function HousingForm() {
  const state = useAppState()
  const [housings, setHousings] = createSignal<Housing[]>([])
  const [initialLoad, setInitialLoad] = createSignal(true)
  /** The housing list's read: the summary waits for it, and a failure is a dash, not a zero. */
  const [housingsRead, setHousingsRead] = createSignal<ReadState>('waiting')
  const [showAddModal, setShowAddModal] = createSignal(false)
  const housingForm = createHousingForm({ onSaved: () => setShowAddModal(false) })
  const openAdd = () => {
    housingForm.open()
    setShowAddModal(true)
  }
  usePageAdds('housing', { 'housing-cost': openAdd })

  // Subscriptions tracker
  interface SubBill {
    id: number
    name: string
    amount: number
    due_date: string
    frequency: string
    is_active: number
    category_name?: string
    notes?: string
  }
  const [subscriptions, setSubscriptions] = createSignal<SubBill[]>([])
  const activeSubs = createMemo(() => subscriptions().filter((s) => s.is_active !== 0))
  // A month of each, as Bills counts it: a yearly plan is a twelfth, a weekly one 52 / 12 of it.
  const totalSubsCost = createMemo(() =>
    activeSubs().reduce((sum, s) => sum + monthlyEquivalent(Math.abs(s.amount), s.frequency), 0)
  )

  const loadSubscriptions = async () => {
    try {
      const data = await apiGet<SubBill[]>('/api/bills?type=subscription')
      setSubscriptions(Array.isArray(data) ? data : [])
    } catch {
      // subscriptions remain as-is
    }
  }

  // Load housing expenses
  const loadHousings = async () => {
    try {
      const result = await apiGet<{ housings: Housing[] }>('/api/housing')
      setHousings(result.housings || [])
      setHousingsRead('ready')
    } catch (err) {
      // An answer from before stays: only a first read that failed is a dash.
      if (housingsRead() !== 'ready') setHousingsRead('failed')
      console.error('Failed to load housing expenses:', err)
      showToast(plainMessage(err, HOUSING.notLoadedToast), 'error')
    } finally {
      setInitialLoad(false)
    }
  }

  // Delete housing expense. One deleted in another tab or on another device first answers 404:
  // gone is what was asked, so the page reads the list again and says so, as Goals and Bills do.
  // A failed write bumps no counter, so this reload has to be asked for. Another profile's
  // expense, which the household view lists, answers 404 as well, because a delete goes to the
  // open profile: it is still listed, so it is not said to be deleted.
  const deleteHousing = async (id: number) => {
    try {
      await apiDelete(`/api/housing/${id}`)
      showToast(HOUSING.deleted, 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        await loadHousings()
        if (!housings().some((h) => h.id === id)) {
          showToast(HOUSING.gone, 'info')
          return
        }
      }
      console.error('Failed to delete housing expense:', err)
      showToast(plainMessage(err, HOUSING.notDeleted), 'error')
    }
  }

  // Calculate total monthly housing cost
  const totalMonthlyCost = createMemo(() => {
    return housings().reduce((sum, h) => sum + getMonthlyAmount(h), 0)
  })

  // Format currency
  const formatAmount = (amount: number): string => {
    return formatCurrency(amount)
  }

  // Load on mount, and reload on a profile change or a write from anywhere (including resume
  // revalidation) — but only while visible. A hidden page defers its refetch until it is next
  // shown (keep-alive fan-out guard). The two lists follow separate entities, so a subscription
  // edited on Bills does not reload the housing costs, and a housing write does not reload the
  // subscriptions. This page's own writes bump `housing` through apiFetch, so none of them
  // reloads by hand.
  refetchOnActive(
    'housing',
    () => [state.profileVersion, entityVersion('housing')],
    () => {
      void loadHousings()
    }
  )
  refetchOnActive(
    'housing',
    () => [state.profileVersion, entityVersion('bills')],
    () => {
      void loadSubscriptions()
    }
  )

  return (
    <div class={`page page-housing page-enter ${styles.housingPage}`}>
      <div class={styles.pageHeader}>
        <div class={styles.headerTop}>
          <h1 data-test-id="housing-header" data-tour="calc-housing">
            {PAGES.housing}
          </h1>
          <Show when={headerAddsShown() && !activeIsReadOnly()}>
            <button data-test-id="add-housing-btn" class={styles.btnPrimary} onClick={openAdd}>
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
              </svg>
              {HOUSING.addExpense}
            </button>
          </Show>
        </div>
      </div>

      {/* Summary Cards */}
      <div
        class={styles.housingSummary}
        aria-busy={housingsRead() === 'waiting' ? 'true' : undefined}
        data-test-id="housing-summary"
      >
        <div class={styles.summaryCard} data-test-id="housing-summary-total">
          <div class={styles.summaryLabel}>{HOUSING.total}</div>
          <div class={styles.summaryValue} data-test-id="housing-summary-total-value">
            <Figure state={housingsRead()} chars={6}>
              {formatAmount(totalMonthlyCost())}
            </Figure>
          </div>
        </div>
        <div class={styles.summaryCard} data-test-id="housing-summary-active">
          <div class={styles.summaryLabel}>{HOUSING.active}</div>
          <div class={styles.summaryValue}>
            <Figure state={housingsRead()} chars={4}>
              {housings().length}
            </Figure>
          </div>
        </div>
        <div class={styles.summaryCard} data-test-id="housing-summary-autopay">
          <div class={styles.summaryLabel}>{HOUSING.onAutopay}</div>
          <div class={styles.summaryValue}>
            <Figure state={housingsRead()} chars={4}>
              {housings().filter((h) => h.autopay === true || h.autopay === 1).length}
            </Figure>
          </div>
        </div>
      </div>

      {/* Subscription tracker */}
      {activeSubs().length > 0 && (
        <>
          <OrbitalDivider
            id="housing-sec-subs"
            label={HOUSING.subscriptions}
            meta={HOUSING.aMonth({ amount: formatCurrency(totalSubsCost()) })}
          />
          <div class={styles.subscriptionSection}>
            <div class={styles.subscriptionBody}>
              <RenewalCycle
                subs={activeSubs().map((s) => ({
                  name: s.name,
                  amount: s.amount,
                  due_date: s.due_date,
                }))}
                total={totalSubsCost()}
              />
              <div class={styles.subscriptionList}>
                <For each={activeSubs()}>
                  {(sub) => (
                    <div class={styles.subItem}>
                      <div class={styles.subItemInfo}>
                        <RecurringIconTile
                          item={{ name: sub.name, type: 'subscription' }}
                          size="sm"
                        />
                        <div>
                          <div class={styles.subItemName}>{sub.name}</div>
                          <div class={styles.subItemMeta}>
                            {sub.due_date
                              ? HOUSING.oftenAndDue({
                                  often: frequencyLabel(sub.frequency),
                                  day: formatDate(sub.due_date, 'dayMonth'),
                                })
                              : frequencyLabel(sub.frequency)}
                          </div>
                        </div>
                      </div>
                      <div class={styles.subItemAmount}>{formatCurrency(sub.amount)}</div>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </div>
        </>
      )}

      {initialLoad() && housings().length === 0 ? (
        <div class={styles.emptyState}>{HOUSING.loading}</div>
      ) : housings().length === 0 && housingsRead() === 'failed' ? (
        <DidNotLoad testId="housing" onRetry={() => void loadHousings()}>
          {HOUSING.notLoaded}
        </DidNotLoad>
      ) : housings().length === 0 ? (
        <div class={styles.emptyState} data-test-id="housing-empty">
          <p>{HOUSING.none}</p>
          <p>{HOUSING.noneHelp}</p>
          <Writable>
            <button class={styles.btnPrimary} onClick={openAdd}>
              {HOUSING.addExpense}
            </button>
          </Writable>
        </div>
      ) : (
        <div class={styles.housingList} data-test-id="housing-list">
          <For each={housings()}>
            {(housing) => (
              <div class={styles.housingCard} data-test-id="housing-card">
                <div class={styles.housingHeader}>
                  <div class={styles.housingIcon}>
                    <HousingMark type={housing.type} />
                  </div>
                  <div class={styles.housingInfo}>
                    <h3 class={styles.housingName} data-test-id="housing-card-name">
                      {getPropertyName(housing)}
                    </h3>
                    <p class={styles.housingType} data-test-id="housing-card-type">
                      {housingKind(housing.type)}
                    </p>
                  </div>
                  <div class={styles.housingActions}>
                    <span data-test-id="housing-card-autopay">
                      {housing.autopay === true || housing.autopay === 1 ? (
                        <Badge status="success">{HOUSING.autopay}</Badge>
                      ) : (
                        <Badge status="default">{HOUSING.manual}</Badge>
                      )}
                    </span>
                    <Writable>
                      <span data-test-id="housing-card-delete">
                        <ConfirmButton
                          class={`${styles.btnSm} ${styles.btnGhost}`}
                          onConfirm={() => deleteHousing(housing.id)}
                          message={HOUSING.deleteQuestion}
                          aria-label={HOUSING.delete}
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
                <div class={styles.housingAmount}>
                  <div class={styles.amountLabel}>{HOUSING.monthlyCost}</div>
                  <div class={styles.amountValue} data-test-id="housing-card-amount">
                    {formatAmount(getMonthlyAmount(housing))}
                  </div>
                </div>
                <div class={styles.housingDetails}>
                  <div class={styles.detailItem}>
                    <span class={styles.detailLabel}>{HOUSING.due}</span>
                    <span class={styles.detailValue} data-test-id="housing-card-due">
                      {housing.due_date ? dueDay(housing.due_date) : HOUSING.notSet}
                    </span>
                  </div>
                  {housing.notes && (
                    <div class={styles.detailItem}>
                      <span class={styles.detailLabel}>{HOUSING.notes}</span>
                      <span class={styles.detailValue} data-test-id="housing-card-notes">
                        {housing.notes}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </For>
        </div>
      )}

      <Show when={showAddModal()}>
        <HousingDialog form={housingForm} onClose={() => setShowAddModal(false)} />
      </Show>
    </div>
  )
}
