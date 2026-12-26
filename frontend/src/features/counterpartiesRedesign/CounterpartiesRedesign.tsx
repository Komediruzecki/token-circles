/**
 * Redesigned Counterparties page (Wave-3d).
 *
 * - Sticky top gradient header (useStickyHeader + stickyPeriodBar) with PageTitle,
 *   roving-tabIndex view switcher pills (Overview | People & orgs | Shops),
 *   Period selector (30 days | 90 days | YTD | All time), and desktop inline / mobile 44px
 *   expandable search input (`type="text"`).
 * - Unified 4-cell hairline KPI strip (Two-way net, Received, Paid out, Tracked entities)
 *   with accurate directional cash-flow terminology (no misleading "We Owe" labels).
 * - Compact FlowMeridian in the left `c5` card paired with a bottom-aligned Group Mix footer
 *   so left and right desktop cards balance cleanly.
 * - Grouped Counterparty Directory in the right `c7` card: People & two-way, Income &
 *   organizations, and Shops & merchants (collapsed to a summary bar on Overview, full
 *   directory on Shops with `Hide small (< €25)` toggle active by default).
 * - Mobile-safe rows (clickable outer `<div>` + left-anchored `<button>` title) staying clear
 *   of the bottom-right `+` FAB with 0px horizontal overflow at 360px and 390px.
 * - Solid 420px slide-over / mobile bottom-sheet CounterpartyDetailDrawer with per-profile
 *   `/api/settings` group override persistence gated by `activeIsReadOnly()`.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { personNameKey } from '../../../../shared/peopleLedger'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import PageTitle from '../../components/PageTitle'
import { api, formatWholeCurrency, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { PAGES } from '../../core/pages.messages'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly } from '../../core/profileAccess'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { personHref } from '../people/peopleRoute'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import { COUNTERPARTIES } from './counterparties.messages'
import styles from './CounterpartiesRedesign.module.css'
import {
  aggregateCounterparties,
  counterpartyOverridesKey,
  fmtSignedWhole,
  fmtWhole,
  isSmallOneOffShop,
  parseCounterpartyOverrides,
  periodDateRange,
  PERIODS,
  SMALL_SHOP_THRESHOLD,
  sortCounterparties,
} from './counterpartyData'
import CounterpartyDetailDrawer from './CounterpartyDetailDrawer'
import FlowMeridian from './FlowMeridian'
import type { Account, Category, Transaction } from '../../types/models'
import type {
  CounterpartyEntity,
  CounterpartyGroup,
  CounterpartyOverride,
  CounterpartyOverridesMap,
  CounterpartyPeriod,
  CounterpartySort,
  CounterpartyView,
} from './counterpartyData'

const VIEWS: readonly CounterpartyView[] = ['overview', 'key', 'shops']
const SORTS: readonly CounterpartySort[] = ['net', 'recent', 'count', 'name']

/** What a text that counts takes: which of its words, and the number in it. */
const counted = (n: number) => [n, { n: String(n) }] as const

function EntityTileIcon(props: { group: CounterpartyOverride }) {
  if (props.group === 'people') {
    return (
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="8" r="4" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </svg>
    )
  }
  if (props.group === 'orgs') {
    return (
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-4h4v4" />
      </svg>
    )
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </svg>
  )
}

export default function CounterpartiesRedesign() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  let mobileSearchInputRef: HTMLInputElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<CounterpartyView, HTMLButtonElement>> = {}

  const [transactions, setTransactions] = createSignal<Transaction[]>([])
  const [categories, setCategories] = createSignal<Category[]>([])
  const [accounts, setAccounts] = createSignal<Account[]>([])
  const [peopleByNameKey, setPeopleByNameKey] = createSignal<Map<string, number>>(new Map())
  const [overrides, setOverrides] = createSignal<CounterpartyOverridesMap>({})
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<{ error: unknown } | null>(null)
  /** Whether the entries were read: only then can a period be without counterparties. */
  const [entriesRead, setEntriesRead] = createSignal(false)
  const [savingGroup, setSavingGroup] = createSignal(false)

  const [view, setView] = createViewChoice<CounterpartyView>('counterparties.view', 'overview')
  const [period, setPeriod] = createViewChoice<CounterpartyPeriod>('counterparties.period', '90d')
  const [userChosePeriod, setUserChosePeriod] = createSignal(false)
  const [searchQuery, setSearchQuery] = createSignal('')
  const [mobileSearchOpen, setMobileSearchOpen] = createSignal(false)
  const [sort, setSort] = createViewChoice<CounterpartySort>('counterparties.sort', 'net')
  const [hideSmallShops, setHideSmallShops] = createSignal(true)
  const [showHiddenRows, setShowHiddenRows] = createSignal(false)
  const [drawerEntityName, setDrawerEntityName] = createSignal<string | null>(null)

  let loadSeq = 0
  const loadData = async (requestedPeriod: CounterpartyPeriod, allowAutoFallback: boolean) => {
    const seq = ++loadSeq
    setLoadError(null)
    const range = periodDateRange(requestedPeriod)
    const txParams = range ? { date_from: range.startDate, date_to: range.endDate } : undefined

    try {
      const [txList, catList, acctList, settingsObj, peopleSummary] = await Promise.all([
        api.getTransactions(txParams),
        api.getCategories(),
        api.getAccounts().catch((): Account[] => []),
        api.getSettings().catch((): Record<string, unknown> | null => null),
        api.getPeople().catch(() => null),
      ])
      if (seq !== loadSeq) return

      const nextPeopleMap = new Map<string, number>()
      for (const p of peopleSummary?.people ?? []) {
        nextPeopleMap.set(personNameKey(p.name), p.id)
      }
      setPeopleByNameKey(nextPeopleMap)

      const safeCats = Array.isArray(catList) ? catList : []
      const safeAccts = Array.isArray(acctList) ? acctList : []
      const safeTxs = Array.isArray(txList) ? txList : []
      const settingsKey = counterpartyOverridesKey(activeProfileId())
      // The groups people were given, as they were when the settings could not be read.
      const parsedOverrides =
        settingsObj === null
          ? overrides()
          : parseCounterpartyOverrides((settingsObj as Record<string, unknown>)[settingsKey])

      // If the default 90-day window has no named counterparties, automatically check All time
      // so sparse or historical profiles never appear empty on first open.
      if (allowAutoFallback && requestedPeriod === '90d') {
        const recentEntities = aggregateCounterparties(safeTxs, safeCats, parsedOverrides, range)
        if (recentEntities.length === 0) {
          const allTxs = await api.getTransactions().catch((): Transaction[] => [])
          if (seq !== loadSeq) return
          const allEntities = aggregateCounterparties(allTxs, safeCats, parsedOverrides, null)
          if (allEntities.length > 0) {
            setCategories(safeCats)
            setAccounts(safeAccts)
            setOverrides(parsedOverrides)
            setTransactions(allTxs)
            setEntriesRead(true)
            setPeriod('all')
            return
          }
        }
      }

      setCategories(safeCats)
      setAccounts(safeAccts)
      setOverrides(parsedOverrides)
      setTransactions(safeTxs)
      setEntriesRead(true)
    } catch (err) {
      if (seq !== loadSeq) return
      setLoadError({ error: err })
    } finally {
      if (seq === loadSeq) {
        setLoading(false)
        signalPageReady('counterparties')
      }
    }
  }

  refetchOnActive(
    'counterparties',
    () =>
      [
        state.profileVersion,
        entityVersion('transactions'),
        entityVersion('categories'),
        entityVersion('people'),
        // The drawer names each transaction's account from the accounts read.
        entityVersion('accounts'),
      ] as const,
    () => {
      void loadData(period(), !userChosePeriod())
    }
  )

  const handlePeriodChange = (next: CounterpartyPeriod) => {
    setUserChosePeriod(true)
    setPeriod(next)
    void loadData(next, false)
  }

  const activeRange = createMemo(() => periodDateRange(period()))

  const accountNameById = createMemo(() => {
    const map = new Map<number, string>()
    for (const acct of accounts()) {
      map.set(acct.id, acct.name)
    }
    return map
  })

  const allEntities = createMemo(() =>
    aggregateCounterparties(transactions(), categories(), overrides(), activeRange())
  )

  const visibleEntities = createMemo(() => allEntities().filter((e) => e.group !== 'hidden'))
  const hiddenEntities = createMemo(() => allEntities().filter((e) => e.group === 'hidden'))
  const peopleEntities = createMemo(() => visibleEntities().filter((e) => e.group === 'people'))
  const orgEntities = createMemo(() => visibleEntities().filter((e) => e.group === 'orgs'))
  const shopEntities = createMemo(() => visibleEntities().filter((e) => e.group === 'shops'))
  const keyEntities = createMemo(() => [...peopleEntities(), ...orgEntities()])

  // KPI metrics (directional cash flow, zero misleading "We Owe" framing)
  const twoWayNet = createMemo(() => peopleEntities().reduce((sum, e) => sum + e.net, 0))
  const totalReceived = createMemo(() => visibleEntities().reduce((sum, e) => sum + e.incoming, 0))
  const totalPaidOut = createMemo(() => visibleEntities().reduce((sum, e) => sum + e.outgoing, 0))
  const payorCount = createMemo(() => visibleEntities().filter((e) => e.incoming > 0).length)
  const shopsTotalOut = createMemo(() => shopEntities().reduce((sum, e) => sum + e.outgoing, 0))
  const orgsTotalNet = createMemo(() => orgEntities().reduce((sum, e) => sum + e.net, 0))

  // Group Mix proportions for desktop card balance footer
  const groupMix = createMemo(() => {
    const vol = (list: readonly CounterpartyEntity[]) =>
      list.reduce((sum, e) => sum + e.incoming + e.outgoing, 0)
    const peopleVol = vol(peopleEntities())
    const orgsVol = vol(orgEntities())
    const shopsVol = vol(shopEntities())
    const totalVol = peopleVol + orgsVol + shopsVol || 1
    return {
      peoplePct: peopleVol > 0 ? Math.max(4, Math.round((peopleVol / totalVol) * 100)) : 0,
      orgsPct: orgsVol > 0 ? Math.max(4, Math.round((orgsVol / totalVol) * 100)) : 0,
      shopsPct: shopsVol > 0 ? Math.max(4, Math.round((shopsVol / totalVol) * 100)) : 0,
    }
  })

  const meridianPool = createMemo(() => (view() === 'shops' ? shopEntities() : keyEntities()))

  const normalizedQuery = createMemo(() => searchQuery().trim().toLowerCase())

  const matchesSearch = (e: CounterpartyEntity): boolean => {
    const q = normalizedQuery()
    if (!q) return true
    return e.name.toLowerCase().includes(q) || e.primaryCategory.toLowerCase().includes(q)
  }

  const searchedShops = createMemo(() => shopEntities().filter(matchesSearch))

  const displayedShops = createMemo(() => {
    const list = searchedShops()
    if (hideSmallShops() && !normalizedQuery()) {
      return list.filter((s) => !isSmallOneOffShop(s, SMALL_SHOP_THRESHOLD))
    }
    return list
  })

  const hiddenSmallShopCount = createMemo(() => searchedShops().length - displayedShops().length)

  const smallThresholdText = createMemo(() => formatWholeCurrency(SMALL_SHOP_THRESHOLD))

  const filteredPeople = createMemo(() =>
    sortCounterparties(peopleEntities().filter(matchesSearch), sort())
  )
  const filteredOrgs = createMemo(() =>
    sortCounterparties(orgEntities().filter(matchesSearch), sort())
  )
  const sortedDisplayedShops = createMemo(() => sortCounterparties(displayedShops(), sort()))
  const sortedSearchShops = createMemo(() => sortCounterparties(searchedShops(), sort()))
  const sortedHiddenEntities = createMemo(() =>
    sortCounterparties(hiddenEntities().filter(matchesSearch), sort())
  )

  const selectedEntity = createMemo(() => {
    const name = drawerEntityName()
    if (!name) return null
    return allEntities().find((e) => e.name === name) ?? null
  })

  /**
   * The groups are one record, saved whole. The change is made to the record as it is stored now,
   * not to the copy on screen: that one is empty after a read that failed, and does not know what
   * another tab has saved since. When the record cannot be read, nothing is written.
   */
  const persistOverrides = async (
    change: (stored: CounterpartyOverridesMap) => CounterpartyOverridesMap
  ) => {
    if (activeIsReadOnly()) return
    const profileId = activeProfileId()
    const show = (groups: CounterpartyOverridesMap) => {
      if (activeProfileId() === profileId) setOverrides(groups)
    }
    const prev = overrides()
    show(change(prev))
    setSavingGroup(true)
    try {
      const key = counterpartyOverridesKey(profileId)
      const settings = (await api.getSettings()) as Record<string, unknown>
      const next = change(parseCounterpartyOverrides(settings[key]))
      await api.updateSetting(key, JSON.stringify(next))
      show(next)
    } catch {
      show(prev)
      showToast(COUNTERPARTIES.notSaved, 'error')
    } finally {
      setSavingGroup(false)
    }
  }

  const handleAssignGroup = (group: CounterpartyOverride) => {
    const entity = selectedEntity()
    if (!entity || activeIsReadOnly()) return
    void persistOverrides((stored) => ({ ...stored, [entity.name]: group }))
  }

  const handleResetGroup = () => {
    const entity = selectedEntity()
    if (!entity || activeIsReadOnly()) return
    const targetLower = entity.name.toLowerCase()
    void persistOverrides((stored) =>
      Object.fromEntries(
        Object.entries(stored).filter(([name]) => name.toLowerCase() !== targetLower)
      )
    )
  }

  const handleTabKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % VIEWS.length
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + VIEWS.length) % VIEWS.length
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = VIEWS.length - 1

    const next = VIEWS[nextIndex]!
    setView(next)
    tabRefs[next]?.focus()
  }

  const toggleMobileSearch = () => {
    const next = !mobileSearchOpen()
    setMobileSearchOpen(next)
    if (next) {
      queueMicrotask(() => {
        mobileSearchInputRef?.focus()
      })
    } else {
      setSearchQuery('')
    }
  }

  const renderGroupSection = (
    title: () => string,
    items: readonly CounterpartyEntity[],
    extraNote?: () => string | undefined,
    sectionTestId?: string
  ) => {
    const sumNet = items.reduce((s, e) => s + e.net, 0)
    return (
      <div class={styles.groupSection} data-test-id={sectionTestId ?? 'cp-group-section'}>
        <div class={styles.groupHead}>
          <span class={styles.groupHeadLeft}>
            <span>{title()}</span>
            <span class={styles.groupHeadCount}>{items.length}</span>
            <Show when={extraNote?.()}>
              {(note) => <span class={styles.groupHeadExtra}>· {note()}</span>}
            </Show>
          </span>
          <span
            class={styles.groupHeadTotal}
            classList={{
              [styles.toneIncome]: sumNet > 0,
              [styles.toneExpense]: sumNet < 0,
              [styles.toneNeutral]: sumNet === 0,
            }}
          >
            {fmtSignedWhole(sumNet)}
          </span>
        </div>
        <div>
          <For each={items}>
            {(row) => {
              const twoWay = () => row.incoming > 0 && row.outgoing > 0
              const tileClass = () =>
                row.group === 'people'
                  ? `${styles.cpTile} ${styles.cpTilePeople}`
                  : row.group === 'orgs'
                    ? `${styles.cpTile} ${styles.cpTileOrg}`
                    : styles.cpTile
              const flowSub = () =>
                twoWay()
                  ? COUNTERPARTIES.inAndOut({
                      received: fmtWhole(row.incoming),
                      paid: fmtWhole(row.outgoing),
                    })
                  : (row.incoming > 0 ? COUNTERPARTIES.receivedIn : COUNTERPARTIES.paidIn)(
                      row.count,
                      { n: String(row.count) }
                    )

              return (
                <div
                  class={styles.cpRow}
                  classList={{ [styles.cpRowActive]: drawerEntityName() === row.name }}
                  data-test-id="cp-row"
                  data-group={row.group}
                  onClick={() => setDrawerEntityName(row.name)}
                >
                  <span class={tileClass()} aria-hidden="true">
                    <EntityTileIcon group={row.group} />
                  </span>
                  <span class={styles.cpCopy}>
                    <span class={styles.cpTitleLine}>
                      <button
                        type="button"
                        class={styles.cpNameBtn}
                        data-test-id="cp-row-name"
                        data-read-only-ok=""
                        onClick={(e) => {
                          e.stopPropagation()
                          setDrawerEntityName(row.name)
                        }}
                      >
                        {row.name}
                      </button>
                      <Show when={twoWay()}>
                        <span class={`${styles.cpBadge} ${styles.cpBadgeTwoWay}`}>
                          {COUNTERPARTIES.twoWay}
                        </span>
                      </Show>
                      <Show when={peopleByNameKey().get(personNameKey(row.name))}>
                        {(personId) => (
                          <a
                            href={personHref(personId())}
                            class={shell.inlineLink}
                            data-test-id={`cp-person-link-${personId()}`}
                            data-read-only-ok=""
                            onClick={(e) => {
                              e.stopPropagation()
                            }}
                          >
                            {COUNTERPARTIES.whoOwesWhom}
                          </a>
                        )}
                      </Show>
                      <Show when={row.overridden}>
                        <span class={`${styles.cpBadge} ${styles.cpBadgePinned}`}>
                          {COUNTERPARTIES.moved}
                        </span>
                      </Show>
                    </span>
                    <span class={styles.cpMeta}>
                      {COUNTERPARTIES.rowLine(row.count, {
                        category: row.primaryCategory,
                        n: String(row.count),
                        date: formatDate(row.lastDate, 'dayMonth'),
                      })}
                    </span>
                  </span>
                  <span class={styles.cpRight}>
                    <span
                      class={styles.cpNet}
                      classList={{
                        [styles.toneIncome]: row.net > 0,
                        [styles.toneExpense]: row.net < 0,
                      }}
                    >
                      {fmtSignedWhole(row.net)}
                    </span>
                    <span class={styles.cpFlowSub}>{flowSub()}</span>
                  </span>
                  <span class={styles.cpChev} aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </span>
                </div>
              )
            }}
          </For>
        </div>
      </div>
    )
  }

  const hasVisibleDirectoryContent = createMemo(() => {
    if (view() === 'shops') return sortedDisplayedShops().length > 0
    if (filteredPeople().length > 0 || filteredOrgs().length > 0) return true
    if (normalizedQuery() && sortedSearchShops().length > 0) return true
    if (!normalizedQuery() && view() === 'overview' && shopEntities().length > 0) return true
    return false
  })

  return (
    <div class={shell.page} data-test-id="page-counterparties">
      <header
        ref={headerRef}
        class={`${shell.pageHeader} ${styles.cpHeader}`}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="counterparties-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle data-tour="counterparties-header">{PAGES.counterparties}</PageTitle>
        </div>

        <div class={`${shell.tabPillsWrap} ${styles.cpTabWrap}`}>
          <div class={shell.tabPills} role="tablist" aria-label={COUNTERPARTIES.views}>
            <For each={VIEWS}>
              {(id, index) => {
                const active = () => view() === id
                return (
                  <button
                    ref={(el) => {
                      tabRefs[id] = el
                    }}
                    id={`cp-tab-${id}`}
                    type="button"
                    role="tab"
                    class={shell.tabPill}
                    classList={{ [shell.tabPillActive]: active() }}
                    aria-selected={active()}
                    aria-controls="cp-directory-panel"
                    tabIndex={active() ? 0 : -1}
                    data-test-id={`cp-tab-${id}`}
                    data-read-only-ok=""
                    onClick={() => setView(id)}
                    on:keydown={(e) => {
                      handleTabKeyDown(e, index())
                    }}
                  >
                    {COUNTERPARTIES.view(id)}
                  </button>
                )
              }}
            </For>
          </div>
        </div>

        <div class={`${shell.headerRight} ${styles.cpHeaderRight}`}>
          <select
            class={styles.periodSelect}
            aria-label={COUNTERPARTIES.periodPick}
            data-test-id="cp-period-select"
            data-read-only-ok=""
            value={period()}
            onChange={(e) => {
              handlePeriodChange(e.currentTarget.value as CounterpartyPeriod)
            }}
          >
            <For each={PERIODS}>
              {(id) => <option value={id}>{COUNTERPARTIES.period(id)}</option>}
            </For>
          </select>

          <div class={styles.desktopSearchWrap}>
            <label class={styles.searchField}>
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.8-3.8" stroke-linecap="round" />
              </svg>
              <input
                type="text"
                class={styles.searchInput}
                placeholder={COUNTERPARTIES.searchHint}
                aria-label={COUNTERPARTIES.search}
                data-test-id="cp-search-input"
                data-read-only-ok=""
                value={searchQuery()}
                onInput={(e) => setSearchQuery(e.currentTarget.value)}
              />
              <Show when={searchQuery().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label={COUNTERPARTIES.clearSearch}
                  data-test-id="cp-search-clear"
                  data-read-only-ok=""
                  onClick={() => setSearchQuery('')}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
                  </svg>
                </button>
              </Show>
            </label>
          </div>

          <button
            type="button"
            class={styles.mobileSearchToggle}
            classList={{
              [styles.mobileSearchToggleActive]: mobileSearchOpen() || searchQuery().length > 0,
            }}
            aria-label={mobileSearchOpen() ? COUNTERPARTIES.closeSearch : COUNTERPARTIES.search}
            aria-expanded={mobileSearchOpen()}
            data-test-id="cp-mobile-search-toggle"
            data-read-only-ok=""
            onClick={toggleMobileSearch}
          >
            <svg
              viewBox="0 0 24 24"
              width="17"
              height="17"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.8-3.8" stroke-linecap="round" />
            </svg>
          </button>
          <GlobalHeaderActions page="counterparties" />
        </div>

        <Show when={mobileSearchOpen() || searchQuery().length > 0}>
          <div class={styles.mobileSearchRow}>
            <label class={styles.searchField}>
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.8-3.8" stroke-linecap="round" />
              </svg>
              <input
                ref={mobileSearchInputRef}
                type="text"
                class={styles.searchInput}
                placeholder={COUNTERPARTIES.searchHint}
                aria-label={COUNTERPARTIES.search}
                data-test-id="cp-mobile-search-input"
                data-read-only-ok=""
                value={searchQuery()}
                onInput={(e) => setSearchQuery(e.currentTarget.value)}
              />
              <Show when={searchQuery().length > 0}>
                <button
                  type="button"
                  class={styles.searchClearBtn}
                  aria-label={COUNTERPARTIES.clearSearch}
                  data-read-only-ok=""
                  onClick={() => setSearchQuery('')}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
                  </svg>
                </button>
              </Show>
            </label>
          </div>
        </Show>
      </header>

      <Show when={loadError()}>
        {(failed) => (
          <div class={styles.errorBanner} role="alert" data-test-id="cp-load-error">
            <span>{plainMessage(failed().error, COUNTERPARTIES.notLoaded)}</span>
            <button
              type="button"
              class={shell.btnSecondary}
              data-test-id="cp-retry-btn"
              data-read-only-ok=""
              onClick={() => void loadData(period(), false)}
            >
              {COUNTERPARTIES.retry}
            </button>
          </div>
        )}
      </Show>

      <div
        id="cp-directory-panel"
        role="tabpanel"
        aria-labelledby={`cp-tab-${view()}`}
        data-tour="counterparties-content"
        data-tour-empty={entriesRead() && allEntities().length === 0 ? 'true' : undefined}
      >
        <Show
          when={!loading() || allEntities().length > 0}
          fallback={
            <div class={shell.pageGrid} data-test-id="loading-state" aria-busy="true">
              <div class={`${shell.card} ${shell.c12}`}>
                <div class={styles.loadingBlock} />
              </div>
            </div>
          }
        >
          <Show
            when={allEntities().length > 0}
            fallback={
              <Show when={entriesRead()}>
                <section class={`${shell.card} ${shell.emptyCard}`} data-test-id="cp-empty-state">
                  <h2 class={shell.emptyTitle}>{COUNTERPARTIES.nothing}</h2>
                  <p class={shell.emptyCopy}>{COUNTERPARTIES.nothingYet}</p>
                  <div class={styles.emptyActions}>
                    <Show when={period() !== 'all'}>
                      <button
                        type="button"
                        class={shell.btnSecondary}
                        data-test-id="cp-switch-all-time"
                        data-read-only-ok=""
                        onClick={() => {
                          handlePeriodChange('all')
                        }}
                      >
                        {COUNTERPARTIES.showAllTime}
                      </button>
                    </Show>
                    <a href="#transactions" class={shell.btnSecondary}>
                      {COUNTERPARTIES.openTransactions}
                    </a>
                  </div>
                </section>
              </Show>
            }
          >
            <div class={shell.pageGrid}>
              <p class={`${styles.peopleLine} ${shell.c12}`} data-test-id="cp-people-note">
                {COUNTERPARTIES.lentOrBorrowed}
                <a
                  href="#people"
                  class={styles.peopleLink}
                  data-test-id="cp-open-people-link"
                  data-read-only-ok=""
                >
                  {COUNTERPARTIES.whoOwesWhom}
                </a>
              </p>

              {/* Unified 4-cell hairline KPI strip */}
              <section
                class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12} ${styles.cpKpiStrip}`}
                aria-label={COUNTERPARTIES.summary}
                data-test-id="cp-kpi-strip"
              >
                <div class={`${shell.kpiCell} ${styles.cpKpiCell}`} data-test-id="cp-kpi-twoway">
                  <span class={shell.kpiLabel}>{COUNTERPARTIES.twoWayNet}</span>
                  <span
                    class={shell.kpiValue}
                    classList={{
                      [shell.kpiIncome]: twoWayNet() > 0,
                      [shell.kpiExpense]: twoWayNet() < 0,
                    }}
                  >
                    {fmtSignedWhole(twoWayNet())}
                  </span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    {peopleEntities().length > 0
                      ? COUNTERPARTIES.activePeople(...counted(peopleEntities().length))
                      : COUNTERPARTIES.noTwoWay}
                  </span>
                </div>

                <div class={`${shell.kpiCell} ${styles.cpKpiCell}`} data-test-id="cp-kpi-received">
                  <span class={shell.kpiLabel}>{COUNTERPARTIES.received}</span>
                  <span class={`${shell.kpiValue} ${shell.kpiIncome}`}>
                    {fmtWhole(totalReceived())}
                  </span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    {COUNTERPARTIES.fromPayors(...counted(payorCount()))}
                  </span>
                </div>

                <div class={`${shell.kpiCell} ${styles.cpKpiCell}`} data-test-id="cp-kpi-paid">
                  <span class={shell.kpiLabel}>{COUNTERPARTIES.paidOut}</span>
                  <span class={`${shell.kpiValue} ${shell.kpiExpense}`}>
                    {fmtWhole(totalPaidOut())}
                  </span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    {COUNTERPARTIES.acrossEntities(...counted(visibleEntities().length))}
                  </span>
                </div>

                <div class={`${shell.kpiCell} ${styles.cpKpiCell}`} data-test-id="cp-kpi-tracked">
                  <span class={shell.kpiLabel}>{COUNTERPARTIES.tracked}</span>
                  <span class={shell.kpiValue}>
                    {COUNTERPARTIES.key({ n: String(keyEntities().length) })}
                  </span>
                  <span class={`${shell.kpiSub} ${styles.kpiSubHide}`}>
                    {COUNTERPARTIES.shopsApart(...counted(shopEntities().length))}
                  </span>
                </div>
              </section>

              {/* Left Column (c5): Compact Flow Meridian + balanced Group Mix footer */}
              <section
                class={`${shell.card} ${shell.c5} ${styles.meridianCard}`}
                aria-label={COUNTERPARTIES.meridian}
                data-test-id="cp-meridian-card"
              >
                <div class={`${shell.cardHead} ${styles.dirHead}`}>
                  <h2 class={shell.cardTitle}>
                    {view() === 'shops' ? COUNTERPARTIES.topMerchants : COUNTERPARTIES.meridian}
                  </h2>
                  <span class={styles.cardNote}>
                    {(view() === 'shops' ? COUNTERPARTIES.topShopsIn : COUNTERPARTIES.topKeyIn)({
                      period: COUNTERPARTIES.period(period()),
                    })}
                  </span>
                </div>

                <FlowMeridian
                  rows={meridianPool()}
                  totalPoolCount={meridianPool().length}
                  selectedName={drawerEntityName()}
                  onSelect={(name) => setDrawerEntityName(name)}
                />

                <div class={styles.groupMixFooter} data-test-id="cp-group-mix">
                  <div class={styles.groupMixHead}>
                    <span class={styles.groupMixTitle}>{COUNTERPARTIES.mix}</span>
                    <span class={styles.cardNote}>
                      {COUNTERPARTIES.entities(...counted(visibleEntities().length))}
                    </span>
                  </div>
                  <div class={styles.groupMixBar} aria-hidden="true">
                    <Show when={groupMix().peoplePct > 0}>
                      <span
                        class={styles.groupMixSegPeople}
                        style={{ width: `${groupMix().peoplePct}%` }}
                      />
                    </Show>
                    <Show when={groupMix().orgsPct > 0}>
                      <span
                        class={styles.groupMixSegOrgs}
                        style={{ width: `${groupMix().orgsPct}%` }}
                      />
                    </Show>
                    <Show when={groupMix().shopsPct > 0}>
                      <span
                        class={styles.groupMixSegShops}
                        style={{ width: `${groupMix().shopsPct}%` }}
                      />
                    </Show>
                  </div>
                  <div class={styles.groupMixRows}>
                    <div class={styles.groupMixRow}>
                      <button
                        type="button"
                        class={styles.groupMixBtn}
                        data-read-only-ok=""
                        onClick={() => setView('key')}
                      >
                        <span
                          class={styles.groupMixDot}
                          style={{ background: 'var(--transfer)' }}
                          aria-hidden="true"
                        />
                        <span>{COUNTERPARTIES.group('people')}</span>
                        <span class={styles.groupMixCount}>{peopleEntities().length}</span>
                      </button>
                      <span
                        class={styles.groupMixVal}
                        classList={{
                          [styles.toneIncome]: twoWayNet() > 0,
                          [styles.toneExpense]: twoWayNet() < 0,
                          [styles.toneNeutral]: twoWayNet() === 0,
                        }}
                      >
                        {fmtSignedWhole(twoWayNet())}
                      </span>
                    </div>

                    <div class={styles.groupMixRow}>
                      <button
                        type="button"
                        class={styles.groupMixBtn}
                        data-read-only-ok=""
                        onClick={() => setView('key')}
                      >
                        <span
                          class={styles.groupMixDot}
                          style={{ background: 'var(--income)' }}
                          aria-hidden="true"
                        />
                        <span>{COUNTERPARTIES.group('orgs')}</span>
                        <span class={styles.groupMixCount}>{orgEntities().length}</span>
                      </button>
                      <span
                        class={styles.groupMixVal}
                        classList={{
                          [styles.toneIncome]: orgsTotalNet() > 0,
                          [styles.toneExpense]: orgsTotalNet() < 0,
                          [styles.toneNeutral]: orgsTotalNet() === 0,
                        }}
                      >
                        {fmtSignedWhole(orgsTotalNet())}
                      </span>
                    </div>

                    <div class={styles.groupMixRow}>
                      <button
                        type="button"
                        class={styles.groupMixBtn}
                        data-read-only-ok=""
                        onClick={() => setView('shops')}
                      >
                        <span
                          class={styles.groupMixDot}
                          style={{ background: 'var(--spent)' }}
                          aria-hidden="true"
                        />
                        <span>{COUNTERPARTIES.group('shops')}</span>
                        <span class={styles.groupMixCount}>{shopEntities().length}</span>
                      </button>
                      <span
                        class={`${styles.groupMixVal} ${shopsTotalOut() > 0 ? styles.toneExpense : styles.toneNeutral}`}
                      >
                        {shopsTotalOut() > 0 ? `-${fmtWhole(shopsTotalOut())}` : fmtWhole(0)}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Right Column (c7): Grouped Counterparty Directory */}
              <section
                class={`${shell.card} ${shell.c7} ${styles.dirCard}`}
                aria-label={COUNTERPARTIES.list}
                data-test-id="cp-directory-card"
              >
                <div class={`${shell.cardHead} ${styles.dirHead}`}>
                  <h2 class={shell.cardTitle} data-test-id="cp-dir-title">
                    {COUNTERPARTIES.listTitle(view())}
                  </h2>
                  <div class={styles.dirControls}>
                    <Show when={view() === 'shops'}>
                      <button
                        type="button"
                        class={styles.thresholdToggle}
                        classList={{ [styles.thresholdToggleActive]: hideSmallShops() }}
                        aria-pressed={hideSmallShops()}
                        data-test-id="cp-hide-small-toggle"
                        data-read-only-ok=""
                        onClick={() => setHideSmallShops(!hideSmallShops())}
                      >
                        <Show when={hideSmallShops()}>
                          <svg
                            viewBox="0 0 24 24"
                            width="13"
                            height="13"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2.2"
                            aria-hidden="true"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </Show>
                        <span>
                          {hiddenSmallShopCount() > 0
                            ? COUNTERPARTIES.hideSmallHidden({
                                amount: smallThresholdText(),
                                n: String(hiddenSmallShopCount()),
                              })
                            : COUNTERPARTIES.hideSmall({ amount: smallThresholdText() })}
                        </span>
                      </button>
                    </Show>

                    <select
                      class={styles.sortSelect}
                      aria-label={COUNTERPARTIES.sort}
                      data-test-id="cp-sort-select"
                      data-read-only-ok=""
                      value={sort()}
                      onChange={(e) => setSort(e.currentTarget.value as CounterpartySort)}
                    >
                      <For each={SORTS}>
                        {(id) => <option value={id}>{COUNTERPARTIES.sortBy(id)}</option>}
                      </For>
                    </select>
                  </div>
                </div>

                <Show
                  when={hasVisibleDirectoryContent()}
                  fallback={
                    <div class={styles.emptyFilterState} data-test-id="cp-filter-empty">
                      <p class={styles.emptyFilterCopy}>
                        {view() === 'shops' ? COUNTERPARTIES.noShops : COUNTERPARTIES.noMatch}
                      </p>
                      <Show
                        when={
                          normalizedQuery().length > 0 || (view() === 'shops' && hideSmallShops())
                        }
                      >
                        <button
                          type="button"
                          class={shell.btnSecondary}
                          data-test-id="cp-clear-filter-btn"
                          data-read-only-ok=""
                          onClick={() => {
                            setSearchQuery('')
                            if (view() === 'shops') setHideSmallShops(false)
                          }}
                        >
                          {COUNTERPARTIES.showAll}
                        </button>
                      </Show>
                    </div>
                  }
                >
                  <Show when={view() === 'shops'}>
                    {renderGroupSection(
                      () => COUNTERPARTIES.group('shops'),
                      sortedDisplayedShops(),
                      () =>
                        hiddenSmallShopCount() > 0
                          ? COUNTERPARTIES.oneOffsHidden(...counted(hiddenSmallShopCount()))
                          : undefined,
                      'cp-group-shops'
                    )}
                  </Show>

                  <Show when={view() !== 'shops'}>
                    <Show when={filteredPeople().length > 0}>
                      {renderGroupSection(
                        () => COUNTERPARTIES.group('people'),
                        filteredPeople(),
                        undefined,
                        'cp-group-people'
                      )}
                    </Show>
                    <Show when={filteredOrgs().length > 0}>
                      {renderGroupSection(
                        () => COUNTERPARTIES.group('orgs'),
                        filteredOrgs(),
                        undefined,
                        'cp-group-orgs'
                      )}
                    </Show>
                    <Show when={normalizedQuery().length > 0 && sortedSearchShops().length > 0}>
                      {renderGroupSection(
                        () => COUNTERPARTIES.shopsFound,
                        sortedSearchShops(),
                        undefined,
                        'cp-group-shops-search'
                      )}
                    </Show>
                    <Show
                      when={
                        normalizedQuery().length === 0 &&
                        view() === 'overview' &&
                        shopEntities().length > 0
                      }
                    >
                      <div class={styles.shopsSummaryBar} data-test-id="cp-shops-summary">
                        <div class={styles.shopsSummaryLeft}>
                          <span class={styles.cpTile} aria-hidden="true">
                            <EntityTileIcon group={'shops' as CounterpartyGroup} />
                          </span>
                          <div class={styles.shopsSummaryCopy}>
                            <div class={styles.shopsSummaryTitle}>
                              {COUNTERPARTIES.group('shops')}
                            </div>
                            <div class={styles.shopsSummarySub}>
                              {COUNTERPARTIES.shopsSpent(shopEntities().length, {
                                n: String(shopEntities().length),
                                amount: fmtWhole(shopsTotalOut()),
                                within: COUNTERPARTIES.within(period()),
                              })}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          class={styles.inlineLinkBtn}
                          data-test-id="cp-view-shops-btn"
                          data-read-only-ok=""
                          onClick={() => setView('shops')}
                        >
                          <span>{COUNTERPARTIES.viewShops}</span>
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
                        </button>
                      </div>
                    </Show>
                  </Show>
                </Show>

                <Show when={hiddenEntities().length > 0}>
                  <div class={styles.hiddenFooter} data-test-id="cp-hidden-footer">
                    <span>{COUNTERPARTIES.hidden(...counted(hiddenEntities().length))}</span>
                    <button
                      type="button"
                      class={shell.inlineLink}
                      data-test-id="cp-toggle-hidden-btn"
                      data-read-only-ok=""
                      onClick={() => setShowHiddenRows(!showHiddenRows())}
                    >
                      {showHiddenRows() ? COUNTERPARTIES.hideList : COUNTERPARTIES.showHidden}
                    </button>
                  </div>
                  <Show when={showHiddenRows() && sortedHiddenEntities().length > 0}>
                    {renderGroupSection(
                      () => COUNTERPARTIES.hiddenOnes,
                      sortedHiddenEntities(),
                      undefined,
                      'cp-group-hidden'
                    )}
                  </Show>
                </Show>
              </section>
            </div>
          </Show>
        </Show>
      </div>

      <Show when={selectedEntity()}>
        {(entity) => (
          <CounterpartyDetailDrawer
            entity={entity()}
            period={period()}
            dateRange={activeRange()}
            accountNameById={accountNameById()}
            matchedPersonId={peopleByNameKey().get(personNameKey(entity().name)) ?? null}
            savingGroup={savingGroup()}
            onClose={() => setDrawerEntityName(null)}
            onAssignGroup={handleAssignGroup}
            onResetGroup={handleResetGroup}
          />
        )}
      </Show>
    </div>
  )
}
