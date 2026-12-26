/**
 * One holding: a slide-over of 420 px on a wide screen, a sheet from the bottom on a phone.
 *
 * What it is worth and what it made, then its figures, a line each. Edit opens the page's form in place of
 * this sheet, as an account's does, so a figure never stands beside the field that holds it. Delete is in
 * the menu beside the cross.
 */
import { For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { formatPercent } from '../../../../shared/i18n/format'
import { MENU_ICONS } from '../../components/menuIcon'
import SheetMenu from '../../components/SheetMenu'
import { Writable } from '../../components/WriteGate'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { showConfirm } from '../../core/confirmStore'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import shell from '../redesignShell/RedesignShell.module.css'
import { HOLDING } from './holding.messages'
import { formatShares, formatSignedPct, signedExactMoney } from './portfolioModel'
import styles from './PortfolioRedesign.module.css'
import type { EnrichedHolding } from './portfolioModel'

export interface HoldingDetailDrawerProps {
  holding: EnrichedHolding
  onClose: () => void
  onEdit: (holding: EnrichedHolding) => void
  onDelete: (holding: EnrichedHolding) => Promise<void>
}

export default function HoldingDetailDrawer(props: HoldingDetailDrawerProps) {
  useSheetViewport(() => true)

  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

  /** Its ticker, unless that is what it is called, then what it is and its part of the whole. */
  const about = () => {
    const { ticker, displayName, assetClass, weightPct } = props.holding
    const kind = HOLDING.kind(assetClass)
    const weight = formatPercent(weightPct, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })
    return displayName.toUpperCase() === ticker.toUpperCase()
      ? HOLDING.about({ kind, weight })
      : HOLDING.aboutNamed({ ticker, kind, weight })
  }

  const figures = (): [string, string][] => [
    [HOLDING.shares, formatShares(props.holding.shares)],
    [
      props.holding.hasLiveQuote ? HOLDING.livePrice : HOLDING.unitPrice,
      money(props.holding.unitPrice),
    ],
    [HOLDING.averageCost, money(props.holding.purchase_price)],
    [HOLDING.costBasis, money(props.holding.costBasis)],
    [HOLDING.purchaseDate, formatDate(props.holding.purchase_date)],
  ]

  /** What was noted, unless it is what the holding is called: then the title says it. */
  const notes = () => {
    const text = props.holding.notes?.trim()
    return text && text !== props.holding.displayName ? text : null
  }

  const askToDelete = async () => {
    // Held through the question: the page can read its list again behind it.
    const { holding } = props
    const sure = await showConfirm(HOLDING.deleteSure({ ticker: holding.ticker }), {
      title: HOLDING.deleteThis({ ticker: holding.ticker }),
      confirmText: HOLDING.delete,
      danger: true,
    })
    if (sure) await props.onDelete(holding)
  }

  return (
    <div
      class={styles.overlay}
      data-test-id="holding-detail-drawer"
      {...pressBeside(() => {
        props.onClose()
      })}
    >
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: props.onClose })
        }}
        class={styles.sheet}
        data-side-sheet=""
        role="dialog"
        aria-modal="true"
        aria-labelledby="holding-drawer-title"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.sheetHandle} aria-hidden="true" />
        <div class={styles.drawerHead}>
          <div class={styles.drawerIdentity}>
            <h2 id="holding-drawer-title" class={styles.drawerTitle}>
              {props.holding.displayName}
            </h2>
            <div class={styles.drawerSub} data-test-id="holding-drawer-meta">
              {about()}
            </div>
          </div>
          <Writable>
            <SheetMenu
              label={HOLDING.more({ ticker: props.holding.ticker })}
              testId="holding-drawer-more"
              items={[
                {
                  label: HOLDING.delete,
                  icon: MENU_ICONS.delete,
                  danger: true,
                  testId: 'holding-delete-btn',
                  onSelect: () => void askToDelete(),
                },
              ]}
            />
          </Writable>
          <button
            type="button"
            class={styles.drawerClose}
            data-read-only-ok="true"
            data-test-id="holding-drawer-close"
            aria-label={HOLDING.close}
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
            <div class={shell.kpiLabel}>{HOLDING.marketValue}</div>
            <div class={styles.drawerHeroValue} data-test-id="holding-drawer-value">
              {money(props.holding.marketValue)}
            </div>
          </div>
          <div
            class={styles.drawerHeroMeta}
            classList={{
              [styles.toneIncome]: props.holding.gain > 0,
              [styles.toneExpense]: props.holding.gain < 0,
            }}
            data-test-id="holding-drawer-return"
          >
            <div>{signedExactMoney(props.holding.gain)}</div>
            <div>{HOLDING.unrealized({ percent: formatSignedPct(props.holding.gainPercent) })}</div>
          </div>
        </div>

        <dl class={styles.drawerFacts} data-test-id="holding-drawer-facts">
          <For each={figures()}>
            {([name, value]) => (
              <div>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            )}
          </For>
          <Show when={notes()}>
            {(text) => (
              <div class={styles.drawerNote}>
                <dt>{HOLDING.notes}</dt>
                <dd>{text()}</dd>
              </div>
            )}
          </Show>
        </dl>

        <Writable>
          <div class={styles.drawerActions}>
            <button
              type="button"
              class={`${shell.ctrlBtn} ${styles.drawerActionBtn}`}
              data-test-id="holding-edit-btn"
              onClick={() => {
                props.onEdit(props.holding)
              }}
            >
              {WORDS.edit}
            </button>
          </div>
        </Writable>
      </div>
    </div>
  )
}
