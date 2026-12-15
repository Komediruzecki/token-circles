/**
 * TourSelectionModal — Token Circles Guided Path & Money Basics modal.
 *
 * Direction A layout:
 * - Header with brand mark, Tours heading, App Tours / Money Basics segmented pills,
 *   progress ring, and close button.
 * - Desktop App Tours: 4-row serpentine orbital path across all 16 spotlight tours ending
 *   at the App Master crest, paired with a bottom selected-step preview bar.
 * - Mobile App Tours: bottom sheet with Next-up card and vertical winding S-curve path.
 * - Money Basics: 6 custom geometric SVG visual guide cards wired directly to their
 *   corresponding app pages (compact icon cards on mobile).
 */
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { accountStateOwner, isServerAccount } from '../core/accountState'
import { startOnboarding } from '../core/onboardingStore'
import {
  getCompletedCount,
  getTotalTourCount,
  isTourCompleted,
  loadAccountTours,
  loadCompletedTours,
  resetAllTours,
  setShowTourSelection,
  SPOTLIGHT_TOURS,
  startFullTour,
  startTour,
} from '../core/spotlightStore'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import {
  ArrowRightIcon,
  BrandOrbitMark,
  CheckMarkIcon,
  MasterCrestIcon,
  MoneyBasicsDiagram,
  TourNodeIcon,
} from './tours/TourArt'
import {
  buildSnakeSegments,
  MASTER_CREST,
  MONEY_BASICS_GUIDES,
  moneyGuideById,
  nextRecommendedTourId,
  orderedPathTourIds,
  SNAKE_VIEWBOX,
  snakeNodePoint,
  START_BEACON,
  TOUR_PATH_STAGES,
  tourNodeMeta,
} from './tours/tourPathData'
import styles from './TourSelectionModal.module.css'
import type { SpotlightTour } from '../core/spotlightStore'
import type { MoneyBasicsGuide, MoneyGuideId } from './tours/tourPathData'

type ModalTab = 'app' | 'basics'

const TOUR_BY_ID: Readonly<Record<string, SpotlightTour>> = Object.fromEntries(
  SPOTLIGHT_TOURS.map((t) => [t.id, t])
)

const SNAKE_SEGMENTS = buildSnakeSegments()
const ORDERED_IDS = orderedPathTourIds()

/** Key milestones that surface a quick "Guide: ..." chip on the compact mobile path. */
const MOBILE_GUIDE_CHIPS: Readonly<Record<string, string>> = {
  transactions: 'Budgets',
  budgets: 'Budgets',
  loans: 'Loans',
  portfolio: 'Investments',
  progress: '7 Circles',
}

/** Gentle left -> mid-right -> right -> mid-left S-curve rhythm matching mobile mockup. */
const MOBILE_NODE_LAYOUT = [
  { rowClass: styles.mLeft, x: 56 },
  { rowClass: styles.mMidRight, x: 186 },
  { rowClass: styles.mRight, x: 266 },
  { rowClass: styles.mMidLeft, x: 122 },
] as const

const MOBILE_STAGE_VIEWBOX = { width: 320, height: 334 } as const
const MOBILE_ROW_Y = [38, 124, 210, 296] as const

function buildMobileStageSegments(): Array<{ d: string; fromNodeIdx: number }> {
  const segs: Array<{ d: string; fromNodeIdx: number }> = []
  for (let i = 0; i < MOBILE_NODE_LAYOUT.length - 1; i++) {
    const x1 = MOBILE_NODE_LAYOUT[i]!.x
    const y1 = MOBILE_ROW_Y[i]!
    const x2 = MOBILE_NODE_LAYOUT[i + 1]!.x
    const y2 = MOBILE_ROW_Y[i + 1]!
    const midY = (y1 + y2) / 2
    segs.push({
      d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
      fromNodeIdx: i,
    })
  }
  return segs
}

const MOBILE_STAGE_SEGMENTS = buildMobileStageSegments()

const RING_RADIUS = 16
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

function useCompactModal(): () => boolean {
  const query = '(max-width: 719px)'
  const read = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false
  const [compact, setCompact] = createSignal(read())

  onMount(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const onChange = () => setCompact(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    onCleanup(() => {
      mq.removeEventListener('change', onChange)
    })
  })

  return compact
}

export default function TourSelectionModal() {
  useSheetViewport(() => true)
  const isCompact = useCompactModal()
  const [activeTab, setActiveTab] = createSignal<ModalTab>('app')
  const [hoveredTourId, setHoveredTourId] = createSignal<string | null>(null)
  const [highlightedGuideId, setHighlightedGuideId] = createSignal<MoneyGuideId | null>(null)

  let appTabRef: HTMLButtonElement | undefined
  let basicsTabRef: HTMLButtonElement | undefined

  const completedMap = createMemo(() => loadCompletedTours())
  const completedCount = createMemo(() => getCompletedCount())
  const totalCount = createMemo(() => getTotalTourCount())
  const allComplete = createMemo(() => totalCount() > 0 && completedCount() >= totalCount())
  const progressOffset = createMemo(() => {
    const ratio = totalCount() > 0 ? Math.min(1, completedCount() / totalCount()) : 0
    return RING_CIRCUMFERENCE * (1 - ratio)
  })
  const nextTourId = createMemo(() => nextRecommendedTourId(completedMap()))
  const nextTour = createMemo(() => TOUR_BY_ID[nextTourId()] ?? SPOTLIGHT_TOURS[0]!)
  const previewTourId = createMemo(() => hoveredTourId() ?? nextTourId())
  const previewTour = createMemo(() => TOUR_BY_ID[previewTourId()] ?? nextTour())
  const previewMeta = createMemo(() => tourNodeMeta(previewTour().id))
  const previewGuide = createMemo(() =>
    previewMeta() ? moneyGuideById(previewMeta()!.guideId) : MONEY_BASICS_GUIDES[0]!
  )
  const syncedToAccount = createMemo(() => isServerAccount(accountStateOwner()))

  // Signed in, the tours finished are the account's: the badges fill in as its list arrives.
  onMount(() => void loadAccountTours())

  const closeModal = () => {
    setShowTourSelection(false)
  }

  const handleTabKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    const next: ModalTab =
      e.key === 'Home'
        ? 'app'
        : e.key === 'End'
          ? 'basics'
          : activeTab() === 'app'
            ? 'basics'
            : 'app'
    setActiveTab(next)
    ;(next === 'app' ? appTabRef : basicsTabRef)?.focus()
  }

  const openGuideTab = (guideId: MoneyGuideId) => {
    setHighlightedGuideId(guideId)
    setActiveTab('basics')
  }

  const openGuideWorkspace = (guide: MoneyBasicsGuide) => {
    setShowTourSelection(false)
    window.location.hash = guide.page
  }

  const isSegmentLit = (afterIndex: number): boolean => {
    if (afterIndex < 0) return true
    const id = ORDERED_IDS[afterIndex]
    return id ? isTourCompleted(id) : false
  }

  const TabPills = () => (
    <div
      class={styles.tabPills}
      role="tablist"
      aria-label="Tours and visual guides"
      onKeyDown={handleTabKeyDown}
    >
      <button
        ref={appTabRef}
        id="tour-tab-app"
        type="button"
        role="tab"
        class={styles.tabPill}
        classList={{ [styles.tabPillActive]: activeTab() === 'app' }}
        aria-selected={activeTab() === 'app'}
        aria-controls="tour-panel-app"
        tabIndex={activeTab() === 'app' ? 0 : -1}
        data-test-id="tour-tab-app"
        onClick={() => {
          setActiveTab('app')
        }}
      >
        App Tours
      </button>
      <button
        ref={basicsTabRef}
        id="tour-tab-basics"
        type="button"
        role="tab"
        class={styles.tabPill}
        classList={{ [styles.tabPillActive]: activeTab() === 'basics' }}
        aria-selected={activeTab() === 'basics'}
        aria-controls="tour-panel-basics"
        tabIndex={activeTab() === 'basics' ? 0 : -1}
        data-test-id="tour-tab-basics"
        onClick={() => {
          setHighlightedGuideId(null)
          setActiveTab('basics')
        }}
      >
        Money Basics
      </button>
    </div>
  )

  return (
    <div class={styles.overlay} onClick={closeModal}>
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: closeModal })
        }}
        class={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-selection-title"
        data-test-id="tour-selection-modal"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.dragHandle} aria-hidden="true" />

        <div class={styles.header}>
          <div class={styles.headerLeft}>
            <span class={styles.brandIcon}>
              <BrandOrbitMark />
            </span>
            <div class={styles.titleBlock}>
              <h2 id="tour-selection-title">Tours</h2>
              <p class={styles.progressText}>
                {completedCount()}/{totalCount()} tours completed
              </p>
            </div>
            <Show when={!isCompact()}>
              <TabPills />
            </Show>
          </div>

          <div class={styles.headerRight}>
            <Show
              when={activeTab() === 'app'}
              fallback={<span class={styles.guidesCountPill}>6 visual guides</span>}
            >
              <div class={styles.progressRingWrap} aria-hidden="true">
                <svg class={styles.progressRingSvg} viewBox="0 0 40 40">
                  <circle cx="20" cy="20" r={RING_RADIUS} class={styles.progressRingTrack} />
                  <circle
                    cx="20"
                    cy="20"
                    r={RING_RADIUS}
                    class={styles.progressRingFill}
                    stroke-dasharray={String(RING_CIRCUMFERENCE)}
                    stroke-dashoffset={String(progressOffset())}
                  />
                </svg>
                <span class={styles.progressRingNum}>
                  {completedCount()}/{totalCount()}
                </span>
              </div>
            </Show>

            <button
              type="button"
              class={styles.closeBtn}
              aria-label="Close"
              data-test-id="tour-modal-close"
              onClick={closeModal}
            >
              <svg
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M6 18L18 6M6 6l12 12" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </div>

        <Show when={isCompact()}>
          <div class={styles.mobileTabsWrap}>
            <TabPills />
          </div>
        </Show>

        <div class={styles.body}>
          <Show when={activeTab() === 'app'}>
            <div id="tour-panel-app" role="tabpanel" aria-labelledby="tour-tab-app">
              <Show
                when={!isCompact()}
                fallback={
                  /* Mobile Next-up CTA card + compact secondary shortcuts */
                  <div class={styles.mobileActions}>
                    <div class={styles.mobileNextCard}>
                      <div class={styles.mobileNextCopy}>
                        <span class={styles.mobileNextEyebrow}>
                          {allComplete() ? 'All complete' : 'Next up'}
                        </span>
                        <span class={styles.mobileNextTitle}>
                          {nextTour().label} · {nextTour().steps.length} steps
                        </span>
                      </div>
                      <button
                        type="button"
                        class={styles.primaryPill}
                        data-test-id="tour-continue-btn"
                        onClick={() => {
                          startTour(nextTour().id)
                        }}
                      >
                        {allComplete() ? 'Replay' : 'Start'}
                      </button>
                    </div>
                    <div class={styles.mobileQuickLinks}>
                      <button
                        type="button"
                        class={styles.inlineLinkBtn}
                        data-test-id="tour-full-btn"
                        onClick={startFullTour}
                      >
                        Take Full Tour (All {totalCount()} pages)
                      </button>
                      <span class={styles.dotSep} aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        class={styles.inlineLinkBtn}
                        data-test-id="tour-open-onboarding"
                        onClick={() => {
                          setShowTourSelection(false)
                          startOnboarding()
                        }}
                      >
                        Run setup again
                      </button>
                    </div>
                  </div>
                }
              >
                {/* Desktop compact action strip */}
                <div class={styles.actionStrip}>
                  <button
                    type="button"
                    class={styles.primaryPill}
                    data-test-id="tour-continue-btn"
                    onClick={() => {
                      startTour(nextTour().id)
                    }}
                  >
                    <span>
                      {allComplete()
                        ? `Replay: ${nextTour().label}`
                        : `Continue: ${nextTour().label}`}
                    </span>
                    <ArrowRightIcon />
                  </button>
                  <button
                    type="button"
                    class={styles.secondaryPill}
                    data-test-id="tour-full-btn"
                    onClick={startFullTour}
                  >
                    Take Full Tour (All {totalCount()} pages)
                  </button>
                  <button
                    type="button"
                    class={styles.ghostPill}
                    data-test-id="tour-open-onboarding"
                    onClick={() => {
                      setShowTourSelection(false)
                      startOnboarding()
                    }}
                  >
                    Run setup again
                  </button>
                </div>
              </Show>

              <Show
                when={!isCompact()}
                fallback={
                  /* Mobile vertical winding S-curve orbital path */
                  <div class={styles.mobilePath} data-test-id="tour-mobile-path">
                    <For each={TOUR_PATH_STAGES}>
                      {(stage) => (
                        <div class={styles.mobileStage}>
                          <div class={styles.mobileStageHead}>
                            <span>{stage.label}</span>
                          </div>
                          <div class={styles.mobileStageNodes}>
                            <svg
                              class={styles.mobileStageSvg}
                              viewBox={`0 0 ${MOBILE_STAGE_VIEWBOX.width} ${MOBILE_STAGE_VIEWBOX.height}`}
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <For each={MOBILE_STAGE_SEGMENTS}>
                                {(seg) => {
                                  const fromNode = stage.nodes[seg.fromNodeIdx]
                                  const lit = () =>
                                    fromNode ? isTourCompleted(fromNode.tourId) : false
                                  return (
                                    <path
                                      d={seg.d}
                                      class={styles.snakeTrack}
                                      classList={{ [styles.snakeTrackLit]: lit() }}
                                      vector-effect="non-scaling-stroke"
                                    />
                                  )
                                }}
                              </For>
                            </svg>
                            <For each={stage.nodes}>
                              {(node, nodeIdx) => {
                                const tour = TOUR_BY_ID[node.tourId]
                                if (!tour) return null
                                const completed = () => isTourCompleted(tour.id)
                                const isNext = () => !allComplete() && nextTourId() === tour.id
                                const guideChip = MOBILE_GUIDE_CHIPS[tour.id]
                                const layout =
                                  MOBILE_NODE_LAYOUT[nodeIdx() % MOBILE_NODE_LAYOUT.length]!
                                return (
                                  <div class={`${styles.mobileRow} ${layout.rowClass}`}>
                                    <button
                                      type="button"
                                      class={`${styles.tourCard} ${styles.mobileNodeBtn}`}
                                      classList={{
                                        [styles.completed]: completed(),
                                        [styles.nextUp]: isNext(),
                                      }}
                                      onClick={() => {
                                        startTour(tour.id)
                                      }}
                                    >
                                      <span class={styles.nodeRing} aria-hidden="true">
                                        <TourNodeIcon id={tour.id} />
                                        <Show when={completed()}>
                                          <span class={styles.doneCheck}>
                                            <CheckMarkIcon />
                                          </span>
                                        </Show>
                                      </span>
                                      <span class={styles.tourLabel}>{tour.label}</span>
                                      <span class={styles.tourBadge}>
                                        {completed()
                                          ? 'Done'
                                          : isNext()
                                            ? `Next up · ${tour.steps.length} steps`
                                            : `${tour.steps.length} steps`}
                                      </span>
                                    </button>
                                    <Show when={guideChip}>
                                      {(chip) => (
                                        <button
                                          type="button"
                                          class={styles.mobileGuideChip}
                                          onClick={() => {
                                            openGuideTab(node.guideId)
                                          }}
                                        >
                                          Guide: {chip()}
                                        </button>
                                      )}
                                    </Show>
                                  </div>
                                )
                              }}
                            </For>
                          </div>
                        </div>
                      )}
                    </For>

                    <div
                      class={styles.mobileMasterCard}
                      classList={{ [styles.masterLit]: allComplete() }}
                    >
                      <span class={styles.masterRing} aria-hidden="true">
                        <MasterCrestIcon />
                      </span>
                      <div class={styles.mobileMasterCopy}>
                        <span class={styles.masterTitle}>App Master</span>
                        <span class={styles.masterSub}>
                          {allComplete()
                            ? 'Every guided tour completed.'
                            : `${totalCount() - completedCount()} tours left along the path.`}
                        </span>
                      </div>
                    </div>
                  </div>
                }
              >
                {/* Desktop 4-row serpentine orbital path */}
                <div class={styles.snakeBoard} data-test-id="tour-snake-path">
                  <svg
                    class={styles.snakeSvg}
                    viewBox={`0 0 ${SNAKE_VIEWBOX.width} ${SNAKE_VIEWBOX.height}`}
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <For each={SNAKE_SEGMENTS}>
                      {(seg) => (
                        <path
                          d={seg.d}
                          class={styles.snakeTrack}
                          classList={{ [styles.snakeTrackLit]: isSegmentLit(seg.afterIndex) }}
                          vector-effect="non-scaling-stroke"
                        />
                      )}
                    </For>
                  </svg>

                  {/* Start beacon */}
                  <div
                    class={styles.startBeacon}
                    style={{
                      left: `${(START_BEACON.x / SNAKE_VIEWBOX.width) * 100}%`,
                      top: `${START_BEACON.y}px`,
                    }}
                    aria-hidden="true"
                  >
                    <span class={styles.startDot} />
                    <span class={styles.chapterTag}>Start here</span>
                  </div>

                  {/* Outer chapter tags */}
                  <span class={`${styles.chapterTag} ${styles.chapterDaily}`} aria-hidden="true">
                    Daily control
                  </span>
                  <span class={`${styles.chapterTag} ${styles.chapterGrow}`} aria-hidden="true">
                    Build &amp; grow
                  </span>
                  <span class={`${styles.chapterTag} ${styles.chapterMastery}`} aria-hidden="true">
                    Mastery
                  </span>

                  {/* 16 Tour circle nodes */}
                  <For each={TOUR_PATH_STAGES}>
                    {(stage, stageIdx) => (
                      <For each={stage.nodes}>
                        {(node, nodeIdx) => {
                          const tour = TOUR_BY_ID[node.tourId]
                          if (!tour) return null
                          const pt = snakeNodePoint(stageIdx(), nodeIdx())
                          const completed = () => isTourCompleted(tour.id)
                          const isNext = () => !allComplete() && nextTourId() === tour.id
                          const isSelected = () => previewTour().id === tour.id
                          return (
                            <button
                              type="button"
                              class={`${styles.tourCard} ${styles.snakeNode}`}
                              classList={{
                                [styles.completed]: completed(),
                                [styles.nextUp]: isNext(),
                                [styles.selected]: isSelected(),
                              }}
                              style={{
                                left: `${(pt.x / SNAKE_VIEWBOX.width) * 100}%`,
                                top: `${pt.y}px`,
                              }}
                              onMouseEnter={() => {
                                setHoveredTourId(tour.id)
                              }}
                              onFocus={() => {
                                setHoveredTourId(tour.id)
                              }}
                              onClick={() => {
                                startTour(tour.id)
                              }}
                            >
                              <span class={styles.nodeRing} aria-hidden="true">
                                <TourNodeIcon id={tour.id} />
                                <Show when={completed()}>
                                  <span class={styles.doneCheck}>
                                    <CheckMarkIcon />
                                  </span>
                                </Show>
                              </span>
                              <span class={styles.tourLabel}>{tour.label}</span>
                              <span class={styles.tourBadge}>
                                {completed()
                                  ? 'Done'
                                  : isNext()
                                    ? 'Next up'
                                    : `${tour.steps.length} steps`}
                              </span>
                            </button>
                          )
                        }}
                      </For>
                    )}
                  </For>

                  {/* App Master crest */}
                  <div
                    class={styles.masterNode}
                    classList={{ [styles.masterLit]: allComplete() }}
                    style={{
                      left: `${(MASTER_CREST.x / SNAKE_VIEWBOX.width) * 100}%`,
                      top: `${MASTER_CREST.y}px`,
                    }}
                    data-test-id="tour-master-crest"
                  >
                    <span class={styles.masterRing} aria-hidden="true">
                      <MasterCrestIcon />
                    </span>
                    <span class={styles.masterLabel}>App Master</span>
                  </div>
                </div>

                {/* Selected tour preview bar */}
                <div class={styles.previewBar} data-test-id="tour-preview-bar">
                  <div class={styles.previewCopy}>
                    <div class={styles.previewTitleRow}>
                      <span class={styles.previewTitle}>{previewTour().label}</span>
                      <span class={styles.previewMeta}>
                        {isTourCompleted(previewTour().id)
                          ? `Done · ${previewTour().steps.length} steps`
                          : `${previewTour().steps.length} steps`}
                      </span>
                    </div>
                    <p class={styles.previewSummary}>
                      {previewMeta()?.summary ?? previewTour().steps[0]?.description}
                    </p>
                  </div>
                  <div class={styles.previewActions}>
                    <button
                      type="button"
                      class={styles.guideLinkChip}
                      onClick={() => {
                        openGuideTab(previewGuide().id)
                      }}
                    >
                      Guide: {previewGuide().title}
                    </button>
                    <button
                      type="button"
                      class={styles.primaryPill}
                      onClick={() => {
                        startTour(previewTour().id)
                      }}
                    >
                      <span>Start tour</span>
                      <ArrowRightIcon />
                    </button>
                  </div>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === 'basics'}>
            <div
              id="tour-panel-basics"
              role="tabpanel"
              aria-labelledby="tour-tab-basics"
              data-test-id="tour-basics-panel"
            >
              <p class={styles.basicsIntro}>
                Visual introductions to the financial ideas behind your numbers. Pick a guide to
                open its workspace in the app.
              </p>

              <div
                class={styles.basicsGrid}
                classList={{ [styles.basicsGridCompact]: isCompact() }}
              >
                <For each={MONEY_BASICS_GUIDES}>
                  {(guide) => {
                    const isHighlighted = () => highlightedGuideId() === guide.id
                    return (
                      <article
                        class={styles.guideCard}
                        classList={{
                          [styles.guideCardCompact]: isCompact(),
                          [styles.guideCardHighlighted]: isHighlighted(),
                        }}
                        data-test-id={`money-guide-${guide.id}`}
                      >
                        <div
                          class={styles.guideDiagram}
                          classList={{ [styles.guideDiagramCompact]: isCompact() }}
                        >
                          <MoneyBasicsDiagram id={guide.id} compact={isCompact()} />
                        </div>
                        <div class={styles.guideBody}>
                          <h3 class={styles.guideTitle}>{guide.title}</h3>
                          <p class={styles.guideSummary}>{guide.summary}</p>
                          <div class={styles.guideFooter}>
                            <span class={styles.guideTime}>{guide.readTime}</span>
                            <button
                              type="button"
                              class={styles.guideOpenBtn}
                              data-test-id={`money-guide-open-${guide.id}`}
                              onClick={() => {
                                openGuideWorkspace(guide)
                              }}
                            >
                              <span>{guide.actionLabel}</span>
                              <ArrowRightIcon />
                            </button>
                          </div>
                        </div>
                      </article>
                    )
                  }}
                </For>
              </div>
            </div>
          </Show>
        </div>

        <div class={styles.footer}>
          <span class={styles.footerNote}>
            {activeTab() === 'basics'
              ? 'New to personal finance? Start with Net Worth Explained.'
              : syncedToAccount()
                ? 'Progress syncs with your account'
                : 'Progress saved in this browser'}
          </span>

          <Show
            when={activeTab() === 'app'}
            fallback={
              <button
                type="button"
                class={styles.secondaryPillSmall}
                onClick={() => {
                  setActiveTab('app')
                }}
              >
                Switch to App Tours
              </button>
            }
          >
            <button
              type="button"
              class={styles.resetBtn}
              onClick={() => {
                resetAllTours()
                setShowTourSelection(false)
              }}
            >
              Reset All Tours
            </button>
          </Show>
        </div>
      </div>
    </div>
  )
}
