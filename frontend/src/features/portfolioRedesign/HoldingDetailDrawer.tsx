/**
 * HoldingDetailDrawer: flat 420px right slide-over (desktop) / keyboard-aware bottom sheet
 * (<= 768px mobile) matching AccountDetailDrawer 1:1.
 *
 * Shows ticker tile, position name, portfolio weight, Market Value + Unrealized Return,
 * 2x2 position metrics, inline edit form with 15-significant-digit precision and 16px mobile
 * inputs, and a ConfirmButton delete footer (replacing raw browser window.confirm()).
 */
import { createEffect } from 'solid-js'
import { checkHoldingEdit } from '../../../../shared/holdingSchema'
import { fieldErrorsOf } from '../../../../shared/refusal'
import ConfirmButton from '../../components/ConfirmButton'
import { createForm, Field, FormNotice, SubmitButton } from '../../components/form'
import { Writable } from '../../components/WriteGate'
import { apiPut, formatCurrency, getLocalCurrency, showToast } from '../../core/api'
import { activeIsReadOnly } from '../../core/profileAccess'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { holdingBody } from '../holdingForm'
import shell from '../redesignShell/RedesignShell.module.css'
import { formatShares, formatSignedPct, signedExactMoney } from './portfolioModel'
import styles from './PortfolioRedesign.module.css'
import type { HoldingFormValues } from '../holdingForm'
import type { EnrichedHolding } from './portfolioModel'

export interface HoldingDetailDrawerProps {
  holding: EnrichedHolding
  onClose: () => void
  onDelete: (holding: EnrichedHolding) => Promise<void>
}

const EXACT_NUM = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  maximumSignificantDigits: 15,
})

function formValuesFor(holding: EnrichedHolding): HoldingFormValues {
  return {
    ticker: holding.ticker,
    shares: EXACT_NUM.format(holding.shares),
    purchase_price: EXACT_NUM.format(holding.purchase_price),
    purchase_date: holding.purchase_date,
    notes: holding.notes || '',
  }
}

export default function HoldingDetailDrawer(props: HoldingDetailDrawerProps) {
  useSheetViewport(() => true)

  const form = createForm<HoldingFormValues>({
    initial: formValuesFor(props.holding),
    check: (values) => fieldErrorsOf(checkHoldingEdit(holdingBody(values), { ...props.holding })),
    send: async (values) => {
      if (activeIsReadOnly()) return
      const body = holdingBody(values)
      await apiPut(`/api/portfolio/holdings/${props.holding.id}`, body)
      showToast(`Saved your changes to "${String(body.ticker)}".`, 'success')
    },
    failure: "Couldn't save the holding. Try again.",
  })

  createEffect(() => {
    form.reset(formValuesFor(props.holding))
  })

  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())
  const positive = () => props.holding.gain >= 0

  return (
    <div
      class={styles.overlay}
      data-test-id="holding-detail-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: props.onClose })
        }}
        class={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="holding-drawer-title"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.sheetHandle} aria-hidden="true" />
        <div class={styles.drawerHead}>
          <div class={styles.drawerHeadLeft}>
            <span class={`${styles.tickerTile} ${styles.tickerTileLg}`}>
              {props.holding.ticker}
            </span>
            <div class={styles.drawerIdentity}>
              <h2 id="holding-drawer-title" class={styles.drawerTitle}>
                {props.holding.displayName}
              </h2>
              <div class={styles.drawerSub} data-test-id="holding-drawer-meta">
                {props.holding.assetClass} · {props.holding.weightPct.toFixed(1)}% of portfolio
              </div>
            </div>
          </div>
          <button
            type="button"
            class={styles.drawerClose}
            data-read-only-ok="true"
            data-test-id="holding-drawer-close"
            aria-label="Close holding details"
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
            <div class={shell.kpiLabel}>Market value</div>
            <div class={styles.drawerHeroValue} data-test-id="holding-drawer-value">
              {money(props.holding.marketValue)}
            </div>
          </div>
          <div
            class={styles.drawerHeroMeta}
            classList={{
              [styles.toneIncome]: positive(),
              [styles.toneExpense]: !positive(),
            }}
            data-test-id="holding-drawer-return"
          >
            <div>{signedExactMoney(props.holding.gain)}</div>
            <div>{formatSignedPct(props.holding.gainPercent)} unrealized</div>
          </div>
        </div>

        <div class={styles.drawerMetaGrid}>
          <div class={styles.drawerStat}>
            <div class={styles.drawerStatLabel}>Shares held</div>
            <div class={styles.drawerStatValue}>{formatShares(props.holding.shares)}</div>
          </div>
          <div class={styles.drawerStat}>
            <div class={styles.drawerStatLabel}>Average cost</div>
            <div class={styles.drawerStatValue}>{money(props.holding.purchase_price)}</div>
          </div>
          <div class={styles.drawerStat}>
            <div class={styles.drawerStatLabel}>
              {props.holding.hasLiveQuote ? 'Live price' : 'Unit price'}
            </div>
            <div class={styles.drawerStatValue}>{money(props.holding.unitPrice)}</div>
          </div>
          <div class={styles.drawerStat}>
            <div class={styles.drawerStatLabel}>Cost basis</div>
            <div class={styles.drawerStatValue}>{money(props.holding.costBasis)}</div>
          </div>
        </div>

        <Writable>
          <form class={styles.drawerForm} {...form.attrs} data-test-id="holding-drawer-form">
            <FormNotice form={form} testId="holding-drawer-notice" />
            <div class={styles.drawerFormTwoCol}>
              <Field
                form={form}
                name="shares"
                label="Shares"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputMode="decimal"
                    class={shell.textInput}
                    data-test-id="holding-drawer-shares"
                    value={form.values.shares}
                    onInput={(e) => form.set('shares', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
              <Field
                form={form}
                name="purchase_price"
                label={`Avg cost (${getLocalCurrency()})`}
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputMode="decimal"
                    class={shell.textInput}
                    data-test-id="holding-drawer-price"
                    value={form.values.purchase_price}
                    onInput={(e) => form.set('purchase_price', e.currentTarget.value)}
                    required
                  />
                )}
              </Field>
            </div>
            <Field
              form={form}
              name="purchase_date"
              label="Purchase date"
              class={styles.formGroup}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <input
                  {...control}
                  type="date"
                  class={shell.textInput}
                  data-test-id="holding-drawer-date"
                  value={form.values.purchase_date}
                  onInput={(e) => form.set('purchase_date', e.currentTarget.value)}
                  required
                />
              )}
            </Field>
            <Field
              form={form}
              name="notes"
              label="Notes"
              class={styles.formGroup}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <input
                  {...control}
                  type="text"
                  class={shell.textInput}
                  data-test-id="holding-drawer-notes"
                  placeholder="Optional notes"
                  value={form.values.notes}
                  onInput={(e) => form.set('notes', e.currentTarget.value)}
                />
              )}
            </Field>
            <SubmitButton
              class={shell.btnPrimary}
              data-test-id="holding-drawer-save"
              busy={form.submitting()}
              busyLabel="Saving..."
            >
              Save position
            </SubmitButton>
          </form>
        </Writable>

        <Writable>
          <div class={styles.drawerDangerFooter}>
            <div class={styles.drawerDangerCopy}>
              <span class={styles.drawerDangerTitle}>Delete holding</span>
              <span class={styles.drawerDangerHint}>
                Removes {props.holding.ticker} from your portfolio.
              </span>
            </div>
            <ConfirmButton
              class={styles.dangerBtn}
              data-test-id="holding-delete-btn"
              aria-label={`Delete ${props.holding.ticker}`}
              title={`Delete ${props.holding.ticker}?`}
              message={`Remove ${props.holding.ticker} from your portfolio? This cannot be undone.`}
              label="Delete"
              onConfirm={() => props.onDelete(props.holding)}
            />
          </div>
        </Writable>
      </div>
    </div>
  )
}
