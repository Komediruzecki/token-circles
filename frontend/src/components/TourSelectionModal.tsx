/**
 * TourSelectionModal — Lets users choose which spotlight tour to take
 */
import { createMemo, For, onMount } from 'solid-js'
import { startOnboarding } from '../core/onboardingStore'
import {
  getCompletedCount,
  getTotalTourCount,
  isTourCompleted,
  loadAccountTours,
  resetAllTours,
  setShowTourSelection,
  SPOTLIGHT_TOURS,
  startFullTour,
  startTour,
} from '../core/spotlightStore'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import styles from './TourSelectionModal.module.css'

export default function TourSelectionModal() {
  useSheetViewport(() => true)
  const completedCount = createMemo(() => getCompletedCount())
  const totalCount = createMemo(() => getTotalTourCount())
  // Signed in, the tours finished are the account's: the badges fill in as its list arrives.
  onMount(() => void loadAccountTours())

  return (
    <div class={styles.overlay} onClick={() => setShowTourSelection(false)}>
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: () => setShowTourSelection(false) })
        }}
        class={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-selection-title"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.header}>
          <div>
            <h2 id="tour-selection-title">Tours</h2>
            <p>
              {completedCount()}/{totalCount()} tours completed
            </p>
          </div>
          <button
            type="button"
            class={styles.closeBtn}
            aria-label="Close"
            onClick={() => {
              setShowTourSelection(false)
            }}
          >
            <svg
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div class={styles.body}>
          {/* Setup wizard relaunch */}
          <button
            class={styles.fullTourBtn}
            data-test-id="tour-open-onboarding"
            onClick={() => {
              setShowTourSelection(false)
              startOnboarding()
            }}
          >
            <svg
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="2.6" />
              <circle cx="19" cy="6" r="1.3" fill="currentColor" stroke="none" />
            </svg>
            Run setup again (your space, an account, a statement)
          </button>

          {/* Full Tour */}
          <button class={styles.fullTourBtn} onClick={startFullTour}>
            <svg
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.86L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
            </svg>
            Take Full Tour (All {totalCount()} pages)
          </button>

          {/* Individual Tours */}
          <div class={styles.tourGrid}>
            <For each={SPOTLIGHT_TOURS}>
              {(tour) => {
                const completed = () => isTourCompleted(tour.id)
                return (
                  <button
                    class={styles.tourCard}
                    classList={{ [styles.completed]: completed() }}
                    onClick={() => {
                      startTour(tour.id)
                    }}
                  >
                    <span class={styles.tourLabel}>{tour.label}</span>
                    <span class={styles.tourBadge}>
                      {completed() ? 'Done' : `${tour.steps.length} steps`}
                    </span>
                  </button>
                )
              }}
            </For>
          </div>
        </div>

        <div class={styles.footer}>
          <button
            class={styles.resetBtn}
            onClick={() => {
              resetAllTours()
              setShowTourSelection(false)
            }}
          >
            Reset All Tours
          </button>
        </div>
      </div>
    </div>
  )
}
