/**
 * TransactionFilterSheet: mobile bottom sheet holding multi-select Category, Account, and Tag
 * chip pickers (44px touch targets, color dots + category icons, zero native OS select popups),
 * Reconciled visibility toggle, Auto-categorize action, and bulk-select mode toggle. Flat
 * --card-bg surface with 1px --border-dialog, circular close button, useSheetViewport, and
 * touch-safe dialogFocus.
 */
import { createMemo, For, Match, Show, Switch } from 'solid-js'
import { compareText } from '../../../../shared/i18n/format'
import { getCategorySvg } from '../../components/CategoryIcon'
import Toggle from '../../components/Toggle'
import { Writable } from '../../components/WriteGate'
import { knownAccountType } from '../../core/accountTypes'
import { ownColour, tagColour } from '../../core/categoryColour'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './TransactionsRedesign.module.css'
import type { ReadState } from '../../components/Figure'
import type { Category, Tag } from '../../types/models'

const SHORT_ACCOUNT_TYPES: Record<string, string> = {
  giro: 'Checking',
  savings: 'Savings',
  ib: 'Investment',
  cash: 'Cash',
  credit: 'Credit',
}

function shortAccountMeta(type?: string): string | undefined {
  if (!type) return undefined
  const known = knownAccountType(type)
  return known ? SHORT_ACCOUNT_TYPES[known] : undefined
}

export interface TransactionFilterSheetProps {
  categories: Category[]
  accounts: Array<{ id: number; name: string; type?: string }>
  tags: Tag[]
  /** Each list's read: with nothing in, only an answer says there is none. */
  categoriesRead: ReadState
  accountsRead: ReadState
  tagsRead: ReadState
  onRetryCategories: () => void
  onRetryAccounts: () => void
  onRetryTags: () => void
  selectedCategories: number[]
  selectedAccountIds: number[]
  selectedTags: number[]
  showReconciled: boolean
  uncategorizedCount: number
  mobileSelectMode: boolean
  matchCount: number
  onCategoriesChange: (ids: number[]) => void
  onAccountsChange: (ids: number[]) => void
  onTagsChange: (ids: number[]) => void
  onToggleReconciled: () => void
  onOpenAutoCategorize: () => void
  onToggleMobileSelectMode: () => void
  onResetFilters: () => void
  onClose: () => void
}

function toggleId(ids: readonly number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
}

function CheckGlyph() {
  return (
    <svg
      class={styles.pickerCheck}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M2.2 6.2 4.8 8.8 9.8 3.2" />
    </svg>
  )
}

export default function TransactionFilterSheet(props: TransactionFilterSheetProps) {
  useSheetViewport(() => true)
  let tagsGroup: HTMLDivElement | undefined
  let categoriesGroup: HTMLDivElement | undefined
  let accountsGroup: HTMLDivElement | undefined

  const selectedCatSet = createMemo(() => new Set(props.selectedCategories))
  const selectedAccSet = createMemo(() => new Set(props.selectedAccountIds))
  const selectedTagSet = createMemo(() => new Set(props.selectedTags))

  const sortedCategories = createMemo(() =>
    [...props.categories].sort((a, b) => {
      const gA = a.type === 'income' ? 1 : a.type === 'transfer' ? 2 : 0
      const gB = b.type === 'income' ? 1 : b.type === 'transfer' ? 2 : 0
      if (gA !== gB) return gA - gB
      return compareText(a.name, b.name)
    })
  )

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
        data-side-sheet=""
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
              Filters &amp; tools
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
          {/* Categories multi-select picker */}
          <div
            ref={categoriesGroup}
            class={styles.fieldGroup}
            tabindex="-1"
            data-test-id="filter-sheet-category"
          >
            <div class={styles.pickerHead}>
              <span class={styles.fieldLabel}>
                Categories
                <Show when={props.selectedCategories.length > 0}>
                  <span class={styles.pickerCount}>({props.selectedCategories.length})</span>
                </Show>
              </span>
              <Show when={props.selectedCategories.length > 0}>
                <button
                  type="button"
                  class={styles.pickerClearBtn}
                  onClick={() => {
                    props.onCategoriesChange([])
                  }}
                >
                  Clear
                </button>
              </Show>
            </div>
            <div
              class={styles.pickerChipList}
              role="group"
              aria-label="Filter by category"
              data-test-id="filter-sheet-category-list"
            >
              <button
                type="button"
                class={styles.pickerChip}
                classList={{ [styles.pickerChipActive]: props.selectedCategories.length === 0 }}
                aria-pressed={props.selectedCategories.length === 0}
                onClick={() => {
                  props.onCategoriesChange([])
                }}
              >
                <Show when={props.selectedCategories.length === 0}>
                  <CheckGlyph />
                </Show>
                <span>All categories</span>
              </button>
              <For each={sortedCategories()}>
                {(cat) => {
                  const active = () => selectedCatSet().has(cat.id)
                  return (
                    <button
                      type="button"
                      class={styles.pickerChip}
                      classList={{ [styles.pickerChipActive]: active() }}
                      aria-pressed={active()}
                      data-test-id={`filter-sheet-category-${cat.id}`}
                      onClick={() => {
                        props.onCategoriesChange(toggleId(props.selectedCategories, cat.id))
                      }}
                    >
                      <span
                        class={styles.pickerIcon}
                        style={{ '--own': ownColour(cat.color) ?? undefined }}
                        aria-hidden="true"
                      >
                        {getCategorySvg(cat.name, 14, cat.icon ?? null)}
                      </span>
                      <span class={styles.pickerChipLabel}>{cat.name}</span>
                      <Show when={active()}>
                        <CheckGlyph />
                      </Show>
                    </button>
                  )
                }}
              </For>
            </div>
            <Show when={props.categories.length === 0 && props.categoriesRead === 'failed'}>
              <DidNotLoad
                testId="filter-sheet-categories"
                onRetry={props.onRetryCategories}
                focusTarget={() => categoriesGroup}
              >
                Your categories didn't load.
              </DidNotLoad>
            </Show>
          </div>

          {/* Accounts multi-select picker */}
          <div
            ref={accountsGroup}
            class={styles.fieldGroup}
            tabindex="-1"
            data-test-id="filter-sheet-account"
          >
            <div class={styles.pickerHead}>
              <span class={styles.fieldLabel}>
                Accounts
                <Show when={props.selectedAccountIds.length > 0}>
                  <span class={styles.pickerCount}>({props.selectedAccountIds.length})</span>
                </Show>
              </span>
              <Show when={props.selectedAccountIds.length > 0}>
                <button
                  type="button"
                  class={styles.pickerClearBtn}
                  onClick={() => {
                    props.onAccountsChange([])
                  }}
                >
                  Clear
                </button>
              </Show>
            </div>
            <div
              class={styles.pickerChipList}
              role="group"
              aria-label="Filter by account"
              data-test-id="filter-sheet-account-list"
            >
              <button
                type="button"
                class={styles.pickerChip}
                classList={{ [styles.pickerChipActive]: props.selectedAccountIds.length === 0 }}
                aria-pressed={props.selectedAccountIds.length === 0}
                onClick={() => {
                  props.onAccountsChange([])
                }}
              >
                <Show when={props.selectedAccountIds.length === 0}>
                  <CheckGlyph />
                </Show>
                <span>All accounts</span>
              </button>
              <For each={props.accounts}>
                {(acc) => {
                  const active = () => selectedAccSet().has(acc.id)
                  // "Checking Account" says its kind itself: "Checking" after it said it twice.
                  const meta = () => {
                    const kind = shortAccountMeta(acc.type)
                    return kind && acc.name.toLowerCase().includes(kind.toLowerCase())
                      ? undefined
                      : kind
                  }
                  return (
                    <button
                      type="button"
                      class={styles.pickerChip}
                      classList={{ [styles.pickerChipActive]: active() }}
                      aria-pressed={active()}
                      data-test-id={`filter-sheet-account-${acc.id}`}
                      onClick={() => {
                        props.onAccountsChange(toggleId(props.selectedAccountIds, acc.id))
                      }}
                    >
                      <span class={styles.pickerChipLabel}>{acc.name}</span>
                      <Show when={meta()}>
                        {(m) => <span class={styles.pickerChipMeta}>{m()}</span>}
                      </Show>
                      <Show when={active()}>
                        <CheckGlyph />
                      </Show>
                    </button>
                  )
                }}
              </For>
            </div>
            <Show when={props.accounts.length === 0 && props.accountsRead === 'failed'}>
              <DidNotLoad
                testId="filter-sheet-accounts"
                onRetry={props.onRetryAccounts}
                focusTarget={() => accountsGroup}
              >
                Your accounts didn't load.
              </DidNotLoad>
            </Show>
          </div>

          {/* Tags multi-select picker */}
          <div
            ref={tagsGroup}
            class={styles.fieldGroup}
            tabindex="-1"
            data-test-id="filter-sheet-tag"
          >
            <div class={styles.pickerHead}>
              <span class={styles.fieldLabel}>
                Tags
                <Show when={props.selectedTags.length > 0}>
                  <span class={styles.pickerCount}>({props.selectedTags.length})</span>
                </Show>
              </span>
              <Show when={props.selectedTags.length > 0}>
                <button
                  type="button"
                  class={styles.pickerClearBtn}
                  onClick={() => {
                    props.onTagsChange([])
                  }}
                >
                  Clear
                </button>
              </Show>
            </div>
            <Show
              when={props.tags.length > 0}
              fallback={
                <Switch fallback={<p class={styles.pickerEmpty}>No tags created yet.</p>}>
                  <Match when={props.tagsRead === 'waiting'}>
                    <p class={styles.pickerEmpty}>Loading tags...</p>
                  </Match>
                  <Match when={props.tagsRead === 'failed'}>
                    <DidNotLoad
                      testId="filter-sheet-tags"
                      onRetry={props.onRetryTags}
                      focusTarget={() => tagsGroup}
                    >
                      Your tags didn't load.
                    </DidNotLoad>
                  </Match>
                </Switch>
              }
            >
              <div
                class={styles.pickerChipList}
                role="group"
                aria-label="Filter by tag"
                data-test-id="filter-sheet-tag-list"
              >
                <button
                  type="button"
                  class={styles.pickerChip}
                  classList={{ [styles.pickerChipActive]: props.selectedTags.length === 0 }}
                  aria-pressed={props.selectedTags.length === 0}
                  onClick={() => {
                    props.onTagsChange([])
                  }}
                >
                  <Show when={props.selectedTags.length === 0}>
                    <CheckGlyph />
                  </Show>
                  <span>All tags</span>
                </button>
                <For each={props.tags}>
                  {(tag) => {
                    const active = () => selectedTagSet().has(tag.id)
                    return (
                      <button
                        type="button"
                        class={styles.pickerChip}
                        classList={{ [styles.pickerChipActive]: active() }}
                        aria-pressed={active()}
                        data-test-id={`filter-sheet-tag-${tag.id}`}
                        onClick={() => {
                          props.onTagsChange(toggleId(props.selectedTags, tag.id))
                        }}
                      >
                        <span
                          class={styles.pickerDot}
                          style={{ background: tagColour(tag.color) }}
                          aria-hidden="true"
                        />
                        <span class={styles.pickerChipLabel}>{tag.name}</span>
                        <Show when={active()}>
                          <CheckGlyph />
                        </Show>
                      </button>
                    )
                  }}
                </For>
              </div>
            </Show>
          </div>

          <div class={styles.toggleRow}>
            <div class={styles.toggleCopy}>
              <span class={styles.toggleTitle}>Show reconciled</span>
            </div>
            <Toggle
              checked={props.showReconciled}
              aria-label="Show reconciled transactions"
              data-test-id="filter-sheet-reconciled"
              onChange={() => {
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
