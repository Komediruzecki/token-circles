/**
 * CounterpartyDetailDrawer: flat 420px right slide-over on desktop and
 * keyboard-aware bottom sheet on mobile (<= 768px).
 *
 * Shows exact directional cash flow (Net, Received, Paid out, Entries),
 * manual group reclassification (gated by activeIsReadOnly and persisted under
 * per-profile `/api/settings`), and up to 15 recent transactions with a deep
 * link to `#transactions`.
 */
import { createMemo, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { buildTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import { activeIsReadOnly } from '../../core/profileAccess'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { personHref } from '../people/peopleRoute'
import shell from '../redesignShell/RedesignShell.module.css'
import { COUNTERPARTIES } from './counterparties.messages'
import styles from './CounterpartiesRedesign.module.css'
import { fmtExact, fmtSignedExact, GROUP_OVERRIDES } from './counterpartyData'
import type {
  CounterpartyDateRange,
  CounterpartyEntity,
  CounterpartyOverride,
  CounterpartyPeriod,
} from './counterpartyData'

export interface CounterpartyDetailDrawerProps {
  entity: CounterpartyEntity
  period: CounterpartyPeriod
  dateRange: CounterpartyDateRange | null
  accountNameById: ReadonlyMap<number, string>
  matchedPersonId?: number | null
  savingGroup: boolean
  onClose: () => void
  onAssignGroup: (group: CounterpartyOverride) => void
  onResetGroup: () => void
}

const MAX_RECENT_TX = 15

export default function CounterpartyDetailDrawer(props: CounterpartyDetailDrawerProps) {
  useSheetViewport(() => true)

  const twoWay = () => props.entity.incoming > 0 && props.entity.outgoing > 0

  const subtitle = createMemo(() => {
    const date = formatDate(props.entity.lastDate, 'dayMonth')
    return twoWay()
      ? COUNTERPARTIES.twoWayLast({ date })
      : COUNTERPARTIES.categoryLast({ category: props.entity.primaryCategory, date })
  })

  const allEntriesHref = createMemo(() =>
    buildTransactionFilterHash({
      search: props.entity.name,
      ...(props.dateRange
        ? { from: props.dateRange.startDate, to: props.dateRange.endDate }
        : { period: 'all' }),
    })
  )

  const recentTransactions = createMemo(() => props.entity.transactions.slice(0, MAX_RECENT_TX))

  const groupHint = createMemo(() => {
    const why = COUNTERPARTIES.why(props.entity.autoReason)
    return props.entity.overridden ? `${COUNTERPARTIES.assigned} ${why}` : why
  })

  return (
    <div
      class={styles.overlay}
      data-test-id="counterparty-detail-drawer"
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
        aria-labelledby="cp-drawer-title"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.sheetHandle} aria-hidden="true" />
        <div class={styles.drawerHead}>
          <div class={styles.drawerIdentity}>
            <h2 id="cp-drawer-title" class={styles.drawerTitle} data-test-id="cp-drawer-title">
              {props.entity.name}
            </h2>
            <div class={styles.drawerSub} data-test-id="cp-drawer-sub">
              {subtitle()}
            </div>
          </div>
          <button
            type="button"
            class={styles.drawerClose}
            aria-label={COUNTERPARTIES.close}
            data-test-id="cp-drawer-close"
            data-read-only-ok=""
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
          <div class={shell.kpiLabel}>{COUNTERPARTIES.netWithin(props.period)}</div>
          <div
            class={styles.drawerHeroValue}
            classList={{
              [styles.toneIncome]: props.entity.net > 0,
              [styles.toneExpense]: props.entity.net < 0,
            }}
            data-test-id="cp-drawer-net"
          >
            {fmtSignedExact(props.entity.net)}
          </div>
          <div class={styles.drawerMiniStats}>
            <div>
              <div class={styles.miniStatLabel}>{COUNTERPARTIES.received}</div>
              <div class={`${styles.miniStatVal} ${styles.toneIncome}`} data-test-id="cp-drawer-in">
                {fmtExact(props.entity.incoming)}
              </div>
            </div>
            <div>
              <div class={styles.miniStatLabel}>{COUNTERPARTIES.paidOut}</div>
              <div
                class={`${styles.miniStatVal} ${styles.toneExpense}`}
                data-test-id="cp-drawer-out"
              >
                {fmtExact(props.entity.outgoing)}
              </div>
            </div>
            <div>
              <div class={styles.miniStatLabel}>{COUNTERPARTIES.entries}</div>
              <div class={styles.miniStatVal} data-test-id="cp-drawer-count">
                {props.entity.count}
              </div>
            </div>
          </div>
        </div>

        <div class={styles.drawerGroupBox} data-test-id="cp-drawer-group-section">
          <div class={styles.drawerSectionHead}>
            <span class={styles.drawerSectionLabel}>{COUNTERPARTIES.groupTitle}</span>
            <Show when={props.entity.overridden && !activeIsReadOnly()}>
              <button
                type="button"
                class={styles.resetAutoBtn}
                data-test-id="cp-drawer-reset-auto"
                disabled={props.savingGroup}
                onClick={() => {
                  props.onResetGroup()
                }}
              >
                {COUNTERPARTIES.resetToAuto}
              </button>
            </Show>
          </div>

          <Show
            when={!activeIsReadOnly()}
            fallback={
              <span class={styles.readOnlyGroupBadge} data-test-id="cp-drawer-group-readonly">
                {COUNTERPARTIES.group(props.entity.group)}
              </span>
            }
          >
            <div
              class={styles.groupPicker}
              role="radiogroup"
              aria-label={COUNTERPARTIES.assign}
              data-test-id="cp-drawer-group-picker"
            >
              <For each={GROUP_OVERRIDES}>
                {(group) => {
                  const selected = () => props.entity.group === group
                  return (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected()}
                      class={styles.groupPickBtn}
                      classList={{ [styles.groupPickBtnActive]: selected() }}
                      data-test-id={`cp-group-opt-${group}`}
                      disabled={props.savingGroup}
                      onClick={() => {
                        props.onAssignGroup(group)
                      }}
                    >
                      {COUNTERPARTIES.assignTo(group)}
                    </button>
                  )
                }}
              </For>
            </div>
          </Show>

          <p class={styles.drawerGroupHint} data-test-id="cp-drawer-group-hint">
            {groupHint()}
          </p>
        </div>

        <div class={styles.drawerTxSection}>
          <div class={styles.drawerSectionHead}>
            <span class={styles.drawerSectionLabel}>{COUNTERPARTIES.recent}</span>
            <Show when={props.matchedPersonId}>
              {(personId) => (
                <a
                  href={personHref(personId())}
                  class={shell.inlineLink}
                  data-test-id="cp-drawer-person-link"
                  onClick={() => {
                    props.onClose()
                  }}
                >
                  {COUNTERPARTIES.openWhoOwesWhom}
                </a>
              )}
            </Show>
            <a
              href={allEntriesHref()}
              class={styles.allEntriesLink}
              data-test-id="cp-drawer-all-entries"
              onClick={() => {
                props.onClose()
              }}
            >
              <span>{COUNTERPARTIES.allEntries}</span>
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

          <div data-test-id="cp-drawer-tx-list">
            <For each={recentTransactions()}>
              {(tx) => {
                const accountName = () =>
                  tx.accountId !== null && tx.accountId !== undefined
                    ? props.accountNameById.get(tx.accountId)
                    : undefined
                return (
                  <div class={styles.drawerTxRow} data-test-id="cp-drawer-tx-row">
                    <div class={styles.drawerTxCopy}>
                      <div class={styles.drawerTxDesc}>{tx.description}</div>
                      <div class={styles.drawerTxMeta}>
                        {tx.categoryName}
                        <Show when={accountName()}>{(acc) => <> · {acc()}</>}</Show>
                        {' · '}
                        {formatDate(tx.date, 'dayMonth')}
                      </div>
                    </div>
                    <span
                      class={styles.drawerTxAmt}
                      classList={{
                        [styles.toneIncome]: tx.type === 'income',
                        [styles.toneExpense]: tx.type === 'expense',
                      }}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {fmtExact(tx.baseAmount)}
                    </span>
                  </div>
                )
              }}
            </For>
          </div>
        </div>
      </div>
    </div>
  )
}
