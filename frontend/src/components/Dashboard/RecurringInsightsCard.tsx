/**
 * Recurring Insights Card Component
 * Shows insights about recurring transactions
 */
import { createMemo, createSignal, For } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { api, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { withinTime } from '../../core/loadFailure'
import { refetchOnActive } from '../../core/pageVisibility'
import { rethrow } from '../WidgetBoundary'
import styles from './RecurringInsightsCard.module.css'

interface RecurringItem {
  id: number
  description: string
  amount: number
  type: string
  frequency: string
  next_date: string | null
  category_name: string | null
  category_color: string | null
}

export default function RecurringInsightsCard() {
  const [items, setItems] = createSignal<RecurringItem[]>([])
  const [loading, setLoading] = createSignal(true)
  // A failed read is shown in the card's place by its WidgetBoundary (Dashboard.tsx), not as
  // "No recurring transactions found", which said something untrue.
  const [error, setError] = createSignal<unknown>(null)

  const load = async () => {
    try {
      const data = await withinTime(api.getRecurring())
      setItems(Array.isArray(data) ? data : [])
      setError(null)
    } catch (failure) {
      setError(failure)
    } finally {
      setLoading(false)
    }
  }

  // It used to load once per session in onMount, so a recurring row added on Transactions, or a
  // profile switch, never reached it. Now it follows both — and resume — while the Dashboard is
  // visible, deferring to the next show while it is hidden. Each row's colour is its category's,
  // joined on the server, so a category write reloads the card as well.
  const state = useAppState()
  refetchOnActive(
    'dashboard',
    () => [state.profileVersion, entityVersion('recurring'), entityVersion('categories')],
    () => {
      void load()
    }
  )

  const upcoming = createMemo(() =>
    items()
      .filter((i) => i.next_date)
      .sort((a, b) => a.next_date!.localeCompare(b.next_date!))
      .slice(0, 5)
  )

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: getLocalCurrency() }).format(
      amount
    )

  const freqCounts = createMemo(() => {
    const counts: Record<string, number> = {}
    for (const i of items()) {
      counts[i.frequency] = (counts[i.frequency] || 0) + 1
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1])
  })

  return (
    <div class={styles.card}>
      {rethrow(error())}
      {loading() ? (
        <div class={styles.emptyState}>Loading...</div>
      ) : items().length === 0 ? (
        <div class={styles.emptyState}>
          <p style={{ 'margin-bottom': '4px' }}>No recurring transactions found</p>
          <p style={{ 'font-size': '12px', color: 'var(--text-secondary)' }}>
            Set up regular transactions to see insights here
          </p>
        </div>
      ) : (
        <>
          <div class={styles.freqRow}>
            <For each={freqCounts().slice(0, 4)}>
              {([freq, count]) => (
                <span class={styles.freqBadge}>
                  {count} {freq}
                </span>
              )}
            </For>
          </div>
          <div class={styles.insightsList}>
            <For each={upcoming()}>
              {(item) => (
                <div class={styles.insightItem}>
                  <span
                    class={styles.dot}
                    style={{ 'background-color': item.category_color || '#94a3b8' }}
                  />
                  <div class={styles.insightContent}>
                    <div class={styles.insightTitle}>{item.description}</div>
                    <div class={styles.insightDescription}>
                      {formatDate(item.next_date!, 'dayMonth')} • {item.frequency}
                    </div>
                  </div>
                  <span class={`${styles.amount} ${styles[item.type]}`}>
                    {item.type === 'income' ? '+' : '-'}
                    {formatCurrency(item.amount)}
                  </span>
                </div>
              )}
            </For>
          </div>
        </>
      )}
    </div>
  )
}
