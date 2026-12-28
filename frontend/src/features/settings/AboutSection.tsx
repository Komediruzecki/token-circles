/**
 * Settings, About: the version and changelog, progress and badges, shortcuts, tours and
 * diagnostics.
 */
import { Show } from 'solid-js'
import LegalLinks from '../../components/LegalLinks'
import { LogViewer } from '../../components/LogViewer'
import SupportContact from '../../components/SupportContact'
import { toast } from '../../core/api.js'
import { setPage } from '../../core/appStore'
import { displayVersion, serverVersion, updateAvailable } from '../../core/appVersion'
import { startOnboarding } from '../../core/onboardingStore'
import { setShowShortcuts } from '../../core/shortcutsStore'
import { resetAllTours } from '../../core/spotlightStore'
import { WORDS } from '../../core/words.messages'
import styles from '../SettingsPage.module.css'
import { ABOUT } from './about.messages'
import { CardHead, IconAbout, IconTerminal } from './settingsUi'
import type { SettingsState } from './settingsState'

export function AboutSection(props: { state: SettingsState }) {
  const { setShowChangelog, showLogs } = props.state
  const setLogsRoute = (open: boolean) => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
    params.delete('tab')
    params.delete('view')
    const query = params.toString()
    const route = open ? 'logs' : 'settings'
    window.location.hash = query ? `#${route}?${query}` : `#${route}`
  }
  return (
    <>
      <div class={`${styles.card} ${styles.aboutAnchor}`} data-test-id="settings-about">
        <CardHead icon={<IconAbout />} title={ABOUT.title} />
        <div class={styles.formGroup}>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button
              class={styles.btnSecondary}
              onclick={() => {
                setPage('progress')
              }}
            >
              {ABOUT.progressAndBadges}
            </button>
            <button class={styles.btnSecondary} onclick={() => setShowChangelog(true)}>
              {ABOUT.changelog}
            </button>
            <button class={styles.btnSecondary} onclick={() => setShowShortcuts(true)}>
              {ABOUT.shortcuts}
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
              {ABOUT.setupWizard}
            </button>
            <button
              class={styles.btnSecondary}
              data-test-id="settings-show-page-tours"
              style="min-height: 44px;"
              title={ABOUT.toursHint}
              onclick={() => {
                resetAllTours()
                toast(ABOUT.toursBack, 'success')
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
              {ABOUT.showTours}
            </button>
          </div>
          <p style="margin-top: 8px; color: var(--text-secondary); font-size: 11px; font-family: monospace;">
            v{displayVersion()} {__GIT_SHA__ !== 'unknown' ? `(${__GIT_SHA__})` : ''}
            <Show when={updateAvailable() && serverVersion()}>
              {'. '}
              {ABOUT.newVersion({ version: serverVersion()! })}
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
        <CardHead icon={<IconTerminal />} title={ABOUT.diagnostics} />
        <button
          class={styles.btnSecondary}
          onclick={() => {
            setLogsRoute(!showLogs())
          }}
        >
          {showLogs() ? ABOUT.hideLogs : ABOUT.viewLogs}
        </button>
        <Show when={showLogs()}>
          <div class={styles.logsHead}>
            <div class={styles.logsTitle}>{ABOUT.logs}</div>
            <button
              class={`${styles.btnSecondary} ${styles.logsClose}`}
              onclick={() => {
                setLogsRoute(false)
              }}
            >
              {WORDS.close}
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
