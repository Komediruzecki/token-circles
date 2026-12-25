/**
 * RecurringDetailDrawer: flat 420px slide-over (desktop) / keyboard-aware bottom sheet
 * (<= 768px mobile) matching AccountDetailDrawer 1:1.
 *
 * Displays large theme-safe icon tile, scheduled charge, due status (for a paid bill, how its
 * latest payment was made), 2x2 cadence/status stats, Mark paid, Edit (opens full billForm modal),
 * Pause/Resume, and ConfirmButton Delete footer.
 * All write controls are gated by <Writable> on the profile that owns the item: with several
 * profiles selected, the item can be another profile's, and its changes go there.
 */
import { createMemo, createResource, onCleanup, Show } from 'solid-js'
import ConfirmButton from '../../components/ConfirmButton'
import ProfileOwnerBadge from '../../components/ProfileOwnerBadge'
import { Writable } from '../../components/WriteGate'
import { answered } from '../../core/answered'
import { apiGet, formatCurrency, getLocalCurrency } from '../../core/api'
import { entityVersion } from '../../core/dataVersions'
import { frequencySuffix } from '../../core/subscriptionMath'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { handFocusOn } from '../../utils/returnFocus'
import { daysToDue, dueDateLabel, dueInWords, nextDue } from '../billDue'
import { paymentLine } from '../billPayment'
import { createFreeAlternatives } from '../freeAlternatives/createFreeAlternatives'
import FreeAlternativesInSheet from '../freeAlternatives/FreeAlternativesInSheet'
import FreeAlternativesRow from '../freeAlternatives/FreeAlternativesRow'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import {
  isRecurringActive,
  itemMonthlyEquiv,
  recurringCategoryLabel,
  recurringKind,
} from './clusterRecurringItems'
import RecurringIconTile from './RecurringIconTile'
import type { BillPaymentFields } from '../billPayment'
import type { RecurringRecord } from './clusterRecurringItems'

export interface RecurringDetailDrawerProps {
  item: RecurringRecord
  /** Say whose item it is: the list on the page holds more than one profile's. */
  showOwner?: boolean
  markingPaid: () => Set<number>
  /** Where focus goes as the drawer shuts when what opened it has been drawn again or has gone. */
  returnFocusTo: () => HTMLElement | null | undefined
  onClose: () => void
  onMarkPaid: (id: number) => Promise<void>
  onTogglePause: (id: number) => Promise<void>
  onEdit: (item: RecurringRecord) => void
  onDelete: (id: number) => Promise<void>
}

export default function RecurringDetailDrawer(props: RecurringDetailDrawerProps) {
  useSheetViewport(() => true)

  const active = () => isRecurringActive(props.item)
  const kind = () => recurringKind(props.item)
  const monthly = () => itemMonthlyEquiv(props.item)
  const isPaying = () => props.markingPaid().has(props.item.id)
  const dueDays = () => daysToDue(props.item)

  // A paid bill's latest payment, for how it was paid: read from the profile that owns the bill when
  // the drawer opens on it, and again after any bills write.
  const [detail] = createResource(
    () => (props.item.paid ? `${props.item.id}|${entityVersion('bills')}` : false),
    async () =>
      apiGet<BillPaymentFields & { id: number }>(`/api/bills/${props.item.id}`, 'active', {
        profileId: props.item.profile_id,
      }).catch(() => null)
  )
  const latestPayment = () => {
    const bill = answered(detail)
    return bill && bill.id === props.item.id ? (bill.latest_payment ?? null) : null
  }

  const statusText = createMemo(() => {
    if (!active()) return 'Paused'
    if (props.item.paid) return 'Paid this cycle'
    if (dueDays() < 0) return 'Overdue'
    return 'Unpaid'
  })

  const dueSummary = createMemo(() => {
    if (!active()) return 'Paused'
    if (props.item.paid) {
      const payment = latestPayment()
      return payment ? paymentLine(payment) : 'Paid this cycle'
    }
    return dueInWords(dueDays())
  })

  // Only for a subscription: a bill's row is a rent or a loan, and has no free plan.
  const alternatives = createFreeAlternatives(() =>
    kind() === 'subscription'
      ? {
          id: props.item.id,
          name: props.item.name,
          amount: props.item.amount,
          frequency: props.item.frequency,
          paused: !active(),
        }
      : null
  )

  let sheet: HTMLDivElement | undefined
  /**
   * Mark paid leaves the drawer when its bill turns paid, and the sheet it opened has just handed
   * focus back to it. Focus goes to the drawer instead of out of it: from the button as it goes,
   * and from the sheet when the button went first.
   */
  const keepFocusFrom = (button: HTMLElement) => {
    handFocusOn(button, () => sheet ?? null)
    onCleanup(() => {
      if (document.activeElement === button) sheet?.focus({ preventScroll: true })
    })
  }

  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

  return (
    <div
      class={styles.overlay}
      data-test-id="recurring-detail-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          sheet = el
          alternatives.holdSheet(el)
          dialogFocus(el, {
            onEscape: () => {
              if (alternatives.shown()) alternatives.back()
              else props.onClose()
            },
            returnTo: () => props.returnFocusTo(),
          })
        }}
        class={styles.sheet}
        data-side-sheet=""
        role="dialog"
        aria-modal="true"
        aria-labelledby={alternatives.labelledBy('recurring-drawer-title')}
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.sheetHandle} aria-hidden="true" />
        <FreeAlternativesInSheet
          alternatives={alternatives}
          name={props.item.name}
          onClose={props.onClose}
        >
          <div class={styles.drawerHead}>
            <div class={styles.drawerHeadLeft}>
              <RecurringIconTile item={props.item} size="lg" paid={props.item.paid} />
              <div class={styles.drawerIdentity}>
                <h2 id="recurring-drawer-title" class={styles.drawerTitle}>
                  {props.item.name}
                </h2>
                <div class={styles.drawerSub} data-test-id="recurring-drawer-meta">
                  <Show when={props.showOwner}>
                    <ProfileOwnerBadge
                      profileId={props.item.profile_id}
                      class={styles.rowOwner}
                      testId="recurring-drawer-owner"
                    />{' '}
                  </Show>
                  {recurringCategoryLabel(props.item)} ·{' '}
                  {kind() === 'bill' ? 'Regular bill' : 'Subscription'}
                </div>
              </div>
            </div>
            <button
              type="button"
              class={styles.drawerClose}
              data-read-only-ok="true"
              data-test-id="recurring-drawer-close"
              aria-label="Close item details"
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

          <div class={styles.drawerHero}>
            <div>
              <div class={shell.kpiLabel}>Scheduled charge</div>
              <div class={styles.drawerHeroValue} data-test-id="recurring-drawer-amount">
                {money(props.item.amount)}
                <span class={styles.drawerHeroFreq}>/{frequencySuffix(props.item.frequency)}</span>
              </div>
            </div>
            <div class={styles.drawerHeroMeta}>
              <div
                data-test-id="recurring-drawer-due"
                classList={{
                  [styles.toneWarn]: active() && !props.item.paid && dueDays() <= 3,
                  [styles.tonePaid]: active() && props.item.paid,
                }}
              >
                {dueSummary()}
              </div>
              <div>{dueDateLabel(nextDue(props.item))}</div>
            </div>
          </div>

          <div class={styles.drawerMetaGrid}>
            <div class={styles.drawerStat}>
              <div class={styles.drawerStatLabel}>Monthly equivalent</div>
              <div class={styles.drawerStatValue}>{money(monthly())}/mo</div>
            </div>
            <div class={styles.drawerStat}>
              <div class={styles.drawerStatLabel}>Annual total</div>
              <div class={styles.drawerStatValue}>{money(monthly() * 12)}/yr</div>
            </div>
            <div class={styles.drawerStat}>
              <div class={styles.drawerStatLabel}>Autopay</div>
              <div class={styles.drawerStatValue}>{props.item.autopay ? 'Enabled' : 'Manual'}</div>
            </div>
            <div class={styles.drawerStat}>
              <div class={styles.drawerStatLabel}>Status</div>
              <div class={styles.drawerStatValue}>{statusText()}</div>
            </div>
          </div>

          <FreeAlternativesRow alternatives={alternatives} />

          <Writable profileId={props.item.profile_id}>
            <div class={styles.drawerActions}>
              <Show when={active() && !props.item.paid}>
                <button
                  ref={keepFocusFrom}
                  type="button"
                  class={`${shell.btnPrimary} ${styles.drawerActionPrimary}`}
                  data-test-id="drawer-mark-paid-btn"
                  disabled={isPaying()}
                  onClick={() => void props.onMarkPaid(props.item.id)}
                >
                  {isPaying() ? 'Paying...' : 'Mark paid'}
                </button>
              </Show>
              <button
                type="button"
                class={`${shell.ctrlBtn} ${styles.drawerActionBtn}`}
                data-test-id="drawer-edit-btn"
                onClick={() => {
                  props.onEdit(props.item)
                }}
              >
                Edit
              </button>
              <button
                type="button"
                class={`${shell.ctrlBtn} ${styles.drawerActionBtn}`}
                data-test-id="drawer-pause-btn"
                onClick={() => void props.onTogglePause(props.item.id)}
              >
                {active() ? 'Pause' : 'Resume'}
              </button>
            </div>
          </Writable>

          <Writable profileId={props.item.profile_id}>
            <div class={styles.drawerDangerFooter}>
              <div class={styles.drawerDangerCopy}>
                <span class={styles.drawerDangerTitle}>
                  Delete {kind() === 'bill' ? 'bill' : 'subscription'}
                </span>
              </div>
              <ConfirmButton
                class={styles.dangerBtn}
                data-test-id="drawer-delete-btn"
                aria-label={`Delete ${props.item.name}`}
                title={`Delete ${props.item.name}?`}
                message={`Delete this ${kind() === 'bill' ? 'bill' : 'subscription'}? This cannot be undone.`}
                label="Delete"
                onConfirm={() => props.onDelete(props.item.id)}
              />
            </div>
          </Writable>
        </FreeAlternativesInSheet>
      </div>
    </div>
  )
}
