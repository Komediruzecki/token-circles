/**
 * InstallAppButton — offers the native install sheet, or tells the platform how.
 *
 * Renders nothing at all unless installing is genuinely possible: no button when the app is
 * already running standalone, none on a desktop browser that never fires `beforeinstallprompt`,
 * and where no install API exists but the browser menu can do it — iOS Safari's Share menu,
 * any Android browser's own menu — a hint instead of a button that could not work. A dead
 * "Install" button is worse than no button: it teaches the user the feature is broken rather
 * than unavailable.
 *
 * `canOfferInstall()` is exported so a container can decide whether its whole section is worth
 * drawing.
 *
 * With `onBackup` (local-first: the data is only in this browser), the iOS hint becomes three
 * steps: back up, add to the Home Screen, restore the backup there. A Home Screen app has its own
 * storage, not the Safari tab's ("separate cookies and storage from the browser", Apple, WWDC23
 * session 10120; "isolated entities without shared state with the browser", WebKit bug 181849), so
 * without the backup it would open empty. The Home Screen notice opens these steps
 * (HomeScreenNotice.tsx).
 */
import { canInstall, needsAndroidInstallHint, needsIosInstallHint, promptInstall } from '@pwa-kit'
import { createSignal, Match, Show, Switch } from 'solid-js'
import { toast } from '../core/api'
import { slots, withSlots } from '../core/richText'
import { INSTALL } from './installApp.messages'
import styles from './InstallAppButton.module.css'
import type { Component } from 'solid-js'

/** True when this browser has something to offer — a prompt, or a platform hint. */
export function canOfferInstall(): boolean {
  return canInstall() || needsIosInstallHint() || needsAndroidInstallHint()
}

function InstallIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="M7 10l5 5 5-5" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  )
}

function BrowserMenuIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  )
}

function ShareIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v13" />
      <path d="M8 7l4-4 4 4" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  )
}

export interface InstallAppButtonProps {
  /** Saves a full backup. Given in local-first, where the Home Screen app starts without the data. */
  readonly onBackup?: () => void
}

export const InstallAppButton: Component<InstallAppButtonProps> = (props) => {
  const [busy, setBusy] = createSignal(false)

  const install = (): void => {
    if (busy()) return
    setBusy(true)
    void promptInstall()
      .then((outcome) => {
        // 'dismissed' needs no message — the user just closed a sheet they opened.
        if (outcome === 'unavailable') {
          toast(INSTALL.noSheet, 'error')
        }
      })
      .finally(() => {
        setBusy(false)
      })
  }

  // One flat priority list, best offer first — the native prompt beats any hint, and each hint
  // names its own platform explicitly rather than being whatever is left over.
  return (
    <Show when={canOfferInstall()}>
      <div class={styles.row} data-testid="install-app">
        <Switch>
          <Match when={canInstall()}>
            <div class={styles.copy}>
              <div class={styles.title}>{INSTALL.title}</div>
            </div>
            <button
              type="button"
              class={styles.button}
              onClick={install}
              disabled={busy()}
              data-testid="install-app-button"
            >
              <InstallIcon />
              {busy() ? INSTALL.opening : INSTALL.install}
            </button>
          </Match>
          <Match when={needsIosInstallHint() && props.onBackup}>
            {(backup) => (
              <ol class={styles.steps} data-testid="install-app-ios-steps">
                <li class={styles.step}>
                  <span class={styles.stepNumber} aria-hidden="true">
                    1
                  </span>
                  <span class={styles.stepText}>{INSTALL.backUpFirst}</span>
                  <button
                    type="button"
                    class={`${styles.button} ${styles.stepButton}`}
                    onClick={() => {
                      backup()()
                    }}
                    data-testid="install-app-ios-backup"
                  >
                    {INSTALL.backUp}
                  </button>
                </li>
                <li class={styles.step}>
                  <span class={styles.stepNumber} aria-hidden="true">
                    2
                  </span>
                  <span class={styles.stepText}>
                    {withSlots(INSTALL.shareMenuStep(slots('icon', 'option')), {
                      icon: () => (
                        <span class={styles.inlineIcon}>
                          <ShareIcon />
                        </span>
                      ),
                      option: () => <strong>{INSTALL.addToHomeScreen}</strong>,
                    })}
                  </span>
                </li>
                <li class={styles.step}>
                  <span class={styles.stepNumber} aria-hidden="true">
                    3
                  </span>
                  <span class={styles.stepText}>
                    {withSlots(INSTALL.restoreStep(slots('place')), {
                      place: () => <strong>{INSTALL.settingsData}</strong>,
                    })}
                  </span>
                </li>
              </ol>
            )}
          </Match>
          <Match when={needsIosInstallHint()}>
            <p class={styles.hint} data-testid="install-app-ios-hint">
              <span class={styles.icon}>
                <ShareIcon />
              </span>
              {withSlots(INSTALL.iosHint(slots('option')), {
                option: () => <strong>{INSTALL.addToHomeScreen}</strong>,
              })}
            </p>
          </Match>
          <Match when={needsAndroidInstallHint()}>
            <p class={styles.hint} data-testid="install-app-android-hint">
              <span class={styles.icon}>
                <BrowserMenuIcon />
              </span>
              {withSlots(INSTALL.androidHint(slots('add', 'install')), {
                add: () => <strong>{INSTALL.androidAdd}</strong>,
                install: () => <strong>{INSTALL.androidInstall}</strong>,
              })}
            </p>
          </Match>
        </Switch>
      </div>
    </Show>
  )
}
