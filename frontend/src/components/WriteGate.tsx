/**
 * The write gate: one place that keeps a change to the active profile from being offered when the
 * person may not make it, that is on a profile its owner shares with them as View only or Totals
 * only (core/profileAccess.ts). The Worker refuses such a write anyway (worker/src/profile.ts); the
 * gate keeps the app from offering one, and says why.
 *
 * - `Writable` shows its children only where the person may change the active profile: add buttons,
 *   record forms, row actions, imports.
 * - `WriteFieldset` keeps a form's values on screen and disables its fields; `WriteForm` is a
 *   `<form>` that does the same for everything in it.
 * - `ViewOnlyBanner` tops a records page on a View only profile: the reason, and the person's own
 *   profile one press away.
 * - `ReadOnlyPage` stands in for a page made only of changes (Import).
 * - `showReadOnlyNotice` answers a shortcut that would start a change (N, T, Ctrl+K).
 */
import { Show, splitProps } from 'solid-js'
import { useAppState } from '../core/appStore'
import {
  activeIsReadOnly,
  activeIsViewOnly,
  firstOwnProfile,
  readOnlyReason,
  requestProfileSwitch,
  rowIsReadOnly,
} from '../core/profileAccess'
import { SHARED_PROFILE } from '../core/sharedProfile.messages'
import { addToast } from '../core/toastStore'
import { SwitchToOwnProfile } from './TotalsOnlyPage'
import pageStyles from './TotalsOnlyPage.module.css'
import styles from './WriteGate.module.css'
import type { JSX } from 'solid-js'

/**
 * Its children only where the person may change the active profile, or, given `profileId`, the
 * profile that owns the row they act on: a household view shows rows of several profiles, and a
 * change to one goes to its own profile (core/profileAccess.ts, rowIsReadOnly).
 */
export function Writable(props: {
  children: JSX.Element
  fallback?: JSX.Element
  profileId?: number | null
}): JSX.Element {
  const readOnly = () =>
    'profileId' in props ? rowIsReadOnly(props.profileId) : activeIsReadOnly()
  return (
    <Show when={!readOnly()} fallback={props.fallback}>
      {props.children}
    </Show>
  )
}

/** A form whose values stay on screen and whose fields are disabled where nothing may change. */
export function WriteFieldset(props: { children: JSX.Element; class?: string }): JSX.Element {
  return (
    <fieldset
      class={`${styles.fieldset} ${props.class ?? ''}`}
      disabled={activeIsReadOnly()}
      data-write-fieldset
    >
      {props.children}
    </fieldset>
  )
}

/**
 * A `<form>` whose fields keep their values on screen and take no input where nothing may change.
 * It takes everything a `<form>` takes, so a form becomes one by its tag alone.
 */
export function WriteForm(props: JSX.FormHTMLAttributes<HTMLFormElement>): JSX.Element {
  const [local, form] = splitProps(props, ['children'])
  return (
    <form {...form}>
      <fieldset class={styles.fieldset} disabled={activeIsReadOnly()} data-write-fieldset>
        {local.children}
      </fieldset>
    </form>
  )
}

/** On a profile shared with the person as View only: why nothing here changes, and the way back. */
export function ViewOnlyBanner(): JSX.Element {
  return (
    <Show when={activeIsViewOnly()}>
      <section class={styles.banner} role="note" data-test-id="view-only-banner">
        <p class={styles.reason}>{SHARED_PROFILE.viewOnly}</p>
        <SwitchToOwnProfile class={styles.switch} testId="view-only-switch" />
      </section>
    </Show>
  )
}

/** In place of a page made only of changes, on a profile the person may not change. */
export function ReadOnlyPage(props: { what: string }): JSX.Element {
  const state = useAppState()
  const name = () => state.currentProfile?.name
  return (
    <section class={pageStyles.page} data-test-id="read-only-page">
      <h2 class={pageStyles.title}>
        {name() === undefined
          ? SHARED_PROFILE.viewOnlyForThis
          : SHARED_PROFILE.viewOnlyFor({ name: name()! })}
      </h2>
      <p class={pageStyles.reason}>{SHARED_PROFILE.viewOnly}</p>
      <p class={pageStyles.reason}>{props.what}</p>
      <div class={pageStyles.actions}>
        <SwitchToOwnProfile testId="read-only-switch" />
        <a class={pageStyles.secondary} href="#transactions" data-test-id="read-only-records">
          {SHARED_PROFILE.openTransactions}
        </a>
      </div>
    </section>
  )
}

/** Says why a shortcut that starts a change does nothing here, with the way to the person's own profile. */
export function showReadOnlyNotice(): void {
  const reason = readOnlyReason()
  if (reason === null) return
  const own = firstOwnProfile()
  addToast(reason, 'info', {
    channel: 'read-only',
    action: own
      ? {
          label: SHARED_PROFILE.switchTo({ name: own.name }),
          onClick: () => {
            requestProfileSwitch(own.id)
          },
        }
      : undefined,
  })
}
