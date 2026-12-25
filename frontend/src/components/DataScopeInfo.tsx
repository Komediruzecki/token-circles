/**
 * DataScopeInfo — wraps InfoTip with always-visible data-scope disclosure.
 *
 * Shows a subtle active indicator dot on the circled-i trigger whenever category exclusions,
 * multi-profile household selection, or tag filters narrow or alter the displayed numbers.
 * The popover lists active scope details, exact excluded categories and period sums, and
 * offers a one-click toggle to include or hide excluded categories in the current view.
 */
import { createMemo, Show } from 'solid-js'
import { formatCurrency, getLocalCurrency } from '../core/api'
import { SCOPE } from './dataScope.messages'
import styles from './DataScopeInfo.module.css'
import InfoTip from './InfoTip'
import type { DataScopeSummary, ExcludedCategorySummary } from '../../../shared/dataScope'

export interface DataScopeInfoProps {
  /** Normal explanation for the card or chart. */
  text: string
  /** Optional test id forwarded to InfoTip. */
  testId?: string
  /** Which metric type this indicator describes. */
  metricKind?: 'income' | 'expense' | 'net' | 'all' | 'balance'
  /** Data-scope metadata returned by the API when exclusions are configured. */
  scope?: DataScopeSummary | null
  /** Names of selected profiles when viewing multiple household profiles. */
  profiles?: string[]
  /** Active tag filter name (if any). */
  tagName?: string | null
  /** Forwarded to InfoTip: beside a card's title, whose line keeps its own height. */
  overhang?: boolean
  /** One-click toggle handler to switch `?include_excluded=1` in this view. */
  onToggleIncludeExcluded?: () => void
  /**
   * Whether to render the circled-i icon even when no scope filter or exclusion is active.
   * Defaults to true (for KPI cards); pass false on chart headers that only need an indicator
   * when exclusions or filters are active.
   */
  alwaysShow?: boolean
}

function relevantAmount(
  cat: ExcludedCategorySummary,
  kind: DataScopeInfoProps['metricKind']
): number {
  if (kind === 'income') return cat.income
  if (kind === 'expense') return cat.expense
  return cat.total
}

export default function DataScopeInfo(props: DataScopeInfoProps) {
  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

  const excludedList = createMemo(() => props.scope?.excludedCategories ?? [])
  const hasExcludedCategories = createMemo(() => excludedList().length > 0)
  const includeExcluded = createMemo(() => Boolean(props.scope?.includeExcluded))
  const hasMultiProfiles = createMemo(() => (props.profiles?.length ?? 0) > 1)
  const hasTagFilter = createMemo(() => Boolean(props.tagName))

  const hasActiveScope = createMemo(() => {
    if (props.metricKind === 'balance') {
      return hasMultiProfiles() || hasTagFilter()
    }
    return hasExcludedCategories() || includeExcluded() || hasMultiProfiles() || hasTagFilter()
  })

  const shouldRender = createMemo(() => (props.alwaysShow ?? true) || hasActiveScope())

  const excludedBreakdown = createMemo(() => {
    const kind = props.metricKind
    const cats = excludedList()
    const withAmount = cats.filter((c) => relevantAmount(c, kind) > 0)
    const target = withAmount.length > 0 ? withAmount : cats
    return target.map((c) => {
      const amt = relevantAmount(c, kind)
      return amt > 0 ? `${c.name} (${money(amt)})` : c.name
    })
  })

  const excludedPeriodSum = createMemo(() => {
    const scope = props.scope
    if (!scope) return 0
    if (props.metricKind === 'income') return scope.excludedIncome
    if (props.metricKind === 'expense') return scope.excludedExpense
    return scope.excludedIncome + scope.excludedExpense
  })

  const ariaLabel = createMemo(() => {
    const parts = [props.text]
    if (hasMultiProfiles()) parts.push(SCOPE.profilesAre({ names: props.profiles!.join(', ') }))
    if (hasTagFilter()) parts.push(SCOPE.tagIs({ name: props.tagName! }))
    if (props.metricKind === 'balance' && hasExcludedCategories()) {
      parts.push(SCOPE.balancesShort)
    } else if (hasExcludedCategories()) {
      const categories = excludedBreakdown().join(', ')
      parts.push(
        includeExcluded()
          ? SCOPE.showingExcluded({ categories })
          : SCOPE.excludedAre({ categories })
      )
    }
    return parts.join(' ')
  })

  const isInteractive = createMemo(
    () =>
      Boolean(props.onToggleIncludeExcluded) &&
      props.metricKind !== 'balance' &&
      (hasExcludedCategories() || includeExcluded())
  )

  return (
    <Show when={shouldRender()}>
      <InfoTip
        text={props.text}
        label={ariaLabel()}
        testId={props.testId}
        active={hasActiveScope()}
        interactive={isInteractive()}
        overhang={props.overhang}
      >
        <Show
          when={
            hasMultiProfiles() || hasTagFilter() || hasExcludedCategories() || includeExcluded()
          }
        >
          <div class={styles.scopeBody} data-test-id="data-scope-details">
            <Show when={hasMultiProfiles()}>
              <div class={styles.scopeRow}>
                <span class={styles.scopeKey}>{SCOPE.profiles}</span>{' '}
                <span>{props.profiles!.join(', ')}</span>
              </div>
            </Show>
            <Show when={hasTagFilter()}>
              <div class={styles.scopeRow}>
                <span class={styles.scopeKey}>{SCOPE.tag}</span> <span>{props.tagName}</span>
              </div>
            </Show>
            <Show when={props.metricKind === 'balance' && hasExcludedCategories()}>
              <div class={styles.scopeNote}>{SCOPE.balances}</div>
            </Show>
            <Show when={props.metricKind !== 'balance' && hasExcludedCategories()}>
              <div class={styles.scopeRow} data-test-id="data-scope-excluded-list">
                <span class={styles.scopeKey}>
                  {includeExcluded() ? SCOPE.including : SCOPE.excluded}
                </span>{' '}
                <span>{excludedBreakdown().join(', ')}</span>
                <Show when={excludedPeriodSum() > 0 && excludedList().length > 1}>
                  <span class={styles.scopeTotal}>
                    {' '}
                    {SCOPE.total({ amount: money(excludedPeriodSum()) })}
                  </span>
                </Show>
              </div>
            </Show>
            <Show when={isInteractive()}>
              <button
                type="button"
                class={styles.toggleBtn}
                data-test-id="data-scope-toggle-excluded"
                onClick={(e) => {
                  e.stopPropagation()
                  props.onToggleIncludeExcluded?.()
                }}
              >
                {includeExcluded() ? SCOPE.hide : SCOPE.include}
              </button>
            </Show>
          </div>
        </Show>
      </InfoTip>
    </Show>
  )
}
