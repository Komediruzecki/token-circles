/**
 * TransactionFilterSheet: mobile bottom sheet holding Category, Account, and Tag filters
 * (16px touch inputs), Reconciled visibility toggle, Auto-categorize action, and bulk-select mode
 * toggle. Flat --card-bg surface with 1px --border-dialog, circular close button, useSheetViewport,
 * and touch-safe dialogFocus.
 */
import { For, Show } from 'solid-js'
import { Writable } from '../../components/WriteGate'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './TransactionsRedesign.module.css'
import type { Category, Tag } from '../../types/models'

export interface TransactionFilterSheetProps {
  categories: Category[]
  accounts: Array<{ id: number; name: string }>
  tags: Tag[]
  selectedCategoryId: number | null
  selectedAccountId: number | null
  selectedTagId: number | null
  showReconciled: boolean
  uncategorizedCount: number
  mobileSelectMode: boolean
  matchCount: number
  onCategoryChange: (id: number | null) => void
  onAccountChange: (id: number | null) => void
  onTagChange: (id: number | null) => void
  onToggleReconciled: () => void
  onOpenAutoCategorize: () => void
  onToggleMobileSelectMode: () => void
  onResetFilters: () => void
  onClose: () => void
}

export default function TransactionFilterSheet(props: TransactionFilterSheetProps) {
  useSheetViewport(() => true)

  return (
    <div
      class={styles.overlay}
      data-test-id="tx-filter-sheet-overlay"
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
        aria-labelledby="tx-filter-sheet-title"
        data-test-id="tx-filter-sheet"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.sheetHandle} aria-hidden="true" />
        <div class={styles.drawerHead}>
          <div class={styles.drawerIdentity}>
            <h2 id="tx-filter-sheet-title" class={styles.drawerTitle}>
              Filters & tools
            </h2>
            <div class={styles.drawerSub}>
              {props.matchCount} {props.matchCount === 1 ? 'entry matches' : 'entries match'}
            </div>
          </div>
          <button
            type="button"
            class={styles.drawerClose}
            aria-label="Close filters"
            data-test-id="tx-filter-sheet-close"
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

        <div class={styles.drawerBody}>
          <div class={styles.fieldGroup}>
            <label class={styles.fieldLabel} for="filter-sheet-category">
              Category
            </label>
            <select
              id="filter-sheet-category"
              class={styles.fieldControl}
              data-test-id="filter-sheet-category"
              value={props.selectedCategoryId ?? ''}
              onChange={(e) => {
                const raw = e.currentTarget.value
                props.onCategoryChange(raw ? parseInt(raw, 10) : null)
              }}
            >
              <option value="">All categories</option>
              <For each={props.categories}>
                {(cat) => (
                  <option value={String(cat.id)} selected={cat.id === props.selectedCategoryId}>
                    {cat.name}
                  </option>
                )}
              </For>
            </select>
          </div>

          <div class={styles.fieldGroup}>
            <label class={styles.fieldLabel} for="filter-sheet-account">
              Account
            </label>
            <select
              id="filter-sheet-account"
              class={styles.fieldControl}
              data-test-id="filter-sheet-account"
              value={props.selectedAccountId ?? ''}
              onChange={(e) => {
                const raw = e.currentTarget.value
                props.onAccountChange(raw ? parseInt(raw, 10) : null)
              }}
            >
              <option value="">All accounts</option>
              <For each={props.accounts}>
                {(acc) => (
                  <option value={String(acc.id)} selected={acc.id === props.selectedAccountId}>
                    {acc.name}
                  </option>
                )}
              </For>
            </select>
          </div>

          <div class={styles.fieldGroup}>
            <label class={styles.fieldLabel} for="filter-sheet-tag">
              Tag
            </label>
            <select
              id="filter-sheet-tag"
              class={styles.fieldControl}
              data-test-id="filter-sheet-tag"
              value={props.selectedTagId ?? ''}
              onChange={(e) => {
                const raw = e.currentTarget.value
                props.onTagChange(raw ? parseInt(raw, 10) : null)
              }}
            >
              <option value="">All tags</option>
              <For each={props.tags}>
                {(tag) => (
                  <option value={String(tag.id)} selected={tag.id === props.selectedTagId}>
                    {tag.name}
                  </option>
                )}
              </For>
            </select>
          </div>

          <div class={styles.toggleRow}>
            <div class={styles.toggleCopy}>
              <span class={styles.toggleTitle}>Show reconciled</span>
              <span class={styles.toggleHint}>Include bank-matched entries in the list</span>
            </div>
            <button
              type="button"
              role="switch"
              class={styles.switchBtn}
              aria-checked={props.showReconciled}
              aria-label="Show reconciled transactions"
              data-test-id="filter-sheet-reconciled"
              onClick={() => {
                props.onToggleReconciled()
              }}
            />
          </div>

          <Writable>
            <div class={styles.sheetSectionLabel}>Tools</div>
            <div class={styles.sheetToolGrid}>
              <button
                type="button"
                class={styles.sheetToolBtn}
                data-test-id="filter-sheet-auto-categorize"
                onClick={() => {
                  props.onClose()
                  props.onOpenAutoCategorize()
                }}
              >
                Auto-categorize
                <Show when={props.uncategorizedCount > 0}>
                  <span>({props.uncategorizedCount})</span>
                </Show>
              </button>

              <button
                type="button"
                class={styles.sheetToolBtn}
                classList={{ [styles.sheetToolBtnActive]: props.mobileSelectMode }}
                aria-pressed={props.mobileSelectMode}
                data-test-id="filter-sheet-select-mode"
                onClick={() => {
                  props.onToggleMobileSelectMode()
                  props.onClose()
                }}
              >
                {props.mobileSelectMode ? 'Exit selection' : 'Select multiple'}
              </button>
            </div>
          </Writable>
        </div>

        <div class={styles.drawerFooter}>
          <button
            type="button"
            class={shell.btnSecondary}
            data-test-id="filter-sheet-reset"
            onClick={() => {
              props.onResetFilters()
            }}
          >
            Reset filters
          </button>
          <button
            type="button"
            class={shell.btnPrimary}
            data-test-id="filter-sheet-apply"
            onClick={() => {
              props.onClose()
            }}
          >
            Show {props.matchCount} {props.matchCount === 1 ? 'entry' : 'entries'}
          </button>
        </div>
      </div>
    </div>
  )
}
