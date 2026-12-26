/**
 * Which profile a row belongs to, on a list that shows the rows of more than one profile: the
 * household selection's Bills list and the Dashboard's Upcoming card.
 *
 * Two profiles can hold a bill of the same name and amount, and with both selected the list shows
 * both. The badge tells them apart, and a change to one goes to its own profile only
 * (core/apiProfileScope.ts, rowProfileId). It names the profile from the row when the row carries
 * the name (`profile_name`), and from the profile list otherwise.
 */
import { getProfiles } from '../core/appStore'
import { initialsOf } from '../utils/profileInitials'
import { OWNER_BADGE } from './profileOwnerBadge.messages'
import styles from './ProfileOwnerBadge.module.css'

/** The profile's name, or null when neither the row nor the profile list has it. */
export function profileNameOf(
  profileId: number | null | undefined,
  rowName?: string | null
): string | null {
  const given = rowName?.trim()
  if (given) return given
  if (typeof profileId !== 'number') return null
  return (
    getProfiles()
      .find((p) => p.id === profileId)
      ?.name?.trim() || null
  )
}

/**
 * Whether rows come from more than one profile, so each needs its badge. One profile's rows need
 * none: the profile in view already says whose they are.
 */
export function spansProfiles(rows: readonly { profile_id?: number | null }[]): boolean {
  const ids = new Set<number>()
  for (const row of rows) {
    if (typeof row.profile_id === 'number') ids.add(row.profile_id)
    if (ids.size > 1) return true
  }
  return false
}

export default function ProfileOwnerBadge(props: {
  profileId: number | null | undefined
  /** The profile's name as the row carries it, when it does. */
  name?: string | null
  class?: string
  testId?: string
}) {
  const name = () => profileNameOf(props.profileId, props.name) ?? OWNER_BADGE.another
  return (
    <span
      class={`${styles.badge} ${props.class ?? ''}`}
      title={OWNER_BADGE.belongsTo({ name: name() })}
      data-test-id={props.testId ?? 'row-owner'}
      data-profile-id={props.profileId ?? undefined}
    >
      <span class={styles.disc} aria-hidden="true">
        {initialsOf(name())}
      </span>
      <span class={styles.name}>{name()}</span>
    </span>
  )
}
