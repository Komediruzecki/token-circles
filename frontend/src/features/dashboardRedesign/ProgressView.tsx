import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { CIRCLE_NAMES } from '../../../../shared/guidance/circles'
import BadgeMedallion from '../../components/BadgeMedallion'
import { streakLabel } from '../../components/BadgeRail'
import DashboardNextStep from '../../components/guidance/DashboardNextStep'
import { TotalsOnlyNote, WidgetBoundary } from '../../components/WidgetBoundary'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { streak, unlocks } from '../../core/achievementsStore'
import { formatDate } from '../../core/api'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import DashboardCard from './DashboardCard'
import styles from './ProgressView.module.css'
import type { Accessor } from 'solid-js'
import type { CircleNumber } from '../../../../shared/guidance/circles'
import type { AchievementId } from '../../core/achievements/definitions'
import type { GuidanceView } from '../../core/guidance'

export const SEEN_BADGES_STORAGE_KEY = 'dashboard_seen_badges_v1'

const CIRCLE_ORDER: readonly CircleNumber[] = [1, 2, 3, 4, 5, 6, 7]
const STREAK_MARKS = [1, 3, 6, 12, 24, 36, 60, 120, 240] as const

function loadSeenBadges(): Set<string> | null {
  try {
    const raw = localStorage.getItem(SEEN_BADGES_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === 'string'))
    }
  } catch {
    /* ignore storage errors */
  }
  return null
}

function saveSeenBadges(ids: Iterable<string>): void {
  try {
    localStorage.setItem(SEEN_BADGES_STORAGE_KEY, JSON.stringify([...ids]))
  } catch {
    /* ignore storage errors */
  }
}

export interface ProgressViewProps {
  guidance: Accessor<GuidanceView | null>
  profile: Accessor<string | null>
}

type BadgeFilter = 'all' | 'earned' | 'remaining'

export default function ProgressView(props: ProgressViewProps) {
  const [badgeFilter, setBadgeFilter] = createSignal<BadgeFilter>('all')

  const earnedById = createMemo(() => {
    const map = new Map<AchievementId, { earnedOn: string; unlockedAt: string }>()
    for (const rec of unlocks()) {
      map.set(rec.id, { earnedOn: rec.earnedOn, unlockedAt: rec.unlockedAt })
    }
    return map
  })

  // Determine which earned badges are appearing on screen for the very first time so each wipes
  // once (clip-path circle from 84% 16%, 320 ms) and never replays on later renders.
  const newlyEarnedIds = (() => {
    if (activeIsTotalsOnly()) return new Set<AchievementId>()
    const currentEarned = unlocks().map((u) => u.id)
    const seen = loadSeenBadges()
    if (seen === null) {
      // First load with no prior record: treat already-earned badges as seen so existing history
      // does not all wipe at once.
      saveSeenBadges(currentEarned)
      return new Set<AchievementId>()
    }
    const fresh = new Set<AchievementId>()
    for (const id of currentEarned) {
      if (!seen.has(id)) fresh.add(id)
    }
    return fresh
  })()

  onMount(() => {
    if (activeIsTotalsOnly()) return
    const allIds = new Set<string>(loadSeenBadges() ?? [])
    for (const rec of unlocks()) allIds.add(rec.id)
    saveSeenBadges(allIds)
  })

  const placement = () => props.guidance()?.placement ?? null

  const currentCircleSentence = createMemo(() => {
    const p = placement()
    const who = props.profile() ? ` for ${props.profile()}` : ''
    if (!p) return `Your seven circles${who}.`
    if (p.current === null) return `All 7 circles reached${who}.`
    return `Circle ${p.current} of 7: ${CIRCLE_NAMES[p.current]}${who}.`
  })

  const currentStreak = () => streak()
  const streakUnitLabel = () => (currentStreak() === 1 ? 'month' : 'months')
  const nextStreakMark = createMemo(() => STREAK_MARKS.find((m) => m > currentStreak()) ?? null)

  const earnedCount = () => earnedById().size
  const remainingCount = () => Math.max(0, ACHIEVEMENTS.length - earnedCount())

  const reachedCirclesCount = createMemo(() => {
    const p = placement()
    if (!p) return 0
    return p.circles.filter((c) => c.reached).length
  })

  const filteredAchievements = createMemo(() => {
    const filter = badgeFilter()
    const earnedMap = earnedById()
    if (filter === 'earned') return ACHIEVEMENTS.filter((def) => earnedMap.has(def.id))
    if (filter === 'remaining') return ACHIEVEMENTS.filter((def) => !earnedMap.has(def.id))
    return ACHIEVEMENTS
  })

  const circleStatus = (num: CircleNumber): 'reached' | 'current' | 'upcoming' => {
    const p = placement()
    if (!p) return num === 1 ? 'current' : 'upcoming'
    const entry = p.circles.find((c) => c.circle === num)
    if (entry?.reached) return 'reached'
    if (p.current === num) return 'current'
    return 'upcoming'
  }

  return (
    <Show when={!activeIsTotalsOnly()} fallback={<TotalsOnlyNote id="progress" title="Progress" />}>
      <div class={styles.grid} data-test-id="dashboard-progress-view">
        <Show
          when={!activeIsReadOnly()}
          fallback={
            <Show when={props.profile()}>
              {(name) => (
                <p
                  class={`${styles.profileNote} ${styles.fullCol}`}
                  data-test-id="progress-profile-note"
                >
                  Showing progress for {name()}.
                </p>
              )}
            </Show>
          }
        >
          <WidgetBoundary id="progress-next-steps" title="Your next step" class={styles.stepsCol}>
            <div class={styles.stepsCol} data-test-id="progress-next-steps">
              <Show when={props.profile()}>
                {(name) => (
                  <p class={styles.profileNote} data-test-id="progress-profile-note">
                    Showing progress for {name()}.
                  </p>
                )}
              </Show>
              <DashboardNextStep view={props.guidance} profile={props.profile} />
            </div>
          </WidgetBoundary>
        </Show>

        <DashboardCard
          title="Streak"
          sentence={
            currentStreak() > 0
              ? nextStreakMark()
                ? `Next mark at ${nextStreakMark()} months in a row.`
                : 'Every streak mark reached.'
              : activeIsReadOnly()
                ? 'No streak yet.'
                : 'Three entries in a month starts your streak.'
          }
          headerAction={
            <a href="#progress" class={styles.ctaLink}>
              Open Progress
            </a>
          }
          testId="progress-streak-card"
          class={activeIsReadOnly() ? styles.fullCol : styles.streakCol}
        >
          <div class={styles.streakBody}>
            <div class={styles.streakTop}>
              <span class={styles.streakRing} aria-hidden="true">
                <span
                  class={styles.streakValue}
                  classList={{ [styles.streakValueWide]: currentStreak() >= 100 }}
                >
                  {currentStreak()}
                </span>
                <span class={styles.streakUnit}>{streakUnitLabel()}</span>
              </span>
              <div class={styles.streakCopy}>
                <span class={styles.streakHeading} data-test-id="progress-streak-value">
                  {streakLabel(currentStreak(), activeIsReadOnly())}
                </span>
                <p class={styles.streakSub}>
                  {currentStreak() > 0
                    ? 'Consecutive months with three or more recorded entries.'
                    : activeIsReadOnly()
                      ? 'A month counts once it holds three or more recorded entries.'
                      : 'Three entries in a month starts your streak.'}
                </p>
              </div>
            </div>
            <div class={styles.monthDots} aria-hidden="true">
              <For each={Array.from({ length: 12 }, (_, i) => i)}>
                {(i) => (
                  <span
                    class={styles.monthDot}
                    classList={{ [styles.monthDotLit]: i < Math.min(12, currentStreak()) }}
                  />
                )}
              </For>
            </div>
            <Show when={!activeIsReadOnly() || currentStreak() > 0}>
              <div class={styles.streakFooter}>
                <Show when={nextStreakMark()}>
                  {(mark) => (
                    <p class={styles.streakNote}>
                      <strong>Next mark:</strong> {mark()} months ({mark() - currentStreak()}{' '}
                      {mark() - currentStreak() === 1 ? 'month' : 'months'} to go).
                    </p>
                  )}
                </Show>
                <Show when={!activeIsReadOnly()}>
                  <p class={styles.streakNote}>Nothing expires if you miss a month.</p>
                </Show>
              </div>
            </Show>
          </div>
        </DashboardCard>

        <DashboardCard
          title="Seven circles"
          sentence={currentCircleSentence()}
          headerAction={
            <span class={styles.circlesMeta} data-test-id="progress-circles-summary">
              {reachedCirclesCount()} of 7 reached
            </span>
          }
          testId="progress-circles-card"
          class={styles.fullCol}
        >
          <div class={styles.circlesRow}>
            <For each={CIRCLE_ORDER}>
              {(num) => {
                const status = () => circleStatus(num)
                return (
                  <div
                    class={styles.circleItem}
                    classList={{ [styles.circleCurrent]: status() === 'current' }}
                    aria-current={status() === 'current' ? 'step' : undefined}
                    data-test-id={`progress-circle-${num}`}
                  >
                    <span
                      class={styles.circleRing}
                      classList={{
                        [styles.circleRingReached]: status() === 'reached',
                        [styles.circleRingCurrent]: status() === 'current',
                      }}
                    >
                      {status() === 'reached' ? (
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                          <path
                            d="M5 13l4 4L19 7"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2.2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </svg>
                      ) : (
                        num
                      )}
                    </span>
                    <span class={styles.circleName}>{CIRCLE_NAMES[num]}</span>
                    <span class={styles.circleState}>
                      {status() === 'reached'
                        ? 'Reached'
                        : status() === 'current'
                          ? 'Current'
                          : 'Ahead'}
                    </span>
                  </div>
                )
              }}
            </For>
          </div>
        </DashboardCard>

        <DashboardCard
          title="Badges"
          sentence={`Earned ${earnedCount()} of ${ACHIEVEMENTS.length}. Each badge names its rule and the date earned.`}
          headerAction={
            <div class={styles.badgeFilters} role="group" aria-label="Filter badges">
              <button
                type="button"
                class={styles.filterBtn}
                classList={{ [styles.filterBtnActive]: badgeFilter() === 'all' }}
                aria-pressed={badgeFilter() === 'all'}
                data-test-id="progress-badges-filter-all"
                onClick={() => {
                  setBadgeFilter('all')
                }}
              >
                All ({ACHIEVEMENTS.length})
              </button>
              <button
                type="button"
                class={styles.filterBtn}
                classList={{ [styles.filterBtnActive]: badgeFilter() === 'earned' }}
                aria-pressed={badgeFilter() === 'earned'}
                data-test-id="progress-badges-filter-earned"
                onClick={() => {
                  setBadgeFilter('earned')
                }}
              >
                Earned ({earnedCount()})
              </button>
              <button
                type="button"
                class={styles.filterBtn}
                classList={{ [styles.filterBtnActive]: badgeFilter() === 'remaining' }}
                aria-pressed={badgeFilter() === 'remaining'}
                data-test-id="progress-badges-filter-remaining"
                onClick={() => {
                  setBadgeFilter('remaining')
                }}
              >
                Remaining ({remainingCount()})
              </button>
            </div>
          }
          testId="progress-badges-card"
          class={styles.fullCol}
        >
          <div class={styles.badgeGrid} data-test-id="progress-badges-grid">
            <For each={filteredAchievements()}>
              {(def) => {
                const earned = () => earnedById().get(def.id)
                const isWiping = () => Boolean(earned()) && newlyEarnedIds.has(def.id)
                return (
                  <div
                    class={styles.badgeTile}
                    classList={{ [styles.badgeTileDim]: !earned() }}
                    data-test-id={`progress-badge-${def.id}`}
                    data-earned={earned() ? 'true' : 'false'}
                    data-badge-wipe={isWiping() ? 'true' : undefined}
                  >
                    <div class={styles.medalSlot}>
                      <Show
                        when={isWiping()}
                        fallback={
                          <BadgeMedallion
                            id={def.id}
                            band={def.band}
                            size={48}
                            lit={Boolean(earned())}
                            interactive={Boolean(earned())}
                            label={`${def.name}: ${def.rule}`}
                          />
                        }
                      >
                        <BadgeMedallion
                          id={def.id}
                          band={def.band}
                          size={48}
                          lit={false}
                          label={`${def.name}: ${def.rule}`}
                        />
                        <div class={styles.medalWipeOverlay} aria-hidden="true">
                          <BadgeMedallion
                            id={def.id}
                            band={def.band}
                            size={48}
                            lit={true}
                            interactive
                            label={`${def.name}: ${def.rule}`}
                          />
                        </div>
                      </Show>
                    </div>
                    <span class={styles.badgeTitle}>{def.name}</span>
                    <span class={styles.badgeRule}>{def.rule}</span>
                    <Show when={earned()}>
                      {(rec) => (
                        <span
                          class={styles.badgeDate}
                          classList={{ [styles.badgeDateWipe]: isWiping() }}
                        >
                          {formatDate(rec().earnedOn)}
                        </span>
                      )}
                    </Show>
                  </div>
                )
              }}
            </For>
          </div>
        </DashboardCard>
      </div>
    </Show>
  )
}
