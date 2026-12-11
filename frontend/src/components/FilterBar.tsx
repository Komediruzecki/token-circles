/**
 * FilterBar Component
 * Single-line filter bar with categories, tags, search, date presets, reconcile
 */
import { createMemo, createSignal, For } from 'solid-js'
import { REDESIGN_CAN_OPEN } from '../core/redesignGate'
import { monthPeriod, parseLocalDate, toRange } from '../utils/period'
import styles from './FilterBar.module.css'

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

interface FilterOption {
  id: number
  name: string
  color: string
  type?: string
}

interface AccountOption {
  id: number
  name: string
}

interface FilterState {
  categories?: FilterOption[]
  tags?: FilterOption[]
  selectedCategories: number[] | undefined
  selectedTags: number[] | undefined
  dateRange: { from: string; to: string }
  selectedPreset: string
}

interface FilterBarProps {
  categories: FilterOption[]
  tags: FilterOption[]
  accounts?: AccountOption[]
  selectedCategories: number[] | undefined
  selectedTags: number[] | undefined
  selectedAccountIds?: number[]
  dateRange: { from: string; to: string }
  selectedPreset: string
  showReconciled?: boolean
  reconciledCount?: number
  onToggleReconciled?: () => void
  onCategoryChange?: (ids: number[]) => void
  onAccountChange?: (ids: number[]) => void
  searchTerm?: string
  onSearchChange?: (term: string) => void
  filterType?: string
  onFilterTypeChange?: (type: string) => void
  /** Hide the built-in date presets/month-year/custom-range UI (the page owns date via PeriodBar). */
  hideDateControls?: boolean
  /**
   * Given, the row starts with "Auto-categorize", which runs this. With the redesign gate open the
   * Transactions header has no buttons, and the tool sits in the row of the list it works on.
   */
  onAutoCategorize?: () => void
  /**
   * The reconciled toggle and the clear control say what they do (a name and a tooltip), and on a
   * phone they follow the search on the left instead of sitting at the right edge. Redesign gate.
   */
  labelledTools?: boolean
  onChange: (filters: FilterState) => void
}

export default function FilterBar(props: FilterBarProps) {
  const [isTagDropdownOpen, setIsTagDropdownOpen] = createSignal(false)
  const [isCatDropdownOpen, setIsCatDropdownOpen] = createSignal(false)
  const [isAccountDropdownOpen, setIsAccountDropdownOpen] = createSignal(false)

  const selectedTags = () => props.selectedTags || []
  const selectedCats = () => props.selectedCategories || []
  const selectedAccts = () => props.selectedAccountIds || []

  const closeAllDropdowns = () => {
    setIsTagDropdownOpen(false)
    setIsCatDropdownOpen(false)
    setIsAccountDropdownOpen(false)
  }

  const toggleTagDropdown = () => {
    setIsTagDropdownOpen(!isTagDropdownOpen())
    setIsCatDropdownOpen(false)
    setIsAccountDropdownOpen(false)
  }

  const toggleCatDropdown = () => {
    setIsCatDropdownOpen(!isCatDropdownOpen())
    setIsTagDropdownOpen(false)
    setIsAccountDropdownOpen(false)
  }

  const toggleAccountDropdown = () => {
    setIsAccountDropdownOpen(!isAccountDropdownOpen())
    setIsCatDropdownOpen(false)
    setIsTagDropdownOpen(false)
  }

  const toggleAccount = (accountId: number) => {
    if (selectedAccts().includes(accountId)) {
      props.onAccountChange?.(selectedAccts().filter((id) => id !== accountId))
    } else {
      props.onAccountChange?.([...selectedAccts(), accountId])
    }
  }

  const toggleTag = (tagId: number) => {
    const idx = selectedTags().indexOf(tagId)
    if (idx >= 0) {
      props.onChange({
        selectedCategories: props.selectedCategories,
        selectedTags: selectedTags().filter((id) => id !== tagId),
        dateRange: props.dateRange,
        selectedPreset: props.selectedPreset,
      })
    } else {
      props.onChange({
        selectedCategories: props.selectedCategories,
        selectedTags: [...selectedTags(), tagId],
        dateRange: props.dateRange,
        selectedPreset: props.selectedPreset,
      })
    }
  }

  const toggleCat = (catId: number) => {
    const idx = selectedCats().indexOf(catId)
    if (idx >= 0) {
      if (props.onCategoryChange)
        props.onCategoryChange(selectedCats().filter((id) => id !== catId))
    } else {
      if (props.onCategoryChange) props.onCategoryChange([...selectedCats(), catId])
    }
  }

  const clearFilters = () => {
    if (props.onCategoryChange) props.onCategoryChange([])
    if (props.onAccountChange) props.onAccountChange([])
    if (props.onSearchChange) props.onSearchChange('')
    if (props.onFilterTypeChange) props.onFilterTypeChange('all')
    props.onChange({
      selectedCategories: [],
      selectedTags: [],
      dateRange: { from: '', to: '' },
      selectedPreset: 'all',
    })
  }

  const catLabel = () => {
    if (selectedCats().length === 0) return 'All Categories'
    return `${selectedCats().length} Selected`
  }

  const tagLabel = () => {
    if (selectedTags().length === 0) return 'All Tags'
    return `${selectedTags().length} Selected`
  }

  const accountLabel = () => {
    const ids = selectedAccts()
    if (ids.length === 0) return 'All Accounts'
    if (ids.length === 1) {
      const acct = props.accounts?.find((a) => a.id === ids[0])
      return acct ? acct.name : '1 Selected'
    }
    return `${ids.length} Selected`
  }

  const now = createMemo(() => new Date())
  const currentYear = createMemo(() => now().getFullYear())
  const currentMonth = createMemo(() => now().getMonth())

  const derivedMonth = createMemo(() => {
    const dr = props.dateRange
    if (dr && dr.from) {
      const d = parseLocalDate(dr.from)
      if (!isNaN(d.getTime())) return d.getMonth()
    }
    return currentMonth()
  })

  const derivedYear = createMemo(() => {
    const dr = props.dateRange
    if (dr && dr.from) {
      const d = parseLocalDate(dr.from)
      if (!isNaN(d.getTime())) return d.getFullYear()
    }
    return currentYear()
  })

  const years = createMemo(() => {
    const range: number[] = []
    for (let y = currentYear() - 5; y <= currentYear() + 5; y++) range.push(y)
    return range
  })

  const handleMonthYearChange = (month: number, year: number) => {
    props.onChange({
      selectedCategories: props.selectedCategories,
      selectedTags: props.selectedTags,
      dateRange: toRange(monthPeriod(year, month)),
      selectedPreset: 'custom',
    })
  }

  const handlePresetClick = (preset: string) => {
    props.onChange({
      selectedCategories: props.selectedCategories,
      selectedTags: props.selectedTags,
      dateRange: props.dateRange,
      selectedPreset: preset,
    })
  }

  const handleDateChange = (field: 'from' | 'to') => (e: Event) => {
    const target = e.target as HTMLInputElement
    props.onChange({
      selectedCategories: props.selectedCategories,
      selectedTags: props.selectedTags,
      dateRange: { ...props.dateRange, [field]: target.value },
      selectedPreset: 'custom',
    })
  }

  /** The reconciled toggle's name: what a press does, and how many reconciled entries there are. */
  const reconciledName = () => {
    const count = props.reconciledCount ?? 0
    const what = props.showReconciled ? 'Hide reconciled' : 'Show reconciled'
    return count > 0 ? `${what}, ${count} ${count === 1 ? 'entry' : 'entries'}` : what
  }

  return (
    <div
      class={styles.filterBar}
      classList={{ [styles.toolsLeft]: REDESIGN_CAN_OPEN && props.labelledTools === true }}
      data-test-id="filter-bar"
      data-tour="transactions-filters"
    >
      <div class={styles.filterRow}>
        {REDESIGN_CAN_OPEN && props.onAutoCategorize && (
          <button
            type="button"
            class={`${styles.filterBtn} ${styles.autoCategorize}`}
            data-test-id="auto-categorize-btn"
            onClick={() => props.onAutoCategorize?.()}
          >
            <svg
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
            <span class={styles.filterLabel}>Auto-categorize</span>
          </button>
        )}
        {/* Category dropdown */}
        <div class={styles.filterDropdown}>
          <button
            class={styles.filterBtn}
            data-test-id="transactions-filter-category"
            onClick={toggleCatDropdown}
          >
            <span class={styles.filterLabel}>{catLabel()}</span>
            <svg
              width="10"
              height="10"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {isCatDropdownOpen() && (
            <div class={styles.dropdownContent}>
              <div class={styles.optionList}>
                <label class={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={selectedCats().length === 0}
                    onChange={clearFilters}
                  />
                  All Categories
                </label>
                <For each={props.categories}>
                  {(cat) => (
                    <label class={styles.checkboxLabel}>
                      <input
                        type="checkbox"
                        checked={selectedCats().includes(cat.id)}
                        onChange={() => {
                          toggleCat(cat.id)
                        }}
                      />
                      <span class={styles.catDot} style={{ background: cat.color || '#94a3b8' }} />
                      <span>{cat.name}</span>
                    </label>
                  )}
                </For>
              </div>
            </div>
          )}
        </div>

        {/* Account dropdown */}
        {props.accounts && props.accounts.length > 0 && (
          <div class={styles.filterDropdown}>
            <button class={styles.filterBtn} onClick={toggleAccountDropdown}>
              <span class={styles.filterLabel}>{accountLabel()}</span>
              <svg
                width="10"
                height="10"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {isAccountDropdownOpen() && (
              <div class={styles.dropdownContent}>
                <div class={styles.optionList}>
                  <label class={styles.checkboxLabel}>
                    <input
                      type="checkbox"
                      checked={selectedAccts().length === 0}
                      onChange={() => {
                        props.onAccountChange?.([])
                      }}
                    />
                    All Accounts
                  </label>
                  <For each={props.accounts}>
                    {(acct) => (
                      <label class={styles.checkboxLabel}>
                        <input
                          type="checkbox"
                          checked={selectedAccts().includes(acct.id)}
                          onChange={() => {
                            toggleAccount(acct.id)
                          }}
                        />
                        <span>{acct.name}</span>
                      </label>
                    )}
                  </For>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tag dropdown */}
        <div class={styles.filterDropdown}>
          <button class={styles.filterBtn} onClick={toggleTagDropdown}>
            <span class={styles.filterLabel}>{tagLabel()}</span>
            <svg
              width="10"
              height="10"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {isTagDropdownOpen() && (
            <div class={styles.dropdownContent}>
              <div class={styles.optionList}>
                <label class={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={selectedTags().length === 0}
                    onChange={clearFilters}
                  />
                  All Tags
                </label>
                <For each={props.tags}>
                  {(tag) => (
                    <label class={styles.checkboxLabel}>
                      <input
                        type="checkbox"
                        checked={selectedTags().includes(tag.id)}
                        onChange={() => {
                          toggleTag(tag.id)
                        }}
                      />
                      <span
                        class={styles.tagDot}
                        style={{ background: tag.color || 'var(--primary)' }}
                      />
                      <span>{tag.name}</span>
                    </label>
                  )}
                </For>
              </div>
            </div>
          )}
        </div>

        {/* Type filter */}
        {props.onFilterTypeChange && (
          <div class={styles.typeBtns} data-test-id="transactions-type-filter">
            <For each={['all', 'income', 'expense', 'transfer']}>
              {(t) => (
                <button
                  class={`${styles.typeBtn} ${(props.filterType || 'all') === t ? styles.typeBtnActive : ''}`}
                  onClick={() => props.onFilterTypeChange?.(t)}
                  data-test-id={`transactions-type-${t}`}
                >
                  {t === 'all' ? 'All' : t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              )}
            </For>
          </div>
        )}

        {/* Search */}
        {props.onSearchChange !== undefined && (
          <input
            type="text"
            class={styles.searchInput}
            data-test-id="transactions-search"
            placeholder="Search..."
            value={props.searchTerm || ''}
            onInput={(e) => props.onSearchChange?.((e.target as HTMLInputElement).value)}
          />
        )}

        {/* Date presets + month/year nav — hidden when the page drives date via PeriodBar */}
        {!props.hideDateControls && (
          <>
            <div class={styles.dateFilters} data-test-id="transactions-date-presets">
              <For each={['all', 'month', 'lastMonth', 'year']}>
                {(p) => (
                  <button
                    class={`${styles.presetBtn} ${props.selectedPreset === p ? styles.presetBtnActive : ''}`}
                    onClick={() => {
                      handlePresetClick(p)
                    }}
                  >
                    {p === 'all'
                      ? 'All Time'
                      : p === 'month'
                        ? 'This Month'
                        : p === 'lastMonth'
                          ? 'Last Month'
                          : 'This Year'}
                  </button>
                )}
              </For>
            </div>

            <div class={styles.monthYearNav}>
              <select
                class={styles.monthYearSelect}
                value={derivedMonth()}
                onChange={(e) => {
                  handleMonthYearChange(parseInt(e.currentTarget.value), derivedYear())
                }}
              >
                <For each={MONTH_NAMES}>{(name, i) => <option value={i()}>{name}</option>}</For>
              </select>
              <select
                class={styles.monthYearSelect}
                value={derivedYear()}
                onChange={(e) => {
                  handleMonthYearChange(derivedMonth(), parseInt(e.currentTarget.value))
                }}
              >
                <For each={years()}>{(y) => <option value={y}>{y}</option>}</For>
              </select>
            </div>
          </>
        )}

        {/* Actions */}
        <div class={styles.filterActions}>
          {props.onToggleReconciled !== undefined && (
            <button
              class={`${styles.reconcileToggle} ${props.showReconciled ? '' : styles.reconcileToggleActive}`}
              onClick={props.onToggleReconciled}
              title={props.showReconciled ? 'Hide reconciled' : 'Show reconciled'}
              aria-label={REDESIGN_CAN_OPEN && props.labelledTools ? reconciledName() : undefined}
              data-test-id={
                REDESIGN_CAN_OPEN && props.labelledTools ? 'reconciled-toggle' : undefined
              }
            >
              <svg
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {(props.reconciledCount ?? 0) > 0 && (
                <span class={styles.reconcileBadge}>{props.reconciledCount}</span>
              )}
            </button>
          )}
          <button
            class={styles.clearBtn}
            onClick={clearFilters}
            title={REDESIGN_CAN_OPEN && props.labelledTools ? 'Clear filters' : undefined}
            aria-label={REDESIGN_CAN_OPEN && props.labelledTools ? 'Clear filters' : undefined}
            data-test-id={
              REDESIGN_CAN_OPEN && props.labelledTools ? 'clear-filters-btn' : undefined
            }
          >
            <svg
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Click-outside backdrop for dropdowns */}
      {(isCatDropdownOpen() || isTagDropdownOpen() || isAccountDropdownOpen()) && (
        <div class={styles.dropdownBackdrop} onClick={closeAllDropdowns} />
      )}

      {/* Custom date inputs */}
      {!props.hideDateControls && props.selectedPreset === 'custom' && (
        <div class={styles.customDates}>
          <div class={styles.dateInput}>
            <label class={styles.inputLabel}>From</label>
            <input
              type="date"
              class={styles.input}
              value={props.dateRange.from}
              onInput={handleDateChange('from')}
            />
          </div>
          <div class={styles.dateInput}>
            <label class={styles.inputLabel}>To</label>
            <input
              type="date"
              class={styles.input}
              value={props.dateRange.to}
              onInput={handleDateChange('to')}
            />
          </div>
        </div>
      )}
    </div>
  )
}
