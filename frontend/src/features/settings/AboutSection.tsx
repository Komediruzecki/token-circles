/**
 * Settings, the about tab: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import { Show } from 'solid-js'
import LegalLinks from '../../components/LegalLinks'
import { LogViewer } from '../../components/LogViewer'
import PasskeySettings from '../../components/PasskeySettings'
import SignedInDevices from '../../components/SignedInDevices'
import SupportContact from '../../components/SupportContact'
import TwofaSettings from '../../components/TwofaSettings'
import { toast } from '../../core/api.js'
import { setPage } from '../../core/appStore'
import { displayVersion, serverVersion, updateAvailable } from '../../core/appVersion'
import { startOnboarding } from '../../core/onboardingStore'
import { setShowShortcuts } from '../../core/shortcutsStore'
import { resetAllTours } from '../../core/spotlightStore'
import styles from '../SettingsPage.module.css'
import { CardHead, IconAbout, IconTerminal } from './settingsUi'
import type { SettingsState } from './settingsState'

export function AboutSection(props: { state: SettingsState }) {
  const { storageMode, setShowChangelog, accountInfo, showLogs } = props.state
  return (
    <>
      <div class={styles.card}>
        <CardHead icon={<IconAbout />} title="About" />
        <p style="margin: 0 0 0; font-size: 13px; color: var(--text-secondary);">
          {accountInfo()?.email || accountInfo()?.username ? (
            <>
              Signed in as{' '}
              <span style="color: var(--text); font-weight: 600;">
                {accountInfo()!.email || accountInfo()!.username}
              </span>
              {accountInfo()!.auth_provider === 'google' ? ' (Google account)' : ''}
            </>
          ) : storageMode() === 'serverless' ? (
            'Local mode — no account; data is stored in this browser only.'
          ) : (
            'Not signed in.'
          )}
        </p>
        <Show when={accountInfo()?.email || accountInfo()?.username}>
          <TwofaSettings />
          <PasskeySettings />
          <SignedInDevices />
        </Show>
        <div class={styles.formGroup} style="margin-top: 16px;">
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button
              class={styles.btnSecondary}
              onclick={() => {
                setPage('progress')
              }}
            >
              Progress and badges
            </button>
            <button class={styles.btnSecondary} onclick={() => setShowChangelog(true)}>
              View Changelog
            </button>
            <button class={styles.btnSecondary} onclick={() => setShowShortcuts(true)}>
              Keyboard shortcuts
            </button>
            <button
              class={styles.btnSecondary}
              data-test-id="settings-run-onboarding"
              onclick={() => {
                startOnboarding()
              }}
            >
              <svg
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
                style="vertical-align: -2px; margin-right: 6px;"
              >
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="2.6" />
                <circle cx="19" cy="6" r="1.3" fill="currentColor" stroke="none" />
              </svg>
              Run setup wizard
            </button>
            <button
              class={styles.btnSecondary}
              data-test-id="settings-show-page-tours"
              style="min-height: 44px;"
              title="Brings back the tour button on every page, and starts every tour over"
              onclick={() => {
                resetAllTours()
                toast('Every page has its tour button again.', 'success')
              }}
            >
              <svg
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linejoin="round"
                viewBox="0 0 24 24"
                style="vertical-align: -2px; margin-right: 6px;"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M15.2 8.8l-1.9 4.5-4.5 1.9 1.9-4.5z" />
              </svg>
              Show page tours again
            </button>
          </div>
          <p style="margin-top: 8px; color: var(--text-secondary); font-size: 11px; font-family: monospace;">
            v{displayVersion()} {__GIT_SHA__ !== 'unknown' ? `(${__GIT_SHA__})` : ''}
            <Show when={updateAvailable() && serverVersion()}>
              {' '}
              — v{serverVersion()} available, loads on your next navigation
            </Show>
          </p>
          <div style="margin-top: 12px;">
            <SupportContact />
          </div>
          <div style="margin-top: 10px;">
            <LegalLinks />
          </div>
        </div>
      </div>

      <div class={styles.card}>
        <CardHead icon={<IconTerminal />} title="Diagnostics" />
        <button
          class={styles.btnSecondary}
          onclick={() => {
            window.location.hash = showLogs() ? '#settings' : '#logs'
          }}
        >
          {showLogs() ? 'Hide Logs' : 'View Logs'}
        </button>
        <Show when={showLogs()}>
          <div style="display: flex; justify-content: space-between; align-items: center; margin: 16px 0;">
            <div style="font-size: 14px; font-weight: 600;">Application Logs</div>
            <button
              class={styles.btnSecondary}
              style="padding: 4px 10px; font-size: 12px;"
              onclick={() => (window.location.hash = '#settings')}
            >
              Close
            </button>
          </div>
          <div style="max-height: 500px; overflow-y: auto;">
            <LogViewer />
          </div>
        </Show>
      </div>
    </>
  )
}
