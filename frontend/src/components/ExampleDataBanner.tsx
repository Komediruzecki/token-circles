/**
 * Slim in-flow strip shown above page content only when browsing one of the built-in example
 * profiles in local-first mode. Own local-only profiles and signed-in accounts never see it.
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
}

export const ExampleDataBanner: Component<ExampleDataBannerProps> = (props) => {
  const state = useAppState()
  const visible = () =>
    !props.serverMode &&
    Boolean(state.currentProfile && isExampleProfileName(state.currentProfile.name))

  return (
    <Show when={visible()}>
      <div class={styles.banner} role="status" data-test-id="example-data-banner">
        <div class={styles.copy}>
          <span class={styles.dot} aria-hidden="true" />
          <p class={styles.text}>
            <strong class={styles.lead}>Example data.</strong> Create an account to sync across
            devices.
          </p>
        </div>
        <button
          type="button"
          class={styles.cta}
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
