/**
 * What a records page shows on a profile its owner shares as totals only: the reason, a way to the
 * person's own profile, and the way to the profile's totals. App puts it in place of every page
 * made of single records (TOTALS_ONLY_PAGES in App.tsx) while such a profile is active, so the page
 * never asks for records the Worker would refuse.
 */
import { Show } from 'solid-js'
import { useAppState } from '../core/appStore'
import { firstOwnProfile, requestProfileSwitch } from '../core/profileAccess'
import { SHARED_PROFILE } from '../core/sharedProfile.messages'
import styles from './TotalsOnlyPage.module.css'
import type { JSX } from 'solid-js'

/** "Switch to <the person's own profile>", or nothing when they own none. */
export function SwitchToOwnProfile(props: { testId?: string; class?: string }): JSX.Element {
  // Reads the profile list from the store, so it follows the list as it loads and changes.
  const own = () => firstOwnProfile()
  return (
    <Show when={own()}>
      {(profile) => (
        <button
          type="button"
          class={props.class ?? styles.primary}
          data-test-id={props.testId ?? 'totals-only-switch'}
          onClick={() => {
            requestProfileSwitch(profile().id)
          }}
        >
          {SHARED_PROFILE.switchTo({ name: profile().name })}
        </button>
      )}
    </Show>
  )
}

export default function TotalsOnlyPage(): JSX.Element {
  const state = useAppState()
  const name = () => state.currentProfile?.name
  return (
    <section
      class={styles.page}
      data-test-id="totals-only-page"
      aria-labelledby="totals-only-title"
    >
      <h2 id="totals-only-title" class={styles.title}>
        {name() === undefined
          ? SHARED_PROFILE.totalsOnlyForThis
          : SHARED_PROFILE.totalsOnlyFor({ name: name()! })}
      </h2>
      <p class={styles.reason}>{SHARED_PROFILE.totalsOnly}</p>
      <p class={styles.reason}>{SHARED_PROFILE.totalsAreOn}</p>
      <div class={styles.actions}>
        <SwitchToOwnProfile />
        <a class={styles.secondary} href="#dashboard" data-test-id="totals-only-dashboard">
          {SHARED_PROFILE.openDashboard}
        </a>
      </div>
    </section>
  )
}
