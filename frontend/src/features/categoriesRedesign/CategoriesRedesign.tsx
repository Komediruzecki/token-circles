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
 * - Adding and editing a category is CategoryDialog.tsx.
 * - With several profiles selected the page holds each one's categories: a row says whose it is
 *   (ProfileOwnerBadge), its actions follow that profile's share (rowIsReadOnly), and a change to
 *   it goes to that profile, never the active one (categoryForm.ts).
 */
import { createEffect, createMemo, createSignal, For, lazy, Show, Suspense } from 'solid-js'
import { CATEGORY_TYPES, DEFAULT_CATEGORY_COLOR } from '../../../../shared/categorySchema'
import { isExcludedCategory } from '../../../../shared/dataScope'
import {
  categoryLookup,
  effectiveKind,
  essentialOf,
  holdsTransfers,
  KIND_LABELS,
} from '../../../../shared/guidance/kinds'
import { getCategorySvg } from '../../components/CategoryIcon'
import { FigureLine } from '../../components/Figure'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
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
import { categoryColour } from '../../core/categoryColour'
import { entityVersion } from '../../core/dataVersions'
import { takeHashParam } from '../../core/hashRoute'
import { headerAddsShown } from '../../core/orbitAdd'
import { usePageAdds } from '../../core/pageAddsRegistry'
import { PAGES } from '../../core/pages.messages'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { activeIsReadOnly, rowIsReadOnly } from '../../core/profileAccess'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { toYYYYMM } from '../../utils/period'
import { createCategoryForm } from '../categoryForm'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import { CATEGORIES } from './categories.messages'
import styles from './CategoriesRedesign.module.css'
import CategoryDialog from './CategoryDialog'
import type { CategoryType } from '../../../../shared/categorySchema'
import type { ZeroBasedAllocation, ZeroBasedResponse } from '../../types/models'

// The Remembered tab loads with its own code, only when it is opened.
const Remembered = lazy(() => import('./Remembered'))

type CategoryView = 'categories' | 'remembered'

const VIEWS = ['categories', 'remembered'] as const satisfies readonly CategoryView[]

type CategoryFilter = 'expense' | 'income' | 'all'

const CATEGORY_TABS = ['expense', 'income', 'all'] as const satisfies readonly CategoryFilter[]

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

const isKnownType = (type: string): type is CategoryType =>
  (CATEGORY_TYPES as readonly string[]).includes(type)

/** What a row calls a category's type. One an older version stored stands there as it is. */
function typeName(type: string): string {
  if (!type) return CATEGORIES.noType
  return isKnownType(type) ? CATEGORIES.type(type) : type.charAt(0).toUpperCase() + type.slice(1)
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
  const [loadError, setLoadError] = createSignal<{ error: unknown } | null>(null)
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
      setLoadError({ error: err })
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
    setEditingCategory(null)
  }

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
    guessKind: (category) =>
      effectiveKind({ ...category, type: 'expense' }, categoryLookup(categories())),
  })

  const openModal = (category: Category | null) => {
    // An edit follows the share of the profile that owns the category; a new one goes to the
    // active profile.
    if (category ? rowIsReadOnly(category.profile_id) : activeIsReadOnly()) return
    setEditingCategory(category)
    // Added while the list shows income, it starts as income.
    categoryForm.open(category, filterType() === 'income' ? 'income' : 'expense')
    setShowModal(true)
  }

  usePageAdds('categories', {
    category: () => {
      openModal(null)
    },
  })

  const handleDeleteCategory = async (category: Category) => {
    if (rowIsReadOnly(category.profile_id)) return
    try {
      await apiDelete(`/api/categories/${category.id}`, { profileId: category.profile_id })
      closeModal()
      showToast(CATEGORIES.deleted({ name: category.name }), 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        closeModal()
        showToast(CATEGORIES.gone, 'info')
        void loadData()
        return
      }
      showToast(plainMessage(err, CATEGORIES.notDeleted), 'error')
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
    if (cat.type !== 'expense') return typeName(cat.type)
    const info = essentialOf(cat, lookup())
    const base = info.kind ? KIND_LABELS[info.kind] : CATEGORIES.expense
    if (info.essential && !holdsTransfers(cat, lookup())) {
      return CATEGORIES.essential({ kind: base })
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
      if (typeName(c.type).toLowerCase().includes(q)) return true
      if (c.type === 'expense') {
        const kind = effectiveKind(c, byLookup)
        if (kind && KIND_LABELS[kind].toLowerCase().includes(q)) return true
      }
      return false
    })
  })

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

    const nextTab = CATEGORY_TABS[nextIndex]!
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
          <PageTitle>{PAGES.categories}</PageTitle>
        </div>

        <div class={shell.tabPillsWrap}>
          <div
            class={shell.tabPills}
            role="group"
            aria-label={CATEGORIES.show}
            data-test-id="category-views"
          >
            <For each={VIEWS}>
              {(id) => (
                <button
                  type="button"
                  class={shell.tabPill}
                  classList={{ [shell.tabPillActive]: view() === id }}
                  aria-pressed={view() === id}
                  data-test-id={`view-${id}`}
                  onClick={() => setView(id)}
                >
                  {CATEGORIES.view(id)}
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
              aria-label={CATEGORIES.tabs}
              data-test-id="category-tabs"
            >
              <For each={CATEGORY_TABS}>
                {(id, index) => {
                  const active = () => filterType() === id
                  return (
                    <button
                      ref={(el) => {
                        tabRefs[id] = el
                      }}
                      id={`categories-tab-${id}`}
                      type="button"
                      role="tab"
                      class={shell.tabPill}
                      classList={{ [shell.tabPillActive]: active() }}
                      aria-selected={active()}
                      aria-controls="categories-list-panel"
                      tabIndex={active() ? 0 : -1}
                      data-test-id={`tab-${id}`}
                      onClick={() => {
                        setFilterType(id)
                      }}
                      on:keydown={(e) => {
                        handleTabKeyDown(e, index())
                      }}
                    >
                      {CATEGORIES.tab(id)}
                      {categoriesRead() ? ` (${tabCount(id)})` : ''}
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
                placeholder={CATEGORIES.searchHint}
                aria-label={CATEGORIES.search}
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
                  aria-label={CATEGORIES.clearField}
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
                  {CATEGORIES.add}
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
        {(failed) => (
          <div class={styles.errorBanner} role="alert" data-test-id="categories-load-error">
            <span>{plainMessage(failed().error, CATEGORIES.notLoaded)}</span>
            <button
              type="button"
              class={shell.btnSecondary}
              data-test-id="categories-retry-btn"
              onClick={() => {
                void loadData()
              }}
            >
              {CATEGORIES.retry}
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
                <span class={styles.visuallyHidden}>{CATEGORIES.loading}</span>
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
                    <h2 class={shell.emptyTitle}>{CATEGORIES.none}</h2>
                    <p class={shell.emptyCopy}>{CATEGORIES.noneHelp}</p>
                    <Writable>
                      <button
                        type="button"
                        class={shell.btnPrimary}
                        onClick={() => {
                          openModal(null)
                        }}
                      >
                        {CATEGORIES.add}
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
                aria-label={CATEGORIES.summary}
                data-test-id="categories-kpi-strip"
              >
                <div class={`${shell.kpiCell} ${styles.catKpiCell}`}>
                  <span class={shell.kpiLabel}>{CATEGORIES.expense}</span>
                  <span class={shell.kpiValue}>{expenseCategories().length}</span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    <FigureLine state={budgetsRead() ? 'ready' : 'waiting'}>
                      {CATEGORIES.withLimits(budgetedExpenseCount())}
                    </FigureLine>
                  </span>
                </div>
                <div class={`${shell.kpiCell} ${styles.catKpiCell}`}>
                  <span class={shell.kpiLabel}>{CATEGORIES.income}</span>
                  <span class={shell.kpiValue}>{incomeCategories().length}</span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>{CATEGORIES.sources}</span>
                </div>
                <div class={`${shell.kpiCell} ${styles.catKpiCell}`}>
                  <span class={shell.kpiLabel}>{CATEGORIES.excluded}</span>
                  <span class={shell.kpiValue}>{excludedCount()}</span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    {CATEGORIES.excludedHelp}
                  </span>
                </div>
              </section>

              {/* Single flat bordered card with compact rows */}
              <section class={`${shell.card} ${shell.c12}`}>
                <div class={shell.cardHead}>
                  <h2 class={shell.cardTitle}>{CATEGORIES.heading(filterType())}</h2>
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
                          ? CATEGORIES.noMatch({ words: searchQuery().trim() })
                          : CATEGORIES.noneHere(filterType() === 'income' ? 'income' : 'expense')}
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
                              {CATEGORIES.showAll}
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
                          {CATEGORIES.clearSearch}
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
                                    {CATEGORIES.spent({ amount: formatCompactMoney(spent()) })}
                                  </span>
                                </Show>
                                <Show when={Boolean(cat.holds_loans)}>
                                  <span
                                    class={styles.excludedPill}
                                    data-test-id="category-holds-loans-badge"
                                  >
                                    {CATEGORIES.loans}
                                  </span>
                                </Show>
                                <Show when={Boolean(cat.exclude_from_totals)}>
                                  <span
                                    class={styles.excludedPill}
                                    data-test-id="category-excluded-badge"
                                  >
                                    {CATEGORIES.notInTotals}
                                  </span>
                                </Show>
                              </div>
                            </div>

                            <div class={styles.rowActions}>
                              <div class={styles.budgetSlot}>
                                <Show
                                  when={takesBudget()}
                                  fallback={
                                    <span class={styles.typeTag}>{typeName(cat.type)}</span>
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
                                            aria-label={CATEGORIES.setBudgetFor({ name: cat.name })}
                                            onClick={() => {
                                              jumpToBudget(cat.id)
                                            }}
                                          >
                                            {CATEGORIES.setBudget}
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
                                      aria-label={CATEGORIES.openBudget({
                                        name: cat.name,
                                        amount: formatCompactMoney(allocated()),
                                      })}
                                      onClick={() => {
                                        jumpToBudget(cat.id)
                                      }}
                                    >
                                      {CATEGORIES.aMonth({
                                        amount: formatCompactMoney(allocated()),
                                      })}
                                    </button>
                                  </Show>
                                </Show>
                              </div>

                              <Writable profileId={cat.profile_id}>
                                <button
                                  type="button"
                                  class={styles.rowIconBtn}
                                  data-test-id="edit-category-btn"
                                  aria-label={CATEGORIES.edit({ name: cat.name })}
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

      <Show when={showModal()}>
        <CategoryDialog
          form={categoryForm}
          editing={editingCategory()}
          owner={multiProfile() ? editingCategory()?.profile_id : undefined}
          onClose={closeModal}
          onDelete={async () => {
            const category = editingCategory()
            if (category) await handleDeleteCategory(category)
          }}
        />
      </Show>
    </div>
  )
}
