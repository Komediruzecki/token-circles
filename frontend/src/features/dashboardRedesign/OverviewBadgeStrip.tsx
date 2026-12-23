import { createMemo, For, Match, onCleanup, Show, Switch } from 'solid-js'
import BadgeMedallion from '../../components/BadgeMedallion'
import { streakLabel } from '../../components/BadgeRail'
import { FigureBar, FigureDash, FigureDisc } from '../../components/Figure'
import { achievementById, ACHIEVEMENTS } from '../../core/achievements/definitions'
import { badgesRead, evaluationFailure, streak, unlocks } from '../../core/achievementsStore'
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
  /** The streak and the badges wait for their evaluation; a count is left out until then. */
  const known = () => badgesRead() === 'ready'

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
        aria-label={
          known()
            ? `${streakLabel(currentStreak(), activeIsReadOnly())}. Open Progress`
            : 'Open Progress'
        }
        title={known() ? streakLabel(currentStreak(), activeIsReadOnly()) : undefined}
        onClick={() => {
          props.onOpenProgress()
        }}
      >
        {/* Until the streak is worked out the circle is a skeleton of itself: no "0 months". */}
        <Switch fallback={<FigureDisc size={58} />}>
          <Match when={known()}>
            <span
              class={styles.streakCount}
              classList={{ [styles.streakCountWide]: currentStreak() >= 100 }}
            >
              {currentStreak()}
            </span>
            <span class={styles.streakUnit} aria-hidden="true">
              {unitLabel()}
            </span>
          </Match>
          <Match when={badgesRead() === 'failed'}>
            <span class={styles.streakCount}>
              <FigureDash />
            </span>
          </Match>
        </Switch>
      </button>

      <span class={styles.divider} aria-hidden="true" />

      <Show
        when={recentBadges().length > 0}
        fallback={
          <Switch
            fallback={
              <div class={styles.shelf} data-test-id="badge-rail-waiting" aria-hidden="true">
                <For each={[0, 1, 2, 3]}>
                  {() => (
                    <span class={styles.badgeSlot}>
                      <FigureDisc size={48} />
                      <FigureBar chars={8} />
                      <FigureBar chars={6} />
                    </span>
                  )}
                </For>
              </div>
            }
          >
            {/* The empty sentence only once an evaluation says there are none. */}
            <Match when={known()}>
              <span class={styles.emptyText} data-test-id="badge-rail-empty">
                {activeIsReadOnly()
                  ? 'No badges earned yet.'
                  : 'Your first badge lands after three entries in a month.'}
              </span>
            </Match>
            <Match when={badgesRead() === 'failed'}>
              <span class={styles.emptyText} data-test-id="badge-rail-failed">
                {evaluationFailure()}
              </span>
            </Match>
          </Switch>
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
        aria-label={
          known()
            ? `See all badges (${earnedSorted().length} of ${ACHIEVEMENTS.length})`
            : 'See all badges'
        }
        onClick={() => {
          props.onOpenProgress()
        }}
      >
        <span>
          See all
          {known() ? ` (${earnedSorted().length}/${ACHIEVEMENTS.length})` : ''}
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
