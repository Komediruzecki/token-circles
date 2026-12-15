/**
 * The everyday touchpoint: the badges this profile has earned, newest first, scrolling
 * sideways, with a way through to the Progress page. Before the first badge it says what will
 * appear rather than showing an empty strip.
 */
import { createMemo, For, onCleanup, Show } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { achievementById } from '../core/achievements/definitions'
import { streak, unlocks } from '../core/achievementsStore'
import { setPage } from '../core/appStore'
import { activeIsReadOnly } from '../core/profileAccess'
import { scrollHorizontallyOnWheel } from '../utils/horizontalWheel'
import BadgeMedallion from './BadgeMedallion'
import styles from './BadgeRail.module.css'
import type { JSX } from 'solid-js'

/**
 * The live streak: tracked months in a row up to this month or last, in the rail and on Progress's
 * record. It says "in a row" because other counts on Dashboard (Getting started's year) count
 * tracked months that need not be.
 */
export const streakLabel = (n: number, readOnly = false): string =>
  n === 0
    ? readOnly
      ? 'No streak yet'
      : 'Start a streak'
    : n === 1
      ? '1 month in a row'
      : `${n} months in a row`

const monthLabel = (ymd: string): string => formatDate(ymd.slice(0, 7), 'month')

export default function BadgeRail(): JSX.Element {
  // Newest first: the badge just earned is the one worth seeing.
  const earned = createMemo(() =>
    [...unlocks()].sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt))
  )
  const open = (): void => {
    setPage('progress')
  }
  return (
    <section class={styles.rail} data-test-id="badge-rail" aria-label="Badges">
      <div class={styles.head}>
        <span class={styles.streak}>{streakLabel(streak(), activeIsReadOnly())}</span>
        <button type="button" class={styles.seeAll} onClick={open} data-test-id="badges-see-all">
          See all
        </button>
      </div>
      <Show
        when={earned().length > 0}
        fallback={
          <p class={styles.empty} data-test-id="badge-rail-empty">
            {activeIsReadOnly()
              ? 'No badges earned yet.'
              : 'Your first badge lands after three entries in a month.'}
          </p>
        }
      >
        <ul
          class={`${styles.shelf} brand-scroll`}
          ref={(el) => {
            onCleanup(scrollHorizontallyOnWheel(el))
          }}
          tabindex="0"
          aria-label="Badges earned. Scroll sideways to browse."
        >
          <For each={earned()}>
            {(rec) => {
              const def = achievementById(rec.id)
              return (
                <li class={styles.item} data-rail-item>
                  <button type="button" class={styles.itemButton} onClick={open}>
                    <BadgeMedallion
                      id={def.id}
                      band={def.band}
                      size={44}
                      interactive
                      label={`${def.name}: ${def.rule}`}
                    />
                    <span class={styles.name}>{def.name}</span>
                    <span class={styles.when}>{monthLabel(rec.earnedOn)}</span>
                  </button>
                </li>
              )
            }}
          </For>
        </ul>
      </Show>
    </section>
  )
}
