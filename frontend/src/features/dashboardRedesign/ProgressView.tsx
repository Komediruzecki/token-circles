import { createMemo, createSignal, For, on, Show } from 'solid-js'
import { CIRCLE_NAMES } from '../../../../shared/guidance/circles'
import BadgeMedallion from '../../components/BadgeMedallion'
import { streakLabel } from '../../components/BadgeRail'
import DashboardNextStep from '../../components/guidance/DashboardNextStep'
import { TotalsOnlyNote, WidgetBoundary } from '../../components/WidgetBoundary'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import {
  evaluationFailure,
  refreshAchievements,
  snapshot,
  streak,
  unlocks,
} from '../../core/achievementsStore'
import { formatDate } from '../../core/api'
import { GUIDANCE } from '../../core/guidance.messages'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import { slots, withSlots } from '../../core/richText'
import { DASHBOARD } from './dashboard.messages'
import DashboardCard from './DashboardCard'
import { PROGRESS_VIEW } from './progressView.messages'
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

  /**
   * The three cards are read from one evaluation: until it is here none of them has a figure to
   * show, and when it failed they say why. "0 of 7 reached" is a figure, and it was a wrong one.
   */
  const evaluated = createMemo(() => snapshot() !== null)
  const failure = () => evaluationFailure() ?? undefined
  const waits = () => !evaluated() && failure() === undefined
  const circlesWait = () => failure() === undefined && props.guidance() === null
  const again = () => {
    refreshAchievements().catch(() => undefined)
  }

  /**
   * The earned badges on screen for the very first time: each wipes in once (clip-path circle from
   * 84% 16%, 320 ms) and never again. Settled when the evaluation is here, once a visit: before it
   * no badge is known, and all of them would have counted as new the next time.
   */
  const newlyEarned = createMemo(
    on(evaluated, (here) => {
      const fresh = new Set<AchievementId>()
      if (!here || activeIsTotalsOnly()) return fresh
      const earned = unlocks().map((u) => u.id)
      const seen = loadSeenBadges()
      // No record yet: what is earned already counts as seen, so a whole history does not wipe in
      // at once.
      if (seen !== null) for (const id of earned) if (!seen.has(id)) fresh.add(id)
      saveSeenBadges(new Set([...(seen ?? []), ...earned]))
      return fresh
    })
  )

  const placement = () => props.guidance()?.placement ?? null

  const currentCircleSentence = createMemo(() => {
    const p = placement()
    const name = props.profile()
    if (!p) return name ? PROGRESS_VIEW.yoursFor({ name }) : PROGRESS_VIEW.yours
    if (p.current === null) {
      return name ? PROGRESS_VIEW.allReachedFor({ name }) : PROGRESS_VIEW.allReached
    }
    const at = { n: p.current, circle: CIRCLE_NAMES[p.current] }
    return name ? PROGRESS_VIEW.atFor({ ...at, name }) : PROGRESS_VIEW.at(at)
  })

  const currentStreak = () => streak()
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
    <Show
      when={!activeIsTotalsOnly()}
      fallback={<TotalsOnlyNote id="progress" title={DASHBOARD.progress} />}
    >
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
                  {PROGRESS_VIEW.showingFor({ name: name() })}
                </p>
              )}
            </Show>
          }
        >
          <WidgetBoundary
            id="progress-next-steps"
            title={GUIDANCE.nextStep}
            class={styles.stepsCol}
          >
            <div class={styles.stepsCol} data-test-id="progress-next-steps">
              <Show when={props.profile()}>
                {(name) => (
                  <p class={styles.profileNote} data-test-id="progress-profile-note">
                    {PROGRESS_VIEW.showingFor({ name: name() })}
                  </p>
                )}
              </Show>
              <DashboardNextStep view={props.guidance} profile={props.profile} />
            </div>
          </WidgetBoundary>
        </Show>

        <DashboardCard
          title={PROGRESS_VIEW.streak}
          sentence={currentStreak() > 0 && !nextStreakMark() ? PROGRESS_VIEW.everyMark : undefined}
          loading={waits()}
          error={failure()}
          onRetry={again}
          info={activeIsReadOnly() ? PROGRESS_VIEW.counts : PROGRESS_VIEW.countsYours}
          infoTestId="progress-streak-info"
          headerAction={
            <a href="#progress" class={styles.ctaLink}>
              {PROGRESS_VIEW.open}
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
                <span class={styles.streakUnit}>{PROGRESS_VIEW.months(currentStreak())}</span>
              </span>
              <div class={styles.streakCopy}>
                <span class={styles.streakHeading} data-test-id="progress-streak-value">
                  {streakLabel(currentStreak(), activeIsReadOnly())}
                </span>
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
            <Show when={(!activeIsReadOnly() || currentStreak() > 0) && nextStreakMark()}>
              {(mark) => (
                <div class={styles.streakFooter}>
                  <p class={styles.streakNote}>
                    {withSlots(
                      PROGRESS_VIEW.nextMark(mark(), {
                        ...slots('label'),
                        toGo: PROGRESS_VIEW.toGo(mark() - currentStreak()),
                      }),
                      { label: () => <strong>{PROGRESS_VIEW.nextMarkLabel}</strong> }
                    )}
                  </p>
                </div>
              )}
            </Show>
          </div>
        </DashboardCard>

        <DashboardCard
          title={PROGRESS_VIEW.circles}
          sentence={currentCircleSentence()}
          headerAction={
            <Show when={placement()}>
              <span class={styles.circlesMeta} data-test-id="progress-circles-summary">
                {PROGRESS_VIEW.reached({ n: reachedCirclesCount() })}
              </span>
            </Show>
          }
          loading={circlesWait()}
          error={failure()}
          onRetry={again}
          testId="progress-circles-card"
          class={`${styles.fullCol} ${styles.circlesCard}`}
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
                    <span class={styles.circleState}>{PROGRESS_VIEW.circle(status())}</span>
                  </div>
                )
              }}
            </For>
          </div>
        </DashboardCard>

        <DashboardCard
          title={PROGRESS_VIEW.badges}
          sentence={
            evaluated()
              ? PROGRESS_VIEW.badgesEarned({ n: earnedCount(), all: ACHIEVEMENTS.length })
              : undefined
          }
          loading={waits()}
          error={failure()}
          onRetry={again}
          headerAction={
            <Show when={evaluated()}>
              <div class={styles.badgeFilters} role="group" aria-label={PROGRESS_VIEW.filter}>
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
                  {PROGRESS_VIEW.all({ n: ACHIEVEMENTS.length })}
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
                  {PROGRESS_VIEW.earned({ n: earnedCount() })}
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
                  {PROGRESS_VIEW.remaining({ n: remainingCount() })}
                </button>
              </div>
            </Show>
          }
          testId="progress-badges-card"
          class={styles.fullCol}
        >
          <div class={styles.badgeGrid} data-test-id="progress-badges-grid">
            <For each={filteredAchievements()}>
              {(def) => {
                const earned = () => earnedById().get(def.id)
                const isWiping = () => Boolean(earned()) && newlyEarned().has(def.id)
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
                            size={48}
                            lit={Boolean(earned())}
                            interactive={Boolean(earned())}
                            label={`${def.name}: ${def.rule}`}
                          />
                        }
                      >
                        <BadgeMedallion
                          id={def.id}
                          size={48}
                          lit={false}
                          label={`${def.name}: ${def.rule}`}
                        />
                        <div class={styles.medalWipeOverlay} aria-hidden="true">
                          <BadgeMedallion
                            id={def.id}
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
