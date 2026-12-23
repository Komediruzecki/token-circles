/** The newest badges, and the way to all of them. */
import { For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import InfoTip from '../../components/InfoTip'
import { DividerLine } from '../../components/OrbitalDivider'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { sheetHash } from '../../core/progressRoute'
import styles from './Badges.module.css'
import GlassBadge from './GlassBadge'
import Icon from './icons'
import page from './Progress.module.css'
import type { JSX } from 'solid-js'
import type { AchievementDef } from '../../core/achievements/definitions'
import type { ProgressData } from './progressData'

export const BADGES_INFO =
  "Badges are worked out from this profile's data, on this device. Nothing leaves it unless you tap Share."

/** One badge as a link to its own sheet. */
export function BadgeLink(props: {
  badge: AchievementDef
  /** 'YYYY-MM-DD' of the month it was earned in; undefined for one not earned yet. */
  earnedOn: string | undefined
  /** The year under its name, where the badges are the newest ones. */
  dated?: boolean
}): JSX.Element {
  return (
    <a
      class={styles.badge}
      href={sheetHash({ kind: 'badge', id: props.badge.id })}
      aria-haspopup="dialog"
      aria-label={`${props.badge.name}, ${props.earnedOn ? `earned ${formatDate(props.earnedOn.slice(0, 7), 'monthLong')}` : 'not earned yet'}`}
      data-badge={props.badge.id}
      data-on={props.earnedOn ? 'true' : 'false'}
      data-test-id="badge"
    >
      <GlassBadge
        id={props.badge.id}
        band={props.badge.band}
        earned={props.earnedOn !== undefined}
        small
      />
      <b>{props.badge.name}</b>
      <Show when={props.dated && props.earnedOn}>
        <span>{props.earnedOn!.slice(0, 4)}</span>
      </Show>
    </a>
  )
}

export default function BadgesPart(props: { data: ProgressData; shown: number }): JSX.Element {
  return (
    <section class={page.section} aria-label="Badges" data-test-id="progress-badges">
      <div class={page.head}>
        <h2>Badges</h2>
        <InfoTip label="About badges" testId="badges-info" text={BADGES_INFO} />
        <DividerLine class={page.headLine} />
      </div>
      <Show when={props.data.latest().length > 0}>
        <ul class={styles.latest}>
          <For each={props.data.latest().slice(0, props.shown)}>
            {(badge) => (
              <li>
                <BadgeLink
                  badge={badge}
                  earnedOn={props.data.earned().get(badge.id)?.earnedOn}
                  dated
                />
              </li>
            )}
          </For>
        </ul>
      </Show>
      <a
        class={page.row}
        href={sheetHash({ kind: 'badges' })}
        aria-haspopup="dialog"
        data-test-id="badges-all"
      >
        <b>
          {props.data.latest().length} of {ACHIEVEMENTS.length} earned
        </b>
        <Icon name="right" size={20} />
      </a>
    </section>
  )
}
