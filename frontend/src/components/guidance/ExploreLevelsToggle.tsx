/**
 * Dev-only Settings toggle inside About this space for previewing all seven circles and their
 * questions on Progress without persisting any changes.
 */
import { createUniqueId, Show } from 'solid-js'
import {
  exploreAllLevels,
  exploreLevelsAvailable,
  setExploreAllLevels,
} from '../../core/guidanceExplore'
import { activeIsReadOnly } from '../../core/profileAccess'
import styles from './ExploreLevels.module.css'
import type { JSX } from 'solid-js'

export function ExploreLevelsToggle(): JSX.Element {
  if (import.meta.env.MODE === 'production') return null
  const id = createUniqueId()
  const titleId = `${id}-title`
  const hintId = `${id}-hint`

  return (
    <Show when={exploreLevelsAvailable() && !activeIsReadOnly()}>
      <div class={styles.settingsCard} data-test-id="explore-all-levels-card">
        <div class={styles.settingsRow}>
          <div class={styles.settingsCopy}>
            <div class={styles.settingsHead}>
              <span class={styles.badge}>Dev only</span>
              <span class={styles.settingsTitle} id={titleId}>
                Explore all levels (preview)
              </span>
            </div>
            <p class={styles.settingsHint} id={hintId}>
              Preview every circle's questions, checks, and benchmark cards on Progress without
              saving changes to your data.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={exploreAllLevels()}
            aria-labelledby={titleId}
            aria-describedby={hintId}
            data-test-id="explore-all-levels-toggle"
            class={styles.switchBtn}
            classList={{ [styles.switchOn]: exploreAllLevels() }}
            onClick={() => {
              setExploreAllLevels(!exploreAllLevels())
            }}
          >
            <span class={styles.switchPill} aria-hidden="true">
              <span class={styles.switchKnob} />
            </span>
          </button>
        </div>
        <Show when={exploreAllLevels()}>
          <div class={styles.settingsFoot}>
            <p class={styles.settingsStatus}>
              Preview mode is active on Progress. Your saved answers stay unchanged.
            </p>
            <a href="#progress" class={styles.openLink} data-test-id="explore-all-levels-open">
              Open Progress
            </a>
          </div>
        </Show>
      </div>
    </Show>
  )
}
