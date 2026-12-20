import { createMemo, For, onCleanup, Show } from 'solid-js'
import BadgeMedallion from '../../components/BadgeMedallion'
import { streakLabel } from '../../components/BadgeRail'
import { achievementById, ACHIEVEMENTS } from '../../core/achievements/definitions'
import { streak, unlocks } from '../../core/achievementsStore'
import { formatDate } from '../../core/api'
import { activeIsReadOnly } from '../../core/profileAccess'
import { scrollHorizontallyOnWheel } from '../../utils/horizontalWheel'
import styles from './OverviewBadgeStrip.module.css'

export interface OverviewBadgeStripProps {
  onOpenProgress: () => void
  class?: string
}

const MAX_RECENT_BADGES = 12

/**
 * Compact Overview footer strip for streak and recent badges:
 * - Left: 62 px circular streak token showing month count, opening Progress on click.
 * - Middle: up to 12 newest earned badges (sorted by earnedOn, then unlockedAt) at 48 px with
 *   native interactive 3D pointer tilt, orbiting satellites, and band-coloured glow on hover.
 * - Right: integrated See all pill with earned/total count opening Progress.
 */
export default function OverviewBadgeStrip(props: OverviewBadgeStripProps) {
  const earnedSorted = createMemo(() =>
    [...unlocks()].sort(
      (a, b) => b.earnedOn.localeCompare(a.earnedOn) || b.unlockedAt.localeCompare(a.unlockedAt)
    )
  )
  const recentBadges = createMemo(() => earnedSorted().slice(0, MAX_RECENT_BADGES))
  const currentStreak = () => streak()
  const unitLabel = () => (currentStreak() === 1 ? 'month' : 'months')

  return (
    <section
      class={`${styles.strip} ${props.class ?? ''}`}
      data-test-id="badge-rail"
      aria-label="Badges and streak"
    >
      <button
        type="button"
        class={styles.streakCircle}
        data-test-id="badge-streak-circle"
        aria-label={`${streakLabel(currentStreak(), activeIsReadOnly())}. Open Progress`}
        title={streakLabel(currentStreak(), activeIsReadOnly())}
        onClick={() => {
          props.onOpenProgress()
        }}
      >
        <span
          class={styles.streakCount}
          classList={{ [styles.streakCountWide]: currentStreak() >= 100 }}
        >
          {currentStreak()}
        </span>
        <span class={styles.streakUnit} aria-hidden="true">
          {unitLabel()}
        </span>
      </button>

      <span class={styles.divider} aria-hidden="true" />

      <Show
        when={recentBadges().length > 0}
        fallback={
          <span class={styles.emptyText} data-test-id="badge-rail-empty">
            {activeIsReadOnly()
              ? 'No badges earned yet.'
              : 'Your first badge lands after three entries in a month.'}
          </span>
        }
      >
        <div
          class={styles.shelf}
          data-test-id="badge-rail-shelf"
          ref={(el) => {
            onCleanup(scrollHorizontallyOnWheel(el))
          }}
        >
          <For each={recentBadges()}>
            {(rec) => {
              const def = achievementById(rec.id)
              const earnedDate = () => formatDate(rec.earnedOn.slice(0, 7), 'month')
              return (
                <button
                  type="button"
                  class={styles.badgeBtn}
                  data-test-id={`overview-badge-${def.id}`}
                  title={`${def.name} · ${earnedDate()}`}
                  onClick={() => {
                    props.onOpenProgress()
                  }}
                >
                  <BadgeMedallion
                    id={def.id}
                    band={def.band}
                    size={48}
                    interactive
                    label={`${def.name}: ${def.rule}`}
                  />
                  <span class={styles.badgeLabel}>{def.name}</span>
                  <span class={styles.badgeDate}>{earnedDate()}</span>
                </button>
              )
            }}
          </For>
        </div>
      </Show>

      <button
        type="button"
        class={styles.seeAllBtn}
        data-test-id="badges-see-all"
        aria-label={`See all badges (${earnedSorted().length} of ${ACHIEVEMENTS.length})`}
        onClick={() => {
          props.onOpenProgress()
        }}
      >
        <span>
          See all ({earnedSorted().length}/{ACHIEVEMENTS.length})
        </span>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path
            d="M9 6l6 6-6 6"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </section>
  )
}
