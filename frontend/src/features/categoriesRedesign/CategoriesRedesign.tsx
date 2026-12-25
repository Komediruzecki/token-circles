/**
 * Redesigned Categories page (Pillar C).
 *
 * - Sticky top gradient header with PageTitle, ARIA role="tablist" filter pills
 *   (Expenses / Income / All), live search input, and headerAddsShown() fallback button.
 * - Registers usePageAdds('categories', { category: () => openModal(null) }).
 * - Unified 3-cell hairline KPI strip (Expense categories, Income categories, Excluded from totals).
 * - Compact scannable rows (~58px, 2-column desktop > 900px, 1-column mobile <= 900px) with
 *   color-tinted SVG icon tile, metadata line, budget status / 1-click Set budget jump to
 *   #budgets?focusCategory=<id>, and always-visible Edit action.
 * - Add / Edit Category modal (mobile bottom sheet via useSheetViewport + dialogFocus) reusing
 *   shared createCategoryForm, IconPicker gallery, 12-color constellation palette, and Delete
 *   confirmation behind ConfirmButton.
 * - With several profiles selected the page holds each one's categories: a row says whose it is
 *   (ProfileOwnerBadge), its actions follow that profile's share (rowIsReadOnly), and a change to
 *   it goes to that profile, never the active one (categoryForm.ts).
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  lazy,
  Show,
  Suspense,
} from 'solid-js'
import { CATEGORY_COLORS } from '../../../../shared/categoryColors'
import { DEFAULT_CATEGORY_COLOR } from '../../../../shared/categorySchema'
import { isExcludedCategory } from '../../../../shared/dataScope'
import {
  categoryLookup,
  effectiveKind,
  essentialOf,
  holdsTransfers,
  KIND_LABELS,
  kindForName,
  KINDS,
  readKind,
} from '../../../../shared/guidance/kinds'
import { getCategorySvg } from '../../components/CategoryIcon'
import ConfirmButton from '../../components/ConfirmButton'
import { FigureLine } from '../../components/Figure'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import IconPicker from '../../components/IconPicker'
import InfoTip from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import ProfileOwnerBadge, { spansProfiles } from '../../components/ProfileOwnerBadge'
import { Writable } from '../../components/WriteGate'
import {
  apiDelete,
  apiHouseholdGet,
  errorStatus,
  formatCurrency,
  getLocalCurrency,
  showToast,
} from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { profileReadScope } from '../../core/apiProfileScope'
import { setPage, useAppState } from '../../core/appStore'
import { categoryColour, ownColour } from '../../core/categoryColour'
import { entityVersion } from '../../core/dataVersions'
import { takeHashParam } from '../../core/hashRoute'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { activeIsReadOnly, rowIsReadOnly } from '../../core/profileAccess'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { toYYYYMM } from '../../utils/period'
import { createCategoryForm } from '../categoryForm'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import styles from './CategoriesRedesign.module.css'
import type { ZeroBasedAllocation, ZeroBasedResponse } from '../../types/models'
import type { CategoryFormValues } from '../categoryForm'

// The Remembered tab loads with its own code, only when it is opened.
const Remembered = lazy(() => import('./Remembered'))

type CategoryView = 'categories' | 'remembered'

const VIEWS: readonly { id: CategoryView; label: string }[] = [
  { id: 'categories', label: 'Categories' },
  { id: 'remembered', label: 'Remembered' },
]

type CategoryFilter = 'expense' | 'income' | 'all'

const CATEGORY_TABS: readonly { id: CategoryFilter; label: string }[] = [
  { id: 'expense', label: 'Expenses' },
  { id: 'income', label: 'Income' },
  { id: 'all', label: 'All' },
]

/** Every category has the same ink until one of these is picked for it (shared/categoryColors.ts). */
const COLOR_CHOICES = [{ name: 'No color', color: DEFAULT_CATEGORY_COLOR }, ...CATEGORY_COLORS]

interface Category {
  id: number
  name: string
  type: 'expense' | 'income' | (string & {})
  color: string
  icon: string | null
  profile_id: number
  parent_id?: number | null
  kind?: string | null
  essential?: number | boolean | null
  exclude_from_totals?: number | boolean | null
  holds_loans?: number | boolean | null
}

interface CategoryBudgetInfo {
  allocated: number
  spent: number
}

const formatCompactMoney = (amount: number): string => {
  const currency = getLocalCurrency()
  if (Math.abs(amount) > 0 && Math.abs(amount) < 1) {
    return formatCurrency(amount, currency)
  }
  return formatCurrency(Math.round(amount), currency).replace(/[.,]00(?=\D*$)/, '')
}

function capitalizeType(type: string): string {
  if (!type) return 'Category'
  return type.charAt(0).toUpperCase() + type.slice(1)
}

/**
 * A box of the category form, with what it means behind an "i". The whole row is its label, so a
 * press anywhere on it but the "i" ticks it; the box is named by its words alone.
 */
function CheckLine(props: {
  label: string
  testId: string
  info: string
  infoTestId?: string
  /** Why the box can't be changed now, in sight under its words. */
  why?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  const id = createUniqueId()
  return (
    <>
      <label class={styles.checkLine}>
        <input
          type="checkbox"
          data-test-id={props.testId}
          aria-labelledby={`${id}-name`}
          aria-describedby={props.why ? `${id}-why` : undefined}
          checked={props.checked}
          disabled={props.disabled}
          onChange={(e) => {
            props.onChange(e.currentTarget.checked)
          }}
        />
        <span id={`${id}-name`}>{props.label}</span>
        <InfoTip text={props.info} testId={props.infoTestId ?? `${props.testId}-info`} />
      </label>
      <Show when={props.why}>
        <span id={`${id}-why`} class={styles.checkWhy}>
          {props.why}
        </span>
      </Show>
    </>
  )
}

export default function CategoriesRedesign() {
  const state = useAppState()
  const { period } = usePeriod()
  // `#categories?view=remembered` opens on the Remembered tab.
  const [view, setView] = createViewChoice<CategoryView>('categories.view', 'categories')
  if (takeHashParam('categories', 'view') === 'remembered') setView('remembered')
  // The Categories tour points at the list and its buttons: it brings the Categories view back,
  // as Budgets brings back its allocations.
  createEffect(() => {
    if (!spotlightActive() || view() === 'categories') return
    const step = tourSteps()[spotlightStep()]
    if (step?.targetSelector?.includes('data-tour="categories-')) setView('categories')
  })
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<CategoryFilter, HTMLButtonElement>> = {}

  const month = () => toYYYYMM(period())

  const [categories, setCategories] = createSignal<Category[]>([])
  const [budgetsByCategory, setBudgetsByCategory] = createSignal<
    Record<number, CategoryBudgetInfo>
  >({})
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<string | null>(null)
  /** Whether the categories were read once: a tab's count is left out until it is known. */
  const [categoriesRead, setCategoriesRead] = createSignal(false)
  /**
   * What the limits on screen were read for (the profiles and the month), or null. A read that
   * failed is no "0 with monthly limits", and no "Set budget" on a category that has one.
   */
  const [budgetsReadFor, setBudgetsReadFor] = createSignal<string | null>(null)
  const budgetsRead = () => budgetsReadFor() !== null
  const [filterType, setFilterType] = createViewChoice<CategoryFilter>('categories.type', 'expense')
  const [searchQuery, setSearchQuery] = createSignal('')

  const [showModal, setShowModal] = createSignal(false)
  const [editingCategory, setEditingCategory] = createSignal<Category | null>(null)
  const [showIconPicker, setShowIconPicker] = createSignal(false)

  useSheetViewport(() => showModal())

  let loadSeq = 0

  const loadData = async () => {
    const seq = ++loadSeq
    const scope = `${profileReadScope()}|${month()}`
    setLoadError(null)
    try {
      const [allRes, budgetsRes] = await Promise.all([
        apiHouseholdGet<Category[]>('/api/categories'),
        apiHouseholdGet<ZeroBasedResponse>(
          `/api/budgets/zero-based?month=${encodeURIComponent(month())}`
        ).catch(() => null),
      ])
      if (seq !== loadSeq) return
      setCategories(Array.isArray(allRes) ? allRes : [])
      setCategoriesRead(true)

      // A refresh that fails keeps the limits it was meant to refresh.
      if (budgetsRes === null && budgetsReadFor() === scope) return
      setBudgetsReadFor(budgetsRes === null ? null : scope)
      const rawList = (budgetsRes?.allocations || budgetsRes?.categories || []) as Array<
        ZeroBasedAllocation & { allocated?: number; amount?: number; spent?: number }
      >
      const nextBudgets: Record<number, CategoryBudgetInfo> = {}
      for (const item of rawList) {
        nextBudgets[item.category_id] = {
          allocated: item.amount || item.allocated || 0,
          spent: item.spent || 0,
        }
      }
      setBudgetsByCategory(nextBudgets)
    } catch (err) {
      if (seq !== loadSeq) return
      setLoadError(plainMessage(err, "Couldn't load your categories. Try again."))
    } finally {
      if (seq === loadSeq) {
        setLoading(false)
        signalPageReady('categories')
      }
    }
  }

  refetchOnActive(
    'categories',
    () =>
      [
        state.profileVersion,
        month(),
        entityVersion('categories'),
        entityVersion('budgets'),
        entityVersion('transactions'),
      ] as const,
    () => {
      void loadData()
    }
  )

  const closeModal = () => {
    setShowModal(false)
    setShowIconPicker(false)
    setEditingCategory(null)
  }

  /** The colours to pick from, and the category's present one when it is another (picked before). */
  const colorChoices = createMemo(() => {
    const now = editingCategory()?.color?.toLowerCase()
    return now && ownColour(now) !== null && !COLOR_CHOICES.some(({ color }) => color === now)
      ? [...COLOR_CHOICES, { name: 'Current color', color: now }]
      : COLOR_CHOICES
  })

  const categoryForm = createCategoryForm({
    color: DEFAULT_CATEGORY_COLOR,
    editing: editingCategory,
    onSaved: () => {
      const savedType = categoryForm.values.type
      if (
        filterType() !== 'all' &&
        (savedType === 'expense' || savedType === 'income') &&
        filterType() !== savedType
      ) {
        setFilterType(savedType)
      }
      closeModal()
    },
    kinds: true,
    guessKind: (category) =>
      effectiveKind({ ...category, type: 'expense' }, categoryLookup(categories())),
  })

  const openModal = (category: Category | null) => {
    // An edit follows the share of the profile that owns the category; a new one goes to the
    // active profile.
    if (category ? rowIsReadOnly(category.profile_id) : activeIsReadOnly()) return
    setEditingCategory(category)
    categoryForm.open(category)
    setShowModal(true)
  }

  usePageAdds('categories', {
    category: () => {
      openModal(null)
    },
  })

  const guessFrom = (): 'name' | 'parent' | null => {
    const kind = categoryForm.guessed()
    if (kind === null) return null
    return kindForName(categoryForm.values.name) === kind ? 'name' : 'parent'
  }

  const guessedKindLabel = () => {
    const kind = categoryForm.guessed()
    if (kind === null) return 'None yet'
    return `From the ${guessFrom()}: ${KIND_LABELS[kind]}`
  }

  const kindHelp = () => {
    if (readKind(categoryForm.values.kind)) return 'What this category holds.'
    switch (guessFrom()) {
      case 'name':
        return "What this category holds. Until you pick one, it's guessed from the name."
      case 'parent':
        return 'What this category holds. Until you pick one, it follows the parent category.'
      default:
        return "What this category holds. The name doesn't suggest one, so pick the closest."
    }
  }

  const essentialGuess = (): string | null => {
    if (!categoryForm.essentialFollows()) return null
    const kind = readKind(categoryForm.values.kind) ?? categoryForm.guessed()
    if (kind === null) {
      return "Ticked while it has no kind. Untick it if this one isn't needed every month."
    }
    return categoryForm.values.essential
      ? `Ticked to match its kind, ${KIND_LABELS[kind]}. Untick it if this one isn't needed every month.`
      : `Unticked to match its kind, ${KIND_LABELS[kind]}. Tick it if this one is needed every month.`
  }

  const iconPreview = createMemo(() =>
    getCategorySvg(categoryForm.values.name, 18, categoryForm.values.icon)
  )

  const handleDeleteCategory = async (category: Category) => {
    if (rowIsReadOnly(category.profile_id)) return
    try {
      await apiDelete(`/api/categories/${category.id}`, { profileId: category.profile_id })
      closeModal()
      showToast(`Deleted "${category.name}".`, 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        closeModal()
        showToast('That category was already deleted.', 'info')
        void loadData()
        return
      }
      showToast(plainMessage(err, "Couldn't delete the category. Try again."), 'error')
    }
  }

  const jumpToBudget = (categoryId: number) => {
    window.location.hash = `#budgets?focusCategory=${categoryId}`
    setPage('budgets')
  }

  const lookup = createMemo(() => categoryLookup(categories()))

  // With categories from more than one profile, each says whose it is.
  const multiProfile = createMemo(() => spansProfiles(categories()))

  const expenseCategories = createMemo(() => categories().filter((c) => c.type === 'expense'))
  const incomeCategories = createMemo(() => categories().filter((c) => c.type === 'income'))
  const excludedCount = createMemo(
    () => categories().filter((c) => Boolean(c.exclude_from_totals)).length
  )
  const budgetedExpenseCount = createMemo(
    () => expenseCategories().filter((c) => (budgetsByCategory()[c.id]?.allocated ?? 0) > 0).length
  )

  const tabCount = (id: CategoryFilter): number => {
    if (id === 'expense') return expenseCategories().length
    if (id === 'income') return incomeCategories().length
    return categories().length
  }

  const categorySubtitle = (cat: Category): string => {
    if (cat.type !== 'expense') return capitalizeType(cat.type)
    const info = essentialOf(cat, lookup())
    const base = info.kind ? KIND_LABELS[info.kind] : 'Expense'
    if (info.essential && !holdsTransfers(cat, lookup())) {
      return `${base} · Essential`
    }
    return base
  }

  const filteredCategories = createMemo(() => {
    const activeTab = filterType()
    const q = searchQuery().trim().toLowerCase()
    const byLookup = lookup()
    return categories().filter((c) => {
      if (activeTab !== 'all' && c.type !== activeTab) return false
      if (!q) return true
      if (c.name.toLowerCase().includes(q)) return true
      if (c.type.toLowerCase().includes(q)) return true
      if (c.type === 'expense') {
        const kind = effectiveKind(c, byLookup)
        if (kind && KIND_LABELS[kind].toLowerCase().includes(q)) return true
      }
      return false
    })
  })

  const sectionHeading = () => {
    if (filterType() === 'income') return 'Income categories'
    if (filterType() === 'all') return 'All categories'
    return 'Expense categories'
  }

  const handleTabKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % CATEGORY_TABS.length
    else if (e.key === 'ArrowLeft')
      nextIndex = (index - 1 + CATEGORY_TABS.length) % CATEGORY_TABS.length
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = CATEGORY_TABS.length - 1

    const nextTab = CATEGORY_TABS[nextIndex]!.id
    setFilterType(nextTab)
    tabRefs[nextTab]?.focus()
  }

  return (
    <div class={shell.page} data-test-id="page-categories">
      <header
        ref={headerRef}
        class={shell.pageHeader}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="categories-header"
        data-tour="categories-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>Categories</PageTitle>
        </div>

        <div class={shell.tabPillsWrap}>
          <div class={shell.tabPills} role="group" aria-label="Show" data-test-id="category-views">
            <For each={VIEWS}>
              {(item) => (
                <button
                  type="button"
                  class={shell.tabPill}
                  classList={{ [shell.tabPillActive]: view() === item.id }}
                  aria-pressed={view() === item.id}
                  data-test-id={`view-${item.id}`}
                  onClick={() => setView(item.id)}
                >
                  {item.label}
                </button>
              )}
            </For>
          </div>
        </div>

        <Show when={view() === 'categories'}>
          <div class={shell.tabPillsWrap}>
            <div
              class={shell.tabPills}
              role="tablist"
              aria-label="Category type"
              data-test-id="category-tabs"
            >
              <For each={CATEGORY_TABS}>
                {(item, index) => {
                  const active = () => filterType() === item.id
                  return (
                    <button
                      ref={(el) => {
                        tabRefs[item.id] = el
                      }}
                      id={`categories-tab-${item.id}`}
                      type="button"
                      role="tab"
                      class={shell.tabPill}
                      classList={{ [shell.tabPillActive]: active() }}
                      aria-selected={active()}
                      aria-controls="categories-list-panel"
                      tabIndex={active() ? 0 : -1}
                      data-test-id={`tab-${item.id}`}
                      onClick={() => {
                        setFilterType(item.id)
                      }}
                      on:keydown={(e) => {
                        handleTabKeyDown(e, index())
                      }}
                    >
                      {item.label}
                      {categoriesRead() ? ` (${tabCount(item.id)})` : ''}
                    </button>
                  )
                }}
              </For>
            </div>
          </div>
        </Show>

        <div class={`${shell.headerRight} ${styles.headerRight}`}>
          <Show when={view() === 'categories'}>
            <label class={styles.searchField}>
              <svg
                class={styles.searchIcon}
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.8-3.8" />
              </svg>
              <input
                type="search"
                class={styles.searchInput}
                placeholder="Search categories..."
                aria-label="Search categories"
                data-test-id="categories-search"
                value={searchQuery()}
                onInput={(e) => {
                  setSearchQuery(e.currentTarget.value)
                }}
              />
              <Show when={searchQuery().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label="Clear category search"
                  onClick={() => {
                    setSearchQuery('')
                  }}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                  </svg>
                </button>
              </Show>
            </label>

            <Writable>
              <Show when={headerAddsShown()}>
                <button
                  type="button"
                  class={shell.btnPrimary}
                  data-test-id="add-category-btn"
                  data-tour="categories-add"
                  onClick={() => {
                    openModal(null)
                  }}
                >
                  Add category
                </button>
              </Show>
            </Writable>
          </Show>
          <GlobalHeaderActions page="categories" />
        </div>
      </header>

      <Show when={view() === 'remembered'}>
        <div class={shell.pageGrid}>
          <div class={shell.c12}>
            <Suspense fallback={<div class={styles.loadingBlock} aria-busy="true" />}>
              <Remembered categories={categories()} />
            </Suspense>
          </div>
        </div>
      </Show>

      <Show when={loadError()}>
        {(message) => (
          <div class={styles.errorBanner} role="alert" data-test-id="categories-load-error">
            <span>{message()}</span>
            <button
              type="button"
              class={shell.btnSecondary}
              data-test-id="categories-retry-btn"
              onClick={() => {
                void loadData()
              }}
            >
              Retry
            </button>
          </div>
        )}
      </Show>

      <div
        id="categories-list-panel"
        role="tabpanel"
        aria-labelledby={`categories-tab-${filterType()}`}
        hidden={view() !== 'categories'}
      >
        <Show
          when={!loading()}
          fallback={
            <div class={shell.pageGrid} data-test-id="loading-state" aria-busy="true">
              <div class={`${shell.card} ${shell.c12}`}>
                <span class={styles.visuallyHidden}>Loading categories...</span>
                <div class={styles.loadingBlock} />
              </div>
            </div>
          }
        >
          <Show
            when={categories().length > 0}
            fallback={
              <Show when={!loadError()}>
                <div class={shell.pageGrid}>
                  <section
                    class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                    data-test-id="categories-empty"
                    data-tour="categories-list"
                    data-tour-empty="true"
                  >
                    <h2 class={shell.emptyTitle}>No categories yet</h2>
                    <p class={shell.emptyCopy}>
                      Create your first category to organize your transactions and monthly budgets.
                    </p>
                    <Writable>
                      <button
                        type="button"
                        class={shell.btnPrimary}
                        onClick={() => {
                          openModal(null)
                        }}
                      >
                        Add category
                      </button>
                    </Writable>
                  </section>
                </div>
              </Show>
            }
          >
            <div class={shell.pageGrid}>
              {/* Unified 3-cell flat hairline KPI strip */}
              <section
                class={`${shell.kpiStrip} ${shell.cols3} ${shell.c12}`}
                aria-label="Categories overview"
                data-test-id="categories-kpi-strip"
              >
                <div class={`${shell.kpiCell} ${styles.catKpiCell}`}>
                  <span class={shell.kpiLabel}>Expense</span>
                  <span class={shell.kpiValue}>{expenseCategories().length}</span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    <FigureLine state={budgetsRead() ? 'ready' : 'waiting'}>
                      {budgetedExpenseCount()} with monthly limits
                    </FigureLine>
                  </span>
                </div>
                <div class={`${shell.kpiCell} ${styles.catKpiCell}`}>
                  <span class={shell.kpiLabel}>Income</span>
                  <span class={shell.kpiValue}>{incomeCategories().length}</span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>Active sources</span>
                </div>
                <div class={`${shell.kpiCell} ${styles.catKpiCell}`}>
                  <span class={shell.kpiLabel}>Excluded</span>
                  <span class={shell.kpiValue}>{excludedCount()}</span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    Reimbursable or neutral
                  </span>
                </div>
              </section>

              {/* Single flat bordered card with compact rows */}
              <section class={`${shell.card} ${shell.c12}`}>
                <div class={shell.cardHead}>
                  <h2 class={shell.cardTitle}>{sectionHeading()}</h2>
                </div>

                <Show
                  when={filteredCategories().length > 0}
                  fallback={
                    <div
                      class={styles.emptyFilterState}
                      data-test-id="categories-filter-empty"
                      data-tour="categories-list"
                    >
                      <p class={styles.emptyFilterCopy}>
                        {searchQuery().trim()
                          ? `No categories match "${searchQuery().trim()}".`
                          : `No ${filterType()} categories yet.`}
                      </p>
                      <Show
                        when={searchQuery().trim().length > 0}
                        fallback={
                          <Show when={filterType() !== 'all'}>
                            <button
                              type="button"
                              class={shell.btnSecondary}
                              onClick={() => {
                                setFilterType('all')
                              }}
                            >
                              Show all categories
                            </button>
                          </Show>
                        }
                      >
                        <button
                          type="button"
                          class={shell.btnSecondary}
                          onClick={() => {
                            setSearchQuery('')
                          }}
                        >
                          Clear search
                        </button>
                      </Show>
                    </div>
                  }
                >
                  <div
                    class={styles.catGridList}
                    data-test-id="categories-grid"
                    data-tour="categories-list"
                  >
                    <For each={filteredCategories()}>
                      {(cat) => {
                        const budgetInfo = () => budgetsByCategory()[cat.id]
                        const allocated = () => budgetInfo()?.allocated ?? 0
                        const spent = () => budgetInfo()?.spent ?? 0
                        // Budgets has no row for a category kept out of totals (one for loans always is).
                        const takesBudget = () => cat.type === 'expense' && !isExcludedCategory(cat)
                        const hasBudget = () => takesBudget() && allocated() > 0
                        const isOver = () => hasBudget() && spent() > allocated()

                        return (
                          <div class={styles.catRow} data-test-id="category-card">
                            <span
                              class={styles.catColorIcon}
                              data-test-id="category-color"
                              style={{ color: categoryColour(cat.color) }}
                              aria-hidden="true"
                            >
                              {getCategorySvg(cat.name, 16, cat.icon)}
                            </span>

                            <div class={styles.catCopy}>
                              <div class={styles.catName} data-test-id="category-name">
                                {cat.name}
                              </div>
                              <div class={styles.catRowMeta}>
                                <Show when={multiProfile()}>
                                  <ProfileOwnerBadge
                                    profileId={cat.profile_id}
                                    class={styles.catOwner}
                                  />
                                </Show>
                                <span class={styles.kindLabel}>{categorySubtitle(cat)}</span>
                                <Show when={spent() > 0}>
                                  <span class={styles.metaSpend} data-test-id="category-spending">
                                    {formatCompactMoney(spent())} spent
                                  </span>
                                </Show>
                                <Show when={Boolean(cat.holds_loans)}>
                                  <span
                                    class={styles.excludedPill}
                                    data-test-id="category-holds-loans-badge"
                                  >
                                    Loans
                                  </span>
                                </Show>
                                <Show when={Boolean(cat.exclude_from_totals)}>
                                  <span
                                    class={styles.excludedPill}
                                    data-test-id="category-excluded-badge"
                                  >
                                    Excluded from totals
                                  </span>
                                </Show>
                              </div>
                            </div>

                            <div class={styles.rowActions}>
                              <div class={styles.budgetSlot}>
                                <Show
                                  when={takesBudget()}
                                  fallback={
                                    <span class={styles.typeTag}>{capitalizeType(cat.type)}</span>
                                  }
                                >
                                  <Show
                                    when={hasBudget()}
                                    fallback={
                                      <Show when={budgetsRead()}>
                                        <Writable profileId={cat.profile_id}>
                                          <button
                                            type="button"
                                            class={`${styles.budgetActionBtn} ${styles.setCta}`}
                                            data-test-id={`category-set-budget-${cat.id}`}
                                            aria-label={`Set budget for ${cat.name}`}
                                            onClick={() => {
                                              jumpToBudget(cat.id)
                                            }}
                                          >
                                            Set budget
                                          </button>
                                        </Writable>
                                      </Show>
                                    }
                                  >
                                    <button
                                      type="button"
                                      class={styles.budgetActionBtn}
                                      classList={{ [styles.budgetOver]: isOver() }}
                                      data-test-id={`category-budget-${cat.id}`}
                                      aria-label={`Open ${cat.name} budget (${formatCompactMoney(allocated())} per month)`}
                                      onClick={() => {
                                        jumpToBudget(cat.id)
                                      }}
                                    >
                                      {formatCompactMoney(allocated())}/mo
                                    </button>
                                  </Show>
                                </Show>
                              </div>

                              <Writable profileId={cat.profile_id}>
                                <button
                                  type="button"
                                  class={styles.rowIconBtn}
                                  data-test-id="edit-category-btn"
                                  aria-label={`Edit ${cat.name}`}
                                  onClick={() => {
                                    openModal(cat)
                                  }}
                                >
                                  <svg
                                    viewBox="0 0 24 24"
                                    width="15"
                                    height="15"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="1.8"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />
                                  </svg>
                                </button>
                              </Writable>
                            </div>
                          </div>
                        )
                      }}
                    </For>
                  </div>
                </Show>
              </section>
            </div>
          </Show>
        </Show>
      </div>

      {/* Add / Edit Category Modal (keyboard-aware mobile bottom sheet) */}
      <Show when={showModal()}>
        <div
          class={shell.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="category-modal-heading"
          data-test-id="category-modal-overlay"
          ref={(el) => {
            dialogFocus(el, { onEscape: closeModal })
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal()
          }}
        >
          <div class={shell.modal}>
            <div class={shell.modalHeader}>
              <div class={shell.modalTitleGroup}>
                <h2
                  id="category-modal-heading"
                  class={shell.modalTitle}
                  data-test-id="category-modal-title"
                >
                  {editingCategory() ? 'Edit Category' : 'Add Category'}
                </h2>
                <Show when={multiProfile() && editingCategory()}>
                  {(category) => (
                    <ProfileOwnerBadge
                      profileId={category().profile_id}
                      testId="category-modal-owner"
                    />
                  )}
                </Show>
              </div>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close category dialog"
                onClick={closeModal}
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

            <form class={styles.modalForm} {...categoryForm.attrs}>
              <FormNotice form={categoryForm} />

              <Field
                form={categoryForm}
                name="name"
                label="Category Name"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={shell.textInput}
                    placeholder="e.g., Food, Rent"
                    value={categoryForm.values.name}
                    onInput={(e) => {
                      categoryForm.setName(e.currentTarget.value)
                    }}
                    required
                  />
                )}
              </Field>

              <Field
                form={categoryForm}
                name="type"
                label="Category Type"
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <select
                    {...control}
                    class={shell.ctrlSelect}
                    value={categoryForm.values.type}
                    onInput={(e) => {
                      categoryForm.set('type', e.currentTarget.value as CategoryFormValues['type'])
                    }}
                  >
                    <option value="expense" selected={categoryForm.values.type === 'expense'}>
                      Expense
                    </option>
                    <option value="income" selected={categoryForm.values.type === 'income'}>
                      Income
                    </option>
                  </select>
                )}
              </Field>

              <Show when={categoryForm.values.type === 'expense'}>
                <Field
                  form={categoryForm}
                  name="kind"
                  label="Kind"
                  class={styles.formGroup}
                  labelClass={styles.formLabel}
                  info={kindHelp()}
                  infoTestId="category-kind-info"
                >
                  {(control) => (
                    <select
                      {...control}
                      class={shell.ctrlSelect}
                      data-test-id="category-kind"
                      value={categoryForm.values.kind}
                      onInput={(e) => {
                        categoryForm.chooseKind(e.currentTarget.value)
                      }}
                    >
                      <option value="" selected={categoryForm.values.kind === ''}>
                        {guessedKindLabel()}
                      </option>
                      <For each={KINDS}>
                        {(kind) => (
                          <option value={kind} selected={categoryForm.values.kind === kind}>
                            {KIND_LABELS[kind]}
                          </option>
                        )}
                      </For>
                    </select>
                  )}
                </Field>
              </Show>

              <div class={styles.checks}>
                <Show when={categoryForm.values.type === 'expense'}>
                  <CheckLine
                    label="Needed every month"
                    testId="category-essential"
                    info={[
                      "Spending you'd have whatever happens, like rent or groceries.",
                      essentialGuess(),
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    checked={categoryForm.values.essential}
                    onChange={(checked) => {
                      categoryForm.chooseEssential(checked)
                    }}
                  />
                </Show>

                <CheckLine
                  label="Holds money lent or borrowed"
                  testId="category-holds-loans"
                  info="Rows in this category can name a person and appear in Who owes whom. Turning this off clears the person and loan role on its rows."
                  checked={categoryForm.values.holds_loans}
                  onChange={(checked) => {
                    categoryForm.chooseHoldsLoans(checked)
                  }}
                />

                <CheckLine
                  label="Exclude from totals & charts"
                  testId="category-exclude-from-totals"
                  infoTestId="category-exclude-info"
                  info={
                    categoryForm.values.holds_loans
                      ? 'Loan categories stay out of income, expense, budget, and chart totals. Account balances stay unchanged.'
                      : 'Leave transactions in this category out of income, expense, and chart totals. Account balances stay unchanged.'
                  }
                  why={
                    categoryForm.values.holds_loans
                      ? 'Money lent or borrowed never counts in totals.'
                      : undefined
                  }
                  checked={categoryForm.values.exclude_from_totals}
                  disabled={categoryForm.values.holds_loans}
                  onChange={(checked) => {
                    categoryForm.set('exclude_from_totals', checked)
                  }}
                />
              </div>

              <Field
                form={categoryForm}
                name="icon"
                label="Icon"
                class={styles.formGroup}
                labelClass={styles.formLabel}
                info="Type a keyword and we pick the matching icon, or browse the gallery. Leave it blank to choose one from the category name."
                infoTestId="category-icon-info"
              >
                {(control) => (
                  <div class={styles.iconField}>
                    <input
                      {...control}
                      type="text"
                      class={`${shell.textInput} ${styles.iconInput}`}
                      placeholder="e.g., food, home, car"
                      value={categoryForm.values.icon}
                      onInput={(e) => {
                        categoryForm.set('icon', e.currentTarget.value)
                      }}
                      maxLength={32}
                    />
                    <span class={styles.iconPreview} aria-hidden="true">
                      {iconPreview()}
                    </span>
                    <button
                      type="button"
                      class={styles.iconBrowseBtn}
                      data-test-id="category-icon-browse"
                      aria-label="Browse icons"
                      title="Browse icons"
                      onClick={() => {
                        setShowIconPicker(true)
                      }}
                    >
                      <svg
                        width="18"
                        height="18"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" />
                      </svg>
                    </button>
                  </div>
                )}
              </Field>

              <Field
                form={categoryForm}
                name="color"
                label="Color"
                group
                class={styles.formGroup}
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <div {...control} class={styles.colorPicker}>
                    <For each={colorChoices()}>
                      {(choice) => {
                        const picked = () =>
                          ownColour(choice.color) === null
                            ? ownColour(categoryForm.values.color) === null
                            : categoryForm.values.color.toLowerCase() === choice.color
                        return (
                          <button
                            type="button"
                            data-test-id="category-color-swatch"
                            aria-label={choice.name}
                            aria-pressed={picked()}
                            class={styles.colorSwatch}
                            style={{ '--own': ownColour(choice.color) ?? undefined }}
                            onClick={() => {
                              categoryForm.set('color', choice.color)
                            }}
                            title={choice.name}
                          >
                            <Show when={picked()}>
                              <svg
                                width="16"
                                height="16"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2.5"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                              >
                                <path d="m5 12.5 4.5 4.5L19 7.5" />
                              </svg>
                            </Show>
                          </button>
                        )
                      }}
                    </For>
                  </div>
                )}
              </Field>

              <div class={shell.modalFooter}>
                <button type="button" class={shell.btnSecondary} onClick={closeModal}>
                  Cancel
                </button>
                <SubmitButton
                  class={shell.btnPrimary}
                  busy={categoryForm.submitting()}
                  savingLabel={editingCategory() ? 'Updating…' : 'Adding…'}
                >
                  {editingCategory() ? 'Update' : 'Add'} Category
                </SubmitButton>
              </div>
            </form>

            <Show when={editingCategory()}>
              {(editing) => (
                <Writable profileId={editing().profile_id}>
                  <div class={styles.dangerSection}>
                    <div class={styles.dangerCopy}>
                      <span class={styles.dangerTitle}>Delete category</span>
                    </div>
                    <ConfirmButton
                      class={styles.dangerBtn}
                      data-test-id="delete-category-btn"
                      aria-label={`Delete the ${editing().name} category`}
                      message="Delete this category? This can't be undone."
                      onConfirm={() => handleDeleteCategory(editing())}
                      label="Delete"
                    />
                  </div>
                </Writable>
              )}
            </Show>
          </div>
        </div>
      </Show>

      <Show when={showModal() && showIconPicker()}>
        <IconPicker
          value={categoryForm.values.icon}
          onPick={(name) => {
            categoryForm.set('icon', name)
            setShowIconPicker(false)
          }}
          onClose={() => {
            setShowIconPicker(false)
          }}
        />
      </Show>
    </div>
  )
}
