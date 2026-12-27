/**
 * Settings Component - EARS Specification
 *
 * GIVEN: A user is on the Settings page
 * WHEN: The page loads
 * THEN: The header displays "Settings" and shows current currency and theme settings
 *
 * GIVEN: A user wants to change the local currency
 * WHEN: They select a different currency option
 * THEN: The new currency is saved and displayed throughout the application
 *
 * GIVEN: A user wants another theme
 * WHEN: They pick one of the four in Appearance, or Match device
 * THEN: It opens over the page, and the device and the account keep it
 *
 * GIVEN: A user changes the storage mode
 * WHEN: They select between serverless and self-hosted storage
 * THEN: The storage preference is saved and affects data persistence
 *
 * GIVEN: A user wants to export data
 * WHEN: They access the export section
 * THEN: Options for CSV or JSON export are displayed
 */

/**
 * Settings Component
 * Application configuration and preferences with storage switching
 */
import { createEffect, For, Match, Show, Switch } from 'solid-js'
import ChangelogModal from '../components/ChangelogModal'
import { AccountSection } from './settings/AccountSection'
import { ApiView } from './settings/ApiView'
import { BillingView } from './settings/BillingView'
import { DataSection } from './settings/DataSection'
import { GeneralSection } from './settings/GeneralSection'
import { HouseholdSection } from './settings/HouseholdSection'
import { SETTINGS } from './settings/settings.messages'
import { createSettingsState } from './settings/settingsState'
import styles from './SettingsPage.module.css'

export default function Settings() {
  const state = createSettingsState()
  const { showChangelog, setShowChangelog, activeTab, pickTab, visibleTabs, view } = state
  let railRef: HTMLElement | undefined

  // When the horizontal rail overflows (e.g. 200% zoom on a narrow phone), bring the chosen item
  // into view inside the rail without moving the page's own scroll position.
  createEffect(() => {
    const tab = activeTab()
    queueMicrotask(() => {
      const rail = railRef
      if (!rail || rail.scrollWidth <= rail.clientWidth + 1) return
      const btn = rail.querySelector<HTMLElement>(`[data-test-id="settings-tab-${tab}"]`)
      if (!btn) return
      const rr = rail.getBoundingClientRect()
      const br = btn.getBoundingClientRect()
      const pad = 6
      if (br.left < rr.left + pad) {
        rail.scrollLeft += br.left - (rr.left + pad)
      } else if (br.right > rr.right - pad) {
        rail.scrollLeft += br.right - (rr.right - pad)
      }
    })
  })

  return (
    <div class={`page page-settings page-enter ${styles.settingsPage}`}>
      <div class={styles.pageHeader}>
        <h1 data-test-id="settings-header" data-tour="settings-header">
          {SETTINGS.title}
        </h1>
      </div>
      <div class={styles.pageContent}>
        <div class={styles.layout}>
          <nav
            ref={railRef}
            class={styles.rail}
            data-tour="settings-tabs"
            aria-label={SETTINGS.sections}
          >
            <For each={visibleTabs()}>
              {(tab) => (
                <button
                  type="button"
                  class={styles.railBtn}
                  classList={{ [styles.railBtnActive]: activeTab() === tab.id }}
                  aria-current={activeTab() === tab.id ? 'page' : undefined}
                  title={SETTINGS[tab.id]}
                  data-test-id={`settings-tab-${tab.id}`}
                  onclick={() => {
                    pickTab(tab.id)
                  }}
                >
                  {tab.icon()}
                  <small class={styles.railCaption}>{SETTINGS[tab.id]}</small>
                </button>
              )}
            </For>
          </nav>

          <div class={styles.content} data-test-id={`settings-section-${activeTab()}`}>
            <Switch>
              <Match when={view() === 'api'}>
                <ApiView state={state} />
              </Match>
              <Match when={activeTab() === 'general'}>
                <GeneralSection state={state} />
              </Match>
              <Match when={activeTab() === 'account'}>
                <AccountSection state={state} />
              </Match>
              <Match when={activeTab() === 'billing'}>
                <BillingView state={state} />
              </Match>
              <Match when={activeTab() === 'household'}>
                <HouseholdSection state={state} />
              </Match>
              <Match when={activeTab() === 'data'}>
                <DataSection state={state} />
              </Match>
            </Switch>
          </div>
        </div>
      </div>

      <Show when={showChangelog()}>
        <ChangelogModal onClose={() => setShowChangelog(false)} />
      </Show>
    </div>
  )
}
