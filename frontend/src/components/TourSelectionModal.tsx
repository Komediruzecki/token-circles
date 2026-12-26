/**
 * Tours: the guided tours of the app's pages on one path, and the money basics beside them.
 *
 * A circle on the path is a choice. The foot says what that tour shows and holds the dialog's one filled
 * button, which starts it; the first tour not taken yet is chosen when the dialog opens. The whole round
 * is the word beside it. What is done once in a while (setup again, starting over) is in the three dots.
 *
 * The path is tours/TourPath.tsx, the guides tours/MoneyBasics.tsx, and the words tours/tours.messages.ts.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { accountStateOwner, isServerAccount } from '../core/accountState'
import { showConfirm } from '../core/confirmStore'
import { startOnboarding } from '../core/onboardingStore'
import {
  getCompletedCount,
  getTotalTourCount,
  isTourCompleted,
  loadAccountTours,
  loadCompletedTours,
  resetAllTours,
  setShowTourSelection,
  setTourModalRequest,
  SPOTLIGHT_TOURS,
  startFullTour,
  startTour,
  tourModalRequest,
} from '../core/spotlightStore'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { pressBeside } from '../utils/pressBeside'
import { menuIcon } from './menuIcon'
import SheetMenu from './SheetMenu'
import MoneyBasics from './tours/MoneyBasics'
import TourPath from './tours/TourPath'
import { guideOfTour, moneyGuideById, nextRecommendedTourId } from './tours/tourPathData'
import { TOURS } from './tours/tours.messages'
import styles from './TourSelectionModal.module.css'
import type { SpotlightTour } from '../core/spotlightStore'
import type { MoneyBasicsGuide, MoneyGuideId, TourId } from './tours/tourPathData'

type ModalTab = 'app' | 'basics'

const TOUR_BY_ID: Readonly<Record<string, SpotlightTour>> = Object.fromEntries(
  SPOTLIGHT_TOURS.map((t) => [t.id, t])
)
const tourOf = (id: TourId) => {
  const tour = TOUR_BY_ID[id]!
  return { label: tour.label, steps: tour.steps.length }
}

const SETUP_ICON = menuIcon(<path d="M4 6h10M4 12h7M4 18h6M14 16.5l2.5 2.5 4.5-5" />)
const OVER_ICON = menuIcon(<path d="M4 12a8 8 0 1 0 2.4-5.7M4 3.5V8h4.5" />)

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
  const [markedGuide, setMarkedGuide] = createSignal<MoneyGuideId | null>(null)
  const [reading, setReading] = createSignal(false)
  /** The tour a person has chosen; until they do, the next one is. */
  const [picked, setPicked] = createSignal<TourId | null>(null)

  let body: HTMLDivElement | undefined
  let appTab: HTMLButtonElement | undefined
  let basicsTab: HTMLButtonElement | undefined

  createEffect(() => {
    const req = tourModalRequest()
    if (!req) return
    setActiveTab(req.tab)
    if (req.guideId) setMarkedGuide(req.guideId)
    setReading(req.openDetail === true && req.guideId === 'seven-circles')
    setTourModalRequest(null)
  })

  const completed = createMemo(() => loadCompletedTours())
  const completedCount = createMemo(() => getCompletedCount())
  const allComplete = createMemo(() => completedCount() >= getTotalTourCount())
  const next = createMemo(() => nextRecommendedTourId(completed()))
  const chosen = () => picked() ?? next()
  const guideId = () => guideOfTour(chosen())

  // Signed in, the tours finished are the account's: the badges fill in as its list arrives.
  onMount(() => void loadAccountTours())

  /** What is shown next begins at its top. */
  createEffect(
    on([activeTab, reading], () => {
      if (body) body.scrollTop = 0
    })
  )

  // On a phone the path is longer than the screen: it opens where the next tour is.
  createEffect(() => {
    if (activeTab() !== 'app' || picked() !== null) return
    const stop = body?.querySelector<HTMLElement>(`input[value="${next()}"]`)
    if (!body || !stop) return
    const [room, at] = [body.getBoundingClientRect(), stop.getBoundingClientRect()]
    body.scrollTop += at.top - room.top - (room.height - at.height) / 2
  })

  const closeModal = () => {
    setReading(false)
    setTourModalRequest(null)
    setShowTourSelection(false)
  }

  const start = () => {
    startTour(chosen())
  }

  const showTab = (tab: ModalTab) => {
    setMarkedGuide(null)
    setReading(false)
    setActiveTab(tab)
  }

  const handleTabKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    const tab: ModalTab =
      e.key === 'Home'
        ? 'app'
        : e.key === 'End'
          ? 'basics'
          : activeTab() === 'app'
            ? 'basics'
            : 'app'
    showTab(tab)
    ;(tab === 'app' ? appTab : basicsTab)?.focus()
  }

  const showGuide = (id: MoneyGuideId) => {
    showTab('basics')
    setMarkedGuide(id)
  }

  const openPageOf = (guide: MoneyBasicsGuide) => {
    closeModal()
    window.location.hash = guide.page
  }

  const startOver = async () => {
    const sure = await showConfirm(
      isServerAccount(accountStateOwner()) ? TOURS.resetOnAccount : TOURS.resetHere,
      { title: TOURS.resetSure, confirmText: TOURS.resetAll, danger: true }
    )
    if (!sure) return
    resetAllTours()
    setPicked(null)
  }

  const tools = () => [
    {
      label: TOURS.runSetup,
      icon: SETUP_ICON,
      testId: 'tour-open-onboarding',
      onSelect: () => {
        setShowTourSelection(false)
        startOnboarding()
      },
    },
    ...(completedCount() > 0
      ? [
          {
            label: TOURS.resetAll,
            icon: OVER_ICON,
            danger: true,
            testId: 'tour-reset-all',
            onSelect: () => void startOver(),
          },
        ]
      : []),
  ]

  const Tabs = () => (
    <div class={styles.tabs} role="tablist" aria-label={TOURS.tabs} onKeyDown={handleTabKeyDown}>
      <button
        ref={appTab}
        id="tour-tab-app"
        type="button"
        role="tab"
        class={styles.tab}
        classList={{ [styles.tabActive]: activeTab() === 'app' }}
        aria-selected={activeTab() === 'app'}
        aria-controls="tour-panel-app"
        tabIndex={activeTab() === 'app' ? 0 : -1}
        data-test-id="tour-tab-app"
        onClick={() => {
          showTab('app')
        }}
      >
        {TOURS.appTours}
      </button>
      <button
        ref={basicsTab}
        id="tour-tab-basics"
        type="button"
        role="tab"
        class={styles.tab}
        classList={{ [styles.tabActive]: activeTab() === 'basics' }}
        aria-selected={activeTab() === 'basics'}
        aria-controls="tour-panel-basics"
        tabIndex={activeTab() === 'basics' ? 0 : -1}
        data-test-id="tour-tab-basics"
        onClick={() => {
          showTab('basics')
        }}
      >
        {TOURS.moneyBasics}
      </button>
    </div>
  )

  return (
    <div
      class={styles.overlay}
      {...pressBeside(() => {
        closeModal()
      })}
    >
      <div
        ref={(el) => {
          dialogFocus(el, {
            onEscape: closeModal,
            first: () => el.querySelector<HTMLElement>('input:checked'),
          })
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
        <div class={styles.header}>
          <h2 id="tour-selection-title" class={styles.title}>
            {TOURS.title}
          </h2>
          <Show when={!isCompact()}>
            <Tabs />
          </Show>
          <span class={styles.done}>
            <Show when={activeTab() === 'app'}>
              {TOURS.done({ n: completedCount(), all: getTotalTourCount() })}
            </Show>
          </span>
          <SheetMenu label={TOURS.more} testId="tours-more" items={tools()} />
          <button
            type="button"
            class={styles.closeBtn}
            aria-label={WORDS.close}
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

        <Show when={isCompact()}>
          <div class={styles.tabsRow}>
            <Tabs />
          </div>
        </Show>

        <div ref={body} class={styles.body}>
          <Show when={activeTab() === 'app'}>
            <div id="tour-panel-app" role="tabpanel" aria-labelledby="tour-tab-app">
              <TourPath
                compact={isCompact()}
                tour={tourOf}
                done={isTourCompleted}
                next={allComplete() ? null : next()}
                chosen={chosen()}
                onChoose={setPicked}
                onStart={start}
              />
            </div>
          </Show>
          <Show when={activeTab() === 'basics'}>
            <div
              id="tour-panel-basics"
              role="tabpanel"
              aria-labelledby="tour-tab-basics"
              data-test-id="tour-basics-panel"
            >
              <MoneyBasics
                compact={isCompact()}
                marked={markedGuide()}
                reading={reading()}
                onRead={() => {
                  setMarkedGuide(null)
                  setReading(true)
                }}
                onBack={() => {
                  setReading(false)
                }}
                onOpen={openPageOf}
              />
            </div>
          </Show>
        </div>

        <Show when={activeTab() === 'app'}>
          <div class={styles.foot}>
            <div id="tour-chosen" class={styles.chosen} data-test-id="tour-preview-bar">
              <p class={styles.name}>
                <span class={styles.label}>{tourOf(chosen()).label}</span>
                <span class={styles.steps}>{TOURS.steps(tourOf(chosen()).steps)}</span>
              </p>
              <p class={styles.about}>{TOURS.about(chosen())}</p>
            </div>
            <button
              type="button"
              class={styles.guide}
              data-test-id="tour-guide-link"
              onClick={() => {
                showGuide(guideId())
              }}
            >
              {TOURS.guideOf({ guide: TOURS.guideTitle(guideId()) })}
            </button>
            <div class={styles.actions}>
              <button
                type="button"
                class={styles.word}
                data-test-id="tour-full-btn"
                onClick={startFullTour}
              >
                {TOURS.full}
              </button>
              <button
                type="button"
                class={styles.start}
                aria-describedby="tour-chosen"
                data-test-id="tour-continue-btn"
                onClick={start}
              >
                {TOURS.start}
              </button>
            </div>
          </div>
        </Show>
        <Show when={activeTab() === 'basics' && reading()}>
          <div class={styles.foot}>
            <div class={styles.actions}>
              <button
                type="button"
                class={styles.word}
                data-test-id="money-guide-detail-start-tour"
                onClick={() => {
                  startTour('progress')
                }}
              >
                {TOURS.progressTour}
              </button>
              <button
                type="button"
                class={styles.start}
                data-test-id="money-guide-detail-open-progress"
                onClick={() => {
                  openPageOf(moneyGuideById('seven-circles'))
                }}
              >
                {TOURS.guideOpens('seven-circles')}
              </button>
            </div>
          </div>
        </Show>
      </div>
    </div>
  )
}
