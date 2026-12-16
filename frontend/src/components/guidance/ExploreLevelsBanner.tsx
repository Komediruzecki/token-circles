/**
 * Dev-only banner displayed at the top of Progress while Explore all levels preview mode is active.
 */
import { For } from 'solid-js'
import {
  EXPLORE_REGIONS,
  exploreRegion,
  resetExplorePreview,
  setExploreAllLevels,
  setExploreRegion,
} from '../../core/guidanceExplore'
import styles from './ExploreLevels.module.css'
import type { JSX } from 'solid-js'

export function ExploreLevelsBanner(): JSX.Element {
  if (import.meta.env.MODE === 'production') return null

  return (
    <section
      class={styles.banner}
      aria-label="Dev preview controls"
      data-test-id="explore-levels-banner"
    >
      <div class={styles.bannerTop}>
        <span class={styles.badge}>Dev only</span>
        <p class={styles.bannerCopy}>
          Dev preview: exploring all 7 circles. Answers here are temporary and are not saved.
        </p>
      </div>
      <div class={styles.bannerControls}>
        <div class={styles.regionGroup} role="group" aria-label="Preview region">
          <span class={styles.regionLabel}>Region</span>
          <For each={EXPLORE_REGIONS}>
            {(option) => (
              <button
                type="button"
                class={styles.regionBtn}
                classList={{ [styles.regionBtnActive]: exploreRegion() === option.value }}
                aria-pressed={exploreRegion() === option.value}
                data-test-id={`explore-region-${option.value}`}
                onClick={() => {
                  setExploreRegion(option.value)
                }}
              >
                {option.label}
              </button>
            )}
          </For>
        </div>
        <div class={styles.actions}>
          <button
            type="button"
            class={styles.actionBtn}
            data-test-id="explore-levels-reset"
            onClick={() => {
              resetExplorePreview()
            }}
          >
            Reset
          </button>
          <button
            type="button"
            class={styles.exitBtn}
            data-test-id="explore-levels-exit"
            onClick={() => {
              setExploreAllLevels(false)
            }}
          >
            Exit preview
          </button>
        </div>
      </div>
    </section>
  )
}
