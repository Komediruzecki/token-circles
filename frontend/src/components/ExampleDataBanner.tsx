/**
 * Slim strip shown only when browsing built-in example profiles in local-first mode.
 *
 * - Default (`bar`) variant: compact in-flow strip at the top of `<main>` on desktop and legacy
 *   sidebar layouts.
 * - `strip` variant: single-line indicator + rounded pill embedded directly inside the phone
 *   `RailStrip` to the right of the hamburger button so it takes zero extra vertical space.
 *
 * Own local-only profiles and signed-in accounts never see it.
 */
import { Show } from 'solid-js'
import { useAppState } from '../core/appStore'
import { isExampleProfileName } from '../core/demoMode'
import styles from './ExampleDataBanner.module.css'
import type { Component } from 'solid-js'

export interface ExampleDataBannerProps {
  /** True when the app is running against a server account; the banner only shows local-first. */
  readonly serverMode: boolean
  /** Moves the device into account mode and reloads onto the sign-in / sign-up screen. */
  readonly onCreateAccount: () => void
  /** `'strip'` embeds into the 44 px phone top bar beside the menu button; `'bar'` sits in `<main>`. */
  readonly variant?: 'bar' | 'strip'
  /** In `'strip'` mode, hides the text label while the scrolled page title occupies the left side. */
  readonly compact?: boolean
}

export const ExampleDataBanner: Component<ExampleDataBannerProps> = (props) => {
  const state = useAppState()
  const visible = () =>
    !props.serverMode &&
    Boolean(state.currentProfile && isExampleProfileName(state.currentProfile.name))
  const inStrip = () => props.variant === 'strip'

  return (
    <Show when={visible()}>
      <div
        class={inStrip() ? styles.stripBanner : styles.banner}
        classList={{ [styles.stripCompact]: inStrip() && Boolean(props.compact) }}
        role="status"
        data-test-id="example-data-banner"
        data-placement={inStrip() ? 'header-strip' : 'bar'}
      >
        <div class={inStrip() ? styles.stripCopy : styles.copy}>
          <span class={styles.dot} aria-hidden="true" />
          <Show
            when={inStrip()}
            fallback={
              <p class={styles.text}>
                <strong class={styles.lead}>Showing example data.</strong>{' '}
                <span class={styles.detail}>Create a free account to get started.</span>
              </p>
            }
          >
            <p class={styles.stripText}>Showing example data</p>
          </Show>
        </div>
        <button
          type="button"
          class={inStrip() ? styles.stripCta : styles.cta}
          data-test-id="example-data-cta"
          onClick={() => {
            props.onCreateAccount()
          }}
        >
          Create account
        </button>
      </div>
    </Show>
  )
}
