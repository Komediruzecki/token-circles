/** The newest badges, and the way to all of them. */
import { For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import InfoTip from '../../components/InfoTip'
import { DividerLine } from '../../components/OrbitalDivider'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { sheetHash } from '../../core/progressRoute'
import BadgeCoin from './BadgeCoin'
import styles from './Badges.module.css'
import Icon from './icons'
import { PROGRESS } from './progress.messages'
import page from './Progress.module.css'
import type { JSX } from 'solid-js'
import type { AchievementDef } from '../../core/achievements/definitions'
import type { ProgressData } from './progressData'

/** One badge as a link to its own sheet. */
export function BadgeLink(props: {
  badge: AchievementDef
  /** 'YYYY-MM-DD' of the month it was earned in; undefined for one not earned yet. */
  earnedOn: string | undefined
  /** The year under its name, where the badges are the newest ones. */
  dated?: boolean
}): JSX.Element {
  const said = () => {
    const badge = props.badge.name
    if (!props.earnedOn) return PROGRESS.badgeNotEarned({ badge })
    const month = formatDate(props.earnedOn.slice(0, 7), 'monthLong')
    return PROGRESS.badgeEarned({ badge, month })
  }
  return (
    <a
      class={styles.badge}
      href={sheetHash({ kind: 'badge', id: props.badge.id })}
      aria-haspopup="dialog"
      aria-label={said()}
      data-badge={props.badge.id}
      data-on={props.earnedOn ? 'true' : 'false'}
      data-test-id="badge"
    >
      <BadgeCoin id={props.badge.id} earned={props.earnedOn !== undefined} small />
      <b>{props.badge.name}</b>
      <Show when={props.dated && props.earnedOn}>
        <span>{props.earnedOn!.slice(0, 4)}</span>
      </Show>
    </a>
  )
}

export default function BadgesPart(props: { data: ProgressData; shown: number }): JSX.Element {
  return (
    <section class={page.section} aria-label={PROGRESS.badges} data-test-id="progress-badges">
      <div class={page.head}>
        <h2>{PROGRESS.badges}</h2>
        <InfoTip label={PROGRESS.aboutBadges} testId="badges-info" text={PROGRESS.badgesText} />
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
        <b>{PROGRESS.earned({ n: props.data.latest().length, total: ACHIEVEMENTS.length })}</b>
        <Icon name="right" size={20} />
      </a>
    </section>
  )
}
