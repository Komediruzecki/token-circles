/** One badge, its glass large; and the album of all of them, by band. */
import { createMemo, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { ACHIEVEMENTS, BANDS } from '../../core/achievements/definitions'
import { monthsTo } from '../../core/achievements/evaluate'
import BadgeCoin from './BadgeCoin'
import badges from './Badges.module.css'
import { BadgeLink } from './BadgesPart'
import { PROGRESS } from './progress.messages'
import { Stepper } from './ProgressSheet'
import { createShare } from './sharing'
import styles from './Sheet.module.css'
import type { JSX } from 'solid-js'
import type { AchievementId, Band } from '../../core/achievements/definitions'
import type { ProgressData } from './progressData'

/** How many months in a row each streak badge asks for. */
const STREAK_TARGET: Partial<Record<AchievementId, number>> = {
  'one-month': 1,
  'a-quarter': 3,
  'half-a-year': 6,
  'a-year': 12,
  'two-years': 24,
}

const BAND_IDS = Object.keys(BANDS) as Band[]
/** Band by band, as the album lists them, so paging goes through the album's own order. */
const IN_ORDER = BAND_IDS.flatMap((band) => ACHIEVEMENTS.filter((a) => a.band === band))

export default function BadgeSheet(props: {
  id: string
  data: ProgressData
  onStep: (id: AchievementId) => void
}): JSX.Element {
  const at = () =>
    Math.max(
      0,
      IN_ORDER.findIndex((a) => a.id === props.id)
    )
  const badge = createMemo(() => IN_ORDER[at()])
  const earnedOn = () => props.data.earned().get(badge().id)?.earnedOn
  /** "3 more tracked months", for the streak badges not reached yet. */
  const left = () => {
    const target = STREAK_TARGET[badge().id]
    if (earnedOn() || target === undefined) return null
    const months = monthsTo(props.data.streak(), target)
    return months > 0 ? PROGRESS.monthsLeft(months) : null
  }
  const step = (by: number) => {
    const next = IN_ORDER[at() + by] as (typeof IN_ORDER)[number] | undefined
    return next
      ? () => {
          props.onStep(next.id)
        }
      : null
  }
  const { sharing, shareBadge } = createShare()
  return (
    <div data-test-id="badge-view" data-badge={badge().id}>
      <Stepper label={BANDS[badge().band].label} onStep={{ back: step(-1), on: step(1) }} />
      <div class={styles.stage}>
        <BadgeCoin id={badge().id} earned={earnedOn() !== undefined} />
      </div>
      <h2 data-test-id="badge-name">{badge().name}</h2>
      <p class={styles.means}>{badge().rule}</p>
      <p class={styles.has} data-test-id="badge-earned">
        {earnedOn()
          ? PROGRESS.earnedIn({ month: formatDate(earnedOn()!.slice(0, 7), 'monthLong') })
          : (left() ?? PROGRESS.notEarned)}
      </p>
      <Show when={earnedOn()}>
        <button
          type="button"
          class={styles.solid}
          aria-busy={sharing() ? 'true' : undefined}
          data-read-only-ok=""
          data-test-id="badge-share"
          onClick={() => {
            void shareBadge(badge().id)
          }}
        >
          {PROGRESS.share}
        </button>
      </Show>
    </div>
  )
}

/** All the badges, each band with the ones earned first. */
export function AlbumSheet(props: { data: ProgressData; wide: boolean }): JSX.Element {
  const inBand = (band: Band) => {
    const all = ACHIEVEMENTS.filter((a) => a.band === band)
    const on = all.filter((a) => props.data.earned().has(a.id))
    return { all: [...on, ...all.filter((a) => !on.includes(a))], earned: on.length }
  }
  return (
    <div data-test-id="badge-album">
      <h2>{PROGRESS.album({ n: props.data.latest().length, total: ACHIEVEMENTS.length })}</h2>
      <For each={BAND_IDS}>
        {(band) => {
          const badgesOf = createMemo(() => inBand(band))
          return (
            <section class={badges.band} aria-label={BANDS[band].label}>
              <h3>{BANDS[band].label}</h3>
              <span class={badges.count}>
                {PROGRESS.inBand({ n: badgesOf().earned, total: badgesOf().all.length })}
              </span>
              <ul class={badges.tray} classList={{ [badges.wide]: props.wide }}>
                <For each={badgesOf().all}>
                  {(badge) => (
                    <li>
                      <BadgeLink
                        badge={badge}
                        earnedOn={props.data.earned().get(badge.id)?.earnedOn}
                      />
                    </li>
                  )}
                </For>
              </ul>
            </section>
          )
        }}
      </For>
    </div>
  )
}
