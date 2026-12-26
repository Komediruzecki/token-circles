/**
 * One bill or subscription: a slide-over of 420 px on a wide screen, a sheet from the bottom on a phone.
 *
 * Its price and when it is due (for a paid one, how its latest payment was made), what it comes to, and
 * one filled button: Mark paid, or Resume for a paused one. Edit stands beside it. Pause and Delete are in
 * the menu beside the cross.
 * All write controls are gated by <Writable> on the profile that owns the item: with several
 * profiles selected, the item can be another profile's, and its changes go there.
 */
import { createMemo, createResource, onCleanup, Show } from 'solid-js'
import { MENU_ICONS } from '../../components/menuIcon'
import ProfileOwnerBadge from '../../components/ProfileOwnerBadge'
import SheetMenu from '../../components/SheetMenu'
import { Writable } from '../../components/WriteGate'
import { answered } from '../../core/answered'
import { apiGet, formatCurrency, getLocalCurrency } from '../../core/api'
import { showConfirm } from '../../core/confirmStore'
import { entityVersion } from '../../core/dataVersions'
import { frequencySuffix } from '../../core/subscriptionMath'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import { handFocusOn } from '../../utils/returnFocus'
import { daysToDue, dueDateLabel, dueInWords, nextDue } from '../billDue'
import { paymentLine } from '../billPayment'
import { createFreeAlternatives } from '../freeAlternatives/createFreeAlternatives'
import FreeAlternativesInSheet from '../freeAlternatives/FreeAlternativesInSheet'
import FreeAlternativesRow from '../freeAlternatives/FreeAlternativesRow'
import shell from '../redesignShell/RedesignShell.module.css'
import { BILLS } from './bills.messages'
import styles from './BillsRedesign.module.css'
import {
  isRecurringActive,
  itemMonthlyEquiv,
  recurringCategoryLabel,
  recurringKind,
} from './clusterRecurringItems'
import RecurringIconTile from './RecurringIconTile'
import type { OverflowMenuItem } from '../../components/OverflowMenu'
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
   * focus back to it. Resume leaves it when the item runs again. Focus goes to the drawer instead of out of it: from the button as it goes,
   * and from the sheet when the button went first.
   */
  const keepFocusFrom = (button: HTMLElement) => {
    handFocusOn(button, () => sheet ?? null)
    onCleanup(() => {
      if (document.activeElement === button) sheet?.focus({ preventScroll: true })
    })
  }

  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

  /** "Subscriptions · Subscription" says it twice: the category goes unsaid where it is only the kind. */
  const about = () => {
    const word = kind() === 'bill' ? BILLS.regularBill : BILLS.subscription
    const category = recurringCategoryLabel(props.item)
    const words = [word, kind() === 'bill' ? BILLS.regularBills : BILLS.subscriptions]
    const same = words.some((w) => w.toLowerCase() === category.toLowerCase())
    return same ? word : BILLS.categoryAndKind({ category, kind: word })
  }

  const askToDelete = async () => {
    const id = props.item.id
    const sure = await showConfirm(BILLS.cantUndo, {
      title: BILLS.deleteThis({ name: props.item.name }),
      confirmText: BILLS.delete,
      danger: true,
    })
    if (sure) await props.onDelete(id)
  }

  const rarely = (): OverflowMenuItem[] => [
    // A paused one has Resume as its button.
    ...(active()
      ? [
          {
            label: BILLS.pause,
            icon: MENU_ICONS.pause,
            testId: 'drawer-pause-btn',
            onSelect: () => void props.onTogglePause(props.item.id),
          },
        ]
      : []),
    {
      label: BILLS.delete,
      icon: MENU_ICONS.delete,
      danger: true,
      testId: 'drawer-delete-btn',
      onSelect: () => void askToDelete(),
    },
  ]

  return (
    <div
      class={styles.overlay}
      data-test-id="recurring-detail-drawer"
      {...pressBeside(() => {
        props.onClose()
      })}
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
                  {about()}
                </div>
              </div>
            </div>
            <Writable profileId={props.item.profile_id}>
              <SheetMenu
                label={BILLS.more({ name: props.item.name })}
                testId="recurring-drawer-more"
                items={rarely()}
              />
            </Writable>
            <button
              type="button"
              class={styles.drawerClose}
              data-read-only-ok="true"
              data-test-id="recurring-drawer-close"
              aria-label={BILLS.closeItem}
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

          <dl class={styles.drawerFacts}>
            {/* A price by the month is the figure over this line already. */}
            <Show when={frequencySuffix(props.item.frequency) !== 'mo'}>
              <div>
                <dt>{BILLS.aMonth}</dt>
                <dd>{money(monthly())}</dd>
              </div>
            </Show>
            <Show when={frequencySuffix(props.item.frequency) !== 'yr'}>
              <div>
                <dt>{BILLS.aYear}</dt>
                <dd>{money(monthly() * 12)}</dd>
              </div>
            </Show>
            <div>
              <dt>{BILLS.autopay}</dt>
              <dd>{props.item.autopay ? BILLS.autopayOn : BILLS.autopayOff}</dd>
            </div>
          </dl>

          <FreeAlternativesRow alternatives={alternatives} />

          <Writable profileId={props.item.profile_id}>
            <div class={styles.drawerActions}>
              <Show
                when={active()}
                fallback={
                  <button
                    ref={keepFocusFrom}
                    type="button"
                    class={`${shell.btnPrimary} ${styles.drawerActionPrimary}`}
                    data-test-id="drawer-resume-btn"
                    onClick={() => void props.onTogglePause(props.item.id)}
                  >
                    {BILLS.resume}
                  </button>
                }
              >
                <Show when={!props.item.paid}>
                  <button
                    ref={keepFocusFrom}
                    type="button"
                    class={`${shell.btnPrimary} ${styles.drawerActionPrimary}`}
                    data-test-id="drawer-mark-paid-btn"
                    disabled={isPaying()}
                    onClick={() => void props.onMarkPaid(props.item.id)}
                  >
                    {isPaying() ? BILLS.paying : BILLS.markPaid}
                  </button>
                </Show>
              </Show>
              <button
                type="button"
                class={`${shell.ctrlBtn} ${styles.drawerActionBtn}`}
                data-test-id="drawer-edit-btn"
                onClick={() => {
                  props.onEdit(props.item)
                }}
              >
                {BILLS.edit}
              </button>
            </div>
          </Writable>
        </FreeAlternativesInSheet>
      </div>
    </div>
  )
}
